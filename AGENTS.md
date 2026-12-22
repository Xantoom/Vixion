# Vixion

Self-hosted recorder for Twitch: records the broadcasts and chat of followed channels and plays them back in the
browser. One static Rust binary serves the API, the web UI and the media. Read this before changing anything.

## Stack

- `server/`: Rust (axum on tokio, rusqlite with migrations in `server/migrations`, rustls, instant-acme). It embeds
  the built web UI.
- `web/`: React, TypeScript, Vite, TanStack Router and Query, native HTML5 `<video>` (MSE / HLS), Geist and Geist
  Mono. Bun is tooling only: nothing of Bun runs in production.
- Shipped as one container (`Dockerfile`, `compose.yaml`), usually behind Cloudflare Tunnel on a small home server.

## Commands

```
cd web && bun install && bun run dev
cd web && bun run fmt:check && bun run typecheck && bun run lint && bun run test && bun run build
cargo fmt --check
cargo clippy --profile ci --all-targets --locked -- -D warnings
cargo test --profile ci --locked
```

- CI (`.github/workflows/ci.yml`) also runs `bun audit`, `cargo audit` and a smoke test of the built image.
- Visual check during UI work: run `xantoom-design visual <url>` (phone/wide × light/dark screenshots + overflow/fonts/errors via `agent-browser`) and inspect the PNGs.
- Releases: `bun scripts/release.ts <patch|minor|major|x.y.z>` moves the changelog's Unreleased section under the new
  version, sets it everywhere, commits and tags. Pushing the tag starts the release workflow. Note user-facing changes
  under Unreleased in `CHANGELOG.md` as you go.

## Layout

- `server/src/recorder`: live detection and recording; `keepsake.rs` saves emotes and `info.json` in each folder,
  `rules.rs` holds per-channel rules. `server/src/twitch`: Twitch API, Usher playlists, chat.
- `server/src/media`, `media_server.rs`, `tls.rs`: playback files and the separate HTTPS media port.
- `server/src/api`, `auth.rs`, `crypto.rs`, `audit.rs`: the JSON API, sessions, permissions and audit log.
- `server/src/notices.rs`: optional messages about broadcasts and coming expiry, through the alerts' webhook.
- `server/src/alerts.rs`, `logs.rs`, `system.rs`, `settings.rs`: alerts and webhooks, logs, disk and system state.
- `server/src/updates.rs`: tells administrators about new releases (GitHub, once a day, can be turned off).
- `web/src`: the UI, in English and French.

## Rules of the product

- Keep CPU and RAM minimal: it runs all the time on small machines.
- No re-encoding, ever: video is kept as Twitch sends it (H.264, HEVC or AV1). No FFmpeg.
- The UI is reached through Cloudflare Tunnel, so media go through a separate built-in HTTPS port with Let's Encrypt
  certificates.
- Twitch's 1440p HEVC is only served to signed-in viewers (the auth token from Settings), through Usher `/api/v2/...`
  with `multigroup_video=true`.
- Chat is stored as JSON and can be downloaded as JSON or as ASS subtitles.
- Security: Argon2id passwords, opaque sessions (only their SHA-256 stored) in an `HttpOnly`, `SameSite=Strict` cookie,
  `Secure` over HTTPS. Every request that changes something must carry `X-Vixion: 1` (CSRF). No default password.

## Rules of the code and interface

- Code, comments, commits and the changelog are in English. Commits: one short sentence saying what changed.
- No plans, roadmaps or working notes in tracked files; `docs/` is git-ignored for that.
- UI: the Xantoom design system. Load its skill (`xantoom-design`, installed on the machine) and the `frontend-design`
  skill before any UI work, and follow them. Its local parts live in `web/src/ui/`: `Picture` (every
  image of a broadcast), `Deck` (the large one with its chat), `Wall` (the grid) and `Disk`. Their styles, and the
  frame of the pages, are in `web/src/styles/app.css`.
- AGPL-3.0: new dependencies must have a compatible licence.
