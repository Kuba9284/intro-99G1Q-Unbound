"""End-to-end checks against dist/index.html (file://, network blocked). Software WebGL: not a speed test."""
import sys, io, json, hashlib, time, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shot import *
import numpy as np
from PIL import Image

results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

with sync_playwright() as p:
    s = Session(p, 640, 360); pg = s.page
    ev = pg.evaluate
    ev("window.__done=[]; addEventListener('casinointro:complete', e => __done.push(e.detail))")
    state = lambda: ev("CasinoIntro.state"); now = lambda: ev("CasinoIntro.time")

    # ---- audio: synthesise and measure loudness on the timeline
    a = ev("""(async()=>{const t0=performance.now(); const b=await __intro.renderAudio(); const L=b.getChannelData(0), R=b.getChannelData(1), sr=b.sampleRate;
      const rms=(x,y)=>{let s=0,n=0;for(let i=x*sr|0;i<(y*sr|0)&&i<L.length;i++){s+=(L[i]*L[i]+R[i]*R[i])/2;n++}return Math.sqrt(s/n)};
      let peak=0; for(let i=0;i<L.length;i++) peak=Math.max(peak,Math.abs(L[i]),Math.abs(R[i]));
      const w={pre:[0,0.18],rumble:[0.3,0.9],surprise:[3.65,3.85],metal:[4.8,5.0],silence:[6.87,6.97],sprint:[7.0,7.2],impact:[8.0,8.2],sweep:[9.0,9.4],sting:[11.0,11.3],late:[12.6,13.0],end:[14.95,15.0]};
      const o={peak, ms: performance.now()-t0, dur:b.duration}; for(const k in w) o[k]=rms(...w[k]); return o;})()""")
    print('audio', {k: round(v, 4) for k, v in a.items()})
    check('audio silent before 0.2 s', a['pre'] < 0.001)
    check('rumble, accents, impact and sting present', min(a['rumble'], a['surprise'], a['metal'], a['impact'], a['sweep'], a['sting']) > 0.01)
    check('near-silence just before sprint', a['silence'] < 0.35 * a['sprint'] and a['silence'] < 0.02, f"{a['silence']:.4f} vs {a['sprint']:.4f}")
    check('sound mostly settled by 12.6 s', a['late'] < 0.3 * a['sting'])
    check('no clipping', a['peak'] < 1.0, f"peak {a['peak']:.2f}")

    # ---- playback controls (real clicks)
    check('starts idle', state() == 'idle')
    pg.click('text=Play intro'); pg.wait_for_timeout(2500)
    t1 = now(); check('Play advances time', state() == 'playing' and t1 > 1.0, f't={t1:.2f}')
    check('editor hidden during playback', not pg.is_visible('.panel') and not pg.is_visible('.start'))
    pg.keyboard.press(' '); a1 = now(); pg.wait_for_timeout(800)
    check('Pause holds time', state() == 'paused' and abs(now() - a1) < 1e-6)
    pg.keyboard.press(' '); pg.wait_for_timeout(1200); check('Resume continues from pause point', state() == 'playing' and now() > a1, f'{a1:.2f} -> {now():.2f}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check('Esc skips to end', state() == 'ended' and abs(now() - 15) < 0.01)
    check('completion event fired (skipped)', ev("__done") == [{'skipped': True}])
    check('Replay button offered', pg.is_visible('.after button'))
    pg.click('.after button'); pg.wait_for_timeout(1500); check('Replay restarts from zero', state() == 'playing' and 0 < now() < 4, f't={now():.2f}')
    ev("CasinoIntro.seek(14.2); CasinoIntro.resume()"); pg.wait_for_function("CasinoIntro.state==='ended'", timeout=20000)
    check('natural end fires completion', ev("__done").pop() == {'skipped': False})
    ev("CasinoIntro.reset()"); check('Reset returns to start screen', state() == 'idle' and now() == 0 and pg.is_visible('.start'))

    # ---- determinism: same time, same pixels, whatever was drawn in between
    pix = lambda t: hashlib.sha1(ev(f"(()=>{{__intro.renderAt({t}); return document.getElementById('stage').toDataURL()}})()").encode()).hexdigest()
    times = [2.4, 3.9, 5.6, 6.8, 7.3, 7.9, 9.3, 11.2, 14.0]
    first = {t: pix(t) for t in times}; [pix(t) for t in (0, 15, 8.4, 4.4)]
    diff = [t for t in reversed(times) if pix(t) != first[t]]
    check('replay is pixel-identical at 9 timestamps', not diff, f'differs at {diff}' if diff else '')
    black = ev("(()=>{__intro.renderAt(8.2); const c=document.createElement('canvas'); c.width=320;c.height=180; const g=c.getContext('2d'); g.drawImage(document.getElementById('stage'),0,0,320,180); return g.getImageData(0,0,320,180).data.reduce((m,v,i)=>i%4<3&&v>m?v:m,0)})()")
    check('title completely invisible at 8.2 s', black == 0, f'max pixel {black}')
    info = []
    for t in (2.4, 7.3, 11.0):
        ev(f"__intro.renderer.info.autoReset=false; __intro.renderer.info.reset(); __intro.renderAt({t})")
        info.append((t, ev("__intro.renderer.info.render.calls"), ev("__intro.renderer.info.render.triangles")))
    print('cost per frame (t, draw calls, triangles):', info); ev("__intro.renderer.info.autoReset=true")

    # ---- resizing
    for name, w, h in [('portrait', 420, 760), ('ultrawide', 1200, 440), ('desktop', 1280, 720)]:
        pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(500)
        ok = ev("[__intro.renderer.domElement.clientWidth, __intro.renderer.domElement.clientHeight]") == [w, h]
        check(f'resize {name} {w}x{h}', ok)
        for t in (2.4, 11.2):
            pg.add_style_tag(content='#ui{display:none}') if False else None
            ev(f"__intro.renderAt({t}); document.getElementById('ui').style.display='none'"); s.shot(f'/tmp/r_{name}_{t}.png'); ev("document.getElementById('ui').style.display=''")

    # ---- editor
    pg.click('text=Customize'); check('editor opens', pg.is_visible('.panel'))
    title = pg.locator('label:has-text("Game title") input'); title.fill('LUCKY ŻÓŁW'); pg.wait_for_timeout(600)
    check('title edit applies', ev("__intro.cfg.branding.gameTitle") == 'LUCKY ŻÓŁW')
    s.shot('/tmp/editor.png')
    pg.click('summary:has-text("Timeline")'); n = pg.locator('label:has-text("Sweep duration") input'); n.fill('4'); n.press('Tab')
    check('timing edit rebuilds timeline', ev("__intro.tl.sweepEnd") == 12.4)
    pg.set_input_files('label:has-text("Own title font") input', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'); pg.wait_for_timeout(800)
    check('custom font loads', ev("__intro.cfg.branding.font").startswith('own-'), ev("document.querySelector('.status').textContent"))
    import struct
    def glb():
        pos = struct.pack('<9f', -1,0,0, 1,0,0, 0,2,0)
        j = json.dumps({'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0}],'meshes':[{'primitives':[{'attributes':{'POSITION':0}}]}],
            'accessors':[{'bufferView':0,'componentType':5126,'count':3,'type':'VEC3','min':[-1,0,0],'max':[1,2,0]}],
            'bufferViews':[{'buffer':0,'byteLength':36}],'buffers':[{'byteLength':36}]}).encode()
        j += b' ' * (-len(j) % 4)
        return struct.pack('<III', 0x46546C67, 2, 12+8+len(j)+8+36) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', 36, 0x004E4942) + pos
    pg.click('summary:has-text("Slot machine")')
    pg.set_input_files('label:has-text("Own model") input', files=[{'name': 'machine.glb', 'mimeType': 'model/gltf-binary', 'buffer': glb()}]); pg.wait_for_timeout(1500)
    check('custom .glb replaces the cube', 'loaded' in ev("document.querySelector('.status').textContent"), ev("document.querySelector('.status').textContent"))
    with pg.expect_download() as d: pg.click('text=Export JSON')
    exported = json.load(open(d.value.path())); check('export JSON', exported['timing']['lightSweepDuration'] == 4)
    exported['branding']['gameTitle'] = 'IMPORTED'
    pg.set_input_files('input[accept=".json"]', files=[{'name': 'c.json', 'mimeType': 'application/json', 'buffer': json.dumps(exported).encode()}]); pg.wait_for_timeout(700)
    check('import JSON', ev("__intro.cfg.branding.gameTitle") == 'IMPORTED')
    pg.reload(); pg.wait_for_function("window.CasinoIntro"); check('settings persist across reload', ev("__intro.cfg.branding.gameTitle") == 'IMPORTED')
    pg.click('text=Customize'); pg.click('text=Restore defaults'); pg.wait_for_timeout(700)
    check('restore defaults', ev("__intro.cfg.branding.gameTitle") == '99G1Q' and ev("__intro.cfg.timing.lightSweepDuration") == 2.4)
    pg.keyboard.press('Escape'); check('Esc closes editor and returns to Play screen', not pg.is_visible('.panel') and pg.is_visible('.start'))

    # ---- the sweep itself, with flare, bloom, grain and vignette off so only lit geometry remains
    ev("document.getElementById('ui').style.display='none'; const c=__intro.cfg; c.lighting.lensFlare=0; c.lighting.bloomIntensity=0; c.effects.grain=0")
    def cols(t):
        ev(f"__intro.renderAt({t})")
        a = np.asarray(Image.open(io.BytesIO(pg.screenshot())).convert('L'))
        return a.max(axis=0)
    full = np.where(cols(11.5) > 12)[0]; L, R = full[0], full[-1]
    front = {}
    for t in (8.2, 8.4, 8.7, 9.2, 9.8, 10.4, 10.8):
        lit = np.where(cols(t) > 12)[0]
        front[t] = 0.0 if not len(lit) else round(float((lit[-1] - L) / (R - L)), 2)
    print('lit front as a fraction of title width:', front)
    check('dark at 8.2 and 8.4, then advances left to right', front[8.2] == 0 and front[8.4] == 0 and 0 < front[8.7] < front[9.2] < front[9.8] <= front[10.4])
    check('leftmost letters lit by 8.7, centre by 9.2, all by 10.4', front[8.7] > 0.05 and front[9.2] >= 0.5 and front[10.4] >= 0.98)
    seen = np.zeros(R + 1 - L, bool); dropped = 0
    for i in range(0, 25):
        c = cols(round(8.4 + i * 0.1, 2))[L:R + 1]
        dropped = max(dropped, int((seen & (c < 8)).sum())); seen |= c > 40
    check('letters stay lit after the pass (slivers of side face excepted)', dropped <= 0.02 * (R - L), f'{dropped} of {R - L} columns dim')

    check('no console errors or warnings', not s.problems(), str(s.problems()[:4]))
    check('no network requests', not s.network, str(s.network[:3]))
print(f'{sum(results)}/{len(results)} checks passed')
