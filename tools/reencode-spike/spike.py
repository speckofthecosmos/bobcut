import json, subprocess, sys, os, time, re
FF='merge-reencode/ffmpeg/darwin-arm64/ffmpeg'
S=os.path.dirname(os.path.abspath(__file__))
P=json.load(open(S+'/probe.json'))
N=int(os.environ.get('N', len(P)))
P=P[:N]
W,H,FPS,AR='1280','720','30',48000
FPSN=30
def vs(f): return next((s for s in f['streams'] if s['codec_type']=='video'),None)
def as_(f): return next((s for s in f['streams'] if s['codec_type']=='audio'),None)
def segdur(f): return round(f['duration']*FPSN)/FPSN  # frame-aligned
def vchain(i,f,d):
    return (f"[{i}:v:0]scale=w='iw*sar':h=ih,scale={W}:{H}:force_original_aspect_ratio=decrease,"
            f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={FPS},format=yuv420p,"
            f"tpad=stop_mode=clone:stop_duration={d},trim=end={d},setpts=PTS-STARTPTS")
def achain(i,f,d):
    if as_(f) is None:
        return f"anullsrc=r={AR}:cl=stereo,atrim=end={d}"
    return f"[{i}:a:0]aresample={AR},aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=end={d},asetpts=PTS-STARTPTS"
venc=['-c:v','libx264','-b:v',str(int(2687936*1.2)),'-c:a','aac','-b:a','128k']
def shape_a(files, out, inputs_offset=0):
    parts=[];labels=[]
    for i,f in enumerate(files):
        d=segdur(f)
        parts.append(f"{vchain(i,f,d)}[v{i}]"); parts.append(f"{achain(i,f,d)}[a{i}]"); labels.append(f"[v{i}][a{i}]")
    graph=';\n'.join(parts)+';\n'+''.join(labels)+f"concat=n={len(files)}:v=1:a=1[vout][aout]"
    gp=out+'.filtergraph.txt'; open(gp,'w').write(graph)
    args=[FF,'-hide_banner','-nostdin']
    for f in files: args+=['-i',f['path']]
    args+=['-/filter_complex',gp,'-map','[vout]','-map','[aout]',*venc,'-movflags','+faststart','-f','mp4','-y',out]
    return args
if __name__=='__main__':
    mode=sys.argv[1]; out=sys.argv[2]
    if mode=='a':
        args=shape_a(P,out)
        print('cmdline chars', len(' '.join(args)), 'graph bytes', os.path.getsize(out+'.filtergraph.txt'))
        t=time.time(); r=subprocess.run(args,capture_output=True,text=True)
        print('rc',r.returncode,'wall',round(time.time()-t,1))
        lines=[l for l in re.split(r'[\r\n]',r.stderr) if 'time=' in l]
        print('progress lines',len(lines)); print(lines[:1], lines[-1:] if lines else '')
        if r.returncode: print(r.stderr[-3000:])
    print('expected total', sum(segdur(f) for f in P))

def shape_b_file(i,f,out):
    d=segdur(f)
    graph=f"{vchain(0,f,d)}[v];{achain(0,f,d)}[a]"
    return [FF,'-hide_banner','-nostdin','-i',f['path'],'-filter_complex',graph,'-map','[v]','-map','[a]',
            '-c:v','libx264','-b:v',str(int(2687936*1.2)),'-c:a','pcm_s16le','-f','matroska','-y',out]
def shape_b_concat(paths,out):
    lst=out+'.list.txt'
    open(lst,'w').write('\n'.join(f"file 'file:{p}'" for p in paths))
    return [FF,'-hide_banner','-nostdin','-f','concat','-safe','0','-i',lst,'-map','0:v','-map','0:a','-c:v','copy','-c:a','aac','-b:a','128k','-movflags','+faststart','-f','mp4','-y',out]
def run_b(out, conc):
    from concurrent.futures import ThreadPoolExecutor
    tmpdir=out+'.tmp'; os.makedirs(tmpdir,exist_ok=True)
    t=time.time()
    def one(x):
        i,f=x; o=f"{tmpdir}/{i:04d}.mkv"
        r=subprocess.run(shape_b_file(i,f,o),capture_output=True,text=True)
        if r.returncode: raise Exception(r.stderr[-2000:])
        return o
    with ThreadPoolExecutor(conc) as ex: outs=list(ex.map(one,enumerate(P)))
    t1=time.time()
    r=subprocess.run(shape_b_concat(outs,out),capture_output=True,text=True)
    warn=[l for l in r.stderr.splitlines() if 'dts' in l.lower() or 'error' in l.lower()]
    print('rc',r.returncode,'normalise wall',round(t1-t,1),'concat wall',round(time.time()-t1,1),'warn lines',len(warn), warn[:3])
