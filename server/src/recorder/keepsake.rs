//! What a recording needs to outlive its context, kept in its folder: the emotes and badges its
//! chat was written with, and a readable description of the broadcast.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::Connection;
use serde::Serialize;
use tokio::sync::watch;

use super::storage;
use crate::app::AppState;
use crate::error::AppResult;
use crate::twitch::emotes::ChatAssets;

/// Channels that messages of a shared chat came from, by Twitch id.
pub type Rooms = Arc<Mutex<BTreeSet<String>>>;

/// Emotes added during the broadcast are picked up this often.
const EVERY: Duration = Duration::from_secs(30 * 60);
/// After a provider failed.
const RETRY: Duration = Duration::from_secs(3 * 60);
/// A recording that ends doesn't wait longer than this for the last look.
const LAST: Duration = Duration::from_secs(15);

/// The frozen lists of a recording's folder, None for those recorded before they were kept.
pub async fn assets(folder: &Path) -> Option<ChatAssets> {
    let bytes = tokio::fs::read(folder.join(storage::ASSETS_FILE)).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Adds what the channel has now to what the recording already keeps. Returns whether every
/// provider answered.
async fn keep(app: &AppState, channel_id: &str, folder: &Path, rooms: &Rooms) -> bool {
    let current = app.chat_assets.get(&app.twitch, &app.http, channel_id).await;
    let mut kept = assets(folder).await.unwrap_or_default();
    let mut changed = kept.add(&current);
    let unknown: Vec<String> = rooms
        .lock()
        .map(|rooms| rooms.iter().filter(|id| !kept.rooms.contains_key(*id)).cloned().collect())
        .unwrap_or_default();
    let mut complete = current.complete;
    if !unknown.is_empty() {
        match app.twitch.channels_by_id(&unknown).await {
            Ok(channels) => {
                for channel in channels {
                    let picture = channel.profile_image_url.unwrap_or_default();
                    kept.rooms.insert(channel.id, [channel.display_name, picture]);
                    changed = true;
                }
            }
            Err(_) => complete = false,
        }
    }
    if changed && let Err(error) = write_json(&folder.join(storage::ASSETS_FILE), &kept).await {
        tracing::warn!(%error, "can't keep the emotes of a recording");
        return false;
    }
    complete
}

/// Keeps a recording's emotes and badges up to date until it ends (or crashes: the channel closes).
pub async fn follow(app: AppState, channel_id: String, folder: PathBuf, rooms: Rooms, mut stop: watch::Receiver<bool>) {
    loop {
        let wait = if keep(&app, &channel_id, &folder, &rooms).await { EVERY } else { RETRY };
        tokio::select! {
            () = tokio::time::sleep(wait) => {}
            _ = stop.wait_for(|stop| *stop) => break,
        }
    }
    // The process is ending: it doesn't wait for the network.
    if !app.recorder.is_closing() {
        let _ = tokio::time::timeout(LAST, keep(&app, &channel_id, &folder, &rooms)).await;
    }
}

async fn write_json(path: &Path, value: &impl Serialize) -> std::io::Result<()> {
    let temporary = path.with_extension("json.tmp");
    tokio::fs::write(&temporary, serde_json::to_vec_pretty(value)?).await?;
    tokio::fs::rename(temporary, path).await
}

#[derive(Debug, Serialize, PartialEq)]
struct Chapter {
    at_ms: i64,
    title: String,
    category: Option<String>,
}

#[derive(Debug, Serialize, PartialEq)]
struct Part {
    video: String,
    title: String,
    category: Option<String>,
    status: String,
    started_at: i64,
    ended_at: Option<i64>,
    duration_ms: i64,
    video_codec: Option<String>,
    audio_codec: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
    fps: Option<f64>,
    chapters: Vec<Chapter>,
}

/// `info.json`: times are Unix milliseconds, chapters are in playback time.
#[derive(Debug, Serialize, PartialEq)]
struct Info {
    version: u8,
    channel: BTreeMap<&'static str, String>,
    twitch_stream_id: String,
    parts: Vec<Part>,
}

fn info(conn: &Connection, dir: &str) -> AppResult<Info> {
    let mut chapters =
        conn.prepare_cached("SELECT at_ms, title, game FROM stream_chapters WHERE stream_id = ?1 ORDER BY at_ms")?;
    let mut statement = conn.prepare_cached(
        "SELECT s.id, s.part, s.title, s.game, s.status, s.started_at, s.ended_at, s.duration_ms, s.video_codec,
         s.audio_codec, s.width, s.height, s.fps, s.twitch_stream_id, st.twitch_id, st.login, st.display_name
         FROM streams s JOIN streamers st ON st.id = s.streamer_id WHERE s.dir = ?1 ORDER BY s.part",
    )?;
    let mut info = Info { version: 1, channel: BTreeMap::new(), twitch_stream_id: String::new(), parts: Vec::new() };
    let mut rows = statement.query([dir])?;
    while let Some(row) = rows.next()? {
        info.twitch_stream_id = row.get(13)?;
        info.channel = BTreeMap::from([("id", row.get(14)?), ("login", row.get(15)?), ("name", row.get(16)?)]);
        let listed = chapters.query_map([row.get::<_, i64>(0)?], |row| {
            Ok(Chapter { at_ms: row.get(0)?, title: row.get(1)?, category: row.get(2)? })
        })?;
        info.parts.push(Part {
            video: storage::video_file(row.get(1)?),
            title: row.get(2)?,
            category: row.get(3)?,
            status: row.get(4)?,
            started_at: row.get(5)?,
            ended_at: row.get(6)?,
            duration_ms: row.get(7)?,
            video_codec: row.get(8)?,
            audio_codec: row.get(9)?,
            width: row.get(10)?,
            height: row.get(11)?,
            fps: row.get(12)?,
            chapters: listed.collect::<Result<_, _>>()?,
        });
    }
    Ok(info)
}

/// Writes `info.json` beside the videos of `dir`, from the database.
pub async fn describe(app: &AppState, dir: &str) {
    let Some(folder) = storage::stream_dir(&app.config.streams_dir(), dir) else { return };
    let owned = dir.to_owned();
    let written = match app.db.read(move |conn| info(conn, &owned)).await {
        Ok(info) if info.parts.is_empty() => return,
        Ok(info) => write_json(&folder.join(storage::INFO_FILE), &info).await.map_err(|error| error.to_string()),
        Err(error) => Err(error.to_string()),
    };
    if let Err(error) = written {
        tracing::warn!(dir, %error, "can't describe a recording in its folder");
    }
}

/// Describes the recordings that have no description yet: those of earlier versions.
pub async fn describe_missing(app: &AppState) {
    let dirs = app
        .db
        .read(|conn| {
            let mut statement = conn.prepare("SELECT DISTINCT dir FROM streams WHERE status != 'recording'")?;
            let dirs = statement.query_map([], |row| row.get::<_, String>(0))?;
            Ok(dirs.collect::<Result<Vec<_>, _>>()?)
        })
        .await
        .unwrap_or_default();
    for dir in dirs {
        let Some(folder) = storage::stream_dir(&app.config.streams_dir(), &dir) else { continue };
        if folder.is_dir() && !folder.join(storage::INFO_FILE).exists() {
            describe(app, &dir).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describes_every_part_with_its_chapters() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO streamers(id,twitch_id,login,display_name,created_at) VALUES(1,'99','alice','Alice',0);
             INSERT INTO streams(id,streamer_id,twitch_stream_id,part,title,game,status,started_at,duration_ms,dir)
               VALUES(1,1,'10',1,'Hi','Chess','done',5,60000,'a'),(2,1,'10',2,'Bye',NULL,'done',9,1000,'a');
             INSERT INTO stream_chapters(stream_id,at_ms,title,game) VALUES(1,0,'Hi','Chess'),(1,30000,'Bye',NULL);",
        )
        .unwrap();
        let info = info(&conn, "a").unwrap();
        assert_eq!(info.channel["login"], "alice");
        assert_eq!(info.parts.len(), 2);
        assert_eq!(info.parts[0].chapters[1].at_ms, 30_000);
        assert_eq!(info.parts[1].video, "video-2.mp4");
    }
}
