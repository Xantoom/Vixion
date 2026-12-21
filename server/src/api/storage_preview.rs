//! Read-only estimates using the archive catalogue and current free space. No media files are opened.
use crate::{
    app::AppState,
    auth::CurrentUser,
    db::now_ms,
    error::{AppError, AppResult},
    system,
};
use axum::{
    Json,
    extract::{Query, State},
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
pub struct Policy {
    retention_days: u32,
    disk_reserve_gb: u32,
    trim_on_low_space: bool,
}

pub async fn preview(
    State(app): State<AppState>,
    user: CurrentUser,
    Query(policy): Query<Policy>,
) -> AppResult<Json<Value>> {
    user.require("settings.manage")?;
    if policy.retention_days > 3650 || policy.disk_reserve_gb > 100_000 {
        return Err(AppError::bad_request("invalid_settings", "Invalid settings"));
    }
    let disk = system::disk_space(&app.config.streams_dir());
    app.db.read(move |conn| estimate(conn, &policy, disk, now_ms())).await.map(Json)
}

fn estimate(conn: &Connection, policy: &Policy, disk: Option<system::DiskSpace>, now: i64) -> AppResult<Value> {
    let reserve = u64::from(policy.disk_reserve_gb) << 30;
    // The trash is emptied first.
    let trash: i64 =
        conn.query_row("SELECT COALESCE(SUM(size_bytes),0) FROM streams WHERE trashed_at IS NOT NULL", [], |r| {
            r.get(0)
        })?;
    let trash = u64::try_from(trash).unwrap_or_default();
    let shortage = disk.map(|d| reserve.saturating_sub(d.free + trash)).unwrap_or_default();
    let mut statement = conn.prepare_cached(
        "SELECT s.size_bytes,s.keep_forever,s.status,COALESCE(st.retention_days,?1),s.started_at
         FROM shown_streams s JOIN streamers st ON s.streamer_id=st.id ORDER BY s.started_at,s.id",
    )?;
    let mut rows = statement.query([policy.retention_days])?;
    let (mut bytes, mut protected, mut expired_bytes, mut trim_bytes) = (0u64, 0u64, 0u64, 0u64);
    let (mut expired, mut trim) = (0usize, 0usize);
    while let Some(row) = rows.next()? {
        let size = u64::try_from(row.get::<_, i64>(0)?).unwrap_or_default();
        bytes += size;
        if row.get::<_, bool>(1)? {
            protected += size;
            continue;
        }
        let status = row.get_ref(2)?.as_str().unwrap_or_default();
        if status == "recording" {
            continue;
        }
        // Model a reserve check first, then the hourly expiry sweep. Never count an archive twice.
        if policy.trim_on_low_space && trim_bytes < shortage && matches!(status, "done" | "failed") {
            trim += 1;
            trim_bytes += size;
            continue;
        }
        let days = row.get::<_, i64>(3)?;
        if days > 0 && row.get::<_, i64>(4)? < now - days * 86_400_000 {
            expired += 1;
            expired_bytes += size;
        }
    }
    let overrides: i64 =
        conn.query_row("SELECT COUNT(*) FROM streamers WHERE retention_days IS NOT NULL", [], |r| r.get(0))?;
    Ok(json!({"disk":disk,"bytes":bytes,"protected":protected,"expired":expired,"expired_bytes":expired_bytes,
        "trim":trim,"trim_bytes":trim_bytes,"shortage":shortage,"overrides":overrides}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_respects_channel_rules_and_never_touches_files_or_rows() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO streamers(id,twitch_id,login,display_name,retention_days,created_at)
          VALUES(1,'1','a','A',NULL,0),(2,'2','b','B',0,0);
          INSERT INTO streams(id,streamer_id,twitch_stream_id,status,started_at,dir,size_bytes,keep_forever) VALUES
          (1,1,'1','done',0,'a',20,1),(2,1,'2','recording',1,'b',10,0),
          (3,1,'3','failed',2,'c',30,0),(4,2,'4','done',3,'d',40,0),(5,1,'5','done',4,'e',50,0);",
        )
        .unwrap();
        let mut policy = Policy { retention_days: 7, disk_reserve_gb: 1, trim_on_low_space: true };
        let disk = Some(system::DiskSpace { total: 2 << 30, free: (1 << 30) - 25 });
        let data = estimate(&conn, &policy, disk, 10 * 86_400_000).unwrap();
        assert_eq!(data["bytes"], 150);
        assert_eq!(data["protected"], 20);
        assert_eq!(data["trim_bytes"], 30);
        assert_eq!(data["expired_bytes"], 50);
        assert_eq!(data["overrides"], 1);
        policy.trim_on_low_space = false;
        let data = estimate(&conn, &policy, disk, 10 * 86_400_000).unwrap();
        assert_eq!(data["trim"], 0);
        assert_eq!(data["expired"], 2);
        assert_eq!(conn.query_row("SELECT COUNT(*) FROM streams", [], |r| r.get::<_, i64>(0)).unwrap(), 5);
    }
}
