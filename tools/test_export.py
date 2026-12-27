"""Checks the Export MP4 button end to end on a shortened intro. Needs ffprobe."""
import sys, json, pathlib, subprocess, tempfile
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from shot import *

results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

SHORT = {'branding': {'subtitle': ''}, 'timing': {'characterReveal': 0.2, 'surpriseStart': 0.4, 'machineReveal': 0.6,
         'sprintPrep': 0.8, 'sprintStart': 1.0, 'firstLight': 1.4, 'firstReveal': 2.0, 'firstExit': 3.2}}

with sync_playwright() as p:
    s = Session(p, 960, 540); pg = s.page; ev = pg.evaluate
    ev(f"localStorage.setItem('intro-config-v2', JSON.stringify({json.dumps(SHORT)}))"); pg.reload(); pg.wait_for_function("window.CasinoIntro")
    size = lambda: ev("[__intro.renderer.domElement.width, __intro.renderer.domElement.height]")
    before = size()

    pg.click('.start >> text=Export MP4')
    pg.wait_for_function("document.querySelector('.export p').textContent.startsWith('Frame')", timeout=120000)
    pg.keyboard.press(' '); ev("CasinoIntro.play()")
    check('playback is locked out while exporting', ev("CasinoIntro.state") != 'playing')
    pg.click('.export >> text=Cancel')
    pg.wait_for_selector('.export >> text=Export cancelled', timeout=60000)
    pg.click('.export >> text=Close')
    check('cancel restores the start screen and canvas size', size() == before and pg.is_visible('.start') and ev("CasinoIntro.state") == 'idle', f'{size()} vs {before}')

    with pg.expect_download(timeout=520000) as d:
        pg.click('.start >> text=Export MP4')
    path = pathlib.Path(tempfile.mkdtemp()) / 'out.mp4'; d.value.save_as(path)
    check('file is offered under the title name', d.value.suggested_filename == '99G1Q-intro.mp4', d.value.suggested_filename)
    info = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-of', 'json', '-show_streams', '-show_format', str(path)]))
    v = next(x for x in info['streams'] if x['codec_type'] == 'video'); a = next(x for x in info['streams'] if x['codec_type'] == 'audio')
    dur = ev("__intro.tl.duration")
    check('1080p H.264 with AAC sound', (v['codec_name'], v['width'], v['height'], a['codec_name']) == ('h264', 1920, 1080, 'aac'),
          f"{v['codec_name']} {v['width']}x{v['height']} + {a['codec_name']}")
    check('every frame present and length matches the timeline', int(v['nb_frames']) == int(dur * 30 + 0.5) and abs(float(info['format']['duration']) - dur) < 0.1,
          f"{v['nb_frames']} frames, {float(info['format']['duration']):.2f} s")
    check('decodes without errors', not subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'null', '-'], capture_output=True).stderr)
    check('canvas restored afterwards', size() == before)
    check('no console errors or warnings', not s.problems(), str(s.problems()[:4]))
    check('no network requests', not s.network, str(s.network[:3]))
print(f'{sum(results)}/{len(results)} checks passed')
