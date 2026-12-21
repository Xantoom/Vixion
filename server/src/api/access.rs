//! Active devices and the administration history. Session references never authenticate a request.
use crate::{
    app::AppState,
    auth::{self, CurrentUser},
    db::now_ms,
    error::{AppError, AppResult},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use rusqlite::{Connection, params};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
pub struct Scope {
    #[serde(default)]
    all: bool,
}

fn allowed(actor: &CurrentUser, target: &CurrentUser) -> bool {
    actor.id == target.id
        || actor.admin
        || (actor.can("sessions.manage") && !target.admin && target.permissions.is_subset(&actor.permissions))
}

fn devices(conn: &Connection, user: &CurrentUser, current: &[u8], all: bool) -> AppResult<Vec<Value>> {
    if all {
        user.require("sessions.manage")?;
    }
    let mut statement = conn.prepare_cached(
        "SELECT user_id,public_id,user_agent,created_at,expires_at,token_hash=?1
         FROM sessions WHERE expires_at>?2 AND (?3 OR user_id=?4) ORDER BY user_id,created_at DESC",
    )?;
    let mut rows = statement.query(params![current, now_ms(), all, user.id])?;
    let mut result = Vec::new();
    let mut owner = None;
    let mut account = None;
    while let Some(row) = rows.next()? {
        let id: i64 = row.get(0)?;
        if owner != Some(id) {
            account = auth::load_user(conn, id)?.filter(|target| allowed(user, target));
            owner = Some(id);
        }
        if let Some(target) = &account {
            result.push(json!({"user_id":id,"username":target.username,"id":row.get::<_,String>(1)?,
                "agent":row.get::<_,Option<String>>(2)?,"created_at":row.get::<_,i64>(3)?,
                "expires_at":row.get::<_,i64>(4)?,"current":row.get::<_,bool>(5)?}));
        }
    }
    Ok(result)
}

pub async fn sessions(
    State(app): State<AppState>,
    user: CurrentUser,
    headers: HeaderMap,
    Query(scope): Query<Scope>,
) -> AppResult<Json<Vec<Value>>> {
    let current = auth::session_hash(&headers).ok_or_else(AppError::unauthorized)?;
    app.db.read(move |conn| devices(conn, &user, &current, scope.all)).await.map(Json)
}

#[derive(Deserialize)]
#[serde(tag = "scope", rename_all = "lowercase")]
pub enum Revoke {
    One { user_id: i64, id: String },
    Others { user_id: i64 },
}

fn end(conn: &Connection, actor: &CurrentUser, current: &[u8], request: Revoke) -> AppResult<(String, usize)> {
    let (id, reference) = match request {
        Revoke::One { user_id, id } => (user_id, Some(id)),
        Revoke::Others { user_id } => (user_id, None),
    };
    if id != actor.id {
        actor.require("sessions.manage")?;
    }
    let target = auth::load_user(conn, id)?.ok_or_else(AppError::not_found)?;
    if !allowed(actor, &target) {
        return Err(AppError::forbidden());
    }
    let count = conn.execute(
        "DELETE FROM sessions WHERE user_id=?1 AND token_hash!=?2 AND expires_at>?3 AND (?4 IS NULL OR public_id=?4)",
        params![id, current, now_ms(), reference],
    )?;
    if count == 0 {
        return Err(AppError::not_found());
    }
    Ok((target.username, count))
}

pub async fn revoke(
    State(app): State<AppState>,
    user: CurrentUser,
    headers: HeaderMap,
    Json(request): Json<Revoke>,
) -> AppResult<StatusCode> {
    let current = auth::session_hash(&headers).ok_or_else(AppError::unauthorized)?;
    let actor = user.id;
    let (name, count) = app
        .db
        .write(move |conn| {
            let tx = conn.transaction()?;
            let manager = auth::load_user(&tx, actor)?.ok_or_else(AppError::unauthorized)?;
            let result = end(&tx, &manager, &current, request)?;
            tx.commit()?;
            Ok(result)
        })
        .await?;
    crate::audit::record(&app, &user, "session.revoke", format!("{name} ({count})")).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, Default)]
pub struct Filter {
    #[serde(default)]
    q: String,
    #[serde(default)]
    action: String,
    before: Option<i64>,
    days: Option<i64>,
}

fn history(conn: &Connection, filter: Filter, now: i64) -> AppResult<Value> {
    let days = filter.days.unwrap_or(365);
    if !(1..=365).contains(&days) || filter.q.len() > 512 || filter.action.len() > 80 {
        return Err(AppError::bad_request("invalid_filter", "Invalid audit filter"));
    }
    let since = now - days * 86_400_000;
    let mut statement = conn.prepare_cached(
        "SELECT id,actor,action,detail,created_at FROM audit_log
         WHERE id<?1 AND created_at>=?2 AND (?3='' OR action=?3)
         AND (?4='' OR instr(lower(coalesce(actor,'')||' '||action||' '||coalesce(detail,'')),lower(?4))>0)
         ORDER BY id DESC LIMIT 51",
    )?;
    let mut items = statement
        .query_map(params![filter.before.unwrap_or(i64::MAX), since, filter.action, filter.q.trim()], |row| {
            Ok(json!({"id":row.get::<_,i64>(0)?,"actor":row.get::<_,Option<String>>(1)?,
            "action":row.get::<_,String>(2)?,"detail":row.get::<_,Option<String>>(3)?,
            "created_at":row.get::<_,i64>(4)?}))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let more = items.len() > 50;
    items.truncate(50);
    Ok(json!({"items":items,"more":more}))
}

pub async fn audit(
    State(app): State<AppState>,
    user: CurrentUser,
    Query(filter): Query<Filter>,
) -> AppResult<Json<Value>> {
    user.require("audit.view")?;
    app.db.read(move |conn| history(conn, filter, now_ms())).await.map(Json)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn database() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            r#"INSERT INTO roles(id,name,builtin,permissions,created_at) VALUES
        (1,'admin','admin','[]',0),(2,'user','user','[]',0),(3,'manager',NULL,'["sessions.manage"]',0);
        INSERT INTO users(id,username,password_hash,role_id,created_at) VALUES
        (1,'alice','',1,0),(2,'bob','',2,0),(3,'chris','',3,0);
        INSERT INTO sessions(token_hash,user_id,created_at,expires_at,public_id) VALUES
        (x'01',1,0,9999999999999,'a'),(x'02',2,0,9999999999999,'b'),(x'03',3,0,9999999999999,'c'),
        (x'04',2,0,9999999999999,'d'),(x'05',2,0,1,'e');"#,
        )
        .unwrap();
        conn
    }

    #[test]
    fn sessions_respect_owner_scope_and_protect_current_device() {
        let conn = database();
        let bob = auth::load_user(&conn, 2).unwrap().unwrap();
        let manager = auth::load_user(&conn, 3).unwrap().unwrap();
        let mine = devices(&conn, &bob, &[2], false).unwrap();
        assert_eq!(mine.len(), 2);
        assert!(mine.iter().any(|d| d["current"] == true && d["id"] == "b"));
        assert!(devices(&conn, &bob, &[2], true).is_err());
        assert_eq!(devices(&conn, &manager, &[3], true).unwrap().len(), 3);
        assert!(end(&conn, &manager, &[3], Revoke::Others { user_id: 1 }).is_err());
        assert!(end(&conn, &bob, &[2], Revoke::Others { user_id: 3 }).is_err());
        assert!(end(&conn, &bob, &[2], Revoke::One { user_id: 2, id: "b".into() }).is_err());
        assert_eq!(end(&conn, &bob, &[2], Revoke::Others { user_id: 2 }).unwrap().1, 1);
        assert_eq!(end(&conn, &manager, &[3], Revoke::One { user_id: 2, id: "b".into() }).unwrap().1, 1);
        assert!(devices(&conn, &bob, &[2], false).unwrap().is_empty());
    }

    #[test]
    fn audit_paginates_matches_and_retains_actor_after_deletion() {
        let conn = database();
        for n in 0..52 {
            conn.execute(
                "INSERT INTO audit_log(user_id,actor,action,detail,created_at) VALUES(2,'bob','session.login','',?1)",
                [n],
            )
            .unwrap();
        }
        conn.execute("DELETE FROM users WHERE id=2", []).unwrap();
        let mut filter = Filter { q: "BOB".into(), ..Filter::default() };
        let first = history(&conn, Filter::default(), 100).unwrap();
        assert_eq!(first["more"], true);
        filter.before = first["items"][49]["id"].as_i64();
        let next = history(&conn, filter, 100).unwrap();
        assert_eq!(next["items"].as_array().unwrap().len(), 2);
        assert_eq!(next["items"][0]["actor"], "bob");
        assert_eq!(history(&conn, Filter::default(), 366 * 86_400_000).unwrap()["items"], json!([]));
    }
}
