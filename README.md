# 99G1Q cinematic intro

Open `dist/index.html` in a desktop browser with WebGL 2. It needs no server and no network.
A rendered preview with sound is in `preview/`.

Keys: Space pause, Esc skip, R replay, E editor, F frame rate.

## Editing

Press **Customize** (or E). Settings are saved in the browser and can be exported or imported as JSON.
A custom title font (.ttf/.otf) or slot machine model (.glb, not Draco-compressed) lasts for that session only.
To change the shipped defaults, edit `src/config.js` and rebuild.

The character is a generated placeholder mannequin. Its scale, position, colours and movement settings are
editable; swapping in a different character mesh needs code (`src/mannequin.js`, `src/animation.js`).

## Hooking it into a game

```js
addEventListener('casinointro:complete', e => { /* e.detail.skipped */ });
CasinoIntro.play();   // also pause, resume, replay, skip, reset, seek(seconds)
```

Inside an iframe, the parent receives `postMessage({type: 'casinointro:complete', skipped})`.
Browsers only allow sound after a user gesture, so call `play()` from a click.

## How the title reveal works

The letters are extruded 3D meshes with no emissive, environment map or opacity animation, so without light
they render as pure black. One point light (plus a smaller fill below) travels left to right. Nine fixed
lamps along its path switch on behind it, which keeps the title lit during the hold. The flare and streak
are a screen-space overlay on top; they do not reveal the letters.

## Build and test

```sh
npm install
node build.mjs                  # writes dist/index.html
python3 tools/test.py           # needs Python Playwright, Pillow, NumPy and Chrome
python3 tools/preview.py        # renders a preview MP4 (needs ffmpeg)
python3 tools/fonts.py          # only to regenerate assets/fonts (needs fontTools, brotli, skia-pathops)
```

`tools/shot.py` expects Chrome at `/usr/bin/google-chrome`; change the path if yours differs
(on Arch, for example, `/usr/bin/chromium`).

## Code map

| File | Role |
| --- | --- |
| config.js | IntroConfiguration |
| timeline.js | CinematicTimeline |
| camera.js | CameraDirector |
| mannequin.js, animation.js | CharacterController, surprise and sprint |
| slotMachine.js | SlotMachineActor |
| title.js | TitleReveal and LightSweep controllers |
| scene.js, director.js, effects.js, post.js | IntroScene, frame composition, effects |
| audio.js | CinematicAudioController |
| playback.js, ui.js | PlaybackController, CustomizationUI |

## Licences

Three.js and opentype.js are MIT; the fonts are under the SIL Open Font License. The texts are embedded at the top of `dist/index.html`.
