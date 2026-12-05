# Exact-keyframe decoder matrix

Scripts that decode the exact-keyframe tool's output with ffmpeg, AVFoundation and Chromium and compare frames. The tool itself (`pcmcut.py`, `mux.py`, `cabac_tables.json`) is in its own repository; put a copy beside these scripts to run them. These scripts and the check harness in `../pcm-keyframe-validate/`, which also looks for the tool here, were built against tool versions 1 and 3 to 6 (findings section 8). The FFmpeg and x264 source files read while writing the tool are not included.
