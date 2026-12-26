// Bundles src/ + Three.js + fonts into one offline dist/index.html
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const out = await build({
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, write: false,
  loader: { '.ttf': 'binary' }, legalComments: 'none', charset: 'utf8',
  // three's TTFLoader imports opentype.js from a CDN; bundle the same version locally instead
  plugins: [{ name: 'local-opentype', setup(b) {
    b.onResolve({ filter: /^https:\/\/cdn\.jsdelivr\.net\/npm\/opentype/ }, () => ({ path: path.resolve('node_modules/opentype.js/dist/opentype.module.js') }));
  } }],
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync('src/style.css', 'utf8');
const licences = [
  'Three.js (MIT)\n' + fs.readFileSync('node_modules/three/LICENSE', 'utf8'),
  'opentype.js (MIT)\n' + fs.readFileSync('node_modules/opentype.js/LICENSE', 'utf8'),
  ...['cinzel','playfair-display','bebas-neue','montserrat','bodoni-moda'].map(f => fs.readFileSync(`node_modules/@fontsource/${f}/LICENSE`, 'utf8')),
].join('\n\n-----\n\n').replace(/--/g, '- -');
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => css).replace('/*JS*/', () => js).replace('LICENCES', () => licences);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB');
