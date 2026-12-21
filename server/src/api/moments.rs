//! Private bookmarks and virtual clips, tied to the lifetime of the recording.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::app::AppState;
use crate::auth::CurrentUser;
use crate::db::random_id;
use crate::error::{AppError, AppResult};

#[derive(Deserialize, Serialize)]
pub struct Draft {
    title: String,
    note: String,
    start_ms: i64,
    end_ms: Option<i64>,
}

#[derive(Serialize)]
pub struct Moment {
    id: i64,
    #[serde(flatten)]
    draft: Draft,
}

fn load(conn: &Connection, user: i64, stream: i64) -> AppResult<Vec<Moment>> {
    let mut statement = conn.prepare_cached(
        "SELECT id,title,note,start_ms,end_ms FROM moments
        WHERE user_id=?1 AND stream_id=?2 ORDER BY start_ms,id",
    )?;
    let rows = statement.query_map([user, stream], |row| {
        Ok(Moment {
            id: row.get(0)?,
            draft: Draft { title: row.get(1)?, note: row.get(2)?, start_ms: row.get(3)?, end_ms: row.get(4)? },
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn save(conn: &Connection, user: i64, stream: i64, id: Option<i64>, draft: &Draft) -> AppResult<()> {
    let duration: i64 = conn
        .query_row("SELECT duration_ms FROM shown_streams WHERE id=?1 AND status!='recording'", [stream], |r| r.get(0))
        .optional()?
        .ok_or_else(AppError::not_found)?;
    let title = draft.title.trim();
    if title.is_empty()
        || title.chars().count() > 100
        || draft.note.chars().count() > 1000
        || !(0..duration).contains(&draft.start_ms)
        || draft.end_ms.is_some_and(|end| end <= draft.start_ms || end > duration)
    {
        return Err(AppError::bad_request("invalid_moment", "Check the title and recording times"));
    }
    let sql = if id.is_some() {
        "UPDATE moments SET title=?4,note=?5,start_ms=?6,end_ms=?7 WHERE id=?1 AND user_id=?2 AND stream_id=?3"
    } else {
        "INSERT INTO moments(id,user_id,stream_id,title,note,start_ms,end_ms) VALUES(?1,?2,?3,?4,?5,?6,?7)"
    };
    if conn.execute(
        sql,
        params![id.unwrap_or_else(random_id), user, stream, title, draft.note.trim(), draft.start_ms, draft.end_ms],
    )? == 0
    {
        return Err(AppError::not_found());
    }
    Ok(())
}

pub async fn list(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(stream): Path<i64>,
) -> AppResult<Json<Vec<Moment>>> {
    user.require("streams.view")?;
    app.db.read(move |conn| load(conn, user.id, stream)).await.map(Json)
}

pub async fn create(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(stream): Path<i64>,
    Json(draft): Json<Draft>,
) -> AppResult<StatusCode> {
    user.require("streams.view")?;
    app.db.write(move |conn| save(conn, user.id, stream, None, &draft)).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn edit(
    State(app): State<AppState>,
    user: CurrentUser,
    Path((stream, id)): Path<(i64, i64)>,
    Json(draft): Json<Draft>,
) -> AppResult<StatusCode> {
    user.require("streams.view")?;
    app.db.write(move |conn| save(conn, user.id, stream, Some(id), &draft)).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove(
    State(app): State<AppState>,
    user: CurrentUser,
    Path((stream, id)): Path<(i64, i64)>,
) -> AppResult<StatusCode> {
    user.require("streams.view")?;
    let deleted = app
        .db
        .write(move |conn| {
            Ok(conn.execute("DELETE FROM moments WHERE id=?1 AND user_id=?2 AND stream_id=?3", [id, user.id, stream])?)
        })
        .await?;
    if deleted == 0 {
        return Err(AppError::not_found());
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clips_are_private_bounded_and_deleted_with_the_source() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO roles(id,name,created_at) VALUES(1,'user',0);
          INSERT INTO users(id,username,password_hash,role_id,created_at) VALUES(1,'a','',1,0),(2,'b','',1,0);
          INSERT INTO streamers(id,twitch_id,login,display_name,created_at) VALUES(1,'1','alice','Alice',0);
          INSERT INTO streams(id,streamer_id,twitch_stream_id,status,started_at,duration_ms,dir)
           VALUES(1,1,'10','done',0,60000,'a');",
        )
        .unwrap();
        let mut draft = Draft { title: "Test".into(), note: String::new(), start_ms: 1000, end_ms: None };
        save(&conn, 1, 1, None, &draft).unwrap();
        let id = load(&conn, 1, 1).unwrap()[0].id;
        assert!(load(&conn, 2, 1).unwrap().is_empty());
        draft.end_ms = Some(60000);
        assert!(save(&conn, 2, 1, Some(id), &draft).is_err());
        save(&conn, 1, 1, Some(id), &draft).unwrap();
        for end in [0, 1000, 60001] {
            draft.end_ms = Some(end);
            assert!(save(&conn, 1, 1, None, &draft).is_err());
        }
        conn.execute("DELETE FROM streams WHERE id=1", []).unwrap();
        assert!(load(&conn, 1, 1).unwrap().is_empty());
    }
}
