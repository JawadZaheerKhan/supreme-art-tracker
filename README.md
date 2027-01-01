# Job Tracker — Supreme Art

Packaging press job tracking system.

## Build and test locally

Use Node.js 24 from the repository root. Building and testing work without a database, credentials or a running app.

```sh
npm ci
npm run build:ui
npm test
npx playwright install chromium
npm run test:ui
```

`npm test` runs the unit tests only. Install Chromium once for Playwright. `npm run test:ui` rebuilds the page and runs Chromium against a local static server with mocked API responses and sign-in.

## Continuous integration

[GitHub Actions](.github/workflows/ci.yml) runs two checks on branch pushes and pull requests. The first installs from the lockfile on Node 24 and runs the unit and Chromium tests without retries. On browser failures, download `browser-failures` from the run summary within seven days for screenshots and request logs.

The second check builds the production Dockerfile before generating any HTML on the runner. It reads the image's page as the non-root `node` user, compares it byte for byte with an independent build, and checks that tests and Playwright are absent. CI uses no database, publishes no image and performs no deployment. Coolify's branch deployments are separate.

## Edit the page

| To change | Edit |
|---|---|
| Page structure, navigation markup and script tags | `web/index.template.html` |
| Inline styles | `web/styles/base.css` |
| Inline JavaScript | The relevant file under `web/`, such as `web/jobs/sync.js` |
| Script order | `web/app.order.json`, with each JavaScript source listed once by its repository-relative path |
| Separately loaded features and assets | Their existing files in `public/`, such as `public/design-tasks.js` |

`scripts/build-ui.mjs` combines the JavaScript into one classic script in manifest order and inserts it and the CSS into the template. The scripts share global scope. Keep the template markers and script order intact when editing a feature.

**`public/index.html` is generated and ignored by Git.** Commit the sources. While the app is running, run `npm run build:ui` after saving changes under `web/`, then refresh the browser.

## Run the full app

The Express server initializes the database on startup. Use a separate development PostgreSQL database and local sign-in settings. Never point a development or test run at production. Keep credentials, connection strings and client data out of this public repository.

1. Set `DATABASE_URL` for the development database in an untracked `.env` in the repository root. Configure `GOOGLE_CLIENT_ID` and `JWT_SECRET` for local sign-in.
2. Run `npm run dev` and open `http://localhost:3000`. For a separate branch configuration, use `npm run dev:branch` with `.env.dev`.

Both development commands and `npm start` build the page before starting Express. `npm start` uses the process environment. If you invoke `node server.js` directly, run `npm run build:ui` first.

## Deployment

Coolify builds the Docker image on the company's VPS. The Dockerfile installs production dependencies, copies the sources and builds the page before starting `node server.js` as the `node` user. The server serves the generated file directly.

Pushing a monitored branch updates its site. **A push to `main` goes live for all staff.** Test on a development branch first and get explicit approval before pushing. See [branch and data safeguards](CLAUDE.md#where-the-code-runs).

## Stages
CTP Plate Making → Printing → Coatings → Die Cutting → Sorting → Pasting → Finished → Delivered
