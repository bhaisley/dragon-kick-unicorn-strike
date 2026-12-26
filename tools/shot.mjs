// Take a picture of any page of the game with real WebGPU (software adapter in the cloud).
//   node tools/shot.mjs "tools/stage.html?demo=yuki&t=1" shots/yuki.png [--w 960 --h 540 --gl --timeout 180 --eval "js" --wait 500]
import { createRequire } from 'module'; import { serve } from './serve.mjs';
const { chromium } = createRequire('/')('playwright'); const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a[i + 1]; };
const srv = await serve(0), port = srv.address().port, t0 = Date.now();
const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +opt('w', 960), height: +opt('h', 540) } }); let bad = 0, closing = false; const seen = {};
p.on('console', m => { const s = m.text(); if (m.type() === 'error' || m.type() === 'warning' || s.startsWith('[')) { if ((seen[s] = (seen[s] || 0) + 1) <= 2 && !/fallback adapter|powerPreference/.test(s)) console.log(m.type() + ': ' + s.slice(0, 1500)); if (m.type() === 'error') bad++; } });
p.on('pageerror', e => { if (closing) return; bad++; console.log('PAGE ERROR ' + (e.stack || e)); });
await p.goto(`http://localhost:${port}/${a[0]}${a.includes('--gl') ? '&gl' : ''}`);
await p.waitForFunction('window.READY', null, { timeout: +opt('timeout', 180) * 1000 }).catch(() => { bad++; console.log('TIMED OUT waiting for READY'); });
if (opt('eval')) console.log('eval:', JSON.stringify(await p.evaluate(opt('eval'))));
await p.waitForTimeout(+opt('wait', 100)); await p.screenshot({ path: a[1] || 'shots/out.png' });
console.log(`${a[1]} in ${((Date.now() - t0) / 1000).toFixed(1)}s, errors: ${bad}`); closing = true; await b.close(); srv.close(); process.exit(bad ? 1 : 0);
