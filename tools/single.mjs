// Packs the whole game into one HTML file that runs by double-clicking it: node tools/single.mjs [out.html]
import { build } from 'esbuild'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = process.argv[2] ?? path.join(root, 'dist/dragon-kick-unicorn-strike.html');
const types = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', json: 'application/json', glb: 'model/gltf-binary' }, assets = {};
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else assets[path.relative(root, p).split(path.sep).join('/')] = `data:${types[f.name.split('.').pop()] ?? 'application/octet-stream'};base64,${fs.readFileSync(p).toString('base64')}`; } })(path.join(root, 'assets'));
const js = (await build({ entryPoints: [path.join(root, 'src/main.js')], bundle: true, format: 'esm', minify: true, write: false, target: 'es2022', legalComments: 'none' })).outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const worker = (await build({ entryPoints: [path.join(root, 'src/audio/worker.js')], bundle: true, format: 'iife', minify: true, write: false, target: 'es2022', legalComments: 'none' })).outputFiles[0].text;
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'); assets['src/ui/ui.css'] = fs.readFileSync(path.join(root, 'src/ui/ui.css'), 'utf8');
html = html.replace('<script type="module" src="src/main.js"></script>', () => `<script>globalThis.AUDIO_WORKER_SOURCE=${JSON.stringify(worker).replace(/<\//g, '<\\/')};globalThis.__ASSETS=${JSON.stringify(assets).replace(/<\//g, '<\\/')}</script>\n<script type="module">${js}</script>`);
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, html); console.log(out, (html.length / 1e6).toFixed(1) + ' MB');
