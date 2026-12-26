// Pictures and checks for the interface, in one browser run.
//   node demo/ui.mjs                      every state at 1280x720 into shots/ui/
//   node demo/ui.mjs --size 844x390 title "hud&mode=coop"     only these states (text after ?screen=)
//   node demo/ui.mjs --test               walk through the menus with keys, mouse and touch and check the callbacks
import { createRequire } from 'module'; import fs from 'fs'; import { serve } from '../tools/serve.mjs';
const { chromium } = createRequire('/')('playwright');
const ALL = ['loading', 'title', 'title&night', 'hero', 'coop', 'coop&p2=0&device=xbox', 'mission', 'dress', 'settings', 'controls', 'hud', 'hud&hero=preston&night', 'hud&mode=coop', 'hud-ready', 'hud-ready&mode=coop&device=xbox&device2=ps', 'hud-boss', 'hud-boss&mode=coop&boss=Robo Serpent', 'hud-bubble&mode=coop', 'hud-hurt', 'say', 'say&kind=boss&text=Mega Mech', 'say&kind=special&text=Blaster Corn!&who=yuki', 'say&kind=special&text=Dragon Fireball!&who=preston&mode=coop', 'say&kind=good&text=Go Shuki!&who=yuki&mode=coop', 'say&kind=special&text=DRAGON KICK UNICORN STRIKE!', 'say&text=Night Adventure&hero=preston', 'say&kind=good&text=Mega Mech defeated!', 'say&kind=warn&text=FIGHT!', 'touch&full', 'touch&hero=preston', 'pause', 'results', 'results&rank=1&next=', 'gameover'];
const args = process.argv.slice(2), at = args.indexOf('--size'), size = at < 0 ? '1280x720' : args.splice(at, 2)[1], [width, height] = size.split('x').map(Number);
const test = args.includes('--test'), wanted = args.filter(a => a !== '--test'), dir = 'shots/ui';
fs.mkdirSync(dir, { recursive: true });

const server = await serve(0), base = `http://localhost:${server.address().port}/demo/ui.html?fresh&screen=`, browser = await chromium.launch();
let bad = 0; const fail = m => { bad++; console.log('FAIL ' + m); };
async function openPage(state, options = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...options });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) fail(`${state}: ${m.text()}`); }); page.on('pageerror', e => fail(`${state}: ${e.stack}`));
  await page.goto(base + encodeURI(state)); await page.waitForFunction('window.READY', null, { timeout: 20000 }).catch(() => fail(state + ' never became ready')); return page;
}

if (!test) for (const state of wanted.length ? wanted : ALL) {
  const page = await openPage(state), file = `${dir}/${state.replace(/[^\w]+/g, '-')}-${width}.png`; await page.screenshot({ path: file }); console.log(file); await page.close();
}
else {
  const calls = page => page.evaluate(() => CALLS.filter(c => !['onSound', 'onPreview', 'onSetting'].includes(c[0]))), keys = async (page, ...list) => { for (const k of list) { await page.keyboard.press(k); await page.waitForTimeout(60); } };
  const expect = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail(`${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); else console.log('ok   ' + what); };

  let page = await openPage('title&t=100'); await keys(page, 'Enter', 'Enter', 'Enter');
  expect('three presses start a solo flight', await calls(page), [['onStart', { mode: 'solo', hero: 'yuki', mission: 'day', level: 'normal' }]]); await page.close();
  page = await openPage('title&t=100'); await keys(page, 'ArrowRight', 'Enter', 'Enter', 'ArrowDown', 'ArrowRight', 'Enter', 'ArrowUp', 'Enter');
  expect('two players, hard, night', await calls(page), [['onStart', { mode: 'coop', hero: 'yuki', mission: 'night', level: 'hard' }]]); await page.close();
  page = await openPage('title&t=100'); await keys(page, 'Enter', 'ArrowRight', 'Enter', 'Escape', 'Escape', 'Escape', 'Space', 'Space', 'Space');
  expect('back keeps the chosen hero', (await calls(page)).at(-1)[1].hero, 'preston'); await page.close();
  page = await openPage('pause&t=100'); await keys(page, 'Escape'); expect('back resumes from pause', await calls(page), [['onResume']]); await page.close();
  page = await openPage('results&t=100'); await keys(page, 'Enter'); expect('results continue', await calls(page), [['onContinue']]); await page.close();
  page = await openPage('gameover&t=100'); await keys(page, 'ArrowLeft', 'Enter'); expect('game over home', await calls(page), [['onQuit']]); await page.close();
  page = await openPage('settings&t=100'); await keys(page, 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'Enter');
  expect('settings change', await page.evaluate(() => CALLS.filter(c => c[0] === 'onSetting').slice(-4)), [['onSetting', 'music', .8], ['onSetting', 'sfx', .8], ['onSetting', 'quality', 'low'], ['onSetting', 'autoYuki', false]]); await page.close();
  page = await openPage('dress&t=600'); await page.click('.page.active .right .swatch >> nth=2'); expect('dress up by mouse', await calls(page), [['onLook', 'yuki', { hair: '#3d2318', skin: '#f3b48f', outfit: '#a06bff', mount: '#d9d9e4' }]]);
  await page.close();

  page = await openPage('touch&t=100', { hasTouch: true, viewport: { width: 844, height: 390 } }); const touch = () => page.evaluate(() => TOUCH), hit = await page.locator('.pad-btn.karate').boundingBox();
  const client = await page.context().newCDPSession(page), send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x: 120, y: 260, id: 1 }]); await send('touchMove', [{ x: 180, y: 260, id: 1 }]); expect('stick right', (await touch()).x, 1);
  await send('touchStart', [{ x: 180, y: 260, id: 1 }, { x: hit.x + 20, y: hit.y + 20, id: 2 }]); const two = await touch(); expect('stick and karate together', [two.x, two.karate], [1, true]);
  await send('touchEnd', []); const none = await touch(); expect('let go', [none.x, none.y, none.karate], [0, 0, false]); await page.close();
}
console.log(bad ? `${bad} problems` : 'no problems'); await browser.close(); server.close(); process.exit(bad ? 1 : 0);
