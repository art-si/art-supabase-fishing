<p align="center">
  <img src="src/assets/images/logo.png" width="80" height="80" alt="Fishing" />
</p>

<h1 align="center">Fishing · Community Console</h1>

<p align="center">Review posts and comments, manage shared fishing spots, and resolve community reports.</p>

<p align="center">
  <a href="https://art-si.github.io/art-supabase-fishing/"><strong>Open the console</strong></a> ·
  <a href="design/console-guide.md">Operator guide (中文)</a> ·
  <a href="https://gitee.com/art-si/art-supabase-fishing">Gitee</a> ·
  <a href="https://github.com/art-si/art-supabase-fishing">GitHub</a> ·
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/art-si/art-supabase-fishing/actions/workflows/pages.yml"><img src="https://github.com/art-si/art-supabase-fishing/actions/workflows/pages.yml/badge.svg?branch=master" alt="GitHub Pages deployment" /></a>
</p>

The Fishing console gives reviewers and site administrators a shared view of the community. The web and mobile apps use the same Fishing accounts, profiles, media and business data. Reviewers can open a queue, inspect the original content and record a decision that takes effect on mobile.

**First sign-in** — Register in the Fishing mobile app. Sign in with a phone number, Fishing handle or verified email and password. Registered phone numbers can also receive a sign-in code. Members can manage their own profiles and account security. Management menus appear when the project owner grants the corresponding permissions.

![Community dashboard with review queues and daily activity counts, shown with synthetic data](design/images/overview.png)

<p align="center"><sub>Community dashboard with synthetic test data</sub></p>

## Working in the console

| Area | Tasks |
| --- | --- |
| Dashboard | Check pending counts and daily activity. Open a queue for comments, spot discussions or proposed edits. |
| Community | Review posts, images and videos. Open the comment count to read a thread, moderate comments or reply. |
| Fishing spots | Switch between listings, discussions, restriction notices and official no-fishing zones. Filter by source, water body and fishing status. Select a location on the map. |
| Reports | Review the current version of reported content and uphold or dismiss the report. Process water reports that members explicitly shared with the site. |
| Administration | Manage profiles, posting restrictions, comment settings, dictionaries, menus and reviewer roles. Inspect the audit log within your permissions. |

**Account recovery** — A site administrator can reset the password of an active member or reviewer with a verified phone number or email. Confirm the account and provide a reason. The default 24-character password appears once. A manually specified password requires two matching entries, at least six characters and no more than 72 UTF-8 bytes. Either method revokes existing sessions. Never put a password in the audit reason.

### Publication and visibility

With submission review enabled, the following rules apply to comments, spot discussions and replies. Site-wide settings, channel permissions and individual restrictions still apply.

| Submission | Decision | Visibility to other members |
| --- | --- | --- |
| Text classified as safe | Automatic approval | Visible after classification |
| Flagged text, uncertain result or service error | Human review | Visible only after approval |
| New image or video | Human review. Images stay within Fishing and are excluded from text classification. | Visible only after approval |
| Exact match for a previously flagged image | Fishing checks a file fingerprint and blocks publication | The attachment must be removed or replaced |

A report opens a case for a reviewer. Dismissing a report leaves the current visibility unchanged. Reviewers cannot rule on their own reports or content. Private journals, hidden fishing coordinates, original personal water reports and reporter identities stay out of the management lists.

[Review workflow (中文)](design/console-guide.md#投稿审核和水域上报) · [Two-account H5 acceptance results (中文)](design/comment-moderation-acceptance.md)

## Local development

Use Node.js 24 or a supported version starting at 22.21. Install pnpm 11.28.2, the version pinned in [package.json](package.json).

```sh
git clone https://gitee.com/art-si/art-supabase-fishing.git
cd art-supabase-fishing
pnpm install --frozen-lockfile
pnpm dev
```

Open the [local console](http://127.0.0.1:3026/). Installation requires access to the pinned Pro archive on Gitee. After installing with pnpm, you can also start the app with `npm run dev`.

> **Live data** — The checked-in `.env` points to the live Fishing project. A signed-in local session can change real content and permissions. Use the isolated browser tests below to experiment with moderation.

### Configuration

Copy [.env.example](.env.example) to `.env.local` for local overrides. Visitors can read values bundled as `VITE_*`. Keep passwords, sessions, server credentials and the AMap security code out of the client.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` | Use the supplied Fishing project URL and publishable key. The server resolves account roles. |
| `VITE_AMAP_KEY` | Public AMap Web JS key for map selection. Allow the production origin in AMap. |
| `VITE_AMAP_SERVICE_HOST` | Optional override for the Fishing map proxy. |
| `FISHING_MOBILE_ROOT` | Optional absolute path to a trusted H5 checkout. Local proxying is limited to loopback hosts. The app falls back to the Fishing service. |
| `VITE_BASE_URL` | Defaults to `/`. Include both leading and trailing slashes for subpath deployments. |
| `VITE_OUT_DIR` | Defaults to `docs`. Each build replaces this directory. Documentation lives in `design/`. |

### Verification

```sh
pnpm check
pnpm exec playwright install chromium
pnpm build
pnpm test:e2e
```

- `pnpm check` checks shared component boundaries, types, lint rules, UI conventions and unit tests.
- Playwright runs the build in Chromium with intercepted API requests and synthetic records. For local tests without an AMap key, set `VITE_AMAP_KEY=playwright-local-stub` before building in a test shell. Keep that build out of production.
- [Database transaction tests](supabase/tests/) depend on the existing Fishing schema. Run each script through its final rollback in an authorized environment. Record browser tests, database checks and live account tests separately.

## Deploying to GitHub Pages

After the [Gitee source repository](https://gitee.com/art-si/art-supabase-fishing) mirrors `master` to GitHub, the [workflow](.github/workflows/pages.yml) installs locked dependencies, runs the checks and builds for the path reported by Pages. It checks entry assets and region data before uploading the contents of `docs/`.

- **Site** — [https://art-si.github.io/art-supabase-fishing/](https://art-si.github.io/art-supabase-fishing/) uses hash routing.
- **Repository settings** — Select GitHub Actions as the Pages source and set `VITE_AMAP_KEY` as an Actions repository variable. When the domain changes, check the AMap origin and the exact Fishing Auth redirect URL, including the trailing slash. Preserve mobile redirect URLs.
- **Redeploy or roll back** — Run [Deploy Fishing Web](https://github.com/art-si/art-supabase-fishing/actions/workflows/pages.yml) manually on `master` to redeploy. To roll back, revert the change on Gitee and verify the mirrored deployment commit.
- **Backend** — Pages deploys static web assets only. Manage migrations, Edge Functions and email templates separately. Check [backend prerequisites and release order (中文)](design/console-guide.md#开发与部署参考) before releasing a client that depends on new APIs.

## Code and documentation

The console uses Vue 3, TypeScript, Vite and Supabase. A pinned build of `art-supabase-pro` provides layout, theming, route registration and shared controls. This repository owns the Fishing workflows, sessions, permissions and data access.

| Path | Responsibility |
| --- | --- |
| [src/views](src/views/) | Dashboard, community, fishing spots, accounts and administration |
| [src/api](src/api/) · [src/domain](src/domain/) | Fishing clients, access rules, forms and business logic |
| [src/router](src/router/) · [src/store](src/store/) | Dynamic menus, view registration and session state |
| [supabase](supabase/) | Incremental changes to the mobile schema, review functions, email templates and SQL checks |
| [tests](tests/) | Unit tests, browser tests and fixtures |

Further reading in Chinese — [Operator guide](design/console-guide.md) · [Web and H5 workflows](design/web-h5-workflow-review.md) · [Menu permissions](design/menu-role-access-assessment.md) · [Shared UI](design/pro-ui-reuse-assessment.md). See the [water data manifest](src/assets/water-index/manifest.json) for the dataset source and license.
