# BobCut

BobCut is a design for a video editor in which the strips on the screen are the edit: you cut them, tape them together and put them in order, and they export as one video, copied without re-encoding wherever that is possible. This repository holds an interactive mockup that shows how it behaves, a spec sheet a builder can implement from, and the engineering findings and methods behind its export and preview, measured on a fork of LosslessCut. Nothing here is a working app: the mockup plays drawn clips and writes no files.

## Start with the mockup

Open `index.html` in a browser. It is one self-contained file with no outside requests, and it is served at <https://bobcut.app>. The "What to try" steps on the page walk through it; "Design options" in its footer switches the look and a few treatments.

## What is in each folder

- `index.html`: the mockup.
- `docs/`: the documents. `design.md` (the design document, written for whoever builds the app), `spec.md` (the behaviour as numbered rules, plus files, export and what the engine must do), `findings.md` (every measured result), `methods.md` (how the methods work, with runnable examples in `docs/examples/`), `behaviour-inventory.md` (the flat list of what the mockup does, which the spec was built from) and `notes/sequence-player.md` (how the list plays at full quality).
- `mockup-src/`: the mockup's sources. `python3 mockup-src/assemble.py` builds `index.html`; `node mockup-src/check2.mjs` runs its checks with a real mouse in Chromium, WebKit and Firefox (needs `npm install` in `tools/`). The embedded Lato font and its SIL Open Font License are in `mockup-src/fonts/`.
- `tools/`: the end-to-end test rig for LosslessCut builds, the fixture generators, the scripts of the experiments the findings cite, and the independent check harness of the exact-keyframe tool. Raw results and media are not included.

## Reading order

1. This README.
2. [docs/design.md](docs/design.md)
3. [docs/spec.md](docs/spec.md)
4. [docs/findings.md](docs/findings.md)
5. [docs/methods.md](docs/methods.md)

## The cut tool

The exact-keyframe cut tool is a separate project under the MIT licence: idrcut, <https://github.com/speckofthecosmos/idrcut>. It starts H.264, VP9 or AV1 video at any frame without re-encoding the frames that follow, and for H.264 it also ends on a frame, joins kept ranges, can fall back to a smart cut and can write a skip list instead of cutting. This repository keeps the method's description and the measured results of versions 1 to 6 (findings section 8, methods section 5), not its code.

## How it was made

The design is by speckofthecosmos; the mockup, code, measurements and write-ups were produced with Claude under the designer's direction; results marked checked independently were re-checked by a separate run that did not write the tool.

## Licence

Design: speckofthecosmos. Free to use however you like (CC0). If you build it, a design credit is appreciated.

The CC0 1.0 text is in `LICENSE`. The Lato font keeps its own licence (SIL Open Font License). The LosslessCut branches the findings refer to are GPL-2.0 and live in their own fork; they are linked, not included.
