# Supreme Art Job Tracker

Internal app for a packaging press: job cards move through the stages CTP, Printing, Coatings, Die Cutting, Sorting, Pasting, Ready, Delivered. Plain HTML/JS, Express, Postgres. No build step, no framework, no test suite. The owners are not full-time developers: explain in plain words, and say what to click to see a change.

This repo is public. Never commit passwords, connection strings, server addresses or client data.

## Save tokens: never read the big files whole

`public/index.html` is about 53,000 lines (around a million tokens) and `server.js` about 19,000. Search for a function name, then read only that range.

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
| Shared helpers | `function api`, `esc`, `jsStr`, `notify`, `openModal`, `fmtDMY`, `seeBtn` |

In `server.js`, search for the address, e.g. `'/api/offcut-queue`. In their own files: the Jobs list's pages, search of old jobs and order (`public/jobs-paging.js`), Design Tasks, Production Planning, PO Register (`public/<name>.js` + `<name>-routes.js`), Store (`public/store/`, `store-routes.js`), database connection (`db.js`), live updates and report cache (`live.js`).

## One kind of work at a time

- **UI work** changes looks only: `public/ui/*.css` and the markup or classes of the screen. Don't change logic, saves or server code.
- **Feature work** changes behaviour. Build its screen from the ready-made `ui-` classes and don't restyle other things on the way.
- If a request mixes both, do them as separate commits, feature first. If it is large, suggest a new session for the second part.
- Do what was asked. Mention other problems you notice; don't fix them unasked.

## New features go in their own files

Follow `public/production-planning.js` + `production-planning-routes.js`. `index.html` only gets the menu button, the empty `<div class="main" id="...-mode">`, the `setMode` / `TAB_ORDER` / access entries and the `<script>` line (search `production-planning` to see every place). Don't add new features to the middle of `index.html` or `server.js`.

## UI rules

The style guide is `public/ui/guide.html` (open `/ui/guide.html`). Building blocks: `public/ui/components.css`. Colour names and the Jobs page look: `public/ui/industrial.css`. The other tabs' older classes: `public/ui/screens.css`. The Store page: `public/ui/store.css`.

- **Never change how the Station looks** (Station, and the manager's Daily Production and Operators tabs). Floor staff know it by sight. `setMode` takes the class `ui-ind` off the body there, so every new rule in `public/ui/` must start with `body.ui-ind`. A picture (emoji) only the floor should see goes in `<span class="floor-icon">`. When a function is shared with the Station, check `stationLook()`.
- Use the `ui-` classes: `ui-btn`, `ui-toolbar`, `ui-tabs`, `ui-stages`, `ui-tag`, `ui-figure`, `ui-table`, `ui-field`, `ui-card`, `ui-panel`, `ui-menu`, `ui-head`.
- Never write a colour code. Use a name: `var(--i-ok)`, `var(--i-text)` and so on.
- Colour means status: green done, blue current, amber waiting, red blocked or late. Purple is only for MIL.
- One primary button per area. The next step is `ui-btn--next`. Everything else is a plain `ui-btn`. Rare actions go in a menu, Delete last.
- No emoji in new buttons or headings, no gradients, no decorative shadows or animation. Leave the station machine pictures alone.
- Clickable things look clickable; labels don't. Controls and columns line up.
- Check at 1600, 1280 and 768 px wide.
- **Something the guide doesn't cover is the owners' decision.** Add it to "To decide" in `guide.html` with 2 or 3 options side by side, and ask. When a message says "Style guide decision N: option X", put that look in `components.css`, use it in the app, remove the question and add a line under "Decided".

## Before every commit

1. `npm run check:ui` finds new colours, gradients, shadows and animations. Fix them; don't skip the check. A real exception (print layout, a picture) gets `ui-ok: <reason>` in a comment on that line.
2. `node --check` on every changed `.js` file. For `index.html`, check that its script block still parses.
3. Changed a file loaded with `?v=`? Raise that number wherever it is loaded, or browsers keep the old copy for a day.

Once per computer: `git config core.hooksPath .githooks` runs the UI check on every commit.

Commit messages say what changed for the user, in plain words. `main` is the live app and deploys on push: only push when the owner asks.

## Traps

- **Permissions are checked twice**: `seeBtn` / `hasPerm` in the page and `requirePermission` / `userHasBtn` on the server. A new button or route needs both.
- **Database changes**: a new table or column in the start-up schema only runs when `SCHEMA_VERSION` in `server.js` changes.
- **`jobs` in the page is not every job.** Jobs delivered over 30 days ago load on demand: `jobsArchiveFor` or `ensureJobsArchive`. Totals and exports must use them. The Jobs tab doesn't: it has a small index of the old jobs and loads the full ones a page at a time (`public/jobs-paging.js`). A new filter there must work on an index row (`_slim`), so add the field it reads to `?archived=1&index=1` in `server.js`.
- **A job's history isn't in the list.** Load it with `loadJobLog`; the list only has `last_log`.
- **Group cards edit the normal card's HTML with text replacement.** After changing `renderJobRowCompact` or `renderJobCard`, look at a MIL group card too.
- **Two start-up paths**: `init()` (page loaded while signed in) and `onGoogleCredential()` (signing in on the page). Start-up work belongs in both.
- **Never show "Saved" before the server confirms.** Show "Saving", then "Saved"; if it fails, say so and keep what was typed.
- **Always escape**: `esc()` for text in HTML, `jsStr()` inside `onclick`.
- **Two hosts for now**: the code runs on Vercel with Neon, and on our own server with plain Postgres. Use `db.js`; don't import a database driver directly. The server clock is UTC; business dates use `BUSINESS_TZ`.
- **`DEV_BYPASS_AUTH` is for a local copy only**, never on a server. Never test against the live database.
