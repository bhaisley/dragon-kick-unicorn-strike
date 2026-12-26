// Packs the code under src/ into one file, game.js, and points index.html at it: node tools/build.mjs [folder]
// A browser then fetches two files (game.js and vendor/three.js) at once instead of 55 one after the other. Needs "npm install" (esbuild).
import { build } from 'esbuild'; import crypto from 'crypto'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..')), at = f => path.join(root, f), tag = f => `${f}?v=${crypto.createHash('sha256').update(fs.readFileSync(at(f))).digest('hex').slice(0, 8)}`;
const three = tag('vendor/three.js'), page = '<script type="module" src="src/main.js"></script>', html = fs.readFileSync(at('index.html'), 'utf8'); if (!html.includes(page)) throw Error('index.html is already packed');
await build({
  entryPoints: [at('src/main.js')], outfile: at('game.js'), bundle: true, format: 'esm', target: 'es2022', charset: 'utf8', legalComments: 'none', minifyWhitespace: true, minifySyntax: true,
  banner: { js: '// Made from src/ by tools/build.mjs. Change the files there, not this one.' },
  plugins: [{
    name: 'game', setup(b) {
      b.onResolve({ filter: /vendor\/three\.js$/ }, () => ({ path: './' + three, external: true }));
      // Pictures, sounds and models are found from where each source file lies, so every file keeps its own address
      b.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, a => ({ contents: fs.readFileSync(a.path, 'utf8').replaceAll('import.meta.url', `new URL(${JSON.stringify('./' + path.relative(root, a.path).split(path.sep).join('/'))}, import.meta.url).href`), loader: 'js' }));
    },
  }],
});
const game = tag('game.js'); fs.writeFileSync(at('index.html'), html.replace(page, `<script type="module" src="${game}"></script>`).replace('</title>', `</title>\n<link rel="modulepreload" href="${three}"><link rel="modulepreload" href="${game}">`));
console.log(`game.js ${(fs.statSync(at('game.js')).size / 1e3).toFixed(0)} kB`);
