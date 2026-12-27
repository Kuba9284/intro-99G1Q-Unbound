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
      const w={pre:[0,0.18],swell:[1.4,1.9],surprise:[3.35,3.55],metal:[4.35,4.55],silence:[5.79,5.92],sprint:[6.0,6.2],passes:[6.9,8.0],reveal:[8.4,8.8],hold1:[11.0,11.5],hold2:[15.0,15.5],tail:[18.6,19.0],end:[19.95,20.0]};
      const o={peak, ms: performance.now()-t0, dur:b.duration}; for(const k in w) o[k]=rms(...w[k]); return o;})()""")
    print('audio', {k: round(v, 4) for k, v in a.items()})
    check('opening starts from near silence', a['pre'] < 0.002)
    check('swell, accents, passes, reveal and both holds audible', min(a[k] for k in ('swell','surprise','metal','passes','reveal','hold1','hold2')) > 0.02)
    check('near-silence just before sprint', a['silence'] < 0.35 * a['sprint'] and a['silence'] < 0.02, f"{a['silence']:.4f} vs {a['sprint']:.4f}")
    check('tail dies away', a['tail'] < 0.3 * a['hold2'] and a['end'] < 0.002)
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
    check('Esc skips to end', state() == 'ended' and abs(now() - 20) < 0.01)
    check('completion event fired (skipped)', ev("__done") == [{'skipped': True}])
    check('Replay button offered', pg.is_visible('.after button'))
    pg.click('.after button'); pg.wait_for_timeout(1500); check('Replay restarts from zero', state() == 'playing' and 0 < now() < 4, f't={now():.2f}')
    ev("CasinoIntro.seek(19.2); CasinoIntro.resume()"); pg.wait_for_function("CasinoIntro.state==='ended'", timeout=20000)
    check('natural end fires completion', ev("__done").pop() == {'skipped': False})
    ev("CasinoIntro.reset()"); check('Reset returns to start screen', state() == 'idle' and now() == 0 and pg.is_visible('.start'))

    # ---- determinism: same time, same pixels, whatever was drawn in between
    pix = lambda t: hashlib.sha1(ev(f"(()=>{{__intro.renderAt({t}); return document.getElementById('stage').toDataURL()}})()").encode()).hexdigest()
    times = [2.4, 3.9, 5.7, 6.4, 7.3, 8.6, 11.2, 13.45, 16.0]
    first = {t: pix(t) for t in times}; [pix(t) for t in (0, 20, 8.4, 4.4)]
    diff = [t for t in reversed(times) if pix(t) != first[t]]
    check('replay is pixel-identical at 9 timestamps', not diff, f'differs at {diff}' if diff else '')
    maxpix = lambda t: ev(f"(()=>{{__intro.renderAt({t}); const c=document.createElement('canvas'); c.width=320;c.height=180; const g=c.getContext('2d'); g.drawImage(document.getElementById('stage'),0,0,320,180); return g.getImageData(0,0,320,180).data.reduce((m,v,i)=>i%4<3&&v>m?v:m,0)}})()")
    opening = [maxpix(t) for t in (0, 0.7, 1.4, 1.98)]
    check('nothing at all on screen for the first 2 s', max(opening) == 0, str(opening))
    ev("__intro.cfg.lighting.haze=0; __intro.cfg.lighting.lensFlare=0")
    unlit = [maxpix(t) for t in (6.93, 7.3, 7.8, 8.34, 14.0)]
    check('lettering emits nothing while unlit (smoke and streak off)', max(unlit) == 0, str(unlit))
    ev("__intro.cfg.lighting.haze=1; __intro.cfg.lighting.lensFlare=1")
    # ---- layout: runner on the left, machine far off at the right and gone once the lettering starts
    where = lambda t, what: ev(f"(()=>{{__intro.renderAt({t}); const o=__intro.intro.{what}.root, c=__intro.camera; return o.getWorldPosition(c.position.clone()).project(c).x*0.5+0.5}})()")
    runner = [round(where(t, 'man'), 2) for t in (5.45, 5.96, 6.2, 6.4, 6.6, 6.749)]
    cube = [round(where(t, 'machine'), 2) for t in (5.45, 6.0, 6.749)]
    print('screen x of runner', runner, 'and machine', cube)
    check('machine sits at the far right during the run', min(cube) >= 0.87 and max(cube) - min(cube) < 0.02)
    check('runner starts left and never gets near the machine', runner[0] < 0.2 and runner[1:] == sorted(runner[1:]) and max(runner) < 0.62)
    shown = [ev(f"(()=>{{__intro.renderAt({t}); return __intro.intro.stage.visible}})()") for t in (6.93, 8.7, 11.0, 13.45, 16.0)]
    check('machine is not drawn once the lettering shots start', not any(shown), str(shown))
    ev("__intro.cfg.lighting.haze=1")
    mean = lambda t: ev(f"(()=>{{__intro.renderAt({t}); const c=document.createElement('canvas'); c.width=320;c.height=180; const g=c.getContext('2d'); g.drawImage(document.getElementById('stage'),0,0,320,180); return g.getImageData(0,0,320,180).data.reduce((m,v,i)=>i%4<3?m+v:m,0)/(320*180*3)}})()")
    level = [round(mean(t), 1) for t in (6.92, 7.35, 7.63, 7.95)]
    print('average brightness of the four passes before the first text', level)
    check('first two passes are far weaker than the next two', max(level[:2]) < 0.45 * min(level[2:]), str(level))
    early = [6.92, 7.35, 7.63, 7.95, 13.75, 14.0]
    before = [pix(t) for t in early]
    ev("window.__keep={...__intro.cfg.branding}; Object.assign(__intro.cfg.branding,{gameTitle:'HHHHH',subtitle:'IIIIIII'}); __intro.intro.applyConfig(__intro.cfg)")
    after = [pix(t) for t in early]
    ev("Object.assign(__intro.cfg.branding, __keep); __intro.intro.applyConfig(__intro.cfg)")
    check('the word cannot be read before the reveal (identical pixels whatever it says)', before == after,
          str([t for t, a, b in zip(early, before, after) if a != b]))
    info = []
    for t in (2.4, 6.4, 11.0):
        ev(f"__intro.renderer.info.autoReset=false; __intro.renderer.info.reset(); __intro.renderAt({t})")
        info.append((t, ev("__intro.renderer.info.render.calls"), ev("__intro.renderer.info.render.triangles")))
    print('cost per frame (t, draw calls, triangles):', info); ev("__intro.renderer.info.autoReset=true")

    # ---- resizing
    for name, w, h in [('portrait', 420, 760), ('ultrawide', 1200, 440), ('desktop', 1280, 720)]:
        pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(500)
        ok = ev("[__intro.renderer.domElement.clientWidth, __intro.renderer.domElement.clientHeight]") == [w, h]
        check(f'resize {name} {w}x{h}', ok)
        for t in (2.4, 11.2, 16.0):
            ev(f"__intro.renderAt({t}); document.getElementById('ui').style.display='none'"); s.shot(f'/tmp/r_{name}_{t}.png'); ev("document.getElementById('ui').style.display=''")

    # ---- editor
    pg.click('text=Customize'); check('editor opens', pg.is_visible('.panel'))
    title = pg.locator('label:has-text("First text") input'); title.fill('LUCKY ŻÓŁW'); pg.wait_for_timeout(600)
    check('title edit applies', ev("__intro.cfg.branding.gameTitle") == 'LUCKY ŻÓŁW')
    s.shot('/tmp/editor.png')
    pg.click('summary:has-text("Timeline")'); n = pg.locator('label:has-text("First speeds off") input'); n.fill('14'); n.press('Tab')
    check('timing edit rebuilds timeline', ev("__intro.tl.exit1") == 14)
    pg.set_input_files('label:has-text("Own font for first") input', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'); pg.wait_for_timeout(800)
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
    check('custom .glb replaces the slot machine', 'loaded' in ev("document.querySelector('.status').textContent"), ev("document.querySelector('.status').textContent"))
    with pg.expect_download() as d: pg.click('text=Export JSON')
    exported = json.load(open(d.value.path())); check('export JSON', exported['timing']['firstExit'] == 14)
    exported['branding']['gameTitle'] = 'IMPORTED'
    pg.set_input_files('input[accept=".json"]', files=[{'name': 'c.json', 'mimeType': 'application/json', 'buffer': json.dumps(exported).encode()}]); pg.wait_for_timeout(700)
    check('import JSON', ev("__intro.cfg.branding.gameTitle") == 'IMPORTED')
    pg.reload(); pg.wait_for_function("window.CasinoIntro"); check('settings persist across reload', ev("__intro.cfg.branding.gameTitle") == 'IMPORTED')
    pg.click('text=Customize'); pg.click('text=Restore defaults'); pg.wait_for_timeout(700)
    check('restore defaults', ev("__intro.cfg.branding.gameTitle") == '99G1Q' and ev("__intro.cfg.timing.firstExit") == 13.35)
    pg.keyboard.press('Escape'); check('Esc closes editor and returns to Play screen', not pg.is_visible('.panel') and pg.is_visible('.start'))

    # ---- the light itself, with smoke, streak, reflection, bloom and grain off so only lit geometry remains
    ev("document.getElementById('ui').style.display='none'; const c=__intro.cfg; c.lighting.lensFlare=0; c.lighting.bloomIntensity=0; c.lighting.haze=0; c.lighting.reflection=0; c.effects.grain=0; c.camera.pushIn=0")
    def cols(t):
        ev(f"__intro.renderAt({t})")
        a = np.asarray(Image.open(io.BytesIO(pg.screenshot())).convert('L'))
        return a.max(axis=0)
    for n, (reveal, exit_) in enumerate([(8.35, 13.35), (14.5, 17.5)], 1):
        full = np.where(cols(reveal + 2) > 40)[0]; L, R = full[0], full[-1]
        span = lambda t: np.where(cols(round(t, 2)) > 40)[0]
        front = []
        for dt in (-0.01, 0.06, 0.1, 0.14, 0.18, 0.22, 0.28, 0.5):
            lit = span(reveal + dt); front.append(0.0 if not len(lit) else round(float((lit[-1] - L) / (R - L)), 2))
        print(f'text {n}: lit front', front)
        check(f'text {n}: dark, then the flash lights it left to right', front[0] == 0 and front == sorted(front) and front[-1] >= 0.98 and len(set(front)) >= 4)
        seen = np.zeros(R + 1 - L, bool); dropped = 0
        for t in np.arange(reveal + 0.9, exit_, 0.25):
            c = cols(round(float(t), 2))[L:R + 1]
            dropped = max(dropped, int((seen & (c < 20)).sum())); seen |= c > 60
        check(f'text {n}: stays lit while the light creeps (slivers excepted)', dropped <= 0.02 * (R - L), f'{dropped} of {R - L} columns dim')
        left = []
        for dt in (0.06, 0.11, 0.16, 0.2, 0.25):
            lit = span(exit_ + dt); left.append(1.0 if not len(lit) else round(float((lit[0] - L) / (R - L)), 2))
        print(f'text {n}: dark edge on exit', left)
        check(f'text {n}: goes dark left to right as the light leaves', left == sorted(left) and left[-1] == 1.0 and len(set(left)) >= 3)
    ev("__intro.cfg.lighting.lensFlare=1")
    def core(t):
        ev(f"__intro.renderAt({t})")
        a = np.asarray(Image.open(io.BytesIO(pg.screenshot())).convert('RGB'), float)[200:, :, :]
        row = int(a[:, :, 0].mean(axis=1).argmax())
        lum = np.convolve(a[row - 1:row + 2].mean(axis=(0, 2)), np.ones(9) / 9, mode='same')
        return float(lum.argmax()) / len(lum)
    speed = lambda a, b: round((core(b) - core(a)) / (b - a), 3)
    v = [speed(8.37, 8.47), speed(10.0, 11.0), speed(11.5, 12.5), speed(13.43, 13.53)]
    print('streak speed, screen widths per second (in, creep, creep, out):', v)
    check('light races in, slows along the text, then speeds off', v[0] > 1 and 0 < v[1] < 0.1 and 0 < v[2] < 0.1 and v[3] > 1)

    check('no console errors or warnings', not s.problems(), str(s.problems()[:4]))
    check('no network requests', not s.network, str(s.network[:3]))
print(f'{sum(results)}/{len(results)} checks passed')
