# Behaviour inventory: LosslessCut strips mockup

**A builder should read [spec.md](spec.md) first.** The spec sheet states the approved behaviour as numbered rules, each with its status (ruled by the designer, approved default, or open), adds what the mockup cannot show (files, export, persistence, what the engine must do) and lists the open questions. This inventory is the flatter list the spec was built from. Where the two differ, the spec and the mockup's code are right; this inventory was brought in line with them.

Every rule the mockup implements, one per line, grouped by area. The mockup is `index.html` at the top of the repository. It is built from `mockup-src/` with `python3 mockup-src/assemble.py`, and `node mockup-src/check2.mjs` checks it in Chromium, WebKit and Firefox. Numbers are the values the mockup uses. "Strip height" is written SH.

How this was made: the design is by speckofthecosmos; the mockup, code, measurements and write-ups were produced with Claude under the designer's direction.

## The model

- The table holds one ordered list of items, and that list in order is the output video.
- An item is one of four kinds: clip, piece, photo or group.
- A clip is a whole file: in = 0 and out = the file's duration.
- A piece is any other window onto a file, after a cut or after its loop was cut down.
- A photo is a still, held for a set duration.
- A group is an ordered list of items joined together. It records who joined it: `by: 'hand'` (Group) or `by: 'auto'` (Autojoin). Groups can hold groups.
- Item length: a clip or piece is out - in, a photo is its duration, a group is the sum of its items.
- Every operation is pure: (list, arguments) -> new list + selection + undo label + message + log line, or a refusal with a reason.
- Only new item ids come from a counter.

## Joins (derived from the list)

- Every place where one strip meets the next has a kind, derived from the list alone:
  - **hand**: inside a group made by Group.
  - **auto**: inside a group made by Autojoin.
  - **guess**: between two separate objects, where an Autojoin group sits on at least one side and the pictures look like the same scene but don't follow on. This is a gap Autojoin left on purpose.
  - **gap**: any other place where two objects meet.
- "Follows on": the same scene, neither strip broken by a repeat or a wrap, and less than 0.12 s apart in the scene.

## Reading order and layout

- One surface: the strips are the items. No other view shows the sequence: no list, no timeline bar, no overview strip.
- Two layouts, switched with the toolbar's Rows/Ribbon control or the L key, and remembered in this browser:
  - **Rows**: strips laid left to right, wrapping onto the next line like words. Scrolls down.
  - **Ribbon**: one continuous line. Scrolls sideways; the plain mouse wheel scrolls it sideways too. The line sits in the vertical middle of the table.
- Switching layout returns to Fit.
- Separate objects sit 6 px apart ("Close", the default). Design options has two alternatives: "Touching" (2 px, the same as inside a group, so only the rounded corners and the join treatment part them) and "Spaced" (SH x 0.14, 10 to 28 px: the first design, which read as a gap in the video).
- Strips inside a group sit 2 px apart, so they read as one object.
- Outer corners are rounded (4 px); corners where two strips of a group meet are square.
- Lines are SH x 0.3 apart (30 to 64 px), plus 14 px above each line.
- An object that doesn't fit the rest of a line moves whole to the next line.
- An object wider than a whole line breaks across lines.
- A new line starts if fewer than 24 px are left on the current one.
- No group tab and no tape: a group is shown by its join treatment (see Design options).

## Size: fit and zoom

- One zoom (seconds to pixels) for the whole table. There is no per-strip size.
- **Fit is the default**: the whole edit as large as the table allows, with strip height and time scale chosen together.
  - Rows: the largest SH (48 to 360 px) at which everything fits in the visible height, at a time scale of at least SH x 0.3 px per second. The time scale then grows (up to SH x 1.0 px/s) to fill the lines it has.
  - Ribbon: the largest SH, up to the table height, at which everything fits the width in one line. Below 48 px SH it stays 48 px and the time scale shrinks to fit.
  - If even the smallest size can't fit (e.g. 300 strips), it uses the smallest size and the table scrolls.
- Fit is recalculated after every change and on every resize, as long as you are in Fit.
- Measured fit for the 12 demo clips: 116 px strips at 1440x900, 228 px at 2560x1440, 358 px at 3456x2234, with the table filled top to bottom and no scrollbar.
- Each strip's width is its length times the time scale, but never less than SH x 0.72 (SH x 0.5 inside a group). Proportional where space allows; readable when not.
- Zoom runs from Fit up to one frame per picture tile (30 tiles per second).
- In Rows, zoom makes strips longer at the same height. In the Ribbon, strips also grow taller as you zoom in (SH = time scale / 0.3), up to the table height.
- Ways to zoom:
  - pinch, or Cmd/Ctrl-scroll, about the pointer (Safari pinch gestures too)
  - Cmd/Ctrl + and Cmd/Ctrl - (x1.6 per press), and the − / + buttons
  - the zoom slider (log scale)
  - Fit, or Cmd/Ctrl-0
- Zooming about the pointer keeps the moment under it in place: exactly in the Ribbon; on the same line in Rows (lines reflow, so its position along the line moves).
- One continuous wheel or pinch gesture keeps the moment it started on, so that moment stays under the pointer the whole way.
- Keyboard and button zoom keeps the playhead in place if it is on screen, otherwise the middle of the view.
- **Clicking a strip zooms to it**, about the clicked point. The target is the larger of real time (SH x 0.667 px/s) and the strip at 80% of the line width, capped at frame level. If the strip is already that large, the zoom doesn't change.
- Clicking the empty table, or pressing Esc, goes back to the zoom you had before the click. If that was Fit, it returns to Fit as it is now.
- Any manual zoom ends click-zoom; clicking off then only clears the selection.
- Click-zoom and Fit animate over 280 ms (ease in-out) and can be interrupted. Wheel, pinch and slider are immediate. With reduced motion everything is immediate.
- Zoom is view state, never part of undo.

## Design options (Look, Joins, Lines continue, Space between strips)

- A quiet "Design options" control in the page footer, or the D key, opens a small panel. Esc closes it. Every choice is remembered in this browser.
- **Look**, two choices (see "Look" below): **Aura** (default) and **LosslessCut** (the app's own look). A look changes styling only, never behaviour.
- **Joins**, three treatments. Each shows hand / auto / guess at a glance. Colours below are the LosslessCut look's (grey = hand, cyan = Autojoin, dashed = guess); Aura draws hand and guess in violet and Autojoin as the aura (see "Look"):
  - **Rail** (default, flat): a 2 px line under each group, grey or cyan. A guess is the cyan line continuing dashed across the gap. Nested groups get their own rail 5 px lower per level.
  - **Outline** (flat): a 1.5 px rounded outline around each group, grey or cyan. A guess is a dashed cyan link across the gap at mid-height. Nested outlines sit 4 px further out per level.
  - **Edge marks** (a hint of two edges held together): short marks above and below each seam, grey or cyan. A guess is a dotted cyan link across the gap.
- A guess that falls on a line break is marked on both sides of the break.
- **Lines continue** (Rows only), three treatments:
  - **Return line** (default): a thin grey line runs through the middle of every line (seen in the gaps between strips). After the last strip it turns down, runs back along the gutter, and turns into the start of the next line.
  - **Margin marks** (flat): a chevron after the last strip of each line and before the first strip of the next, and the running time at the start of each line in the left margin.
  - **Cut edges** (a hint of a cut strip): the last strip on a line ends in a point and the first strip of the next line starts with the matching notch; running time at each line start.
- A strip split across a line break shows the same continuation: square corners at the break, plus the chosen treatment.

## Look (Design options > Look)

Styling only: a look never changes what anything does. It is set as `data-look` on `<html>` and remembered as `lcm-look` (`aura` or `losslesscut`). Aura is the default. A stored value from the dropped looks (`spectra`, `spectra-aura`) opens as Aura and is rewritten.

- **LosslessCut**: the look taken from LosslessCut's own source. Unbranded. Unchanged except for the two rulings that apply to both looks: loop bars and shape-true strip pictures (see Findings and "Strip pictures").
- **Aura**: true black with four accents that each have one job. Rules a builder follows:
  - The ground is true black (#000). Nothing is pure white: body text #d7d7dd, headings and strong text #e8e8ee, metadata #9d97bf.
  - No filled boxes and no grey surfaces. Bars (toolbar, summary line, output bar) are black, separated by violet hairlines. Floating things (menu, popover, toast, Preview, Design options) sit on the violet-black #07020f with a violet hairline.
  - Four accents, each at full saturation, pinned to the Display P3 gamut edge on screens that have it, with sRGB values elsewhere: cyan #00e5ff / P3 (0, 0.9, 1); magenta #ff00f6 / P3 (1, 0, 0.96); yellow #ffda00 / P3 (1, 0.86, 0); violet #7b00ff / P3 (0.48, 0, 1).
  - Each accent has one job, and nothing else gets that colour:
    - **Yellow = time and position**: the playhead, the skimmer, every duration and timecode (strip labels, the enlarged frame's caption, the running time at line starts, the length in the output bar, Preview's time), and Preview's scrub position. Flat, never a glow.
    - **Cyan = interface**: buttons and controls (text and hairline edge, no fill), focus rings, the selection outline, the insertion gap and the selection box, links, the claw cuts shown on a cut.
    - **Magenta = emphasis, i.e. what the app found**: the "doesn't match" badge, the counts in the summary line, the summary line's icons.
    - **Violet = structure**: joins, the return line and other line-continuity marks, dividers, hairlines, the window edge.
  - Repeated loops are not a role colour: each loop has its own hue (see Findings).
  - Joins: **by hand** one solid violet line (rail 2 px, outline 1.5 px, one mark above and below each seam); **by Autojoin** the aura gradient (rail, outline; edge marks: doubled violet marks); **a guess** dashed violet. When Autojoin places a run, its rainbow draws along the run (420 ms, after the strips have slid; none with reduced motion).
  - The return line is the violet hairline (60% violet), quieter than a join line in the same family.
  - Lato for all text, timecodes included (its figures are tabular, so a running time doesn't jitter). The builders' data panel stays monospace.
  - The aura gradient (magenta > violet > cyan > yellow) is used where it has a job: "Cut" in the page title, the hairline under the window's title bar, an Autojoin run, the export progress line (2 px along the bottom of the Export button, not a fill), the mark.
  - Section labels in the side panel use an eyebrow label: a magenta radar glyph, then bold cyan caps. Step numbers are magenta.
  - Branding: the wordmark "BobCut" in the page title ("Bob" heading white, "Cut" filled with the aura) and in the window title ("Cut" magenta), and one small placeholder mark beside the page title and in the empty radar, filled with the aura: a cat face with tufted ears and one diagonal cut across it, drawn as inline SVG. The designer will redraw it.
  - The Cut button's glyph is three claw cuts instead of scissors, and a cut shows three claw cuts through the strip for half a second (none with reduced motion).
  - A sparse starfield (16 cool-white points on a 613 x 547 tile) on the page ground and on the empty table. Never behind a strip.
  - The empty table shows a radar: cyan rings, violet crosshair, and a yellow sweep turning once every 14 s (still with reduced motion), with the mark at its centre. The hint reads "Launch a few probes: the buttons on the left, or drag them onto the table. Each one is an exact copy until you cut it."
  - The export message ends "Bob's your uncle."

## Strip pictures (both looks)

- Each picture tile on a strip is the clip's own frame at the clip's own shape: a portrait clip's tiles are narrow (9:16), a 4:3 clip's a little narrower than 16:9. Nothing is cropped and nothing is padded, so a strip never shows black side bars.
- A strip's width still comes from its length and the time scale; only what is drawn inside changes. Layout and hit-testing are as before.
- The enlarged frame over a strip also takes the clip's shape: 224 x 126 for the output's shape, otherwise 126 px on the short side (4:3: 168 x 126; portrait: 126 x 224). Its caption wraps when narrow.
- Preview is the one place that shows the bars, because it shows the video as it will export.
- The strip that will be fitted says so with its "doesn't match" badge (see Findings).

## Selection

- A plain click selects one object, moves the playhead to the clicked moment, and zooms to it (see above).
- Shift-click selects a range from the last plain-clicked object. Cmd or Ctrl-click adds or removes one object. Neither changes zoom.
- Shift-click with no earlier click selects just that object.
- Dragging from empty table space draws a box. Every object it touches is selected, and Shift or Cmd adds to the current selection.
- A click on empty table space clears the selection (and goes back from click-zoom).
- Cmd or Ctrl-A selects everything.
- Esc clears the selection and goes back from click-zoom.
- Clicking any strip inside a group selects the whole group.
- The selected object has an outline: 3 px yellow in the LosslessCut look, 2 px cyan in Aura. An object that wraps keeps its outline open where it continues.
- The selection is saved with every undo step, so undo brings it back.

## Skimming and the playhead

- Moving the pointer over a strip shows a 1 px skimmer line at that moment: red in the LosslessCut look, yellow in Aura.
- An enlarged frame (224 x 126, or the clip's own shape: see "Strip pictures") appears above the strip, or below it if there's no room above.
- The enlarged frame appears only over a strip shorter than it (strip height under 126 px). Over a strip at least that tall, skimming shows the skimmer line alone: the strip itself is the picture.
- The enlarged frame has a caption: file name, then time within the strip and the strip's length.
- Skimming never moves the playhead.
- The playhead is a 2 px line on the strips, with a small triangle on top: white in the LosslessCut look, yellow in Aura. It is where Preview starts and where the Cut button cuts.
- A plain click on a strip moves the playhead to the clicked moment.
- Comma steps the playhead one frame (1/30 s) back, and period one frame forward, within 0 and the total length.
- Left and Right arrows move the playhead 1 s when no strip has keyboard focus.
- The skimmer and the enlarged frame hide when the pointer leaves the table, when the table scrolls, while a drag or a box selection is in progress, and while Preview is open.
- At a line break, the playhead is drawn at the start of the next line.

## Cut

- B cuts at the skimmer when the pointer is over a strip, and otherwise at the playhead.
- The Cut button cuts at the playhead.
- "Cut here" in the right-click menu cuts at the right-clicked moment. It is unavailable when the menu was opened from the keyboard or from empty table space.
- A cut point snaps to whole frames (1/30 s).
- No cut within 0.1 s of a strip's edge. It is refused with: "Too close to the edge of the strip: a piece must be at least 0.1 s". With no strip at that moment it is refused with "Nothing to cut here".
- A strip on its own becomes two objects, with the normal gap between them.
- After a cut, both halves are selected, and the playhead moves to the cut moment. The message reads "Cut <file name> in two".
- In the Aura look a cut also shows, for half a second, three claw cuts through the strip at the cut point (cyan; none with reduced motion).
- A cut inside a group leaves both pieces in the group: a new seam of the group's kind, and the group stays selected.
- A photo can be cut: its hold time splits into two photos.

## Group and Ungroup

- Group needs two or more selected objects. With fewer it is refused: "Select two or more strips to group".
- Group joins the selected objects in list order (by hand) and puts the new group where the first one was. The new group is selected; the message reads "Grouped N together".
- A selected group is kept as a group inside the new one, so Ungroup undoes exactly that step.
- Ungroup removes one layer: the group's items return to the list in its place, and groups that were inside stay grouped.
- After Ungroup, the loose items are selected; the message reads "Ungrouped: N pieces loose".
- Ungroup with no group selected is refused: "Select a group to ungroup".

## Autojoin

- Autojoin runs on the selection, or on everything through "Autojoin all".
- Autojoin needs two or more clips or pieces among the selected objects, counting what is inside groups. Otherwise it is refused: "Autojoin needs two or more clips".
- Every clip that repeats a loop is cut to one pass. The start stays put and only the tail is dropped, so a whole clip is still copied untouched.
- Clips are sorted by where their pictures sit in their scene. The scene with the most footage leads.
- Neighbours are joined only when the picture follows on.
- Where the picture doesn't follow on, a new object starts with a gap, so a guess is never hidden inside a group. That gap shows as a guess.
- A single clip that follows nothing stays loose, not a group of one.
- Photos are placed after the runs, keeping their order.
- The result replaces the selection where the first selected object was.
- If the result would be the same as what is there, it is refused: "Already in picture order: nothing to change".
- After Autojoin the resulting objects are selected.
- The message says how many joined runs, how many loose clips, the photos, and how many loops were cut out.
- The one choreographed animation: strips slide into their new order (520 ms, starting 22 ms apart in output order), then the join marks fade in (from 560 ms). Shift-drop first lays the files out as a plain drop would, then plays the same animation. None of this runs with reduced motion.

## Bringing things in

- Drop: 12 strips, sorted by name with natural number order, ignoring case, not selected. The message reads "Added 12 strips, sorted by name".
- Shift-drop: the same files followed by Autojoin. It can produce several joined runs and loose clips.
- Holding Shift while dragging the files in makes it a Shift-drop; the floating label says so.
- Dropping on the table inserts at the gap shown. For files coming in from outside, the gap is SH x 2.2 wide (SH x 0.72 for a photo).
- Dropping elsewhere in the app window adds at the end.
- Releasing outside the window cancels.
- Clicking a demo button adds at the end.
- A photo is held for 3 s. It is drawn as one frame covering its width, and is selected after it lands.

## Moving

- A press turns into a drag after the pointer moves 5 px; a shorter movement is a click.
- Dragging a selected object moves every selected object. Dragging an unselected object selects it first.
- The dragged objects lift out and a floating label follows the pointer.
- The others slide aside (260 ms), and a dashed cyan gap shows where the drop will land. The gap is the dragged width, between 48 px and the larger of 220 px and SH x 2.4.
- Where it lands is worked out from each object's midpoint in reading order.
- While the pointer is over the gap, the gap stays put, so a reflow under the pointer can't make it jump back and forth.
- The drop always lands where the gap is shown.
- Drops land only between objects. Dropping on the middle of a group lands beside it, never inside.
- To put something inside a group: Ungroup, place it, Group again.
- The table scrolls by itself near its edges (36 px): top and bottom in Rows, left and right in the Ribbon.
- Esc cancels a drag.
- Releasing a drag of strips outside the table drops them at the last gap shown.
- After a move, the moved objects are selected. A move shows no message.
- Dropping back where they started changes nothing and adds no undo step.
- Dragging uses pointer events and its own hit-testing, not HTML5 drag and drop. Verified with real mouse input in Chromium, WebKit and Firefox.

## Remove

- Remove (the toolbar, the menu, Delete or Backspace) removes the selected objects and clears the selection. The message reads "Removed N objects".
- With nothing selected, Remove is unavailable in the toolbar and the menu, and Delete and Backspace do nothing.

## Findings: the app says what it found

- "Repeats a loop": the clip holds more than one pass of its loop, plus 0.05 s.
- A repeating strip has a loop bar along its top edge, inside the strip, over the passes that Remove loops (or Autojoin) would drop: one segment per repeated pass, with a 2 px gap at each pass start so the passes can be counted. The first pass, which is kept, has a 1 px hairline in the same colour, so it reads as the original of those. The picture under the bar is not shaded or dimmed: that footage is still in the video until a loop is removed.
- The bar is 4 to 7 px (SH x 0.035). Every strip's name label sits just below it, looping or not, so names line up.
- Each looping source clip has its own colour, assigned in file order from six, then they repeat: Aura red #ff4545, orange #ff9a1f, green #62f03c, mint #2cf2a6, azure #4d8dff, rose #ff5fb4; LosslessCut orange #f76b15, grass #46a758, indigo #3e63dd, pink #d6409f, purple #8e4ec6, lime #bdee63. None is a role colour of its look (Aura: yellow, cyan, magenta, violet; LosslessCut: selection yellow, skimmer red, Autojoin cyan).
- The strip's tooltip still says "Has a repeated loop" and how many times the pass plays, and that the bar marks the repeats.
- Cutting the loop down visibly shortens the strip.
- "Doesn't match the rest": a size or frame rate different from the most common one among the clips on the table.
- A strip that doesn't match has a badge at its bottom right (red in the LosslessCut look, magenta in Aura): a glyph of the output's frame with the clip's own shape inside it (it says "will be fitted with bars" without words), then "portrait" or "other camera", or the glyph alone when the strip is narrow. The badge scales with the strips (16 to 26 px tall, SH x 0.075). Its tooltip gives the sizes and says it will be re-encoded to fit.
- Every strip's tooltip states its name, its length, its group (size, joined by hand or by Autojoin), and any loop or mismatch in plain words.
- The summary line counts how many clips repeat a loop, how many don't match, and at how many joins the picture jumps.
- Joins to or from a photo are not counted: they are placed by hand, not found.
- The summary line shows "Remove loops" when any loops repeat. It cuts every repeat to one pass in place, including inside groups, keeps the selection, and reports "Cut the repeats out of N clips: each plays once".
- The summary line shows "Autojoin all" only when there are at least two clips, the picture jumps at one join or more, and Autojoin over the whole table would change something. It runs Autojoin on every object.
- With nothing to report, the line reads e.g. "12 clips: no repeated loops, everything matches, every join follows on."

## What you will get (output bar) and Export

- The output bar always shows:
  - "one video", its length, and the size and frame rate (the most common among the clips)
  - how many are copied untouched
  - how many are re-encoded; click for the reasons
  - how many loops were left out, and how many still repeat
- Copied untouched: a clip or piece that matches the rest and starts on a keyframe (every 2 s in the fake files).
- Re-encoded, with the reason given:
  - doesn't match: "portrait" or "other camera", made to match
  - starts between keyframes: a cut piece
  - every photo: a still, made into video
- Export shows a progress fill on the button (1.1 s, instant with reduced motion). It then reports the file name (first strip's name + "-edit.mp4"), length, copied and re-encoded counts, and "Mockup: no file was written".
- Export has no dialog and no options.
- Export, Cut and Preview are unavailable when the table is empty.

## Preview (called up, not permanent)

- Space or the Preview button opens it over the table. The table stays where it is underneath.
- Space or the Preview button plays the whole edit from the playhead (the marker), selection or not; from the start if the playhead is at the end. To watch a join: click just before it, press Space.
- Shift-Space plays the selected objects, from the start of the first to the end of the last one. With nothing selected it behaves like Space.
- Closing Preview gives keyboard focus back to where it was, so Space opens it again.
- It plays as soon as it opens.
- The playhead moves on the strips while it plays, and the table scrolls (down in Rows, sideways in the Ribbon) to keep it in view.
- The panel has the current strip's name, its place (e.g. "piece 3 of 12"), play/pause, a scrub bar over the range being played, and the time.
- Space, Esc, the close button or a click on the dimmed backdrop closes it.
- Left and Right arrows move 1 s within the range while it is open.
- While it is open, the single-key shortcuts (B, G, U, J, L, D, Delete, comma, period) do nothing; Cmd/Ctrl shortcuts still work.
- Closing stops playback; the playhead stays where it stopped.

## Undo and redo

- Every change to the list is exactly one undo step.
- Undo: Cmd or Ctrl-Z, the toolbar arrow, or the Undo button on the message after each change.
- Redo: Shift-Cmd-Z, Ctrl-Y, or the toolbar arrow.
- A new change after undo discards the redo steps.
- Undo restores the list exactly, plus the selection. The playhead is kept, pulled back if it falls past the end. Zoom and layout are not undo steps.
- The toolbar arrows' tooltips name the step they would undo or redo.
- Undo and redo show "Undid: <step>" or "Redid: <step>" for 4.2 s, with no Undo button.

## Messages

- A change that has a message shows it with an Undo button for 4.2 s. A move has no message. A refusal shows its reason for 2.6 s, with no Undo.

## Keyboard

- Space: Preview from the playhead, open or close. Shift-Space: Preview of the selection.
- B: Cut.
- G: Group. U: Ungroup. J: Autojoin.
- L: switch Rows / Ribbon.
- D: Design options.
- Cmd/Ctrl + and Cmd/Ctrl -: zoom. Cmd/Ctrl-0: Fit.
- Delete or Backspace: Remove.
- Esc does the first of these that applies:
  1. cancel a drag
  2. close Preview
  3. close the menu
  4. close Design options
  5. otherwise, all in that one press: close the "re-encoded" popover, clear the selection and go back from click-zoom
- Comma and period: one frame back or forward.
- With a strip focused:
  - Left and Right select the previous or next object and move the playhead to its start.
  - Enter selects the focused object and zooms to it, with the playhead at its start, or goes back if click-zoom is on.
  - Shift-F10 or the Menu key opens the right-click menu.
- Only one strip on the table is a tab stop; arrows move between strips.
- Shortcuts are ignored only while typing in a text field. A focused switch, radio button or slider does not swallow them (the slider keeps its own arrow keys). Space on a focused button presses that button.

## Right-click menu

- Right-click on an unselected strip selects it first. Right-click on empty table space opens the menu for the current selection.
- The menu offers Group, Autojoin, Ungroup, "Cut here" and Remove. Each says in a few words what it does, shows its key, and is greyed out when it can't apply.
- Up and Down arrows move through the menu; Esc closes it; focus starts on the first available entry.

## Empty and scale states

- The empty table shows "Drop files here" and a hint. The summary line explains that the table is the edit.
- With one strip, Fit makes it as large as the table allows, but no faster than SH x 1.0 px/s, so one short clip isn't stretched across several lines.
- 300 strips (in the How-it-works panel) lay out and draw in 8 to 17 ms, depending on the browser engine.
  - Rows: the smallest size, and the table scrolls. At 3456x2234 they fit at 71 px.
  - Ribbon: scrolls sideways.

## Performance

- Strips are drawn only where they are on screen (plus a 600 px margin). Strips far off screen have no DOM element.
- Pictures are drawn from frame tiles.
  - A tile is one frame at one height bucket (SH rounded to 16 px, at most 400 device px tall).
  - Tile times are rounded to a bucket (a power of two, a third of a tile's span), so zooming re-uses tiles.
  - The tile cache is capped at 90 M pixels, oldest dropped first.
- At most 40 new tiles are drawn per frame. Until a tile is ready, a recent tile of the same clip stands in, so nothing flashes black.
- Only strips whose visible part, size or window changed are redrawn.
- During playback only the Preview canvas and the playhead update.

## How it works layer (builders; off by default)

- A switch outside the app window turns it on and off. Off, the app shows nothing extra.
- On, above each strip: its kind (clip, piece or photo) and its id, or just the id when the strip is narrow.
- On, a coloured dot at each join: green, the picture follows on; amber, it jumps; grey, a join to or from a photo, placed by hand. (Aura: heading white, magenta, lavender.)
- On, the side panel shows:
  - a legend
  - the list as data: a tree with ids, kinds, file names and in/out points
  - the findings counts
  - the view: layout, zoom, px per second, SH, selection
  - a log of every operation as it ran, newest first
- The panel has loads for "1 strip" and "300 strips" (undoable).

## The page around the app

- One-line title: "LosslessCut: strips on a table" in the LosslessCut look; in Aura the BobCut wordmark ("Bob" in the heading white, "Cut" filled with the aura gradient) with a small placeholder mark, then ": strips on a table". A note that the clips are fake and nothing is encoded.
- "What is simulated" opens a short list:
  - pictures: drawn
  - loops, matches and order: written into the fake clips
  - preview: plays the drawings
  - export: writes nothing
- Each item says what the real app does instead, and links by name to the Design document, Spec sheet, Engineering findings and Methods. The links are relative placeholders.
- Six "What to try" steps, with demo buttons that work by click or by dragging onto the table.
- Footer: "Design: speckofthecosmos. Free to use however you like (CC0). If you build it, a design credit is appreciated." followed by the quiet "Design options" control.
- One file, no outside requests. It works opened from disk or served from a subpath. Lato (400 and 700, Latin subset, SIL Open Font License) is embedded in it as data, about 62 KB; the source files and licence are in `mockup-src/fonts/`.
- Remembered in localStorage (wrapped so private mode still works): look (`lcm-look`: `aura` or `losslesscut`), layout (`lcm-layout`), joins treatment (`lcm-joins`), continuity treatment (`lcm-cont`), spacing (`lcm-space`).

## What is simulated

- Fake files are windows onto two drawn scenes.
- What the fake clips state, where the real app measures or reads it from the files:
  - each clip's place in its scene, its loop length and pass count, its size and frame rate
  - keyframes every 2 s
- Join kinds, loop detection, mismatch and Autojoin order are computed from those stated facts. The real app gets them by comparing frames.
- Preview plays drawn frames. Export writes nothing.

## Choices not yet ruled on by the designer

- Default treatments: Joins = Rail, Lines continue = Return line. Each has two alternatives in Design options.
- Default layout: Rows. The Ribbon is one key (L) away and remembered.
- One zoom mechanism: clicking a strip zooms the whole table to it, and clicking off goes back. The rejected alternative: each strip opens to real size while the others stay small.
- Fit scale limits: SH 48 to 360 px (Ribbon up to 440 px); fit time scale between SH x 0.3 and SH x 1.0 px/s; click-zoom real time at SH x 0.667 px/s; maximum zoom one frame per tile.
- In Rows, zoom keeps strip height fixed; in the Ribbon, zoom also makes strips taller.
- Switching layout returns to Fit.
- Cutting inside a group keeps one group with a new seam, instead of splitting the group in two.
- Grouping a selection that includes a group nests it, instead of flattening it into one group.
- B cuts at the pointer when it is over a strip, and at the playhead otherwise.
- Drops land only between objects, never inside a group.
- Autojoin puts photos after the runs, leaves a lone clip that follows nothing loose, and orders scenes by most footage first.
- A "guess" is shown only next to an Autojoin group and only when both pictures are from the same scene.
- Undo restores the selection as well as the list; zoom and layout are not undone.
- A photo is held for 3 s.
- Join tolerance 0.12 s; minimum piece 0.1 s; cuts snap to 1/30 s.
- Colours in the LosslessCut look:
  - selection: yellow
  - skimmer: red
  - doesn't match: red badge
  - insertion gap: cyan
  - joined by hand: grey
  - joined by Autojoin: cyan
  - guess: cyan, dashed or dotted
- The Autojoin animation timing (520 ms slide, 22 ms stagger, joins appear from 560 ms).
- The skimmer's enlarged frame sits above the strip when there is room, otherwise below.
- Shift-Space with a non-contiguous selection plays from the first selected object to the last, including what lies between.
- Space between separate objects: default Close (6 px); Touching and Spaced are the alternatives.
- The hover frame hides over strips at least 126 px tall (the threshold is the builder's choice).
- After a drop, the new strips are not selected; a new photo is.
- The output file name is the first strip's name + "-edit.mp4".
- The document links are relative placeholders: docs/design.md, docs/spec.md, docs/findings.md, docs/methods.md.
- Aura's mapping: playhead and skimmer both yellow, told apart by the playhead's 2 px width, its triangle and the 6 px it stands above the strip; the skimmer has a dark 1 px keyline on each side so it holds on bright pictures.
- The selection outline went from 3 px yellow to 2 px cyan (yellow is time in Aura); a focused strip's ring is 1 px cyan, 8 px out, so it sits outside the selection outline instead of on it.
- The return line is the 60% violet hairline, so it doesn't read as one more join line.
- Buttons are cyan text with a 42% cyan hairline edge and no fill; Export is the same with a full cyan edge. The pressed Rows/Ribbon and Fit show a 13% cyan tint.
- "Everything matches" in the summary line is plain text, not green (green has no place in Aura).
- How-it-works join dots in Aura: follows on = heading white, jumps = magenta (it is a finding), placed by you = metadata lavender.
- The rainbow for an Autojoin run ends in yellow, the time colour; where the run ends next to the playhead the two yellows meet.
- The starfield density and brightness; the radar on the empty table; the "probes" hint; "Bob's your uncle." on export.
- The BobCut mark (Aura) is a placeholder for the designer to redraw: a cat with tufted ears, two eyes, a nose, and one diagonal cut. The film-frame sprockets of the reference idea were left out (they don't survive at 20 px).
- The wordmark: "Bob" in the heading white, "Cut" filled with the aura; ": strips on a table" in body weight.
- Look: Aura is the default and the only look besides LosslessCut.
- Loop bars: along the top edge inside the strip (where Final Cut's duplicate ranges and Avid's dupe-detection bars sit on a clip), not in the space above it, which holds the selection outline, the playhead's triangle, nested outlines and the How-it-works labels; one segment per repeated pass with 2 px gaps; a 1 px hairline over the kept first pass; 4 to 7 px tall.
- Loop colours: per source clip, in file order, six before they repeat (the demo has exactly six looping clips). In Aura, mint (#2cf2a6, hue 157) is the closest to cyan (186) and azure (#4d8dff) the closest to violet; in LosslessCut, lime (#bdee63) is the closest to selection yellow.
- Every strip's name label moved down by the loop bar's height (it was 4 px from the top), so labels line up whether or not a strip loops.
- Strip pictures at the clip's own shape (narrow tiles for portrait), rather than cropped to a landscape tile; the enlarged frame likewise.
- The "doesn't match" badge now leads with a shape glyph instead of the warning triangle, and scales with strip height. The summary line keeps the warning triangle.
