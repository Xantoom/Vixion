//! Notices people ask for: a broadcast starting, how it went once over, unwatched recordings about
//! to expire. They go to the same webhook as alerts, but nothing is wrong: they are not stored.

use rusqlite::{Connection, OptionalExtension as _};

use crate::app::AppState;
use crate::db::now_ms;
use crate::error::AppResult;
use crate::recorder::session::Broadcast;

/// A recording is announced this long before it expires.
const EXPIRY_NOTICE_MS: i64 = 48 * 3_600_000;
/// A message names this many recordings at most.
const NAMED: usize = 5;

pub async fn started(app: &AppState, broadcast: &Broadcast) {
    if !app.settings.get().await.notify_start {
        return;
    }
    let game = broadcast.game.as_ref().map(|game| format!(" ({game})")).unwrap_or_default();
    app.alerts.tell("live_start", format!("{} is live: {}{game}", broadcast.display_name, broadcast.title));
}

/// Sums up a broadcast that is over: every part of `dir`, unless its channel's rules deleted it.
pub async fn ended(app: &AppState, name: &str, dir: &str) {
    // Counted here, while the chat is at hand, whether or not someone asked for the notice.
    let owned = dir.to_owned();
    let parts: Vec<i64> = app
        .db
        .read(move |conn| {
            let mut statement = conn.prepare_cached("SELECT id FROM streams WHERE dir = ?1 ORDER BY part")?;
            Ok(statement.query_map([owned], |row| row.get(0))?.collect::<Result<_, _>>()?)
        })
        .await
        .unwrap_or_default();
    for id in parts {
        if let Err(error) = crate::api::streams::count_chatters(app, id).await {
            tracing::warn!(%error, id, "can't count who wrote in the chat");
        }
    }
    if !app.settings.get().await.notify_end {
        return;
    }
    let owned = dir.to_owned();
    match app.db.read(move |conn| summary(conn, &owned)).await {
        Ok(Some(summary)) => app.alerts.tell("live_end", format!("{name}’s broadcast is over: {summary}")),
        Ok(None) => {}
        Err(error) => tracing::warn!(%error, "can't sum up a broadcast"),
    }
}

fn summary(conn: &Connection, dir: &str) -> AppResult<Option<String>> {
    let row = conn
        .query_row(
            "SELECT MAX(title), SUM(duration_ms), SUM(size_bytes), COUNT(*), MAX(chatters),
                (SELECT MAX(v.viewers) FROM stream_viewers v JOIN streams p ON p.id = v.stream_id WHERE p.dir = ?1)
             FROM streams WHERE dir = ?1 GROUP BY dir",
            [dir],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, Option<i64>>(4)?,
                    row.get::<_, Option<i64>>(5)?,
                ))
            },
        )
        .optional()?;
    let Some((title, duration, bytes, parts, chatters, viewers)) = row else { return Ok(None) };
    let minutes = duration / 60_000;
    // A short broadcast would read "0.0 GB".
    let size =
        if bytes < 100_000_000 { format!("{} MB", bytes / 1_000_000) } else { format!("{:.1} GB", bytes as f64 / 1e9) };
    let mut facts = vec![format!("{} h {:02} min", minutes / 60, minutes % 60), size];
    // Each part counts its own: people in two of them would count twice in a sum.
    if let Some(chatters) = chatters.filter(|&count| count > 0 && parts == 1) {
        facts.push(format!("{chatters} people in chat"));
    }
    if let Some(viewers) = viewers {
        facts.push(format!("{viewers} viewers at the peak"));
    }
    Ok(Some(format!("{title}\n{}", facts.join(", "))))
}

/// Announces, once each, the recordings nobody watched that expire soon.
pub async fn expiring(app: &AppState) -> AppResult<()> {
    let settings = app.settings.get().await;
    if !settings.notify_expiring || !settings.can_notify() {
        return Ok(());
    }
    let retention = i64::from(settings.retention_days);
    let announced = app
        .db
        .write(move |conn| {
            let tx = conn.transaction()?;
            let found = unwatched(&tx, retention, now_ms())?;
            for (id, _) in &found {
                tx.execute("UPDATE streams SET expiry_announced = 1 WHERE id = ?1", [id])?;
            }
            tx.commit()?;
            Ok(found)
        })
        .await?;
    if announced.is_empty() {
        return Ok(());
    }
    let mut lines = vec!["Never watched, expiring within 48 hours:".to_owned()];
    lines.extend(announced.iter().take(NAMED).map(|(_, name)| name.clone()));
    if announced.len() > NAMED {
        lines.push(format!("and {} more", announced.len() - NAMED));
    }
    app.alerts.tell("expiring", lines.join("\n"));
    Ok(())
}

fn unwatched(conn: &Connection, retention: i64, now: i64) -> AppResult<Vec<(i64, String)>> {
    let mut statement = conn.prepare_cached(
        "SELECT s.id, st.display_name || ': ' || s.title FROM shown_streams s JOIN streamers st ON st.id = s.streamer_id
         WHERE s.expiry_announced = 0 AND s.keep_forever = 0 AND s.status != 'recording'
           AND COALESCE(st.retention_days, ?1) > 0
           AND s.started_at + COALESCE(st.retention_days, ?1) * 86400000 BETWEEN ?2 AND ?2 + ?3
           AND NOT EXISTS (SELECT 1 FROM library l WHERE l.stream_id = s.id AND l.watched_at IS NOT NULL)
         ORDER BY s.started_at",
    )?;
    let rows = statement.query_map([retention, now, EXPIRY_NOTICE_MS], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO roles(id,name,created_at) VALUES(1,'user',0);
             INSERT INTO users(id,username,password_hash,role_id,created_at) VALUES(1,'a','',1,0);
             INSERT INTO streamers(id,twitch_id,login,display_name,created_at) VALUES(1,'1','a','Alice',0);
             INSERT INTO streams(id,streamer_id,twitch_stream_id,part,status,started_at,dir,title,duration_ms,size_bytes,
                 keep_forever,chatters) VALUES
               (1,1,'1',1,'done',0,'seen','Seen',0,0,0,NULL),(2,1,'2',1,'done',0,'new','New',11520000,8240000000,0,12),
               (3,1,'3',1,'done',0,'kept','Kept',0,0,1,NULL),(4,1,'4',1,'done',86400000,'later','Later',0,0,0,NULL);
             INSERT INTO library(user_id,stream_id,watched_at) VALUES(1,1,5);
             INSERT INTO stream_viewers(stream_id,at_ms,viewers) VALUES(2,0,40),(2,60000,90);",
        )
        .unwrap();
        conn
    }

    #[test]
    fn announces_unwatched_recordings_about_to_expire() {
        let conn = library();
        let day = 86_400_000;
        assert!(unwatched(&conn, 7, 4 * day).unwrap().is_empty());
        assert_eq!(unwatched(&conn, 7, 5 * day).unwrap(), [(2, "Alice: New".to_owned())]);
        assert!(unwatched(&conn, 0, 5 * day).unwrap().is_empty());
        conn.execute("UPDATE streams SET expiry_announced = 1 WHERE id = 2", []).unwrap();
        assert_eq!(unwatched(&conn, 7, 6 * day).unwrap(), [(4, "Alice: Later".to_owned())]);
    }

    #[test]
    fn sums_up_a_broadcast() {
        let conn = library();
        assert_eq!(
            summary(&conn, "new").unwrap().unwrap(),
            "New\n3 h 12 min, 8.2 GB, 12 people in chat, 90 viewers at the peak"
        );
        conn.execute("UPDATE streams SET size_bytes = 8240000, chatters = NULL WHERE id = 2", []).unwrap();
        assert_eq!(summary(&conn, "new").unwrap().unwrap(), "New\n3 h 12 min, 8 MB, 90 viewers at the peak");
        assert_eq!(summary(&conn, "gone").unwrap(), None);
    }
}
