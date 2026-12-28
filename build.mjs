// Bundles src/ + Three.js + fonts + sound into one offline index.html at the repo root
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const out = await build({
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, write: false,
  loader: { '.ttf': 'binary', '.mp3': 'binary' }, legalComments: 'none', charset: 'utf8',
  // three's TTFLoader imports opentype.js from a CDN; bundle the same version locally instead
  plugins: [{ name: 'local-opentype', setup(b) {
    b.onResolve({ filter: /^https:\/\/cdn\.jsdelivr\.net\/npm\/opentype/ }, () => ({ path: path.resolve('node_modules/opentype.js/dist/opentype.module.js') }));
  } }],
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync('src/style.css', 'utf8');
const licences = [
  'Motorcycle pass-by recording: "2 motorcycle passing" (ID 0906), BigSoundBank.com, CC0 / public domain',
  'Three.js (MIT)\n' + fs.readFileSync('node_modules/three/LICENSE', 'utf8'),
  'opentype.js (MIT)\n' + fs.readFileSync('node_modules/opentype.js/LICENSE', 'utf8'),
  'Mediabunny (MPL-2.0), unmodified, source: https://github.com/Vanilagy/mediabunny\n' + fs.readFileSync('node_modules/mediabunny/LICENSE', 'utf8'),
  '@mediabunny/aac-encoder (MPL-2.0), unmodified, same repository. It contains a WebAssembly build of the AAC encoder from FFmpeg (https://ffmpeg.org, LGPL-2.1-or-later); build steps are in the package README.\n' +
    fs.readFileSync('node_modules/@mediabunny/aac-encoder/licenses/ffmpeg/LICENSE.md', 'utf8') + '\n' + fs.readFileSync('node_modules/@mediabunny/aac-encoder/licenses/ffmpeg/COPYING.LGPLv2.1', 'utf8'),
  ...['cinzel','playfair-display','bebas-neue','montserrat','bodoni-moda'].map(f => fs.readFileSync(`node_modules/@fontsource/${f}/LICENSE`, 'utf8')),
].join('\n\n-----\n\n').replace(/--/g, '- -');
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => css).replace('/*JS*/', () => js).replace('LICENCES', () => licences);
fs.writeFileSync('index.html', html);
console.log('index.html', (html.length / 1024).toFixed(0) + ' KB');
