//! Watches channels and records them while they are live.
//!
//! One loop asks Twitch which watched channels are live, a hundred per request, at a pace that
//! follows the number of channels and backs off when Twitch refuses. Each live channel gets a
//! session task that follows its playlist until the broadcast ends.

pub mod keepsake;
mod merge;
pub mod retention;
pub mod rules;
pub(crate) mod session;
pub mod storage;

use std::collections::HashMap;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::{Notify, watch};

use crate::alerts::Level;
use crate::app::AppState;
use crate::db::{Db, now_ms};
use crate::twitch::api::{BATCH_SIZE, Channel, TwitchError};

/// What the interface shows about a recording in progress.
#[derive(Debug, Clone, Default, Serialize)]
pub struct LiveProgress {
    pub stream_id: i64,
    pub duration_ms: i64,
    pub bytes: u64,
    pub ads_skipped_ms: i64,
    pub chat_messages: u64,
    pub codec: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    /// `waiting` (stream not playable yet), `recording`, `ad` (an ad is being skipped).
    pub state: &'static str,
}

/// Why a monitored channel on air is left alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Held {
    /// Someone stopped this broadcast by hand.
    Stopped,
    /// Recording is paused for the whole server.
    Paused,
    /// As many recordings as allowed are running already.
    Limit,
    /// Less room on the disk than what is always kept free.
    Disk,
    /// The channel's rules set aside this category or title.
    Rules,
    /// Twitch doesn't let it be played (subscribers only, region locked…).
    Unplayable,
}

struct SessionHandle {
    stop: watch::Sender<bool>,
    twitch_stream_id: String,
    title: String,
    game: Option<String>,
    progress: Arc<Mutex<LiveProgress>>,
    /// When the number of viewers was last noted.
    counted: Option<std::time::Instant>,
}

pub struct Recorder {
    sessions: Mutex<HashMap<i64, SessionHandle>>,
    /// Broadcasts someone stopped by hand, by streamer: not restarted until the next broadcast.
    stopped: Mutex<HashMap<i64, String>>,
    /// Broadcasts that never became playable (subscribers only, region locked…), by streamer:
    /// the broadcast, failed attempts, and when to try again.
    unplayable: Mutex<HashMap<i64, (String, u32, std::time::Instant)>>,
    /// Channels on air the last round left alone, by streamer, and why.
    held: Mutex<HashMap<i64, Held>>,
    /// What was last written of each streamer, so that unchanged channels cost no write.
    written: Mutex<HashMap<i64, u64>>,
    wake: Notify,
    /// Told each time a recording ends.
    ended: Notify,
    /// Set when the process stops: no new recording starts.
    closing: std::sync::atomic::AtomicBool,
}

impl Recorder {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            stopped: Mutex::new(HashMap::new()),
            unplayable: Mutex::new(HashMap::new()),
            held: Mutex::new(HashMap::new()),
            written: Mutex::new(HashMap::new()),
            wake: Notify::new(),
            ended: Notify::new(),
            closing: std::sync::atomic::AtomicBool::new(false),
        }
    }

    /// Checks channels now rather than at the next interval, as after a channel was added.
    pub fn check_now(&self) {
        self.wake.notify_one();
    }

    /// Recordings in progress, by streamer ID.
    pub fn live(&self) -> HashMap<i64, LiveProgress> {
        self.sessions
            .lock()
            .map(|sessions| {
                sessions.iter().filter_map(|(id, handle)| Some((*id, handle.progress.lock().ok()?.clone()))).collect()
            })
            .unwrap_or_default()
    }

    /// Why channels on air aren't recorded, by streamer ID.
    pub fn held(&self) -> HashMap<i64, Held> {
        self.held.lock().map(|held| held.clone()).unwrap_or_default()
    }

    /// Notes why a channel isn't recorded, or that nothing holds it any more.
    fn hold(&self, streamer_id: i64, why: Option<Held>) {
        if let Ok(mut held) = self.held.lock() {
            match why {
                Some(why) => held.insert(streamer_id, why),
                None => held.remove(&streamer_id),
            };
        }
    }

    /// Stops a streamer's recording, keeping what was recorded, and waits up to `wait` for it to
    /// be closed. The broadcast isn't recorded again, even after a restart; the next one is.
    /// Returns whether the recording has ended.
    pub async fn stop(&self, db: &Db, streamer_id: i64, wait: Duration) -> bool {
        let broadcast = {
            let Ok(sessions) = self.sessions.lock() else { return false };
            let Some(handle) = sessions.get(&streamer_id) else { return true };
            if let Ok(mut stopped) = self.stopped.lock() {
                stopped.insert(streamer_id, handle.twitch_stream_id.clone());
            }
            let _ = handle.stop.send(true);
            handle.twitch_stream_id.clone()
        };
        let saved = db
            .write(move |conn| {
                conn.execute(
                    "UPDATE streamers SET stopped_stream_id = ?2 WHERE id = ?1",
                    rusqlite::params![streamer_id, broadcast],
                )?;
                Ok(())
            })
            .await;
        if let Err(error) = saved {
            tracing::warn!(%error, "can't remember a stopped recording");
        }
        // Closing the file and the chat takes a moment: the answer waits for it, so that the
        // page shows the recording stopped rather than still running.
        let ended = async {
            loop {
                let notified = self.ended.notified();
                if !self.is_recording(streamer_id) {
                    return;
                }
                notified.await;
            }
        };
        tokio::time::timeout(wait, ended).await.is_ok()
    }

    /// Records a streamer's broadcast again, as when monitoring is turned back on.
    pub async fn resume(&self, db: &Db, streamer_id: i64) {
        if let Ok(mut stopped) = self.stopped.lock() {
            stopped.remove(&streamer_id);
        }
        if let Ok(mut unplayable) = self.unplayable.lock() {
            unplayable.remove(&streamer_id);
        }
        self.hold(streamer_id, None);
        let _ = db
            .write(move |conn| {
                conn.execute("UPDATE streamers SET stopped_stream_id = NULL WHERE id = ?1", [streamer_id])?;
                Ok(())
            })
            .await;
    }

    /// The broadcasts stopped by hand before a restart.
    async fn load_stopped(&self, db: &Db) {
        let stopped = db
            .read(|conn| {
                let mut statement =
                    conn.prepare("SELECT id, stopped_stream_id FROM streamers WHERE stopped_stream_id IS NOT NULL")?;
                let rows = statement.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)))?;
                Ok(rows.collect::<Result<HashMap<_, _>, _>>()?)
            })
            .await;
        match stopped {
            Ok(stopped) => {
                if let Ok(mut map) = self.stopped.lock() {
                    map.extend(stopped);
                }
            }
            Err(error) => tracing::error!(%error, "can't read the recordings stopped by hand"),
        }
    }

    /// Stops every recording for good: the process is ending.
    pub fn stop_all(&self) {
        self.closing.store(true, std::sync::atomic::Ordering::SeqCst);
        if let Ok(sessions) = self.sessions.lock() {
            for handle in sessions.values() {
                let _ = handle.stop.send(true);
            }
        }
    }

    /// The process is ending.
    pub fn is_closing(&self) -> bool {
        self.closing.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn is_recording(&self, streamer_id: i64) -> bool {
        self.sessions.lock().is_ok_and(|sessions| sessions.contains_key(&streamer_id))
    }

    fn finished(&self, streamer_id: i64) {
        if let Ok(mut sessions) = self.sessions.lock() {
            sessions.remove(&streamer_id);
        }
        self.ended.notify_waiters();
    }
}

impl Default for Recorder {
    fn default() -> Self {
        Self::new()
    }
}

struct Watched {
    id: i64,
    twitch_id: String,
    monitored: bool,
    rules: rules::Rules,
}

/// How often channels are checked: often enough to catch a broadcast within seconds of its start,
/// never more than Twitch's own web player would ask. Not a setting: the pace follows the number
/// of channels and Twitch's answers.
mod pace {
    use std::time::Duration;

    /// Between two checks of the same channel, with a few channels.
    pub const BASE: Duration = Duration::from_secs(30);
    /// Each extra batch of 100 channels adds this much to a round, so the request rate stays
    /// at about one query every ten seconds however many channels there are.
    pub const PER_BATCH: Duration = Duration::from_secs(10);
    /// Between the queries of one round.
    pub const BETWEEN_BATCHES: Duration = Duration::from_secs(2);
    /// The least time between two rounds, even when asked to check now (channels added in a
    /// row, recordings ending together).
    pub const MIN_GAP: Duration = Duration::from_secs(5);
    /// The longest wait after failures.
    pub const MAX_BACKOFF: Duration = Duration::from_secs(10 * 60);

    /// The pause after a round over `batches` queries.
    pub fn round(batches: usize) -> Duration {
        let extra = u32::try_from(batches.saturating_sub(1)).unwrap_or(u32::MAX);
        BASE.max(PER_BATCH.saturating_mul(extra))
    }

    /// The pause after `failures` failed rounds in a row: doubling from the normal pace.
    pub fn backoff(normal: Duration, failures: u32) -> Duration {
        normal.saturating_mul(1 << failures.min(6)).min(MAX_BACKOFF)
    }

    /// Up to a tenth more or less, so that many installs don't ask at the same second.
    pub fn jitter(duration: Duration) -> Duration {
        let random = u16::from_le_bytes(crate::crypto::random_bytes::<2>());
        let factor = 0.9 + 0.2 * f64::from(random) / f64::from(u16::MAX);
        duration.mul_f64(factor)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn rounds_slow_down_with_many_channels() {
            assert_eq!(round(0), BASE);
            assert_eq!(round(1), BASE);
            assert_eq!(round(3), BASE);
            assert_eq!(round(10), Duration::from_secs(90));
            assert_eq!(round(50), Duration::from_secs(490));
        }

        #[test]
        fn backoff_doubles_up_to_a_limit() {
            assert_eq!(backoff(BASE, 1), Duration::from_secs(60));
            assert_eq!(backoff(BASE, 2), Duration::from_secs(120));
            assert_eq!(backoff(BASE, 30), MAX_BACKOFF);
        }

        #[test]
        fn jitter_stays_within_a_tenth() {
            for _ in 0..200 {
                let value = jitter(BASE);
                assert!(value >= BASE.mul_f64(0.9) && value <= BASE.mul_f64(1.1));
            }
        }
    }
}

/// What a round of checks found.
enum Round {
    /// Every batch answered.
    Done { batches: usize },
    /// Some batches failed; the others were handled.
    Partial { batches: usize, error: String },
    /// Twitch asked to slow down: the round stopped there.
    Throttled { batches: usize, wait: Option<Duration> },
    /// The database couldn't be read.
    Failed(String),
}

/// Runs the live checks until the process ends.
pub async fn run(app: AppState) {
    app.recorder.load_stopped(&app.db).await;
    // Broadcasts left in parts by earlier versions become one recording before anything records,
    // and before retention looks at them: deleting a part being appended would lose both.
    merge::run(&app).await;
    tokio::spawn(retention::run(app.clone()));
    keepsake::describe_missing(&app).await;
    // A panic in a round would end the checks for good, silently: they start again instead.
    loop {
        match tokio::spawn(live_checks(app.clone())).await {
            Err(error) if error.is_panic() => {
                tracing::error!(%error, "live checks crashed: starting them again");
                app.alerts.raise(Level::Error, "live_checks", format!("Live checks crashed: {error}")).await;
                tokio::time::sleep(pace::BASE).await;
            }
            _ => return,
        }
    }
}

/// Checks the channels, round after round, at the pace Twitch allows.
async fn live_checks(app: AppState) {
    let mut failures = 0u32;
    let mut answered = false;
    // Not `now - gap`: an `Instant` can't go before the machine started.
    let mut last = tokio::time::Instant::now().checked_sub(pace::MIN_GAP).unwrap_or_else(tokio::time::Instant::now);
    loop {
        // Asked to check now right after a round: wait a little, once for all who asked.
        let since = last.elapsed();
        if since < pace::MIN_GAP {
            tokio::time::sleep(pace::MIN_GAP - since).await;
        }
        last = tokio::time::Instant::now();
        let wait = match check(&app).await {
            Round::Done { batches } => {
                // Once per start: a crash before this one is behind us.
                if !std::mem::replace(&mut answered, true) {
                    app.alerts.resolve("live_checks").await;
                }
                if failures >= 3 {
                    app.alerts.resolve("twitch_unreachable").await;
                }
                failures = 0;
                pace::round(batches)
            }
            Round::Partial { batches, error } => {
                // Some channels were checked: not a failure of the whole round, but noted.
                tracing::warn!(%error, "some channels couldn't be checked");
                pace::round(batches)
            }
            Round::Throttled { batches, wait } => {
                failures += 1;
                let backoff = pace::backoff(pace::round(batches), failures);
                let wait = wait.map_or(backoff, |asked| asked.max(pace::BASE)).min(pace::MAX_BACKOFF);
                tracing::warn!(wait_secs = wait.as_secs(), "Twitch asked to slow down");
                wait
            }
            Round::Failed(error) => {
                failures += 1;
                tracing::warn!(%error, failures, "live check failed");
                if failures == 3 {
                    app.alerts
                        .raise(Level::Error, "twitch_unreachable", format!("Twitch can't be reached: {error}"))
                        .await;
                }
                pace::backoff(pace::BASE, failures)
            }
        };
        tokio::select! {
            () = tokio::time::sleep(pace::jitter(wait)) => {}
            // Asked again while backing off: the backoff wins, Twitch said no for a reason.
            () = app.recorder.wake.notified(), if failures == 0 => {}
        }
    }
}

async fn check(app: &AppState) -> Round {
    let watched = app
        .db
        .read(|conn| {
            let mut statement = conn.prepare_cached("SELECT id, twitch_id, monitored, rules FROM streamers")?;
            let rows = statement.query_map([], |row| {
                Ok(Watched {
                    id: row.get(0)?,
                    twitch_id: row.get(1)?,
                    monitored: row.get::<_, i64>(2)? != 0,
                    rules: rules::Rules::parse(row.get::<_, Option<String>>(3)?.as_deref()),
                })
            })?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
        .await;
    let watched = match watched {
        Ok(watched) => watched,
        Err(error) => return Round::Failed(error.to_string()),
    };
    if watched.is_empty() {
        return Round::Done { batches: 0 };
    }
    let ids: Vec<String> = watched.iter().map(|streamer| streamer.twitch_id.clone()).collect();
    let batches = ids.len().div_ceil(BATCH_SIZE);
    let by_id: HashMap<&str, &Watched> =
        watched.iter().map(|streamer| (streamer.twitch_id.as_str(), streamer)).collect();
    let mut failed: Vec<String> = Vec::new();
    for (index, chunk) in ids.chunks(BATCH_SIZE).enumerate() {
        if index > 0 {
            tokio::time::sleep(pace::BETWEEN_BATCHES).await;
        }
        match app.twitch.channels_by_id(chunk).await {
            Ok(channels) => {
                for channel in &channels {
                    if let Some(streamer) = by_id.get(channel.id.as_str()) {
                        handle(app, streamer, channel).await;
                    }
                }
                // Channels Twitch no longer knows (banned, deleted) are not live any more.
                let gone: Vec<i64> = chunk
                    .iter()
                    .filter(|id| !channels.iter().any(|channel| &channel.id == *id))
                    .filter_map(|id| by_id.get(id.as_str()).map(|streamer| streamer.id))
                    .collect();
                if !gone.is_empty() {
                    clear_live(app, gone).await;
                }
            }
            Err(TwitchError::RateLimited(wait)) => return Round::Throttled { batches, wait },
            Err(error) => failed.push(error.to_string()),
        }
    }
    match failed.len() {
        0 => Round::Done { batches },
        n if n == batches => Round::Failed(failed.swap_remove(0)),
        _ => Round::Partial { batches, error: failed.swap_remove(0) },
    }
}

/// Starts, follows or leaves alone one channel, from what Twitch said about it.
async fn handle(app: &AppState, streamer: &Watched, channel: &Channel) {
    update_streamer(app, streamer.id, channel).await;
    let live = channel.live();
    let running = app.recorder.sessions.lock().ok().and_then(|sessions| {
        sessions
            .get(&streamer.id)
            .map(|handle| (handle.twitch_stream_id.clone(), handle.title.clone(), handle.game.clone()))
    });
    let stopped_by_hand = live.is_some_and(|stream| {
        app.recorder.stopped.lock().is_ok_and(|stopped| stopped.get(&streamer.id) == Some(&stream.id))
    });
    let waiting = live.is_some_and(|stream| {
        app.recorder.unplayable.lock().is_ok_and(|unplayable| {
            unplayable
                .get(&streamer.id)
                .is_some_and(|(id, _, until)| *id == stream.id && std::time::Instant::now() < *until)
        })
    });
    match (live, running) {
        (Some(_), None) if streamer.monitored && (stopped_by_hand || waiting) => {
            app.recorder.hold(streamer.id, Some(if stopped_by_hand { Held::Stopped } else { Held::Unplayable }));
        }
        (Some(stream), None) if streamer.monitored => {
            let category = stream.game.as_ref().map(|game| game.name.as_str());
            if streamer.rules.allow(stream.title.as_deref().unwrap_or_default(), category)
                || begun(app, streamer.id, &stream.id).await
            {
                start(app, streamer, channel, stream.id.clone(), &app.settings.get().await);
            } else {
                app.recorder.hold(streamer.id, Some(Held::Rules));
            }
        }
        (Some(stream), Some((recording, title, game))) if recording == stream.id => {
            let new_title = stream.title.clone().unwrap_or_default();
            let new_game = stream.game.as_ref().map(|game| game.name.clone());
            if new_title != title || new_game != game {
                chapter(app, streamer.id, new_title, new_game).await;
            }
            if let Some(viewers) = stream.viewers_count {
                count_viewers(app, streamer.id, viewers).await;
            }
        }
        // Off air, or not monitored: nothing to explain.
        (_, None) => app.recorder.hold(streamer.id, None),
        _ => {}
    }
}

/// Whether part of this broadcast is recorded already (before a restart): it goes on, whatever
/// the rules say of what it shows now.
async fn begun(app: &AppState, streamer_id: i64, twitch_stream_id: &str) -> bool {
    let twitch_stream_id = twitch_stream_id.to_owned();
    app.db
        .read(move |conn| {
            Ok(conn
                .prepare_cached("SELECT 1 FROM streams WHERE streamer_id = ?1 AND twitch_stream_id = ?2")?
                .exists(rusqlite::params![streamer_id, twitch_stream_id])?)
        })
        .await
        .unwrap_or(false)
}

/// Clears the live state of channels Twitch stopped answering for.
async fn clear_live(app: &AppState, ids: Vec<i64>) {
    if let Ok(mut written) = app.recorder.written.lock() {
        for id in &ids {
            written.remove(id);
        }
    }
    let result = app
        .db
        .write(move |conn| {
            for id in ids {
                conn.execute(
                    "UPDATE streamers SET live_title = NULL, live_game = NULL, live_since = NULL, live_viewers = NULL
                     WHERE id = ?1 AND live_since IS NOT NULL",
                    [id],
                )?;
            }
            Ok(())
        })
        .await;
    if let Err(error) = result {
        tracing::warn!(%error, "can't update a streamer");
    }
}

async fn update_streamer(app: &AppState, streamer_id: i64, channel: &Channel) {
    let live = channel.live();
    let values = (
        channel.login.clone(),
        channel.display_name.clone(),
        channel.profile_image_url.clone(),
        live.and_then(|stream| stream.title.clone()),
        live.and_then(|stream| stream.game.as_ref().map(|game| game.name.clone())),
        live.map(|stream| {
            stream.created_at.as_deref().and_then(crate::twitch::hls::parse_iso8601).unwrap_or_else(now_ms)
        }),
        channel.banner_image_url.clone(),
        live.and_then(|stream| stream.viewers_count),
        live.and_then(|stream| stream.game.as_ref()?.art_url.clone()),
    );
    // Most rounds change nothing: the same values aren't written again.
    let fingerprint = {
        use std::hash::{Hash, Hasher};
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        values.hash(&mut hasher);
        hasher.finish()
    };
    if app.recorder.written.lock().is_ok_and(|written| written.get(&streamer_id) == Some(&fingerprint)) {
        return;
    }
    let result = app
        .db
        .write(move |conn| {
            conn.execute(
                "UPDATE streamers SET login = ?2, display_name = ?3, avatar_url = ?4, live_title = ?5, live_game = ?6,
                 live_since = ?7, banner_url = ?8, live_viewers = ?9 WHERE id = ?1",
                rusqlite::params![
                    streamer_id,
                    values.0,
                    values.1,
                    values.2,
                    values.3,
                    values.4,
                    values.5,
                    values.6,
                    values.7
                ],
            )?;
            if let (Some(game), Some(art)) = (&values.4, &values.8) {
                conn.execute(
                    "INSERT INTO categories (name, art_url) VALUES (?1, ?2)
                     ON CONFLICT (name) DO UPDATE SET art_url = excluded.art_url WHERE art_url != excluded.art_url",
                    [game, art],
                )?;
            }
            Ok(())
        })
        .await;
    match result {
        Ok(()) => {
            if let Ok(mut written) = app.recorder.written.lock() {
                written.insert(streamer_id, fingerprint);
            }
        }
        Err(error) => tracing::warn!(%error, "can't update a streamer"),
    }
}

/// Between two points of the viewers' curve: every other check, whatever its jitter.
const COUNT_EVERY: Duration = Duration::from_secs(50);

/// Adds a point to the viewers' curve of a streamer's recording.
async fn count_viewers(app: &AppState, streamer_id: i64, viewers: i64) {
    let progress = {
        let Ok(mut sessions) = app.recorder.sessions.lock() else { return };
        let Some(handle) = sessions.get_mut(&streamer_id) else { return };
        if handle.counted.is_some_and(|at| at.elapsed() < COUNT_EVERY) {
            return;
        }
        let Ok(progress) = handle.progress.lock().map(|progress| progress.clone()) else { return };
        // Nothing is on disk yet, or an ad holds the video still.
        if progress.stream_id == 0 || progress.state != "recording" {
            return;
        }
        handle.counted = Some(std::time::Instant::now());
        progress
    };
    let result = app
        .db
        .write(move |conn| {
            conn.execute(
                "INSERT OR REPLACE INTO stream_viewers (stream_id, at_ms, viewers) VALUES (?1, ?2, ?3)",
                [progress.stream_id, progress.duration_ms, viewers],
            )?;
            Ok(())
        })
        .await;
    if let Err(error) = result {
        tracing::warn!(%error, "can't note the number of viewers");
    }
}

async fn chapter(app: &AppState, streamer_id: i64, title: String, game: Option<String>) {
    let progress = {
        let Ok(mut sessions) = app.recorder.sessions.lock() else { return };
        let Some(handle) = sessions.get_mut(&streamer_id) else { return };
        handle.title.clone_from(&title);
        handle.game.clone_from(&game);
        handle.progress.lock().map(|p| p.clone()).unwrap_or_default()
    };
    if progress.stream_id == 0 {
        return;
    }
    let _ = app
        .db
        .write(move |conn| {
            conn.execute(
                "INSERT OR REPLACE INTO stream_chapters (stream_id, at_ms, title, game) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![progress.stream_id, progress.duration_ms, title, game],
            )?;
            conn.execute(
                "UPDATE streams SET title = ?2, game = COALESCE(game, ?3) WHERE id = ?1",
                rusqlite::params![progress.stream_id, title, game],
            )?;
            Ok(())
        })
        .await;
}

fn start(
    app: &AppState,
    streamer: &Watched,
    channel: &Channel,
    twitch_stream_id: String,
    settings: &crate::settings::Settings,
) {
    let Some(stream) = channel.live() else { return };
    let streamer_id = streamer.id;
    if app.recorder.is_closing() {
        return;
    }
    let (stop, stop_rx) = watch::channel(false);
    let progress = Arc::new(Mutex::new(LiveProgress { state: "waiting", ..LiveProgress::default() }));
    let handle = SessionHandle {
        stop,
        twitch_stream_id: twitch_stream_id.clone(),
        title: stream.title.clone().unwrap_or_default(),
        game: stream.game.as_ref().map(|game| game.name.clone()),
        progress: Arc::clone(&progress),
        counted: None,
    };
    // Without the session in the list, nothing could stop it and the next round would start
    // another: a poisoned list starts nothing.
    let Ok(mut sessions) = app.recorder.sessions.lock() else { return };
    if sessions.contains_key(&streamer_id) {
        return;
    }
    if !settings.can_start(sessions.len()) {
        drop(sessions);
        app.recorder.hold(streamer_id, Some(if settings.recording_paused { Held::Paused } else { Held::Limit }));
        return;
    }
    sessions.insert(streamer_id, handle);
    drop(sessions);
    // Before the recording's own task, which may find the disk full.
    app.recorder.hold(streamer_id, None);
    let info = session::Broadcast {
        streamer_id,
        channel_id: channel.id.clone(),
        login: channel.login.clone(),
        display_name: channel.display_name.clone(),
        twitch_stream_id,
        title: stream.title.clone().unwrap_or_default(),
        game: stream.game.as_ref().map(|game| game.name.clone()),
        preview_url: stream.preview_image_url.clone(),
        rules: streamer.rules.clone(),
    };
    tracing::info!(channel = %info.login, "live, recording");
    let app = app.clone();
    tokio::spawn(async move {
        // Removed or no longer monitored since the round read it: leave it.
        let wanted = app
            .db
            .read(move |conn| {
                Ok(conn
                    .query_row("SELECT monitored FROM streamers WHERE id = ?1", [streamer_id], |row| {
                        row.get::<_, i64>(0)
                    })
                    .is_ok_and(|monitored| monitored != 0))
            })
            .await
            .unwrap_or(false);
        if !wanted {
            app.recorder.finished(streamer_id);
            return;
        }
        if retention::room_to_record(&app).await {
            app.alerts.resolve("disk_full").await;
            let chat_count = Arc::new(AtomicU64::new(0));
            let (login, stream_id) = (info.login.clone(), info.twitch_stream_id.clone());
            // In its own task, so that a crash in it ends this recording and nothing else.
            let session = {
                let app = app.clone();
                tokio::spawn(async move { session::run(&app, info, stop_rx, progress, chat_count).await })
            };
            match session.await {
                Ok(session::Ended::Unplayable) => {
                    if let Ok(mut unplayable) = app.recorder.unplayable.lock() {
                        let attempts = unplayable
                            .get(&streamer_id)
                            .filter(|(id, _, _)| *id == stream_id)
                            .map_or(1, |(_, attempts, _)| attempts + 1);
                        // 2, 4, 8… minutes, up to half an hour, before asking again.
                        let wait = Duration::from_secs(60 << attempts.min(5)).min(Duration::from_secs(1800));
                        unplayable.insert(streamer_id, (stream_id, attempts, std::time::Instant::now() + wait));
                    }
                    app.recorder.hold(streamer_id, Some(Held::Unplayable));
                }
                Ok(session::Ended::Done) => {
                    if let Err(error) = retention::keep_last(&app, Some(streamer_id)).await {
                        tracing::warn!(%error, "can't delete the recordings past the number kept");
                    }
                }
                Err(error) => {
                    app.alerts
                        .raise(Level::Error, format!("crash:{login}"), format!("Recording {login} crashed: {error}"))
                        .await;
                    if let Err(error) = retention::recover(&app, Some(streamer_id)).await {
                        tracing::error!(%error, "can't close the crashed recording");
                    }
                }
            }
            app.recorder.finished(streamer_id);
            // Still live after an early end (a network failure): pick it up again right away.
            app.recorder.check_now();
        } else {
            app.alerts
                .raise(Level::Error, "disk_full", format!("No room left on disk: {} is not recorded", info.login))
                .await;
            app.recorder.hold(streamer_id, Some(Held::Disk));
            app.recorder.finished(streamer_id);
        }
    });
}
