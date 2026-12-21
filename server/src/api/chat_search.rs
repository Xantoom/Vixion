//! Searching every recorded chat of a channel, newest first. Without an index: chats are read from
//! disk as they are, a bounded time per request, and the answer says where to go on from.

use std::io::BufRead as _;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Path, Query, State};
use serde::{Deserialize, Serialize};

use super::streams::{Hit, matches_query};
use crate::app::AppState;
use crate::auth::CurrentUser;
use crate::db::now_ms;
use crate::error::{AppError, AppResult};
use crate::recorder::storage::{self, Timeline};
use crate::twitch::chat::ChatLine;

/// Lines shown of one recording: its own search has the others.
const PER_RECORDING: usize = 20;
/// Enough lines for one answer.
const PER_ANSWER: usize = 60;
/// An answer is sent after this long, however little was found.
const PATIENCE: Duration = Duration::from_secs(3);

#[derive(Deserialize)]
pub struct Search {
    q: String,
    /// Recordings started at most this many days ago; zero is all of them.
    #[serde(default)]
    days: u16,
    /// Only recordings started before this one: the `next` of the previous answer.
    before: Option<i64>,
}

#[derive(Serialize)]
struct Recording {
    id: i64,
    title: String,
    started_at: i64,
    hits: Vec<Hit>,
    /// Whether it holds more lines than those.
    more: bool,
}

#[derive(Serialize)]
pub struct Results {
    recordings: Vec<Recording>,
    /// Where to go on from, unless every recording was read.
    next: Option<i64>,
}

struct Chat {
    id: i64,
    title: String,
    started_at: i64,
    duration_ms: i64,
    folder: PathBuf,
    part: i64,
}

pub async fn search(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<i64>,
    Query(query): Query<Search>,
) -> AppResult<Json<Results>> {
    user.require("streams.view")?;
    let needle = query.q.trim().to_lowercase();
    if needle.is_empty() || needle.chars().count() > 128 {
        return Err(AppError::bad_request("invalid_search", "Check the search text"));
    }
    // It reads a lot: one at a time.
    static TURN: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let turn = TURN.acquire().await;
    let since = if query.days == 0 { 0 } else { now_ms() - i64::from(query.days) * 86_400_000 };
    let before = query.before.unwrap_or(i64::MAX);
    let root = app.config.streams_dir();
    let chats = app
        .db
        .read(move |conn| {
            let mut statement = conn.prepare_cached(
                "SELECT id, title, started_at, duration_ms, dir, part FROM shown_streams
                 WHERE streamer_id = ?1 AND status != 'recording' AND chat_messages > 0
                   AND started_at >= ?2 AND started_at < ?3 ORDER BY started_at DESC",
            )?;
            let rows = statement.query_map([id, since, before], |row| {
                Ok((
                    row.get::<_, String>(4)?,
                    Chat {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        started_at: row.get(2)?,
                        duration_ms: row.get(3)?,
                        folder: PathBuf::new(),
                        part: row.get(5)?,
                    },
                ))
            })?;
            let mut chats = Vec::new();
            for row in rows {
                let (dir, chat) = row?;
                if let Some(folder) = storage::stream_dir(&root, &dir) {
                    chats.push(Chat { folder, ..chat });
                }
            }
            Ok(chats)
        })
        .await?;
    tokio::task::spawn_blocking(move || {
        let _turn = turn;
        Json(search_all(chats, &needle, Instant::now() + PATIENCE))
    })
    .await
    .map_err(|error| AppError::internal(error.to_string()))
}

fn search_all(chats: Vec<Chat>, needle: &str, until: Instant) -> Results {
    let mut recordings = Vec::new();
    let mut found = 0;
    let mut last = None;
    for chat in chats {
        if found >= PER_ANSWER || (last.is_some() && Instant::now() >= until) {
            return Results { recordings, next: last };
        }
        last = Some(chat.started_at);
        let (hits, more) = read_chat(&chat, needle);
        found += hits.len();
        if !hits.is_empty() {
            recordings.push(Recording { id: chat.id, title: chat.title, started_at: chat.started_at, hits, more });
        }
    }
    Results { recordings, next: None }
}

/// The first lines of a chat that match, in the order they were said, and whether there are more.
fn read_chat(chat: &Chat, needle: &str) -> (Vec<Hit>, bool) {
    let mut hits = Vec::new();
    let Ok(file) = std::fs::File::open(chat.folder.join(storage::CHAT_FILE)) else { return (hits, false) };
    let timeline = Timeline::load(&chat.folder.join(storage::timeline_file(chat.part)));
    let mut reader = std::io::BufReader::with_capacity(256 * 1024, file);
    let mut line = Vec::with_capacity(1024);
    let mut more = false;
    loop {
        line.clear();
        if reader.read_until(b'\n', &mut line).unwrap_or(0) == 0 {
            break;
        }
        let Ok(said) = serde_json::from_slice::<ChatLine>(line.trim_ascii_end()) else { continue };
        if !matches_query(&said, needle) {
            continue;
        }
        // Said while another part was recorded, or after the video: not in this recording.
        let Some(o) = timeline.video_time(said.t).filter(|&o| o <= chat.duration_ms + 5_000) else { continue };
        if hits.len() == PER_RECORDING {
            more = true;
            break;
        }
        hits.push(Hit { o, line: said });
    }
    crate::system::drop_cache(reader.get_ref(), 0, 0);
    (hits, more)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chat(root: &std::path::Path, id: i64, lines: &[(i64, &str, &str)]) -> Chat {
        let folder = root.join(id.to_string());
        std::fs::create_dir_all(&folder).unwrap();
        let text: String = lines
            .iter()
            .map(|(t, who, said)| format!("{{\"t\":{t},\"k\":\"m\",\"u\":\"{who}\",\"m\":\"{said}\"}}\n"))
            .collect();
        std::fs::write(folder.join(storage::CHAT_FILE), text).unwrap();
        // One stretch: video time zero is wall time 1000.
        std::fs::write(folder.join(storage::timeline_file(1)), r#"{"anchors":[[0,1000]]}"#).unwrap();
        Chat { id, title: format!("Live {id}"), started_at: id * 10, duration_ms: 60_000, folder, part: 1 }
    }

    #[test]
    fn finds_lines_across_recordings_and_goes_on_later() {
        let root = std::env::temp_dir().join(format!("vixion-chats-{}", std::process::id()));
        let many: Vec<_> = (0..30).map(|n| (2000 + n, "bob", "GG wp")).collect();
        let chats = || {
            vec![
                chat(&root, 3, &many),
                chat(&root, 2, &[(1500, "alice", "hello"), (900_000, "bob", "gg after the end")]),
                chat(&root, 1, &[(4000, "alice", "gg")]),
            ]
        };
        let later = Instant::now() + Duration::from_secs(60);
        let results = search_all(chats(), "gg", later);
        let shown: Vec<_> = results.recordings.iter().map(|r| (r.id, r.hits.len(), r.more)).collect();
        assert_eq!(shown, [(3, 20, true), (1, 1, false)]);
        assert_eq!(results.recordings[1].hits[0].o, 3000);
        assert_eq!(results.next, None);
        let author = search_all(chats(), "@alice", later);
        assert_eq!(author.recordings.iter().map(|r| r.id).collect::<Vec<_>>(), [2, 1]);
        // Out of time: at least one recording is read, and the answer tells where it stopped.
        assert_eq!(search_all(chats(), "gg", Instant::now()).next, Some(30));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
