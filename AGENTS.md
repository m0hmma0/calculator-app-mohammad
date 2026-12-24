# Sabboura — handbook for coding agents

A collaborative infinite whiteboard for the browser, used by a teacher with classes:
boards, sharing, live collaboration, presenting, classroom roles. Built in phases; each
phase ends with something the user checks themselves against a written checklist.

This file is the one source of notes for any coding agent (Codex reads `AGENTS.md`;
Claude Code reads `CLAUDE.md`, which only imports this file). Every session reads it, so
**keep it short**: history goes in `docs/history.md` and traps in `docs/pitfalls.md`, to
be searched when needed (see "Where to look things up"). `git log` is the other source of
truth: each phase is one commit whose message says what it added and what it fixed.

## Start here

**Live:** <https://sabboura.read4more.com>. The old address,
<https://sabboura.mh-hamad.workers.dev>, sends page visits there (a permanent
redirect; its `/api/` still answers, for tabs left open).

**State (27 November 2026):** every planned phase, 0–18, is built, tested and deployed.
The user has checked Phases 0–5 and 7 against their lists; 6 and 8–18 are deployed and
not yet checked by them. What is left of the plan:

- Phase 18, item 5: the user looks at Cloudflare's and Firebase's usage after a week of
  real use (from 27 November) to confirm everything sits inside the free plans.
- The user checking the built phases against `docs/plan.html`. Expect bug reports from
  that; fix them as they come.

**Parked by the user** (only when asked): Arabic and right-to-left text; dark mode, high
contrast, reduced motion; onboarding; empty and error screens; an accessibility audit;
student picture uploads; anything on read4more.com itself; "see the stroke before it
ends"; Chrome zoom; the owner undoing a collaborator's steps; opening the app offline
after a reload (no service worker). Not built from the original Phase 9: LaTeX,
`.excalidraw` import, emoji reactions.

### Accounts, ownership and access

Everything belongs to the user; agents only hold a deploy key.

- **Cloudflare** (free plan; the user's account): the Worker `sabboura`, the D1
  database `sabboura`, the R2 bucket `sabboura-files`, the Durable Object class
  `BoardRoom`, three rate-limit bindings, and the zone **read4more.com** (the user's own
  domain, bought from a registrar; its DNS is on this account). `sabboura.read4more.com`
  is a Workers custom domain (`routes` in `wrangler.toml`). The old address is
  `<worker name>.<account's workers.dev subdomain>`: renaming the Worker, renaming the
  subdomain or moving to another Cloudflare account ends it for good. read4more.com's
  own site is the user's and is not touched.
- **Firebase** project `r4m-whiteboard`: Google sign-in only. Its authorised domains
  must list `sabboura.read4more.com` and `sabboura.mh-hamad.workers.dev` (both done).
  The web config is public and lives in `.env.example`.
- **GitHub** repository `m0hmma0/calculator-app-mohammad`; CI runs `.github/workflows/ci.yml`
  (format, lint, types, unit, both Playwright projects) on every push.
- **Deploy key:** `CLOUDFLARE_API_TOKEN`, held as an environment secret of the agent's
  environment, never in the repository or in chat. It can deploy the Worker, D1, R2 and
  the custom domain; it cannot read the zone's DNS records. If an agent has no token,
  hand the user the commands instead. **Never ask for a token, key or password in chat;
  direct the user to their environment's secrets.**
- Builds read `.env` (gitignored): `cp .env.example .env` first, or the bundle falls
  back to the signed-out, single local board.
- Claude-only extras the user may mention: a published preview of the signed-out
  build and the plan as pages on claude.ai (private to the user). Other agents cannot
  open them; `docs/plan.html` is the plan, kept in step by hand.

### How the user wants work done

- **Branch:** work on `main`, push to `main` and deploy only from `main` (the user's
  decision, 24 December 2026). The old branch, `claude/collaborative-whiteboard-app-hqkq5u`,
  was merged into it that day: do not commit to it or deploy from it, and do not delete
  it (the user wants it for previews later). If a session is
  set up to push only to a branch of its own, start that branch from `main`, and get
  the user's go-ahead to bring it into `main` before deploying. Never force-push
  `main`; open a pull request only when asked.
- **More than one agent works here** (Claude Code and others, all on `main`), and
  each deploys. Before starting, and again **before every deploy**,
  `git fetch origin main && git merge FETCH_HEAD`: a deploy builds what is checked
  out, so deploying a stale checkout takes other agents' live work off the site. On
  6 December a deploy without the 28 November commits did that for three minutes.
  `npx wrangler deployments list` shows who deployed what and when.
- **"The faster way"** (agreed 26 November): run `npm run check` and the Playwright
  specs that touch the change locally, commit, push, **deploy at once**
  (`npm run deploy`; apply any new migration remotely first), then look at CI on GitHub
  afterwards and fix and redeploy if it fails for a real reason. Known noise, not real
  failures: the local test server dying mid-suite (see `docs/pitfalls.md`), and document.spec
  "survives the tab being closed part-way through" (flaky, about 1 run in 6).
- One commit per phase or per request, its message saying what was added, what was
  fixed and how it was tested.
- Before building a large request, show a short plan and wait for the go-ahead (the
  user asked for that for the mobile and presenting list); small fixes go straight in.
- Ask when a choice is really theirs (a name, an address, which of two behaviours);
  otherwise decide and say what was decided.
- Report honestly: what failed, what was skipped, what could not be verified (the
  live site, for one, cannot be opened from Claude's cloud container). The user is not
  a developer: answer in plain words, with what they need to click or check.
- Keep `docs/plan.html` and `docs/history.md` up to date with each change worth knowing.
- Tell them what a change costs on the free plan before adding anything that writes
  or sends per change (see "Traps that matter to every session" below).

### Tooling notes per agent

- Any agent: Node 22+, `npm ci`, then the commands below. End-to-end tests need a
  Chromium that matches the pinned Playwright (`npx playwright install chromium`).
- Claude Code's cloud container: Chromium is pre-installed but older than the pinned
  Playwright, so pass `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium`; its
  proxy blocks `*.workers.dev` and read4more.com, so the live site cannot be fetched
  from there (`npx wrangler deployments list` confirms a deploy).

## Making a lesson

When the user asks for a lesson, follow [`docs/lessons.md`](docs/lessons.md) and nothing
else: one short JSON file and `scripts/lesson.mjs` make the pictures, the preview and the
board. No other part of this repository needs reading for it.

## How it fits together

Images are stored once each under their SHA-256 (`shared/files.ts`); `GET /api/files/:hash`
is public because the hash is the capability. Unused images are swept only when a
trash is emptied, so undo still works until then.

Each board has a room — the `BoardRoom` Durable Object (`worker/room.ts`), SQLite-backed.
It owns the board's content: an append-only update log plus snapshots every 200
entries, from which version history is read. Changes are applied and passed on at
once but written to the log once a second, one entry per person (`flush`, `FLUSH_MS`);
the sender's ack waits for the write, and anything held is written at once when a
socket closes, before history is read and at the alarm. On connect the room asks
editors and Answer people for anything it lacks, which is how changes it held but lost
in a restart, and answers typed offline, come back. It writes the R2 snapshot and the D1
search text and image references itself, two seconds after changes (an alarm). The
browser only uploads the thumbnail. A room with no storage seeds itself from the R2
snapshot, which is how pre-Phase-7 boards and duplicates arrive. Sockets hibernate;
auth is the first message (a browser cannot put a token on a WebSocket).

**Access is one rule, `worker/access.ts`,** used by every REST route and by the room. A
board's chain is the board then each folder above it; a person grant (by email) applies
from the nearest resource that has one, a link applies if its token was presented and
its audience admits this person, and the stronger of the two wins. Guests (a link, no
account) send `x-share-key` and a chosen name; the room labels them "(guest)". The room
refuses edits from anyone below editor (the Phase 8 gate) and re-checks every open
socket when sharing changes (`tellRooms(..., '/reauthorize')`) or a link expires (its
alarm). Comments, notifications (in-app only; no email) and the audit log live in D1.

The full plan, every phase's checklist included, is `docs/plan.html` (a copy of the
user's plan page on claude.ai, <https://claude.ai/artifact/CfqvTAYeG43t2mcbJEBaQ2>; a
signed-out preview of the build is <https://claude.ai/artifact/MxJJwHz82XCdHNVmAKwC4a>
— Claude republishes both after each phase, rebuilding the preview with `.env` moved
aside).

## Where to look things up

Do not read these whole; search them for the part you are working on.

- [`docs/history.md`](docs/history.md): how each part was built and why (presenting,
  frames, web pages, recording, roles, locks, undo, settings, the dashboard, following).
- [`docs/pitfalls.md`](docs/pitfalls.md): traps already found, most of them about tests.
- `README.md`: the phase table, architecture, running and deploying.
- `docs/plan.html`: every phase's checklist, for the user to check against.

## Deploying

`npm run deploy` builds and runs `wrangler deploy`. It needs `CLOUDFLARE_API_TOKEN` as
an environment secret (Workers Scripts: Edit, D1: Edit, R2: Edit) and `.env` with the
Firebase web config (`cp .env.example .env`; the values are public: project
`r4m-whiteboard`). `.env` is gitignored, so a fresh checkout must recreate it before
building, or the bundle falls back to local-only mode. The container's proxy blocks `*.workers.dev`, so
the live site cannot be fetched from here; `npx wrangler deployments list` confirms a
deploy. Google sign-in needs `sabboura.mh-hamad.workers.dev` and `sabboura.read4more.com` in
Firebase's authorised domains. The custom domain is `routes` in wrangler.toml
(`custom_domain = true`; read4more.com is a zone on the same Cloudflare account). Page
visits to a `*.workers.dev` address get a 301 to `CANONICAL_HOST` (`worker/redirect.ts`;
`/api/` is left alone so open tabs keep working); for that, pages reach the Worker
first (`run_worker_first` in wrangler.toml, all but `/assets/*` and the favicon). Local
wrangler dev rewrites the Host header, so the rule is unit-tested, not seen in e2e.

Never ask for a token, key or password in chat; direct the user to environment
secrets instead.

## Working agreement

- See "How the user wants work done" above. Claude Code ends commit messages with the
  attribution trailers its session gives; other agents follow their own convention.
- **Run `npm run check` before every commit.** CI has caught an unformatted file more
  than once; it is the whole check, not just the tests.
- After each phase (Claude only): rebuild the preview and republish it to the same
  artifact URL, so the user always has something to click. Another agent tells the
  user the change is live at sabboura.read4more.com instead.
- Report what actually happened — failing tests, skipped scope, limitations — rather
  than a summary that reads better than the truth.

## Commands

```bash
npm run dev                    # Vite dev server
npm run check                  # format, lint, typecheck, unit tests — before committing
npm test                       # unit (Vitest)
npm run test:e2e               # browser (Playwright): canvas + workspace projects
npm run build:preview          # single-file preview.html for publishing as an artifact
node scripts/test-backend.mjs  # Worker + local D1/R2 on :8788, key server on :8799
```

End-to-end tests need a browser. In this container Chromium predates the pinned
Playwright, so pass `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium`.

## Traps that matter to every session

The rest are in [`docs/pitfalls.md`](docs/pitfalls.md).

- **The account is on Cloudflare's free plan, and its daily caps are the budget.** Before
  adding anything that writes per change or sends per frame, work out its daily cost.
- A new migration must be applied remotely **before** `npm run deploy`
  (`npx wrangler d1 migrations apply sabboura --remote`).
- **Editing files with a script skips Prettier.** Run `npx prettier --write` on them.
- **`pkill -f "wrangler dev"` kills your own shell**, as does any pattern that matches the
  command running it. Stop servers by process id.
- **`npm run dev` draws an empty board**: in development mode the canvas never gets its
  first frame. To look at a board, use `npm run build` and `npm run preview`.
- **A control inside the stage needs `data-hud`**, or the canvas takes the press.

## Design decisions worth not relitigating

- **Web only.** React Native was dropped deliberately — it made Arabic text, clipboard
  paste and desktop file-drop much harder for no gain, since no app store is wanted.
- **Shift frees an image's aspect ratio** rather than locking it. The reverse of
  Figma, and intentional: it was asked for.
- **The camera and the laser trail stay out of the shared document.** The camera is
  personal (localStorage); the laser is ephemeral by definition.
- **Group boxes and bound connector endpoints are derived on read**, not stored, so no
  peer races to write a value every peer can compute.
- **Undo is scoped to this tab's origin**, which is what makes it undo only your own
  edits once collaboration lands in Phase 7.
- **A build with no Firebase project is still a whiteboard**, falling back to one local
  board. A deployment without sign-in should be usable, not a locked door.

## Testing posture

Prove behaviour, not implementation. The backend tests run the real Worker against
local D1 and R2 and verify real RS256 tokens against a key server of their own — the
verification path is never stubbed, because that is the part most worth proving. When
a test needs something the app does not expose, add the readout to the UI if a user
would want it too (that is where the inspector's X/Y/W/H came from); otherwise assert
through pixels or the DOM rather than a back door.
