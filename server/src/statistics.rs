//! UTC daily totals. Media traffic counts segment payloads and recording bytes served by Vixion.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use rusqlite::{Connection, params};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::app::AppState;
use crate::auth::CurrentUser;
use crate::db::now_ms;
use crate::error::{AppError, AppResult};
use crate::system;

const DAY: i64 = 86_400_000;
static RECEIVED: AtomicU64 = AtomicU64::new(0);
static SERVED: AtomicU64 = AtomicU64::new(0);

pub fn received(bytes: usize) {
    RECEIVED.fetch_add(bytes as u64, Ordering::Relaxed);
}

pub fn served(bytes: usize) {
    SERVED.fetch_add(bytes as u64, Ordering::Relaxed);
}

/// Called with a playback checkpoint. Seeking or marking an item watched contributes no time.
pub fn watch(conn: &Connection, user: i64, stream: i64, ms: i64, now: i64) -> AppResult<()> {
    if !(1..=60_000).contains(&ms) {
        return Err(AppError::bad_request("invalid_change", "Invalid playback interval"));
    }
    conn.execute(
        "INSERT INTO viewing_days(user_id,day,streamer_id,game,watched_ms,last_at)
         SELECT ?1,?2,streamer_id,COALESCE(game,''),?3,?4 FROM streams WHERE id=?5 AND status!='recording'
         ON CONFLICT(user_id,day,streamer_id,game) DO UPDATE SET
         watched_ms=watched_ms+excluded.watched_ms,last_at=excluded.last_at",
        params![user, now / DAY, ms, now, stream],
    )?;
    Ok(())
}

struct Sample {
    now: i64,
    free: Option<u64>,
    memory: u64,
    recordings: usize,
    received: u64,
    served: u64,
    seconds: u64,
}

fn sql_size(value: u64) -> i64 {
    i64::try_from(value).unwrap_or(i64::MAX)
}

fn store(conn: &Connection, s: &Sample) -> AppResult<()> {
    let day = s.now / DAY;
    conn.execute(
        "INSERT INTO server_days(day,sampled_at,free_bytes,peak_memory,peak_recordings,peak_viewers,
             received,served,receive_rate,serve_rate)
         VALUES(?1,?2,?3,?4,?5,(SELECT COUNT(DISTINCT user_id) FROM viewing_days WHERE last_at > ?2-60000),
             ?6,?7,?6/NULLIF(?8,0),?7/NULLIF(?8,0))
         ON CONFLICT(day) DO UPDATE SET sampled_at=excluded.sampled_at, free_bytes=excluded.free_bytes,
            peak_memory=MAX(peak_memory,excluded.peak_memory),
            peak_recordings=MAX(peak_recordings,excluded.peak_recordings),
            peak_viewers=MAX(peak_viewers,excluded.peak_viewers),
            received=received+excluded.received, served=served+excluded.served,
            receive_rate=excluded.receive_rate,serve_rate=excluded.serve_rate",
        params![
            day,
            s.now,
            s.free.map(sql_size),
            sql_size(s.memory),
            i64::try_from(s.recordings).unwrap_or(i64::MAX),
            sql_size(s.received),
            sql_size(s.served),
            sql_size(s.seconds)
        ],
    )?;
    conn.execute("DELETE FROM server_days WHERE day < ?1", [day - 89])?;
    conn.execute("DELETE FROM viewing_days WHERE day < ?1", [day - 89])?;
    Ok(())
}

/// Fold a minute into one row per day, even when nobody opens Statistics.
pub async fn sample(app: &AppState, elapsed: Duration) -> AppResult<()> {
    let sample = Sample {
        now: now_ms(),
        free: system::disk_space(&app.config.streams_dir()).map(|disk| disk.free),
        memory: system::memory().process,
        recordings: app.recorder.live().len(),
        received: RECEIVED.swap(0, Ordering::Relaxed),
        served: SERVED.swap(0, Ordering::Relaxed),
        seconds: elapsed.as_secs(),
    };
    app.db
        .write(move |conn| {
            let tx = conn.transaction()?;
            store(&tx, &sample)?;
            tx.commit()?;
            Ok(())
        })
        .await
}

#[derive(Deserialize)]
pub struct Filter {
    days: i64,
    viewer: Option<i64>,
}

impl Filter {
    fn authorized_viewer(&self, user: &CurrentUser) -> AppResult<i64> {
        user.require("stats.view")?;
        let viewer = self.viewer.unwrap_or(user.id);
        if viewer != user.id && !user.admin {
            return Err(AppError::forbidden());
        }
        if !matches!(self.days, 7 | 30 | 90) {
            return Err(AppError::bad_request("invalid_period", "Invalid statistics period"));
        }
        Ok(viewer)
    }
}

pub async fn history(
    State(app): State<AppState>,
    user: CurrentUser,
    Query(filter): Query<Filter>,
) -> AppResult<Json<Value>> {
    let viewer = filter.authorized_viewer(&user)?;
    app.db.read(move |conn| report(conn, viewer, user.admin, filter.days, now_ms())).await.map(Json)
}

fn report(conn: &Connection, viewer: i64, admin: bool, days: i64, now: i64) -> AppResult<Value> {
    let today = now / DAY;
    let first = today - days + 1;
    let mut statement = conn.prepare_cached(
        "SELECT started_at/86400000,streamer_id,game,COUNT(*),SUM(duration_ms),SUM(size_bytes),
            SUM(chat_messages),SUM(ads_skipped_ms),SUM(gaps),SUM(status='failed'),SUM(status='done'),(started_at/3600000)%24
         FROM streams WHERE started_at BETWEEN ?1 AND ?2 GROUP BY 1,2,3,12 ORDER BY 1",
    )?;
    let channels = statement
        .query_map([first * DAY, now], |r| {
            Ok(json!({
                "day":r.get::<_,i64>(0)?, "id":r.get::<_,i64>(1)?, "game":r.get::<_,Option<String>>(2)?,
                "streams":r.get::<_,i64>(3)?, "duration_ms":r.get::<_,i64>(4)?, "bytes":r.get::<_,i64>(5)?,
                "messages":r.get::<_,i64>(6)?, "ads_ms":r.get::<_,i64>(7)?, "gaps":r.get::<_,i64>(8)?,
                "failed":r.get::<_,i64>(9)?, "done":r.get::<_,i64>(10)?,"hour":r.get::<_,i64>(11)?
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut statement = conn.prepare_cached(
        "SELECT day,streamer_id,game,watched_ms FROM viewing_days WHERE user_id=?1 AND day BETWEEN ?2 AND ?3",
    )?;
    let viewing = statement
        .query_map([viewer, first, today], |r| {
            Ok(json!({
                "day":r.get::<_,i64>(0)?,"id":r.get::<_,i64>(1)?,"game":r.get::<_,String>(2)?,"ms":r.get::<_,i64>(3)?
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut statement =
        conn.prepare_cached("SELECT id,username FROM users WHERE ?1 OR id=?2 ORDER BY username COLLATE NOCASE")?;
    let users = statement
        .query_map(params![admin, viewer], |r| Ok(json!({"id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?})))?
        .collect::<Result<Vec<_>, _>>()?;
    let library = conn.query_row(
        "SELECT COUNT(*),COUNT(*) FILTER (WHERE s.duration_ms>0 AND l.position_ms>=s.duration_ms)
         FROM library l JOIN streams s ON l.stream_id=s.id WHERE l.user_id=?1 AND l.watched_at BETWEEN ?2 AND ?3",
        [viewer, first * DAY, now],
        |r| Ok(json!({"opened":r.get::<_,i64>(0)?,"finished":r.get::<_,i64>(1)?})),
    )?;
    let mut statement = conn.prepare_cached(
        "SELECT day,sampled_at,free_bytes,peak_memory,peak_recordings,peak_viewers,received,served,receive_rate,serve_rate
         FROM server_days WHERE day BETWEEN ?1 AND ?2 ORDER BY day")?;
    let server = statement
        .query_map([first, today], |r| {
            Ok(json!({
                "day":r.get::<_,i64>(0)?, "at":r.get::<_,i64>(1)?, "free":r.get::<_,Option<i64>>(2)?,
                "memory":r.get::<_,i64>(3)?, "recordings":r.get::<_,i64>(4)?, "viewers":r.get::<_,i64>(5)?,
                "received":r.get::<_,i64>(6)?, "served":r.get::<_,i64>(7)?,
                "receive_rate":r.get::<_,Option<i64>>(8)?, "serve_rate":r.get::<_,Option<i64>>(9)?
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut statement = conn.prepare_cached(
        "SELECT created_at/86400000,COUNT(*) FROM alerts WHERE level!='info' AND created_at BETWEEN ?1 AND ?2 GROUP BY 1")?;
    let incidents = statement
        .query_map([first * DAY, now], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<Result<std::collections::BTreeMap<_, _>, _>>()?;
    Ok(
        json!({"today":today,"channels":channels,"users":users,"viewing":viewing,"library":library,"server":server,"incidents":incidents}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_admins_can_select_another_account() {
        let mut user = CurrentUser {
            id: 1,
            username: "alice".into(),
            role_id: 1,
            role: "user".into(),
            admin: false,
            locale: None,
            permissions: Default::default(),
        };
        let mut filter = Filter { days: 7, viewer: None };
        assert!(filter.authorized_viewer(&user).is_err());
        user.permissions.insert("stats.view".into());
        assert_eq!(filter.authorized_viewer(&user).unwrap(), 1);
        filter.viewer = Some(2);
        assert!(filter.authorized_viewer(&user).is_err());
        user.admin = true;
        assert_eq!(filter.authorized_viewer(&user).unwrap(), 2);
        filter.days = 91;
        assert!(filter.authorized_viewer(&user).is_err());
    }

    #[test]
    fn history_keeps_private_totals_and_distinguishes_archives_from_samples() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO roles(id,name,created_at) VALUES(1,'user',0);
         INSERT INTO users(id,username,password_hash,role_id,created_at) VALUES(1,'a','',1,0),(2,'b','',1,0);
         INSERT INTO streamers(id,twitch_id,login,display_name,created_at) VALUES(1,'1','alice','Alice',0);
         INSERT INTO streams(id,streamer_id,twitch_stream_id,status,started_at,duration_ms,dir)
           VALUES(1,1,'10','done',0,60000,'a'),(2,1,'20','failed',50,0,'b');
         INSERT INTO alerts(level,kind,message,created_at) VALUES('error','disk','',10);",
        )
        .unwrap();
        assert!(watch(&conn, 1, 1, 60001, 100).is_err());
        watch(&conn, 1, 1, 30000, 31000).unwrap();
        watch(&conn, 1, 1, 10000, 41000).unwrap();
        watch(&conn, 2, 1, 5000, 41000).unwrap();
        let mut sample =
            Sample { now: 50000, free: Some(800), memory: 120, recordings: 2, received: 600, served: 300, seconds: 60 };
        store(&conn, &sample).unwrap();
        sample.memory = 80;
        sample.free = Some(500);
        sample.now += 60000;
        store(&conn, &sample).unwrap();
        let data = report(&conn, 1, false, 7, sample.now).unwrap();
        assert_eq!(data["users"].as_array().unwrap().len(), 1);
        assert_eq!(data["viewing"][0]["ms"], 40000);
        assert_eq!(data["channels"][0]["hour"], 0);
        assert_eq!(data["channels"][0]["failed"], 1);
        assert_eq!(data["channels"][0]["done"], 1);
        assert_eq!(data["server"][0]["memory"], 120);
        assert_eq!(data["server"][0]["free"], 500);
        assert_eq!(data["server"][0]["viewers"], 2);
        assert_eq!(data["server"][0]["served"], 600);
        assert_eq!(data["server"][0]["receive_rate"], 10);
        assert_eq!(data["incidents"]["0"], 1);
        conn.execute("DELETE FROM streams", []).unwrap();
        let admin = report(&conn, 2, true, 7, sample.now).unwrap();
        assert_eq!(admin["users"].as_array().unwrap().len(), 2);
        assert_eq!(admin["viewing"][0]["ms"], 5000);
        assert_eq!(admin["channels"], json!([]));
        sample.now += 90 * DAY;
        store(&conn, &sample).unwrap();
        assert_eq!(conn.query_row("SELECT COUNT(*) FROM viewing_days", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        assert_eq!(conn.query_row("SELECT COUNT(*) FROM server_days", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }
}
