//! SQLite access.
//!
//! One connection writes and a few read, in WAL mode, so a long listing never waits for a write.
//! Calls run on Tokio's blocking pool: SQLite is fast enough that a thread hop costs more than
//! the query, but it must never block the async workers. A call waits for a free connection
//! before it takes a thread, so queued calls don't fill the pool that other work needs.

use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, OpenFlags};

use crate::error::AppError;

/// Schema versions, applied in order. Never edit a shipped entry: append a new one.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_initial.sql"),
    include_str!("../migrations/002_channel_art.sql"),
    include_str!("../migrations/003_lookup_indexes.sql"),
    include_str!("../migrations/004_stopped_by_hand.sql"),
    include_str!("../migrations/005_random_stream_ids.sql"),
    include_str!("../migrations/006_library.sql"),
    include_str!("../migrations/007_moments.sql"),
    include_str!("../migrations/008_statistics.sql"),
    include_str!("../migrations/009_access.sql"),
    include_str!("../migrations/010_no_memory_samples.sql"),
    include_str!("../migrations/011_viewers.sql"),
    include_str!("../migrations/012_rules.sql"),
    include_str!("../migrations/013_trash.sql"),
    include_str!("../migrations/014_notices.sql"),
    include_str!("../migrations/015_channel_colors.sql"),
    include_str!("../migrations/016_no_channel_colors.sql"),
];

const READERS: usize = 3;

#[derive(Clone)]
pub struct Db {
    writer: Arc<Mutex<Connection>>,
    readers: Arc<Vec<Mutex<Connection>>>,
    /// One permit per connection, waited for asynchronously.
    writer_turn: Arc<tokio::sync::Semaphore>,
    reader_turns: Arc<tokio::sync::Semaphore>,
}

fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -2000;",
    )?;
    add_functions(conn)
}

/// `fold(text)`: lower case for every script. SQLite's own `lower` only knows ASCII, so a search
/// for "été" would miss "ÉTÉ". NULL stays NULL.
pub(crate) fn add_functions(conn: &Connection) -> rusqlite::Result<()> {
    use rusqlite::functions::FunctionFlags;
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC | FunctionFlags::SQLITE_INNOCUOUS;
    conn.create_scalar_function("fold", 1, flags, |context| {
        Ok(context.get::<Option<String>>(0)?.map(|text| text.to_lowercase()))
    })
}

impl Db {
    pub fn open(path: &Path) -> Result<Self, AppError> {
        let writer = Connection::open(path)?;
        configure(&writer)?;
        migrate(&writer)?;
        let _ = writer.execute_batch("PRAGMA optimize = 0x10002;");
        let readers = (0..READERS)
            .map(|_| {
                let conn = Connection::open_with_flags(
                    path,
                    OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX | OpenFlags::SQLITE_OPEN_URI,
                )?;
                configure(&conn)?;
                Ok(Mutex::new(conn))
            })
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(Self {
            writer: Arc::new(Mutex::new(writer)),
            readers: Arc::new(readers),
            writer_turn: Arc::new(tokio::sync::Semaphore::new(1)),
            reader_turns: Arc::new(tokio::sync::Semaphore::new(READERS)),
        })
    }

    /// Runs `f` on the writing connection.
    pub async fn write<T, F>(&self, f: F) -> Result<T, AppError>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, AppError> + Send + 'static,
    {
        let writer = Arc::clone(&self.writer);
        let turn = Arc::clone(&self.writer_turn).acquire_owned().await;
        tokio::task::spawn_blocking(move || {
            let _turn = turn;
            // A panic in an earlier call poisons the lock, but leaves the connection sound: SQLite
            // rolled back what that call had open. Refusing it would stop every write until restart.
            let mut conn = writer.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            f(&mut conn)
        })
        .await
        .map_err(|error| AppError::internal(format!("database task failed: {error}")))?
    }

    /// Runs `f` on a reading connection: a free one, once there is one.
    pub async fn read<T, F>(&self, f: F) -> Result<T, AppError>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> Result<T, AppError> + Send + 'static,
    {
        let readers = Arc::clone(&self.readers);
        let turn = Arc::clone(&self.reader_turns).acquire_owned().await;
        tokio::task::spawn_blocking(move || {
            let _turn = turn;
            // Poisoned or not, as for the writer: a read leaves nothing half done.
            let guard = readers
                .iter()
                .find_map(|reader| match reader.try_lock() {
                    Ok(guard) => Some(guard),
                    Err(std::sync::TryLockError::Poisoned(poisoned)) => Some(poisoned.into_inner()),
                    Err(std::sync::TryLockError::WouldBlock) => None,
                })
                .unwrap_or_else(|| readers[0].lock().unwrap_or_else(std::sync::PoisonError::into_inner));
            f(&guard)
        })
        .await
        .map_err(|error| AppError::internal(format!("database task failed: {error}")))?
    }
}

pub(crate) fn migrate(conn: &Connection) -> Result<(), AppError> {
    let current: usize = conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))?.try_into().unwrap_or(0);
    if current > MIGRATIONS.len() {
        // A newer version made this database: what it added is left alone, and may not be read.
        tracing::warn!(database = current, known = MIGRATIONS.len(), "the database comes from a newer Vixion");
        return Ok(());
    }
    if current > 0 && current < MIGRATIONS.len() {
        backup(conn, current);
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        let applied = conn.execute_batch(&format!("BEGIN; {sql}; PRAGMA user_version = {}; COMMIT;", index + 1));
        if let Err(error) = applied {
            // Nothing of a failed step stays: the next start tries it again from the same point.
            let _ = conn.execute_batch("ROLLBACK");
            return Err(error.into());
        }
        tracing::info!(version = index + 1, "database migrated");
    }
    Ok(())
}

/// A copy of the database as it was before an update changed it, next to it: the way back if
/// the update goes wrong. Only the latest copy for each version is kept.
fn backup(conn: &Connection, version: usize) {
    let Ok(Some(path)) = conn.query_row("PRAGMA database_list", [], |row| row.get::<_, Option<String>>(2)) else {
        return;
    };
    if path.is_empty() {
        return;
    }
    let target = format!("{path}.before-v{}", version + 1);
    let _ = std::fs::remove_file(&target);
    match conn.execute("VACUUM INTO ?1", [&target]) {
        Ok(_) => tracing::info!(copy = target, "database saved before updating it"),
        Err(error) => tracing::warn!(%error, "can't save the database before updating it"),
    }
}

/// How many daily copies of the database are kept.
const DAILY_COPIES: usize = 3;

/// Saves the database in `folder` when the last copy is a day old, and drops the copies past the
/// last few. Returns whether it saved one. The copy is whole: it is written aside, then renamed.
pub fn back_up_daily(conn: &Connection, folder: &Path, now: i64) -> Result<bool, AppError> {
    // `vixion-2026-12-21.db`: names sort by age.
    let mut days: Vec<String> = match std::fs::read_dir(folder) {
        Ok(entries) => entries
            .filter_map(|entry| {
                let name = entry.ok()?.file_name().into_string().ok()?;
                Some(name.strip_prefix("vixion-")?.strip_suffix(".db")?.to_owned())
            })
            .collect(),
        Err(_) => Vec::new(),
    };
    let mut today = crate::recorder::storage::folder_stamp(now);
    today.truncate(10);
    if days.contains(&today) {
        return Ok(false);
    }
    std::fs::create_dir_all(folder)?;
    let partial = folder.join("partial");
    match std::fs::remove_file(&partial) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
        _ => {}
    }
    conn.execute("VACUUM INTO ?1", [partial.to_string_lossy()])?;
    std::fs::rename(&partial, folder.join(format!("vixion-{today}.db")))?;
    days.push(today);
    days.sort_unstable_by(|a, b| b.cmp(a));
    for day in days.iter().skip(DAILY_COPIES) {
        std::fs::remove_file(folder.join(format!("vixion-{day}.db")))?;
    }
    Ok(true)
}

/// A fresh id for a recording: random, so one never takes the id of a deleted one, and below
/// 2^53 so that JavaScript reads it exactly.
pub fn random_id() -> i64 {
    let id = u64::from_le_bytes(crate::crypto::random_bytes::<8>()) & ((1 << 53) - 1);
    i64::try_from(id.max(1)).unwrap_or(1)
}

/// Milliseconds since the Unix epoch: the only time format stored.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_migration_applies_once_in_order() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap();
        assert_eq!(version, i64::try_from(MIGRATIONS.len()).unwrap());
        // Starting again changes nothing.
        migrate(&conn).unwrap();
    }

    #[tokio::test]
    async fn a_reader_saves_the_database_once_a_day() {
        let dir = std::env::temp_dir().join(format!("vixion-backup-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = Db::open(&dir.join("vixion.db")).unwrap();
        let folder = dir.join("backups");
        for (day, saved) in [(1, true), (1, false), (2, true), (3, true), (4, true)] {
            let folder = folder.clone();
            let done = db.read(move |conn| back_up_daily(conn, &folder, day * 86_400_000 + 5)).await.unwrap();
            assert_eq!(done, saved, "day {day}");
        }
        let mut names: Vec<_> = std::fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(names, ["vixion-1970-01-03.db", "vixion-1970-01-04.db", "vixion-1970-01-05.db"]);
        let copy = Connection::open(folder.join("vixion-1970-01-05.db")).unwrap();
        let version: i64 = copy.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap();
        assert_eq!(version, i64::try_from(MIGRATIONS.len()).unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn upgrading_preserves_sessions_and_the_audit_actor() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        for sql in &MIGRATIONS[..8] {
            conn.execute_batch(sql).unwrap();
        }
        conn.execute_batch(
            "PRAGMA user_version=8;
            INSERT INTO roles(id,name,created_at) VALUES(1,'user',0);
            INSERT INTO users(id,username,password_hash,role_id,created_at) VALUES(1,'alice','',1,0);
            INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(x'01',1,0,5000),(x'02',1,0,9000);
            INSERT INTO audit_log(user_id,action,created_at) VALUES(1,'role.create',0);",
        )
        .unwrap();
        migrate(&conn).unwrap();
        let count:i64=conn.query_row("SELECT COUNT(DISTINCT public_id) FROM sessions WHERE token_hash IN (x'01',x'02') AND length(public_id)=32",[],|row|row.get(0)).unwrap();
        assert_eq!(count, 2);
        conn.execute("DELETE FROM users", []).unwrap();
        let actor: String =
            conn.query_row("SELECT actor FROM audit_log WHERE user_id IS NULL", [], |row| row.get(0)).unwrap();
        assert_eq!(actor, "alice");
    }

    #[test]
    fn recordings_are_renumbered_with_their_chapters() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for sql in &MIGRATIONS[..4] {
            conn.execute_batch(sql).unwrap();
        }
        conn.execute_batch(
            "PRAGMA user_version = 4;
             INSERT INTO streamers (id, twitch_id, login, display_name, created_at) VALUES (1, 't', 'a', 'A', 0);
             INSERT INTO streams (id, streamer_id, twitch_stream_id, status, started_at, dir)
                 VALUES (1, 1, 's1', 'done', 0, 'd1'), (2, 1, 's2', 'done', 0, 'd2');
             INSERT INTO stream_chapters (stream_id, at_ms, title) VALUES (1, 0, 'one'), (2, 0, 'two');",
        )
        .unwrap();
        migrate(&conn).unwrap();
        let small: i64 = conn.query_row("SELECT COUNT(*) FROM streams WHERE id <= 2", [], |row| row.get(0)).unwrap();
        assert_eq!(small, 0);
        let joined: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM streams s JOIN stream_chapters c ON c.stream_id = s.id
                 WHERE (s.dir = 'd1' AND c.title = 'one') OR (s.dir = 'd2' AND c.title = 'two')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(joined, 2);
        let max: i64 = conn.query_row("SELECT MAX(id) FROM streams", [], |row| row.get(0)).unwrap();
        assert!(max < 1 << 53);
    }

    #[test]
    fn random_ids_fit_javascript() {
        for _ in 0..1000 {
            let id = random_id();
            assert!((1..1 << 53).contains(&id));
        }
    }

    #[test]
    fn an_older_database_keeps_its_rows() {
        let dir = std::env::temp_dir().join(format!("vixion-migrate-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("vixion.db");
        let _ = std::fs::remove_file(&path);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(&format!("BEGIN; {}; PRAGMA user_version = 1; COMMIT;", MIGRATIONS[0])).unwrap();
            conn.execute("INSERT INTO settings (key, value) VALUES ('app', '{\"retention_days\":0}')", []).unwrap();
        }
        let conn = Connection::open(&path).unwrap();
        migrate(&conn).unwrap();
        let kept: String =
            conn.query_row("SELECT value FROM settings WHERE key = 'app'", [], |row| row.get(0)).unwrap();
        assert!(kept.contains("\"retention_days\":0"));
        assert!(dir.join("vixion.db.before-v2").is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
