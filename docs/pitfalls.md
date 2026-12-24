# Things that have bitten before

Traps already found, moved out of `AGENTS.md` on 24 December 2026. **Search it before
writing a test or changing a part you do not know** (`grep -n -i "undo" docs/pitfalls.md`).
Add what bites you next. The few that matter to every session are also in `AGENTS.md`.

- **The test backend counts rate limits only for requests with `x-rate-key`**
  (`RATE_LIMIT_TEST`), since every test comes from one address. A test that hammers
  names its own key. The test key server's tokens are `email_verified` unless
  `&verified=no`.
- **Chrome's network emulation is harsh on WebSockets**: 0.27 MB took it two seconds at
  "9 Mbit/s". Timings from it are an upper bound, not a forecast.

- **`pkill -f "wrangler dev"` kills your own shell**, because the pattern matches the
  command line running it. Exit code 144 is that. Use `pkill -f "[w]rangler"`, and put
  the kill in its own call so no other argument contains the pattern either.
- **Yjs writes a literal U+FFFD** when splitting a surrogate pair, and the artifact
  host rejects a document containing one. `scripts/make-preview.mjs` escapes it and
  fails loudly if any survive.
- **Editing files with a script skips Prettier.** Always run `npx prettier --write` on
  whatever a script touched, or CI's formatting step fails.
- **A pattern that matched before may not match after Prettier reflowed the file.**
  Assert in the script when replacing text, so a silent no-op cannot pass as success.
- **Generated output must be in `.gitignore`, `.prettierignore` _and_ `eslint.config.js`.**
  Missing the last one produced 2,094 lint errors from a build directory.
- Test builds live in `dist-test/`; the Worker serves them via `wrangler dev --assets`.
- **IndexedDB saves a change a moment after it is made**, so a reload inside that
  moment lost the last edit — on a slow CI runner, every time. `guardUnsaved` in
  `src/doc/board.ts` keeps unconfirmed changes and writes them to localStorage on
  `pagehide`. To reproduce timing bugs like this, throttle the CPU through CDP
  (`Emulation.setCPUThrottlingRate`); this container's Chromium is fast enough to
  hide them, and `/opt/pw-browsers/chromium_headless_shell-1194` is closer to CI's.
- **The local D1/R2 outlive a test run, and images are deduplicated across accounts.**
  A test picture identical to one from an earlier run is legitimately "still in use",
  so storage tests stamp each picture with a per-test nonce.
- **Waiting for "the next request" catches the previous one's.** Derive ids from what
  the test itself made (hash the bytes) rather than from whichever request comes next.
- **A room's content arrives after the page opens.** Anything that scans the board on
  open (moving inline images, resuming uploads) must wait for the room's first sync,
  not just IndexedDB — on a device that never opened the board, IndexedDB is empty.
- `test-backend.mjs` builds `dist-test/` once at startup; restart it to see UI changes.
- **wrangler dev sometimes exits mid-suite** ("Network connection lost" from the local
  runtime, then its proxy gives up): three times on 2 November and once on CI, deep into
  a full run, near the 5,000-shapes test. Every later test then failed to connect.
  `test-backend.mjs` now starts it again (up to 5 times, logged as `[test-backend]
wrangler dev exited`), so only the tests caught at that moment fail and CI retries
  them. The cause is not pinned down; the local runtime grows to about 500 MB over a
  full run, so memory is the first suspect. A real crash of the Worker would still show
  as that message — look for it before calling a failure flaky.
- **A control inside the stage needs `data-hud`** on it or an ancestor, or the canvas
  takes the pointer on pointerdown and the click never arrives.
- **Tests that open one board in two windows as the same person** share that
  person's identity — vote budgets, `self.uid` — so use two accounts when the point is
  two people (see `twoWindows(..., true)` in `workshop.spec.ts`).
- **The object list and the side panel are off by default**, but the specs read the
  board through them, so `playwright.config.ts` starts every test with
  `tests/e2e/prefs.json` (both on). A
  test of a first visit uses `test.use({ storageState: { cookies: [], origins: [] } })`.
  The renderer panel is in the command palette (`command-dev-panel`), and the palette
  only answers once the board is on screen.
- **Pen strokes are not selected when drawn**; a test that needs a stroke's size picks
  it from the object list first.
- **Pasted pictures are sized by shape** against the screen's height at 58% zoom (near
  square half of it, wide a sixth, very wide a ninth), so a near-square one is still
  taller than the screen at 100%; a test that grabs a picture's handles zooms to the
  selection first.
- **Text tool defaults are big** (40px type, 55 characters wide when clicked, one line
  tall and following its words); a test that needs a small box drags one out. Typed
  text grows a dragged box's height (`setElementText` measures it), so heights there
  are lower bounds; a clicked box's height is exact.
- **A new shortcut is a line in `ACTIONS` (`src/input/shortcuts.ts`)** and a case in
  the handler for its scope — never a key compared by hand, or Settings cannot change
  it and the cheat sheet will not show it. Default keys must not clash within a scope
  (a unit test checks). Keys are `event.code`, written `Mod+Alt+Shift+Code`.
- **Waiting for "Saved to your account" right after a change** used to pass before the
  save began; a change now shows "Saving…" at once, so the wait is real.
- **A media embed's address may be relative** (`/api/files/<hash>`) or not a web
  address at all (`local-media:<hash>`): never `new URL()` it without a try. That
  crashed the side panel once, only on account boards.
- **Presenting no longer covers the window**: the stage keeps its place beside the
  pane, and children marked `data-present-hide` (side panel, frame numbers, comment
  pins, minimap, status lines) step aside. A new overlay that should not show on a
  slide needs that attribute.
- **The slide controls render once**, in the pane on a wide screen or along the
  bottom of a tall one (`useSidePane`), so `presentation-bar` and `present-stop` are
  never doubled.
- **Celebrations are the number pad, at any time** — the letters that started them
  while presenting are gone (they would have fought the tool keys once presenting
  keeps the drawing tools, Phase 13).
- **The canvas presses `preventDefault` on pointer-down**, so focus never moves on its
  own: anything that must end on a click elsewhere (typing) is ended there explicitly.
- **The text editor is `contenteditable`, not a textarea** (except for code), so tests
  read it with `textContent`, not `toHaveValue`. Formatting lives on the Y.Text
  (`formatYText`); typing after formatted text inherits it, which is Yjs's default —
  except a link, which the editor stops at its end. Colours, highlights and links sit
  in `data-*` attributes in the box, because a browser rewrites an inline colour
  (`#e03131` reads back as `rgb(…)`) and the box would then never match the text.
- **Focus leaving the text box for the side panel's link field** must not end typing;
  the editor checks `[data-keep-typing]` on blur. A new control that takes focus while
  typing needs that attribute on an ancestor. Every other panel control presses
  `preventDefault` on mouse-down, so the box keeps the focus.
- **The wheel is ignored over anything `data-hud`** unless it is also
  `data-wheel-pans` (the text box being typed in).
- **A played video holds the keyboard** (the iframe has focus); a press on the board
  blurs it. Tests focus `embed-player` to reproduce that.
- **A media card lets the pointer through except at its controls**, so Playwright's
  `locator.click()` on its title waits forever ("does not receive pointer events"); a
  test that presses the card itself uses `page.mouse.click` at the spot. Its controls
  are `media-play`, `media-wave`, `media-seek`, `media-toggle`, `media-fullscreen`.
- **Ghost windows**: the room drops a socket that has not pinged for `PEER_STALE_MS`
  (3 minutes; 45 seconds on the test backend), and a page's reconnection replaces its
  own earlier socket (`tab` in the handshake). The tests route the WebSocket through
  a stand-in that can be cut and never passes on a close.
- **Picking up another tool clears the selection** (`setTool`), so a test that draws
  a shape and then switches tool finds nothing selected.
- **The controls are a pane on the right at Playwright's default 1280×720** (wide and
  landscape), 112 px wide, so the board ends at x = 1168 and starts at y = 0. A test
  of the bar along the top sets a tall viewport. The layout is decided by one media
  query, `(min-width: 900px) and (min-height: 520px) and (orientation: landscape)`,
  repeated in each stylesheet that depends on it; `--pane-w` (global.css) is the
  pane's width there. A phone on its side (under 520 px tall) gets the bar since 17b.
- **A board opens fitted to its contents** (`fitOnOpen`), not where its camera was
  left — but only if it has contents, so a test drawing on a fresh board in two
  windows still sees the same coordinates in both.
- **A viewer's tools are the hand and the laser** (`VIEWER_TOOLS`); boards open
  read-only until the role is known, so an editor's tool starts as the hand and goes
  back to select when the role arrives.
- **A folder's name shows twice on the dashboard** (sidebar and card); tests scope
  to `getByRole('complementary')` or the card's test id.
- **Controlled checkboxes that wait for the server** do not change on click, so
  Playwright's `.check()` fails; tests click and wait for the result instead.
- **An owner must never wait for the server to draw.** Boards open read-only until the
  role is known, except boards already in the owner's own workspace.
- A new migration must be applied remotely **before** `npm run deploy`
  (`npx wrangler d1 migrations apply sabboura --remote`), or the new Worker queries
  tables that do not exist yet.

- **A board opens fitted only until you change something.** The room's first sync can
  arrive after the page has drawn; it used to refit the view then, under a drag in
  progress. Any local change now cancels the pending fit (`attachDocument`).
- **A plain lock stops the owner too; a lock for others does not** — including on the
  signed-out board, where you are the owner. A test of a lock for others blocking a
  move needs a second account.
- **A pasted picture lands under whatever is selected**, at its width, and is then
  selected itself, so a test that pastes twice in a row stacks them; click empty board
  first to paste where the pointer is.
- **The eraser starts in drawings mode** (`eraserMode: 'drawings'`): only `path`
  elements (pen, highlighter, and SVG-imported line art), whole. A test that erases a
  shape or a text box picks `eraser-object` or `eraser-stroke` first.
- **"Archive" is a word on every card now** (Phase 16: the Archive button, and the
  sidebar's Archive link), so a test that finds a folder by the text "Archive" finds them
  all. The workspace tests' folder is called "Past terms" for that reason.
- **A new spec that needs the backend goes in both regexes** in `playwright.config.ts`
  (the canvas project's `testIgnore`, the workspace project's `testMatch`);
  `dashboard.spec.ts` was added to both.
- **Undo outlives the board now** (Phase 15). A test that reloads and expects a clean
  undo stack gets the earlier visit's steps; the signed-out board's history is
  `local` in IndexedDB, and a fresh Playwright context starts without it.
- **Closing a page cuts off an IndexedDB write started as it closes** — proven again
  in Phase 15: without the `localStorage` copy on `pagehide`, a reload straight after a
  change lost the last steps. Anything else that must survive a close needs the same.
- **A board reopened is fitted to its contents**, so world coordinates read from the
  inspector are screen pixels only before a reload (at 100% and the starting camera).
- **An Answer person's board is read-only** (`board.readOnly`); their typing is the
  one exception, through `transactAnswer`. Anything new they should be able to change
  needs a place in `isOnlyAnswers` too, or the room refuses it.
- **A Yjs document rebuilt from stored updates holds its root types as stand-ins** until
  something asks for one by name (`doc.getMap('elements')`), which swaps in the real map
  and re-parents its children. So ask first, then compare: `item.parent ===
doc.getMap(...)` read left to right was false on the first call. It refused the first
  answer typed into a room that had just woken (`isOnlyAnswers`); CI's slower runner
  hit it, this container rarely.
- **A new board already has a link** (anyone, can answer). A test that wants a link to
  view turns it on only if it is off and sets the role (`enableLink` in sharing.spec);
  clicking the switch blindly turns it off.
- **The side panel can be absent with nothing selected** (when the object list is off),
  and the pen's options move into it when it is on: a test of the floating options bar
  switches the panel off first.
- **Never `open(p, 'w')` in the same expression that reads `p`** in a Python edit
  script: the file is emptied before it is read. It wiped a source file once; restore
  with `git checkout --` and re-apply.

- **The account is on Cloudflare's free plan, and its daily caps are the budget.** On
  30 October 2026 D1 reached 76% of its 100,000 rows written: each room save deleted
  and re-inserted the board's whole picture list (2 rows per picture, every 2 seconds of
  editing). Saves now write only what changed (`boardFilesUpdate`). The rooms took about
  94,000 requests that day, nearly all live-connection messages; presence now goes only
  while someone else is on the board, and changes are batched for 400 ms when nobody is
  (40 ms when someone is). The room writes its log once a second, one entry per person,
  instead of one entry (about 4 rows) per message. Before adding anything that writes per change or sends per
  frame, work out its daily cost; `npx wrangler d1 insights sabboura --sort-by writes`
  and Cloudflare's GraphQL analytics (`durableObjectsInvocationsAdaptiveGroups`,
  `durableObjectsPeriodicGroups`) show where it goes.
