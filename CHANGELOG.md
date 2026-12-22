# Changelog

Every notable change to Vixion is listed here, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Write each change under **Unreleased** as it lands, in the section that fits: Added, Changed,
Fixed, Removed, Security. `bun scripts/release.ts` turns that section into the next version.

## [Unreleased]

### Added

- A broadcast can be watched from its beginning while it is still being recorded, with its chat.
- Each channel can have its own recording rules: a maximum resolution, allowed or excluded categories, excluded title
  words, a minimum length and the number of recent recordings to keep. Recordings kept forever are never affected.
- Recordings keep the third-party emotes and badges their chat was written with, so later changes to the channel no
  longer alter old chats. Lists are refreshed during the broadcast. Older recordings still use the current lists.
- The chat replay shows which message a reply answers, bits, GIFs, and the channel a shared chat message came from.
  This applies to chats recorded from this version on.
- Moments show how many people watched on Twitch along the recording, with the peak and average.
- Clips can be exported as MP4 files, without re-encoding and without a copy on the server. A file starts and ends on
  whole video segments, so it may run a few seconds past the clip. Moments warn when a recording with clips is about
  to expire.
- Deleted recordings stay in a trash for 24 hours, where they can be restored or deleted for good. The trash is emptied
  first when space runs out. Automatic expiry still deletes directly.
- A playback check in the server settings tells whether the browser reaches the video port and which formats it plays.
- Administrators are told once about each new version of Vixion. This asks GitHub once a day and can be turned off.
- Press a name in the chat to find everything that person said, and bookmark a moment from a message, which becomes its
  note.
- Chat options: text size, and hiding known bots, !commands or chosen accounts.
- Search the chats of all of a channel's recordings at once, over the period you choose.
- When a recording ends, the channel's next one is offered. While paused, `,` and `.` move by one frame.
- The library can be filtered by period, upcoming expiry or category (press one in the list) and sorted by age, size or
  length. Select several recordings to keep, delete or restore them together.
- Statistics tell how many days of recording the free space holds, at the pace of the period shown.
- Optional notifications when a recorded channel goes live, when a broadcast is over (with its length, size, chat
  participants and peak viewers) and before recordings nobody watched expire. They use the webhook set for alerts.
- Moments sum up a recording: chat participants, file size, time missing from the video and time spent in each category.
- The database is saved every day in `backups/`, in the data folder. The last three copies are kept.
- Each recording folder has an `info.json` with the channel, titles, categories, dates and chapters. It is added to
  existing recordings at startup. Playback history is no longer erased after 90 days.

- Consistent heading levels and spacing across the library, channels and administration. Recording titles
  lead each row, and statistics pair each total with its metric and separate it from the selected day.

- Brief playback position and volume feedback after skips and audio changes. Player controls adapt to
  the video width, with snapshot and compressor actions in playback options. Library actions show which
  change is saving. Double-tapping either side of the video seeks without also toggling full screen.
  Theme changes cross-fade in supported browsers, and reduced motion keeps controls still.

- Live cards distinguish Twitch broadcasts from recorder activity and show captured time, bytes and chat
  messages. Recording and library cards flag failed, watched and kept videos as well as upcoming expiry
  within 48 hours. Search results and administration badges pair status icons with text.

- Sort accounts and roles by name, permissions, last sign-in or membership. Small screens show the same
  details beneath each name. Search fields clear with Escape, and account forms explain invalid names
  and passwords next to the affected field.

- Confirm before discarding edits to users, roles, channel settings and passwords. The account menu groups
  appearance and language choices. Long role lists and log filters support search. Player tooltips show keyboard shortcuts, and repeated action messages
  share a notification so dialog controls stay within reach.

- Contextual loading screens, empty lists with filter resets, and retry actions that preserve the current view.
  Missing recordings link to the library. Twitch outages leave local recordings available and no longer
  report remote channels as missing.

- Redesigned sign-in and first-run setup with server identification, setup log instructions, field-specific
  validation and password recovery guidance. Language and theme controls work before signing in.

- The header shows outstanding alerts.
- Stronger contrast for light theme text, search focus, controls, live indicators and navigation.

- Pause new recordings, limit simultaneous captures and choose a preferred maximum resolution.
- Preview storage rules before saving. See how many archives would expire or be removed for free space,
  including channel overrides, and choose whether low space can trigger automatic cleanup.
- Name the server, set the lifetime of new sessions and inspect active network and storage configuration in Settings.

- Filter accounts by effective access, copy a role’s permissions and preview which members a change affects.
  Personal permissions can inherit a role, explicitly allow an action or explicitly deny it.
- Inspect signed-in devices and sign out one or all other sessions. Separate permissions control management
  of other accounts’ sessions and access to the searchable audit log.
- The audit log records sign-ins, sign-outs, password changes, session revocations and alert closures.
  It keeps the actor’s name when an account is removed.
- Search alerts and live logs together by channel, time, severity, source or type. Open the console around an
  incident and review recently closed alerts.
- Choose which alerts appear in Vixion, enable in-app messages or mute them for an hour on this browser.
  Server notifications can send only errors or pause delivery while keeping the webhook URL.
- Explore 7, 30, 90 or 365 days of daily charts for each channel, account and server. Compare recording quality, chat
  activity, active playback time, disk space and video traffic. Only administrators can view
  another account’s playback statistics.

- Search a recording’s chat by text, emote name or @username and jump to a result. The timeline shows chat activity,
  with shortcuts to the busiest passages in Moments.
- Save private bookmarks and virtual clips with notes and find them from the library. Clips play with the original
  chat and stop at the chosen end without replacing the recording’s resume position.
- The player offers speeds from 0.25× to 3×, timestamped links and picture-in-picture on supported browsers.
- Browse all channels’ recordings in the library and search by title, category or channel. Each account has favorites,
  a watch later list and viewing history, with controls to mark recordings watched or unwatched.
- Resume playback across devices. Unfinished recordings have their own list, most recently watched first.
- Search a channel’s recordings by title or category and filter for recordings kept forever or ready to resume.

### Changed

- The home page shows every streamer on a card, with their banner, their picture and their last stream, or its title
  while they are live. Being recorded, live but not recorded, or not monitored shows at a glance, and a recording in
  progress plays from its beginning in one press. Filter by live, monitored or name, and sort by name, live or latest
  stream.
- A streamer who is live but not recorded says why: stopped by hand, recording paused, too many recordings at once, no
  room on the disk, left out by the rules, or not playable on Twitch.
- Streamers are added from the field at the top of every page (`/` or Ctrl+K), without opening their page first.
- To finish, watch later, favorites, moments, history and the trash open from the account menu.
- Pages are redesigned around one large picture and more space.
- Pictures carry the streamer, the length and the progress. Pointing at one shows its category, a play button, and
  shortcuts to favorites and watch later. Each recording has one menu for everything else.
- The streamer page has a tall banner, how much of the disk the streamer takes, and their latest broadcast first.
- The header shows how full the disk is. Point at it for the figures: recordings, other files and free space. It turns
  red when space runs low.
- Settings are one page that starts with the disk and how many hours it still holds. Alerts, accounts, the server,
  statistics and logs each have their own page behind it.
- Recording a streamer is turned on and off on their page, without opening the settings.
- Administration pages are lighter: figures beside a lower chart, alerts above a full-width console, and search and
  filters only on lists long enough to need them. Retention offers 14 days and 6 months.
- The player shows how busy the chat was only while the pointer is on the timeline.
- The audit log names the channel whose recording was stopped or resumed, or that was removed, instead of its number.
- Live streamers wear a red ring with a Live or REC badge. Categories show their cover, and every mark on a picture
  says in its tooltip what it means.
- Titles in lists lose chat commands, hashtags and emoji, and long ones keep their first sections. A `@name` in a title
  opens that channel.
- Tooltips follow the theme and fade in and out.
- Corners are tighter everywhere.

- The built-in HTTPS port accepts post-quantum key exchange (X25519MLKEM768), and TLS now relies on AWS-LC instead of
  ring.

- Playback controls stay near the picture on ultrawide screens, with a choice of chat widths saved in the browser.
- Tablets keep chat below the video in portrait. Touch seeking previews the new position before release, and double taps
  ignore drags and distant touches.

- Keyboard navigation lands on the new page or player. Search announces result counts, and chat
  timestamps can be reached with the arrow keys and activated with Enter. Player shortcuts respect
  focus in the chat and navigation.

- Light and dark themes distinguish panels, fields and status labels more clearly. Charts use a
  contrasting accent for selected values, and system contrast preferences strengthen focus and text.

- The interface follows the Xantoom design system 0.31.1, with larger text: the main button wears the logo's yellow-to-pink gradient,
  switches and playback progress its pink, and the Catppuccin grounds are those of the other Xantoom apps.
- Text follows the browser's zoom alone: large screens no longer scale it up on their own.
- Pages no longer fade in, and titles and figures are bold, the rest of the text regular or medium.

### Fixed

- A recording that went on after a restart no longer tells players the length it had before.
- Moving through a recording from the browser's own controls, such as Firefox's floating window, no longer leaves the
  video waiting forever.

## [0.6.1] - 2026-12-10

### Security

- Updated `serde_json` to `1.0.157` (RUSTSEC-2026-0649, RUSTSEC-2026-0650, RUSTSEC-2026-0659) and `serde` to `1.0.230`
  (replacing yanked `1.0.229`). Version 0.6.0 was not published because of them: its changes come with this one.

## [0.6.0] - 2026-12-10

### Changed

- The language menu is now the Xantoom design system's, shared by every Xantoom app: the same language icon, and each
  language with its flag (now the usual 3:2 shape instead of a circle) and its own name. Its tooltip names the current
  language.
- The interface follows version 0.21 of the Xantoom design system: the Geist typeface, its six text sizes, one
  “Live” label, and no more blinking red dots or blurred bars.
- Dialogs keep their title and buttons in place while their content scrolls, so Save is always in sight. Delete sits at
  the start of the buttons in each of them.
- The user dialog starts with the role and the account's state; the password comes last.
- Deleting a recording, a streamer or a user says what goes with it, and names the recording.
- The player's chapters open in the same panel as its other menus, in the app's theme.
- The statistics' counts are a plain row instead of three framed tiles.

### Fixed

- Long folder paths no longer cover their label in the settings.
- A click outside a dialog no longer throws away what was typed or changed in it.
- A password typed in “Change password” is forgotten when the dialog closes, and a wrong current password is reported on
  its own field.

## [0.5.2] - 2026-12-05

### Fixed

- Fixed the skip-to-content link class (`x-skip-link`) so it stays hidden until keyboard focus.
- Fixed timeline hover preview thumbnails by including the first audio sample in `?frame=<offset>` fragments and advancing
  each preview's MSE timestamp slot so browsers decode and paint every hovered frame reliably.

## [0.5.1] - 2026-12-05

### Fixed

- Updated `pin-project-lite` to `0.2.19` (replacing yanked `0.2.17`).

## [0.5.0] - 2026-12-05

### Changed

- Updated `xantoom-design` to `0.14.0`: channel tabs now use `Tabs`, error and not-found pages use `StatusPage` and
  `ErrorPage`, the skip link uses `x-skip`, Inter loads its optical-size variable axis (`opsz.css`), the favicon carries
  its content hash, and raw colours in `.volume-range` use design tokens.
- Video playback and timeline hover previews are now 100 % native (`<video>` + Media Source Extensions / ManagedMediaSource
  with automatic HLS byte-range fallback on Safari), removing Mediabunny (-234 KiB JS). The media server exposes a compact
  fragment index (`?index=1`), a virtual HLS playlist (`?hls=1`), and single-keyframe preview fragments (`?frame=<offset>`,
  ~100 KiB instead of full fragments).
- Playback uses strictly bounded HTTP Range batches, direct resume at the saved position, a 25 s native buffer, media-origin
  preconnect, hover-debounced previews, and leaner chat loading so recordings open and seek much faster on low-bandwidth
  connections.
- Server HTTP listeners enable `TCP_NODELAY`, API/media compression uses fast Brotli/gzip to spare CPU, SQLite runs
  `PRAGMA optimize` on startup, embedded non-immutable assets (`index.html`, `favicon.svg`) carry ETags, unused non-Latin
  font subsets are excluded from the binary, and the media server caches finished stream metadata and playback indexes
  with ETags and delta-encoded `?index=1` payloads.
- Route preloading skips slow or data-saver connections, and the player timeline shows the buffered range ahead of the
  playhead.

## [0.4.9] - 2026-11-29

### Changed

- Release builds use parallel ThinLTO and the source container image builds on Debian (`rust:slim`) instead of Alpine while producing the same static binary.

## [0.4.8] - 2026-11-29

### Changed

- The interface uses the Xantoom design system's components (xantoom-design 0.4.2): buttons, menus, dialogs,
  fields, switches, selects, avatars, flags and spinners look and behave like in the other Xantoom apps.
- xantoom-design 0.11.0: the logo, the admin cards, the loading state, the empty states and the theme switch are
  the design system's. The theme switch shows a half-filled circle for "as the device", dialogs open with the
  design system's motion, and the empty states lose their dashed frame.
- The interface is compiled with the React Compiler (its Rust port), which spares it renders that change nothing.

## [0.4.7] - 2026-11-26

### Changed

- Scrollbars are rounded and thicken under the pointer, without the arrow buttons Windows draws (xantoom-design 0.2.1).
- The stylesheet only loads the design system's foundation (tokens, reset, base, motion, utilities), not its unused
  components, so it is lighter (xantoom-design 0.2.2).

### Fixed

- The stage behind a recording is darker than the page in both themes again.

## [0.4.6] - 2026-11-26

### Changed

- New logo: the same ring, V and live dot on a warm gradient tile, one drawing for both themes.
- The interface is built on the Xantoom design system, shared with the other Xantoom apps: its grounds, text and
  status colours, Inter first, softer corners, the accent as the focus ring, and two-layer shadows. The warm accent
  gradient stays.
- Under reduced motion, hover zooms and lifts no longer move, and the chat column no longer slides.

### Fixed

- A stream card whose title fits on one line no longer leaves an empty line before its date.

## [0.4.5] - 2026-11-23

### Changed

- The player's chat column is wider on desktop, matching Twitch's theatre mode (around 340 px, expanding into spare
  width on ultrawide screens).

## [0.4.4] - 2026-11-23

### Security

- Updated the `url` library past RUSTSEC-2026-0592 (a crash on nested `blob:` addresses).

## [0.4.3] - 2026-11-23

### Added

- The player saves the frame on screen as a PNG, at the video's own size.
- Hovering a game's name on a channel's cards shows its box art; hovering the date shows it in full.

### Changed

- Channel cards always show their delete and keep buttons, give the date as day, month, year and time, and all have
  the same size whatever their title.
- On a desktop the video fills the player's height and the chat takes the width left; showing or hiding the chat
  slides it.

### Fixed

- Chat emotes look sharp on scaled screens and are never stretched.
- A click just above the player's timeline or below its title pauses the video again.
- The player's controls fade out after a shortcut key, even when a button was clicked just before.

## [0.4.2] - 2026-11-21

### Removed

- The streamer's Twitch bio on their channel page.

## [0.4.1] - 2026-11-21

### Changed

- Chat emotes are sized by the text around them, as on Twitch, instead of standing out at twice its height.

### Fixed

- After a jump in the video, the chat shows the lines before the new time as soon as they come, instead of waiting for the next five minutes of chat: clicking quickly around the timeline no longer leaves the old chat (or an empty one) on screen.
- Chat emotes no longer appear a moment after their line and push the lines around on every jump.
- The chat stays on its last line when its panel changes height (full screen, a phone turned, the window resized).

## [0.4.0] - 2026-11-21

### Added

- A recording cut by hand can be resumed from the live card while the broadcast lasts; it carries on in the same stream.
- The live card shows the category's cover art, with the viewer count and the broadcast's length on its picture.

### Changed

- Cutting a recording moved from the streamer's settings to the button on the stream being recorded.
- A recording in progress is marked with a red recording icon instead of a sentence.
- The channel page puts the picture beside the name, the settings button in the top corner under the banner (filled with the accent under the pointer), and a proper “Live” label beside the name.
- In French, a streamer's broadcasts are called « streams » instead of « enregistrements » or « lives » (« Conserver le stream », « Enregistrer ses streams »…), and « Réglages » became « Paramètres ».

### Fixed

- On a phone, the channel page keeps the name whole (the live label and badge go under it), the settings button stays in its corner as an icon, and « Record » takes its own row.
- On a phone, dialog buttons share the width and stack with the main one on top when they don't fit side by side; the retention menu goes under its label.
- In development, dialogs opened straight away (a streamer's settings) closed at once.
- The broadcast on air, in the « On Twitch » tab, shows the live picture until Twitch has one, and the tab asks Twitch again each time it is opened.

## [0.3.2] - 2026-11-20

### Changed

- A finished recording's thumbnail is kept by the browser instead of being asked for again every five minutes.

### Fixed

- A new recording could take the id of a deleted one, and the place a browser remembered for the old video applied to it. Recordings now get random ids that are never reused; existing ones are renumbered once, so where each was left is forgotten one time.
- Deleting a recording, or a streamer with their recordings, forgets where they were left in this browser.

## [0.3.1] - 2026-11-18

### Changed

- The media certificate is now kept as one file per ACME directory (key and chain together): it is requested once more after updating, and a staging certificate is never served in production.
- Channel pages refresh every two minutes unless the channel is live or being recorded.
- At most four chat downloads are written at once; others wait their turn.

### Fixed

- A recording stopped by hand stays stopped after a restart (such as an update) instead of being recorded again; the stop button answers once the recording is closed, so the page shows it stopped at once.
- A chat connection gone silent is noticed after six minutes and reconnected: before, the periodic flush kept the deadline from ever passing.
- A recording that crashes no longer leaves its chat task spinning the CPU, and stopping no longer waits for a chat connection or a Twitch check in progress.
- A playlist with a NaN duration no longer crashes the recording.
- Deleting several parts at once no longer leaves their folder behind, retention no longer deletes a recording kept forever (or resumed) after it picked it, and a resumed recording can't lose its file to a deletion.
- A recording whose closing fails keeps its duration and size; one closed just before a crash keeps its full duration; a timeline that can't be saved raises an alert.
- MP4 segments with several sample tables are read correctly, and a damaged table can't fill memory.
- A download left hanging no longer holds a server thread for good.
- Chat lines said at the same moment (those during a cut ad) can all be read back, the 5,000 kept lines never push out those at the playhead, and a network failure is retried with growing waits, even while paused.
- When audio decoding fails, the video goes on from where it was instead of jumping; seeking past the end of the sound no longer leaves the player waiting, and the sound ending first no longer stops the video.
- The refresh button no longer opens the player twice; a link older than six hours is fetched again before playing.
- Open alerts stay listed however many events come after them.
- A still valid certificate is served while its renewal is retried; DDNS turns the Cloudflare proxy off even when the address is right.
- The data folder is created at first start; a stray `%` in the address no longer stops the app; the Twitch tab falls back to recordings when Twitch can't be reached; a failed sign-out says so.
- Very large answers are sent without an ETag instead of failing.

### Security

- The last administrator can't be removed by two changes at once, and clearing a permission exception or deleting a role can't give someone more than the manager holds.

## [0.3.0] - 2026-11-15

### Added

- Hovering an emote shows it larger, with where it comes from (Twitch, 7TV, BTTV or FFZ); hovering a badge shows it larger too.
- A deleted message can be clicked to show what it said, in muted text.
- A message's time hint also gives the date and hour it was sent, and a name's hint gives the login when the display name differs.

### Changed

- Subscriber badges say for how long: "Subscriber for 1 year 2 months", with the tier above 1. Chat recorded from now on keeps Twitch's exact months; older recordings use the badge's step.
- Every badge's hint is in the interface's language (founder, bits, gift subs, predictions…), and others use Twitch's title instead of their internal name.
- Interface texts are shorter: no welcome lines or explanations of what the screen already shows.
- Alerts are shown in the interface's language, with the error itself kept as a detail.
- A channel that isn't recorded says so on its card, and only its pictures fade.
- On a phone, tapping an info icon, an emote or a badge shows its hint.
- The player's seek bar is announced as the playback position, and the administration link says how many alerts are open.
- Segmented choices take one Tab stop and move with the arrow keys.
- In French, saving says "Valider": "Enregistrer" already means recording a live.
- How long recordings are kept is picked from the same lengths for the whole server and for one streamer (1 week, 1 month, 3 months, 1 year, forever); a length set before stays listed.
- The statistics show the disk across the page, the counts in a row under it.
- The users page uses the same cards as the other administration pages.
- A recording without a thumbnail shows a film mark rather than an empty box.

### Fixed

- The player's active buttons, its error text and the toasts' icons keep readable colours in the light theme.
- Library names in the logs are readable, and the add buttons of the users page and the show-password button are big enough to tap.
- On a small player, the large play button no longer covers the picture.
- Delete buttons, the failed mark and the alert count are readable in the dark theme, and warnings in the light console.
- Streamer cards no longer cut their facts short, and a channel's header no longer floats at medium widths.
- On a small player, an error and its button stay clear of the title and the controls; the console scrolls with the keyboard.

## [0.2.2] - 2026-11-15

### Added

- The statistics show the server's memory, and the container's with how much of it is disk cache.

### Fixed

- Recorded and watched video no longer piles up in the disk cache, which Docker counts as the container's memory: it grew by hundreds of megabytes a day.
- Connections of viewers whose network vanished are closed after about two minutes instead of staying open until a restart.
- Emote lists and chat indexes are let go when nobody uses them, and a chat index takes a third less memory.
- Log lines kept for the console are cut at 2 kB, and the database keeps a smaller cache.
- The player keeps fewer preview pictures and chat lines in memory.

## [0.2.1] - 2026-11-15

### Fixed

- Recordings interrupted by a crash are repaired without being read into memory: a long one could get the server killed at every start.
- A damaged video segment or date from Twitch no longer crashes a recording, stops the live checks or fills memory.
- The live checks start again by themselves, with an alert, if they ever crash.
- One failed database call no longer stops every later write until a restart.
- Parts of a broadcast merged into one file keep the right track numbers.

### Security

- Sign-in attempts are counted per IPv6 /64, so one machine can't guess without limit or lock everyone out.
- `vixion reset-password` no longer shows the password as it is typed.
- Answers from Twitch, Cloudflare and the router are read up to a size limit.
- The Twitch and Cloudflare tokens are left out of the configuration when it is printed.

## [0.2.0] - 2026-11-14

### Added

- `VIXION_UPNP` opens the video port on the router by UPnP, as Plex does, renews it and closes it on shutdown.
- `--port` and `--video-port` choose the ports without Docker.

### Changed

- **The ports are now 6280 (interface) and 6281 (video)**, away from those other self-hosted apps take: update the
  `ports:` of your compose file (`"6280:6280"` and `"6281:6281"`).
- The video always has its own port. On a local network it needs no setting: the browser asks for it at the
  interface's address, on port 6281. `VIXION_MEDIA_MODE`, `VIXION_HTTP_ADDR` and `VIXION_MEDIA_ADDR` are gone;
  `VIXION_MEDIA_DOMAIN` with a Cloudflare token or certificate files turns HTTPS on by itself.
- The Twitch token is required: Vixion doesn't start without `VIXION_TWITCH_TOKEN`. One saved from the interface by
  an earlier version still works, with a warning in the log.
- _Settings_ no longer reveals or copies the Twitch token.

### Fixed

- The server's errors show in the interface's language.

## [0.1.0] - 2026-11-14

### Added

- A setup code, printed in the server's log, is asked for when creating the first account.
- `VIXION_TRUST_PROXY`: client addresses are read from proxy headers only when it is set.
- A lasting audit log of account, role, setting and recording changes, and of token reveals.
- Checks Twitch on its own, every 30 seconds with a few channels and less often with hundreds, backing off
  when Twitch asks to.
- Records every broadcast of the channels you add, at source quality, H.264, HEVC or AV1 as
  Twitch sends it, with an H.264-only option. 1440p HEVC needs a Twitch account token.
- Skips ads, either with a Turbo or subscriber token or by switching players. The token is set with
  `VIXION_TWITCH_TOKEN`, `VIXION_TWITCH_TOKEN_FILE` or `--twitch-token`; the settings show it masked.
- Records chat and replays it in sync, with badges, Twitch, 7TV, BetterTTV and FrankerFaceZ
  emotes, timestamps that jump to the moment, and names linking to Twitch.
- Downloads of the video, the chat as JSON and as ASS subtitles, or both.
- Search bar for Twitch channels with suggestions; each channel has a page with its banner,
  live broadcast, recordings and past broadcasts still on Twitch, and an add button.
- Studio player: full-height video with chat filling the rest of the width, timeline and
  chapter list by category, seeking on press, keyboard shortcuts, full screen, and a compressor
  that evens out loud and quiet moments. The chat shows the last hundred messages at the
  playhead and older ones on scrolling up. A broadcast still being recorded opens once it ends.
- Each recording reopens where it was left, and its card shows how far it was watched.
- Administration page gathering statistics, logs, users and settings.
- Two volumes in the image: `/config` for the database, keys and certificates, `/recordings` for
  the recordings (`VIXION_RECORDINGS_DIR` outside Docker; by default `streams` in the data folder).
- Recordings are deleted after 14 days unless kept forever; per-streamer retention.
- Accounts with roles and per-person permissions; statistics, logs and alerts by webhook.
- Built-in HTTPS for the video address, with Let's Encrypt certificates through Cloudflare DNS.
- English and French; light, dark or system theme.

### Changed

- The player works held sideways on phones and tablets: video and chat side by side. A button
  (or C) hides the chat; in full screen on a touch screen the video takes it all and turns to
  landscape. Its title and controls are lighter on a small player.
- Fields are easier to use: taller on touch screens, white with a clear edge, numbers with − and +
  buttons and checked when left rather than at every key; larger switches.
- Menus stay on screen: they slide back in by an edge and scroll when taller than the room.
- The server card shows the configuration and recordings folders, where they come from on the
  host (or that they aren't mounted) and their free space, instead of the memory used.
- The administration pages fit phones and tablets: tabs in a grid, statistics as a list, logs and
  accounts that wrap instead of overflowing.
- The light theme has a light grey page, with white cards and panels.
- A new logo in the family of Vixeeny: a V in a ring running back to a red recording dot, dark on
  light pages and light on dark ones, with a home-screen icon.
- API answers are compressed (Brotli or gzip) and carry ETags, so unchanged lists come back empty.
- Chat is served from the file through a small index: a long, busy chat takes a few megabytes of
  memory instead of hundreds, and chat downloads start at once.
- Lighter player (MP4 only), smaller channel avatars, emotes fetched as soon as a recording starts,
  and database indexes for folder lookups and purges.
- Release binaries and images use mimalloc, tuned to rest at a few megabytes: musl's allocator
  served video at half the speed.
- A panic ends only the recording it happened in, which is then repaired, instead of the whole server.
- Images are built on Debian 13 distroless, with base images and Rust (1.100) pinned and kept up to
  date by Dependabot.

### Fixed

- Updating can't lose settings: one stored setting a version can't read falls back alone, instead of
  every setting going back to its default (a retention of "forever" turning into fourteen days).
- The database is copied to `vixion.db.before-vN` before an update changes it, a failed update is
  rolled back, and a database from a newer version is left untouched.
- Retention waits until broadcasts left in parts are merged, so it never deletes a part being merged.
- A tab left open across an update reloads once instead of showing a blank page, and a page that
  fails to draw offers to reload.
- The live console connects at once behind a reverse proxy, instead of after fifteen seconds.
- A recording part counts only its own skipped ads and chat messages: merged parts no longer double them.

### Security

- Media links belong to one account and stop working when it loses access; downloads need their
  own signed link.
- Someone who manages accounts can't grant anyone, themselves included, more than they hold.
- Changing one's password signs out the other devices.
- Sign-in hashing runs a few at a time, so a flood of attempts can't exhaust memory.
- Releases run every check first, and publish `SHA256SUMS` and signed build provenance for the
  binaries and images (`gh attestation verify`).
- The release workflow's write access is limited to its last step, and actions are pinned by commit.
- The compose file runs the container read-only, without capabilities or privilege escalation.

[Unreleased]: https://github.com/Xantoom/Vixion/compare/v0.6.1...HEAD
[0.6.1]: https://github.com/Xantoom/Vixion/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/Xantoom/Vixion/compare/v0.5.2...v0.6.0
[0.5.2]: https://github.com/Xantoom/Vixion/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/Xantoom/Vixion/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/Xantoom/Vixion/compare/v0.4.9...v0.5.0
[0.4.9]: https://github.com/Xantoom/Vixion/compare/v0.4.8...v0.4.9
[0.4.8]: https://github.com/Xantoom/Vixion/compare/v0.4.7...v0.4.8
[0.4.7]: https://github.com/Xantoom/Vixion/compare/v0.4.6...v0.4.7
[0.4.6]: https://github.com/Xantoom/Vixion/compare/v0.4.5...v0.4.6
[0.4.5]: https://github.com/Xantoom/Vixion/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/Xantoom/Vixion/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/Xantoom/Vixion/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/Xantoom/Vixion/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/Xantoom/Vixion/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Xantoom/Vixion/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/Xantoom/Vixion/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/Xantoom/Vixion/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Xantoom/Vixion/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/Xantoom/Vixion/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/Xantoom/Vixion/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Xantoom/Vixion/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Xantoom/Vixion/releases/tag/v0.1.0
