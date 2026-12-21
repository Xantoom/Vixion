<div align="center">

<img alt="Vixion" src=".github/logo.svg" width="72" height="72" />

# Vixion

**Records the Twitch channels you follow, chat included, and plays them back in your browser.**

</div>

## What it does

- **Records every broadcast** of the channels you add, at source quality, as soon as they go live. HEVC and AV1 are
  kept as Twitch sends them, or H.264 only if you prefer.
- **Records the chat** and replays it in sync with the video: badges, Twitch, 7TV, BetterTTV and FrankerFaceZ
  emotes, timestamps that jump to the moment.
- **Find moments** by searching a recording’s chat for a phrase, an emote name or `@username`. The timeline shows
  chat activity. A channel’s *Chats* tab searches all of its recordings at once. Open *Moments* to jump to a peak, save a bookmark or create a virtual clip with a title and notes.
  Set start and end times in seconds or `h:mm:ss`, or use the clock buttons to capture the playhead.
  These private notes and clips follow your account. They use the original recording and disappear when it expires
  or is deleted. Saving a clip makes no video copy and does not change retention. Export a clip to keep it as an MP4
  file: it is cut on whole video segments, without re-encoding, while you download it.
- **Find channels** from the search bar; each has a page with its live broadcast, recordings and past broadcasts,
  and is added from there.
- **Skips ads**: with a Turbo or subscriber token Twitch sends none; without one, Vixion switches players when an ad
  starts, leaving short gaps instead of ads.
- **Plays back** in a studio view: video and chat side by side, ±5 s, frame by frame while paused (`,` and `.`), volume, full screen, and a compressor that evens
  out quiet talk and loud moments. Change speed, copy a timestamped link or use picture-in-picture where supported.
  Reopens each recording where you left it. Downloads the video, the chat (JSON),
  or the chat as subtitles (ASS).
- **Personal library** with search across channels, filters by period, category and upcoming expiry, sorting by size or
  length, actions on several recordings at once, favorites, watch later and viewing history. Playback positions
  sync to the server every 30 seconds, on pause and when leaving. Existing browser positions remain a fallback until
  you play those recordings again. Adding a favorite does not prevent automatic deletion.
- **Keeps the context**: the 7TV, BetterTTV and FrankerFaceZ emotes and the badges of a chat are saved as they were
  during the broadcast, with replies, cheers, GIFs and the channel each shared chat message came from. The number of
  viewers on Twitch is drawn along the recording. Each folder has an `info.json` describing its videos (channel,
  title, dates, chapters) for people and other programs.
- **Keeps the disk in check**: recordings expire after 14 days unless kept forever; when space runs low the oldest go
  first. A recording you delete can be restored from the library’s trash for 24 hours.
- **Saves its database** every day in `backups/`, in the data folder, keeping the last three copies. To go back to one,
  stop Vixion, replace `vixion.db` with it and delete `vixion.db-wal` and `vixion.db-shm`.
- **Rules per channel**, in its settings: maximum resolution, categories to record or skip, title words to skip, minimum
  length, retention and number of recent recordings kept. Categories and titles only decide when a recording starts.
- **Statistics** chart 7, 30, 90 or 365 UTC days. Channel figures use the start date of recordings still in the library.
  Vixion samples server activity every minute and counts incoming Twitch segments and outgoing video, including
  downloads. The browser reports active playback time with progress updates, excluding pauses and buffering.
  Daily server and playback aggregates start at installation or upgrade and are kept. Playback totals
  by account, channel and main category survive recording expiry. People with statistics access can see their own
  viewing data. Only administrators can inspect another account’s totals.
- **Accounts and roles** support individual permissions. A personal allow or deny stays in effect across role
  changes until reset to inherit. Administrators always have every permission. *Administration → Users* shows
  effective access, role membership and the effect of proposed changes.
- **Sessions** under the account menu lists your devices by browser, sign-in date and expiry. Revoke a session
  individually or sign out all other devices. The separate `sessions.manage` permission covers non-administrator
  accounts whose permissions are a subset of your own. Revocation applies to subsequent requests. Open log feeds
  check access every 30 seconds.
- **Audit log** requires `audit.view`. Search up to 365 days of recorded changes, filter by action or find an
  actor. Successful sign-ins, sign-outs and session revocations are recorded from the upgrade onward. The audit
  log preserves actor names when accounts are deleted. Earlier entries with an already deleted actor remain anonymous.
- **Small**: one static binary of a few megabytes, a few megabytes of memory at rest. Logs, alerts, and webhooks
  (Discord, ntfy or JSON) when something needs attention. The same webhook can also announce broadcasts that start or
  end, and recordings about to expire unwatched.

English and French. Phones, tablets, desktops and TVs.

Vixion is not affiliated with Twitch. Record only what you're allowed to keep.

## Quick start

Vixion runs as one container. Create a folder, put this `compose.yaml` in it, and start it:

```yaml
services:
  vixion:
    image: ghcr.io/xantoom/vixion:latest
    container_name: vixion
    restart: unless-stopped
    user: "1000:1000"
    stop_grace_period: 30s
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    ports:
      - "6280:6280" # the interface
      - "6281:6281" # the video
    volumes:
      - ./config:/config
      - ./recordings:/recordings
    environment:
      VIXION_TWITCH_TOKEN: "" # required, see below
```

```bash
mkdir config recordings
docker compose up -d
```

Put your [Twitch token](#twitch-token) in it, open `http://your-server:6280` and create the administrator account with the setup code from the log
(`docker logs vixion`), so that nobody else on the network can claim the install first. Then search for a channel and
add it: it is recorded whenever it goes live, starting right away if it already is.

<details>
<summary>With <code>docker run</code></summary>

```bash
mkdir config recordings
docker run -d --name vixion --restart unless-stopped --stop-timeout 30 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user 1000:1000 -p 6280:6280 -p 6281:6281 -v ./config:/config -v ./recordings:/recordings \
  -e VIXION_TWITCH_TOKEN="" \
  ghcr.io/xantoom/vixion:latest
```

</details>

Images exist for x86-64 and arm64. Create both folders before the first start so that they belong to you rather than
to root. `read_only`, `cap_drop` and `no-new-privileges` are optional: Vixion writes only to its two folders and needs
no privileges, so they cost nothing and contain the damage should it ever be compromised.

## Parameters

| Parameter                       | Function                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------- |
| `-p 6280`                       | The web interface and its API                                                    |
| `-p 6281`                       | The video, on its own port so that it never goes through a tunnel                |
| `-v /config`                    | Database, keys and certificates: a few megabytes, worth backing up               |
| `-v /recordings`                | The recordings: put it on a large disk                                           |
| `--user 1000:1000`              | The owner of both folders on the host (`id -u`, `id -g`)                         |
| `-e VIXION_TWITCH_TOKEN`        | A Twitch account's token (see below). **Required**: Vixion doesn't start without |
| `-e VIXION_TWITCH_TOKEN_FILE`   | The same, read from a file, for Docker secrets                                   |
| `-e VIXION_TRUST_PROXY`         | `true` behind a reverse proxy or Cloudflare, so sign-in limits see real addresses |
| `-e VIXION_LOG`                 | `error`, `warn`, `info` (default) or `debug`                                     |

Another port on the host is set by the mapping alone (`-p 9000:6280`). The rest is only for reaching the video from
the internet, below. Everything else (retention, H.264 only, chat, alerts) is in *Administration → Settings*. Twitch is checked
automatically, every 30 seconds with a few channels and less often with hundreds, within what Twitch allows.

## Administration → Settings

- **Recording** controls new starts. Pausing or lowering the concurrency limit leaves active captures running.
  The recorder checks live channels again on subsequent polls. A resolution preference selects the best eligible
  picture up to that height, falling back to the smallest available if all exceed it.
- **Storage** previews the effect of hourly expiration and low-space cleanup. Channel durations override the
  global duration. Zero days disables expiration. To protect an archive from both rules, mark it to keep forever.
  When automatic cleanup is enabled, Vixion can remove the oldest finished recordings to restore the reserve
  even before they expire. With cleanup disabled, insufficient space blocks new starts. The preview never deletes files.
- **Server** lets you name the instance and set the lifetime of new sign-ins (30 days by default).
  Current sessions keep their expiration dates. Network listeners, certificates and folders reflect startup
  configuration. Change those in the deployment and restart Vixion. *Playback check* tests, from the browser you use,
  whether the video port answers and which formats play. Vixion asks GitHub once a day whether a new version is out and
  tells administrators once; it installs nothing, and a switch here turns that off.
- **Alerts** sets the webhook destination and severity threshold.

## Video from the internet

On your network, nothing to set: the browser asks for the video at the same address as the interface, on port 6281.
From the internet, the interface is usually behind HTTPS (a reverse proxy, a Cloudflare Tunnel), and the browser then
refuses video in plain HTTP. Two ways out, whichever suits your setup:

**Behind your reverse proxy** (Nginx Proxy Manager, Caddy, Traefik…): give the video its own host name, pointed at port
6281, and tell Vixion its address. The proxy handles the certificate.

```yaml
      VIXION_MEDIA_PUBLIC_URL: https://vixion-media.example.com
```

**Without a proxy**: Vixion serves the video in HTTPS itself, with a certificate from Let's Encrypt through
Cloudflare's DNS (the domain must be on Cloudflare).

```yaml
    network_mode: host # instead of ports, for UPnP
    environment:
      VIXION_MEDIA_DOMAIN: vixion-media.example.com
      VIXION_CLOUDFLARE_API_TOKEN: "" # Zone: DNS: Edit on that domain
      VIXION_MEDIA_PUBLIC_PORT: 8443  # the port seen from the internet, if not 6281
      VIXION_DDNS: true               # keeps the domain on your public address
      VIXION_UPNP: true               # asks the router to forward that port, as Plex does
```

With `VIXION_UPNP`, the router forwards the public port to port 6281 of this machine, renews it every twenty minutes
and closes it when Vixion stops. UPnP must be on in the router, and the container on the host network so it can find
it. Without UPnP, forward the port by hand. *Administration → Logs* says if the router refused. `VIXION_TLS_CERT` and
`VIXION_TLS_KEY` take your own certificate files instead of Let's Encrypt.

> [!WARNING]
> Don't send the video through a Cloudflare Tunnel: Cloudflare's terms forbid carrying video over it.

## Twitch token

Vixion needs the token of a Twitch account to start. With an account that has **Turbo**, Twitch sends no ads at all
and the recordings are complete; this is the recommended setup. A subscription to a channel removes ads on that channel
only. With any other account, Vixion skips ads by switching players, which leaves a few seconds missing where each ad
was.

To get it, on a computer:

1. Sign in on [twitch.tv](https://www.twitch.tv) with that account.
2. Open the developer tools (`F12`), then *Application* (Chrome, Edge) or *Storage* (Firefox) → *Cookies* →
   `https://www.twitch.tv`.
3. Copy the value of `auth-token`, 30 letters and digits.

Put it in `VIXION_TWITCH_TOKEN` and restart the container. Signing out of twitch.tv in that browser invalidates the token: close the tab instead, or use a private
window to take it. Vixion only sends it to Twitch, and raises an alert if Twitch refuses it.

A variable shows in `docker inspect`. To keep the token out of it, put it in a file and pass it as a secret:

```yaml
services:
  vixion:
    # …
    environment:
      VIXION_TWITCH_TOKEN_FILE: /run/secrets/twitch_token
    secrets: [twitch_token]
secrets:
  twitch_token:
    file: ./twitch_token.txt
```

## Updating

```bash
docker compose pull && docker compose up -d
```

Recordings in progress close cleanly and continue as a new part once the container is back. Pin the minor line
(`ghcr.io/xantoom/vixion:0.2`) to get fixes without surprises; [CHANGELOG.md](CHANGELOG.md) lists every change.

## Troubleshooting

- **A video doesn’t start**: run *Administration → Settings → Server → Playback check* from the device concerned.
- **Logs**: `docker logs -f vixion`, or *Administration → Logs* in the interface. Search the latest 2,000 lines in
  memory, open alerts and the last 200 closed alerts. The log icon beside an alert shows available lines within
  five minutes of it. Closing an alert affects everyone. Clearing the console only affects the current tab.
- **Notifications** use the bell in *Logs* for this account and browser. The administration badge and optional
  in-app messages can be muted for an hour. *Administration → Settings* controls the server webhook separately.
  It sends warnings and errors by default. Choose errors only or switch it off without losing the destination.
- **Forgotten password**: `docker exec -it vixion vixion reset-password <user>`, then type the new one.
- **Permission denied**: a folder belongs to another user; `sudo chown -R 1000:1000 config recordings` or change
  `user`.

## Without Docker

Static Linux binaries (x86-64, arm64) are attached to each [release](https://github.com/Xantoom/Vixion/releases):

```bash
VIXION_DATA_DIR=/var/lib/vixion VIXION_RECORDINGS_DIR=/srv/recordings VIXION_TWITCH_TOKEN=... ./vixion
```

Without `VIXION_RECORDINGS_DIR`, recordings go to `streams` inside the data folder. `--port 7000` and
`--video-port 7001` change the ports (or `--port 127.0.0.1:7000` to listen on this machine only).

Each release lists the binaries' checksums in `SHA256SUMS` (`sha256sum -c SHA256SUMS --ignore-missing`), and
`gh attestation verify vixion-linux-x86_64 --repo Xantoom/Vixion` proves a binary, or an image, was built by this
repository's release workflow.

`--twitch-token <token>` also works, but shows in the process list.

## Development

Needs [Bun](https://bun.sh) 1.4 and [rustup](https://rustup.rs), which installs the Rust version
`rust-toolchain.toml` names.

```bash
cd web && bun install && bun run build && cd ..
VIXION_TWITCH_TOKEN=... cargo run -- serve
```

`cd web && bun run dev` serves the interface with hot reload on port 5173, against the server on 6280.

```bash
cargo fmt --check && cargo clippy --all-targets && cargo test --profile ci
cd web && bun run fmt:check && bun run typecheck && bun run lint && bun run test
```

## Built with

Rust (axum, tokio, rusqlite, rustls), React, TypeScript, Tailwind CSS, Vite, TanStack Router and Query, Zustand, and
the [Xantoom design system](https://github.com/Xantoom/xantoom-design).

## License

[AGPL-3.0](LICENSE)
