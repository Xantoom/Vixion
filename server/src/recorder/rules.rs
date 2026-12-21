//! What a channel records and keeps, when it differs from the general settings.

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// Empty lists and zeros mean "no rule". They only decide when a recording starts: once started
/// it goes on to the end of the broadcast, whatever the category becomes.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Rules {
    /// The preferred highest picture; None follows the general setting, zero is the best available.
    pub max_height: Option<u32>,
    /// Only these categories.
    pub only: Vec<String>,
    /// Never these categories.
    pub except: Vec<String>,
    /// Never when the title contains one of these.
    pub except_title: Vec<String>,
    /// Broadcasts that end sooner aren't kept.
    pub min_minutes: u32,
    /// The latest recordings kept, not counting those marked to keep.
    pub keep_last: u32,
}

const MOST_WORDS: usize = 50;

impl Rules {
    /// The stored rules; unreadable ones (another version's) count as none.
    pub fn parse(json: Option<&str>) -> Self {
        json.and_then(|json| {
            serde_json::from_str(json)
                .inspect_err(|error| tracing::warn!(%error, "a channel's rules can't be read: none apply"))
                .ok()
        })
        .unwrap_or_default()
    }

    /// Tidied up and checked, before they are stored.
    pub fn checked(mut self) -> AppResult<Self> {
        for list in [&mut self.only, &mut self.except, &mut self.except_title] {
            for word in list.iter_mut() {
                *word = word.trim().to_owned();
            }
            list.retain(|word| !word.is_empty());
            if list.len() > MOST_WORDS || list.iter().any(|word| word.chars().count() > 100) {
                return Err(AppError::bad_request("invalid_settings", "Too many words"));
            }
        }
        if self.max_height.is_some_and(|height| !crate::settings::valid_height(height))
            || self.min_minutes > 1440
            || self.keep_last > 10_000
        {
            return Err(AppError::bad_request("invalid_settings", "Invalid rules"));
        }
        Ok(self)
    }

    /// Whether a broadcast showing this may start a recording.
    pub fn allow(&self, title: &str, category: Option<&str>) -> bool {
        let category = category.unwrap_or_default().to_lowercase();
        let named = |list: &[String]| list.iter().any(|name| name.to_lowercase() == category);
        let title = title.to_lowercase();
        (self.only.is_empty() || named(&self.only))
            && !named(&self.except)
            && !self.except_title.iter().any(|word| title.contains(&word.to_lowercase()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(list: &[&str]) -> Vec<String> {
        list.iter().map(|word| (*word).to_owned()).collect()
    }

    #[test]
    fn categories_and_titles_decide() {
        assert!(Rules::default().allow("", None));
        let rules = Rules { only: words(&["Chess", "Élite"]), except_title: words(&["Rerun"]), ..Rules::default() };
        assert!(rules.allow("Hello", Some("chess")));
        assert!(rules.allow("Hello", Some("élite")));
        assert!(!rules.allow("Hello", Some("Chess 2")));
        assert!(!rules.allow("Hello", None));
        assert!(!rules.allow("[RERUN] Hello", Some("Chess")));
        let rules = Rules { except: words(&["Slots"]), ..Rules::default() };
        assert!(rules.allow("Hello", None));
        assert!(!rules.allow("Hello", Some("Slots")));
    }

    #[test]
    fn rules_are_tidied_checked_and_never_fatal() {
        let rules = Rules { only: words(&[" Chess ", " "]), ..Rules::default() }.checked().unwrap();
        assert_eq!(rules.only, ["Chess"]);
        assert!(Rules { max_height: Some(123), ..Rules::default() }.checked().is_err());
        assert_eq!(Rules::parse(Some("{\"later\":1}")), Rules::default());
        assert_eq!(Rules::parse(Some("{\"keep_last\":3}")).keep_last, 3);
    }
}
