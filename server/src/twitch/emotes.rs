//! What a chat replay needs beyond the messages: badge pictures, and the emotes of 7TV, BetterTTV
//! and FrankerFaceZ, which Twitch doesn't mark in the message (its own emotes are in the tags).
//!
//! Lists are fetched per channel and kept an hour: they change rarely and every viewer of a
//! recording asks for the same ones. Expired lists are dropped, not just refreshed. A provider that fails only leaves its emotes out.
//! The global lists of 7TV and BetterTTV are fetched once for every channel, and a list being
//! fetched is waited for rather than fetched a second time.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::api::TwitchApi;

const KEEP: Duration = Duration::from_secs(3600);
/// After a provider failed: asked again soon rather than an hour without its emotes.
const KEEP_INCOMPLETE: Duration = Duration::from_secs(120);
const TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct ChatAssets {
    /// `set/version` to picture and title.
    pub badges: HashMap<String, [String; 2]>,
    /// Word to picture at 1x and 2x, and where it comes from (7TV, BTTV, FFZ).
    pub emotes: HashMap<String, [String; 3]>,
    /// Channels whose messages came through a shared chat: Twitch id to name and picture.
    #[serde(default)]
    pub rooms: HashMap<String, [String; 2]>,
    /// Every provider answered.
    #[serde(skip)]
    pub complete: bool,
}

impl ChatAssets {
    /// Takes the badges and emotes of `other` that aren't there yet; what is there stays, so that
    /// messages keep the picture they were sent with. Returns whether anything was added.
    pub fn add(&mut self, other: &Self) -> bool {
        let before = self.badges.len() + self.emotes.len();
        for (key, badge) in &other.badges {
            if !self.badges.contains_key(key) {
                self.badges.insert(key.clone(), badge.clone());
            }
        }
        for (word, emote) in &other.emotes {
            if !self.emotes.contains_key(word) {
                self.emotes.insert(word.clone(), emote.clone());
            }
        }
        self.badges.len() + self.emotes.len() > before
    }
}

/// When it was fetched, how long it stays, and the assets.
type Cached = (Instant, Duration, Arc<ChatAssets>);

#[derive(Default)]
pub struct ChatAssetCache {
    entries: Mutex<HashMap<String, Cached>>,
    /// Providers' global lists, by address, with when they were fetched.
    globals: Mutex<HashMap<&'static str, (Instant, Arc<Value>)>>,
    /// Held while lists are fetched: a second viewer waits for the first answer.
    fetching: tokio::sync::Mutex<()>,
}

const SEVENTV_GLOBAL: &str = "https://7tv.io/v3/emote-sets/global";
const BTTV_GLOBAL: &str = "https://api.betterttv.net/3/cached/emotes/global";

impl ChatAssetCache {
    /// Lets expired lists go: otherwise every channel ever recorded keeps its emotes for good.
    pub fn purge(&self) {
        if let Ok(mut map) = self.entries.lock() {
            map.retain(|_, (at, keep, _)| at.elapsed() < *keep);
            map.shrink_to_fit();
        }
        if let Ok(mut globals) = self.globals.lock() {
            globals.retain(|_, (at, _)| at.elapsed() < KEEP);
        }
    }

    fn cached(&self, channel_id: &str) -> Option<Arc<ChatAssets>> {
        let (at, keep, assets) = self.entries.lock().ok()?.get(channel_id).cloned()?;
        (at.elapsed() < keep).then_some(assets)
    }

    /// A provider's global list: kept an hour once fetched, None while it fails.
    async fn global(&self, http: &reqwest::Client, url: &'static str) -> Option<Option<Arc<Value>>> {
        let cached = self.globals.lock().ok().and_then(|globals| globals.get(url).cloned());
        if let Some((at, list)) = cached
            && at.elapsed() < KEEP
        {
            return Some(Some(list));
        }
        let list = fetch(http, url).await?.map(Arc::new);
        if let (Some(list), Ok(mut globals)) = (&list, self.globals.lock()) {
            globals.insert(url, (Instant::now(), Arc::clone(list)));
        }
        Some(list)
    }

    pub async fn get(&self, twitch: &TwitchApi, http: &reqwest::Client, channel_id: &str) -> Arc<ChatAssets> {
        if let Some(assets) = self.cached(channel_id) {
            return assets;
        }
        let _fetching = self.fetching.lock().await;
        if let Some(assets) = self.cached(channel_id) {
            return assets;
        }
        let (badges, seventv, bttv, ffz) = tokio::join!(
            twitch.badges(channel_id),
            seventv(self, http, channel_id),
            bttv(self, http, channel_id),
            ffz(http, channel_id),
        );
        let complete = badges.is_ok() && ffz.is_some() && bttv.is_some() && seventv.is_some();
        let mut assets = ChatAssets { badges: badges.unwrap_or_default(), complete, ..ChatAssets::default() };
        // Later sets win a name: the channel's own over globals, 7TV over the older services.
        for set in [ffz, bttv, seventv] {
            assets.emotes.extend(set.unwrap_or_default());
        }
        let assets = Arc::new(assets);
        let keep = if complete { KEEP } else { KEEP_INCOMPLETE };
        if let Ok(mut map) = self.entries.lock() {
            map.retain(|_, (at, keep, _)| at.elapsed() < *keep);
            map.insert(channel_id.to_owned(), (Instant::now(), keep, Arc::clone(&assets)));
        }
        assets
    }
}

/// A provider's answer: Some(None) when it has nothing for this channel, None when it failed.
async fn fetch(http: &reqwest::Client, url: &str) -> Option<Option<Value>> {
    let response = http.get(url).timeout(TIMEOUT).send().await.ok()?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Some(None);
    }
    if !response.status().is_success() {
        return None;
    }
    let bytes = crate::body::read(response, crate::body::JSON).await.ok()?;
    serde_json::from_slice(&bytes).ok().map(Some)
}

fn str_at<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

async fn seventv(
    cache: &ChatAssetCache,
    http: &reqwest::Client,
    channel_id: &str,
) -> Option<Vec<(String, [String; 3])>> {
    let user = format!("https://7tv.io/v3/users/twitch/{channel_id}");
    let (global, channel) = tokio::join!(cache.global(http, SEVENTV_GLOBAL), fetch(http, &user));
    let (global, channel) = (global?, channel?);
    let sets = [global.as_deref(), channel.as_ref().and_then(|user| user.get("emote_set"))];
    sets.into_iter()
        .flatten()
        .filter_map(|set| set.get("emotes")?.as_array())
        .flatten()
        .filter_map(|emote| {
            let name = str_at(emote, "name")?;
            let id = emote.pointer("/data/id").and_then(Value::as_str).or_else(|| str_at(emote, "id"))?;
            let url = |size: u8| format!("https://cdn.7tv.app/emote/{id}/{size}x.webp");
            Some((name.to_owned(), [url(1), url(2), "7TV".to_owned()]))
        })
        .collect::<Vec<_>>()
        .into()
}

async fn bttv(cache: &ChatAssetCache, http: &reqwest::Client, channel_id: &str) -> Option<Vec<(String, [String; 3])>> {
    let user = format!("https://api.betterttv.net/3/cached/users/twitch/{channel_id}");
    let (global, channel) = tokio::join!(cache.global(http, BTTV_GLOBAL), fetch(http, &user));
    let (global, channel) = (global?, channel?);
    let lists = [
        global.as_deref(),
        channel.as_ref().and_then(|user| user.get("sharedEmotes")),
        channel.as_ref().and_then(|user| user.get("channelEmotes")),
    ];
    lists
        .into_iter()
        .flatten()
        .filter_map(Value::as_array)
        .flatten()
        .filter_map(|emote| {
            let (name, id) = (str_at(emote, "code")?, str_at(emote, "id")?);
            let url = |size: u8| format!("https://cdn.betterttv.net/emote/{id}/{size}x");
            Some((name.to_owned(), [url(1), url(2), "BTTV".to_owned()]))
        })
        .collect::<Vec<_>>()
        .into()
}

async fn ffz(http: &reqwest::Client, channel_id: &str) -> Option<Vec<(String, [String; 3])>> {
    let url = format!("https://api.betterttv.net/3/cached/frankerfacez/users/twitch/{channel_id}");
    let Some(list) = fetch(http, &url).await? else { return Some(Vec::new()) };
    list.as_array()
        .into_iter()
        .flatten()
        .filter_map(|emote| {
            let name = str_at(emote, "code")?;
            let images = emote.get("images")?;
            let small = str_at(images, "1x")?.to_owned();
            let large = str_at(images, "2x").map_or_else(|| small.clone(), str::to_owned);
            Some((name.to_owned(), [small, large, "FFZ".to_owned()]))
        })
        .collect::<Vec<_>>()
        .into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kept_emotes_survive_later_changes() {
        let emote = |url: &str| [url.to_owned(), url.to_owned(), "7TV".to_owned()];
        let mut kept = ChatAssets { emotes: HashMap::from([("Pog".into(), emote("old"))]), ..ChatAssets::default() };
        let later = ChatAssets {
            emotes: HashMap::from([("Pog".into(), emote("new")), ("Hi".into(), emote("hi"))]),
            ..ChatAssets::default()
        };
        assert!(kept.add(&later));
        assert_eq!(kept.emotes["Pog"][0], "old");
        assert_eq!(kept.emotes["Hi"][0], "hi");
        assert!(!kept.add(&later));
    }
}
