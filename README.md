# Sabboura

A collaborative infinite whiteboard for the browser — real-time editing, folders and
sharing, images, freehand ink, text, shapes and a laser pointer.

Runs entirely on free tiers: a Cloudflare Worker with D1, Durable Objects and R2, with
Firebase for Google sign-in. Live at <https://sabboura.read4more.com>.

**Working on it with a coding agent?** Start with [`AGENTS.md`](AGENTS.md) (Claude Code
reads it through `CLAUDE.md`): where things stand, who owns what, how the user wants
work done, and every trap found so far. Each phase's checklist is in
[`docs/plan.html`](docs/plan.html).

## Status

Built in phases. Each phase ends with a working, checkable deliverable.

| Phase    | What it adds                                 | State   |
| -------- | -------------------------------------------- | ------- |
| **0**    | Teardown, tooling, test harness, app shell   | ✅ done |
| **1**    | Infinite canvas — pan, zoom, minimap         | ✅ done |
| **2**    | Shapes, selection, transform handles         | ✅ done |
| **3**    | Freehand, text, images, laser pointer        | ✅ done |
| **4**    | Yjs document, per-user undo, offline, export | ✅ done |
| **5**    | Google sign-in, folders, boards (D1)         | ✅ done |
| **6**    | Image storage (R2)                           | built   |
| **7**    | Real-time collaboration (Durable Objects)    | ✅ done |
| **8**    | Sharing, permissions, comments               | built   |
| **9**    | Presentation mode, workshop tools, embeds    | built   |
| **10**   | Quick fixes and the text box                 | built   |
| **11**   | One control pane, and who sees what          | built   |
| **12**   | Settings and shortcuts                       | built   |
| **13**   | Presenting, frames, celebrations and media   | built   |
| **14**   | Classroom: placeholders, Answer role, locks  | built   |
| **14.1** | Fixes: text boxes, eraser, side panel        | built   |
| **14.2** | Pictures, locks and panning                  | built   |
| **15**   | Undo across sessions                         | built   |
| **16**   | Dashboard organisation                       | built   |
| **17**   | Phones, presenter view, keyboard use (a–d)   | built   |
| **18**   | Hardening, load testing, launch              | built   |

Phases 10–16 were added from a list of requests after Phase 9, and 14.1 and 14.2 from a
list after Phase 14; the original Phases 10 and 11 are now 17 and 18, and come last so
that they cover the finished layout and roles. Phase 15 is now only undo that survives
closing a board, and 17 only keyboard use and visible focus; the rest of both is parked.
Work already done was taken out of 17 and 18 on 2 November: moving and deleting with the
keys, the board's focus rings, the end-to-end suite in CI, smooth panning at 5,000
shapes, and the run and deploy instructions.

## Getting started

Requires Node 22 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
```

## Scripts

| Command                 | What it does                                                   |
| ----------------------- | -------------------------------------------------------------- |
| `npm run dev`           | Vite dev server with hot reload                                |
| `npm run build`         | Production build into `dist/`                                  |
| `npm run build:preview` | Single self-contained `preview.html` for sharing a phase       |
| `npm run check`         | Format check, lint, typecheck and unit tests — run before push |
| `npm test`              | Unit tests (Vitest)                                            |
| `npm run test:e2e`      | Browser tests (Playwright)                                     |
| `npm run deploy`        | Build and deploy to Cloudflare (Phase 5 onwards)               |

### If Playwright cannot find a browser

Containers and CI images sometimes ship a Chromium older than the pinned Playwright
version. Point the tests at it instead of downloading a second copy:

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium npm run test:e2e
```

## Layout

```
src/
  canvas/     renderer, viewport maths, grid, theme colour cache
  collab/     the room connection, presence, follow mode, version history
  geometry/   pure maths — rects, points, intersection, union
  api/        typed client for the Worker
  auth/       Firebase sign-in and the current token
  doc/        the Yjs document, undo, the binding into the store, server sync
  pages/      sign-in, dashboard, board, and the signed-out local board
  router/     three routes over the History API
  export/     PNG, SVG and PDF writers
  ink/        freehand sampling, straightening, simplifying, erasing
  input/      pointer state machine and keyboard shortcuts
  laser/      the ephemeral pointer trail — never saved
  media/      image import, downsampling and the decode cache
  model/      elements, bounds, transforms, hit-testing, z-order
  snapping/   alignment guides and equal-spacing detection
  scene/      demo content for the renderer panel
  state/      the board store
  ui/         React components: top bar, canvas stage, panels
  styles/     design tokens and global CSS
shared/       types used by both the app and the Worker
worker/       Cloudflare Worker: auth, API routes, and BoardRoom (one per board)
migrations/   D1 schema
tests/
  unit/       Vitest
  e2e/        Playwright
```

Directories for `tools/` and `model/` arrive with the phases that need them.

## Shortcuts and settings

Every shortcut is in one list, `src/input/shortcuts.ts`: the keyboard handlers, the
cheat sheet (`?`) and Settings all read it. Each action has default keys and a scope —
the board, presenting (ahead of the board's keys), or typing in a text box. A few keys
are fixed and cannot be given away: hold `Space` to pan, the arrows nudge, `Esc` puts
things down, and copy, cut and paste stay the browser's.

| Keys (defaults)              | Action                                               |
| ---------------------------- | ---------------------------------------------------- |
| `V` / `H`                    | Select tool / hand tool                              |
| `P` `I` `E` `K`              | Pen, highlighter, eraser, laser                      |
| `Tab` (on the board)         | The next item, in reading order; past the last, on   |
| `Enter`                      | Place the tool's shape, or type into the selection   |
| `R` `O` `L` `A` `T` `N` `F`  | Rectangle, ellipse, line, arrow, text, sticky, frame |
| Number pad `1`–`0`, `/`, `*` | Celebrations, at any time                            |
| `+` / `−`                    | Zoom in / out                                        |
| `Shift 0` / `1` / `2`        | Zoom to 100% / fit / selection                       |
| `⌘`/`Ctrl` + scroll, pinch   | Zoom toward the pointer                              |

Shortcuts match on physical key position (`event.code`), so they work on any keyboard
layout, Arabic included.

**Settings** (`/settings` from the dashboard, or Tools → Settings over a board) holds the
size new text starts at, the shape of a clicked text box (characters by lines), the
size others start at on your boards (yours unless you pick another), and every
shortcut: change a key, add or remove one, see clashes, reset one or all. Signed in,
settings live on the account (`user_settings`, migration 0005, `GET`/`PUT
/api/settings`) and follow you to any device; signed out, they stay in this browser. A
board's open response carries its owner's size for others, `textSize`.

## Presenting, frames and media

Frames are slides. Each has a number before its title — a drop-down for anyone who can
edit — and the presentation follows the numbers; frames never numbered (every frame on
an older board, and new ones) come after, in column order: top to bottom down the
leftmost column, then down the next column, and so on (frames side by side in one row
are each a column, so a row still reads left to right). Choosing a number for one frame
gives every frame on the page its number, so from then on the order stays as it is
wherever the frames are moved. Insert → **Number frames automatically** takes the
chosen numbers away again (one step to undo), so every frame is numbered by where it
is once more. **Present frames** opens Presenter view in the current tab and selects
the laser tool. It starts from the selected frame or the frame holding the selection
and says so ("Present from frame 3"). With nothing selected it starts at frame 1.
Ctrl/⌘ Enter does the same. The order is a fractional key on each frame (`slide`).
A PDF's pages come in as numbered frames, each holding its page.

Use the large arrows beside the slide to go back or forward. The slide number sits
beside the presenter toggles. **Notes** and **Next slide** start hidden each time and can be
shown independently. **Celebrations** opens a grid of large icons. **Audience** opens
the slides-only window when you need it. To record, press **Record** once to open that
window and again to start; the camera and microphone work without it. Closing that
window keeps Presenter view open. On a phone or tablet Audience fills the same page
instead, with the camera, and Back returns to Presenter view. **End** stops presenting and closes the audience
window.

Celebrations vary from play to play (colours, shapes, where they come from, the sound —
never the same variation twice running) and pile up when started again while one is
playing. Each play carries its variant and level in the document, and its id seeds the
randomness, so every screen draws the same thing.

Video and sound files are stored like pictures — once each, by hash, in R2 — and served
with range requests so a player can seek (50 MB for a video, 20 MB for a sound). On the
signed-out board they stay in this browser's IndexedDB. Links to media files, to Vimeo,
SoundCloud and Spotify, and to YouTube play in place; a link whose name does not say
what it is becomes a player when the server finds a video or sound behind it.

**Playing them (3 November).** A video or sound file is a player from the moment it is
on the board — no double-click, nothing to close. A sound looks like SoundCloud's
player: a round orange play button, its title, and its waveform, the part played in
orange; hovering the waveform shows the time a click would play from, and a click plays
from there. The waveform is worked out from the file when it is added and kept with it
(`embed.peaks`, `src/media/waveform.ts`); one added by a link is worked out where it
is shown, or drawn as an even made-up shape when the file cannot be read. A video
shows its first picture with a play button, and a bar to play, pause, seek and fill
the screen — always there while paused, on hover while playing. One plays at a time.
YouTube, Vimeo, SoundCloud and Spotify start with one click on their play button and
stay loaded. Only these controls take the pointer: a press elsewhere on a player
selects and moves it like anything else. And everyone can use them — someone who can
only look, someone who answers, and on a locked item — since playing changes nothing.

## Fixes after Phase 14

A text box clicked into place keeps the width set in Settings and is only as tall as its
text: it grows and shrinks as words come and go (`autoHeight`; a clicked placeholder
fits its hint while empty, and pasted text fits too). A box dragged out to a size keeps
it and only grows; dragging just the height of an automatic one makes it fixed. An
emptied one-line box stays one line — the break a browser leaves behind for the caret
is no longer read as a new line.

The eraser rubs things out of the board itself, not just the screen, so they stay gone
when drawing carries on. It has three modes, in this order: **drawings** (the default)
takes every pen and highlighter stroke it touches, whole, and nothing else — a shape or
text box under the ink, or drawn over it, stays; **whole object** takes whatever is on
top under it; **part of a stroke** cuts ink where it passes (and takes any other object
it touches). Pictures are never erased. Line art brought in from an SVG file is stored
as strokes, so drawings mode takes it too. The side panel sits above everything laid over the board, and
shows only when switched on and there is something for it: a selection, the pen's or
highlighter's settings (now at its top), or the object list. Duplicates land directly
below the original. Strikethrough joins bold, italic and underline (Ctrl/⌘ Shift X while
typing). New shortcuts: Q for the placeholder tool, S for the stamp tool (S again for
the next stamp, and each stamp can be given its own key), Ctrl/⌘ Enter to present. A new
board's link is on from the start: anyone with it can answer.

## Pictures, locks and panning (Phase 14.2)

A picture pasted while a text box, a placeholder, a picture — anything — is selected
takes the selection's width and lands directly under it, 16 units below, left edges
lined up and its proportions kept. It is then the one selected, so a second paste stacks
under the first. With nothing selected, pasting places it where the pointer is, sized by
its shape, as before.

A double click on a picture crops it (`croppingId` in the board store): the whole
picture shows faintly around the part kept, and its edges and corners drag in or out.
Enter, Escape, a click away or another double click ends it. The crop is a window on
the full picture, stored as fractions of it (`element.crop`, `src/model/crop.ts`), so
cropping again later can bring back any part; an edge stops at the picture's side.
Rotated pictures crop along their own sides. SVG export keeps the crop.

Dragging something to within 40 pixels of the board's edge moves the board along with
it, faster the closer it gets, for as long as it is held there.

## Placeholders, the Answer role and locks

A placeholder is a text box with a hint (`element.placeholder`). Insert → Placeholder
takes up the placeholder tool: click on the board for a one-line placeholder, or drag
out the size you want, as with the text tool; the side panel's "Placeholder" switch
turns any text box into one. Its hint is drawn faint and italic while it is empty and
comes back when it is emptied, the box survives being emptied, and it grows when its
hint needs more room. One click types into it whatever tool is held — except that with
the select tool, its edge (where the pointer shows the move arrows) is where it is
selected, moved and resized, and only inside it is a click a click to type.

**Can answer** is a role between commenter and editor, for links and for people. Such a
person has the hand and the laser, may comment, and may type in placeholders and do
nothing else. The room enforces it: every change they send is read without being
applied (`shared/answers.ts`, `isOnlyAnswers`) and refused unless each new piece lands
in a placeholder's words — text and formatting — or is the box's new height, and each
deletion removes something from a placeholder's words. A placeholder turned back into a
plain box stops taking answers at once. Migration 0006 rebuilds `shares` to allow the
role.

There are two kinds of lock (14.2). **Lock** stops everyone, the owner included, until
it is unlocked; anyone who may edit sets it. **Lock for others**, the owner's alone
(right-click, or a shortcut left unset until Settings gives it one), stops everyone but
the owner (`element.lockMode: 'others'`, `lockedForMe`). One **Unlock** ends either, and
anyone who may edit can press it, on purpose. A locked item still selects (by a click
or a drag box, which takes in locked items with the rest) and shows a padlock, but
cannot be moved, resized, nudged, erased, cropped or deleted while it binds you.
Several locked items unlock together.

## The document

Board content lives in a [Yjs](https://yjs.dev) document rather than in component
state. Each element is its own map, so two people editing different fields of the
same shape both keep their change. Undo is scoped to this tab's origin, which is what
makes `⌘Z` walk back your own edits and leave everyone else's alone — the same
mechanism that carries into real-time collaboration in Phase 7.

## Undo after closing a board (Phase 15)

Your last 100 steps on a board survive closing it: open it again — after a reload, from
the dashboard, the next day — and undo carries on from where it was. They are kept in
this browser (IndexedDB, `src/doc/history.ts`), per board and per account, so they do
not follow you to another device or browser, and someone else signing in here does not
get yours.

Within a visit undo is still Yjs's own. Its steps name pieces of the document by their
place in its history, which means nothing once the tab is gone, so each step is also
written down as what it did: every element it touched, as it was before and after
(only the fields that changed; all of it for something made or deleted), and the page
list if that changed. The binding, which already knows which elements a change
touched, reports them before and after; the undo manager's events say which step the
change went into. When the board opens again, the steps written down earlier sit
beneath the new visit's: undo takes this visit's first, then carries on into them, and
redo brings them back in the same order.

A step from an earlier visit puts back only what is still as it left it: a field
someone else has changed since stays as they left it, a locked item stays where it is
(unless the step is the lock), something deleted comes back only if it is missing, and
the page list only if nobody has changed it. Those changes go to the board's room like
any other. Someone who answers gets their own typing back the same way, and nothing
else. Steps are written a second after the last change; a page that closes before
then puts them in `localStorage`, which saves at once, and the next visit takes them
from there.

One thing to know: pictures nobody uses are removed when a trash is emptied, so a
picture deleted, then brought back by undo after a trash was emptied, can come back
without its image.

Two things deliberately stay **out** of the shared document:

- **The camera.** Where you are looking is personal; putting it in the document would
  drag collaborators around after each other. It goes in `localStorage`.
- **The laser trail.** Ephemeral by definition — never saved, never undoable. A mark
  drawn with it lasts a second and a half; each press starts a mark of its own
  (`mark` on each point), and a new slide clears it on every screen.

Boards persist to IndexedDB, so the app keeps working with the network down. It has no
service worker yet, so a _reload_ while offline will not load the app itself; that
was in the first plan's Phase 18 but not on its checklist, and is not built.

## Collaboration

Each board has a room: a Cloudflare Durable Object that holds the live document, every
open socket, and — in its own SQLite storage — an append-only log of every change plus
periodic snapshots. Browsers talk to it over one WebSocket (`shared/collab.ts` is the
protocol). On every connect, the browser and the room swap state vectors and send each
other whatever the other is missing, which is how offline work merges: there is no
separate queue to replay.

Presence — pointers, selections, the laser, cursor chat, who is presenting — goes
through the same socket but is never stored. Version history is read straight from the
room's log; restoring is a new change, so nothing after it is lost. Sockets use the
hibernation API, so an idle board costs nothing and wakes on the next message.

A window that loses its connection without saying goodbye would otherwise linger as a
second copy of its person. Each page sends an id of its own with its handshake, and a
page that connects again replaces its earlier socket. A socket that has not pinged for
three minutes (a closed laptop, a lost network) is dropped the next time anyone on the
board does anything.

`/` opens cursor chat; clicking someone's avatar follows their view.

Each message to a room is a request Cloudflare counts, and each stored change rows it
writes, so a page sends presence only while someone else is on the board, and gathers
its changes for 400 ms when nobody is there to watch them live (40 ms when someone is).
The room passes every change on at once but writes its log once a second, one entry per
person, so typing costs a row or four a second rather than per letter; a change counts
as saved (the page is told) only once it is written. Saves rewrite only the records that
changed, and a board's thumbnail is uploaded after 15 seconds without a change, or when
the board is left or its tab hidden.

## Sharing

A board or folder is private until its owner shares it. The share dialog offers a link —
for anyone who has it, anyone signed in, or anyone at one email domain; to view, comment,
answer or edit; optionally expiring — and named Google accounts by email. Sharing a folder
covers every board inside it, including ones added later, and a board can override what
it inherits. One rule decides access everywhere (`worker/access.ts`), and the board's
room enforces it: a viewer's edits are refused by the server, not just hidden in the
interface. Turning a link off, or removing someone, drops them from an open board within
seconds.

Also here: comment threads pinned to the board with @mentions, in-app notifications,
a switch for whether viewers may export, handing a board to another owner, and a log of
every sharing change.

## Workshop tools and rich content

Every control for the board is in one place (`src/ui/BoardControls.tsx`): a pane down
the right-hand side on a wide, landscape screen — `(min-width: 900px) and (min-height:
520px) and (orientation: landscape)`, the one query the layout's stylesheets share (a
phone on its side is too short for it, since 20 November) — and a bar along the top
otherwise. While presenting, the bar is one row: its buttons shrink, then it scrolls. Nothing sits at the bottom of the board. On a phone the bar
is two rows at most: groups give way so items wrap one by one, and only if two rows
still cannot hold them do the buttons shrink, a step at a time. It holds the way back
and the board's name, undo and redo, the everyday tools (select, hand, pen,
highlighter, eraser, laser), two menus, who is here, Share, **Present frames** (where the pages were), the side panel, the
minimap, full screen and zoom. On a wide screen menus and cards open to the pane's
left; the pen's options stand at the board's right edge (left of the side panel when
it is open), and top centre on a tall screen. **Insert** (orange) has shapes, lines and
arrows, sticky notes, ABC Text, frames, tables, stamps (the emoji becomes the pointer;
each click puts one down; Escape puts it away), Import (pictures, SVG, PDF), and the
workshop: present, timer, dot voting, and the minimap (also `M`). **Tools** has
version history, comments, the library and the object list. The side panel opens only
when asked for and closes with its ×. These choices are remembered per browser in
`sabboura:ui`. On a phone menus and panels open as sheets over the bottom of the board.

Every board opens zoomed out to show everything on it (`fitOnOpen`): once when this
browser's copy has loaded and again when the room's arrives, unless the person has
moved the view in between. Zoom to fit has no button; Shift 1 still does it.

What each role sees: the owner has everything. An editor has everything but Present
and the minimap. A viewer has the hand, the laser and zoom — no Insert, Tools, select,
Present or minimap — and a click on a link in the words opens it. A commenter is a
viewer whose right-click menu offers Comment, pinned where it was opened.

Writing and drawing:

- **Text boxes** are dragged out to a size, or clicked for a 55-character by 8-line box
  of 40px type; they grow as they fill. One click selects, a double click edits.
  Pasted text from anywhere becomes a text box.
- **Formatting part of a text**: select words and press Ctrl/⌘ B, I or U, or use the
  side panel, which also gives the words a colour or a highlight; with nothing
  selected, it applies to what is typed next. Not typing, the panel's colour and
  highlight apply to the whole box. Nothing floats over the box being typed in, and
  nothing is laid over the board under it; the mouse wheel over it moves the board. It is stored as formatting on
  the shared `Y.Text` (`element.marks` in the app, `src/text/marks.ts`), so it moves
  with the words as anyone types. Text is edited in a `contenteditable` box
  (`src/ui/RichTextEditor.tsx`, `src/text/domText.ts`); code blocks keep a plain
  textarea.
- **Links on words**: select words and press Ctrl/⌘ K (or the panel's link button) and
  type an address in the panel — Ctrl/⌘ K opens the panel if it is shut — or paste an
  address over them. Only web and email addresses are taken
  (`normaliseLink`). Typing straight after a link is not linked. On the board a link
  shows its address on hover and opens with Ctrl/⌘-click (a plain click still selects,
  so linked text can be moved); for someone who can only view, a click opens it.
- **A text box's fill** paints a box behind its words; the side panel adds pale fills
  that deepen on a dark board.
- **Pictures** pasted, dropped or imported are sized by their shape against the
  screen's height at 58% zoom: near square (up to 1.5 times as wide as tall) or tall,
  half that height; clearly wide (up to 3 times), a sixth; wider still, a ninth
  (`pictureBox` in `src/media/images.ts`). Pasted with something selected, a picture
  takes its width and goes under it; a double click crops it.
- **Picking up another tool** puts the selection down.
- **Stacking layers** in the side panel: **back** and **front** move the selection one
  step. **Send to back** and **Bring to front** move it all the way in one click. New
  frames start at the back, even when added to a board that already has content.
- **Fit width** in the side panel and the right-click menu resizes one unlocked item
  to fill its frame from side to side, keeping its proportions. When frames overlap,
  it uses the smallest visible one around the item's centre. Tall items can extend
  past the frame vertically at full width.
- **Frame grouping.** Dropping an item on a frame leaves it independently selectable.
  Use **Group** to join one frame and its selected items. To release an existing
  group, select its frame and choose **Ungroup** in the side panel or right-click menu.
- **Row and column spacing.** Select multiple items and choose **in a row** or
  **in a column** in the side panel. Frames line up by their edges, with room for
  protruding group members and titles. The default gap is at least 48 board units.
  Use **−** and **+** beside **Spacing** to adjust it while keeping the alignment and order.
- **The right-click menu** has copy, paste (which reads the clipboard, and may ask
  first), duplicate, delete, lock, lock for others (the owner's), unlock, group,
  ungroup and the side panel, and
  turns left or up near an edge so none of it is off the board.
- **Another site's player, once started** (YouTube, Vimeo, SoundCloud, Spotify), has a
  strip along its top that the board answers to: press it to select the player, drag it
  to move. A press anywhere on the board takes the keyboard back from the player, so
  Delete works again. Video and sound files need no strip: only their controls take the
  pointer.
- **Celebrations** (Insert → Celebrate, or C, D, O, M, Q, U, A while presenting):
  confetti, drum roll, bubbles, mic drop, quiet, curtain call and applause, for
  everyone on the board at once (`src/fun/`). Sounds are synthesised with Web Audio,
  and can be muted.
- **Lists** are written into the text ("• " or "1. "), word-processor style: Enter
  continues the list, Enter on an empty item ends it, Shift+Enter breaks a line
  inside an item, Backspace after a marker removes it, "- " starts bullets, and a
  changed number carries through the items after it (`src/text/lists.ts`).
- **Ink** follows a stylus's pressure, or a mouse's speed, and is drawn as curves
  rather than segments, from every pointer sample. Pens come in 1.5, 3, 6 and 12.
  Holding Shift draws a straight line, pulled exactly level or upright when it is
  within 12° of either (`snapLevel` in `src/ink/stroke.ts`).
- **The highlighter** (`I`) draws a wide, even, flat-ended band in one of six
  highlighter colours. On a light board it multiplies with what is under it, so words
  stay black under it; on a dark board it is simply see-through.
- **Smart shapes**: hold Ctrl (⌘) while drawing a closed outline and it becomes a
  rectangle, square, triangle, circle, oval, cloud or spike on lifting the pen
  (`src/ink/recognize.ts`); anything else stays ink. Clouds and spikes are in Insert
  too. Any shape can hold words: double-click it.
- **The side panel** arranges a selection in a row or a column, scrolls when long, and
  keeps position and size folded away at its foot.

Following someone fits their whole view on your screen, whatever its size, and a thin
frame in their colour says you are following. Clicking an avatar opens a card: whether
they are following you (an eye on their avatar says the same), follow or stop, and
"Show their screen edges", which outlines their screen on your board so you can keep
within it while presenting.

- **Pages** were removed on 20 November: a board is one page. A board that had more
  keeps its first page; the rest are deleted the first time someone who edits opens it
  (`dropExtraPages`, not an undo step; version history still has them). Elements may
  still carry an old `page` field, and the page list is still read, for boards nobody
  has edited since.
- **Watching full screen.** Everyone following a presentation is offered "Watch full
  screen": the slide alone, no toolbar or panels, until they press Escape or the
  presentation ends.
- **Co-owner.** A role for named people, on a board or a folder: they run the board as
  its owner does — present, share, lock for others — but cannot delete it or give it
  away, and no link makes co-owners.
- **Share slides.** While presenting, a link (and QR code) that shows the slides alone —
  the audience window — on any screen: a projector's computer, a TV, phones. It follows
  the presenter, cannot move the slides, needs no sign-in, and ends with the presentation.
- **Remote control.** While presenting, Remote control shows a link and a QR code: on a
  phone or in another tab it is presenter view — the slide, the next one, the notes, a
  clock — with big Previous and Next buttons (or a swipe), and presenter view's other
  controls: the camera (moved, sized and shaped by its outline), pausing and stopping a
  recording, playing and pausing the slide's videos and sounds (the remote itself is
  silent), the laser, stamps, celebrations, Audience and End. No sign-in; it works
  until the presentation ends or it is turned off, through switching apps and back (for
  up to two hours). On the signed-out board, only in another tab of the same
  browser.
- **Remote control on an old iPad.** A browser too old for the app (iPad software 12 to 14)
  still opens a Remote control link, in a small build of its own (`src/old`).
- **Remote control as a permission.** In Share, give an account Remote control on a board
  or a folder: whenever it opens Sabboura it is the remote of whoever presents, and waits
  when nobody does. The same account on a second device is asked instead.
- **Presentation.** **Present frames**, on the controls. Frames play in their numbers' order (see
  "Presenting, frames and media" above: down each column, then the next); arrow keys, Space and Page Up/Down move, Escape
  leaves. Presenting is spotlighting: everyone else on the board follows, and each
  follower's screen fits the same frame.
- **Timer and dot voting.** The timer takes any length in minutes and seconds and offers
  the last four used. Both live in the board's document but outside the
  element map, so they are shared, survive a reload, and are not undoable. The timer
  counts to an instant on the room's clock (the welcome message carries it), so every
  screen ends together. Each tab writes its own ballot, so nobody's dots overwrite
  anybody else's; the budget is per person.
- **Tables and stamps** from the Insert menu. Table cells are separate entries, so two
  people typing in different cells both keep what they typed. Code blocks were taken
  out of the menu at the user's request; ones already on a board still draw
  highlighted and edit as plain text.
- **Links.** A pasted YouTube link becomes a video that plays in place
  (youtube-nocookie); any other link becomes a card, filled in by `/api/unfurl`, which
  fetches the page from the Worker, refuses private addresses, and reads Open Graph.
- **Library.** Save the selection (with everything inside it) under a name, then click
  or drag it onto any board. Kept in D1 per account (`library_items`); images in a
  library item are protected from the trash sweep by `library_files`. Signed out, the
  library is this browser's own.
- **Import.** SVG becomes editable shapes — rectangles, ellipses, lines and text map
  across, paths become ink along their outline (a path's fill is not kept), gradients
  and filters are dropped, and nothing in the file runs. PDF becomes one stored picture
  per page (up to 50), drawn by PDF.js, which loads only when a PDF is imported.

## Organising the dashboard (Phase 16)

- **Tiles or a list.** Two buttons by the search box switch between tiles (a picture of
  each board) and a compact list: one row each, reading down a column and on into the
  next, as many columns as fit; a row's actions are behind its "⋯". The choice is part
  of your settings, so it is remembered here and on any device you sign in on.
- **Boards by** last opened (as before), newest first, oldest first, or name — where
  names compare as people read them, "Lesson 2" before "Lesson 10". Also remembered.
  It orders the boards in every folder; folders keep their own order.
- **Folders in the order you drag them.** Drag a folder onto another — its card, or its
  line in the sidebar — and it takes that one's place among the folders beside it. The
  order is saved on your account (`folders.position`, `POST /api/folders/order`), so it
  is the same after a reload and on another device. Folders never dragged sort by name;
  a folder moved into another one goes to the end there.
- **Pinned folders** (Pin on the card, or the Folder menu) come first among the folders
  beside them, whatever their order, and show a pin in the sidebar.
- **Archive** a folder or a board to put it out of the way without deleting anything.
  It leaves every list — the folders, the sidebar, search, Starred, and a shared
  folder's contents for the people it is shared with — and waits under **Archive**.
  A folder takes everything in it into the archive in the same moment
  (`archived_at`, like the trash's `deleted_at`), so it all comes back together.
  Archived things still open: a board by its link, a folder from the Archive page to
  look through. Restore puts each back where it was, or at the top level if the folder
  it was in is itself archived or deleted. Migration 0007 adds the columns.

## Accounts and storage

Signing in is Firebase (Google); every request carries that ID token and the Worker
verifies it against Google's published keys, pinning the audience and issuer. Nothing
is trusted from the browser — a board belongs to the account that owns the row.

| Where        | What                                                                     |
| ------------ | ------------------------------------------------------------------------ |
| D1           | users, folders, boards — anything that has to be queried                 |
| R2           | each board's Yjs snapshot and its thumbnail                              |
| IndexedDB    | the same board locally, so it opens instantly and survives going offline |
| localStorage | the camera, which is personal rather than shared                         |

**A build with no Firebase project configured is still a whiteboard.** It falls back
to a single local board saved in the browser, which is what the published preview
shows. Set `VITE_FIREBASE_*` (see `.env.example`) to turn accounts on.

### Running the backend locally

```bash
npm run build
node scripts/test-backend.mjs   # Worker + local D1 + R2 on :8788
```

That script also serves a JWKS and mints tokens on `:8799`, so the end-to-end tests
exercise the real verification path — same code, different key owner — rather than a
bypass of it.

## Hardening (Phase 18)

- **A big board opens fast.** A board's first sync goes in Yjs's second encoding and
  deflated (`ZIP` and `SYNC_STEP2_V2` frames, `zipFrame`/`unzipFrame` in
  `shared/collab.ts`, fflate) to pages that say `zip` in their handshake: 5,000 shapes
  are 0.27 MB on the wire instead of 4 MB. Any frame over 32 kB is deflated either way.
  `hardening.spec.ts` opens 5,000 shapes and 50 photographs on a new browser in about
  1 s here, 3.5 s at a quarter of the CPU on emulated 4G.
- **Five people at once.** The same spec has five accounts drawing together and times
  each change reaching the other four (about 50 ms, worst 130 ms here); every window
  ends with the same things in the same order. It found that ids were
  `<type>_<time>_<counter>`, so two windows drawing in the same millisecond made the
  same id and one shape replaced the other; ids now carry a random part per page.
- **Errors are reported.** Uncaught errors, rejected promises and crashed screens go
  to `POST /api/errors` (`src/errors/report.ts`; at most 8 a page, deduplicated) and
  are written to the Worker's log as `browser-error` lines: Cloudflare dashboard →
  Workers & Pages → sabboura → Logs. A crashed screen shows "Something went wrong"
  with Reload (`ErrorBoundary`). Each report carries `release`, the commit; builds
  are reproducible, so `node scripts/symbolicate.mjs < stack.txt` after `npm run build`
  at that commit turns the stack into source lines. The Renderer panel has Test error
  and Test crash.
- **Rate limits.** Cloudflare's rate-limit bindings (`wrangler.toml`,
  `worker/limits.ts`), per caller address per minute: 1,200 for the API, 60 for link
  previews, new boards, duplicates, transfers and invitations, 30 for error reports.
  Over the limit: 429, `retry-after: 60`, "Too many requests. Wait a minute, then try
  again." Each room gives each page a bucket of 400 messages refilling at 100 a second;
  past it the socket is closed with 4429 and the page reconnects after 15 s and syncs.
  The room also refuses a frame of more than 64 pieces or one that inflates past
  128 MB.
- **Security review** (27 November): a sign-in token's email must be verified
  (`email_verified`), since sharing is by email; static pages are sent with
  `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff` and
  `strict-origin-when-cross-origin` (`public/_headers`). Checked and left as they
  are: remote and slides keys (18 random bytes, in the URL's hash, never sent to the
  server), the room's internal paths (not reachable from outside), co-owners (manage
  people and links, never transfer or delete), uploads (hash checked, sizes capped),
  link previews (private hosts refused).

## Architecture

One Cloudflare Worker serves the app, the API and the sync server:

```
Browser
  │  static assets (free, unmetered)
  │  REST calls   ──►  Worker  ──►  D1        folders, boards, sharing
  │  image reads  ──►  Worker  ──►  R2        cached at the edge
  └─ WebSocket    ──►  Worker  ──►  Durable Object "board:<id>"
                                     ├─ Yjs document in memory
                                     ├─ SQLite: update log + snapshots
                                     └─ every open socket for this board
```

## Theming

Three states, handled at the token level in `src/styles/tokens.css`: light on bare
`:root`, dark under `prefers-color-scheme` (guarded so an explicit light choice wins),
and dark again under `[data-theme="dark"]`. Components only ever read tokens.
