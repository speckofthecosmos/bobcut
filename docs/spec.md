# BobCut: spec sheet

Design: speckofthecosmos. Free to use however you like (CC0). If you build it, a design credit is appreciated.

How this was made: the design is by speckofthecosmos; the mockup, code, measurements and write-ups were produced with Claude under the designer's direction.

## How to read this

This document states how BobCut behaves, as rules a builder can implement and test without asking the designer anything. The reference behaviour is the mockup (a single web page with fake clips). The designer approved it as the reference: "the mockup is good enough. Won't be able to refine further until I use a working product". This spec is the mockup's behaviour stated as rules, plus the rules the mockup cannot show (files, export, persistence, what the engine must do), plus a list of what is undecided.

Measured engine facts behind the export and preview rules are in docs/findings.md. The methods behind them, with runnable examples, are in docs/methods.md.

Every rule has an id (for example CUT-3) and a status:

- **RULED**: the designer decided it. The rule carries a short quote ("Designer: ...") or a paraphrase of the designer's words.
- **APPROVED DEFAULT**: the approved mockup does it this way, and the designer did not rule on it separately. A builder may keep it. It is to be revisited once the designer uses a working product.
- **OPEN**: undecided. The rule says what the options are and what the mockup or the reference engine does today. Every OPEN rule is repeated as one line in "Open questions for the designer" at the end.

"Value" gives the number the mockup uses. SH means strip height in CSS pixels. "px/s" is pixels of strip width per second of video. "The reference engine" is the working engine code on the fork's `series` branch, described in docs/findings.md section 7.

## 1. The model

- **MOD-1.** The table holds one ordered list of items. That list, in order, is the output video. Nothing else defines the output. [RULED] Designer: "a single timeline, no overlaps no transitions".
- **MOD-2.** On screen the list reads left to right, line by line, like text. [APPROVED DEFAULT]
- **MOD-3.** An item is one of four kinds: clip, piece, photo, group. [RULED] Designer: "When a clip is brought in it's a single item. When it's cut, it becomes two items." Photos and groups come from the same description ("drop in a photo between them", "the clips are dropped as a group").
- **MOD-4.** A clip is a whole file: in point 0, out point the file's duration. [APPROVED DEFAULT]
- **MOD-5.** A piece is any other window onto one file (in point, out point), made by a cut or by cutting a loop down. A clip and a piece have the same data; the kind is derived from whether the window covers the whole file. [APPROVED DEFAULT]
- **MOD-6.** A photo is a still image held for a duration. Value: 3 s when it comes in. [APPROVED DEFAULT]
- **MOD-7.** A group is an ordered list of items joined into one object. It records who made it: by hand (Group) or by Autojoin. A group can hold groups. [RULED] Designer: "You can break them apart and put them back together if you need to change something".
- **MOD-8.** The length of a clip or piece is out minus in; of a photo, its duration; of a group, the sum of its items. [APPROVED DEFAULT]
- **MOD-9.** Every operation is a pure function: (list, arguments) gives a new list, a new selection, an undo label, a message and a log line, or a refusal with a reason. The only outside state an operation uses is a counter for new item ids. [APPROVED DEFAULT]
- **MOD-10.** No operation writes or changes a media file. Operations change only the list. Only Export writes a video. [APPROVED DEFAULT]
- **MOD-11.** Everything the app shows is derived from the list: each item's place on the output clock, the kind of every join, the findings (loops, mismatches, jumps), the output summary (what is copied, what is re-encoded and why), the output file name, and whether Autojoin would change anything. None of these is stored. [APPROVED DEFAULT]
- **MOD-12.** Invariants, after every operation and every undo or redo: the total length equals the sum of the leaf lengths; leaves sit end to end on the output clock with no gap and no overlap; no leaf has zero or negative length; every moment from 0 to the total maps to exactly one leaf; undo then redo returns the identical list; Ungroup after Group returns the identical list. The mockup checks these over about 2,000 random actions. [APPROVED DEFAULT]
- **MOD-13.** Selection, zoom and layout are view state, not part of the list. Selection is saved with each undo step; zoom and layout are not. [APPROVED DEFAULT]

## 2. The governing test and the standing principles

- **PRI-1. The governing test.** Every feature must be something you could do with strips of paper, scissors and tape. A cut makes one strip two; tape makes several one (a group); the row of strips is the film; every step is undone by cutting the tape. There is no merge dialog, no options panel and no separate join mode. [RULED] Designer: "like if you had pieces of paper and scissors. how you could rearrange and create a ribbon. You can tape them together cut them apart."
- **PRI-2. One surface.** The strips on the table are the items. The app shows no second representation of the sequence: no list beside the strips, no timeline bar, no overview strip. Moving, cutting and joining happen on the strips themselves. Reason: a second list beside the objects read as the only way to reorder, and made the objects feel inert. [RULED] Designer, on a reorder list beside the strips: "that's why there's a stupid second list to the upper left, that was for changing the order."
- **PRI-3. The strips are the clips' own pictures.** A strip shows frames from its own clip side by side, its width set by its length. No icon, row or symbol stands in for a clip. Reason: people recognise footage by its pictures. [RULED] Designer: "no symbolic representation of a clip. actual objects more like imovie" and "the objects do a best faith effort of showing the actual clip while fitting into the space."
- **PRI-4. Preview is called up, not permanent.** There is no permanent viewer. Preview opens on demand over the table and closes again. Reason: the work is arranging clips, and a permanent viewer takes the space and the attention. [RULED] Designer: "you call up, not the focus, you're not trying to be premiere light" and, after using it, "I can focus on the clips".
- **PRI-5. The app says what it found, unprompted, where the user already is, with the action beside the finding.** Detection (repeated loops, clips that don't match, joins where the picture jumps) runs when files come in. Findings show on the strips and in one summary line, and the action that deals with a finding sits next to it. Nothing useful hides behind an option inside a dialog. [RULED] Designer, on a loop option buried in a merge dialog: "you have to have some idea that there's even an option that's useful to you in there."
- **PRI-6. A guess is shown as a guess, never hidden.** Where the app is not confident that two clips follow on, it leaves them apart and marks the place as a guess; it never hides a guess inside a group. The same holds for any choice the app makes for the user (for example where the export goes): it says that it guessed. [RULED] Designer: "If there is no match, match the closest guess and split the group at that point. You might end up with three groups instead of one but nothing is hidden".
- **PRI-7. What you preview is what you get.** Before anything is exported the user can see what they will get: order, pictures, length, and what will be re-encoded. Preview shows the video as it will export, frame for frame. [RULED] Designer, on a merge dialog: "I can't even tell what I'm going to get at the end of the process from this."
- **PRI-8. Copy whatever can be copied.** The app stream-copies every part of the output it can and re-encodes only the parts that must change, and says which and why. [RULED] Designer: "It acts like a regular timeline editor but it cuts every bit of encoding it can."
- **PRI-9. The paper-and-tape picture is the model of behaviour, not a visual style.** No tape, paper texture, torn edges, folds or costume. Joins and line continuity are drawn flat (shape, spacing, line, colour). A quiet hint of the physical model is allowed where it helps something read. [RULED] Designer: "don't need skeumorphism" and "if you can keep some tasteful hints that's fine".
- **PRI-10. No separate merge step.** Joining files is not a utility of its own. Bringing files in, arranging them and pressing Export is the whole workflow. [RULED] Designer: "why is merge even a separate utility? There's already a workflow that people understand".

## 3. Behaviour rules

### 3.1 Layout

- **LAY-1.** Two layouts: Rows (strips laid left to right, wrapping onto the next line like words; scrolls down) and Ribbon (one continuous line; scrolls sideways). [APPROVED DEFAULT] The designer was "torn on vertical vs horizontal scroll"; the mockup offers both.
- **LAY-2.** The default layout is Rows. [APPROVED DEFAULT]
- **LAY-3.** A two-way control in the toolbar and the L key switch layout. The choice is remembered between sessions. [APPROVED DEFAULT]
- **LAY-4.** Switching layout returns to Fit and scrolls to the start. [APPROVED DEFAULT]
- **LAY-5.** In the Ribbon, the plain mouse wheel (vertical movement larger than horizontal) scrolls sideways. [APPROVED DEFAULT]
- **LAY-6.** In the Ribbon the line sits in the vertical middle of the table. [APPROVED DEFAULT]
- **LAY-7.** Separate objects sit a fixed distance apart. Value: 6 px ("Close"). The mockup's design options also offer 2 px ("Touching") and SH x 0.14, 10 to 28 px ("Spaced", the first design). [APPROVED DEFAULT] Reason for the small gap: the designer said of the wider gaps "Keep thinking theres a gap in the video".
- **LAY-8.** Strips inside a group sit 2 px apart, so the group reads as one object. [APPROVED DEFAULT]
- **LAY-9.** Outer corners of an object are rounded (4 px). Corners where two strips of a group meet are square. [APPROVED DEFAULT]
- **LAY-10.** In Rows, lines are SH x 0.3 apart, clamped to 30 to 64 px, plus 14 px above each line for labels. [APPROVED DEFAULT]
- **LAY-11.** In Rows, an object that does not fit the rest of a line moves whole to the next line. [APPROVED DEFAULT]
- **LAY-12.** An object wider than a whole line breaks across lines. The break has square corners on both sides. [APPROVED DEFAULT]
- **LAY-13.** A new line starts when fewer than 24 px are left on the current one. [APPROVED DEFAULT]
- **LAY-14.** A strip's width is its length times the time scale, but never less than SH x 0.72 for a loose strip, or SH x 0.5 for a strip inside a group. Proportional where space allows, readable where not. [APPROVED DEFAULT]
- **LAY-15.** Wrapped lines carry a visible sign that they are one continuous ribbon. Default treatment ("Return line"): a thin line runs through the middle of every line, seen in the gaps between strips; after the last strip of a line it turns down, runs back along the left gutter, and turns into the start of the next line. [RULED] that a hint is needed: Designer: "need some sort of visual hint that the lines are contiguous". The treatment is [APPROVED DEFAULT].
- **LAY-16.** The mockup's design options offer two other continuity treatments: "Margin marks" (a chevron after the last strip of a line and before the first strip of the next, plus the running time at each line start in the left margin) and "Cut edges" (the last strip of a line ends in a point and the first strip of the next starts with the matching notch, plus the running time at each line start). [APPROVED DEFAULT] as alternatives; the default is LAY-15.
- **LAY-17.** A strip split across a line break shows the same continuation treatment as a line end. [APPROVED DEFAULT]
- **LAY-18.** Groups carry no tab, label or tape. A group is shown by its join treatment (JN rules). [APPROVED DEFAULT]

### 3.2 Joins

- **JN-1.** Every place where one strip meets the next has a kind, derived from the list alone: **hand** (inside a group made by Group), **auto** (inside a group made by Autojoin), **guess** (between two separate objects, where an Autojoin group sits on at least one side and the two pictures look like the same recording but do not follow on: a place Autojoin left apart on purpose), **gap** (any other meeting of two objects). [APPROVED DEFAULT] The need to show a guess is [RULED] (PRI-6).
- **JN-2.** The three kinds hand, auto and guess are told apart at a glance. [RULED] Designer asked for "A more pleasing autojoin" indicator (paraphrase: the Autojoin join needs its own, better-looking mark).
- **JN-3.** Default treatment ("Rail"): a 2 px line under each group. Nested groups get their own rail 5 px lower per level. A guess is drawn as the Autojoin line continuing dashed across the gap. [APPROVED DEFAULT]
- **JN-4.** Alternatives in the mockup's design options: "Outline" (a 1.5 px rounded outline around each group, nested outlines 4 px further out per level; a guess is a dashed link across the gap at mid-height) and "Edge marks" (short marks above and below each seam; a guess is a dotted link). [APPROVED DEFAULT] as alternatives.
- **JN-5.** A guess that falls on a line break is marked on both sides of the break (22 px marks). [APPROVED DEFAULT]
- **JN-6.** Colours per look are in section 7. [APPROVED DEFAULT]

### 3.3 Fit and zoom

- **ZM-1.** There is a zoom. [RULED] Designer: "there needs to be a zoom." and "The whole timeline takes up 15% of my screen at this resolution."
- **ZM-2.** There is one zoom (seconds to pixels) for the whole table, and no per-strip size. [APPROVED DEFAULT]
- **ZM-3.** Fit is the default: the whole edit as large as the table allows, with strip height and time scale chosen together to fill the table's area. [RULED] Designer: "auto fit will likely make most people happy".
- **ZM-4.** Fit in Rows: the largest SH from 48 to 360 px at which everything fits the visible height at a time scale of at least SH x 0.3 px/s; the time scale then grows, up to SH x 1.0 px/s, to fill the lines it has. [APPROVED DEFAULT]
- **ZM-5.** Fit in the Ribbon: the largest SH, up to the table height (at most 440 px), at which everything fits the width in one line. Below 48 px SH stays 48 px and the time scale shrinks to fit. If even that cannot fit, SH is 48 px at SH x 0.3 px/s and the Ribbon scrolls. [APPROVED DEFAULT]
- **ZM-6.** If everything cannot fit even at the smallest size (for example 300 strips in Rows), Fit uses the smallest size and the table scrolls. [APPROVED DEFAULT]
- **ZM-7.** While in Fit, the fit is recalculated after every change to the list and on every resize. [APPROVED DEFAULT]
- **ZM-8.** Measured fit for the mockup's 12 demo clips in Rows: 116 px strips at a 1440x900 window, 228 px at 2560x1440, 358 px at 3456x2234, the table filled top to bottom with no scrollbar. [APPROVED DEFAULT] (a check value for a builder).
- **ZM-9.** Zoom runs from Fit up to one frame per picture tile. A picture tile is SH x 16/9 wide; at the top zoom there are 30 tiles per second. [APPROVED DEFAULT]
- **ZM-10.** In Rows, zooming makes strips longer at the same height. In the Ribbon, strips also grow taller as you zoom in (SH = time scale / 0.3), up to the table height. [APPROVED DEFAULT]
- **ZM-11.** Ways to zoom: pinch or Cmd/Ctrl-scroll about the pointer (Safari gesture events too); Cmd/Ctrl + and Cmd/Ctrl - (x1.6 per press) and the minus and plus buttons; a zoom slider (log scale); Fit, or Cmd/Ctrl-0. [APPROVED DEFAULT]
- **ZM-12.** Zooming about the pointer keeps the moment under the pointer in place: exactly in the Ribbon; on the same line in Rows (lines reflow, so its position along the line moves). [APPROVED DEFAULT]
- **ZM-13.** One continuous wheel or pinch gesture keeps the moment it started on under the pointer the whole way. A gesture ends after 300 ms without wheel events or a pointer move over 4 px. [APPROVED DEFAULT]
- **ZM-14.** Keyboard and button zoom keep the playhead in place if it is on screen, otherwise the middle of the view. [APPROVED DEFAULT]
- **ZM-15.** Selecting an object brings it to a size for cutting; clicking off returns to all the clips together. [RULED] Designer: "Select an object to expand it to real size and time to do cuts. click off to see all the clips together in a row."
- **ZM-16.** The mechanism is whole-table zoom: a plain click on a strip zooms the whole table to it, about the clicked point. The target time scale is the larger of "real time" (SH x 0.667 px/s) and the object at 80% of the line width, capped at the top zoom. If the current zoom is already within 5% of that, the zoom does not change. The rejected alternative: each strip opens to real size while the others stay small. [APPROVED DEFAULT]
- **ZM-17.** Clicking the empty table, or pressing Esc, returns to the zoom held before the click. If that was Fit, it returns to Fit as it is now. [APPROVED DEFAULT]
- **ZM-18.** Any manual zoom ends click-zoom; clicking off then only clears the selection. [APPROVED DEFAULT]
- **ZM-19.** Click-zoom and Fit animate over 280 ms (ease in-out) and can be interrupted. Wheel, pinch and slider zoom are immediate. With reduced motion every zoom is immediate. [APPROVED DEFAULT]
- **ZM-20.** Zoom is view state and never an undo step. [APPROVED DEFAULT]

### 3.4 Selection

- **SEL-1.** A plain click on a strip selects that one object, moves the playhead to the clicked moment, and zooms to it (ZM-16). [APPROVED DEFAULT]
- **SEL-2.** Shift-click selects the range from the last plain-clicked object to this one. With no earlier click it selects that object alone. [RULED] Designer: "you shift click or box select with mouse".
- **SEL-3.** Cmd or Ctrl-click adds or removes one object. Shift and Cmd together add the range to the selection. Neither Shift-click nor Cmd-click changes zoom. [APPROVED DEFAULT]
- **SEL-4.** Dragging from empty table space draws a selection box once the pointer has moved 4 px. Every object it touches is selected. Holding Shift or Cmd adds to the current selection. [RULED] (box select, same quote as SEL-2); the details are [APPROVED DEFAULT].
- **SEL-5.** A click on empty table space clears the selection and returns from click-zoom. [APPROVED DEFAULT]
- **SEL-6.** Cmd or Ctrl-A selects every object. [APPROVED DEFAULT]
- **SEL-7.** Clicking any strip inside a group selects the whole group. Only top-level objects are selected, moved or removed. [APPROVED DEFAULT]
- **SEL-8.** A selected object has an outline (values per look in section 7). An object that wraps keeps its outline open where it continues. [APPROVED DEFAULT]
- **SEL-9.** The selection is saved with every undo step; undo brings it back. [APPROVED DEFAULT]

### 3.5 Skimming and the playhead

- **SKM-1.** Moving the pointer over a strip shows a 1 px skimmer line at that moment. [APPROVED DEFAULT]
- **SKM-2.** Over a strip shorter than 126 px, an enlarged frame of that moment appears above the strip, or below it when there is no room above. Value: 224 x 126 px for the output's shape; for other shapes 126 px on the short side (4:3 is 168 x 126, portrait is 126 x 224). [APPROVED DEFAULT]
- **SKM-3.** Over a strip at least as tall as the enlarged frame (126 px), the enlarged frame does not appear; the skimmer line alone shows, because the strip itself is the picture. [RULED] Designer (paraphrase): the hover frame should disappear when the strip itself is bigger than it. The threshold (strip height at least the frame's height) is [APPROVED DEFAULT].
- **SKM-4.** The enlarged frame has a caption: the file name, then the time within the strip and the strip's length (for example "0:02.40 of 0:05.00"). [APPROVED DEFAULT]
- **SKM-5.** Skimming never moves the playhead. [APPROVED DEFAULT]
- **SKM-6.** The skimmer and the enlarged frame hide when the pointer leaves the table, when the table scrolls, while a drag or box selection is in progress, and while Preview is open. [APPROVED DEFAULT]
- **SKM-7.** The playhead (also called the marker) is a 2 px line on the strips with a small triangle on top, standing 6 px above the strip. It is where Preview starts and where the Cut button cuts. [APPROVED DEFAULT]
- **SKM-8.** A plain click on a strip moves the playhead to the clicked moment. [APPROVED DEFAULT]
- **SKM-9.** Comma steps the playhead one frame (1/30 s) back, period one frame forward, within 0 and the total length. [APPROVED DEFAULT]
- **SKM-10.** Left and Right arrows move the playhead 1 s when no strip has keyboard focus. [APPROVED DEFAULT]
- **SKM-11.** At a line break the playhead is drawn at the start of the next line. [APPROVED DEFAULT]
- **SKM-12.** After any change to the list the playhead stays at its time, pulled back to the end if the edit became shorter. [APPROVED DEFAULT]

### 3.6 Cut

- **CUT-1.** A cut makes one strip two. [RULED] Designer: "When it's cut, it becomes two items."
- **CUT-2.** B cuts at the skimmer when the pointer is over a strip, and otherwise at the playhead. [APPROVED DEFAULT]
- **CUT-3.** The Cut button cuts at the playhead. [APPROVED DEFAULT]
- **CUT-4.** "Cut here" in the right-click menu cuts at the right-clicked moment. It is unavailable when the menu was opened from the keyboard or from empty table space. [APPROVED DEFAULT]
- **CUT-5.** A cut point snaps to whole frames of the output (1/30 s), measured in the source file's time. [APPROVED DEFAULT]
- **CUT-6.** No cut within 0.1 s of a strip's edge. The app refuses it with: "Too close to the edge of the strip: a piece must be at least 0.1 s". With no strip at that moment it refuses with "Nothing to cut here". [APPROVED DEFAULT]
- **CUT-7.** A loose strip becomes two objects, with the normal gap between them, and both halves are selected. [APPROVED DEFAULT]
- **CUT-8.** A cut inside a group leaves both pieces in the group, as a new seam of the group's kind, and the (top-level) group stays selected. The rejected alternative: split the group in two. [APPROVED DEFAULT]
- **CUT-9.** A photo can be cut: its hold time splits into two photos, each rounded to whole frames. [APPROVED DEFAULT]
- **CUT-10.** After a cut the playhead moves to the cut moment. [APPROVED DEFAULT]
- **CUT-11.** The message reads "Cut <file name> in two". [APPROVED DEFAULT]
- **CUT-12.** In the Aura look a cut also shows three claw cuts through the strip at the cut point for about 0.5 s, none with reduced motion (section 7). [APPROVED DEFAULT]

### 3.7 Group and Ungroup

- **GRP-1.** Group joins the selected objects as they are, with no processing (taping). The user selects them (SEL-2, SEL-4) and chooses Group from the right-click menu, the toolbar, or the G key. [RULED] Designer: "you shift click or box select with mouse and right click group (or the hover menu when you have multiple things selected, whatever)". The mockup uses a toolbar instead of a hover menu: [APPROVED DEFAULT].
- **GRP-2.** Group needs two or more selected objects. With fewer the app refuses: "Select two or more strips to group". [APPROVED DEFAULT]
- **GRP-3.** Group joins the selected objects in list order (even when the selection has gaps) and puts the new group where the first of them was. [APPROVED DEFAULT]
- **GRP-4.** A selected group is kept as a group inside the new one (nested), so Ungroup undoes exactly that step. The rejected alternative: flatten into one group. [APPROVED DEFAULT]
- **GRP-5.** After Group the new group is selected. Message: "Grouped N together". [APPROVED DEFAULT]
- **GRP-6.** Ungroup breaks a group: its items return to the list in its place, as loose objects. [RULED] Designer: "If it's not what you want you break the group and all the clips join the rest."
- **GRP-7.** Ungroup removes one layer. Groups that were inside stay grouped. [APPROVED DEFAULT]
- **GRP-8.** After Ungroup the loose items are selected. Message: "Ungrouped: N pieces loose". [APPROVED DEFAULT]
- **GRP-9.** Ungroup with no group selected is refused: "Select a group to ungroup". [APPROVED DEFAULT]
- **GRP-10.** Nothing can be placed inside an existing group directly. To add to a group: Ungroup, place it, Group again. [APPROVED DEFAULT]

### 3.8 Autojoin

- **AJN-1.** Autojoin runs the join logic on a selection: order by picture, cut out repeated loops, join what follows on. It is on the right-click menu, the toolbar and the J key, and "Autojoin all" in the summary line runs it on everything. [RULED] Designer: "you can also run the join logic on a selected bunch of clips" ... "say autojoin."
- **AJN-2.** Autojoin needs two or more clips or pieces among the selected objects, counting what is inside groups. Otherwise it is refused: "Autojoin needs two or more clips". [APPROVED DEFAULT]
- **AJN-3.** Every clip that repeats a loop is cut to one pass. The start stays put and only the tail is dropped, so a whole clip that starts on its own first frame is still copied untouched. [RULED] that loops are removed ("de looped", Designer, in the description of Shift-drop) and that the result is one piece, not two segments (Designer: "treat them as already joined"). Tail-only removal is [APPROVED DEFAULT].
- **AJN-4.** Clips are put in one best-guess order by matching their pictures: the end of one clip against the start of the next. [RULED] Designer: "You break them all down into slices, match the slices and then match the frames." and "but it's in a best guess order as well". How the reference engine does this, and how the mockup simulates it, differ (DIFF-1, DIFF-2).
- **AJN-5.** Neighbours are joined (taped into one group) only where the picture follows on with confidence. [RULED] (same quotes as PRI-6 and AJN-4).
- **AJN-6.** Where the picture does not follow on, a new object starts, with a gap, so a guess is never hidden inside a group. That place shows as a guess (JN-1). Autojoin can therefore give several groups. [RULED] Designer: "You might end up with three groups instead of one but nothing is hidden".
- **AJN-7.** A single clip that follows nothing stays loose, not a group of one. [APPROVED DEFAULT]
- **AJN-8.** Photos cannot be placed by picture: they go after the runs, keeping their order. [APPROVED DEFAULT]
- **AJN-9.** The result replaces the selection at the place of the first selected object. [APPROVED DEFAULT]
- **AJN-10.** If the result would be the same as what is there, Autojoin is refused: "Already in picture order: nothing to change". [APPROVED DEFAULT]
- **AJN-11.** After Autojoin the resulting objects are selected. [APPROVED DEFAULT]
- **AJN-12.** The message says how many clips were ordered, how many joined runs, how many loose clips, the photos, and how many loops were cut out. Form: "Autojoined 12 clips in picture order: 2 joined runs, 1 clip that doesn't follow on, left loose. 6 loops cut out." [APPROVED DEFAULT]
- **AJN-13.** Autojoin is the one choreographed animation: strips slide into their new order (520 ms each, starting 22 ms apart in output order), then the join marks fade in from 560 ms. In the Aura look an Autojoin run's join line draws in along the run (420 ms) after the strips have slid. None of this runs with reduced motion. [APPROVED DEFAULT]

### 3.9 Bringing things in

- **IN-1.** Dropping files puts them on the table as separate strips sorted by name. [RULED] Designer: "auto sort by name into any number of items you can cut or drag around".
- **IN-2.** Name sort uses natural number order (clip 2 before clip 10) and ignores case. [APPROVED DEFAULT]
- **IN-3.** Dropped strips are not selected. Message: "Added N strips, sorted by name". [APPROVED DEFAULT]
- **IN-4.** Shift-drop is a drop followed by Autojoin on the dropped files: they arrive ordered, de-looped and joined, possibly as several groups and loose clips. [RULED] Designer: "If you say, shift drop, the clips are dropped as a group and automatically ordered, de looped and any other processing that makes people's lives easier."
- **IN-5.** Holding Shift while dragging files in makes it a Shift-drop. The floating label under the pointer says which ("separate strips" or "Shift: in picture order, joined"). [APPROVED DEFAULT]
- **IN-6.** A Shift-drop first lays the files out as a plain drop would, then plays the Autojoin animation (AJN-13). [APPROVED DEFAULT]
- **IN-7.** Dropping on the table inserts at the gap shown under the pointer (MOV-4). Dropping elsewhere in the app window adds at the end. Releasing outside the window cancels. [APPROVED DEFAULT]
- **IN-8.** A photo comes in held for 3 s, is drawn as one picture covering the strip's width, and is selected after it lands. [APPROVED DEFAULT] A photo between groups serves as a transition card. [RULED] Designer: "Now you can drop in a photo between them as a transition."
- **IN-9.** Whether dropping a folder brings in its clips, whether there is an Add Files command besides drop, and what the app says about a file it cannot read are not decided. The mockup has drops only (demo buttons stand in for the file manager). [OPEN]

### 3.10 Moving and removing

- **MOV-1.** A press on a strip turns into a drag after the pointer moves 5 px; a shorter movement is a click. [APPROVED DEFAULT]
- **MOV-2.** Dragging a selected object moves every selected object. Dragging an unselected object selects it alone first. [APPROVED DEFAULT]
- **MOV-3.** The dragged objects lift out of the table and a floating label (a picture and the name, or "N pieces") follows the pointer. [APPROVED DEFAULT]
- **MOV-4.** The other objects slide aside (260 ms) and a dashed insertion gap shows where the drop will land. The gap is the dragged width, between 48 px and the larger of 220 px and SH x 2.4. For files coming in from outside, the gap is SH x 2.2 wide (SH x 0.72 for a photo). [APPROVED DEFAULT]
- **MOV-5.** Where it lands is worked out from each object's midpoint (of its first 400 px) in reading order. [APPROVED DEFAULT]
- **MOV-6.** While the pointer is over the insertion gap, the gap stays put, so a reflow under the pointer cannot make it jump back and forth. [APPROVED DEFAULT]
- **MOV-7.** The drop always lands where the gap is shown. [APPROVED DEFAULT]
- **MOV-8.** Drops land only between top-level objects. Dropping on the middle of a group lands beside it, never inside. [APPROVED DEFAULT]
- **MOV-9.** The table scrolls by itself when the pointer is within 36 px of its edge: top and bottom in Rows, left and right in the Ribbon. [APPROVED DEFAULT]
- **MOV-10.** Esc cancels a drag. Releasing a drag of strips outside the table drops them at the last gap shown. [APPROVED DEFAULT]
- **MOV-11.** After a move the moved objects are selected. A move shows no message. [APPROVED DEFAULT]
- **MOV-12.** Dropping back where they started changes nothing and adds no undo step. [APPROVED DEFAULT]
- **MOV-13.** Dragging uses pointer events and the app's own hit-testing, not HTML5 drag and drop, which behaves differently across browser engines. The mockup is verified with real mouse input in Chromium, WebKit and Firefox. [APPROVED DEFAULT]
- **MOV-14.** Remove (toolbar, right-click menu, Delete or Backspace) removes the selected objects and clears the selection. Message: "Removed N objects". With nothing selected the toolbar and menu entries are unavailable and the keys do nothing. [APPROVED DEFAULT]

### 3.11 Findings

- **FND-1.** Findings are worked out from the files when they come in, and kept current after every change, with nothing for the user to switch on. [RULED] (PRI-5).
- **FND-2.** Three findings: a clip repeats a loop (LOOP rules); a clip does not match the rest (SHP rules); a join where the picture jumps. [APPROVED DEFAULT]
- **FND-3.** "Doesn't match the rest" means a size or frame rate different from the most common one among the clips on the table. (What a real engine compares: DIFF-5.) [APPROVED DEFAULT]
- **FND-4.** A join where the picture jumps is a place between two consecutive clips or pieces, in output order, where the picture does not follow on. Joins to or from a photo are not counted: they are placed by hand, not found. [APPROVED DEFAULT]
- **FND-5.** Every strip's tooltip states its name, its length, its group (size, joined by hand or by Autojoin, the group's length), and any loop or mismatch in plain words. [APPROVED DEFAULT]
- **FND-6.** One summary line above the output bar counts the findings, for example "6 of 12 clips have a repeated loop · 2 don't match the rest · the picture jumps at 4 of 11 joins". The loop count carries a loop icon and the mismatch count a warning triangle. [APPROVED DEFAULT]
- **FND-7.** The summary line shows "Remove loops" when any clip repeats a loop. It cuts every repeat to one pass in place, inside groups too, keeps the selection, and reports "Cut the repeats out of N clips: each plays once". [RULED] that the action sits beside the finding (PRI-5); the details are [APPROVED DEFAULT].
- **FND-8.** The summary line shows "Autojoin all" when there are at least two clips, at least one join where the picture jumps, and Autojoin over the whole table would change something. It runs Autojoin on every object. [APPROVED DEFAULT]
- **FND-9.** With nothing to report the line reads, for example, "12 clips: no repeated loops, everything matches, every join follows on." (the last part only when there is at least one join). [APPROVED DEFAULT]

### 3.12 Loops

- **LOOP-1.** A clip "repeats a loop" when it holds more than one pass of its loop. Value in the mockup: longer than one pass plus 0.05 s. (A real engine's thresholds: DIFF-4.) [APPROVED DEFAULT]
- **LOOP-2.** A repeating strip carries a bar over the passes that Remove loops (or Autojoin) would drop. [RULED] Designer: "Let's do the bar above that's what came to mind first." Reason: a shaded stretch did not say whether the footage was still in the video; the designer asked "these repeat fields. Are they warnings, left out parts?"
- **LOOP-3.** Each looping clip has its own colour. [RULED] Designer: "New color for new loop".
- **LOOP-4.** The bar sits along the top edge inside the strip, not in the space above it, because the space above holds the selection outline, the playhead's triangle, nested outlines and labels. The designer said "the bar above". [OPEN] Options: inside along the top edge (the approved mockup) or above the strip.
- **LOOP-5.** The bar has one segment per repeated pass, with a 2 px gap at each pass start so the passes can be counted. The first pass, which is kept, has a 1 px hairline in the same colour. [APPROVED DEFAULT]
- **LOOP-6.** The bar is SH x 0.035 tall, clamped to 4 to 7 px. Every strip's name label sits below the bar line, looping or not, so labels line up. [APPROVED DEFAULT]
- **LOOP-7.** The picture under the bar is not shaded or dimmed: that footage is still in the video until a loop is removed. [APPROVED DEFAULT]
- **LOOP-8.** Loop colours are assigned per source clip, in file order, from six, then they repeat. None is a role colour of its look. Values per look in section 7. [APPROVED DEFAULT]
- **LOOP-9.** The tooltip says the clip has a repeated loop, how long one pass is and how many times it plays, that the bar marks the repeats, and that Autojoin or Remove loops cuts them out. [APPROVED DEFAULT]
- **LOOP-10.** Removing a loop keeps the first pass (in point unchanged, out point at the end of the first pass), and the strip visibly shortens. [APPROVED DEFAULT]

### 3.13 Clips of another shape

- **SHP-1.** A strip never shows black side bars. Each picture tile is the clip's own frame at the clip's own shape: a portrait clip's tiles are narrow (9:16), a 4:3 clip's a little narrower than 16:9. Nothing is cropped and nothing is padded. [RULED] Designer, on black bars in the strips: "maybe not show them in the strip view? only in preview?" Reason: the bars could not be told apart from the gaps and the black ground.
- **SHP-2.** A strip's width still comes from its length and the time scale; only what is drawn inside changes. [APPROVED DEFAULT]
- **SHP-3.** The enlarged skimming frame also takes the clip's shape (SKM-2). [APPROVED DEFAULT]
- **SHP-4.** Preview shows the bars, because it shows the video as it will export. [RULED] (same quote as SHP-1, and PRI-7).
- **SHP-5.** A strip of another shape carries an indicator that it is a different shape. [RULED] Designer: "some sort of indicator though."
- **SHP-6.** The indicator is the "doesn't match" badge, one indicator not two: at the strip's bottom right, a glyph of the output frame with the clip's own shape inside it (it says "will be fitted with bars" without words), then "portrait" or "other camera", or the glyph alone when the strip is 96 px wide or less. The badge scales with the strips: SH x 0.075, clamped to 16 to 26 px. [APPROVED DEFAULT]
- **SHP-7.** The badge's tooltip gives the sizes and says the clip will be re-encoded to fit, for example "Portrait (1080x1920). Most clips are 1920x1080. It will be re-encoded to fit." [APPROVED DEFAULT]

### 3.14 Preview

- **PRV-1.** Space or the Preview button opens Preview over the table. The table stays where it is underneath, dimmed. There is no permanent viewer. [RULED] (PRI-4).
- **PRV-2.** Space and the Preview button play the whole edit from the playhead (the marker), whether or not anything is selected; from the start if the playhead is at the end. To watch a join: click before it, press Space. [RULED] Designer: "I'd play it to see the actual transition."
- **PRV-3.** Shift-Space plays the selected objects, from the start of the first to the end of the last one, including anything between them in a scattered selection. With nothing selected it behaves like Space. [APPROVED DEFAULT]
- **PRV-4.** Preview plays as soon as it opens. [APPROVED DEFAULT]
- **PRV-5.** While it plays, the playhead moves on the strips, and the table scrolls (down in Rows, sideways in the Ribbon) to keep it in view. [APPROVED DEFAULT]
- **PRV-6.** The panel shows the current strip's name and its place (for example "shot_02.mp4 · piece 3 of 12", where an item inside a group is numbered like "2.3"), play/pause, a scrub bar over the range being played, and the time within that range ("0:04.20 / 0:31.00"). [APPROVED DEFAULT]
- **PRV-7.** Play at the end of the range starts again from the range's start. [APPROVED DEFAULT]
- **PRV-8.** Left and Right arrows move 1 s within the range while Preview is open. [APPROVED DEFAULT]
- **PRV-9.** Space, Esc, the close button or a click on the dimmed backdrop closes Preview. Closing stops playback; the playhead stays where it stopped. [APPROVED DEFAULT]
- **PRV-10.** Closing Preview gives keyboard focus back to where it was, so the next Space opens it again. [APPROVED DEFAULT]
- **PRV-11.** While Preview is open, the single-key shortcuts (B, G, U, J, L, D, Delete, comma, period) do nothing. Cmd/Ctrl shortcuts still work. [APPROVED DEFAULT]
- **PRV-12.** Preview shows each frame exactly as Export will write it: same order, same frames, same fitting of other shapes, same photos. (Engine requirement: ENG-5.) [RULED] (PRI-7).

### 3.15 Undo and messages

- **UND-1.** Every change to the list is exactly one undo step. [APPROVED DEFAULT]
- **UND-2.** Undo: Cmd or Ctrl-Z, the toolbar arrow, or the Undo button on the message after each change. Redo: Shift-Cmd-Z, Ctrl-Y, or the toolbar arrow. [APPROVED DEFAULT]
- **UND-3.** A new change after an undo discards the redo steps. [APPROVED DEFAULT]
- **UND-4.** Undo restores the list exactly, plus the selection. The playhead keeps its time, pulled back if it falls past the end. Zoom and layout are not undo steps. [APPROVED DEFAULT]
- **UND-5.** The toolbar arrows' tooltips name the step they would undo or redo ("Undo: Cut shot_02.mp4"). [APPROVED DEFAULT]
- **UND-6.** A change that has a message shows it with an Undo button for 4.2 s. A refusal shows its reason for 2.6 s with no Undo button. Undo and redo show "Undid: <step>" or "Redid: <step>" for 4.2 s with no Undo button. [APPROVED DEFAULT]

### 3.16 Keyboard

- **KEY-1.** Space: open or close Preview from the playhead. Shift-Space: Preview of the selection. [RULED] for Space (PRV-2); [APPROVED DEFAULT] for Shift-Space.
- **KEY-2.** B: Cut. G: Group. U: Ungroup. J: Autojoin. L: switch Rows and Ribbon. Delete or Backspace: Remove. [APPROVED DEFAULT]
- **KEY-3.** Cmd/Ctrl + and Cmd/Ctrl -: zoom. Cmd/Ctrl-0: Fit. Cmd/Ctrl-A: select all. Cmd/Ctrl-Z, Shift-Cmd-Z, Ctrl-Y: undo and redo. [APPROVED DEFAULT]
- **KEY-4.** Comma and period: one frame back or forward. Left and Right with no strip focused: playhead 1 s. [APPROVED DEFAULT]
- **KEY-5.** Esc does the first of these that applies: cancel a drag; close Preview; close the right-click menu; close the design options panel (mockup only); otherwise close the "re-encoded" popover, clear the selection and return from click-zoom, all in that one press. [APPROVED DEFAULT]
- **KEY-6.** With a strip focused: Left and Right select the previous or next object and move the playhead to its start; Enter selects the focused object and zooms to it (playhead to its start), or returns from click-zoom if it is on; Shift-F10 or the Menu key opens the right-click menu. [APPROVED DEFAULT]
- **KEY-7.** Only one strip on the table is a tab stop (the first selected object, else the first object); arrows move between strips. [APPROVED DEFAULT]
- **KEY-8.** Shortcuts are ignored only while typing in a text field. A focused switch, radio button or slider does not swallow them (a slider keeps its own arrow keys). Space on a focused button presses that button. [APPROVED DEFAULT]

### 3.17 Menus and the toolbar

- **MENU-1.** Right-click on an unselected strip selects it first. Right-click on empty table space opens the menu for the current selection. [APPROVED DEFAULT]
- **MENU-2.** The menu offers Group, Autojoin, Ungroup, then Cut here and Remove. Each entry says in a few words what it does ("Join them as they are", "Order by picture, cut out loops, join", "Separate them again"), shows its key, and is unavailable (greyed) when it cannot apply. [APPROVED DEFAULT]
- **MENU-3.** Up and Down arrows move through the menu; Esc closes it; focus starts on the first available entry. [APPROVED DEFAULT]
- **MENU-4.** The toolbar holds: undo and redo arrows, Cut, Group, Autojoin, Ungroup, Remove, Preview (with its key), the count of selected objects ("3 selected"), the Rows/Ribbon control, and the zoom controls (minus, slider, plus, Fit). Entries that cannot apply are unavailable. [APPROVED DEFAULT]

### 3.18 The output bar and Export

- **EXP-1.** A thin bar under the table always says what the export will be: "What you will get: one video", its length, and the size and frame rate (the reference format); how many parts are copied untouched; how many are re-encoded (a button that opens the reasons) or "nothing re-encoded"; how many loops were left out; how many clips still repeat a loop. [RULED] (PRI-7). Wording is [APPROVED DEFAULT].
- **EXP-2.** A part is copied untouched when it matches the rest and starts on a keyframe. (What a real engine can copy: DIFF-3, ENG-2.) [APPROVED DEFAULT]
- **EXP-3.** A part is re-encoded, with the reason given, when it does not match ("portrait" or "other camera", made to match), when it starts between keyframes (a cut piece), or when it is a photo (a still, made into N s of video). [APPROVED DEFAULT]
- **EXP-4.** Export is one button. It has no dialog and no options. [RULED] Designer, on the merge dialog: "This merge process is some kind of awful" and "why is merge even a separate utility?"
- **EXP-5.** While exporting, the Export button shows progress (in the mockup it runs 1.1 s, instant with reduced motion: a fill in the LosslessCut look, a 2 px line in Aura) and cannot be pressed again. [APPROVED DEFAULT]
- **EXP-6.** When done, the app reports the file name, the length, and the copied and re-encoded counts in a message. [APPROVED DEFAULT]
- **EXP-7.** Export is unavailable when the table is empty. So are Cut and Preview. [APPROVED DEFAULT]
- **EXP-8.** Where the file goes and what it is called: section 4.

### 3.19 Empty and scale states

- **EMP-1.** The empty table shows "Drop files here" and a short hint on how to bring files in. [APPROVED DEFAULT]
- **EMP-2.** With an empty table, the summary line explains the model: "The table is the edit: the strips, read in order, are the video you export." The output bar reads "What you will get: nothing yet." [APPROVED DEFAULT]
- **EMP-3.** With one strip, Fit makes it as large as the table allows but no faster than SH x 1.0 px/s, so one short clip is not stretched across several lines. [APPROVED DEFAULT]
- **EMP-4.** 300 strips lay out and draw in 8 to 17 ms in the mockup, depending on the browser engine. In Rows they take the smallest size and the table scrolls (at a 3456x2234 window they fit at 71 px). In the Ribbon they scroll sideways. [APPROVED DEFAULT]
- **EMP-5.** Strips are drawn only where they are on screen, plus a 600 px margin. Strips far off screen have no element. [APPROVED DEFAULT]
- **EMP-6.** Pictures are drawn from frame tiles. A tile is one frame at one height bucket (SH rounded to 16 px, at most 400 device pixels tall). Tile times are rounded to a bucket (a power of two, a third of a tile's span) so zooming reuses tiles. The tile cache is capped at 90 million pixels, oldest dropped first. [APPROVED DEFAULT]
- **EMP-7.** At most 40 new tiles are drawn per display frame. Until a tile is ready, a recent tile of the same clip stands in, so nothing flashes black. [APPROVED DEFAULT]
- **EMP-8.** Only strips whose visible part, size or window changed are redrawn. During playback only the Preview picture and the playhead update. [APPROVED DEFAULT]

## 4. Files, export and persistence (what the mockup cannot show)

- **FILE-1.** The app keeps no project library and no project that persists until the user hunts it down. Reason: the designer's criticism of iMovie, "you have to have a whole project that lives forever until you hunt it down and delete it." [RULED]
- **FILE-2.** Keeping an edit after the window closes is a setting. [RULED] Designer: "it should be a setting."
- **FILE-3.** Which way the keep-the-edit setting defaults (on or off) is not decided. [OPEN]
- **FILE-4.** A kept edit lives with the clips, as a small file in the clips' folder, never in a central library or an application-support folder. One folder's edit never mixes with another's, and there is no shared store where names collide. [RULED] Designer: "if it is stored, stored with the clips. No cross contamination of projects and filenames".
- **FILE-5.** Which folder a kept edit goes in when the clips come from several folders, what it is named, and how it is reopened (opening the edit file, or dropping the same clips) are not decided. The reference engine writes the edit as a list file beside the first clip, with the edit stored as JSON inside it. [OPEN]
- **FILE-6.** By default the exported video goes to the folder the clips came from. Reason: the user already has that folder open in the file manager, and the result should appear where they are looking. [RULED] Designer: "I have that finder window open and since finder is such a pain to navigate, I don't want to go somewhere else to find the file".
- **FILE-7.** With clips from several folders, the export goes to the folder that holds the most clips, and the app says this was a guess (PRI-6). The user can send it somewhere else. [RULED] Designer (paraphrase): several folders picks the one with the most clips; quote: "It's a guess. you can always navigate it somewhere else."
- **FILE-8.** A tie between folders holding equally many clips is not decided. [OPEN]
- **FILE-9.** Where exports go is also a setting. [RULED] Designer: "Also a setting to change."
- **FILE-10.** Export has no dialog (EXP-4). Choosing another place for one export happens without a dialog before the export; the exact control (for example a folder named in the output bar that can be changed) is not decided. [OPEN]
- **FILE-11.** The output file name is the first strip's name without its extension, plus "-edit.mp4" (for example "shot_01-edit.mp4"). [APPROVED DEFAULT]
- **FILE-12.** What happens when a file of that name already exists (a number added, overwrite, or a message) is not decided. [OPEN]
- **FILE-13.** Whether the export message also offers to show the file in the file manager is not decided. [OPEN]
- **FILE-14.** Where working files live (re-encoded pieces, preview caches) is not decided. The reference engine caches re-encoded pieces in a temporary folder, keyed by what they were made from, and its older preview path leaves a stand-in file beside the edit's list file. [OPEN]

## 5. What the engine must do

- **ENG-1.** Audio is encoded once, as one continuous track across all joins, while video is copied where it matches. Reason: copied AAC drifts at every join in players that play every sample: +1,192 ms after 40 clips by ffmpeg's sample count, +1.09 s in Chromium, +64 ms per join in AVFoundation with Apple AAC (docs/findings.md 2.5). [RULED] Designer: "yea audio encodes make sense. sync issues can be maddening".
- **ENG-2.** Matching clips are stream-copied byte for byte; only the parts that do not match are re-encoded, to the reference format's exact parameters, so the copied and re-encoded parts join without decode errors (docs/findings.md 3.2). [RULED] (PRI-8).
- **ENG-3.** The reference format is the one most clips share. [APPROVED DEFAULT] (The tie-break: DIFF-5.)
- **ENG-4.** An end-trim (a piece that starts at 0 and only cuts the end) stays a frame-exact stream copy only when the video has no B-frames and a constant frame rate of at most 60 fps; with B-frames it must be re-encoded (90 of 90 frames without B-frames; 92 frames for 90 with them; docs/findings.md 4). [APPROVED DEFAULT] (measured engine fact).
- **ENG-5.** Preview plays the list at full quality without re-encoding the list as a whole, and shows the same frames the export writes. The reference engine plays the list through MediaSource with one SourceBuffer per track, each part placed by its own first frame; player frames equal export frames in every set measured (765 of 765, 725 of 725, 18,000 of 18,000; docs/findings.md 7). [RULED] (PRI-7).
- **ENG-6.** Known defect of the reference player, not of the design: in the first seconds after play starts it drops a few frames (3 of about 60) while catching up with the clock, and otherwise trails the playhead by 40 to 90 ms. A builder should fix this rather than copy it (docs/findings.md 7.1).
- **ENG-7.** Parts that do not match must never go through ffmpeg's concat demuxer as they are: a different codec vanishes without an error, a different size copies as mixed-size H.264, a missing audio track leaves a gap. They are re-encoded to match first (docs/findings.md 7). [APPROVED DEFAULT] (measured engine fact).
- **ENG-8.** A photo becomes a video clip in the reference format before joining; a raw still in a concat list fails (docs/findings.md 7). How it is fitted: DIFF-6. [APPROVED DEFAULT] (measured engine fact).
- **ENG-9.** Re-encoding happens when the list is assembled, not at export; export then copies the assembled pieces, which is why export is fast (about 10 s for 300 clips in the reference engine). [APPROVED DEFAULT] (reference engine behaviour).
- **ENG-10.** Detection runs in the background when files come in (PRI-5): loop search per clip, picture matching for order, and the format check against the reference. [RULED] (PRI-5).

## 6. Where a real engine differs from the mockup

The mockup simulates its findings from facts written into fake clips. The reference engine measures them from real frames. Seven places differ.

- **DIFF-1. Order.** Mockup: clips are grouped by scene; the scene with the most footage leads; within a scene, clips sort by where they sit in it. Reference engine: there are no scenes, only runs; it starts with the run that least looks like it follows anything, then always takes the run whose first clip is the closest guess after the last clip so far. [RULED] The engine's way is the designer's: frame-matched order, one best-guess order overall, weak joins shown as breaks. Designer: "match the slices and then match the frames. If there is no match, match the closest guess and split the group at that point." and "but it's in a best guess order as well". "Most footage leads" is a simulation shortcut, not a rule.
- **DIFF-2. When clips are joined.** Mockup: the two clips are from the same scene, neither is broken by a repeated loop or by wrapping back to the start of its loop, and the picture continues within 0.12 s of scene time. Reference engine: judged by picture difference in both directions, not by time. The cost of a join is the difference between the next clip's first frame and the closest of this clip's last 16 frames, in typical frame-to-frame steps (the median over all clips, at least 0.5). A join is taped only if it costs at most 4 steps, the second-best candidate costs more than 1.5 times as much, and both hold both ways (a's clear best successor is b, and b's clear best predecessor is a). Gaps of 9, 30 and 60 frames split as they should; gaps under 9 frames are untested. [RULED] for the method (same quotes as DIFF-1); the thresholds are the reference engine's values.
- **DIFF-3. A piece that starts later than frame 0.** Mockup: copied when it starts on a keyframe. Reference engine: re-encoded even when it starts on a keyframe, because ffmpeg's concat-demuxer in point leaks earlier frames with B-frames. Options: (a) copy it, as the mockup shows and as "copy whatever can be copied" (PRI-8) asks, using a method that does not leak frames; docs/methods.md also describes an experimental method that starts an H.264 stream on any frame without re-encoding the rest; (b) keep re-encoding it and say so in the output bar. Either way the output bar must state what will happen (PRI-7). Since then: idrcut has a frame-exact end point (`--end`, version 9.6, checked on the Linux test machine (ffmpeg-sw, chromium-headless): 388 of 388 produced cuts bit-exact) and joins kept ranges of one source (`--ranges`, versions 9.7 to 9.11, checked on the Linux test machine (ffmpeg-sw, chromium-headless): 142 of 142 joins bit-exact; 504 seeks, 0 wrong), so this question has a candidate answer in the idrcut repository. [OPEN]
- **DIFF-4. Loop detection thresholds.** Mockup: longer than one pass plus 0.05 s. Reference engine: a loop of at least 1 s (and more than 2 frames over that), repeating for at least 0.5 s at the end, a best-to-median match score under 0.35, trailing black frames ignored; clips over 60 s are not searched. Remove loops keeps the clip from 0 to where the repeat starts, and does nothing if that is within 0.1 s of the end. Open: whether to keep these values, and whether clips over 60 s should be searched. [OPEN]
- **DIFF-5. What "doesn't match" compares.** Mockup: size or frame rate, against the most common. Reference engine: per stream, codec, width, height, pixel format, level, profile, sample format, frame rate and time base, plus rotation, missing or extra streams, and frames hidden by an edit list; not audio sample rate or channel count (untested whether those break a join). Reference format: the format most clips share; a tie goes to the one with more footage; with no two alike, the first clip's. The mockup breaks a tie by taking the first in output order. Open: the badge's words for reasons other than shape and frame rate (the mockup has only "portrait" and "other camera"); whether audio sample rate and channel count count as a mismatch; the tie-break. [OPEN]
- **DIFF-6. Photos.** Mockup: draws each photo to fill its strip and the Preview frame. Reference engine: letterboxes a photo into the reference size (fit inside, pad with black); an earlier proposal said crop to fill. The ruling on clips of another shape (bars only in Preview, SHP-1) does not cover photos. Options: letterbox, or crop to fill. [OPEN]
- **DIFF-7. Overlapping recordings.** A clip that starts with the last frames of the previous one. Mockup: has no such case. Reference engine: the ordering step reports up to 15 overlapping frames per join, but Autojoin ignores it, so the overlap plays twice. Options: trim the overlap so it plays once (and say so), or leave it. [OPEN]

## 7. The two looks

- **LOOK-1.** There are two looks: Aura (the default) and LosslessCut (the plain look of the app it grew out of). A look changes styling only, never behaviour. [RULED] Designer, on a third, quieter look: "drop spectra, it's not different enough from aura to matter."
- **LOOK-2.** The name BobCut and the styling are optional for a builder. [RULED] Designer: "mention the bobcut name and styling are optional."
- **LOOK-3.** Rules from the approved mockup that apply in both looks: loop bars (LOOP rules), shape-true strip pictures and the shape badge (SHP rules). [RULED] (those sections).

### 7.1 Aura

The roles come from the designer's own palette; the mapping onto this app is [APPROVED DEFAULT] unless marked.

- **AURA-1.** Ground is true black (#000). Nothing is pure white: body text #d7d7dd, headings and strong text #e8e8ee, metadata #9d97bf. [APPROVED DEFAULT]
- **AURA-2.** No filled boxes and no grey surfaces. Bars (toolbar, summary line, output bar) are black, separated by violet hairlines. Floating things (menu, popover, message, Preview) sit on violet-black #07020f with a violet hairline. [APPROVED DEFAULT]
- **AURA-3.** Four accents at full saturation, pinned to the Display P3 gamut edge on screens that have it, sRGB values elsewhere: cyan #00e5ff / P3 (0, 0.9, 1); magenta #ff00f6 / P3 (1, 0, 0.96); yellow #ffda00 / P3 (1, 0.86, 0); violet #7b00ff / P3 (0.48, 0, 1). [APPROVED DEFAULT]
- **AURA-4.** Each accent has one job, and nothing else gets that colour. Flat, no glow. [APPROVED DEFAULT]
- **AURA-5.** Yellow = time and position: the playhead, the skimmer, every duration and timecode (strip labels, the enlarged frame's caption, the running time at line starts, the length in the output bar, Preview's time), and Preview's scrub position. The playhead and skimmer are told apart by the playhead's 2 px width, its triangle and the 6 px it stands above the strip; the skimmer has a dark 1 px keyline on each side so it holds on bright pictures. [APPROVED DEFAULT]
- **AURA-6.** Cyan = interface: buttons and controls (text and a 42% cyan hairline edge, no fill; Export with a full cyan edge; a pressed control shows a 13% cyan tint), focus rings, the selection outline (2 px), the insertion gap and the selection box, links, and the claw cuts shown on a cut. A focused strip's ring is 1 px cyan, 8 px out, outside the selection outline. [APPROVED DEFAULT]
- **AURA-7.** Magenta = what the app found: the "doesn't match" badge, the counts in the summary line, the summary line's icons. [APPROVED DEFAULT]
- **AURA-8.** Violet = structure: joins, the return line and other continuity marks (the return line at 60% violet, quieter than a join), dividers, hairlines, the window edge. [APPROVED DEFAULT]
- **AURA-9.** Joins: by hand one solid violet line (rail 2 px, outline 1.5 px, one mark above and below each seam); by Autojoin the aura gradient (rail, outline; edge marks doubled violet); a guess dashed violet. [APPROVED DEFAULT]
- **AURA-10.** The aura gradient (magenta, violet, cyan, yellow) is used only where it has a job: "Cut" in the title, the hairline under the window's title bar, an Autojoin run, the export progress line (2 px along the bottom of the Export button, not a fill), the mark. An Autojoin run's gradient ends in yellow, the time colour, so two yellows can meet near the playhead. [APPROVED DEFAULT]
- **AURA-11.** Loop colours, not role colours: red #ff4545, orange #ff9a1f, green #62f03c, mint #2cf2a6, azure #4d8dff, rose #ff5fb4. Mint is the closest to cyan and azure the closest to violet. [APPROVED DEFAULT]
- **AURA-12.** "Everything matches" in the summary line is plain text, not green. [APPROVED DEFAULT]
- **AURA-13.** Lato for all text, timecodes included (its figures are tabular, so a running time does not jitter). [APPROVED DEFAULT]
- **AURA-14.** Branding: the wordmark "BobCut" ("Bob" in the heading white, "Cut" filled with the aura gradient) and a small mark: a cat face with tufted ears, two eyes, a nose and one diagonal cut across it, filled with the aura gradient (the film-frame sprockets of the designer's reference idea were left out: they do not survive at 20 px). In the window's title bar "Cut" is magenta. The mark is a placeholder for the designer to redraw. [APPROVED DEFAULT]
- **AURA-15.** The Cut button's glyph is three claw cuts instead of scissors, and a cut shows three claw cuts through the strip for about 0.5 s (none with reduced motion). [APPROVED DEFAULT]
- **AURA-16.** A sparse starfield (16 cool-white points on a 613 x 547 px tile) on the ground and on the empty table, never behind a strip. The empty table shows a radar (cyan rings, violet crosshair, a yellow sweep turning once every 14 s, still with reduced motion) with the mark at its centre, and the hint "Launch a few probes ... Each one is an exact copy until you cut it." The export message ends "Bob's your uncle." [APPROVED DEFAULT]

### 7.2 LosslessCut

- **LCL-1.** The look of LosslessCut itself, unbranded, with no Lato. [APPROVED DEFAULT]
- **LCL-2.** Colours: playhead white (rgb 238, 238, 238); skimmer red (rgb 229, 72, 77); selection outline 3 px yellow (rgb 255, 214, 10); joined by hand grey (rgb 123, 123, 123); joined by Autojoin cyan (rgb 0, 162, 199); a guess cyan, dashed or dotted; insertion gap cyan; "doesn't match" badge red. [APPROVED DEFAULT]
- **LCL-3.** Loop colours: orange #f76b15, grass #46a758, indigo #3e63dd, pink #d6409f, purple #8e4ec6, lime #bdee63. None is selection yellow, skimmer red or Autojoin cyan; lime is the closest to selection yellow. [APPROVED DEFAULT]

## 8. What is simulated in the mockup, and what the real app does instead

- **SIM-1.** Pictures. Mockup: drawn animations of two scenes. Real app: frames read from the files, keyframes first for speed (reading frames from an open clip takes 1 to 2 ms per frame in the reference engine).
- **SIM-2.** Clip facts. Mockup: each fake clip states its place in its scene, its loop length and pass count, its size and frame rate, and a keyframe every 2 s. Real app: reads size, frame rate and keyframes from the files, and finds loops and order by comparing frames (docs/methods.md).
- **SIM-3.** Join kinds, loop detection, mismatch and Autojoin order. Mockup: computed from the stated facts. Real app: computed from frame comparison and stream parameters (section 6).
- **SIM-4.** Preview. Mockup: plays the drawings. Real app: plays the list as one stream without re-encoding it as a whole, frame for frame what Export writes (ENG-5).
- **SIM-5.** Export. Mockup: writes nothing, and its message says "Mockup: no file was written". Real app: writes one video to the folder of FILE-6 and FILE-7, copying untouched parts and re-encoding only what the output bar lists (section 5).
- **SIM-6.** Bringing files in. Mockup: three demo buttons outside the app ("Drop 12 clips", "Shift-drop 12 clips", "Drop a photo"), which work by click (adds at the end; Shift-click makes a Shift-drop) or by dragging onto the table. Real app: files dragged from the file manager.
- **SIM-7.** Persistence. Mockup: keeps nothing between visits except view choices. Real app: section 4.

### 8.1 Parts of the mockup page that are not part of the app

These help a reader judge the mockup. A builder does not ship them.

- **PAGE-1.** The title line ("LosslessCut: strips on a table" in the LosslessCut look; the BobCut wordmark and mark, then ": strips on a table", in Aura) and a note that the clips are fake and nothing is encoded or saved.
- **PAGE-2.** A "What is simulated" note (SIM rules), linking by name to the design document, this spec, docs/findings.md and docs/methods.md.
- **PAGE-3.** Six "What to try" steps with the demo buttons, and "Clear the table" (undoable; message "Cleared the table").
- **PAGE-4.** Design options (a quiet control in the page footer, or the D key; Esc closes it): Look, Joins, Lines continue, Space between strips. Each choice is remembered in the browser. The real app ships the defaults: Aura, Rail, Return line, Close.
- **PAGE-5.** A "How it works" switch outside the app window, off by default. When on: each strip's kind (clip, piece or photo) and id above it; a dot at each join (follows on, jumps, or placed by hand: green, amber, grey in the LosslessCut look; heading white, magenta, lavender in Aura); a side panel with a legend, the list as data (a tree with ids, kinds, file names and in/out points), the findings counts, the view state (layout, zoom, px/s, SH, selection), a log of every operation, newest first, and loads for "1 strip" and "300 strips" (undoable).
- **PAGE-6.** The footer carries the credit, the CC0 line and the name reservation (the two header lines of this document).
- **PAGE-7.** The page is one file with no outside requests; it works opened from disk or served from a subpath. Lato (400 and 700, Latin subset, SIL Open Font License) is embedded, about 62 KB.

## 9. Glossary

- **Table**: the surface where the strips lie. It is the edit.
- **Strip**: the picture of one clip, piece or photo on the table: its own frames side by side, its width set by its length.
- **Object**: one top-level item on the table, a loose strip or a group. Selection, moving and removal act on objects.
- **Clip**: a whole file.
- **Piece**: part of a file, made by a cut or by cutting a loop down.
- **Photo**: a still image held for a duration.
- **Group**: an object made of several items joined together, by hand (Group) or by Autojoin. It moves as one and can hold groups.
- **Run**: a sequence of clips whose pictures follow on one from the next, as found by Autojoin. An Autojoin group holds one run.
- **Join** (or seam): the place where one strip meets the next. Kinds: hand, auto, guess, gap.
- **Pass**: one play-through of a loop inside a clip. A clip that repeats a loop holds more than one pass.
- **Guess**: a place where the app placed two clips next to each other without being confident the picture follows on. It is left apart and marked, never hidden inside a group. Also any choice the app makes for the user and says it guessed (FILE-7).
- **Finding**: something the app noticed about the clips without being asked: a repeated loop, a clip that does not match, a join where the picture jumps.
- **Marker / playhead**: the current moment on the table, drawn as a line with a triangle. Preview plays from it; the Cut button cuts at it.
- **Skimmer**: the thin line that follows the pointer over a strip, with the enlarged frame on short strips. It shows a moment without moving the playhead.
- **Fit**: the zoom that shows the whole edit as large as the table allows.
- **Click-zoom**: the zoom to one object after a plain click on it, undone by clicking off.
- **Reference format**: the size, frame rate and codec parameters the output takes; the one most clips share.
- **Copied untouched**: stream-copied without decoding; the bytes of the source frames reach the output unchanged.

## 10. Open questions for the designer

1. IN-9: Does dropping a folder bring in its clips, is there an Add Files command besides drop, and what does the app say about a file it cannot read?
2. LOOP-4: Does the loop bar sit inside the strip along its top edge (as in the approved mockup) or above the strip (as first said)?
3. FILE-3: Does the keep-the-edit setting default to on or off?
4. FILE-5: With clips from several folders, which folder holds the kept edit, what is it named, and how is it reopened?
5. FILE-8: With clips spread equally over two folders, which one does the export go to?
6. FILE-10: Without a dialog, how does the user send one export somewhere else?
7. FILE-12: When a file of the output name already exists, add a number, overwrite, or say so?
8. FILE-13: Does the export message offer to show the file in the file manager?
9. FILE-14: Where do working files (re-encoded pieces, preview caches) live?
10. DIFF-3: Is a piece that starts on a keyframe copied (needs a method that does not leak frames) or re-encoded and said so? Since then: idrcut has a frame-exact end point (`--end`: 388 of 388 produced cuts bit-exact) and joins (`--ranges`: 142 of 142 joins bit-exact; 504 seeks, 0 wrong), both checked on the Linux test machine (ffmpeg-sw, chromium-headless), so this question has a candidate answer.
11. DIFF-4: Keep the reference engine's loop thresholds, and should clips over 60 s be searched for loops?
12. DIFF-5: What does the badge say for mismatches other than shape and frame rate, do audio sample rate and channel count count, and how is a tie for the reference format broken?
13. DIFF-6: Are photos letterboxed into the output frame or cropped to fill it?
14. DIFF-7: When a recording overlaps the previous one, does Autojoin trim the overlap so it plays once?
