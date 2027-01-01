# What each phase built

The history of the app's parts, moved out of `AGENTS.md` on 24 December 2026 so that not
every session has to read it. **Search it for the part you are about to change**
(`grep -n -i "presenter" docs/history.md`) and read that paragraph, not the whole file.
Add a short paragraph here when you build something worth knowing.

Short histories of the parts most worth knowing before touching them. The phase list
itself is in README.md.

Layer stacking: the side panel's **Send to back** and **Bring to front** use the
existing fractional-key reorder commands. Each is a single undoable action and keeps
the selected elements in their relative order. New top-level frames start behind
existing content, including frames added through import, paste or duplication.

Fit width: the side panel and context menu call `fitSelectionWidth` for one unlocked
element. `src/model/fitWidth.ts` finds the smallest visible frame around the element's
centre and fits its horizontal span in the frame's coordinate space. Scaling uses one
undo step, preserves rotation and proportions, and keeps the original vertical centre
as far as the frame allows. A box that follows its text becomes fixed-height when
resized so that it keeps its proportions. Frames, groups and bound connectors are
ineligible.

Frame grouping: dropping an item overlapping a frame leaves it independent.
Existing groups and manual grouping use `parentId`. The frame itself keeps its
geometry for presentation. Ungroup on a frame releases its direct members in place.
`frameDetached` keeps released items out of the legacy carry-by-position behavior.
Frames never join each other.

Row and column spacing: the side panel detects equal gaps in the selected aligned
items with `arrangementOf`. Arrange aligns the frames' own edges and packs the full
group bounds. Its gap starts at 48 board units, with extra room for frame titles
when needed at the current zoom.
The minus and plus buttons adjust the current gap by eight, down to zero, as one
undo step per press.

Presenter controls (28 November): `startPresentation` opens the one Presenter view
and switches to the laser. **Audience** opens or focuses the optional slides-only
window. Its state controls media routing, while the presenter
panel and large slide arrows depend on `presenting`. **End** stops the presentation
and closes the popup. `PresenterNotes` has one counter beside its switches and no
elapsed timer. Notes and Next slide each start off for every presentation. With
both off the presenter panel fits its controls. When either is on, the
divider sets how much space it takes. Celebrations wrap in an icon grid.

Phase 9 in one paragraph: pages (`element.page`, absent = first page; removed on 20
November — see below), presentation (`src/workshop/presentation.ts`, followers fit the
presenter's frame via presence `present`), a timer and dot votes in the document's
meta map and `votes` map (`src/workshop/workshop.ts`; the room's clock comes in the
welcome message as `now`), tables/code/embeds as element types, `/api/unfurl` for link
cards, a per-account library (`worker/routes/library.ts`, migration 0004), and SVG/PDF
import (`src/importers/`). Not built from the original plan: LaTeX, `.excalidraw`
import, emoji reactions.

Phase 12 in one paragraph: settings (`shared/settings.ts`, sanitised on both sides) are
the default text size, the clicked box's shape in characters × lines, the size others
start at on your boards, and changed shortcuts. Signed in they live in D1
(`user_settings`, `/api/settings`) with a localStorage copy; signed out, only the copy
(`src/settings/settings.ts`). `textDefaults()` is what a new text box starts at — on
someone else's board the size is the owner's (`textSize` in the board's open
response). Every shortcut is one entry in `src/input/shortcuts.ts` with a scope (board,
presenting, typing); the handlers call `actionFor(event, scope)`. Settings is a page
(`/settings`) and the same panel as a dialog over a board (`src/settings/dialog.ts`).

Phase 13 in one paragraph: a frame's place in the presentation is `element.slide`, a
fractional key (`framesInOrder`, `renumberFrame`, `slidePatches` in
`src/workshop/presentation.ts`); numbered frames first, the rest in column order (`columnOrder`: down a column, then the
next to the right; asked for on 2 November instead of rows). `numberFramesAutomatically`
sets every `slide` to null (Insert menu, editors); `startPresentation` begins at
`selectedFrame` — a selected frame, else the frame holding the selection's middle.
`FrameNumbers` draws the number badges (a select for editors). The frame on show
(`src/workshop/onShow.ts` — presenting, or following a presenter) is drawn bare and
clipped on a dark surround; embeds and vote dots are clipped to it too. While
presenting, `BoardControls` shows only the slide controls, tools, Insert and full
screen. Celebrations carry `level` and `variant` (`src/fun/effects.ts`); several play at
once. Media is an embed of kind `media` (a file: `fileId` when stored, `local-media:`
on the signed-out board) or `player` (Vimeo, SoundCloud, Spotify); stored media counts
in `fileIdsInDoc` like images, and `GET /api/files` answers range requests. Since 3
November files are always-live players (`src/ui/MediaPlayers.tsx`: `SoundCard` with a
waveform from `embed.peaks`, `VideoCard` with its own bar), laid out in board units and
scaled by the layer; other sites' players start on one click (`startPlayer`, the
`started` list in `embedStore.ts`) and stay. Their controls carry `data-hud`, which is
what lets a viewer or a locked item play: without it the board's pan or select takes
the press (a test as a viewer catches that; one as the owner does not).

Phase 14 in one paragraph: a placeholder is a text box with `element.placeholder` (a
hint; `isPlaceholder`), drawn faint while empty and kept when emptied. It is placed
with the `placeholder` tool (Insert → Placeholder): a click gives one line, a drag the
size dragged (`placePlaceholder`). One press types into it whatever the tool, except
that the select tool of someone who edits tells its edge from its inside
(`onPlaceholderEdge`, a 10 px band): inside types, the edge selects, moves and resizes
like any box. Hover follows the same rule, after a selection's handles.
The Answer role (`'answer'`, between commenter and editor) may type in placeholders
only: the board stays read-only for them (`board.answers`), and their typing goes
through `transactAnswer`. The room judges each update from them with `isOnlyAnswers`
(`shared/answers.ts`), which decodes it without applying it and allows only text and
formatting in a placeholder's `text` and a new `h`. Locked items select (a drag box
takes them in) but do not move, nudge, erase or delete; 14.2 changed who they bind.
Migration 0006 rebuilds `shares` for the new role.

Phase 14.1 in one paragraph: `element.autoHeight` marks a text box whose height follows
its text (clicked boxes, clicked placeholders, pasted text); `fitted` (src/text/measure.ts)
works the height out, and the store applies it to every change that touches width, text,
style or hint (`fitHeights` before `applyPatches`). Dragging only the height of such a box
clears the flag; Settings no longer has a box height (`boxLines` is gone). `readBox` ignores a `<br>` that is the box's very last node. The eraser's
`removeElements` deletes from the document. The side panel (z-index 8, inside a stage that
`isolation: isolate`s its layers) shows when on and there is a selection, a tool with
options (`hasToolOptions`) or the object list; `ToolOptions inPanel` renders the pen's
settings at its top. `duplicateSelection('below' | 'inPlace')`. A `strike` mark and style.
Shortcuts `tool.placeholder` (Q), `tool.stamp` (S; again cycles), `stamp.N` (unset),
`present` (Mod+Enter), `text.strike` (Mod+Shift+X). New boards and duplicates get a link
(`defaultLink`): anyone, answer, logged as "link on".

Phase 14.2 in one paragraph: two locks (`setSelectionLocked(locked, 'all' | 'others')`).
A plain lock (`locked`, no `lockMode`) binds everyone, the owner too, and any editor sets
it; "Lock for others" (`lockMode: 'others'`, `mayLockForOthers`: the owner only) binds
all but the owner. `lockedForMe` in `src/sharing/boardAccess.ts` decides; one Unlock
clears both. A picture pasted with a selection takes `selectionAABB`'s width and goes
`DUPLICATE_GAP` below it (`placeAt(..., under)` in `useImageImport.ts`). Cropping:
`element.crop` is a window on the whole picture in fractions of it (`src/model/crop.ts`:
`recrop`, `wholePicture`, `cropSource`), `x/y/w/h` stay the box shown; `croppingId` in
the store is crop mode (double-click; Enter, Escape, a click away or a tool change end
it), `drawCropping` in `renderOverlay.ts` shows the ghost and crop marks. Edge panning is
an rAF loop in `useCanvasInteraction.ts` (`panAtEdge`, 40 px zone, up to 18 px a
frame) that runs only during a move drag. No migration: `crop` and `lockMode` are
document fields.

Phase 15 in one paragraph: `src/doc/history.ts` writes each undo step down as what it
did — per element touched, before and after (changed fields only; whole element for
made or deleted, null for "absent"), plus the page list — so steps outlive the tab. The
binding's third argument (`onTouched`) reports each transaction's elements before and
after; `trackHistory` keeps them as `pending` until the undo manager's
`stack-item-added`/`-updated` names the stack item, and stores them in its `meta`. The
last 100 (`HISTORY_LIMIT`) go to IndexedDB (`sabboura-history`, key `uid/boardId`,
`guest/…`, or `local`) a second after changes, to `localStorage` on `pagehide` if not yet
confirmed. The store's `undo` uses Yjs's undo manager while it has steps, then
`history.undo()`; `redo` tries `history.redo()` first. Replayed steps use
`HISTORY_ORIGIN` (not tracked, but saved and sent to the room) and change a field only
where it still reads as the step left it. No migration; nothing on the server.

Phase 16 in one paragraph: the workspace response carries archived folders and boards
too (`archivedAt`), and the dashboard filters them out of every view but Archive (and
an archived folder opened from there); `listBoards`/`listFolders` still mean "not
deleted". Archiving a folder (`POST /api/folders/:id/archive`) stamps it, its live
subfolders and their boards with one `archived_at`; `DELETE` on the same path brings
back what has that stamp, as the trash does with `deleted_at`. Boards: `POST`/`DELETE
/api/boards/:id/archive`. Archive is the owner's tidying, not access: links and shares
work as before, and a shared folder's contents leave archived things out. Folder order
is `folders.position` (integers, set by `POST /api/folders/order` with a parent's whole
order; null sorts after, by name; moving a folder to another parent clears it) and
`folders.pinned`; `sortFolders` and `sortBoards` in `workspaceStore.ts` are the one
place order is decided. Tiles/list and the board order are `settings.dashboard`
(`view`, `sort`). Dragging is HTML drag and drop (`useFolderDrag`), siblings only; the
list view's rows read down columns (`useListRows` sets the grid's row count from its
width). Migration 0007.

Presenter view (11 November, asked for after Phase 16): while presenting, "Presenter
view" (slide controls, or Insert) opens an audience window — this app at the same
address plus `#audience=<channel>` (`src/workshop/audienceMode.ts`; `main.tsx` renders
`AudienceView` instead of `App`). It has no room, account or storage: the presenter's
window (`src/workshop/audience.ts`) feeds it over a BroadcastChannel — the whole Yjs
document on `hello`, then each update; the page, frame and started site players; laser
trails as ages (the windows' clocks differ); and play/pause/seek of video and sound
files (`data-element-id` on the media element). The audience window draws the slide
fitted edge to edge, nothing is pressable there but other sites' iframes, double-click
or F fills the screen, and the pointer hides. While it is open the presenter's own files
and celebration sounds are muted (heard there; if that window may not play sound
unasked, it plays muted and tells the presenter's copy to play aloud: `heardHere`), and
site players show "Playing in the audience window". Exit closes it; closing it keeps
presenting. The presenter's side gets `PresenterNotes` along the bottom (the slide fits
above: `notesInset`): slide n of m, next, a clock, and the frame's notes —
`element.notes`, a document field, so anyone with the board's data could read them,
though only presenter view shows them. Presenting keys ignore text fields now
(`isTypingTarget`). Shortcut `present.audience`, no default key. No migration, no
server cost.

Recording presenter view (11 November, redone the same day after the user's first
try: smeared video after the first frame, the camera behind a video, a small picture):
the notes strip has a recording row (`src/ui/RecordControls.tsx`) — Camera, Microphone
and Slides' sound switches, the camera's shape (circle, rounded square, wide), Size
(1080p or 720p, remembered), and Record / Pause / Stop, with "Recording 1920×1080 from a
W×H window" (amber when the window is smaller: make it full screen). The camera
(`src/recording/camera.ts`) is opened in the presenter's window and its stream handed to
the audience window directly (`window.sabbouraAudience.setCamera`, same origin — a
stream cannot go over a channel); its place is fractions of the slide (`CameraLayout`,
localStorage, sent in the `state` message), dragged and sized on the presenter's slide
(`PresenterCamera`), and it sits over the embed layer (z-index 10 in the audience
window; the embed layer is 1 — it used to sit under videos). Recording
(`src/recording/recorder.ts`) asks for a tab (`getDisplayMedia`, the audience tab and
its sound), routes the slides' sound and the microphone through Web Audio as three
continuous tracks (mix, mic, slides), and hands the picture and those tracks as
`MediaStreamTrackProcessor` streams to a worker (`encodeWorker.ts`, `?worker&inline`).
The worker fits each tab picture into exactly 1280×720 or 1920×1080 on the dark
surround, encodes at a steady 30 fps (repeating an unchanged picture) with WebCodecs
H.264, a key frame every 2 s, and each sound as AAC (Opus where there is no AAC
encoder, as on Linux Chromium); at Stop it writes with mediabunny: video with sound and
video alone as MP4 (index at the front), each sound as M4A or OGG. Chrome's own
MediaRecorder MP4 (fragmented, one key frame) was what smeared in the user's player. A
tab is recorded at its on-screen size — Chrome does not render it larger when asked —
so a small audience window gives a soft 1080p. Files stay in the window
(`RecordingResult`: five downloads and "Download all"; `beforeunload` warns); nothing
goes to the server. The audience window sets a capture handle, but Chromium does not
report it back, so the check is "a tab, and the handle if there is one". Tests
(recording.spec): `--use-fake-ui-for-media-stream` makes Chromium record the wrong tab —
use context `permissions` and `--auto-select-tab-capture-source-by-title=slides`; the
audience window is made 2:1 so the frames' dark bands prove which tab was recorded;
ffprobe/ffmpeg, where installed (this container has them; the test skips that part otherwise), decode every frame and check
codecs, size and key frames. `elementsFromPoint` skips `pointer-events: none`, which is
everything in the audience window. Playwright's headless shell (what CI runs by default) has no camera,
microphone or tab recording, so recording.spec asks for `channel: 'chromium'` (the full
browser, headless) unless `PLAYWRIGHT_CHROMIUM_EXECUTABLE` is set; reproduce with
`/opt/pw-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell`.

Presenting, 11 November, third round: Space plays and pauses the slide's video or sound
files (`present.media`, presenting scope; `toggleSlideMedia` in `src/workshop/slideMedia.ts`
— media whose centre is in the frame, the last played or the first by reading order;
other sites' players cannot be reached) and is no longer one of Next frame's keys.
Presenter view has big previous/next buttons either side of the slide (`SlideArrows` in
`WorkshopLayer.tsx`; the slide is fitted between them, `ARROW_ROOM` in `show()`) and the
next slide drawn beside the notes (`NextSlide` in `PresenterNotes.tsx`, the board's own
renderer). A video full screen gets the pointer and keys: `.screen:fullscreen` restores
`pointer-events` (the card's `none` was inherited), and `mediaFullScreen()` keeps the
board's keys and pointer handler out. Frame transitions: `element.transition` (a document
field; "" or absent is none), chosen in the side panel for selected frames
(`TransitionPicker`, tiles with a live preview on hover); seven effects in
`src/workshop/transitions.ts` — shatter, portal, glitch, pixels, warp, blinds, ink — each a
`makePlayer(kind, from, to, seed)` drawn at t in 0..1, seeded by the frame so every screen
plays the same. `SlideTransition` (over the board, z-index 2) plays it in the presenter's
stage, the audience window and followers' screens: it watches `frameOnShowId()`, copies the
board canvas before it redraws (the old slide), waits `SETTLE_FRAMES` and copies again (the
new one); `usePresentation.transitioning` hides the embed layer meanwhile. Reduced motion
gets a cross-fade. Not into a presentation's first slide, nor out of one.

Web pages (11 November): a lesson page — one HTML file, its CSS and JS inside — is a code
box with `language: 'html'` and `webView: true` (`isWebPage`, `src/webpage/pageStore.ts`);
its HTML is the element's `text`, so it lives in the board (2 MB cap on import). In:
Insert → Web page (empty, editor open to paste; `insertWebPage`), Import or drop an
.html file (`importWebPage`: 1280×800, selected and zoomed to). A Code / Web switch and
the page's other controls sit above it (`PageBar` in `src/ui/WebPages.tsx`, rendered
inside the embed layer so slide clips and transitions apply). The page runs in an iframe
with `srcdoc` and `sandbox` without `allow-same-origin` — an opaque origin, cut off from
the board, its sign-in and its storage (webpages.spec proves it) — laid out in board
units and scaled. `src/webpage/shim.ts` goes first in its head: Math.random seeded by
the element id (every copy shuffles alike), localStorage/sessionStorage in memory, and
a recorder of trusted clicks (not on form fields), input/change, keys outside fields,
drags (pointer down/move/up) and scrolls, sent to the board by postMessage; it replays
logs it is sent, each event when its target exists (3 s at most). Logs are per page and
person in the root map `pageLogs` (`shared/pageLogs.ts`, key `<page>|<uid>`, never a map
per page: two first writers would overwrite each other), written with `PAGE_ORIGIN`
(not undoable), capped at 4,000 entries. A page shows: the presenter's log in the
audience window (`forcedViewer`, from the state message's `person`), the leader's while
`element.lead` is someone else, someone watched (`watchPage`, the teacher's "Watch…"),
or one's own — replayed on open, which is how progress is remembered across devices.
"Start over" deletes one's own log. The Answer role may write only its own logs:
`isOnlyAnswers(doc, update, uid)` allows a list under its own key and small plain
entries in it, nothing else (unit tests in answers.test.ts; the class test in
workshop.spec fails when the room is not told who sent the change). Viewers use pages
unsaved. Playwright's clicks inside a scaled frame miss: tests click at the screen
position (`clickIn`). The canvas draws a card with the page's title under the frame
(thumbnails, transitions). Fill box (12 November): a page written as one fixed-size card (a single
visible child of body whose declared width or height is in px, found through the
style sheets) is stretched to the whole box by the page script (`FILL`, `fill()`):
html/body to 100% with no margin, the card to 100% — so the box is the page, and
dragging the box gives the page room. "Fill box" in the bar turns it off
(`element.asWritten`). A page that flows already is left alone. Same day, asked for: no "Use
page" — a page takes the pointer whenever the select tool is in hand (anyone below
editor: any tool but the laser), and any other tool draws on the board over it;
the board keeps a 10 px edge band and the boxes of non-stroke items lying over the
page (`.edge` divs, `itemsOver`) for selecting and moving. Code / Web is in the
right-click menu (`menu-web-view`), Fill the box in the side panel's code section
(`web-page-fill`, a checkbox). Everything stacked above the lowest web page, the
stroke being drawn, the selection and the laser are drawn on a second canvas over
the embed layer (`board-over`, `data-board-over`; the audience window has one too,
and transitions copy it with the board), so they show on top of pages. Pixel helpers
in content.spec and collab.spec read both canvases. Keys and the wheel (12 November): the page script passes on a
key the page did not take (not typed into a field, not `preventDefault`ed by the page —
checked a tick later) as `{sabboura: 'key'}`, and `handOnKey` dispatches it on the board's
window, so shortcuts work while the page has focus; Escape in a field blurs it. A wheel
turn goes to the page while something under the pointer can still scroll that way
(`canScroll`), else (and always with Ctrl/⌘) to the board as a synthetic wheel event on
the stage at the same screen point (`handOnWheel`). Same day: the canvas over the live layer now takes
what is stacked above any embed too (`isLiveLayer`: web pages, videos, sounds, players),
so ink drawn on a video stays on top of it. A playing video pauses on a click on its
picture (`media-tap`, only with the select or hand tool, so a pen draws over it). A
frame is picked by its title as well (`frameTitleBox`, passed `zoom` in `PickOptions`
by the select tool and its hover).

Recording without opening Audience first (24 December, reported by the user: Camera,
Microphone and Record were grey until Audience was open, which nobody could guess).
Camera and Microphone work whenever presenting, and `stopPresentation` calls
`releaseDevices` itself. Record with no audience window opens it and says to press
again (`record-ready`): `window.open` uses up the press, and `getDisplayMedia` needs
one, so a single press cannot do both. Where `canRecordHere()` is false (every phone:
Chrome on Android has no `getDisplayMedia`) Record says so and opens nothing.

Recordings that cannot be lost (12 November): the encoding worker writes every encoded
piece to the browser's private disk (OPFS, `src/recording/storage.ts`:
`recordings/<id>/` with `meta.json`, `video.bin`/`.json`, `sound-<name>.bin`/`.json`;
a .bin is 21-byte heads plus data) through sync access handles, flushed every second
(`stored` messages: the row shows "safe on disk m:ss"). The files are made from disk
— at Stop, or by `{t: 'recover'}` — into `out/`, MP4 with the index at the end
(`fastStart: false`, written through a `StreamTarget`, never all in memory), and read
back as disk-backed `File`s. A Web Lock (`holdRecording`) marks a recording this tab is
making or showing; `unsavedRecordings()` lists the rest, and `RecoveryNotice`
(mounted with `RecordingResult` at the app's root, in `main.tsx`) offers them:
Recover or Delete. Closing the result dialog deletes the disk copy only if the files
were downloaded or saved to the folder; otherwise it is kept and offered again
(`putAwayRecording`); Delete removes it. The folder (`src/recording/folder.ts`):
`showDirectoryPicker`, the handle kept in IndexedDB (`sabboura-recording`), permission
asked on the Stop or Recover click; files written there after they are made
(`saveToRecordingFolder`, "Name (2).mp4" when taken). `navigator.storage.persist()` at
Record; the row shows the room left (`recordingSpace`), amber under 2 GB. A full disk
(`{t: 'full'}`) stops the recording and keeps what there is. Tests close the tab
mid-recording (`page.close({ runBeforeUnload: false })`) and recover it in a new page —
they wait for `record-stored` first: under load nothing may reach the disk in the
first seconds. The folder test stands an OPFS folder in for the picker.

Phase 17a (20 November; the user's mobile and presenting list became 17a, 17b and 17c,
and keyboard use of the canvas moved after them): pages are gone. `dropExtraPages`
(`src/doc/board.ts`) keeps the page list's first page, makes its things plain, deletes
the rest and empties the list, as `SYSTEM_ORIGIN` (not undoable, sent to the room); the
store's `dropOldPages` runs it when the stored copy is in and again at the room's first
sync, and it does nothing on a read-only board. The store still has `page`/`setPage`,
and history still replays an old step's page list, for boards nobody has edited since.
`PresentButton` (owner only, hidden while presenting, disabled without frames) sits
where the page tabs were and keeps the test id `present-start`; Insert has neither it
nor Presenter view, which opens from the slide controls (`presenter-view`). The
spotlight button reads "Follow me" / "Stop follow me".

Phase 17b (20 November): presenting on a phone, the hand and the laser. While a slide
is on show, every change of view goes through `setViewportGuard(guardSlide)` in the
store (set at `startPresentation`, cleared at stop): `keepOnSlide` never lets the zoom
go below the slide's fitted size (`fittedView`, which `show` also uses) and, zoomed in,
keeps the view inside the frame (a side narrower than the screen stays centred). A
hand drag that ends at the fitted size calls `swipeSlides` (50 px, mostly across).
Laser points carry `mark` (a press starts one, a release ends it; `laserMarks` splits
them, `renderLaser` draws each alone), sent as `m` in presence and `mark` to the
audience window; `INK_TRAIL_MS` is 1500; `show` clears the laser when the frame
changes. Transitions are drawn at `TRANSITION_DENSITY` (1.25 picture pixels to a screen
pixel) and shatter cuts its shards once, ahead: at a 6× slower CPU, 14–45 frames per
effect instead of 5–24. `FrameSizePicker` (side panel, frames): This screen,
phones both ways (19.5:9), laptops 16:9 and 16:10, keeping the corner and the area
(`src/workshop/frameSizes.ts`). The presenting bar is one row (`data-presenting`:
nowrap, scrolls; the squeeze aims for one row by overflow); along the bottom of a
phone the slide bar takes the width with 48 px arrows. The browser's own "drag from
the top to exit full screen" notice cannot be changed by a page.

Phase 17c (20 November): presenter view and a remote control. **Remote control**
(`src/workshop/remote.ts`, `src/pages/RemoteView.tsx`): while presenting, "Remote
control" (slide controls; `RemoteControlButton`, a QR code by `qrcode-generator`) makes
a link — this page plus `#remote=<key>` and, with a room, `&b=<board>` (`remoteMode.ts`;
`main.tsx` renders `RemoteView`). With a room, the presenter sends `remote-open` (owner
only; the room keeps `remoteKey`, `remoteUid`, `remoteTab` in its meta table), and a
remote authenticates with `{t:'auth', token:'', remote: key}`: the room lets it in as a
viewer of the document (`attachment.remote`), never a peer (no join/leave, no presence
to or from it, skipped by `reauthorize`), passes its `remote` actions to the presenter's
sockets and the presenter's `remote-state` (frame, since) to it. A wrong key, or a
presentation that ended (`remote-close` at `stopPresentation` → `closeRemote`), is
refused for good (4401); a presenter momentarily disconnected is `waiting` (4409, the
remote retries). On the signed-out board a BroadcastChannel (`sabboura-remote-<key>`)
carries the document and the same messages, so the remote must be another tab of this
browser. Link only, no sign-in (agreed): it can read the board, notes included, and move
the slides; nothing else. **Presenter view**: Record, Stamps and Celebrations switches
(`uiPrefs.presenterRecord` etc., all off at first; recording is never hidden while it
runs — tests turn `presenter-show-record` on first); a divider (`presenter-divider`,
`uiPrefs.notesShare`); on a short landscape stage (a phone on its side) the notes go
down the right (`notesSide`, `slideArea` in presentation.ts); `BAR_ROOM` keeps the slide
clear of the slide controls along the bottom; the head row is one row (icons and
"Close" on narrow screens); notes keep their scroll per slide (`useNotesScroll`), and
the wheel scrolls them (the panel is no longer `data-wheel-pans`). `SlidePicture` draws a
slide for presenter view's next slide and the remote. The audience window has a
full-screen button (`audience-fullscreen`), only before full screen and while the
pointer moves. Not done: one row for the slide controls in the 112 px pane (the pane is
too narrow; on phones they are one row since 17b).

Phase 17d (26 November): the board without a mouse. The stage is focusable
(`tabIndex=0`, `role="application"`, a ring inside its edge). With the focus on it,
Tab and Shift+Tab select the next or previous item in reading order (`readingOrder` in
`src/input/keyboardBoard.ts`: top-level, not hidden; across a row, then down) and bring
it into view; past either end Tab clears the selection and goes on to the next
control, so nothing traps the focus. Enter is a shortcut (`place-or-type` in ACTIONS):
with a shape, frame, note or text tool it puts one in the middle of the view (notes and
text open for typing), and with one item selected it types into it as a double-click
would; it does nothing while the focus is on a control (`boardHasKeys`). Typing begun
from the keyboard gives the focus back to the board when it ends (`takeRefocusBoard`).
`BoardAnnouncer` says the selection aloud ("Rectangle: Start, 1 of 2"; test id
`board-announce`). Off the board: the dashboard's search box had its ring switched off,
and the share dialog did not take the focus; the dialog now does, and gives it back to
the button that opened it. `focus.spec` tabs round the dashboard, Settings and the
share dialog and checks every stop has a ring (outline or box-shadow). The command
palette's field and cursor chat keep `outline: none` (the caret, and an accent border,
show their focus).

Watching full screen (26 November, asked for after 17d): someone following a presenter
gets `WatchPrompt` at the top of their board ("Ana is presenting — Watch full screen",
`watch-prompt`, `watch-fullscreen`, `watch-dismiss`). Watching (`src/workshop/watching.ts`)
sets `html[data-watching]` and asks for the browser's full screen (it needs the press);
CSS hides everything marked `data-watch-hide` (the controls), the stage's
`data-present-hide` children and the following frame, so the slide is alone. Leaving full
screen, or the presentation ending, ends it; where a page cannot go full screen (an
iPhone) a small Exit shows instead. A follower now refits the presenter's frame when its
own stage changes size (`startFollowing` in publish.ts), which full screen needs.

Slides link (26 November, asked for: "share the audience window"): while presenting,
"Share slides" (`ShareSlidesButton`, beside Remote control; test ids `watch-link-*`) gives
a second link, `#watch=<key>` (+ `&b=<board>`), made together with the remote control's
(`openLinks` in remote.ts; `remote-open` now carries `watch`, kept as `watchKey` in the
room's meta). `main.tsx` renders `AudienceView` with `link` for it: the audience window
fed from the room (a `RoomConnection` with the key, the slide from `remote-state`) or, on
the signed-out board, from the presenter's tab over `sabboura-remote-<key>`. The room
lets it in like a remote but `watchOnly`: every message from it is ignored. It ends with
the presentation, like the remote. Since the same day: a key the room does not know is told to wait
(`waiting`, 4409, the link keeps trying), since it may be a link made while the
presenter's page was reconnecting; only a key from a presentation that ended (the room
keeps the last 12 in `endedKeys`) is refused for good (`ended`, 4410). Opening either
dialog sends `remote-open` again. On the signed-out board the dialogs say the link works
only in this browser's other tabs (`*-local`), never another device or a private
window. It plays the presenter's video and sound files along (`watchMedia` in
`src/workshop/showFeed.ts`: play, pause, seek and the time each second, sent as
`remote-media` through the room to slides links only, or `media` on the channel) and
shows the laser (with a room, the room passes the presenter's presence to slides links,
and the presenter sends presence while `room.watched`, set when a link says hello;
without one, `watchLaser` frames on the channel). A screen not allowed to play sound
unasked plays muted and shows "Tap for sound" (`audience-sound`).

Presenting fixes (26 November, evening): `presenter()` in presence.ts never picks one's
own account (another window or device of the same signed-in person is left free to
edit; guests excepted), so spotlight tests use two people (`twoWindows(..., true)` in
collab.spec and workshop.spec). "Follow me" is on the slide controls while presenting
(`FollowMeToggle`, `present-follow-me`), presenter view included. Watching full screen
fits the slide with no padding (`useWatching` in the follower's fit), as the audience
window does.

Co-owner (26 November, migration 0008, applied remotely): a sixth role, `coowner`,
between editor and owner (`RANK` in access.ts), for boards and folders, given to named
people only (`LINK_ROLES` leaves it out of links). `actsAsOwner` (shared/sharing.ts) is
what `selectIsOwner`, `lockedForMe`, `mayLockForOthers` and the Present shortcut now ask:
a co-owner presents, uses Follow me, the remote and slides links (the room's
`remote-open`/`remote-close` take `atLeast(role, 'coowner')`), has the minimap, locks for
others and is not held by such locks, and opens Share; `ownedResource` in
routes/sharing.ts lets them manage people, the link and export. Kept for the owner:
`transferBoard` (`ownerOnly`), and everything tied to the owner's workspace (rename,
move, archive, trash — those queries match `owner_id`). The board's badge reads
"Co-owner".

On me (27 November): the spotlight is "On me" / "On you · n/m" (`spotlight`,
`follower-count` shows only "1/2"), and it is forced: `presenter()` ignores
`dismissedSpotlight` and `leaderSession` puts it before a chosen follow, the card's
"Follow their view" is disabled ("On them"), and a follower who zooms keeps following —
`startFollowing` keeps their own view (`ownView`) until the leader's frame or view
changes (a `key` of leader, frame or view, stage size, watching) or they are put "On me"
again. One person can be put "On me" from their card (`peer-summon`; `summoned` in the
presence store and `PresenceState.summoned`). The people bar shows while presenting too;
`FollowMeToggle` is gone. An owner (or co-owner) does not see their own other windows —
avatars or cursors (`isMyOtherWindow`); other people's two windows still show twice, so
spotlight and avatar tests use two people (collab.spec's `twoWindows` defaults to two).
Pointers still for `CURSOR_IDLE_MS` (2 s) hide (`cursorAt` per peer). Presenting is a
badge on the avatar (`peer-presenting`). A lock for others holds co-owners; only the
owner sets it (`mayLockForOthers`, and the right-click menu's `realOwner`). Locked items
keep the plain cursor. The audience window and slides links zoom (wheel, pinch, drag
while zoomed; `keepOnSlide`), reset at each new slide. Known flaky, before this too:
document.spec "survives the tab being closed part-way through" (about 1 run in 6 here).

Phase 18 (27 November): hardening. The first sync goes to pages that say `zip` in the
handshake as `SYNC_STEP2_V2` (Yjs's second encoding), and any frame over 32 kB as a
deflated `ZIP` frame (fflate; `zipFrame`/`unzipFrame`) — 5,000 shapes are 0.27 MB on the
wire, not 4. Element ids carry a random part per page (`PAGE_PART` in element.ts):
`<type>_<time>_<counter>` collided when two windows drew in the same millisecond, and
one shape replaced the other everywhere. Errors from browsers (`src/errors/report.ts`,
`ErrorBoundary`) go to `POST /api/errors` (no auth, before the token check) and become
`browser-error` lines in the Worker's log (Cloudflare's Logs); `release` is the commit
(`__RELEASE__` in vite.config.ts), builds are reproducible, and
`scripts/symbolicate.mjs` reads a stack against `dist/assets/*.map`. Rate limits are
Cloudflare's bindings (`LIMIT_API` 1200, `LIMIT_HEAVY` 60, `LIMIT_ERRORS` 30 a minute
per address; `worker/limits.ts`), and the room's per-page bucket (400, +100/s; over it,
close 4429, the page waits 15 s) and `FrameAssembler(64)`. Tokens must have
`email_verified`. `public/_headers` sets framing, nosniff and referrer headers on the
static pages. Tests: `hardening.spec.ts` (workspace project).

Web pages, followed and touched (6 December, reported by the user): a student "On me"
saw the teacher's laser drift off a page's words, more the further the teacher had
scrolled — their copy kept its own scroll, and a phone lays the same page out taller.
Now a scroll is noted with an `anchor` (the thing in the middle of the view, by path,
and how far down it the middle falls; `anchorOf`/`placeScroll` in shim.ts), always
including where it ends (it used to be sampled every 150 ms and could miss the end);
replays put the anchor back in the middle, so logs, leading and the audience window
match across layouts too. The presenter's latest scrolls go in presence (`pages`,
`noteView` in pageStore.ts, `PageScroll` in shared/collab.ts), and a follower's frame
posts each new one into its page (`followView` in WebPages.tsx, message `view`).
Touch: a sandboxed page takes every touch over it, so the shim passes two-finger
gestures, and one-finger drags where nothing under the finger can scroll that way, to
the board as `gesture` messages (screen-pixel deltas from `screenX/Y`, since the page
moves with the board); `handOnGesture` pans and zooms. A page that handles the drag
itself (`preventDefault`, or a `touch-action` other than auto/manipulation) keeps it.
Tests: workshop.spec "a student On me sees a page scrolled…" (a phone user agent gets
taller lines) and webpages.spec "touch over a page" (CDP touch events).

Audience in the same page on a phone, and the full remote control (24 December, asked
for: the user records lessons with the phone's own screen recorder). On a touch device
(`isTouchDevice`: `pointer: coarse`) Audience opens no tab, because the tab left behind
is hidden and its camera stops. `src/workshop/audienceHere.ts` sets
`usePresentation.here` and `html[data-audience-here]`: the controls go away, the slide
is fitted edge to edge (`fittedView`, `slideArea`), and `PresenterCamera` shows with no
handles and takes no presses. `audience` stays false, so sound plays here. Opening it
adds one step to the history, so Android's Back returns to presenter view; in full
screen Back only leaves full screen, so that returns too, unless the page was hidden at
about the same moment (going to another app leaves full screen as well). A wake lock
keeps the screen on. Opened from the remote there is no press here, so the first tap
fills the screen (`AudienceHere.tsx`). Computers keep the audience window.
The remote (`RemoteView`, `RemoteSlide`, `RemotePanel`) has presenter view's switches
and works the presenter's device by `remote-do` commands (`shared/remote.ts`:
`cleanCommand`, read strictly by the room and again by the page, since the link needs no
sign-in); `remote-state` carries `panel`, what the controls are there, never to a slides
link. A recording cannot be started from the remote (the browser wants a press on that
device), only paused and stopped; End takes two presses. Which parts show is the
remote's own choice (`sabboura:remote-parts`). The camera's picture is not sent: an
outline stands for it. Cost: about 12 messages a second while a finger drags the camera
or points the laser, nothing otherwise. Tests: phoneAudience.spec, remote.spec,
remote.test.

The camera's starting place, and sound from the remote (24 December, asked for). A camera
nobody has moved has `layout.auto`: `placed` puts it at the middle of the slide's foot
with a gap (`FOOT_GAP`) for any slide or camera shape; moving or sizing it by hand ends
that. Layouts kept in a browser from before keep their size and shape and move there
once. The remote never makes a sound (`silenceEffects`: it used to play celebrations
itself). It has a play and pause button for each video and sound on the slide
(`remote-do` `media`, `playOnSlide`; `panel.playing` says what plays). Files are played
directly; YouTube, Vimeo and SoundCloud are started and then told by `postMessage`
(`src/media/sitePlayers.ts`, the messages their own scripts send; tested against a
stand-in, not the real sites); Spotify can only be started and stopped. A press made
inside such a player is not known to the remote. The next slide's picture there is
small, in the slide's own shape.

The camera's size and the laser (24 December, asked for). A camera nobody has moved is
30% of the slide's height (`AUTO_H`; a wide one is as wide as allowed, so shorter), with
its foot just inside the slide's. Places are now kept under `sabboura:camera-place`; the
older key gives only the shape, so everyone starts from the new place once. Center puts
it in the middle side to side at its height, Reset position gives back place and size;
both are with the camera's shapes in presenter view and on the remote. The remote sends
`centreCamera` and the presenting device works out where that is: the remote's own idea
of the size can be a moment old. The laser is on when the remote opens, and while it is
on the camera cannot be dragged or sized on that device. Main switches are the accent
colour, the ones inside them teal (`--sub`). Asked about and turned down: anything about
the black bars beside a slide that is not the phone's shape.

The camera's view on a phone (24 December, asked for: it looked zoomed in beside a
screen recorder's). A phone's camera sees 4:3; asking for widescreen cut its edges off,
and the circle cut again. Touch devices now ask for a 4:3 picture as the camera makes it
(`WHOLE_VIEW` in `src/recording/camera.ts`), and take widescreen if there is none.
Computers still ask for widescreen, which is all a webcam sees.

A remote and a camera that live through leaving for another app (24 December, asked for:
"reliable and stable"). A phone stops a page's camera, may drop its connection, and when
short of memory throws the page away.

- Camera: `useCamera.on` is what is wanted, `stream` what there is. On a touch device it
  is always started afresh on return (`restoreCamera`, retrying while another app still
  holds it), and anywhere when its track ends by itself.
- Room: remotes are no longer let go when the presenter's page drops; they are told
  (`remote-away`) and stay. The room had also never noticed that page leaving: a closing
  socket is not among the open ones (`isPresenter`). The links are kept two hours without
  the presenter (`REMOTE_KEPT_MS`, `remoteAway`, the alarm), so in that time they still
  show the board if the page was closed without End.
- Page thrown away: `src/workshop/resume.ts` keeps the slide, the links' keys, the
  audience view and the camera in sessionStorage, and carries on after a reload within
  two hours (on a computer, only if a link had been opened). End forgets it.
- The remote: its controls stay up with a strip saying what is wrong, disabled while
  presses would be lost or pile up (`panel.away`, sent as the phone hides the page), and
  "No answer" when a slide press gets none. It keeps its own screen on (`wakeLock.ts`),
  as presenting on a phone does. A connection lost in the background is retried at once
  on return. The Remote control button's dialog turns it off alone (a new key).

Remote control as a permission (24 December, asked for: "whenever this account opens the
whiteboard it acts as a remote control immediately"). The links stay, for one-off use.

- Share: `remote` is a role for named people only, on a board or a folder. It is stored as
  `role = 'viewer', remote = 1` (migration 0009; `grantOf` reads it), ranks as a viewer,
  and wins over a link the account also holds.
- The room: such an account's socket is a `standing` remote. It is let go only when the
  permission is taken away (`reauthorize`), and gets `remote-idle` between presentations.
  It controls the "show": the page that last sent `presenting` (`showUid`/`showTab`), kept
  apart from the links' presenter (`remoteUid`/`remoteTab`). The presenter sends its state
  only after a remote says hello, so presenting with none costs one message.
- `boards.presenting_at` is written as a presentation begins, ends, drops out and returns.
  `GET /api/remote` reads it for `useRemoteTargets`: a remote's account asks every 5 s for
  10 minutes, then every 15 s, only while its page is in front (about 320 requests in the
  first hour, of the free plan's 100,000 a day); any other account asks once per visit.
- The same account on two devices is asked (`RemoteOffer.tsx`), on the boards page and on
  the board. Yes is kept per tab (`standingRemote.ts`), and the board comes back at the end.
- Leaving a board for another page in the app now ends its presentation; it never had.

The boards page on a phone (25 December, reported: the menu took half the screen, and no
choice of tiles or list). A rule hiding the sidebar on phones had always lost to a later
one of the same weight. Up to 760 px wide the sidebar is now a drawer behind a Menu button
(with a dot for unread notifications), tiles are two across, and a tile's actions are
behind "⋯". Those rules stand last in `Dashboard.module.css`, so they win. Tiles / List
(`ViewSwitch`) is now also on Shared with me and in shared folders, on every device; it is
the account's one setting, so it is the same on all its devices.

The remote control on an old iPad (1 January 2027, asked for: an iPad Air 1 on software
12.5.7, to be used only as a remote). Its browser cannot read the app's script at all, so
the page was empty. `npm run build` now builds twice: the app, then `--mode old`, which
adds `assets/old-remote.js` and `.css`: the remote's page alone (`src/old/main.tsx`), in
code that software 12 reads, without the sign-in library or the recorder. A small script
in `index.html` tries a line of today's syntax; only a browser that fails it gets that
build (for a `#remote=` link) or a sentence saying what the device can do. `missing.ts`
fills in what the page uses and the browser lacks, `touchPointers.ts` makes pointer events
from touches, and the last block of `RemoteView.module.css` stands in for gaps. Only the
link or its QR code works there, not the standing remote, which needs signing in. WebP
pictures (photos shrunk on import) show as their blurred preview on software before 14.
Tested with those features taken out (old-remote.spec) and by hand in Chromium 69, from
2018, which found two things the first did not; not on an iPad.

Random transitions (1 January 2027, asked for): **Randomise transitions** in the Tools menu,
and **Randomise all frames** under the tiles of a selected frame, give every frame its own
effect (`randomiseTransitions`, `randomTransitions`): all seven are used before one repeats,
and never the same twice in a row. Locked frames too, as the tiles already allow; one undo
step, which (as for any change) leaves locked frames as they are. One press is one change to
the board, so it costs nothing worth counting on the free plan.
