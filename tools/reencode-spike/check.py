import json, subprocess, sys, re, os
FFD='merge-reencode/ffmpeg/darwin-arm64/'
P=json.load(open(os.path.dirname(os.path.abspath(__file__))+'/probe.json'))
fps=30
def segdur(f): return round(f['duration']*fps)/fps
out=sys.argv[1]; n=int(sys.argv[2]) if len(sys.argv)>2 else len(P)
P=P[:n]
cum=[0]
for f in P: cum.append(cum[-1]+segdur(f))
noaud=[i for i,f in enumerate(P) if not any(s['codec_type']=='audio' for s in f['streams'])]
r=subprocess.run([FFD+'ffmpeg','-v','error','-i',out,'-f','null','-'],capture_output=True,text=True)
print(out,'decode errors:',len(r.stderr.strip().splitlines()), r.stderr[:300])
pr=json.loads(subprocess.check_output([FFD+'ffprobe','-v','error','-show_entries','stream=codec_type,duration,nb_frames:format=duration','-of','json',out]))
print('expected',round(cum[-1],3),'streams',[(s['codec_type'],s.get('duration'),s.get('nb_frames')) for s in pr['streams']],'format',pr['format']['duration'])
r=subprocess.run([FFD+'ffmpeg','-hide_banner','-i',out,'-map','0:a','-af','silencedetect=n=-50dB:d=0.5','-f','null','-'],capture_output=True,text=True)
starts=[float(x) for x in re.findall(r'silence_start: ([\d.]+)',r.stderr)]
ends=[float(x) for x in re.findall(r'silence_end: ([\d.]+)',r.stderr)]
devs=[]
for k,i in enumerate(noaud):
    if k<len(starts): devs.append((i,round(starts[k]-cum[i],3), round(ends[k]-cum[i+1],3) if k<len(ends) else None))
print('silences found',len(starts),'expected',len(noaud))
print('audio join deviation (start,end) first/last:',devs[:2],devs[-2:])
print('max |dev|', max(max(abs(a),abs(b or 0)) for _,a,b in devs))
# video: scene cuts near boundaries of no-audio clips
r=subprocess.run([FFD+'ffmpeg','-hide_banner','-i',out,'-map','0:v','-vf',"select='gt(scene,0.15)',metadata=print:key=lavfi.scene_score",'-f','null','-'],capture_output=True,text=True)
cuts=[float(x) for x in re.findall(r'pts_time:([\d.]+)',r.stderr)]
vdev=[]
for i in noaud:
    for b in (cum[i],cum[i+1]):
        near=min(cuts,key=lambda c:abs(c-b)) if cuts else None
        vdev.append(round(near-b,3))
print('video cut deviation at those joins: max |dev|',max(abs(x) for x in vdev), 'n',len(vdev))
