//! A viewer's lists and playback history, independent of shared retention.

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use super::streams::{SUMMARY_COLUMNS, SUMMARY_FROM, StreamSummary, TRASH_FROM, summary_from_row};
use crate::app::AppState;
use crate::auth::CurrentUser;
use crate::db::now_ms;
use crate::error::{AppError, AppResult};

#[derive(Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum View {
    #[default]
    All,
    Resume,
    History,
    Favorites,
    Later,
    Moments,
    /// The latest recordings of every streamer being recorded, for the home page.
    Latest,
    /// Deleted less than a day ago, for those who may delete.
    Trash,
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Filter {
    view: View,
    q: String,
    sort: Sort,
    /// A category, exactly.
    game: String,
    /// Started at most this many days ago; zero is any time.
    days: u16,
    /// Expiring within two days.
    expiring: bool,
    offset: u32,
    limit: Option<u8>,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Sort {
    /// The view's own order: latest first, or last watched first.
    #[default]
    Latest,
    Oldest,
    Largest,
    Longest,
}

#[derive(Serialize)]
struct Item {
    #[serde(flatten)]
    stream: StreamSummary,
    login: String,
    name: String,
    avatar_url: Option<String>,
}

#[derive(Serialize)]
pub struct Page {
    items: Vec<Item>,
    more: bool,
}

/// How long before it goes a recording counts as expiring soon.
const EXPIRING_MS: i64 = 48 * 3_600_000;

fn page(conn: &Connection, user: i64, filter: &Filter) -> AppResult<Page> {
    let condition = match filter.view {
        View::All | View::Latest | View::Trash => "1",
        View::Resume => "l.position_ms BETWEEN 10000 AND s.duration_ms - 20000",
        View::History => "l.watched_at IS NOT NULL",
        View::Favorites => "l.favorite = 1",
        View::Later => "l.later = 1",
        View::Moments => "EXISTS (SELECT 1 FROM moments m WHERE m.user_id = ?2 AND m.stream_id = s.id)",
    };
    // Start from the viewer's rows for personal lists, including the small home page query.
    let from = match filter.view {
        View::All | View::Moments => SUMMARY_FROM,
        View::Trash => TRASH_FROM,
        View::Latest => {
            "streamers r JOIN shown_streams s ON r.monitored = 1 AND s.id IN (
                SELECT id FROM shown_streams WHERE streamer_id = r.id AND status != 'recording'
                ORDER BY started_at DESC, part DESC, id DESC LIMIT 6)
             LEFT JOIN library l ON l.stream_id = s.id AND l.user_id = ?2"
        }
        _ => "library l JOIN shown_streams s ON s.id = l.stream_id AND l.user_id = ?2",
    };
    let order = match filter.view {
        _ if !matches!(filter.sort, Sort::Latest) => match filter.sort {
            Sort::Largest => "s.size_bytes DESC, s.started_at DESC",
            Sort::Longest => "s.duration_ms DESC, s.started_at DESC",
            _ => "s.started_at ASC",
        },
        View::Resume | View::History => "l.watched_at DESC, s.started_at DESC",
        View::Trash => "s.trashed_at DESC",
        _ => "s.started_at DESC",
    };
    let now = now_ms();
    let since = if filter.days == 0 { 0 } else { now - i64::from(filter.days) * 86_400_000 };
    // Already bounded by the number of streamers, and a page would leave some of them without any.
    let limit = match filter.view {
        View::Latest => u32::MAX - 1,
        _ => u32::from(filter.limit.unwrap_or(24).clamp(1, 48)),
    };
    let mut statement = conn.prepare_cached(&format!(
        "SELECT {SUMMARY_COLUMNS}, st.login, st.display_name, st.avatar_url
         FROM {from} JOIN streamers st ON s.streamer_id = st.id
         WHERE s.status != 'recording' AND {condition}
           AND (?1 = '' OR instr(fold(s.title), ?1) OR instr(fold(s.game), ?1)
                OR instr(fold(st.login), ?1) OR instr(fold(st.display_name), ?1))
           AND (?5 = '' OR s.game = ?5) AND s.started_at >= ?6
           AND (NOT ?7 OR (s.keep_forever = 0 AND COALESCE(st.retention_days, ?8) > 0
                AND s.started_at + COALESCE(st.retention_days, ?8) * 86400000 <= ?9))
         ORDER BY {order}, s.part DESC, s.id DESC LIMIT ?3 OFFSET ?4"
    ))?;
    let values = params![
        filter.q.trim().to_lowercase(),
        user,
        limit + 1,
        filter.offset,
        filter.game,
        since,
        filter.expiring,
        crate::settings::retention_days(),
        now + EXPIRING_MS,
    ];
    let rows = statement.query_map(values, |row| {
        Ok(Item { stream: summary_from_row(row)?, login: row.get(24)?, name: row.get(25)?, avatar_url: row.get(26)? })
    })?;
    let mut items = rows.collect::<Result<Vec<_>, _>>()?;
    let more = items.len() > limit as usize;
    items.truncate(limit as usize);
    Ok(Page { items, more })
}

pub async fn list(
    State(app): State<AppState>,
    user: CurrentUser,
    Query(filter): Query<Filter>,
) -> AppResult<Json<Page>> {
    user.require("streams.view")?;
    if matches!(filter.view, View::Trash) {
        user.require("streams.delete")?;
    }
    if filter.q.chars().count() > 128 || filter.game.chars().count() > 128 {
        return Err(AppError::bad_request("invalid_search", "Search is too long"));
    }
    app.db.read(move |conn| page(conn, user.id, &filter)).await.map(Json)
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    // A cookie can change when someone signs in from another tab.
    owner: i64,
    favorite: Option<bool>,
    later: Option<bool>,
    position_ms: Option<i64>,
    watched_ms: Option<i64>,
}

fn save(conn: &Connection, user: i64, id: i64, change: &Change) -> AppResult<()> {
    if change.position_ms.is_some_and(|at| at < 0)
        || (change.favorite.is_none() && change.later.is_none() && change.position_ms.is_none())
    {
        return Err(AppError::bad_request("invalid_change", "Invalid library update"));
    }
    // A progress update can arrive while a list is being edited on another device.
    let changed = conn.execute(
        "INSERT INTO library(user_id, stream_id, favorite, later, position_ms, watched_at)
         SELECT ?1, id, COALESCE(?3,0), COALESCE(?4,0), min(?5,duration_ms), ?6
         FROM shown_streams WHERE id = ?2 AND status != 'recording'
         ON CONFLICT(user_id,stream_id) DO UPDATE SET
            favorite = COALESCE(?3, favorite), later = COALESCE(?4, later),
            position_ms = COALESCE(excluded.position_ms, position_ms),
            watched_at = CASE WHEN ?5 IS NULL THEN watched_at ELSE excluded.watched_at END",
        params![
            user,
            id,
            change.favorite,
            change.later,
            change.position_ms,
            change.position_ms.filter(|at| *at > 0).map(|_| now_ms())
        ],
    )?;
    if changed == 0 {
        return Err(AppError::not_found());
    }
    Ok(())
}

pub async fn update(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(change): Json<Change>,
) -> AppResult<StatusCode> {
    user.require("streams.view")?;
    if user.id != change.owner {
        return Err(AppError::forbidden());
    }
    app.db
        .write(move |conn| {
            let tx = conn.transaction()?;
            if let Some(ms) = change.watched_ms {
                crate::statistics::watch(&tx, user.id, id, ms, now_ms())?;
            }
            if change.position_ms.is_some()
                || change.favorite.is_some()
                || change.later.is_some()
                || change.watched_ms.is_none()
            {
                save(&tx, user.id, id, &change)?;
            }
            tx.commit()?;
            Ok(())
        })
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_are_private_and_follow_the_recording() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
        crate::db::add_functions(&conn).unwrap();
        crate::db::migrate(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO roles(id,name,created_at) VALUES(1,'user',0);
          INSERT INTO users(id,username,password_hash,role_id,created_at) VALUES(1,'a','',1,0),(2,'b','',1,0);
          INSERT INTO streamers(id,twitch_id,login,display_name,created_at) VALUES(1,'1','alice','Alice',0);
          INSERT INTO streams(id,streamer_id,twitch_stream_id,status,started_at,duration_ms,dir)
           VALUES(1,1,'10','done',0,60000,'a'),(2,1,'20','recording',1,60000,'b'),(3,1,'30','done',2,60000,'c');",
        )
        .unwrap();
        let count = |user, view| page(&conn, user, &Filter { view, ..Filter::default() }).unwrap().items.len();
        conn.execute("INSERT INTO moments(user_id,stream_id,title,note,start_ms) VALUES(1,1,'Intro','',0)", [])
            .unwrap();
        assert_eq!(count(1, View::Moments), 1);
        assert_eq!(count(2, View::Moments), 0);
        let favorite = Change { favorite: Some(true), ..Change::default() };
        assert!(save(&conn, 1, 2, &favorite).is_err());
        save(&conn, 1, 1, &favorite).unwrap();
        assert_eq!(count(1, View::History), 0);
        save(&conn, 1, 1, &Change { position_ms: Some(15000), ..Change::default() }).unwrap();
        assert_eq!(count(1, View::Favorites), 1);
        assert_eq!(count(2, View::Favorites), 0);
        assert_eq!(count(1, View::Resume), 1);
        assert_eq!(count(2, View::History), 0);
        save(&conn, 1, 1, &Change { later: Some(true), position_ms: Some(59000), ..Change::default() }).unwrap();
        assert_eq!(count(1, View::Resume), 0);
        assert_eq!(count(1, View::History), 1);
        assert_eq!(count(1, View::Later), 1);
        save(&conn, 1, 1, &Change { position_ms: Some(0), ..Change::default() }).unwrap();
        assert_eq!(count(1, View::History), 0);
        assert_eq!(count(1, View::Favorites), 1);
        assert_eq!(count(1, View::Later), 1);
        assert_eq!(count(1, View::Latest), 2);
        conn.execute("UPDATE streamers SET monitored=0", []).unwrap();
        assert_eq!(count(1, View::Latest), 0);
        let filter = Filter { q: "ALICE".into(), limit: Some(1), ..Filter::default() };
        assert!(page(&conn, 1, &filter).unwrap().more);
        assert!(!page(&conn, 1, &Filter { offset: 1, ..filter }).unwrap().more);
        conn.execute("UPDATE streams SET title='UN ÉTÉ À PARIS' WHERE id=3", []).unwrap();
        let found = page(&conn, 1, &Filter { q: "Été à".into(), ..Filter::default() }).unwrap();
        assert_eq!(found.items.len(), 1);
        conn.execute("UPDATE streams SET game='Chess', size_bytes=9 WHERE id=1", []).unwrap();
        let ids = |filter: &Filter| -> Vec<String> {
            page(&conn, 1, filter).unwrap().items.into_iter().map(|item| item.stream.title().to_owned()).collect()
        };
        conn.execute("UPDATE streams SET title='first' WHERE id=1", []).unwrap();
        assert_eq!(ids(&Filter::default()), ["UN ÉTÉ À PARIS", "first"]);
        for sort in [Sort::Oldest, Sort::Largest] {
            assert_eq!(ids(&Filter { sort, ..Filter::default() }), ["first", "UN ÉTÉ À PARIS"]);
        }
        assert_eq!(ids(&Filter { game: "Chess".into(), ..Filter::default() }), ["first"]);
        assert!(ids(&Filter { days: 7, ..Filter::default() }).is_empty());
        conn.execute("UPDATE streams SET started_at=?1 WHERE id=3", [now_ms()]).unwrap();
        assert_eq!(ids(&Filter { days: 7, ..Filter::default() }), ["UN ÉTÉ À PARIS"]);
        conn.execute("UPDATE streamers SET retention_days=30", []).unwrap();
        assert_eq!(ids(&Filter { expiring: true, ..Filter::default() }), ["first"]);
        conn.execute("DELETE FROM streams WHERE id=1", []).unwrap();
        assert_eq!(count(1, View::Favorites), 0);
    }
}
