# Supreme Art Job Tracker

This internal app tracks job cards through CTP, Printing, Coatings, Die Cutting, Sorting, Pasting, Ready and Delivered. It uses plain HTML and JavaScript, Express and Postgres. The owners are not full-time developers. Explain changes in plain words and say what to click to see them.

This repo is public. Never commit passwords, connection strings, server IP addresses or client data.

## Where the code runs

The app runs on the company's own server with Coolify and Postgres. Coolify builds the UI inside the Docker image before the container starts.

| Branch | Site | Who sees it |
|---|---|---|
| `main` | app.supremeart.pk | **All staff, live** |
| `feature/hamza` | hamza.supremeart.pk | Hamza's test site |
| `dev-jawad` | jawad.supremeart.pk | Jawad's test site |

A push to one of these branches updates its site by itself in a minute or two. Other branches have no site.

- **Work on your own test branch, not on `main`.** Pull first: `main` changes often. Bring `main` into the test branch before starting (`git pull origin main`).
- **Push only when asked. Before a push to `main`, say in plain words that it goes live for all staff, and wait for a clear yes.** Try the change on the test site first.
- Never force-push, and never undo someone else's work to settle a merge clash. If both sides changed the same thing, show the two versions and ask.
- The test sites hold a copy of real business data: treat it as private. Nothing typed there reaches the live app. They don't have live updates (refresh to see a change) or ERP purchase orders.
- Server settings, databases, backups and web addresses are handled by Jawad in Coolify. If a change needs a new environment variable, say its name and what it is for; it must be added there before the code goes live.

## Find and edit the source

**Edit the page in `web/`.** The build overwrites `public/index.html` and Git ignores it. Put markup and external asset tags in `web/index.template.html` and inline CSS in `web/styles/base.css`. Keep both template markers intact. `scripts/build-ui.mjs` concatenates JavaScript into one classic script with shared globals. List each JavaScript file under `web/` once in `web/app.order.json` using its repository-relative path. Preserve execution order.

Search for the symbol in `web/` or `server.js` and read only the relevant range. Use `rg -a` or `git diff --text` for `web/reports/jobs.js`, which contains literal NUL bytes.

| Looking for | Search in `web/` |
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

Search `server.js` for the route, for example `/api/offcut-queue`. Independently loaded scripts stay in `public/`. Jobs paging and archive search use `public/jobs-paging.js`. Products paging uses `public/products-paging.js`. Design Tasks, Production Planning and PO Register pair `public/<name>.js` with `<name>-routes.js`. The Store uses `public/store/` and `store-routes.js`. See `db.js` for database connections and `live.js` for live updates and the report cache.

## How to work

- Do what was asked. Mention other problems you notice; don't fix them unasked.
- **New features go in their own files.** Follow `public/production-planning.js` and `production-planning-routes.js`. Put the menu button, empty mode container and script tag in the template. Search for `production-planning` under `web/` to locate the `setMode`, `TAB_ORDER` and access entries.
- Run `npm run build:ui` after edits under `web/` and refresh the browser. `npm start`, `npm run dev`, `npm run dev:branch` and `npm run test:ui` build first. Direct `node server.js` needs an existing build. Starting or importing the server initializes the database.

## Jawad’s test branch

The test site uses the layout and generated page from `codex/ui-build`. The earlier industrial theme is preserved under `public/ui/` and its [style guide](public/ui/guide.html) is available at `/ui/guide.html`. The theme is inactive on the main page. See `e3a8fc5` for the original Jobs, Store and Station markup before the split.

Run `npm run check:ui` to check staged changes under `web/` and `public/` for new hard-coded styles. The optional hook in `.githooks/` runs this check on ordinary commits. Use existing colour variables and keep the Station screens consistent for operators.

## Before every commit

1. `node --check` on every changed `.js` file.
2. Run `npm test` for unit tests. For UI changes, run `npm run test:ui` to rebuild, syntax-check the combined script and test the real page in Chromium with mocked sign-in and APIs. See [setup](README.md#build-and-test-locally). Both suites run without starting `server.js`.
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
