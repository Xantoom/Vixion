//! Tells administrators once about each new release of Vixion, unless they turned that off.
//! Nothing is downloaded or installed.

use std::time::Duration;

use serde::Deserialize;

use crate::alerts::Level;
use crate::app::AppState;
use crate::error::AppResult;

const LATEST: &str = "https://api.github.com/repos/Xantoom/Vixion/releases/latest";
const RUNNING: &str = env!("CARGO_PKG_VERSION");
/// Long enough after the start for a server that keeps restarting not to ask each time.
const FIRST: Duration = Duration::from_secs(5 * 60);
const EVERY: Duration = Duration::from_secs(24 * 3600);
const KIND: &str = "update:";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
}

pub async fn run(app: AppState, http: reqwest::Client) {
    if let Err(error) = close_installed(&app).await {
        tracing::warn!(%error, "can't close the alerts about installed versions");
    }
    tokio::time::sleep(FIRST).await;
    loop {
        if app.settings.get().await.check_updates {
            match latest(&http).await {
                Ok(version) => {
                    if let Err(error) = announce(&app, &version).await {
                        tracing::warn!(%error, "can't announce a new version");
                    }
                }
                Err(error) => tracing::debug!(error, "can't ask GitHub for the latest version"),
            }
        }
        tokio::time::sleep(EVERY).await;
    }
}

async fn latest(http: &reqwest::Client) -> Result<String, String> {
    let response = http
        .get(LATEST)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| error.to_string())?;
    let text = crate::body::text(response, 1024 * 1024).await.map_err(|error| error.to_string())?;
    let release: Release = serde_json::from_str(&text).map_err(|error| error.to_string())?;
    Ok(release.tag_name.trim_start_matches('v').to_owned())
}

/// `1.2.3` as numbers; none for anything else, which is then never announced.
fn parse(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.split('.').map(|part| part.parse().ok());
    let parsed = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(parsed)
}

fn is_newer(version: &str, than: &str) -> bool {
    matches!((parse(version), parse(than)), (Some(new), Some(old)) if new > old)
}

async fn announce(app: &AppState, version: &str) -> AppResult<()> {
    if !is_newer(version, RUNNING) {
        return Ok(());
    }
    let kind = format!("{KIND}{version}");
    let seen = kind.clone();
    // Closed counts too: an administrator who dismissed it knows.
    let known = app
        .db
        .read(move |conn| {
            Ok(conn.query_row("SELECT EXISTS (SELECT 1 FROM alerts WHERE kind = ?1)", [seen], |row| row.get(0))?)
        })
        .await?;
    if known {
        return Ok(());
    }
    let message = format!(
        "Vixion {version} is available ({RUNNING} is installed): https://github.com/Xantoom/Vixion/releases/tag/v{version}"
    );
    app.alerts.raise(Level::Info, kind, message.clone()).await;
    app.alerts.tell("update", message);
    Ok(())
}

/// Closes what an update made untrue.
async fn close_installed(app: &AppState) -> AppResult<()> {
    for alert in app.alerts.list(true).await? {
        if let Some(version) = alert.kind.strip_prefix(KIND)
            && !is_newer(version, RUNNING)
        {
            app.alerts.resolve(&alert.kind).await;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_as_numbers() {
        assert!(is_newer("0.10.0", "0.9.9"));
        assert!(is_newer("1.0.0", "0.9.9"));
        assert!(!is_newer("0.6.1", "0.6.1"));
        assert!(!is_newer("0.6.0", "0.6.1"));
        assert!(!is_newer("0.7.0-beta.1", "0.6.1"));
        assert!(!is_newer("nightly", "0.6.1"));
        assert!(parse(RUNNING).is_some());
    }
}
