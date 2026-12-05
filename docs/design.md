# BobCut: why it works this way

Design: speckofthecosmos

This goes with the mockup at bobcut.app and the spec sheet (`docs/spec.md`).

The spec sheet says what the app does. Every behaviour is in there as a numbered rule: what a cut does, how joins and groups work, what Autojoin decides, what gets copied and what gets re-encoded, where the files go. Build from that.

This document says why. When you hit a case the spec doesn't cover, decide it from the reasons here.

## The common case comes first

For most of what I want to do, it's just drag and drop and then export. A folder of clips goes in and one video comes out. Everything else in the design is for the times that isn't enough, and none of it should get in the way of that.

## Paper, scissors and tape

Say you had pieces of paper and scissors. You could rearrange them into a ribbon, tape them together, cut them apart. A clip comes in as one strip. Cut it and it's two. Add another file and it's three. Tape a run together and it moves as one piece, and cutting the tape undoes it.

That is the test for every feature. If you couldn't do it with paper, scissors and tape, it likely doesn't belong.

It's a test of how the app behaves. How it looks is separate: the mockup draws no paper or tape, and the BobCut name and styling are optional.

## Joining is not a separate step

Once a file is cut and its pieces reordered, that's a sequence. A sequence made from several files is the same thing, so there's no merge window and no join mode. Bring files in, arrange them, export.

## One surface

The strips are the clips. You move those, cut those and join those, and nothing else on screen stands in for the sequence. A list of the clips beside the strips tells people the strips aren't the real thing, and they stop trying to drag them.

The timeline is just a navigation tool. Editing happens on the strips.

## The strips show the footage

A strip is the clip's own frames side by side, as wide as the clip is long. No icon or row stands in for a clip, because people recognise footage by its pictures. With everything on the table, each strip does a best faith effort of showing the actual clip while fitting into the space. Select one and it expands to real size and real time so a cut can be placed.

## Preview is called up

There is no permanent viewer. The work is arranging clips, and a viewer that is always there takes the space and the attention. Preview opens on Space and closes again.

It plays the whole edit from the marker, because the reason to play anything is to see the actual transition between two pieces.

## The app says what it found

When clips come in, the app looks for what will matter (repeated loops, clips that don't match the rest, joins where the picture jumps) and marks it on the strips with the fix next to the mark. Nothing useful sits behind an option the user has to already know about.

A guess is shown as a guess. If Autojoin finds no match, it takes the closest guess and splits the group at that point. You might end up with three groups instead of one but nothing is hidden. The same goes for anything else the app decides for the user.

Before anything is exported, the user can tell what they're going to get: the order, the pictures, the length, and what will be re-encoded.

## Copy whatever can be copied

It acts like a regular timeline editor but it cuts every bit of encoding it can. A piece that has to change is re-encoded by itself, and the app says which pieces and why.

## Files stay with the clips

The export goes back to the folder the clips came from, because that's the folder the user already has open. With several folders it picks the one with the most clips. It's a guess, it can be sent somewhere else, and there's a setting.

There is no project and no library. Keeping the edit is a setting, and if it is stored, it's stored with the clips. No cross contamination of projects and filenames.

## What isn't settled

The questions I haven't answered are listed at the end of the spec sheet.

The design is mine. This document was put together with Claude from what I said while working the design out.

Free to use however you like (CC0). If you build it, a design credit is appreciated.
