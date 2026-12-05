# Frame-exact check (a loop's copy of the expected frame, one or more periods later, counts as the same picture): every output frame must be the expected source frame (loops: expectedRanges in order; others: all frames).
# usage: exact.py <output> <fixture rel path>...   (only for merges where the output has the inputs' size, i.e. no scaling)
import subprocess, sys, json
B='lossless-cut/ffmpeg/darwin-arm64'; F='fixtures'
man={m['file']:m for m in json.load(open(F+'/MANIFEST.json'))['files']}
def thumbs(p):
    raw=subprocess.run([B+'/ffmpeg','-v','error','-i',p,'-an','-vf','scale=16:32,format=gray','-fps_mode','passthrough','-f','rawvideo','-'],capture_output=True,check=True).stdout
    return [raw[i:i+512] for i in range(0,len(raw)-511,512)]
import os
VERBOSE=os.environ.get("VERBOSE")
def d(a,b): return sum(abs(x-y) for x,y in zip(a,b))
out=thumbs(sys.argv[1]); pos=0; bad=0; total_expected=0
for rel in sys.argv[2:]:
    src=thumbs(F+'/'+rel); ranges=man[rel]['expected'].get('expectedRanges') or [[0,len(src)]]
    exp=[i for a,b in ranges for i in range(a,b)]; total_expected+=len(exp)
    wrong=0
    for k,i in enumerate(exp):
        if pos+k>=len(out): wrong+=1; continue
        got=min(range(len(src)),key=lambda j:d(out[pos+k],src[j]))
        per=man[rel]['expected'].get('periodFrames') or 10**9
        if got%per!=i%per and d(src[got],src[i])>0:
            wrong+=1
            if len(sys.argv)>0 and VERBOSE: print(f"   out {pos+k}: want src {i} got {got}; diff to want {d(out[pos+k],src[i])}, to got {d(out[pos+k],src[got])}, want-vs-got {d(src[i],src[got])}")
    print(f'{rel}: expected {len(exp)} frames from {ranges}, wrong {wrong}')
    bad+=wrong; pos+=len(exp)
print(f'TOTAL output frames {len(out)}, expected {total_expected}, wrong {bad}')
