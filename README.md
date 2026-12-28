# 99G1Q cinematic intro

Open `index.html` in a desktop browser with WebGL 2. It needs no server and no network.
A rendered preview with sound is in `preview/`.

Keys: Space pause, Esc skip, R replay, E editor, F frame rate.

## The sequence (20 seconds)

| Time (s) | |
| --- | --- |
| 0.0 - 2.0 | black |
| 2.0 | the character |
| 2.9 | he notices something to his right |
| 4.2 | cut to the slot machine: lever pull, reels spin and land on 7-7-7 |
| 5.4 - 6.75 | wide shot: he sets himself on the left, sprints and turns into light mid-frame |
| 6.75 - 8.35 | two very faint passes of light, then two strong ones; the text cannot be read yet |
| 8.35 - 13.35 | the flash lights it, slows along the word and creeps |
| 13.35 | the light speeds off and the text goes dark |
| 13.6 - 17.5 | the same again for the second text |
| 17.5 - 20 | speed off, black, sound tail |

The wide shot has the runner on the left and the slot machine far off at the right (`src/layout.js`);
the run stops well short of it. The machine is not shown once the lettering appears.

The pacing of the text half follows the reference intro it was modelled on. The footage and lettering are original. The sound is synthesised
in the page, except the motorcycle pass-bys, which are a CC0 recording from BigSoundBank (see `assets/README.md`).

## Export to MP4

Press **Export MP4** on the start screen, or in the editor, where you can pick 1080p or 720p and 30 or
60 fps. Frames are rendered one at a time, so a slow computer only makes the export take longer; keep the
tab open until it finishes. The file is H.264 with AAC sound (VP9 or AV1 if the browser has no H.264
encoder). It uses your current settings.

## Editing

Press **Customize** (or E). Settings are saved in the browser and can be exported or imported as JSON.
A custom font for the first text (.ttf/.otf) or slot machine model (.glb, not Draco-compressed) lasts for that session only.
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

## How the text reveal works

The letters are extruded 3D meshes with no emissive, environment map or opacity animation, so without light
they render as pure black. Before the reveal, lit smoke drifts in front of them, so no outline gives the word away. The reveal is a
point light riding the leading edge of the flash; nine lamps switch on behind it and off again, left to
right, as the light leaves. The streak, floor reflection and glints are a screen-space layer; they do not
light the letters.

Both texts, their fonts and colours, and every time in the table above can be changed in the editor.
Leave the second text empty to play only the first.

## Build and test

```sh
npm install
node build.mjs                  # writes index.html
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
| slotMachine.js | the slot machine: cabinet, reels, lever, lamps |
| title.js | the lettering, its lights and the smoke |
| lightshow.js | where the travelling light is at any moment |
| layout.js | screen positions shared by the run and the text shots |
| scene.js, director.js, effects.js, post.js | IntroScene, frame composition, effects |
| audio.js | CinematicAudioController |
| playback.js, ui.js | PlaybackController, CustomizationUI |

## Licences

Three.js and opentype.js are MIT; Mediabunny and its AAC encoder package are MPL-2.0, and the encoder
inside it is FFmpeg's (LGPL-2.1+); the fonts are under the SIL Open Font License; the motorcycle recording is CC0. The texts are embedded at the top of `index.html`.
