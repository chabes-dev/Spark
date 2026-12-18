# CLAUDE.md

## What this is
Spark is a **single-file app**: everything the browser runs (HTML, CSS, JS) lives in `index.html` at the repo root, plus
`apple-touch-icon.png` (180×180, the iPhone home-screen icon; green). The Cloudflare copy shows an ember version
(`apple-touch-icon-new.png`, served by the Worker at the same path; the tab favicon is recoloured off `*.vercel.app`) so the
owner can tell it apart from the old Vercel copy. No framework, no bundler, no build step.

Since 2026-10 there is also a **small server** in `api/` (Node-style handlers, owner-approved; run by a Cloudflare Worker, see Deploying) for sync, the Spark
email address and AI sorting. `package.json` exists only for its one dependency (`@anthropic-ai/sdk`); Vercel installs it.
The app still works fully offline/without the server: local data is the master copy.

## Working rules
- **Always discuss proposed changes with the owner before editing code.** Explain what you'd change and why, and wait for a go-ahead.
- Keep the app single-file. Don't add a build step, bundler, or more dependencies unless the owner explicitly asks.

## Deploying
- **Since 2026-11 Spark runs on Cloudflare** (a Worker named `spark`, like the owner's Daily Ritual app). The Vercel
  account was paused on 2026-10-24 because *other* apps used up the shared free Blob allowance, which took Spark down too.
- Deploy = commit + push to `main`. The GitHub repo is connected to the Cloudflare Worker (Workers Builds), and every
  push to `main` goes to production.
  (Until 2026-11-17 the Worker's production branch was mistakenly `claude/trusting-dijkstra-s4e24e`, so pushes there went
  live. The owner switched it to `main` in Cloudflare → spark → Settings → Builds. Other branches now only get preview
  builds, so work can be pushed to a `claude/…` branch for review; it goes live only when it reaches `main`.) `wrangler.jsonc` + `worker/index.js`: the Worker serves the repo root as static
  files (`.assetsignore` keeps server code, tests, docs and config out) and runs `/api/*` through the same `api/`
  handlers via a small req/res adapter, so `api/` stays the one copy of the server logic.
- Worker secrets (set in the Cloudflare dashboard, never in the repo): `SPARK_SYNC_CODE`, `KV_REST_API_URL`,
  `KV_REST_API_TOKEN` (the same Upstash database as before, so synced data carried over), `GEMINI_API_KEY`; optional
  `ALLOWED_SENDERS`, `INBOUND_KEY`, `SPARK_EMAIL`. Local run: `wrangler dev` with a `.dev.vars` file (gitignored).
- The old Vercel project `spark-v2` (`prj_htrvy05SfhaRoWfwMB7Lgib7hBwm`, team `team_9EpNt6jfuHaKQ6rhLde8MC8w`,
  https://spark-v2-chabes-devs-projects.vercel.app) is kept as a fallback and still builds from `main`.
  **Never create a new Vercel project.** Production must stay public (the iPhone home-screen app has no login).
- A new domain starts with empty localStorage: on a new address the owner re-enters the sync code to pull their data.
  Settings, `dumpDraft` and `active` don't sync: **Backup** (⋯ menu, `openBackup`) downloads all of `S` as
  `spark-backup-<date>.json`; Restore merges it (`mergeBackup`: by id, newer `updated`/`created` wins, backup settings win,
  a second draft becomes a "Recovered draft" page). Nothing local is ever deleted by a restore. Restore also reads the
  older morning pages `.txt` export (`dumpsFromTxt`; dates parsed in the device's locale by `parseLocalStamp`; pages
  whose text is already here are skipped).

## Data: handle with care
- All user data is in the browser's `localStorage` under the key **`spark_v1`** (`const KEY` in `index.html`).
- It is tied to the domain. A new project or domain means the owner loses their data.
- **Never change the localStorage key or the shape of the stored data without a migration** that reads the old
  format and upgrades it in place. Loading must never throw on older data.
- Shape (top level): `sparks`, `sessions` (creative writing), `dumps` (= the owner's **morning pages**), `motivators`,
  `projects` (`{id,name,created}`), `active`, `dumpDraft`, `settings`, `ui`. Sparks, sessions and dumps can carry a `projectId`.
  Sessions with `untimed:true` are free entries written from a project page (no timer, no dump). `ui.view` is
  `desk` | `history` | `sparks` | `project` (+ `ui.projectId`); History keeps `ui.histQ` (search) and `ui.histF` (filter).
- Existing migrations (keep them): string `collections` + `dump.collection` → `projects` + `projectId`;
  old keyboard typing presets → `classic` typewriter.
- **Three tabs: Desk · History · Sparks** (since 2026-11). Header: tabs, a sync tag, and a **⋯ menu** (`#topmenu`: Sync &
  email, Backup & restore, Import emails, Export morning pages .txt, Motivators). Phones swipe Desk ⇄ History ⇄ Sparks.
- **Desk** (`deskHtml`), the home screen. Wide screens: left = **Your writing** (calendar) + **Your work**; right = one
  sticky **writing block** (`.startblock`). Phones stack it with the writing block first.
  - Calendar (`writingByDay`) counts *all* writing per local day: dump words, session/entry/template words (`wc(notes)`),
    and sparks captured (their words, plus an orange **idea dot**). Stats: writing days in a row, pages streak (dumps only,
    `pagesByDay`), best writing streak, days written. Clicking a day (`DESK_DAY`, `deskDayHtml`) lists that day's items.
    The heatmap shows as many weeks as fit (`heatWeeks`: max 26 on phones, 44 on wide screens), so it never scrolls.
  - **Find for a brief** search bar between Your writing and Your work (`.dbbar`, `deskBriefHtml`/`wireDeskBrief`): owner
    wants it to be "just a search box". Enter or ✦ Find opens the usual brief sheet with the brief filled in and the
    search run (`openBrief(q,true)`; same engine as the Sparks tab, `findForBrief`). Nothing is listed on the Desk.
  - Your work: "This week" line (sessions, minutes, all words) + a projects table (last edited, words, this-week bar;
    a "No project" row opens History).
  - Writing block: plain/outlined until today's morning pages exist, then green (`.startblock.done`) with "Pages ✓ ·
    N words" and **Keep going**. Big **Start writing** (`#startbtn`, `startWriting`), **Today's pages** (`#deskpages`),
    **From template** (`#tplbtn`), and **Your line for today** (`lineOfDay`: one of the owner's `motivators` per day).
- **History** (`historyHtml`): everything written (pages, sessions, entries, resets, sparks) grouped by day, search +
  filter chips, 120 at a time. Wide screens read the picked item in a pane on the right (Open to edit, Project, Delete);
  phones open it directly. It replaced the old History and Morning pages sheets as the main way in (`openHistory`/`openDumps` remain).
- The app always opens on the Desk (boot sets `ui.view='desk'`). `settings.typingVol` (0–1, default 0.5) scales typing sounds.
  `settings.wsize` (0–5, default 2) picks the writing font size from `WSIZES`.
- Writing screens use typewriter scrolling (`.cbody.tw` + `recenter()`): the caret line is kept at the vertical middle.
- `prompts` (top level, `{id,text,created}`) are the owner's own thought starters, mixed with `BUILTIN_PROMPTS`; shown
  only when the owner clicks ✦ Prompt. A dump written with one shown stores it as `dump.prompt`.
- Flow: morning pages → Ready → "pages done" screen (Back to Desk / Continue to a creative session). Never jump straight
  into the duration picker after Ready.
- Entry points: one **Start writing** button (Desk writing block and project pages; `startWriting`) — morning pages first,
  or straight to the time/spark picker if today's pages exist (`pagesDoneToday`). No separate "quick start": 10 min is a
  chip on the picker. **Write** on a spark card skips pages and only asks for the time (`writeSpark`, `PICK_SPARK`).
  Desk's "Today's pages" is pages only.
- `active.paused` (ms left) marks a session paused by swipe-back; Desk/Sparks show a Resume/Finish bar.
  Starting a new session while one is paused asks first (`askPausedThen`, canvas phase `pausedq`).
- Lock switch (`#clock`, `toggleLock`) on morning pages, timed sessions and free entries: locked = append-only
  (no deletes, caret pinned to the end, autocorrect off; `wireAppendOnly`, flag is the textarea's `data-locked`).
  Remembered separately: `settings.lockPages` (default true) and `settings.lockWrite` (default false).
- New writing (wherever the lock switch shows) fades toward the top: `.cwrite.fading` mask, `updateFade` keeps the
  gradient pinned to the visible area. Reading old entries back stays crisp.
- After writing, the app asks for a title (canvas phase `title`, `askTitle`/`finishTitle`): Esc from pages, ending a
  session, leaving a new free entry. Pages-done screen has its own field (`#pdtitle`). Dumps store `title`; sessions use
  `sparkText` as their title. Empty writing is never asked. An empty title placeholder (`.sname.autofade`) fades out
  once writing starts (`.typing`); a typed title stays.
- **Writer look** (owner trying it for a few weeks, 2026-12): an iA Writer-inspired finish, `settings.look`
  (`classic` default | `writer`, per device) → `html[data-look]` (`applyLook`, also in `render`). Header **iA** switch
  (`#lookbtn`, `toggleLook`); ⋯ menu has "Writer look · on/off" (`#lookmenu`) and hide/show the switch
  (`settings.lookToggle`, `#looktog`). CSS overrides only (tokens, off-white #F5F5F5, hairlines instead of shadows,
  iA cyan accent); fonts are iA Writer Duo/Mono (SIL OFL, from @fontsource) self-hosted in `fonts/`.
  Writing screen in Writer: one paper (themes/scenes hidden, `#ctheme` hidden, `applyScene` skips), Duo at 0.86×wsize,
  line-height 1.8, and **focus mode** instead of the top fade on new writing (`settings.focus`: sentence|paragraph|off,
  `#cfocus` pill, `cycleFocus`): `wireFocus` wraps the textarea in `.iawrap` with an `.iafocus` copy behind it
  (`focusPaint`, `focusRange`); the textarea's text and caret go transparent. Colours sampled from iA: writing paper
  #F1F1F1, ink #141414, faded #ABABAB, UI accent iA cyan #12B8F2; **iA caret** = `.iacaret` in the copy (soft blue #94BDF3,
  ~0.14em wide, 1.6em tall, blinks only when idle; `.iawrap.caret` while focused with no selection). Focus · Off keeps the
  copy (all dark) so the caret stays. Empty new writing shows no hint text, just the caret at the writing size (owner's choice). Classic is untouched.
- Themes (canvas only, always light): `THEMES` + `THEME_LABEL` + `THEME_SWATCH`, picked from a popover. A theme can set
  `--ink*` and `--cfont` (Typewriter uses Courier Prime).
- Scenes (`hills`, `dawn`, `snow`) are art themes drawn in code: `sceneHtml`/`applyScene` put a `.scene` layer
  (z-index:-1) in the canvas, with a soft `.veil` behind the text column. Snow is a small canvas loop (`snowfall`).
  `settings.motion` (default on) plus the OS Reduce Motion setting (`motionOn()`) freeze Dawn and Snowfall.
  `clean` is pure white, no paper texture.
- Templates (`TEMPLATES`, now just `energy` = "Energy reset"): **From template** in the Desk writing block (`#tplbtn`)
  and on project pages (`#ptplbtn`) opens `openTemplates`. `newFromTemplate` makes an untimed session with
  `template`, `zone` (one of the four zones or null) and `answers[]` (one per question); the title (`sparkText`) is
  "Energy Reset — <weekday d month>" (en-GB). The review canvas shows it as a form (`tplHtml`/`wireTpl`): zone buttons with
  descriptions, fixed questions (not editable) and an answer box under each; nothing is required and there is no lock.
  `tplCompose` writes `notes` from the zone line + answered questions (history, search, sync). Left untouched, it's dropped.
- Morning pages are read back in History (filter "Pages"); the .txt export lives in the ⋯ menu.
- Sparks may carry an optional `title` (set in the spark editor), shown as a heading on the spark card.
- Phones: writing-screen settings hide behind ••• (`CBAR_OPEN`, `.cbar.open`), exit reads "Done" on touch (`TOUCH`),
  the canvas follows `visualViewport` so the centred line stays above the keyboard (`fitCanvas`), spark-card actions are
  always visible on `(hover:none)`, and locked pages block deletes via `beforeinput` and `selectionchange` too.
- Phones: horizontal swipe switches pages (Sparks ⇄ Desk; project → Desk). Ignored at the screen edges (browser
  back), on the heatmap, in fields, sheets and writing screens.
  Only `.pagebody` slides; the header stays put and the tab highlight (`#navind`, `placeNavInd`) follows the finger.
  The incoming page is drawn from `bodyHtml(view)`; `.pagebody` is `flow-root` so both line up exactly.
- Swipe/browser back is handled in-app (`appBack`, `goView`, one trap history entry). All exits go through `leaveCanvas()`
  so written text is always saved.

## Server (`api/`)
- **Status (2026-10-20):** sync is live (Upstash Redis connected via the Vercel Marketplace, `KV_REST_API_*` env).
  The owner chose **no paid AI**: AI runs on the **free Gemini API** (`GEMINI_API_KEY`, Google AI Studio free tier;
  `askGemini` tries `gemini-flash-lite-latest`, `gemini-flash-latest`, `gemini-2.5-flash-lite` in order, 18 s each;
  a 429 = free quota reached, treated like the daily budget). Claude (`ANTHROPIC_API_KEY`) is only used if no Gemini key.
  Free-tier prompts may be used by Google: don't route confidential client work through it. Email-in is **live since
  2026-11-24** via a Google Apps Script (see `/api/inbound` below); CloudMailin is not used. The owner is not a developer: keep any setup they must do to a few clicks.
- Storage: Upstash Redis via the Vercel Marketplace (env `UPSTASH_REDIS_REST_URL`/`_TOKEN` or `KV_REST_API_URL`/`_TOKEN`),
  called over REST with `fetch` (`api/_lib.js`). Keys: hash `items` (`<coll>:<id>` → JSON), zset `upd` (server write time,
  used for pulls), hash `msg` (email Message-ID → spark id, for threading), set `tags`.
- Env: `SPARK_SYNC_CODE` (the code a device enters to sync), `INBOUND_KEY` (secret in the email webhook URL),
  `SPARK_EMAIL` (address shown in the app), `ANTHROPIC_API_KEY` (AI sorting + brief search; optional),
  `ALLOWED_SENDERS` (comma-separated addresses that may email sparks in; unset = email-in closed),
  `AI_DAILY_LIMIT` (Claude calls per day across classify, brief search and email; default 300, then 429).
- `POST /api/sync` push changed items / pull changes since a server timestamp; newest `updated` wins; deletions are
  `{id,deleted:true}` tombstones. Synced collections: sparks, sessions, dumps, projects, prompts, motivators
  (not settings/ui/active/dumpDraft).
- `POST /api/inbound` (auth: Basic, password = `INBOUND_KEY`, or `?key=INBOUND_KEY`) CloudMailin "JSON (normalized)" webhook: new email → spark (title from subject,
  AI kind/tags); a reply (In-Reply-To/References) → follow-up in `spark.thread`, quoted history stripped.
  **How mail reaches it:** a Google Apps Script project "Spark email" (script.google.com, owner's Google account; not in
  this repo) runs `sendSparks` every 5 min: Gmail search `to:marcelogimeneschabes+spark@gmail.com newer_than:2d`, POSTs
  each new message in that same payload shape with Basic auth (`spark:` + `INBOUND_KEY`), and remembers handled Gmail ids
  in its Script Properties (`done`, last 400); non-200 is retried next run. `setup()` (re)creates the timer. Worker
  secrets: `INBOUND_KEY` (must match the script's `SPARK_KEY`; change both together) and `ALLOWED_SENDERS` (the owner's
  work and Gmail addresses). New sparks reach a device on its next sync pull.
- `POST /api/classify`, `POST /api/related` (brief mode) call Gemini (structured JSON via `responseJsonSchema`) or, without a
  Gemini key, Claude (`claude-opus-5-5`, structured JSON output, server-side refusal fallback). The spark library is a cached system block.
- Hardening: wrong sync codes are rate-limited (8/IP/15 min, 200/day), items are validated and `updated` is clamped
  to server time + 10 s, writes run under a Redis lock (`withLock`), spark follow-ups merge by id (`mergeSpark`),
  inbound mail is claimed with HSETNX before processing (`msg` values `pending:<ts>` while in flight), and every
  Claude call counts against `AI_DAILY_LIMIT`. Untrusted text in prompts is fenced (`fence`).
- Tests: `node .test/api.test.mjs` (server, fake Redis) and `NODE_PATH=$(npm root -g) node .test/client.test.cjs`
  (headless Chromium); `node .test/server.mjs` serves the app + api on :8800 with a fake Redis.

## Sparks (creative library)
- Capture box (`captureHtml`, Sparks + project pages): a visible card with a **+ Keep** button and a **+ Project** chip
  (`CAP_PROJECT`; draft kept in `CAP_DRAFT` across re-renders). Computer: Enter keeps, Shift+Enter new line. Phone
  (`TOUCH`): Enter is a new line, the button keeps. `#tags` typed while jotting become `tags` (`splitTags`); a line made
  only of tags is dropped from the text, a #word in a sentence stays.
- Sparks page filters: shelves (kind), tag chips, and a project `<select>` (`S.ui.sparkProj`: '' all, `__none`, or an id;
  picking a project also makes it the capture default).
- A capture is **one** spark (multi-line text stays together). Optional fields, all migration-free: `title`, `aiTitle`,
  `kind` (`idea|insight|name|brief|convo|link`; `kindByUser` when set by hand; otherwise `guessKind` heuristics),
  `tags[]`, `links[]`, `thread[]` (`{id,text,created,source}` follow-ups), `source` (`app|email|import`),
  `emailIds[]`, `classified`, `updated`.
- Sparks page (owner: "working well, keep it"): capture box, search across sparks/pages/writing (accent-insensitive),
  "Find for a brief" (AI via `/api/related`, keyword fallback offline), shelves by kind (Names = name wall), tag chips,
  cards. Import emails (⋯ menu; .mbox/.eml/.json, parsed in the browser, replies folded into threads, duplicates
  skipped by Message-ID).
- Tapping a card opens the spark sheet (`openSpark`): kind, title, full text, links, follow-ups, tags, actions.
- **Claude hand-off** (owner's `thought-inbox` skill): every card (top-right) and the spark sheet have **Inbox it** /
  **Spar on it** (`claudeBtns`, `wireClaude`). `claudeMessage` = `/thought-inbox ` (the skill's slash
  command, `CLAUDE_SKILL`) + "Inbox this: " | "Spar with me on this: " + title + text, cut at 10,000 chars (never
  mid-emoji). They open a **new chat** (`claude.ai/new?q=`): a project link (`claude.ai/project/<id>?q=`, `CLAUDE_PROJECT`
  = Strategy Agent teams) just kept loading on the owner's laptop, so it's not used. Account memory is shared, so the
  Thursday brief run still sees inboxed thoughts. Every tap also copies the prompt to the clipboard. On a computer (`!TOUCH`)
  `openClaude` opens the https link in a new tab straight away (the owner's work laptop can't run the Claude app). On a
  phone it opens the `claude://` link (`claudeNav`); if the page
  wasn't hidden/blurred 1.5 s later it opens `https://claude.ai/new?q=`, or shows a one-tap bar (`claudeFallbackBar`)
  when the tab is blocked (iPhone Safari always blocks it). One attempt at a time (`CLAUDE_BUSY`); the sheet saves its
  edits first. Note text leaves Spark only inside that link, on a tap.
- The daily reminder strip was replaced (owner's choice) by **Jot a spark** in the Desk writing block (`.sbjot`, the
  same `captureHtml`) and, after any capture is kept, a quiet bottom line "Kept. Inbox it · Spar on it" (`keptOffer`,
  9 s). AI is only ever an optional next step after writing. (`S.ui.nudgeHidden` may linger in old data; unused.)
- Capture template: **Use template** (`#captpl`, only while the box is empty) fills `CAP_TEMPLATE` (four prompts);
  never automatic. Enter walks prompt to prompt on a computer; prompts left empty are dropped on keep.
- "Why does this spark you?": `spark.note`, written on the full writing canvas (review kind `note`, `openNote`; sounds,
  themes, fade, lock). On close (`afterNote`) #tags in the note become tags and the AI re-reads the spark: classify gets
  the note separately and returns `facets` {tone, brands, categories, products, themes, formats} (`FACETS`), shown in the
  sheet (tap = search) and as a few chips + a note excerpt on the card. Search and brief mode include note and facets.
- `resurfaced`/`resurfaceHtml` (one older spark a day) is no longer shown on the Desk (owner's choice); the code remains.
- Sync client: `spark_sync` localStorage key (separate from `spark_v1`) holds code, `since`, per-item fingerprints,
  `skew` (server clock offset), `warn`. `save()` schedules a debounced sync; also on focus and every minute.
  `saveLocal()` saves without syncing. Fingerprints are committed only after the server accepted a push (pushed in
  chunks of 200). Mass deletions are held back (more than 10, and either over half a collection or over 20% overall).
  Server `conflicts` replace the local copy; an item with unsynced local edits is never replaced by its own echo.
  Deleting a follow-up records its id in `spark.threadDel` (the server merges threads by id).
- AI classify on the client backs off on failure (30 s doubling to 30 min) and gives a spark up after 3 tries.
- Security review and its fixes: `REVIEW.md`.

## History
- The old, Git-less project `spark` (`prj_AOg9SkC0ySUGtLadqnBrXS5LdCsc`, spark-chabes-devs-projects.vercel.app) was
  replaced by `spark-v2` on 2026-09-28. Data was moved over by hand from the old domain's localStorage. Don't deploy to the old project.
