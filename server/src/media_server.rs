//! Serving recordings: byte ranges straight from disk, behind signed links.
//!
//! The media routes carry no cookie and need none: a link is valid for one recording until it
//! expires, which is what lets them live on another origin than the interface (so a Cloudflare
//! Tunnel in front of the interface never carries video).

use axum::Router;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde::Deserialize;

use crate::app::AppState;
use crate::error::{AppError, AppResult};
use crate::media::fmp4::{Excerpt, FragmentIndex};
use crate::recorder::storage;

const CHUNK: usize = 256 * 1024;

/// Seek indexes of recordings being written, by stream, extended as they grow.
type LiveIndexes = std::sync::Mutex<std::collections::HashMap<i64, std::sync::Arc<std::sync::Mutex<FragmentIndex>>>>;

fn live_indexes() -> &'static LiveIndexes {
    static INDEXES: std::sync::OnceLock<LiveIndexes> = std::sync::OnceLock::new();
    INDEXES.get_or_init(Default::default)
}

/// Lets a recording's seek index go once its part is closed: a finished file carries its own.
pub fn forget_live_index(id: i64) {
    if let Ok(mut indexes) = live_indexes().lock() {
        indexes.remove(&id);
    }
}

/// `length` bytes of `file` from `start`, read a chunk at a time. Each chunk leaves the disk cache
/// once read for bulk media transfers: a recording is watched once, and kept cached it would count
/// as the server's memory. Tiny metadata reads (init / index headers) stay warm.
fn file_stream(
    file: std::fs::File,
    start: u64,
    length: u64,
    excerpt: Option<Excerpt>,
) -> impl futures_util::Stream<Item = std::io::Result<bytes::Bytes>> + Send {
    let drop = length > 64 * 1024;
    let source = std::sync::Arc::new((file, excerpt));
    futures_util::stream::try_unfold((source, start, length), move |(source, at, left)| async move {
        if left == 0 {
            return Ok(None);
        }
        let size = usize::try_from(left.min(CHUNK as u64)).unwrap_or(CHUNK);
        let reader = std::sync::Arc::clone(&source);
        let chunk = tokio::task::spawn_blocking(move || -> std::io::Result<bytes::Bytes> {
            use std::os::unix::fs::FileExt as _;
            let (file, excerpt) = &*reader;
            let mut buffer = vec![0u8; size];
            let read = file.read_at(&mut buffer, at)?;
            if read == 0 {
                return Err(std::io::ErrorKind::UnexpectedEof.into());
            }
            buffer.truncate(read);
            if let Some(excerpt) = excerpt {
                excerpt.retime(at, &mut buffer);
            }
            if drop {
                crate::system::drop_cache(file, at, read as u64);
            }
            Ok(bytes::Bytes::from(buffer))
        })
        .await
        .map_err(std::io::Error::other)??;
        let read = chunk.len() as u64;
        crate::statistics::served(chunk.len());
        Ok(Some((chunk, (source, at + read, left - read))))
    })
}

/// The recording's whole fragments so far and an index of them: (bytes of the file served, index).
async fn live_view(id: i64, path: std::path::PathBuf) -> AppResult<(u64, bytes::Bytes)> {
    let index = {
        let mut indexes = live_indexes().lock().map_err(|_| AppError::internal("index lock"))?;
        if indexes.len() > 16 {
            indexes.clear();
        }
        std::sync::Arc::clone(indexes.entry(id).or_default())
    };
    tokio::task::spawn_blocking(move || -> std::io::Result<(u64, bytes::Bytes)> {
        let file = std::fs::File::open(&path)?;
        let length = file.metadata()?.len();
        let mut index = index.lock().map_err(|_| std::io::Error::other("index lock"))?;
        index.extend(&file, length)?;
        Ok((index.complete, bytes::Bytes::from(index.mfra())))
    })
    .await
    .map_err(|error| AppError::internal(error.to_string()))?
    .map_err(AppError::from)
}

/// Cached playback indexes for finished recordings (up to 8 entries, idle evicted after 10 min)
/// so reopening a VOD or hovering its timeline avoids re-reading `moov` and `mfra` on disk.
type PlaybackCache = std::sync::Mutex<
    std::collections::HashMap<
        (i64, u64),
        (std::sync::Arc<crate::media::fmp4::PlaybackIndex>, bytes::Bytes, std::time::Instant),
    >,
>;

fn playback_cache() -> &'static PlaybackCache {
    static CACHE: std::sync::OnceLock<PlaybackCache> = std::sync::OnceLock::new();
    CACHE.get_or_init(Default::default)
}

async fn load_playback_index(
    id: i64,
    growing: bool,
    file: std::fs::File,
    on_disk: u64,
    tail: bytes::Bytes,
) -> AppResult<(std::sync::Arc<crate::media::fmp4::PlaybackIndex>, bytes::Bytes)> {
    if !growing
        && let Ok(mut map) = playback_cache().lock()
        && let Some((index, json, used)) = map.get_mut(&(id, on_disk))
    {
        *used = std::time::Instant::now();
        return Ok((std::sync::Arc::clone(index), json.clone()));
    }
    let (index, json) = tokio::task::spawn_blocking(move || -> Result<_, AppError> {
        let index = crate::media::fmp4::read_playback_index(
            &file,
            on_disk,
            (!tail.is_empty()).then_some(tail.as_ref()),
            growing.then_some(on_disk),
        )?;
        let json = index.to_wire_json().map_err(|error| AppError::internal(error.to_string()))?;
        Ok((std::sync::Arc::new(index), bytes::Bytes::from(json)))
    })
    .await
    .map_err(|error| AppError::internal(error.to_string()))??;
    if !growing && let Ok(mut map) = playback_cache().lock() {
        let idle = std::time::Duration::from_secs(10 * 60);
        map.retain(|&(cached_id, _), (_, _, used)| cached_id != id && used.elapsed() < idle);
        while map.len() >= 8 {
            let Some(oldest) = map.iter().min_by_key(|(_, (_, _, used))| *used).map(|(k, _)| *k) else { break };
            map.remove(&oldest);
        }
        map.insert((id, on_disk), (std::sync::Arc::clone(&index), json.clone(), std::time::Instant::now()));
    }
    Ok((index, json))
}

pub fn router() -> Router<AppState> {
    use tower_http::compression::predicate::{DefaultPredicate, NotForContentType, Predicate as _};
    let compress = tower_http::compression::CompressionLayer::new()
        .quality(tower_http::CompressionLevel::Fastest)
        .compress_when(DefaultPredicate::new().and(NotForContentType::new("video/mp4")));
    Router::new()
        .route("/media/{id}/{user}/{expires}/{signature}/{name}", get(serve).head(serve).options(preflight))
        .route("/media/check", get(check))
        .layer(compress)
}

/// Answers whoever asks whether this port can be reached: the interface's playback check.
async fn check() -> Response {
    let mut response = "vixion".into_response();
    cors(response.headers_mut());
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn cors(headers: &mut HeaderMap) {
    // The signature is the credential; any page holding the link may read it.
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    headers.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges, ETag"),
    );
    headers.insert("cross-origin-resource-policy", HeaderValue::from_static("cross-origin"));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
}

async fn preflight() -> Response {
    let mut response = StatusCode::NO_CONTENT.into_response();
    let headers = response.headers_mut();
    cors(headers);
    headers.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, HEAD, OPTIONS"));
    headers.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("Range, If-Range, If-None-Match"));
    headers.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400"));
    response
}

#[derive(Deserialize)]
pub struct MediaQuery {
    #[serde(default)]
    dl: Option<u8>,
    #[serde(default)]
    index: Option<u8>,
    #[serde(default)]
    hls: Option<u8>,
    #[serde(default)]
    frame: Option<u64>,
    /// With `dl`, only what is between two times, in milliseconds.
    #[serde(default)]
    from: Option<i64>,
    #[serde(default)]
    to: Option<i64>,
}

/// Parses a single `bytes=a-b`, `bytes=a-` or `bytes=-n` range against a length.
fn parse_range(value: &str, length: u64) -> Option<(u64, u64)> {
    let spec = value.strip_prefix("bytes=")?;
    if spec.contains(',') || length == 0 {
        return None;
    }
    let (start, end) = spec.split_once('-')?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let suffix: u64 = suffix.parse().ok()?;
            (length.saturating_sub(suffix), length - 1)
        }
        (start, "") => (start.parse().ok()?, length - 1),
        (start, end) => (start.parse().ok()?, end.parse::<u64>().ok()?.min(length - 1)),
    };
    (start <= end && start < length).then_some((start, end))
}

async fn serve(
    State(app): State<AppState>,
    method: Method,
    Path((id, user, expires, signature, name)): Path<(i64, i64, i64, String, String)>,
    Query(query): Query<MediaQuery>,
    request_headers: HeaderMap,
) -> Response {
    let link = Link { id, user, expires, signature, download: query.dl.is_some() };
    match serve_file(&app, &method, &link, &name, &query, &request_headers).await {
        Ok(response) => response,
        Err(error) => {
            let mut response = error.into_response();
            cors(response.headers_mut());
            response
        }
    }
}

struct Link {
    id: i64,
    user: i64,
    expires: i64,
    signature: String,
    download: bool,
}

/// Whether the link's owner may still watch (or download): their account read at most every
/// half minute, since a player asks for many ranges.
async fn still_allowed(app: &AppState, user: i64, download: bool) -> AppResult<bool> {
    type Seen = std::sync::Mutex<std::collections::HashMap<i64, (std::time::Instant, bool, bool)>>;
    static SEEN: std::sync::OnceLock<Seen> = std::sync::OnceLock::new();
    let seen = SEEN.get_or_init(Default::default);
    let cached = seen.lock().ok().and_then(|map| map.get(&user).copied());
    let (view, dl) = match cached {
        Some((at, view, dl)) if at.elapsed() < std::time::Duration::from_secs(30) => (view, dl),
        _ => {
            let account = app.db.read(move |conn| crate::auth::load_user(conn, user)).await?;
            let rights = account.map_or((false, false), |account| {
                (account.can("streams.view"), account.can("streams.view") && account.can("streams.download"))
            });
            if let Ok(mut map) = seen.lock() {
                if map.len() > 1000 {
                    map.clear();
                }
                map.insert(user, (std::time::Instant::now(), rights.0, rights.1));
            }
            rights
        }
    };
    Ok(if download { dl } else { view })
}

/// Stream location cached briefly for finished recordings so repeated range requests avoid SQLite.
async fn locate_media(app: &AppState, id: i64) -> AppResult<(String, i64, String)> {
    type Located = std::sync::Mutex<std::collections::HashMap<i64, (std::time::Instant, String, i64, String)>>;
    static LOCATED: std::sync::OnceLock<Located> = std::sync::OnceLock::new();
    let cache = LOCATED.get_or_init(Default::default);
    if let Some((at, dir, part, status)) = cache.lock().ok().and_then(|map| map.get(&id).cloned())
        && at.elapsed() < std::time::Duration::from_secs(30)
    {
        return Ok((dir, part, status));
    }
    let (dir, part, status): (String, i64, String) = app
        .db
        .read(move |conn| {
            Ok(conn.query_row("SELECT dir, part, status FROM shown_streams WHERE id = ?1", [id], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?)
        })
        .await?;
    if status != "recording"
        && let Ok(mut map) = cache.lock()
    {
        if map.len() > 1000 {
            map.clear();
        }
        map.insert(id, (std::time::Instant::now(), dir.clone(), part, status.clone()));
    }
    Ok((dir, part, status))
}

fn hls_playlist(name: &str, index: &crate::media::fmp4::PlaybackIndex, growing: bool) -> String {
    use std::fmt::Write as _;

    let encoded: String = name
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-') {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect();
    let max_secs = index
        .fragments
        .windows(2)
        .map(|pair| (pair[1].0 - pair[0].0).max(1000))
        .max()
        .map_or(4, |ms| ((ms + 999) / 1000).max(2));
    let mut out = String::with_capacity(256 + index.fragments.len() * 64);
    let _ = writeln!(out, "#EXTM3U");
    let _ = writeln!(out, "#EXT-X-VERSION:7");
    let _ = writeln!(out, "#EXT-X-TARGETDURATION:{max_secs}");
    let _ = writeln!(out, "#EXT-X-MEDIA-SEQUENCE:0");
    if !growing {
        let _ = writeln!(out, "#EXT-X-PLAYLIST-TYPE:VOD");
    }
    let _ = writeln!(out, "#EXT-X-MAP:URI=\"{encoded}\",BYTERANGE=\"{}@0\"", index.init_end);
    for (i, &(time_ms, offset, len)) in index.fragments.iter().enumerate() {
        let next_ms = index.fragments.get(i + 1).map_or(index.duration_ms, |&(t, _, _)| t);
        let dur_secs = ((next_ms - time_ms).max(100) as f64) / 1000.0;
        let _ = writeln!(out, "#EXTINF:{dur_secs:.3},");
        let _ = writeln!(out, "#EXT-X-BYTERANGE:{len}@{offset}");
        let _ = writeln!(out, "{encoded}");
    }
    if !growing {
        let _ = writeln!(out, "#EXT-X-ENDLIST");
    }
    out
}

/// Has the browser save the answer under a name.
fn attach(headers: &mut HeaderMap, name: &str) {
    let ascii: String =
        name.chars().map(|c| if c.is_ascii_graphic() && c != '"' && c != '\\' { c } else { '_' }).collect();
    if let Ok(value) = HeaderValue::from_str(&format!("attachment; filename=\"{ascii}\"")) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }
}

/// Sends part of a recording as a file, made on the way: nothing is written on the server.
async fn serve_excerpt(file: std::fs::File, length: u64, from: i64, to: i64, name: &str) -> AppResult<Response> {
    let (file, excerpt) = tokio::task::spawn_blocking(move || {
        let excerpt = Excerpt::new(&file, length, from, to)?;
        Ok::<_, std::io::Error>((file, excerpt))
    })
    .await
    .map_err(|error| AppError::internal(error.to_string()))?
    .map_err(|error| match error.kind() {
        std::io::ErrorKind::InvalidData => AppError::bad_request("invalid_clip", "nothing to export there"),
        _ => error.into(),
    })?;
    let media = excerpt.media.end - excerpt.media.start;
    let mut headers = HeaderMap::new();
    cors(&mut headers);
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("video/mp4"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::CONTENT_LENGTH,
        HeaderValue::from(excerpt.head.len() as u64 + media + excerpt.tail.len() as u64),
    );
    attach(&mut headers, name);
    let once = |bytes: Vec<u8>| futures_util::stream::iter([Ok::<_, std::io::Error>(bytes::Bytes::from(bytes))]);
    let (head, tail, start) = (once(excerpt.head.clone()), once(excerpt.tail.clone()), excerpt.media.start);
    let media = file_stream(file, start, media, Some(excerpt));
    let body = futures_util::StreamExt::chain(futures_util::StreamExt::chain(head, media), tail);
    Ok((StatusCode::OK, headers, Body::from_stream(body)).into_response())
}

async fn serve_file(
    app: &AppState,
    method: &Method,
    link: &Link,
    name: &str,
    query: &MediaQuery,
    request_headers: &HeaderMap,
) -> AppResult<Response> {
    let Link { id, user, expires, ref signature, download } = *link;
    let resource = crate::api::media_resource(id, user, download);
    if !app.keys.verify_media(&resource, expires, signature) {
        return Err(AppError::new(StatusCode::FORBIDDEN, "expired_link", "this link expired: reload the page"));
    }
    if !still_allowed(app, user, download).await? {
        return Err(AppError::forbidden());
    }
    let (dir, part, status) = locate_media(app, id).await?;
    let folder = storage::stream_dir(&app.config.streams_dir(), &dir).ok_or_else(AppError::not_found)?;
    let path = folder.join(storage::video_file(part));
    let file = tokio::fs::File::open(&path).await?;
    let meta = file.metadata().await?;
    let growing = status == "recording";
    if !growing {
        forget_live_index(id);
    }
    // A recording still being written is served as a whole file: its fragments so far, then an index.
    let (on_disk, tail) = if growing { live_view(id, path.clone()).await? } else { (meta.len(), bytes::Bytes::new()) };

    let modified = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |elapsed| elapsed.as_secs());
    let length = on_disk + tail.len() as u64;
    let etag = format!("\"{length:x}-{modified:x}\"");

    // Native playback helpers: fragment index JSON, HLS byte-range playlist, and single-keyframe preview.
    if !download && (query.index.is_some() || query.hls.is_some()) {
        let kind_tag = if query.hls.is_some() { "hls" } else { "idx" };
        let sub_etag = format!("\"{kind_tag}-{length:x}-{modified:x}\"");
        let mut headers = HeaderMap::new();
        cors(&mut headers);
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static(if growing { "no-store" } else { "private, max-age=86400" }),
        );
        if !growing && let Ok(value) = HeaderValue::from_str(&sub_etag) {
            headers.insert(header::ETAG, value);
        }
        if !growing
            && request_headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()) == Some(sub_etag.as_str())
        {
            return Ok((StatusCode::NOT_MODIFIED, headers).into_response());
        }
        let (index, json) = load_playback_index(id, growing, file.into_std().await, on_disk, tail).await?;
        if query.hls.is_some() {
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/vnd.apple.mpegurl"));
            return Ok((StatusCode::OK, headers, hls_playlist(name, &index, growing)).into_response());
        }
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
        return Ok((StatusCode::OK, headers, json).into_response());
    }
    if !download && let Some(offset) = query.frame {
        let frame_etag = format!("\"f-{offset:x}-{modified:x}\"");
        let mut headers = HeaderMap::new();
        cors(&mut headers);
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("video/mp4"));
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static(if growing { "no-store" } else { "private, max-age=86400" }),
        );
        if !growing && let Ok(value) = HeaderValue::from_str(&frame_etag) {
            headers.insert(header::ETAG, value);
        }
        if !growing
            && request_headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()) == Some(frame_etag.as_str())
        {
            return Ok((StatusCode::NOT_MODIFIED, headers).into_response());
        }
        let cached_meta = (!growing)
            .then(|| {
                playback_cache().lock().ok().and_then(|map| {
                    map.get(&(id, on_disk))
                        .and_then(|(idx, _, _)| idx.video_track.map(|v| (idx.init_end, v, idx.audio_track)))
                })
            })
            .flatten();
        let std_file = file.into_std().await;
        let bytes = tokio::task::spawn_blocking(move || match cached_meta {
            Some((init_end, video, audio)) => {
                crate::media::fmp4::extract_keyframe_fragment_fast(&std_file, on_disk, offset, init_end, video, audio)
            }
            None => crate::media::fmp4::extract_keyframe_fragment(&std_file, on_disk, offset),
        })
        .await
        .map_err(|error| AppError::internal(error.to_string()))?
        .map_err(AppError::from)?;
        return Ok((StatusCode::OK, headers, bytes).into_response());
    }

    if download && let (Some(from), Some(to)) = (query.from, query.to) {
        if growing {
            return Err(AppError::conflict("recording", "stop the recording first"));
        }
        return serve_excerpt(file.into_std().await, on_disk, from, to, name).await;
    }

    let mut headers = HeaderMap::new();
    cors(&mut headers);
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("video/mp4"));
    headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(if growing { "no-store" } else { "private, max-age=86400" }),
    );
    if !growing && let Ok(value) = HeaderValue::from_str(&etag) {
        headers.insert(header::ETAG, value);
    }
    if download {
        attach(&mut headers, name);
    }
    if !growing && request_headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()) == Some(etag.as_str()) {
        return Ok((StatusCode::NOT_MODIFIED, headers).into_response());
    }

    // A range only applies when If-Range (if sent) still names this version of the file.
    let if_range_ok =
        request_headers.get(header::IF_RANGE).and_then(|v| v.to_str().ok()).is_none_or(|value| value == etag);
    let range = request_headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .filter(|_| if_range_ok)
        .map(|value| parse_range(value, length));
    let (status, start, end) = match range {
        None => (StatusCode::OK, 0, length.saturating_sub(1)),
        Some(Some((start, end))) => (StatusCode::PARTIAL_CONTENT, start, end),
        Some(None) => {
            if let Ok(value) = HeaderValue::from_str(&format!("bytes */{length}")) {
                headers.insert(header::CONTENT_RANGE, value);
            }
            return Ok((StatusCode::RANGE_NOT_SATISFIABLE, headers).into_response());
        }
    };
    let size = if length == 0 { 0 } else { end - start + 1 };
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(size));
    if status == StatusCode::PARTIAL_CONTENT
        && let Ok(value) = HeaderValue::from_str(&format!("bytes {start}-{end}/{length}"))
    {
        headers.insert(header::CONTENT_RANGE, value);
    }
    if method == Method::HEAD || size == 0 {
        return Ok((status, headers).into_response());
    }
    // The part on disk, then the part of the index the range covers.
    let from_disk = if start < on_disk { (end + 1).min(on_disk) - start } else { 0 };
    let tail_from = usize::try_from(start.saturating_sub(on_disk)).unwrap_or(0);
    let tail_to = usize::try_from((end + 1).saturating_sub(on_disk)).unwrap_or(0).min(tail.len());
    let tail = tail.slice(tail_from.min(tail_to)..tail_to);
    let tail_stream = futures_util::stream::iter((!tail.is_empty()).then(|| Ok::<_, std::io::Error>(tail)));
    if from_disk == 0 {
        return Ok((status, headers, Body::from_stream(tail_stream)).into_response());
    }
    let disk = file_stream(file.into_std().await, start, from_disk, None);
    let body = Body::from_stream(futures_util::StreamExt::chain(disk, tail_stream));
    Ok((status, headers, body).into_response())
}

#[cfg(test)]
mod tests {
    use super::parse_range;

    #[test]
    fn parses_ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=900-", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=500-5000", 1000), Some((500, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("bytes=0-1,5-6", 1000), None);
    }
}
