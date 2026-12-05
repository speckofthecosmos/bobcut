# Sequence player: playing a list of clips as one, at full quality

Engineering note, 2026-11-22. How this was made: the design is by speckofthecosmos; the code, measurements and this note were produced with Claude under the designer's direction. Code: `series` branch, `src/renderer/src/engine/sequencePlayer.ts` (player, no UI), `engine/sequencePlan.ts` (pure, tested), `src/main/ffmpeg.ts` `readSequencePartStream` (per-track remux), `SequencePlayerView.tsx` (LosslessCut wiring).

## Problem

An edit is an ordered list of parts: whole files that join without re-encoding (the engine re-encodes in advance only what doesn't). The preview has to play that list as one clip, at full quality, land exactly on a part's first frame, and show every frame where parts meet. LosslessCut's FFmpeg-assisted preview (a live ffmpeg transcode into one MediaSource stream, following a silent stand-in file) is low quality and landed up to 0.1 s early: the stand-in is FLAC with 4608-sample frames, so it seeks in steps of about 0.1 s.

## Candidates measured

Electron's Chromium, macOS, `fixtures/matching` (10 clips, 320x180 H.264 High with B-frames, 1 s GOP, AAC) and `fixtures/big` (300 clips, 160x90, 2 s each). Seek = time from setting the time to a frame at that time being shown (requestVideoFrameCallback). Boundary = play 2.2 s across a part boundary and look at the frames shown.

| Approach | Seek | Across a boundary | Picture |
|---|---|---|---|
| FFmpeg-assisted (existing) | restarts ffmpeg per seek (not timed) | not measured | transcode at 800 px; landed ~0.1 s early |
| Two `<video>` elements, the next part preloaded, swapped on `ended` | 10 ms median (~100 ms first) | one frame dropped at every boundary (~67 ms hitch) | native |
| MediaSource, one SourceBuffer for both tracks, one remux per part | 7 ms | ~5 frames lost per boundary; gaps in the buffered ranges | native |
| **MediaSource, one SourceBuffer per track, per-part timestamp offsets (chosen)** | **6-7 ms median, 12 ms max, 0 of 20 failed** | **every frame shown, no jumps** | native |

WebCodecs (demux + decode + draw to canvas) was not measured: it needs an MP4 demuxer (a new dependency, e.g. mp4box.js) and hand-written audio/video sync, and MediaSource already met the goal.

## How it works

1. Each part is stream copied by ffmpeg to fragmented MP4, one stream per track (`-map 0:v:0` / `-map 0:a:0`, `-c copy`, `-movflags +frag_keyframe+empty_moov+default_base_moof`, piped). Audio MediaSource can't play (e.g. PCM) is encoded to AAC, for the preview only. Remuxing all 300 parts of `fixtures/big` (both tracks) took 2.8 s; one part takes tens of milliseconds.
2. Two SourceBuffers in `segments` mode. For part *i* at output time *start*: `timestampOffset = lead + start - firstPts`, where *firstPts* is the time of the part's first shown frame in the remuxed stream.
3. Only the parts near the playhead are buffered (12 s ahead, 3 s behind; evicted beyond 60 s ahead / 20 s behind), the part at the playhead first.
4. The output clock is `video.currentTime - lead`.

## Rules found the hard way

1. **Place each part by its own first frame, per track.** A remuxed fragmented MP4 starts decoding at 0, so with B-frames its first frame is *shown* later (0.0667 s for the fixtures: two frames of reorder delay). The source's edit list, which hid that, is lost in fragmented MP4. With one SourceBuffer for both tracks, video and audio can't get different offsets (audio starts at 0): either A/V goes out of sync by the delay or frames overlap and get removed. Hence one SourceBuffer per track, and `firstPts = min(pts) - min(dts)` of the source's first packets.
2. **Start the timeline a little after zero.** MediaSource drops frames whose decode time would be negative, and with B-frames the first part's first frames decode before 0: Chromium dropped the whole first group of pictures (the first second). The output clock starts `lead` = 0.25 s into the media timeline.
3. **Never touch the next part's first frame.** The first frame of part *i+1* sits exactly at part *i*'s end, give or take rounding of *firstPts*. Removing part *i* over `[start, end)`, or appending part *i* after part *i+1* is already buffered (which happens after seeking), removed that keyframe, and MediaSource removes every frame that depends on a removed frame: a 1 s hole, and playback stalled there. Parts are placed 0.1 ms early and removed over `[start - 1 ms, end - 1 ms)`.
4. **Call `changeType` only when the codec changes.** (Calling it before every append was harmless in the tests after rule 3, but it is not needed.)
5. **Follow an outside clock by rate, not by seeking.** In LosslessCut the player follows the app's clock (the stand-in file). Correcting drifts over 0.15 s by seeking stalled the player for longer than the drift, so it seeked again every quarter second. It now plays 5% faster or slower until within 20 ms, and seeks only for drifts over 1 s or when the clock seeks. The stand-in is now FLAC with 256-sample frames, so it seeks to the frame.
6. **requestVideoFrameCallback undercounts under main-thread load.** With a 300-row list on the page, callbacks were coalesced (`presentedFrames` advanced by 2) about every quarter second; `getVideoPlaybackQuality().droppedVideoFrames` stayed 0 in 15 runs. Count presented frames, not callbacks, before calling a frame "dropped".

## Results in LosslessCut (rig, real app, hidden window)

- Selecting an item shows its first frame: 5 of 5 for 10 clips (20-45 ms after the click) and for 300 clips (85-160 ms).
- Seek: 7 ms median, 15 ms max (10 clips, everything buffered); 65 ms median, 115 ms max for 300 clips when the part must be remuxed first.
- Across boundaries (10 matching, 12 mixed clips): every frame shown, no jumps. This holds at the boundaries themselves, not in the first seconds after play starts: re-runs on `552f95bd` dropped 3 to 8 frames there while the player caught up with the app's clock (see findings section 7.1).
- Export is unchanged: the exported video frames equal the list's frames (framemd5, 765 of 765).
- Once in three runs Chromium's VideoToolbox decoder failed (-12909) after seeking back; the player now starts over at the clock's time (at most 3 times). The restart path was not triggered in the following runs.

## Frames for filmstrips and skimming (`engine/frames.ts`, not wired to UI)

- A frame of a clip already open in a hidden `<video>`: 1-2 ms.
- 8 evenly spaced frames of each of 300 clips: 2.6 s with 4 hidden `<video>` elements; 1.9 s with ffmpeg (`fps=8/duration,scale,tile=8x1`, 4 processes). Use ffmpeg for files the browser can't decode. The fixtures are tiny; 1080p clips with long GOPs will be slower.

## Limits

- Parts must be whole files, optionally cut short at the end (outpoint, applied by the remux). Pieces that start mid-GOP are re-encoded by the engine before they reach the player.
- Codecs: what Chromium's MediaSource plays (H.264, HEVC on macOS, VP9, AV1; AAC, Opus, FLAC, MP3). Otherwise LosslessCut falls back to FFmpeg-assisted playback.
- Not tested: Windows, Linux, real camera files, 4K, very long parts (MediaSource memory quota: only the window around the playhead is buffered).

## Reproduce

`tools/sequence-player-spike/`:

- `page.html` + `main.cjs`: the standalone comparison. `python3 prepare.py` remuxes the fixtures into `parts/` and writes `list-m.json` / `list-b.json`; then `<electron binary> main.cjs <mse|mse2|swap|filmstrip> <m|b>` writes `results-<player>-<list>.json` (mse2 = the chosen approach; its LEAD and per-track offsets are in the page).
- `scen-a2.ts`, `scen-weak.ts`, `scen-drift.ts`: rig scenarios for the real app (`node tools/run-scenario.ts --app-dir <series worktree> --scenario <file> --out <dir>`, with `SET=matching|mixed|big COUNT=n`).
