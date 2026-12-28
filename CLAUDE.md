# Supreme Art Job Tracker

Internal app for a packaging press: job cards move through the stages CTP, Printing, Coatings, Die Cutting, Sorting, Pasting, Ready, Delivered. Plain HTML/JS, Express, Postgres. No build step, no framework, no test suite. The owners are not full-time developers: explain in plain words, and say what to click to see a change.

This repo is public. Never commit passwords, connection strings, server IP addresses or client data.

## Where the code runs

The app runs on the company's own server (Coolify) with Postgres. It moved from Vercel and Neon in December 2026; anything that still says Vercel is live, like the README, is out of date.

| Branch | Site | Who sees it |
|---|---|---|
| `main` | app.supremeart.pk | **All staff, live** |
| `feature/hamza` | hamza.supremeart.pk | Hamza's test site |
| `dev-jawad` | jawad-vps.supremeart.pk | Jawad's test site |

A push to one of these branches updates its site by itself in a minute or two. Other branches have no site.

- **Work on your own test branch, not on `main`.** Pull first: `main` changes often. Bring `main` into the test branch before starting (`git pull origin main`).
- **Push only when asked. Before a push to `main`, say in plain words that it goes live for all staff, and wait for a clear yes.** Try the change on the test site first.
- Never force-push, and never undo someone else's work to settle a merge clash. If both sides changed the same thing, show the two versions and ask.
- The test sites hold a copy of real business data: treat it as private. Nothing typed there reaches the live app. They don't have live updates (refresh to see a change) or ERP purchase orders.
- Server settings, databases, backups and web addresses are handled by Jawad in Coolify. If a change needs a new environment variable, say its name and what it is for; it must be added there before the code goes live.

## Save tokens: never read the big files whole

`public/index.html` is about 55,000 lines (around a million tokens) and `server.js` about 20,000. Search for a function name, then read only that range.

| Looking for | Search in `public/index.html` |
|---|---|
| Opening a tab | `function setMode`, `TAB_ORDER` |
| Jobs page | `function renderJobs`, `renderStats`, `renderTabs`, `<div class="main" id="jobs-mode">` |
| A card in the Jobs list | `function renderJobRowCompact` (`renderJobCard` is the client and group view) |
| MIL group card | `function renderGroupTileCompact`, `groupActionsHtml`, `groupBadgesHtml` |
| Job card form, its print | `function jobForm`, `buildPrintCard` |
| Station screens | `function stationUpdateHtml` |
| Dashboard | `function renderCeoDash` |
| Inventory | `function renderInventory` |
| Loading jobs, live updates | `function loadJobs`, `startLiveUpdates` |
| What loads at start-up | `function startupLoaders` |
| Shared helpers | `function api`, `esc`, `jsStr`, `notify`, `openModal`, `fmtDMY`, `seeBtn` |

In `server.js`, search for the address, e.g. `'/api/offcut-queue`. In their own files: the Jobs list's pages, search of old jobs and order (`public/jobs-paging.js`), the Products list's pages (`public/products-paging.js`), Design Tasks, Production Planning, PO Register (`public/<name>.js` + `<name>-routes.js`), Store (`public/store/`, `store-routes.js`), database connection (`db.js`), live updates and report cache (`live.js`).

## How to work

- Do what was asked. Mention other problems you notice; don't fix them unasked.
- **New features go in their own files.** Follow `public/production-planning.js` + `production-planning-routes.js`. `index.html` only gets the menu button, the empty `<div class="main" id="...-mode">`, the `setMode` / `TAB_ORDER` / access entries and the `<script>` line (search `production-planning` to see every place). Don't add new features to the middle of `index.html` or `server.js`.

## Before every commit

1. `node --check` on every changed `.js` file.
2. Changed `public/index.html`? Check that its scripts still parse. One mistake there stops the whole app:
   ```bash
   node -e 'const h=require("fs").readFileSync("public/index.html","utf8");for(const m of h.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="(?!text\/javascript|module))[^>]*>([\s\S]*?)<\/script>/g))new (require("vm").Script)(m[1]);console.log("scripts ok")'
   ```
3. Changed a file loaded with `?v=`? Raise that number wherever it is loaded, or browsers keep the old copy.

Commit messages say what changed for the user, in plain words.

## Traps

- **Permissions are checked twice**: `seeBtn` / `hasPerm` in the page and `requirePermission` / `userHasBtn` on the server. A new button or route needs both.
- **Database changes**: a new table or column in the start-up schema only runs when `SCHEMA_VERSION` in `server.js` changes (`STORE_SCHEMA` in `store-routes.js` for the Store). The live database changes as soon as the code goes live, so only add; never drop or rename without asking.
- **`jobs` in the page is not every job.** Jobs delivered over 30 days ago load on demand: `jobsArchiveFor` or `ensureJobsArchive`. Totals and exports must use them. The Jobs tab doesn't: it has a small index of the old jobs and loads the full ones a page at a time (`public/jobs-paging.js`). A new filter there must work on an index row (`_slim`), so add the field it reads to `?archived=1&index=1` in `server.js`.
- **A job's history isn't in the list.** Load it with `loadJobLog`; the list only has `last_log`.
- **Reports made with `cachedGet` share one answer between everyone allowed to open them.** Don't put anything in them that depends on who is asking.
- **Group cards edit the normal card's HTML with text replacement.** After changing `renderJobRowCompact` or `renderJobCard`, look at a MIL group card too.
- **Two start-up paths**: `init()` (page loaded while signed in) and `onGoogleCredential()` (signing in on the page). Data to load goes in `startupLoaders()`, which both use; other start-up work belongs in both.
- **Never show "Saved" before the server confirms.** Show "Saving", then "Saved"; if it fails, say so and keep what was typed.
- **Always escape**: `esc()` for text in HTML, `jsStr()` inside `onclick`.
- **Database connection**: use `db.js`; don't import a database driver directly. The server clock is UTC; business dates use `BUSINESS_TZ`.
- **The ERP is a separate app.** The Store only reads its purchase orders (`ERP_DATABASE_URL`, read only). Never write to it.
- **`DEV_BYPASS_AUTH` is for a local copy only**, never on a server. Never test against the live database.
