# LosslessCut merge and cut: methods

What this is: a technical explanation of five methods worked out on 2026-11-22, each with the steps, the reason for each step, where the reference code lives, and the known limits. Methods 1 to 4 come with an example to try in this package that needs only ffmpeg, ffprobe and python3; the fifth, the exact-keyframe tool, has its worked example in its own repository. Each method can be adopted, rebuilt differently or ignored. The measurements behind every "why" are in [findings.md](findings.md).

How this was made: the design is by speckofthecosmos; the mockup, code, measurements and write-ups were produced with Claude under the designer's direction; results marked checked independently were re-checked by a separate run that did not write the tool.

Licence: CC0 1.0 (public domain dedication). A design credit is welcome but not required. The exact-keyframe tool (method 5) is not part of this package: it is published separately as idrcut under the MIT licence. The LosslessCut-derived reference branches named below are GPL-2.0 and are linked, not included: <https://github.com/speckofthecosmos/lossless-cut>.

## Running the examples

Each example lives in [examples/](examples/), makes its own small synthetic clips with ffmpeg's lavfi sources, runs the method and prints checks. It writes into the folder given as its first argument, or a new temp folder.

```sh
FFMPEG=$(command -v ffmpeg) FFPROBE=$(command -v ffprobe) ./examples/reencode-mismatch/run.sh /tmp/ex1
FFMPEG=$(command -v ffmpeg) python3 examples/loop-detect/run.py /tmp/ex2
FFMPEG=$(command -v ffmpeg) python3 examples/series-order/run.py /tmp/ex3
FFMPEG=$(command -v ffmpeg) FFPROBE=$(command -v ffprobe) ./examples/ffconcat-item/run.sh /tmp/ex4
```

Verified on macOS arm64 on 2026-11-22, each example run from a copy of its own folder alone, into a clean work folder, with two builds: the LosslessCut bundled `ffmpeg version 9.0.2-1-9.0.2` and Homebrew `ffmpeg version 9.0.2`. Both builds printed the same results (only the version line differs). Python 3.15.2. Each example took 0.6-5 s. The exact-keyframe example (method 5) is in the idrcut repository, `examples/run.sh`.

## 1. Re-encode only what doesn't match, audio encoded once

**Idea.** When files to merge don't all match, find the format most of the material is in, re-encode only the odd files to exactly that format, and stream copy the rest. H.264 parameter sets travel in band per file, so the copied and re-encoded files decode side by side. The audio is decoded and encoded once for the whole output, which removes the drift that copied AAC adds at every join.

**Steps.**

1. **Take as reference the format with the largest total duration** (stream signature: codec, size, pixel format, level, profile, sample format, `r_frame_rate`, time base, display rotation, hidden frames). Why: comparing with the first file flags every other file when the first one is the odd one ([findings 2.3](findings.md#23-the-check-compares-with-the-first-file-not-the-majority)).
2. **Mark a file odd** when any of those values differ, when it has fewer tracks than the reference, or when it hides frames with an edit list (`nb_frames > round(duration × r_frame_rate) + 1`). Why: a missing audio track and a rotation flag pass today's check and break the merge ([2.4](findings.md#24-missing-tracks-rotation-and-variable-frame-rate-are-not-flagged)); a file with an edit list plays its hidden frames when copied, 251 frames instead of 240 ([2.7](findings.md#27-files-carrying-edit-lists-play-their-hidden-frames)).
3. **Copy what matches only when the reference is H.264 in MP4/MOV**, square pixels, no rotation, AAC audio, video then audio. Otherwise re-encode everything. Why: the in-band parameter-set route was shown for H.264 only; HEVC copy would need byte-identical extradata ([3.3](findings.md#33-player-matrix)).
4. **Re-encode each odd file to the reference:** scale to fit, pad, `setsar=1`, `fps=<ref>:start_time=0`, `format=<ref pix_fmt>`, cut to a whole number of frames; audio `aresample=<rate>:async=1:first_pts=0`, the reference's channel layout, padded or cut to exactly the video's length; libx264 at the reference's profile and level, `-bf 0` if the reference has no B-frames, `-x264-params sps-id=1`, `-video_track_timescale <reference timescale>`, AAC, MP4. Why: any differing parameter breaks the copy-join (today's `mixed/` merge: 20 of 40 clips identifiable, [2.1](findings.md#21-a-mismatched-merge-reports-success-on-a-broken-file)). The time base and level matter too: a first draft of the example below misread ffprobe's field order and passed level 2 and timescale 13 (instead of 13 and 15360); the merged file then had non-monotonic DTS errors and its copied frames no longer matched their sources. `sps-id=1` was not needed by the three decoders tested; it guards decoders that cache parameter sets by id.
5. **Join with the concat demuxer and copy the video.** For H.264 from MP4 the demuxer's `auto_convert` inserts `h264_mp4toannexb`, which writes each file's own SPS and PPS before its keyframes. Why: this is what lets two encoders' parameter sets coexist. Merging them into one avcC through ffconcat `stream_extradata` fails (concatdec overwrites it), and avc3 output is refused by AVFoundation ([3.2](findings.md#32-the-minimal-design-re-encode-only-what-doesnt-match), [3.3](findings.md#33-player-matrix)).
6. **Encode the audio once:** `-map 0:a:0 -af aresample=async=1:min_hard_comp=0.001:first_pts=0 -c:a aac`. Why: copied AAC adds about 30 ms per join played sample by sample (1,192 ms after 40 clips; Chromium +1.09 s; AVFoundation +64 ms per join with Apple AAC, [2.5](findings.md#25-aac-priming-drift-at-every-join)). `min_hard_comp=0.001` corrects gaps over 1 ms at once; with the 0.1 s default, end-trimmed files drifted about 10 ms each ([3.2](findings.md#32-the-minimal-design-re-encode-only-what-doesnt-match)).
7. **When everything is re-encoded to HEVC in MP4/MOV, add `-tag:v hvc1`.** Why: AVFoundation refuses hev1 ([3.3](findings.md#33-player-matrix)).
8. **For many files, convert each file in its own ffmpeg run (2 at a time), not one concat-filter run.** Why: one run over 300 inputs fails on open files and threads ([3.1](findings.md#31-the-300-clip-spike)).

**Example to try:** [examples/reencode-mismatch/run.sh](examples/reencode-mismatch/run.sh). Seven matching clips (320x180 H.264 High with B-frames, 30 fps, AAC 48 kHz stereo) and one odd clip (426x240, 25 fps, mono 44.1 kHz). The odd clip is re-encoded to match and placed fourth; the others are copied; the audio is encoded once. For contrast it also does today's lossless merge of the seven matching clips.

```text
ffmpeg: ffmpeg version 9.0.2-1-9.0.2 Copyright (c) 2000-2026 the FFmpeg developers
decode errors in merged.mp4: 0
copied clips' frames identical to their sources: 420/420
audio end-to-end minus video, copy merge of 7 clips (6 joins): +181 ms
audio end-to-end minus video, audio encoded once (7 joins):   +21 ms
```

"Audio end-to-end" is every decoded sample laid back to back, which is what a player that plays every sample hears. The +21 ms after encoding once is one AAC frame for the whole file, not per join.

**Where the code lives.** Branch `merge-reencode`, commit `ece2ac86` (on top of `73d7f2a1`): `src/renderer/src/util/concat.ts` (`getConcatReferenceIndex`, `getConcatProblems`, `hasHiddenFrames`, `getConcatReencodePlan`, `getConcatReencodeInputArgs`, `getConcatReencodeOutputArgs`) and `reencodeConcatFiles` in `src/renderer/src/hooks/useFfmpegOperations.ts`. The `min_hard_comp=0.001` change is on branch `merge-loop-cut`, commit `af59a4c1`.

**Known limits.** Partial copy is H.264 in MP4/MOV only. Only the first video and audio track of each file are kept. Encoding the audio once makes the audio lossy; it is not applied to the pure lossless merge. Not tested: real camera or phone files, open-GOP sources, Windows and Linux, players other than ffmpeg, AVFoundation and Chromium.

## 2. Repeated-loop detection and removal

**Idea.** Clips saved from social apps often play the same few seconds two or three times, sometimes starting partway into the loop. Reading every frame as a tiny greyscale thumbnail is enough to find the loop length, where the copies start, and where the loop really begins. One pass is kept; when only the end needs cutting and the file has no B-frames, it is cut without re-encoding.

**Steps.**

1. **Read every frame as a 16x32 8-bit greyscale thumbnail** in one ffmpeg run: `-map 0:v:0 -vf fps=<fps>,scale=16:32,format=gray -f rawvideo -`, with the stream's frame rate capped at 60. Why: cheap enough to run on every imported file (`findLoop` takes about 1 ms on a 2-3 s clip and 1.1 s on 60 s at 60 fps, [findings 5](findings.md#5-loop-detection)); `fps` keeps frame n at n/fps even for variable-frame-rate recordings.
2. **Ignore trailing black frames** (mean luma under 20). Why: some exports end on a black frame, which would otherwise break the "rest is a copy" test.
3. **Find the loop length.** For every offset of 1 s or more (and leaving at least 0.5 s of repeat), score the mean difference between each frame and the frame that many frames earlier, sampling every 2nd frame. Offsets scoring under 0.35 of the median score are hits. Take the first hit (not a later multiple of the loop), the best score within 0.5 s of it, then refine ±2 frames scoring every frame. Reject a result at the bottom of the search range. Why: a frozen picture or a slow pan matches everywhere; comparing with the median separates a true repeat from general similarity.
4. **Find where the copies start:** the earliest frame from which the rest of the clip matches the frames one loop earlier (±1 frame, for 15 to 30 fps doubling) with a median per-pixel difference under 1 of 255. Why: the first copy may start before or after the first full loop length if the clip opens with footage that isn't repeated.
5. **If the copies replay the clip's opening** (they start within 2 s of the beginning), the stretch after the last big picture jump before the copies is the loop's real beginning: play it first, then the opening. Why: a clip saved partway into its loop starts mid-action; keeping it in file order would put the seam in the middle of the pass.
6. **Remove the loop.** If one range from 0 is kept, the file matches the others, has no B-frames (`has_b_frames` 0) and a constant rate of 60 fps or less, stream copy it and stop it with the concat demuxer's `outpoint` set 1 µs before the first dropped frame. Otherwise re-encode only that file's kept parts. Why: no LosslessCut export mode gives one exact pass of a loop (keyframe, normal and smart cut all repeat frames, [2.8](findings.md#28-keyframe-cut-normal-cut-and-smart-cut-on-short-loop-clips)); an end-trim is exact by stream copy only without B-frames; the 1 µs placement keeps the next file on the frame grid ([4](findings.md#4-trims)).

**Example to try:** [examples/loop-detect/run.py](examples/loop-detect/run.py) contains a line-by-line Python port of `findLoop` with the same constants. It makes three clips from a 3 s (90-frame) `testsrc2` loop: one saved partway into the loop (two passes starting at loop frame 30), and two that play the loop once and then half again, one without B-frames and one with x264's default B-frames. It detects the loop in each, then cuts the two tail cases by stream copy with `outpoint`.

```text
midloop.mp4   {'period': 90, 'repeat': 90, 'ranges': [[60, 90], [0, 60]]}
tail_nob.mp4  {'period': 90, 'repeat': 90, 'ranges': [[0, 90]]}
tail_bf.mp4   {'period': 90, 'repeat': 90, 'ranges': [[0, 90]]}
tail_nob.mp4  end-trimmed by stream copy: 90 frames (want 90), first 90 identical to source: True, decode error lines: 0
tail_bf.mp4   end-trimmed by stream copy: 92 frames (want 90), first 90 identical to source: True, decode error lines: 0
```

`ranges` are frame ranges `[start, end)` in play order. For the mid-loop clip, frames 60-89 (the loop's real start) play first, then 0-59. The B-frame source keeps 2 frames too many, which is why such files are re-encoded instead.

**Where the code lives.** Branch `loop-detect`, commits `f0d04cd9` and `c2fc073e`: `src/common/loopDetect.ts` (`findLoop`, with tests), `detectLoop` in `src/main/ffmpeg.ts`, the Tools menu item and the `detectLoop` keyboard action. Removal at merge time: branch `merge-loop-cut`, commits `33a4a4e0` and `af59a4c1` (`getLosslessEndTrim` and `getConcatReencodePlan` with `keepRangesByPath` in `src/renderer/src/util/concat.ts`). The original method is `find_loop` in loopcut.py.

**Known limits.** A white flash inside the loop is the biggest picture jump, so the seam is placed there and the loop is wrongly reordered. Clips over 60 s are not searched (the cost grows with the length squared). `testsrc2` nearly repeats at this thumbnail size, which gave a 12 s loop instead of 20 s on one 60 s test clip in both the Python original and the port. `findLoop` runs synchronously (in the main process on the reference branch). Tested on synthetic clips only.

## 3. Ordering clips by frame matching (Autojoin)

**Idea.** Clips cut from one continuous recording can be put back in order by matching how each clip ends with how the others start. Joins that are clearly right are chained into groups. Where a join is only the closest guess, a new group starts, so the guess is visible instead of hidden. The groups themselves are put in best-guess order, so the result is one ordering with marked weak points.

**Steps.**

1. **Use the same 16x32 thumbnails as loop detection, with loops already removed.** Why: one decode serves both features, and a loop's repeated frames would otherwise match the clip to itself.
2. **Measure cost in typical frame-to-frame steps:** the median difference between neighbouring frames over all clips (at least 0.5). Why: footage with much or little motion then scores on the same scale; still pictures would otherwise make tiny differences look large.
3. **Coarse match:** a 4x8 block-average signature of each clip's last 16 frames against each clip's first frame; keep the 8 best candidates per clip. Why: keeps the fine comparison to a few candidates per clip.
4. **Fine match** at full thumbnail size: the cost of the join, and the overlap when the next clip starts with a copy (under 0.5 steps) of one of the last 16 frames. Why: overlapping recordings would otherwise play some frames twice.
5. **Confident join:** cost at most 4 steps, and the next-best successor of the earlier clip and the next-best predecessor of the later clip both cost more than 1.5 times as much. Why: a join that is cheap but not clearly better than another could be wrong; in 6 synthetic folders no confident join was wrong ([findings 6](findings.md#6-ordering-clips-by-frame-matching)).
6. **Chain confident joins into groups; break any cycle at its weakest join.** Why: clips that all show the same thing can match each other in a ring.
7. **Order the groups:** start with the group that least looks like it follows anything, then always take the group whose first clip is the closest guess after the last clip so far. Return every join's cost. Why: the user sees one best-guess order, with each split shown and scored.

**Example to try:** [examples/series-order/run.py](examples/series-order/run.py) contains a Python port of `orderSeries`. It cuts a 20 s Mandelbrot zoom into 8 clips and a 12 s Game of Life run into 4, with uneven lengths, names them `clip_01` to `clip_12` in shuffled order, and orders them.

```text
group: clip_08=zoom#1 clip_10=zoom#2 clip_03=zoom#3 clip_11=zoom#4 clip_01=zoom#5 clip_05=zoom#6 clip_12=zoom#7 clip_09=zoom#8
group: clip_04=life#1 clip_02=life#2 clip_06=life#3 clip_07=life#4
  clip_08=zoom#1     -> clip_10=zoom#2     cost   1.81 steps  confident
  clip_10=zoom#2     -> clip_03=zoom#3     cost   2.18 steps  confident
  clip_03=zoom#3     -> clip_11=zoom#4     cost   1.90 steps  confident
  clip_11=zoom#4     -> clip_01=zoom#5     cost   1.45 steps  confident
  clip_01=zoom#5     -> clip_05=zoom#6     cost   1.39 steps  confident
  clip_05=zoom#6     -> clip_12=zoom#7     cost   1.25 steps  confident
  clip_12=zoom#7     -> clip_09=zoom#8     cost   1.09 steps  confident
  clip_09=zoom#8     -> clip_04=life#1     cost 107.91 steps  guess (group boundary)
  clip_04=life#1     -> clip_02=life#2     cost   0.53 steps  confident
  clip_02=life#2     -> clip_06=life#3     cost   0.50 steps  confident
  clip_06=life#3     -> clip_07=life#4     cost   0.41 steps  confident
confident joins: 10, wrong: 0; true neighbour pairs reproduced: 10/10
```

The labels after `=` are the answer key (source and true position), used only for the check.

**Where the code lives.** Branch `merge-loop-cut`, commit `b270f8d0`: `src/common/seriesOrder.ts` (`orderSeries`, with tests); scorer `tools/series/series-score.ts`. Wired to an "Open as series" action on branch `series`, commit `394a4505` (work in progress), and used by Autojoin in the edit model, `c4530d78` (`src/renderer/src/engine/editModel.ts`; results in [findings 7.2](findings.md#72-the-edit-model-autojoin-remove-loops-cut-photos)).

**Known limits.** Tested on synthetic motion only; real clips with camera shake, cuts inside a clip or different encodes are expected to score lower. A short gap in the recording (0.3 s) scored 6.3 steps, close to the 4-step threshold, so it became a group boundary. Guesses between unrelated recordings have no right answer.

## 4. Several files as one item (ffconcat, materialising what must be re-encoded, the list as one clip)

**Idea.** An ffconcat script is already "a list of parts read as one input", and LosslessCut opens, plays, seeks, thumbnails and analyses one as a single file. Whole parts that match are played and exported straight through it. A part that needs a time range, a different format or a still image is first turned into a small matching file, and the list points at that file instead. The same mechanism lets a whole list of clips play as one clip, with export frames identical to what the player shows.

**Steps.**

1. **Write the item as an ffconcat with absolute paths and a `duration` line per part.** Why: without `duration` the item probes with no duration and opens black ([findings 7](findings.md#7-one-item-made-of-many-files)).
2. **Open every ffconcat input with `-f concat -safe 0`, and only those.** Why: absolute paths and names with spaces are refused ("Unsafe file name") without `-safe 0`, and ffmpeg rejects `-safe 0` on other inputs (exit 8).
3. **Export in the first part's format and extension.** Why: the item is otherwise detected as format `concat`, which ffmpeg can't write, and export fails ([7](findings.md#7-one-item-made-of-many-files)).
4. **Use whole matching parts as they are.** Why: what the player decodes from the item and a stream-copy export of it are the same frames (765/765, 725/725 and 18,000/18,000 in the app).
5. **Do not use `inpoint`, and use `outpoint` only for end-trims without B-frames.** Why: `inpoint` with stream copy starts at the wrong frame, and `outpoint` keeps extra frames with B-frames ([4](findings.md#4-trims)). The app's standard keyframe-cut export of an item also reaches across part boundaries (92 frames where the part has 69).
6. **Materialise any other piece:** re-encode it to match the copied parts exactly as in method 1 (trim by frame number, same profile, level, time base and audio format, `sps-id=1`), write it to a temp folder, and point the list at it. Cache it by source path, range and target. Why: only that piece pays for re-encoding, and reordering the list doesn't re-encode it again.
7. **Normalise mismatched parts and pre-render stills the same way before listing them.** Why: the concat demuxer silently drops a part with another codec, copies mixed sizes into one stream, and errors on a raw still.
8. **Export the list with the video copied and the audio encoded once** (method 1, step 6).

**Example to try:** [examples/ffconcat-item/run.sh](examples/ffconcat-item/run.sh). Three matching clips (H.264 with B-frames, a keyframe every 1 s) in a folder whose name contains a space are written as one ffconcat item. The script probes it with and without `-safe 0`, compares the item's decode with its export and with the sources, then asks for the second clip from 0.5 s on, once with `inpoint` and once by materialising that piece.

```text
ffmpeg: ffmpeg version 9.0.2-1-9.0.2 Copyright (c) 2000-2026 the FFmpeg developers
probe without -safe 0: [concat @ 0x...] Unsafe file name '<workdir>/my clips/c1.mp4'
probe with -f concat -safe 0: duration 6.000000 s
player vs export: identical (180 frames); export vs the three source files: identical
inpoint 0.5 with stream copy: 166 frames (want 165); c2's part starts at its frame 14 (want 15)
materialised: 165 frames (want 165), copied parts identical, piece vs source frames 15-59 PSNR average:42.299537 dB
```

**Where the code lives.** Branch `virtual-clips`: `66fb45db` (export in the first part's format; `src/renderer/src/util/ffconcat.ts` parser and writer), `8605aec6` (`getInputArgs` in `src/common/util.ts`, applied at 21 call sites), `85f35179` (group and ungroup in the batch list, `#llc-item` comment lines so ungroup restores the original rows exactly). Branch `series`: `394a4505` (`prepareConcatPieces` and `exportGroupPieces`, first in `src/renderer/src/hooks/useFfmpegOperations.ts`, moved in `552f95bd` to `src/renderer/src/engine/assemble.ts`, `createAssembler`), `4a7a139a` (`src/renderer/src/hooks/useEditList.ts`: the whole batch list as one hidden ffconcat), `eb909938` (`getListReferenceIndex` in `src/renderer/src/util/concat.ts`: the format most clips share), `7f7dec32` and `37cccef6` (the sequence player below).

**Playing the list.** On branch `series` the list plays at full quality through a sequence player instead of LosslessCut's FFmpeg-assisted preview: each part is stream copied to fragmented MP4, one stream per track, and appended to a MediaSource with one SourceBuffer per track, each part placed by its own first shown frame (`src/renderer/src/engine/sequencePlayer.ts`, `engine/sequencePlan.ts`). How it works, the candidates that lost and why: [notes/sequence-player.md](notes/sequence-player.md). Measured in the app: the right first frame on selecting an item, 5 of 5 per run; every frame shown at part boundaries; but 3 to 8 frames dropped in the first seconds after play starts, while the player catches up with the app's clock ([findings 7.1](findings.md#71-playing-the-list-at-full-quality-sequence-player)).

**Known limits.** Where the sequence player can't be used (codecs MediaSource can't play), the preview falls back to LosslessCut's FFmpeg-assisted playback, which is lower quality and leaves a small dummy file beside the item; it landed about 0.1 s early when a row was selected. `7f7dec32` changed the stand-in audio it follows to 256-sample FLAC frames; whether that fixes the fallback's landing was not measured. Export is exact either way. The sequence player drops a few frames in the first seconds after play starts (above). If a part's file moves, the item breaks. The list takes the format most clips share; a tie goes to the one with more footage; with no two alike, the first clip's. Only the first video and audio track are kept. LosslessCut's timeline keyframe reader fails deep in a 300-clip list (`Failed to read keyframes`; only the keyframe marks are affected).

## 5. Exact keyframe (cut anywhere without re-encoding what follows)

**Idea.** A stream copy can only start at a keyframe because later frames are predicted from pictures before the cut. If the decoder is given exactly those pictures, losslessly, the frames from the cut on decode bit for bit as in the source. H.264 can carry raw samples (I_PCM macroblocks) in any profile, so the decoder's whole reference buffer at the cut can be rebuilt from raw pictures and hidden with an MP4 edit list. Nothing from the cut on is re-encoded.

**Where the tool lives.** The tool is published on its own as **idrcut**, <https://github.com/speckofthecosmos/idrcut>, under the MIT licence. Its code (`pcmcut.py`, `mux.py`, the CABAC tables of the H.264 specification), options, exit codes, limits, a worked example and a self-check are there. This package keeps only the description below and the measured results ([findings 8](findings.md#8-exact-keyframe)).

The steps describe tool version v6. Parts added in v4, v5 or v6 are marked; v3, v4, v5 and v6 were each checked independently, by a separate check run that did not write the tool ([findings 8.3, 8.6, 8.7, 8.8](findings.md#88-v6-independent-validation)). Later versions: 7 to 13 change some of these steps and add VP9 and AV1 modes; the idrcut repository describes them.

**Steps.**

1. **Parse every parameter set and slice header with ffmpeg itself:** `ffmpeg -i in.h264 -c copy -bsf:v trace_headers -f null -` gives each field's value and bit offset. Why: the header patches in step 5 must hit exact bit positions. (Since then: version 8 reads slice headers with a light parser and runs `trace_headers` on the parameter sets only, falling back to the full parse for any stream it does not cover; checked on the Linux test machine (ffmpeg-sw); see the idrcut repository.)
2. **Simulate the decoded picture buffer** (sliding window and MMCO 1), picture order count (types 0 and 2) and display order, to know which reference pictures are held when frame N is decoded, and which B-frames are displayed at or after N but decoded before the next anchor. Refuse what is not simulated: interlaced, POC type 1, other bit depths and chroma formats, slice groups, arbitrary slice order, SP/SI, redundant pictures, and long-term references, MMCO 2-6 and frame_num gaps unless (v4) they first occur after the first copied picture, no B picture follows while a synthesized picture can still be referenced, and the SPS allows gaps. Why: frame N+1 can reference pictures older than N. A raw copy of frame N alone drifts from N+1 on; the negative control in the worked example differs in 32 of 43 frames ([findings 8.1](findings.md#81-method)).
3. **Decode the source and take the exact reconstructed pictures** of every held reference and of those B-frames, matched to pictures by display index (v4: ffmpeg writes raw video into NUT with pts = display index, read through PyAV; a display index the decode does not output is refused). Why: v3 counted output frames, and on a stream that starts before its first recovery point ffmpeg skips pictures, so v3 filled PCM pictures from the wrong frames (re-check defect 1). (Since then: version 7 starts this decode at the last IDR before the pictures it needs, and from the first picture where that start could change a decoded sample; checked on the Linux test machine (ffmpeg-sw, chromium-headless); see the idrcut repository.)
4. **Write the synthesized pictures.** First a tiny hidden I_16x16 DC IDR of about 50 bytes by the v3 author's description (the idrcut repository's docs/CHECKS.md gives 3,606 bytes at 1280x720 and 8,166 at 1920x1080 with CAVLC, 195 and 403 bytes with CABAC, author-run) with POC 0 (v4: always; v3: only when frame N would otherwise be shown before the IDR). Then an all-I_PCM picture for each held reference, written as a P slice made of I_PCM macroblocks, CABAC (I_PCM per spec 9.3.4) or CAVLC to match the stream's PPS. Also PCM copies of the displayed B-frames, PCM copies of B pictures after the cut whose co-located reference was replaced, and a tiny all-P_Skip placeholder for each reference the original had already dropped with an MMCO, removed again by MMCO 1. Why: B-frame direct prediction reads the co-located picture's motion vectors, which a PCM picture lacks (class A in the first check); when frame N was shown before the synthesized IDR, the edit list started on a picture that is not a keyframe ("edit list: Missing key frame", class E), and the small IDR first, with PCM pictures written as P slices so ffmpeg does not take them for keyframes, removes that case (author's description; class E did not return in the v3 re-check); the placeholders keep the picture-number spacing that the stream's own MMCO commands rely on. A separate CAVLC PPS for the PCM pictures failed in ffmpeg with VideoToolbox (it passes on one parameter set), so the stream's own PPS is reused.
5. **Copy every slice from N on**, changing only `frame_num` and the POC low bits as fixed-width in-place patches, and keep the SEI, AUD and end-of-sequence units that follow. (v4) When the source carries picture-timing SEI, give every synthesized access unit one and the new IDR the source's last buffering-period SEI, with removal times rebuilt from the source's own SEI. (v5) When one raw picture is larger than the source's coded picture buffer, no timing can conform: write the files anyway, say so, and exit with code 4. (v6) Rebuild a picture that follows a PPS change against the PPS in force at that picture. (v6) A cut at N = 0 on a stream whose first picture is an IDR shown first is the source itself: copy every slice unchanged, adding only the SPS reorder declaration when the source lacks it (88 of 88 such cuts are copies of the source in the v6 validation). Why: the counters must continue from the synthesized pictures; slice data stays byte-identical (1,401 of 1,401 cases in the v3 re-check; 581 of 581, 900 of 900 and 546 of 546 in v5); Annex D requires the timing SEI when the source signals HRD.
6. **Mux to MP4 or MOV with the synthesized pictures at negative times**, using the source's own timestamps and its container pixel aspect ratio. The mov muxer turns the negative times into an edit list that decodes but doesn't show them. (v4) Space the synthesized access units in decode time by what their size needs under Annex A.3.1 d); (v5) keep the minimum gap between access units (A.3.1 a) while doing so. (v4) Copy audio from one packet before frame N's time, with the track's own edit list starting presentation at frame N's time; (v5) every audio track, placed where decoders play it when the source's audio timestamps are not contiguous, with the audio of a last-frame cut kept. (v6) Carry `mov_text` subtitles from the cue on screen at the cut; name every stream not carried (timecode and other data tracks, other subtitle formats, further video streams, chapters) in a warning and in `dropped_streams`, or refuse with `--refuse-dropped-streams` (exit 3, nothing written); the language tags of carried tracks are not kept (since then: kept since version 7, checked on the Linux test machine (ffmpeg-sw, chromium-headless); see the idrcut repository). (v6) Mark the first access unit and every copied IDR as sync samples, and widen a decode interval only where the tool's own arithmetic made it shorter than both the minimum and the source's interval. (v6) Under `--match-implicit-priming`, show frame N from time 0, held D longer, every later picture D later. Why: this is the only hiding method built; Matroska and MPEG-TS show the hidden pictures ([findings 8.4](findings.md#84-limits)). A raw PCM picture can be up to about 4 times larger than a level's per-access-unit limit allows at one frame interval (4.02x measured in the first check); spacing them in decode time meets the limit without changing level or profile (0 violations in 577 sampled cuts in v4, checked independently).

**Worked example.** idrcut's `examples/run.sh` makes a source with the settings of check source `s08` (x264, 3 B-frames with a normal pyramid, weighted prediction, 4 references; passed at all 90 cut points in the v3 re-check) plus a 48 kHz AAC tone: 512x288, 30 fps, 90 frames, one keyframe. It cuts at display frame 47. Run on the v5 tool files during the check (the same steps, with the files in another folder), it printed the following, identically with bitstring 4.4.0 and 5.0.0 (checked independently; run again on v6 with both bitstring versions: 43 of 43 frames identical, 0 decoder warnings, negative control 32 frames differ, MKV 45 frames):

```text
ffmpeg: ffmpeg version 9.0.2-1-9.0.2 Copyright (c) 2000-2026 the FFmpeg developers
synthesized pictures: ['IDR-dc', 'Pr43', 'Dr41', 'Pr47', 'Br45'] | hidden: 4 | bytes added: 667121 | kept slices patched: 42
cut.mp4: 43 frames shown (want 43); frames N..end vs source: identical
decoder warnings decoding cut.mp4: 0
audio: aac copied, 69 packets, starts 1472 samples before the cut (pre-roll), cut-time rounding 0.0 us
negative control (frame N only): frames differing from source: 32
same cut remuxed to MKV: 45 frames shown (want 43)
```

Reading the plan: `IDR-dc` is the tiny I_16x16 IDR; for the others the letter is the source picture's type (P, B, I) or D for a P_Skip placeholder, `r` or `n` is reference or non-reference, and the number is its display index; `mmco[...]` marks a picture carrying a memory-management command. Frame N itself is carried as a raw (I_PCM) picture here (`Pr47`), which is lossless. The MKV line shows the container limit: 2 of the 4 hidden pictures are shown there.

**The check harness in this package.** `tools/pcm-keyframe-validate/` (`validate.py`, `final.py`, `conformance.py`, `conformance2.py`, `containers.py`, `mincr4.py`, `hrdcheck.py`, `repro.sh A..G`, `run-all.sh`, and the audio and Chromium checks) is the independent check; it needs a copy of the tool beside it. `tools/pcm-keyframe-spike/` holds the decoder-matrix scripts used during development (`verify.py`, `run-matrix.py`, `chromium/`, `avf-md5.swift`). A production version would need a C or TypeScript port: CABAC I_PCM writer, parameter-set and slice-header parsing, reference-buffer simulation (MMCO, long-term references, field pictures), POC types 0, 1 and 2.

**Results and limits**, with their status ([findings 8.3 to 8.8](findings.md#88-v6-independent-validation)):

- **Independently validated, v6.** Every full-check set (main matrix, further sources, three flag variants, N = 0 on every source): 2,888 cuts attempted, 2,541 produced, 0 produced cuts with a wrong frame, each compared in four decoders and 221 of them also in Chromium; 17 cuts of one stream exit 4 with the HRD warning. No regression from v5. The five v5 defects fixed: subtitles carried and every other stream named; no decode interval made short by the tool; frame N shown at time 0 under `--match-implicit-priming`; the warning names Chromium; the docstring. The review fixes confirmed: sync samples, a PPS change after the copy point, cut time on long files, a damaged stream.
- **Checked independently, v5.** Main matrix: 1,502 cuts attempted, 1,405 produced, frames from N on identical in every conclusive MP4 decoder in 1,403 (the other 2 a harness timing case, exact against a correctly timed reference). No regression from v4 in frames, timestamps or bytes. The six v4 defects: four fixed (every audio track carried; the minimum decode-time gap; audio on sources with non-contiguous timestamps, in ffmpeg and AVFoundation; audio of last-frame cuts), and two now stated limits with a warning or exit code (AAC without an edit list; HRD that cannot conform).
- **Checked independently, v4.** Over three sets, 4,396 cuts attempted, 2,213 produced, and no wrong frame in any decoder tested; the size limit met in 577 of 577 sampled cuts, at a cost of up to 0.50 s of extra decode lead (median 12 ms).
- **Open defects in v5**, as the validator found them, all fixed in v6: subtitle, timecode and data streams dropped without a warning; a decode-time interval one tick short between two copied pictures on one source (8 cuts); with `--match-implicit-priming`, AVFoundation's image generator cannot make a picture at time 0; the warning for non-contiguous audio timestamps did not say that Chromium plays such a cut about 52 ms off its source; `mux.py`'s docstring was out of date.
- **Open defects in v6**, as the validator found them (none gives a wrong frame or wrong sync): the language tags of audio and subtitle tracks are lost without a warning (since then: kept since version 7, checked on the Linux test machine (ffmpeg-sw, chromium-headless)); with `--audio-preroll=2`, D under `--match-implicit-priming` reaches 69.2 ms, above the stated bound of 46.5 ms that holds at the default pre-roll; idrcut's size per cut at 1080p was the minimum, not typical; the Chromium figure in the non-contiguous-timestamp warning is computed from the stamps, not measured.
- **Limits that hold** (checked independently): hiding works only in MP4/MOV; for H.264, progressive 8-bit 4:2:0 only, everything else refused; when one raw picture is larger than the source's coded picture buffer no HRD timing can conform (exit 4); ffmpeg and AVFoundation disagree on an AAC track without an edit list by 2,112 samples, and a cut can match only one of them by default. Each cut adds about 0.67 MB here at 512x288; on x264-default clips, 4.17-5.56 MB at 720p and 9.45-15.75 MB at 1080p (v6). Later versions: the tool also has a VP9 profile 0 mode (versions 12 to 12.2 checked on the Linux test machine (ffmpeg-sw-vp9, libvpx-vp9, chromium-headless), the crafted start of 12.3 checked on Mac (ffmpeg-sw (vp9, libvpx-vp9), chromium-headless)) and an AV1 mode (versions 13 to 13.3 checked on Mac (ffmpeg-libdav1d, aomdec-libaom-3.12.1, chromium-headless), 13.4 and 13.4.1 checked on Mac (ffmpeg-libdav1d, libaom-v3.12.1-aomdec, chromium-headless)), and since version 11.8 it takes H.264 in Matroska/WebM and MPEG-TS by remuxing it to MP4 first (checked on Mac (ffmpeg-sw)); the tool has since moved to 11.8.3 for H.264, 12.4.1 for VP9 and 13.6 for AV1; see the idrcut repository's docs/CHECKS.md.
- **Author-run only:** the audio of 11 of 32 v4 cuts is not bit-identical to the source's decode after the cut (sync unaffected); the CABAC tables, checked value by value against x264's, gave 355 of 355 byte-identical cuts.
- **Untested:** hardware and TV decoders, AVPlayer itself, HE-AAC, MP3, an independent HRD verifier, AC-3, E-AC-3 and ALAC audibility in Chromium, HRD on sources without VUI timing, subtitles outside ffmpeg, `--match-implicit-priming` on other sources and in Chromium, per-stream metadata other than the language tag. Current limits: the idrcut README; options: the idrcut repository's docs/CHECKS.md.

---

Every example output in sections 1 to 4 was produced by running the example from a copy of its own folder, into a clean work folder, with both ffmpeg builds named at the top. The output in section 5 is the worked example of the idrcut repository at tool version v5.
