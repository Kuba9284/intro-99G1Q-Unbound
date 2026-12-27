"""Renders dist/index.html frame by frame (deterministic) plus its synthesised soundtrack into preview.mp4."""
import sys, base64, pathlib, subprocess
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shot import *
out = pathlib.Path('/tmp/preview'); out.mkdir(exist_ok=True)
FPS = 30
with sync_playwright() as p:
    s = Session(p, 960, 540); ev = s.page.evaluate
    wav = ev("""(async()=>{const b=await __intro.renderAudio(), n=b.length, sr=b.sampleRate;
      const v=new DataView(new ArrayBuffer(44+n*4)), w=(o,t)=>[...t].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
      w(0,'RIFF'); v.setUint32(4,36+n*4,true); w(8,'WAVEfmt '); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,2,true);
      v.setUint32(24,sr,true); v.setUint32(28,sr*4,true); v.setUint16(32,4,true); v.setUint16(34,16,true); w(36,'data'); v.setUint32(40,n*4,true);
      const L=b.getChannelData(0), R=b.getChannelData(1);
      for(let i=0;i<n;i++){v.setInt16(44+i*4,Math.max(-1,Math.min(1,L[i]))*32767,true); v.setInt16(46+i*4,Math.max(-1,Math.min(1,R[i]))*32767,true);}
      return await new Promise(r=>{const f=new FileReader(); f.onload=()=>r(f.result.split(',')[1]); f.readAsDataURL(new Blob([v.buffer]))});})()""")
    (out / 'a.wav').write_bytes(base64.b64decode(wav))
    frames = round(ev("__intro.tl.duration") * FPS)
    for i in range(frames + 1):
        url = ev(f"(()=>{{__intro.renderAt({i / FPS}); return document.getElementById('stage').toDataURL('image/jpeg', 0.94)}})()")
        (out / f'{i:04d}.jpg').write_bytes(base64.b64decode(url.split(',')[1]))
        if i % 60 == 0: print('frame', i, flush=True)
    print('problems', s.problems(), 'network', s.network)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', str(out / '%04d.jpg'), '-i', str(out / 'a.wav'),
    '-c:v', 'libx264', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', '/tmp/preview/99G1Q-intro-preview.mp4'], check=True)
print('done')
