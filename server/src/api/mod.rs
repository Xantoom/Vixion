//! The JSON API the interface talks to, under `/api`.

mod access;
mod account;
mod admin;
mod chat_search;
mod library;
mod moments;
mod storage_preview;
mod streamers;
pub(crate) mod streams;

pub use streams::media_resource;

use axum::Router;
use axum::middleware;
use axum::routing::{get, patch, post};

use crate::app::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/setup", get(account::setup_needed).post(account::setup))
        .route("/auth/login", post(account::login))
        .route("/auth/logout", post(account::logout))
        .route("/me", get(account::me).patch(account::update_me))
        .route("/library", get(library::list))
        .route("/library/{id}", patch(library::update))
        .route("/streamers", get(streamers::list).post(streamers::add))
        .route("/streamers/{id}", patch(streamers::update).delete(streamers::remove))
        .route("/channels/{login}", get(streamers::channel))
        .route("/twitch/search", get(streamers::search))
        .route("/streamers/{id}/chat/search", get(chat_search::search))
        .route("/streamers/{id}/stop", post(streamers::stop))
        .route("/streamers/{id}/resume", post(streamers::resume))
        .route("/streams/{id}", get(streams::detail).patch(streams::update).delete(streams::remove))
        .route("/streams/{id}/restore", post(streams::restore))
        .route("/streams/{id}/chat", get(streams::chat_window))
        .route("/streams/{id}/chat/search", get(streams::search_chat))
        .route("/streams/{id}/chat/activity", get(streams::activity))
        .route("/streams/{id}/chatters", get(streams::chatters))
        .route("/streams/{id}/viewers", get(streams::viewers))
        .route("/streams/{id}/moments", get(moments::list).post(moments::create))
        .route("/streams/{id}/moments/{moment}", axum::routing::put(moments::edit).delete(moments::remove))
        .route("/streams/{id}/chat-assets", get(streamers::chat_assets))
        .route("/streams/{id}/chat.json", get(streams::chat_json))
        .route("/streams/{id}/chat.ass", get(streams::chat_ass))
        .route("/streams/{id}/thumbnail", get(streams::thumbnail))
        .route("/stats", get(admin::stats))
        .route("/stats/history", get(crate::statistics::history))
        .route("/settings", get(admin::get_settings).put(admin::put_settings).patch(admin::put_settings))
        .route("/settings/storage", get(storage_preview::preview))
        .route("/sessions", get(access::sessions))
        .route("/sessions/revoke", post(access::revoke))
        .route("/audit", get(access::audit))
        .route("/users", get(admin::list_users).post(admin::create_user))
        .route("/users/{id}", patch(admin::update_user).delete(admin::delete_user))
        .route("/roles", get(admin::list_roles).post(admin::create_role))
        .route("/roles/{id}", patch(admin::update_role).delete(admin::delete_role))
        .route("/logs", get(admin::logs))
        .route("/logs/live", get(admin::logs_live))
        .route("/alerts", get(admin::alerts))
        .route("/alerts/{id}/dismiss", post(admin::dismiss_alert))
        .layer(middleware::from_fn(crate::auth::require_app_header))
        .layer(middleware::from_fn(revalidate))
        // Fast Brotli or gzip for JSON: low CPU on small servers while shrinking busy chats dramatically.
        .layer(tower_http::compression::CompressionLayer::new().quality(tower_http::CompressionLevel::Fastest))
}

/// JSON answers carry an ETag, and the browser revalidates them: a page refreshed every few
/// seconds gets an empty 304 when nothing changed instead of the same list again.
/// Largest answer given an `ETag`.
const ETAG_LIMIT: u64 = 16 << 20;

async fn revalidate(request: axum::extract::Request, next: middleware::Next) -> axum::response::Response {
    use axum::http::{HeaderValue, Method, StatusCode, header};
    use axum::response::IntoResponse as _;

    let conditional = request.method() == Method::GET;
    let asked = request.headers().get(header::IF_NONE_MATCH).cloned();
    let response = next.run(request).await;
    let json = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("application/json"));
    // Files to save (chat downloads) and answers that set their own caching are left alone.
    if !conditional
        || response.status() != StatusCode::OK
        || !json
        || response.headers().contains_key(header::CONTENT_DISPOSITION)
        || response.headers().contains_key(header::CACHE_CONTROL)
    {
        return response;
    }
    // An answer too large (or of unknown size) to hash in memory goes as it is, untagged.
    if axum::body::HttpBody::size_hint(response.body()).upper().is_none_or(|size| size > ETAG_LIMIT) {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, usize::try_from(ETAG_LIMIT).unwrap_or(usize::MAX)).await else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let digest = crate::crypto::sha256(&bytes);
    let tag = format!("W/\"{}\"", digest[..12].iter().map(|b| format!("{b:02x}")).collect::<String>());
    let Ok(value) = HeaderValue::from_str(&tag) else {
        return axum::response::Response::from_parts(parts, axum::body::Body::from(bytes));
    };
    parts.headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    parts.headers.insert(header::ETAG, value.clone());
    if asked.is_some_and(|asked| asked == value) {
        parts.status = StatusCode::NOT_MODIFIED;
        parts.headers.remove(header::CONTENT_LENGTH);
        return axum::response::Response::from_parts(parts, axum::body::Body::empty());
    }
    axum::response::Response::from_parts(parts, axum::body::Body::from(bytes))
}

/// Accepts a JSON body field that may be absent (leave as is) or null (clear).
pub(crate) fn double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: serde::Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    serde::Deserialize::deserialize(deserializer).map(Some)
}
