// Menus and heads-up display, drawn with HTML and SVG on top of the 3D scene.
//
//   const ui = createUI(document.body, callbacks);  ui.show('loading');
//
// The file has five parts: small helpers, the artwork (inline SVG symbols), widgets, screens, and the
// in-game display. The game sends controller and keyboard steps through nav(), press() and back();
// mouse and touch work directly. Styles and fonts live in ui.css.
import { CONFIG } from '../config.js';

const HEROES = ['yuki', 'preston'], other = hero => hero === 'yuki' ? 'preston' : 'yuki';
const SIDE = { yuki: 'at-left', preston: 'at-right' };
const PUP = { yuki: 'blue', preston: 'red' };                       // which corgi rides with which hero
const clamp01 = v => Math.min(1, Math.max(0, +v || 0)), fmt = n => Math.round(+n || 0).toLocaleString('en-US');

// ---------------------------------------------------------------- helpers

// h('button.big', { title: 'Go' }, icon('star'), 'Go!') builds an element. Strings become text, never HTML.
function h(sel, ...kids) {
  const [tag, ...cls] = sel.split('.'), el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    if (k instanceof Node) el.append(k);
    else if (typeof k === 'object') for (const [n, v] of Object.entries(k)) n === 'style' ? el.style.cssText = v : n.startsWith('on') ? el.addEventListener(n.slice(2), v) : el.setAttribute(n, v);
    else el.append(String(k));
  }
  return el;
}
const svg = markup => { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstElementChild; };
const icon = (name, cls = '') => svg(`<svg class="i ${cls}" aria-hidden="true"><use href="#dk-${name}"/></svg>`);

// Outlined comic lettering. The rounded outline is SVG text behind the coloured face (HTML text strokes have spiky corners).
function lettering(text, cls = '') {
  const el = h('span', { class: 'lettering ' + cls }, svg('<svg class="rim" aria-hidden="true"><text class="drop" y="50%"></text><text y="50%"></text></svg>'), h('b'));
  setLettering(el, text); return el;
}
function setLettering(el, text) { for (const t of el.firstChild.children) t.textContent = text; el.lastChild.textContent = text; }

// Calls fn only when the value changes, so the per-frame hud() rarely touches the page.
function watch(fn) { let last; return v => { if (v !== last) { const was = last; last = v; fn(v, was); } }; }

const store = {
  get(key, fallback) { try { return { ...fallback, ...JSON.parse(localStorage.getItem('dkus.' + key)) }; } catch { return { ...fallback }; } },
  set(key, value) { try { localStorage.setItem('dkus.' + key, JSON.stringify(value)); } catch { /* private window or sandbox: keep it for this visit only */ } },
};

// ---------------------------------------------------------------- artwork
// Every symbol is drawn on a 120 x 120 board with thick ink outlines so it reads from across the room.

const INK = '#1d1240';
const grad = (id, stops, x2 = 0, y2 = 1) => `<linearGradient id="dk-g-${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const GRADIENTS = [
  grad('gold', ['#fff3a0', '#ffcf2e', '#ff9512']), grad('heart', ['#ff8c9e', '#ff2f58', '#d10f45']), grad('pink', ['#ffc4ea', '#ff5fc0', '#e0218f']),
  grad('cyan', ['#c4f6ff', '#2fc6ff', '#0f6df0']), grad('fire', ['#ff3d1f', '#ff8a14', '#ffe04a']), grad('ember', ['#fff6b0', '#ffc22e', '#ff5a1a']),
  grad('steel', ['#eef2ff', '#a9b2d4', '#69719c']), grad('dark', ['#6d5a9e', '#43306f', '#2a1b4e']), grad('green', ['#c9ff8a', '#5fd63a', '#1f9e3a']),
  grad('scale', ['#ff6a4a', '#e0261f', '#a3101f']), grad('pearl', ['#ffffff', '#f4eeff', '#cfc2ea']), grad('teal', ['#a8ffe0', '#1fc9a4', '#0a7d7c']),
  grad('rainbow', ['#ff5a7a', '#ff9d3a', '#ffe14a', '#5fe07a', '#3fc4ff', '#a06bff'], 1, 0), grad('sky', ['#2a8cff', '#7fd0ff', '#ffe9b8']), grad('night', ['#0d1147', '#3a2a8c', '#a04bb0']),
  grad('rock', ['#ffb066', '#e0683a', '#a83a34']), grad('rocknight', ['#5a4aa8', '#372a78', '#1e1650']), grad('snowsky', ['#5a8cf0', '#b9b4ee', '#ffd0d4']), grad('rockice', ['#c4e4ff', '#6f9ce0', '#3d5cae']), grad('space', ['#0b0430', '#4a1a86', '#c03c9c']), grad('rockspace', ['#8a4ae0', '#4c1f9c', '#260c5c']), grad('planet', ['#ffcf7a', '#ff6f9c', '#7a3fd6']),
].join('');

const starPath = (cx, cy, r, inner = .52, n = 5) => 'M' + Array.from({ length: n * 2 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r * inner : r; return `${(cx + Math.cos(a) * q).toFixed(1)} ${(cy + Math.sin(a) * q).toFixed(1)}`; }).join('L') + 'Z';
const BELTS = [['Orange belt!', '#ff8a2e'], ['Purple belt!', '#8f5bff'], ['Black belt!', '#3a3354']];
const twinkle = (x, y, r, c = '#fff') => `<path d="M${x} ${y - r}Q${x + r * .16} ${y - r * .16} ${x + r} ${y}Q${x + r * .16} ${y + r * .16} ${x} ${y + r}Q${x - r * .16} ${y + r * .16} ${x - r} ${y}Q${x - r * .16} ${y - r * .16} ${x} ${y - r}Z" fill="${c}" stroke-width="3"/>`;
const mirror = d => d + `<g transform="matrix(-1 0 0 1 120 0)">${d}</g>`;
const eye = (x, y, rx, ry, iris) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#20101c"/><ellipse cx="${x}" cy="${y + ry * .3}" rx="${rx * .72}" ry="${ry * .6}" fill="${iris}"/><circle cx="${x - rx * .28}" cy="${y - ry * .38}" r="${rx * .42}" fill="#fff"/><circle cx="${x + rx * .36}" cy="${y + ry * .4}" r="${rx * .2}" fill="#fff" opacity=".85"/>`;

const YUKI_HAIR = 'var(--yuki-hair, #3f2619)', PRESTON_HAIR = 'var(--preston-hair, #2e1d18)';
const yukiHead = `
  <path d="M60 6C26 6 13 30 12 58C11 80 4 92 8 110C22 116 36 110 42 98L78 98C84 110 98 116 112 110C116 92 109 80 108 58C107 30 94 6 60 6Z" fill="${YUKI_HAIR}"/>
  <path d="M20 66C20 86 14 96 15 106M100 66C100 86 106 96 105 106M29 82C30 92 26 100 25 106M91 82C90 92 94 100 95 106" stroke="#fff" stroke-opacity=".16" stroke-width="3.5" fill="none"/>
  <path d="M60 24C36 24 25 42 25 63C25 86 42 99 60 99C78 99 95 86 95 63C95 42 84 24 60 24Z" fill="var(--yuki-skin, #f6c8a2)" stroke="none"/>
  <path d="M25 63C25 86 42 99 60 99C78 99 95 86 95 63C92 82 78 92 60 92C42 92 28 82 25 63Z" fill="#c2553a" opacity=".22" stroke="none"/>
  <g stroke="none"><ellipse cx="35" cy="77" rx="8" ry="5.5" fill="#ff5f7e" opacity=".42"/><ellipse cx="85" cy="77" rx="8" ry="5.5" fill="#ff5f7e" opacity=".42"/>
  ${eye(44, 65, 7.6, 9.6, '#7a4527')}${eye(76, 65, 7.6, 9.6, '#7a4527')}
  <path d="M49 81Q60 85 71 81Q69 93 60 93Q51 93 49 81Z" fill="#8a1c3c"/><path d="M54 90Q60 85 66 90Q63 93 60 93Q57 93 54 90Z" fill="#ff7d93"/><path d="M51 82Q60 85.5 69 82L68 85Q60 88 52 85Z" fill="#fff"/></g>
  <path d="M35 60L31 56M37 56L34 51M85 60L89 56M83 56L86 51M38 50Q44 46 51 49M82 50Q76 46 69 49" fill="none" stroke="#2a150f" stroke-width="3.2"/><path d="M58 75Q60 76.5 62 75" fill="none" stroke="#b5583f" stroke-width="2.6"/>
  <path d="M60 15C38 14 22 32 21 62C21 72 23 80 27 84C28 66 34 52 46 44C54 38 59 30 60 15ZM60 15C82 14 98 32 99 62C99 72 97 80 93 84C92 66 86 52 74 44C66 38 61 30 60 15Z" fill="${YUKI_HAIR}" stroke-width="3.5"/>
  <path d="M52 24C40 28 31 40 28 56M68 24C80 28 89 40 92 56" stroke="#fff" stroke-opacity=".3" stroke-width="4" fill="none"/>
  <path d="M38 22L33 5L47 12L60-3L73 12L87 5L82 22Q60 13 38 22Z" fill="url(#dk-g-gold)" stroke-width="4"/>
  <path d="M60 17C54 13 53 9 56 7.500Q58.500 6.500 60 9Q61.500 6.500 64 7.500C67 9 66 13 60 17Z" fill="#ff3f9d" stroke="none"/><circle cx="33" cy="4" r="3.200" fill="#fff6c0" stroke-width="2.500"/><circle cx="87" cy="4" r="3.200" fill="#fff6c0" stroke-width="2.500"/>`;

const prestonHead = `
  <ellipse cx="20" cy="66" rx="10" ry="12" fill="var(--preston-skin, #f0bd95)"/><ellipse cx="100" cy="66" rx="10" ry="12" fill="var(--preston-skin, #f0bd95)"/>
  <path d="M60 22C34 22 23 40 23 62C23 86 41 100 60 100C79 100 97 86 97 62C97 40 86 22 60 22Z" fill="var(--preston-skin, #f0bd95)"/>
  <path d="M25 66C27 86 43 98 60 98C77 98 93 86 95 66C91 82 77 92 60 92C43 92 29 82 25 66Z" fill="#b04a30" opacity=".22" stroke="none"/>
  <g stroke="none"><ellipse cx="34" cy="80" rx="7.500" ry="4.500" fill="#ff6a5a" opacity=".3"/><ellipse cx="86" cy="80" rx="7.500" ry="4.500" fill="#ff6a5a" opacity=".3"/>
  ${eye(43, 68, 7.4, 8.8, '#7a4527')}${eye(77, 68, 7.4, 8.8, '#7a4527')}
  <path d="M46 83Q62 90 76 80Q75 94 61 94Q50 94 46 83Z" fill="#7d1a2e"/><path d="M48 84Q62 90.500 75 82L74 86.500Q62 93 50 88Z" fill="#fff"/></g>
  <path d="M33 58L51 56M87 57L69 56" fill="none" stroke="#24130f" stroke-width="5"/><path d="M58 77Q60 79 63 77" fill="none" stroke="#a84f38" stroke-width="2.600"/>
  <path d="M18 64C12 54 10 44 12 36L3 31L15 25C16 18 20 14 25 11L22 1L36 6C42 1 48-1 54 0L60-7L67 0C74-1 80 1 85 5L98 1L95 13C100 17 103 22 105 28L117 30L108 39C110 48 107 57 102 64C101 58 100 54 98 50L89 53L83 48L74 53L66 48L57 53L49 48L40 53L32 48L23 52C20 55 19 60 18 64Z" fill="${PRESTON_HAIR}"/>
  <path d="M27 34C28 24 35 17 45 14M58 26C62 16 70 11 80 14M37 40C39 33 44 29 50 28M74 38C76 31 83 27 91 30" stroke="#fff" stroke-opacity=".28" stroke-width="4" fill="none"/>`;

const corgi = (collar, blaze) => `
  ${mirror(`<path d="M27 66C6 50-6 14 6-5C30-3 52 20 57 44Z" fill="#e8a552"/><path d="M29 55C14 42 7 18 13 6C28 10 42 26 48 44Z" fill="#ffb0b4" stroke="none"/>`)}
  <path d="M60 34C36 34 19 50 17 70C15 93 37 106 60 106C83 106 105 93 103 70C101 50 84 34 60 34Z" fill="#efb060"/>
  <path d="${blaze === 'wide' ? 'M47 37Q60 33 73 37C74 49 77 58 88 67C101 77 98 90 88 98C80 103 70 104 60 104C50 104 40 103 32 98C22 90 19 77 32 67C43 58 46 49 47 37Z' : 'M57.500 36.500H62.500C62.500 50 65 60 82 69C98 78 97 90 88 98C80 103 70 104 60 104C50 104 40 103 32 98C23 90 22 78 38 69C55 60 57.500 50 57.500 36.500Z'}" fill="#fffaf2" stroke="none"/>
  <path d="M22 97Q60 119 98 97L103 111Q60 136 17 111Z" fill="${collar}"/><circle cx="60" cy="121" r="7" fill="url(#dk-g-gold)" stroke-width="4"/>
  <g stroke="none">${eye(38, 65, 6.8, 7.8, '#5a3018')}${eye(82, 65, 6.8, 7.8, '#5a3018')}<path d="M44 86Q60 94 76 86Q75 105 60 105Q45 105 44 86Z" fill="#7d1a2e"/><path d="M50 96Q60 89 70 96Q71 109 60 110Q49 109 50 96Z" fill="#ff7d93"/>
  <path d="M49 73Q60 67 71 73Q70 83 60 84Q50 83 49 73Z" fill="#24151c"/><ellipse cx="56" cy="74" rx="4" ry="2" fill="#fff" opacity=".6"/></g>
  <path d="M60 84V89M43 85Q52 93 60 88Q68 93 77 85" fill="none" stroke-width="3.500"/><path d="M31 53Q36 48 43 51M89 53Q84 48 77 51" fill="none" stroke="#a86a2a" stroke-width="3.500"/>`;

// Hero from the belt up in a fighting stance: white gi, Yuki with pink touches, Preston with light tech armour.
const limb = (d, fill, w = 20) => `<path d="${d}" stroke-width="${w + 11}" fill="none"/><path d="${d}" stroke="${fill}" stroke-width="${w}" fill="none"/>`;
const bust = (hero, head) => {
  const cloth = `var(--${hero}-outfit, #fbf8ff)`, skin = `var(--${hero}-skin, ${hero === 'yuki' ? '#f6c8a2' : '#f0bd95'})`, belt = hero === 'yuki' ? '#2f6bea' : '#8f5bff';
  const arm = `${limb('M38 116L15 150', cloth)}${limb('M15 150L13 134', hero === 'yuki' ? cloth : '#5d6a94', 21)}${hero === 'yuki' ? '<path d="M2 134H25" stroke="#ff7cc6" stroke-width="8"/>' : '<path d="M8 142H19" stroke="#4ae6ff" stroke-width="7"/>'}<path d="M1 117C-1 106 6 102 13 102C21 102 27 106 26 117C26 128 21 133 13 133C5 133 2 128 1 117Z" fill="${skin}"/><path d="M8 103V112M14 102V112M20 104V112M3 118C10 114 18 114 22 119C21 124 14 124 9 123" stroke-width="3" fill="none"/>${hero === 'yuki' ? '<ellipse cx="35" cy="112" rx="13" ry="10" fill="#ff9ad4"/>' : '<path d="M22 122C20 106 32 98 46 102L42 118Z" fill="url(#dk-g-steel)"/><circle cx="33" cy="111" r="3.500" fill="#4ae6ff" stroke="none"/>'}`;
  return `${mirror(arm)}<path d="M36 104C30 124 30 150 26 186H94C90 150 90 124 84 104Z" fill="${cloth}"/><path d="M36 104C33 116 32 130 31 142L52 128ZM84 104C87 116 88 130 89 142L68 128Z" fill="#5d4a9e" opacity=".14" stroke="none"/>
    <path d="M46 100L60 122L74 100Z" fill="${skin}" stroke="none"/><path d="M76 98L48 150M44 98L60 122" stroke-width="14"/><path d="M76 98L48 150M44 98L60 122" stroke="${hero === 'yuki' ? '#ffb6e0' : '#e6e2f4'}" stroke-width="5"/>${hero === 'preston' ? '<path d="M44 124H76L70 146H50Z" fill="url(#dk-g-steel)"/><circle cx="60" cy="134" r="7" fill="#4ae6ff" stroke-width="4"/>' : ''}
    <path d="M28 154H92V170H27Z" fill="${belt}"/><path d="M30 162H90" stroke="#fff" stroke-width="3.500"/><path d="M56 164L44 188M64 164L76 188" stroke-width="16"/><path d="M56 164L44 188M64 164L76 188" stroke="${belt}" stroke-width="8"/><rect x="50" y="151" width="20" height="21" rx="6" fill="${belt}"/>${head}`;
};

const ART = {
  'g-defs': GRADIENTS,
  yuki: yukiHead, preston: prestonHead, 'bust-yuki': bust('yuki', yukiHead), 'bust-preston': bust('preston', prestonHead),
  shuki: corgi(CONFIG.pups.blue.collar, 'wide'), taco: corgi(CONFIG.pups.red.collar, 'thin'),
  unicorn: `
    <path d="M44 20C18 20 2 50 6 84C7 98 4 108 0 116L44 118L52 40Z" fill="#ff8ed2"/><path d="M42 28C24 34 12 58 16 88C17 100 16 110 12 118H40L50 44Z" fill="#b08bff"/><path d="M42 40C32 48 24 66 26 90C27 102 26 112 24 118H42L50 50Z" fill="#6fd0ff"/>
    <path d="M32 118C30 84 34 52 52 38C64 30 74 36 80 46C88 57 100 62 107 70C114 79 111 91 100 94C92 96 84 93 77 91C72 98 76 109 82 118Z" fill="var(--yuki-mount, #f6f1ff)"/>
    <path d="M80 92C74 94 62 90 58 82C60 98 66 110 68 118H82C76 109 72 98 80 92Z" fill="#7a5ac0" opacity=".22" stroke="none"/>
    <path d="M66 36L101-3L82 46Z" fill="url(#dk-g-gold)"/><path d="M73 29L81 40M81 20L87 31M89 11L93 20" stroke-width="3" fill="none"/>
    <path d="M50 40C43 28 45 15 54 7C62 15 65 27 62 38Z" fill="var(--yuki-mount, #f6f1ff)"/><path d="M53 34C50 26 51 20 55 15C58 21 59 28 58 34Z" fill="#ffb0cc" stroke="none"/>
    <path d="M46 34C56 22 74 28 74 48C68 42 62 42 56 46C54 58 46 66 40 68C42 56 40 46 46 34Z" fill="#ffd95a"/><path d="M50 40C58 30 70 36 71 46C66 41 60 42 54 48C52 56 48 60 44 62C46 54 44 48 50 40Z" fill="#ff8ed2" stroke="none"/>
    <g stroke="none">${eye(76, 62, 6.6, 8.6, '#7a4fd6')}<ellipse cx="78" cy="78" rx="7" ry="4.500" fill="#ff7ab8" opacity=".5"/><ellipse cx="102" cy="77" rx="2" ry="3" fill="#8a6aa8"/></g><path d="M69 55L64 53M71 51L67 48" stroke-width="3"/><path d="M104 87Q97 90 91 86" fill="none" stroke-width="3.500"/>`,
  dragon: `
    <path d="M66 42C54 34 48 20 54 2C64 10 76 24 80 42Z" fill="#d9851a"/>
    <path d="M30 60L8 58L22 74L4 80L20 92L4 102L22 112L30 118Z" fill="#ff9a2e"/>
    <path d="M22 118C18 84 26 58 48 46C62 38 74 40 84 48L104 52C114 55 117 66 112 74L78 84C72 96 74 108 80 118Z" fill="url(#dk-g-scale)" class="dragon-hide"/>
    <path d="M22 118C18 84 26 58 48 46C62 38 74 40 84 48L104 52C114 55 117 66 112 74L78 84C72 96 74 108 80 118Z" fill="var(--preston-mount, transparent)" style="mix-blend-mode:color"/>
    <path d="M78 84L106 79C108 90 98 98 84 98L70 96Z" fill="#b3161f"/><path d="M80 118C74 108 72 98 76 90C66 90 60 86 56 82C54 98 58 110 62 118Z" fill="#ffd08a"/><path d="M58 96L74 99M60 108L75 110" stroke="#c97a3a" stroke-width="3"/>
    <path d="M50 48C30 44 16 26 18 4C32 8 56 22 66 42Z" fill="url(#dk-g-gold)"/><path d="M26 22L34 17M33 34L43 28" stroke-width="3" fill="none"/><path d="M38 70L22 62L34 82Z" fill="url(#dk-g-gold)" stroke-width="4"/>
    <path d="M62 52L86 60" stroke-width="7"/><g stroke="none"><path d="M62 57L84 63Q82 73 73 72Q64 70 62 57Z" fill="#ffd94a"/><ellipse cx="75" cy="66" rx="3" ry="5" fill="#2a0c12"/><circle cx="73.500" cy="63.500" r="1.600" fill="#fff"/><ellipse cx="105" cy="60" rx="3.500" ry="2.400" fill="#4a0a16"/></g>
    <path d="M94 78L97 88L101 77ZM84 81L86 89L90 80Z" fill="#fff" stroke-width="2.500"/><circle cx="44" cy="60" r="3" fill="#ff9a7a" stroke="none"/><circle cx="50" cy="72" r="3" fill="#ff9a7a" stroke="none"/><circle cx="40" cy="92" r="3" fill="#ff9a7a" stroke="none"/>`,
  mech: `
    ${mirror('<path d="M44 34C24 34 6 20 4-1C22 8 44 8 56 26Z" fill="url(#dk-g-gold)"/><path d="M26 60L6 54V88L28 98Z" fill="#c4263a"/>')}
    <path d="M60 16C34 16 22 36 22 62L30 100L46 114H74L90 100L98 62C98 36 86 16 60 16Z" fill="url(#dk-g-dark)"/><path d="M60 16C44 16 33 24 27 38H93C87 24 76 16 60 16Z" fill="#d8344a"/><path d="M52 14H68L65 46H55Z" fill="url(#dk-g-gold)"/>
    <path d="M28 52L56 64V76L34 74ZM92 52L64 64V76L86 74Z" fill="#ffe94a"/><path d="M36 60L52 67V71L40 70ZM84 60L68 67V71L80 70Z" fill="#fff" stroke="none"/><path d="M42 86H78L72 106H48Z" fill="url(#dk-g-steel)"/><path d="M52 88V104M60 88V104M68 88V104" stroke-width="3.500"/>`,
  serpent: `
    ${mirror('<path d="M36 46L2 14L14 58L0 66L22 84Z" fill="#a06bff"/><path d="M42 30L30-2L58 20Z" fill="url(#dk-g-gold)"/>')}
    <path d="M60 14L88 34L100 66L82 88L76 112H44L38 88L20 66L32 34Z" fill="url(#dk-g-teal)"/><path d="M60 14L72 40L60 78L48 40Z" fill="#d9fff2" opacity=".55" stroke="none"/>
    <path d="M28 52L54 64L48 78L30 70ZM92 52L66 64L72 78L90 70Z" fill="#ffe94a"/><path d="M42 63V72M78 63V72" stroke-width="4"/><path d="M40 90L46 104L53 92L60 106L67 92L74 104L80 90Z" fill="#fff" stroke-width="3.500"/><circle cx="53" cy="84" r="2.500" fill="${INK}" stroke="none"/><circle cx="67" cy="84" r="2.500" fill="${INK}" stroke="none"/>`,

  penguin: `
    ${mirror('<path d="M22 56C6 62 0 82 4 100C16 98 26 88 30 76Z" fill="#2c49b8"/><path d="M4 100C2 92 4 84 8 78L20 90C16 96 10 100 4 100Z" fill="#ff9a2e"/>')}
    <path d="M60 4C32 4 20 28 20 58C20 92 34 116 60 116C86 116 100 92 100 58C100 28 88 4 60 4Z" fill="#2c49b8"/><path d="M60 50C44 30 28 40 30 66C32 94 44 108 60 108C76 108 88 94 90 66C92 40 76 30 60 50Z" fill="#eef6ff" stroke-width="4"/>
    <circle cx="44" cy="46" r="14" fill="url(#dk-g-gold)"/><circle cx="76" cy="46" r="14" fill="url(#dk-g-gold)"/><g stroke="none"><circle cx="44" cy="46" r="9" fill="#bff6ff"/><circle cx="76" cy="46" r="9" fill="#bff6ff"/><circle cx="46" cy="47" r="5" fill="${INK}"/><circle cx="74" cy="47" r="5" fill="${INK}"/></g><path d="M30 28L54 36M90 28L66 36" stroke-width="7"/>
    <path d="M42 62Q60 48 78 62Q60 82 42 62Z" fill="#ff9a2e"/><path d="M46 63H74" stroke-width="3.500"/><path d="M24 78Q60 98 96 78L97 88Q60 108 23 88Z" fill="#e8343b"/>`,
  yeti: `
    ${mirror('<path d="M34 26C16 28 4 16 8-2C20 0 22 12 40 12Z" fill="url(#dk-g-steel)"/><path d="M12 56L0 66L10 74L2 88L16 92L14 106L34 104Z" fill="#8fc4ff"/>')}
    <path d="M60 6L48 14L38 8L34 22L20 26L24 40L12 52L22 62L14 78L28 84L28 100L44 102L60 114L76 102L92 100L92 84L106 78L98 62L108 52L96 40L100 26L86 22L82 8L72 14Z" fill="#dcefff"/>
    <path d="M60 32C40 32 30 44 32 62C34 86 44 98 60 98C76 98 86 86 88 62C90 44 80 32 60 32Z" fill="#3f7fe0"/><path d="M36 48L56 56V66L40 66ZM84 48L64 56V66L80 66Z" fill="#8ff4ff" stroke-width="4"/><path d="M52 70H68L60 77Z" fill="${INK}" stroke="none"/><path d="M42 84Q60 76 78 84L74 94H46Z" fill="#1d3a8c" stroke-width="4"/><path d="M46 90L49 74L56 88ZM74 90L71 74L64 88Z" fill="#fff" stroke-width="3.500"/>`,
  shark: `
    <path d="M44 24C50 8 62-2 78-4C74 10 76 20 82 30Z" fill="#7a5cff"/><path d="M4 58C14 34 36 20 62 20C88 20 108 34 116 52C112 60 100 64 92 62L88 92C74 112 34 112 18 92C8 82 4 70 4 58Z" fill="#7a5cff"/>
    <path d="M18 92C34 112 74 112 88 92L92 66C70 60 40 62 16 74C14 80 14 86 18 92Z" fill="#a8203c"/><path d="M16 74C40 62 70 60 92 66L88 78L80 66L74 80L66 65L58 80L50 65L42 82L34 68L28 84Z" fill="#fff" stroke-width="3.500"/><path d="M20 95L28 86L34 100L42 90L50 105L58 92L66 104L73 90L82 98C66 112 36 112 20 95Z" fill="#fff" stroke-width="3.500"/>
    <path d="M36 40L64 50V58C52 60 38 54 36 40Z" fill="#ffe14a" stroke-width="4"/><circle cx="56" cy="53" r="4" fill="${INK}" stroke="none"/><path d="M32 34L66 46" stroke="#ff4fa8" stroke-width="7"/><path d="M12 50L20 54M10 60L18 62" stroke="#ff9a2e" stroke-width="4"/>`,
  octopus: `
    <path d="M22 74C6 76 2 92 12 100C18 104 24 98 20 92M98 74C114 76 118 92 108 100C102 104 96 98 100 92" fill="none" stroke-width="15"/><path d="M22 74C6 76 2 92 12 100C18 104 24 98 20 92M98 74C114 76 118 92 108 100C102 104 96 98 100 92" fill="none" stroke="#ff6fc0" stroke-width="6"/>
    <path d="M42 84C40 100 36 110 28 114M78 84C80 100 84 110 92 114" fill="none" stroke-width="16"/><path d="M42 84C40 100 36 110 28 114M78 84C80 100 84 110 92 114" fill="none" stroke="#ff6fc0" stroke-width="7"/>
    <path d="M60 18C34 18 18 36 18 60C18 80 34 92 60 92C86 92 102 80 102 60C102 36 86 18 60 18Z" fill="#8a3ae0"/><path d="M34 22L28-2L44 10L60-6L76 10L92-2L86 22Q60 12 34 22Z" fill="url(#dk-g-gold)"/>
    <g stroke-width="4"><circle cx="41" cy="50" r="14" fill="#fff"/><circle cx="79" cy="50" r="14" fill="#fff"/></g><g stroke="none"><circle cx="44" cy="52" r="7.500" fill="#1f8fff"/><circle cx="76" cy="52" r="7.500" fill="#1f8fff"/><circle cx="45" cy="52" r="4" fill="${INK}"/><circle cx="75" cy="52" r="4" fill="${INK}"/></g><path d="M26 32L54 42M94 32L66 42" stroke-width="7"/><circle cx="60" cy="76" r="9" fill="url(#dk-g-ember)" stroke-width="4"/>`,

  // game actions
  'blast-yuki': `<path d="M10 104L46 68M30 112L54 84M6 80L36 60" stroke="#ff9ddd" stroke-width="9"/><path d="M10 104L46 68M30 112L54 84M6 80L36 60" stroke="#fff" stroke-width="3" /><path d="${starPath(72, 48, 42)}" fill="url(#dk-g-pink)"/><path d="${starPath(72, 48, 20)}" fill="#fff" stroke="none"/>${twinkle(24, 30, 12)}${twinkle(98, 98, 10)}`,
  'blast-preston': `<path d="M6 92L44 66M20 112L56 84M4 66L30 54" stroke="#8fe9ff" stroke-width="9"/><path d="M34 86C36 58 66 24 110 10C98 56 66 86 34 86Z" fill="url(#dk-g-cyan)"/><path d="M52 70C58 52 76 34 98 22C88 46 70 64 52 70Z" fill="#fff" stroke="none"/>${twinkle(26, 30, 12)}${twinkle(92, 92, 11)}`,
  karate: `<path d="${starPath(94, 62, 30, .58, 8)}" fill="url(#dk-g-ember)"/><path d="M36 76L8 92M38 80L18 104" stroke-width="15"/><path d="M36 76L8 92M38 80L18 104" stroke="var(--belt, #ff7436)" stroke-width="6"/>
    ${limb('M46 78L42 100L62 108', '#fbf8ff', 14)}${limb('M34 50L12 60', '#fbf8ff', 13)}<circle cx="9" cy="62" r="8" fill="#f4c19a"/>${limb('M36 48L46 74', '#fbf8ff', 22)}${limb('M48 74L80 66', '#fbf8ff', 17)}<path d="M80 76C82 62 82 52 86 46C92 40 99 45 98 54L95 76C94 82 82 82 80 76Z" fill="#f4c19a"/>
    ${limb('M42 50L62 48', '#fbf8ff', 13)}<circle cx="66" cy="46" r="8" fill="#f4c19a"/><path d="M34 70L58 64" stroke-width="17"/><path d="M35 70L57 64.500" stroke="var(--belt, #ff7436)" stroke-width="8"/><circle cx="38" cy="24" r="19" fill="#f4c19a"/><path d="M19 28C15 8 32-2 46 4C56 8 60 16 57 23C50 23 42 20 38 15C34 23 27 27 19 28Z" fill="#3a2418"/><circle cx="49" cy="29" r="3" fill="${INK}" stroke="none"/>`,
  'special-yuki': `<path d="M4 98C44 98 50 44 92 40" stroke="${INK}" stroke-width="59" stroke-linecap="butt" fill="none"/>${['#ff5a7a', '#ffa03a', '#ffe14a', '#5fe07a', '#3fc4ff', '#a06bff'].map((c, i) => `<path d="M10 ${78 + i * 8}C${40 + i * 1.6} ${78 + i * 8} ${46 + i * 1.6} ${22 + i * 8} ${92} ${20 + i * 8}" stroke="${c}" stroke-width="8.600" stroke-linecap="butt" fill="none"/>`).join('')}<path d="${starPath(86, 42, 34)}" fill="url(#dk-g-gold)"/><path d="M72 34L84 22" stroke="#fff" stroke-width="6"/>${twinkle(26, 38, 13)}${twinkle(100, 98, 10)}`,
  'special-preston': `<path d="M112 48C116 84 88 114 56 112C30 110 10 92 10 66C10 44 26 34 28 12C42 18 48 28 48 36C56 28 56 14 52 2C78 8 84 26 82 38C90 34 92 26 92 18C104 26 111 36 112 48Z" fill="url(#dk-g-fire)"/><path d="M92 74C92 92 76 102 60 101C42 100 30 88 32 72C34 60 44 58 44 46C56 52 58 60 57 66C64 62 68 54 67 46C82 52 92 62 92 74Z" fill="#ffd23e" stroke="none"/><path d="M76 84C76 94 68 98 60 97C50 96 45 89 47 81C49 74 56 73 58 66C68 70 76 76 76 84Z" fill="#fffbe0" stroke="none"/>`,

  // symbols
  heart: `<path d="M60 108C22 80 8 58 8 38C8 20 22 10 36 10C47 10 55 16 60 26C65 16 73 10 84 10C98 10 112 20 112 38C112 58 98 80 60 108Z" fill="url(#dk-g-heart)"/><path d="M23 40C22 30 28 24 36 24" stroke="#fff" stroke-width="8" fill="none"/><path d="M60 100C84 82 100 62 103 46" stroke="#7d0838" stroke-opacity=".35" stroke-width="8" fill="none"/>`,
  'heart-off': `<path d="M60 108C22 80 8 58 8 38C8 20 22 10 36 10C47 10 55 16 60 26C65 16 73 10 84 10C98 10 112 20 112 38C112 58 98 80 60 108Z" fill="#8d7fd0" fill-opacity=".5"/><path d="M23 40C22 30 28 24 36 24" stroke="#fff" stroke-opacity=".35" stroke-width="7" fill="none"/>`,
  star: `<path d="${starPath(60, 62, 54)}" fill="url(#dk-g-gold)"/><path d="M60 24L50 47L30 50" stroke="#fffbe0" stroke-width="8" fill="none"/>`,
  'star-off': `<path d="${starPath(60, 62, 54)}" fill="#1d1240" fill-opacity=".5"/>`,
  robot: `<path d="M60 22V8" /><circle cx="60" cy="8" r="7" fill="#ff5a4a"/><path d="M8 58H20V84H8ZM100 58H112V84H100Z" fill="url(#dk-g-steel)"/><rect x="18" y="24" width="84" height="80" rx="22" fill="url(#dk-g-steel)"/><rect x="28" y="40" width="64" height="32" rx="14" fill="#1d1240"/><circle cx="45" cy="56" r="8" fill="#4affe0" stroke="none"/><circle cx="75" cy="56" r="8" fill="#4affe0" stroke="none"/><path d="M42 86H78M54 80V92M66 80V92" stroke-width="4"/>`,
  trophy: `<path d="M28 20H8C6 44 18 58 36 60M92 20H112C114 44 102 58 84 60" fill="none" stroke-width="17"/><path d="M28 20H8C6 44 18 58 36 60M92 20H112C114 44 102 58 84 60" fill="none" stroke="#ffc22e" stroke-width="7"/><path d="M26 8H94C96 48 84 72 60 74C36 72 24 48 26 8Z" fill="url(#dk-g-gold)"/><path d="M52 74H68V92H52ZM36 92H84V110H36Z" fill="url(#dk-g-gold)"/><path d="M38 20C38 36 42 48 48 54" stroke="#fffbe0" stroke-width="7" fill="none"/><path d="${starPath(66, 36, 15)}" fill="#fff" stroke-width="3.500"/>`,
  alert: `<path d="M50 14Q60-2 70 14L114 94Q120 110 104 110H16Q0 110 6 94Z" fill="url(#dk-g-gold)"/><path d="M60 40V70M60 90V91" stroke-width="15"/>`,
  menu: `<circle cx="60" cy="60" r="50" fill="#322a5c"/><path d="M38 44H82M38 60H82M38 76H82" stroke="#fff" stroke-width="9"/>`, view: `<circle cx="60" cy="60" r="50" fill="#322a5c"/><path d="M34 38H68V66H34ZM52 54H86V82H52Z" fill="#322a5c" stroke="#fff" stroke-width="7"/>`,
  clock: `<circle cx="60" cy="66" r="46" fill="url(#dk-g-cyan)"/><circle cx="60" cy="66" r="33" fill="#fff" stroke-width="4"/><path d="M60 46V68L74 76" stroke-width="7" fill="none"/><path d="M48 8H72V18H48Z" fill="url(#dk-g-gold)"/>`,
  sun: `<path d="${starPath(60, 60, 56, .68, 11)}" fill="url(#dk-g-ember)"/><circle cx="60" cy="60" r="30" fill="#ffe36a" stroke-width="4"/><path d="M44 54C45 46 51 42 58 41" stroke="#fff" stroke-width="6" fill="none"/>`,
  moon: `<path d="M78 8C46 10 22 34 24 66C26 94 50 112 78 110C94 108 106 100 112 88C82 92 60 74 60 48C60 30 68 16 78 8Z" fill="url(#dk-g-gold)"/>${twinkle(92, 42, 16)}${twinkle(106, 16, 8)}`,
  full: `<path d="M12 46V12H46M74 12H108V46M108 74V108H74M46 108H12V74" fill="none" stroke-width="32"/><path d="M12 46V12H46M74 12H108V46M108 74V108H74M46 108H12V74" fill="none" stroke="#fff" stroke-width="16"/><rect x="40" y="44" width="40" height="32" rx="6" fill="#ffd23e"/>`,
  window: `<path d="M42 10V42H10M110 42H78V10M78 110V78H110M10 78H42V110" fill="none" stroke-width="32"/><path d="M42 10V42H10M110 42H78V10M78 110V78H110M10 78H42V110" fill="none" stroke="#fff" stroke-width="16"/>`,
  play: `<path d="M32 16C32 9 39 6 45 10L100 52C106 56 106 64 100 68L45 110C39 114 32 111 32 104Z" fill="#fff"/>`,
  pause: `<rect x="24" y="16" width="26" height="88" rx="9" fill="#fff"/><rect x="70" y="16" width="26" height="88" rx="9" fill="#fff"/>`,
  retry: `<path d="M96 60A37 37 0 1 1 82 31" fill="none" stroke-width="34"/><path d="M96 60A37 37 0 1 1 82 31" fill="none" stroke="#fff" stroke-width="18"/><path d="M68 40L106 48L100 8Z" fill="#fff"/>`,
  home: `<path d="M24 58V104H96V58L60 26Z" fill="#fff"/><path d="M6 62L60 12L114 62" fill="none" stroke-width="24"/><path d="M6 62L60 12L114 62" fill="none" stroke="#ff7a4a" stroke-width="12"/><path d="M48 104V74H72V104Z" fill="#ffc22e"/>`,
  back: `<path d="M58 12L10 60L58 108V80H108V40H58Z" fill="url(#dk-g-dark)"/>`,
  next: `<path d="M62 12L110 60L62 108V80H12V40H62Z" fill="#fff"/>`,
  swap: `<path d="M8 38L40 8V26H104V50H40V68Z" fill="#ff8ed2"/><path d="M112 82L80 112V94H16V70H80V52Z" fill="#4ad0ff"/>`,
  check: `<path d="M16 62L46 92L104 26" fill="none" stroke-width="34"/><path d="M16 62L46 92L104 26" fill="none" stroke="#fff" stroke-width="18"/>`,
  gamepad: `<path d="M34 26H86C104 26 112 46 116 76C118 96 104 104 92 94L78 80H42L28 94C16 104 2 96 4 76C8 46 16 26 34 26Z" fill="url(#dk-g-pearl)"/><path d="M36 40V62M25 51H47" stroke-width="9"/><circle cx="84" cy="40" r="6" fill="#ffd23e" stroke-width="3"/><circle cx="84" cy="62" r="6" fill="#5fd63a" stroke-width="3"/><circle cx="73" cy="51" r="6" fill="#3f9cff" stroke-width="3"/><circle cx="95" cy="51" r="6" fill="#ff4a5a" stroke-width="3"/>`,
  dress: `<path d="M40 12L8 32L20 58L32 52V108H88V52L100 58L112 32L80 12L60 40Z" fill="url(#dk-g-pearl)"/><path d="M40 12L60 40L80 12M60 40L48 74" fill="none"/><path d="M32 70H88V84H32Z" fill="#ff7a3a"/><path d="M52 66H70V88H52Z" fill="#ff9a4a"/><path d="M56 88L48 106M66 88L76 104" stroke-width="13"/><path d="M56 88L49 104M66 88L75 102" stroke="#ff9a4a" stroke-width="6"/>`,
  cog: `<path d="M50 6H70L74 22L86 28L102 22L112 40L101 52V66L112 80L102 98L86 93L74 99L70 114H50L46 99L34 93L18 98L8 80L19 66V52L8 40L18 22L34 28L46 22Z" fill="url(#dk-g-steel)"/><circle cx="60" cy="60" r="18" fill="#3a2a78"/>`,
  music: `<path d="M44 22L104 8V84" fill="none" stroke-width="22"/><path d="M44 96V22L104 8V84" fill="none" stroke-width="24"/><path d="M44 96V24L104 10V84" fill="none" stroke="#ff8ed2" stroke-width="11"/><ellipse cx="30" cy="97" rx="21" ry="15" fill="#ff5fc0"/><ellipse cx="90" cy="86" rx="21" ry="15" fill="#ff5fc0"/>`,
  sfx: `<path d="M8 44H30L62 14V106L30 76H8Z" fill="url(#dk-g-gold)"/><path d="M78 42Q90 60 78 78M92 26Q116 60 92 94" fill="none" stroke-width="18"/><path d="M78 42Q90 60 78 78M92 26Q116 60 92 94" fill="none" stroke="#ffd23e" stroke-width="7"/>`,
  voice: `<path d="M20 12H100C110 12 114 18 114 28V68C114 78 108 84 100 84H62L34 110V84H20C10 84 6 78 6 68V28C6 18 10 12 20 12Z" fill="url(#dk-g-cyan)"/><path d="M30 38L42 34M78 34L90 38" stroke-width="7"/><path d="M36 54Q60 76 84 54" stroke-width="7" fill="none"/>`,
  screen: `<rect x="6" y="14" width="108" height="72" rx="12" fill="url(#dk-g-steel)"/><rect x="18" y="26" width="84" height="48" rx="5" fill="url(#dk-g-sky)" stroke-width="4"/><path d="M20 72L46 46L62 62L78 50L100 72Z" fill="#e0683a" stroke-width="3"/><path d="M44 88H76L82 106H38Z" fill="url(#dk-g-steel)"/>`,
  hair: `<path d="M60 8C26 8 10 34 14 66C16 86 10 98 16 112C32 114 42 100 42 84C38 60 48 48 60 40C72 48 82 60 78 84C78 100 88 114 104 112C110 98 104 86 106 66C110 34 94 8 60 8Z" fill="#7a4527"/><path d="M50 20C34 26 26 44 28 66M72 20C86 26 94 44 92 66" stroke="#fff" stroke-opacity=".35" stroke-width="6" fill="none"/>`,
  face: `<circle cx="60" cy="60" r="50" fill="#f6c8a2"/><circle cx="42" cy="54" r="7" fill="${INK}" stroke="none"/><circle cx="78" cy="54" r="7" fill="${INK}" stroke="none"/><path d="M38 74Q60 96 82 74" fill="none" stroke-width="7"/>`,
  reset: `<path d="M26 50A38 38 0 1 1 24 74" fill="none" stroke-width="24"/><path d="M26 50A38 38 0 1 1 24 74" fill="none" stroke="#fff" stroke-width="11"/><path d="M8 18L14 62L54 46Z" fill="#fff"/>`,
  paw: `<ellipse cx="22" cy="52" rx="14" ry="18" fill="#fffaf2"/><ellipse cx="46" cy="26" rx="14" ry="18" fill="#fffaf2"/><ellipse cx="76" cy="26" rx="14" ry="18" fill="#fffaf2"/><ellipse cx="99" cy="52" rx="14" ry="18" fill="#fffaf2"/><path d="M60 54C40 54 22 76 28 96C34 114 50 106 60 106C70 106 86 114 92 96C98 76 80 54 60 54Z" fill="#fffaf2"/><g fill="#ff9aa8" stroke="none"><ellipse cx="23" cy="54" rx="6" ry="9"/><ellipse cx="46" cy="29" rx="6" ry="9"/><ellipse cx="76" cy="29" rx="6" ry="9"/><ellipse cx="98" cy="54" rx="6" ry="9"/><path d="M60 68C48 68 38 80 42 92C46 100 54 95 60 95C66 95 74 100 78 92C82 80 72 68 60 68Z"/></g>`,
  phone: `<rect x="34" y="6" width="52" height="108" rx="12" fill="#3a2a78"/><rect x="42" y="18" width="36" height="78" rx="4" fill="url(#dk-g-cyan)" stroke-width="3"/><circle cx="60" cy="105" r="3" fill="#fff" stroke="none"/>`,
  tap: `<circle cx="44" cy="38" r="30" fill="#ffd23e" fill-opacity=".5" stroke="#fff"/><path d="M36 40C36 28 54 28 54 40V66L92 76C102 80 104 86 102 96L96 114H50L26 82C20 72 32 66 38 74Z" fill="#fff"/>`,
  knot: `<path d="M50 62L20 116L44 122L64 74ZM70 62L94 112L74 120L56 76Z" fill="var(--belt)"/><path d="M46 78L31 114M72 80L84 110" stroke="#fff" stroke-opacity=".5" stroke-width="3.500"/><path d="M36 24C50 16 70 16 84 24C90 40 90 58 86 74C72 84 48 84 34 74C30 58 30 40 36 24Z" fill="var(--belt)"/><path d="M44 28L78 76" stroke="#fff" stroke-opacity=".5" stroke-width="3.500"/><path d="M36 40C44 36 50 34 58 34M64 72C72 72 80 70 85 66" stroke-width="3.500" fill="none"/>`,

  // controller buttons
  'pad-a': `<circle cx="60" cy="60" r="52" fill="url(#dk-g-green)"/><path d="M38 88L60 32L82 88M46 70H74" stroke="#fff" stroke-width="13" fill="none"/>`,
  'pad-b': `<circle cx="60" cy="60" r="52" fill="url(#dk-g-heart)"/><path d="M44 34V88H66C88 88 88 60 66 60H44H62C82 60 82 34 62 34H44" stroke="#fff" stroke-width="12" fill="none"/>`,
  'pad-x': `<circle cx="60" cy="60" r="52" fill="url(#dk-g-cyan)"/><path d="M40 34L80 88M80 34L40 88" stroke="#fff" stroke-width="13" fill="none"/>`,
  'pad-y': `<circle cx="60" cy="60" r="52" fill="url(#dk-g-gold)"/><path d="M38 32L60 60L82 32M60 60V90" stroke="#fff" stroke-width="13" fill="none"/>`,
  'ps-a': `<circle cx="60" cy="60" r="52" fill="#322a5c"/><path d="M38 38L82 82M82 38L38 82" stroke="#8fb6ff" stroke-width="11" fill="none"/>`,
  'ps-b': `<circle cx="60" cy="60" r="52" fill="#322a5c"/><circle cx="60" cy="60" r="25" stroke="#ff7a84" stroke-width="11" fill="none"/>`,
  'ps-x': `<circle cx="60" cy="60" r="52" fill="#322a5c"/><rect x="37" y="37" width="46" height="46" stroke="#ff9ae0" stroke-width="11" fill="none"/>`,
  'ps-y': `<circle cx="60" cy="60" r="52" fill="#322a5c"/><path d="M60 32L86 78H34Z" stroke="#5fe6b0" stroke-width="11" fill="none"/>`,
  ...Object.fromEntries([['a', 60, 96], ['b', 96, 60], ['x', 24, 60], ['y', 60, 24]].map(([n, x, y]) => ['any-' + n, `<circle cx="60" cy="60" r="54" fill="#322a5c"/>${[[60, 92], [92, 60], [28, 60], [60, 28]].map(([a, b]) => Math.hypot(a - x, b - y) < 9 ? '' : `<circle cx="${a}" cy="${b}" r="13" fill="#7a6cb4" stroke-width="4"/>`).join('')}<circle cx="${x === 96 ? 92 : x === 24 ? 28 : x}" cy="${y === 96 ? 92 : y === 24 ? 28 : y}" r="18" fill="#fff" stroke-width="4"/>`])),
};

const tree = (x, y, k, c) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-4 0V-20H4V0Z" fill="#7a3f3a"/><circle cx="-10" cy="-22" r="12" fill="${c}"/><circle cx="10" cy="-22" r="12" fill="${c}"/><circle cx="0" cy="-34" r="14" fill="${c}"/></g>`;
const cloud = (x, y, k, o = 1) => `<path transform="translate(${x} ${y}) scale(${k})" d="M-46 14C-60 14-60-8-42-8C-38-28-8-32 0-16C14-28 40-18 38-2C54-4 58 14 44 14Z" fill="#fff" opacity="${o}"/>`;
const gem = (x, y, k, a, b) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-12 0L-15-46L0-66L15-46L12 0Z" fill="${a}"/><path d="M-12 0L-15-46L0-66L-2 0Z" fill="${b}"/></g>`;
const RIVER = (a, b, c) => `<path d="M120 330C168 350 96 380 128 404C150 422 60 440 30 480H272C262 430 190 428 178 400C170 376 212 356 164 330Z" fill="${a}"/><path d="M146 346H164M130 372H168M142 398H166M104 426H190M84 452H222" stroke="${b}" stroke-width="5" stroke-linecap="round" opacity="${c}"/>`;
const CLIFFS = (far, mid, near, line, top) => `<path d="M0 262L36 250L46 214H86L94 252L122 262V340H0ZM300 246L262 238L252 198H210L200 246L176 262V340H300Z" fill="${far}"/><path d="M84 336V286C84 236 214 236 214 286V336H186V300C186 268 118 268 118 300V336Z" fill="${mid}"/>
    <path d="M0 176H62L70 236L92 252L98 330L132 352L104 400L62 420L40 480H0ZM300 150H232L226 226L206 246L200 330L168 352L206 402L246 420L262 480H300Z" fill="${near}"/><path d="M0 206H64M0 238H70M0 290H92M0 336H96M0 384H98M300 184H230M300 222H228M300 276H206M300 330H202M300 384H204" stroke="${line}" stroke-width="5" opacity=".45"/><path d="M0 172Q34 152 66 174L64 190Q30 172 0 190ZM300 146Q262 126 228 150L230 166Q262 146 300 164Z" fill="${top}"/>`;
// The mounts again with neck, chest and jewels, standing behind their riders on the hero cards.
const longNeck = art => art.replace(/11[68](?!\d)/g, '230');
ART['mount-yuki'] = longNeck(ART.unicorn).replace('C72 98 76 109 82 230Z', 'C72 112 84 146 122 230Z').replace('C60 98 66 110 68 230H82C76 109 72 98 80 92Z', 'C60 106 74 150 96 230H122C84 146 72 112 80 92Z')
  + '<path d="M28 146Q62 184 98 164" stroke-width="17"/><path d="M28 146Q62 184 98 164" stroke="#ffc22e" stroke-width="7"/><path d="M70 156L84 168L74 188L58 180L58 164Z" fill="url(#dk-g-pink)" stroke-width="5"/>';
ART['mount-preston'] = longNeck(ART.dragon).replace('C72 96 74 108 80 230Z', 'C72 108 82 146 122 230Z').replace('C72 96 74 108 80 230Z', 'C72 108 82 146 122 230Z').replace('M80 230C74 108 72 98 76 90', 'M122 230C82 146 72 108 76 90').replace('C54 98 58 110 62 230Z', 'C54 106 64 150 90 230Z')
  + '<path d="M24 142Q58 182 96 166" stroke-width="21"/><path d="M24 142Q58 182 96 166" stroke="#7a4a3a" stroke-width="11"/><circle cx="70" cy="170" r="14" fill="url(#dk-g-steel)"/><circle cx="70" cy="170" r="7" fill="#4ae6ff" stroke-width="3"/>';

const SCENES = {
  day: `<rect width="300" height="480" fill="url(#dk-g-sky)"/><g fill="#fff6c0"><circle cx="150" cy="150" r="118" opacity=".22"/><circle cx="150" cy="150" r="82" opacity=".35"/><circle cx="150" cy="150" r="50" fill="#fff2a0"/></g>${cloud(62, 92, .9)}${cloud(250, 64, .7, .9)}${cloud(226, 196, .55, .85)}
    ${CLIFFS('#ffc49a', 'url(#dk-g-rock)', 'url(#dk-g-rock)', '#8f2f34', '#6fcf4a')}${RIVER('#35bdf5', '#d6f6ff', 1)}${tree(22, 172, .9, '#3fae4a')}${tree(50, 172, .6, '#5fc84a')}${tree(272, 146, 1, '#3fae4a')}<path d="M232 166H244V338Q238 346 230 338Z" fill="#d6f6ff"/>`,
  night: `<rect width="300" height="480" fill="url(#dk-g-night)"/><path d="M0 120C60 60 120 150 180 92C220 56 260 80 300 50V120C250 124 220 122 180 152C120 196 60 130 0 180Z" fill="#4affc4" opacity=".35"/><path d="M0 142C60 90 130 166 190 114C230 84 262 100 300 80V120C250 124 220 122 180 152C120 196 60 130 0 180Z" fill="#b07bff" opacity=".5"/>
    <g fill="#fff6c0"><circle cx="150" cy="116" r="84" opacity=".16"/><circle cx="150" cy="116" r="48"/></g><circle cx="136" cy="106" r="9" fill="#e8cf96"/><circle cx="166" cy="128" r="7" fill="#e8cf96"/><circle cx="160" cy="98" r="4" fill="#e8cf96"/><g stroke="none">${[[40, 40, 10], [96, 26, 6], [214, 36, 8], [268, 100, 11], [30, 112, 7], [246, 178, 7], [80, 190, 6], [196, 206, 5]].map(t => twinkle(...t)).join('')}</g>
    ${CLIFFS('#6a4fb4', '#4a3a9e', 'url(#dk-g-rocknight)', '#8f7bff', '#3a8f8a')}${RIVER('#4a52d8', '#aef0ff', .9)}${gem(24, 176, .8, '#3fe0ff', '#c4f8ff')}${gem(46, 178, .5, '#ff7ad8', '#ffd0f2')}${gem(270, 150, .9, '#ff7ad8', '#ffd0f2')}${gem(248, 154, .5, '#8affc8', '#dfffee')}${gem(64, 420, .8, '#3fe0ff', '#c4f8ff')}${gem(236, 420, .7, '#8affc8', '#dfffee')}`,
  ice: `<rect width="300" height="480" fill="url(#dk-g-snowsky)"/><path d="M0 150C70 90 120 170 190 110C230 78 262 96 300 72V126C250 140 220 136 182 164C120 208 60 150 0 200Z" fill="#7affd8" opacity=".4"/><g fill="#fff"><circle cx="86" cy="96" r="60" opacity=".22"/><circle cx="86" cy="96" r="36" opacity=".8"/></g>
    <path d="M96 262L150 150L204 262Z" fill="#8fb4ec"/><path d="M150 150L128 196L142 206L152 192L166 208L172 196Z" fill="#fff"/>${CLIFFS('#a9c9f6', '#7fa6e6', 'url(#dk-g-rockice)', '#ffffff', '#ffffff')}${RIVER('#5fc4ee', '#ffffff', .9)}
    <path d="M8 178H24V236L16 262L8 236ZM30 182H46V214L38 236L30 214ZM50 186H62V206L56 220L50 206ZM246 158H262V222L254 250L246 222ZM268 154H284V200L276 222L268 200Z" fill="#dff6ff"/>${[[22, 172, .95], [270, 146, 1.05]].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-3 2V-10H3V2Z" fill="#5a4a6a"/><path d="M0-62L20-8H-20Z" fill="#2f8f92"/><path d="M0-62L11-34L4-38L-2-30L-11-34Z" fill="#fff"/></g>`).join('')}${gem(58, 424, .7, '#5fe0ff', '#dcfaff')}${gem(242, 420, .8, '#a890ff', '#e4dcff')}
    <g fill="#fff">${[[40, 60, 4], [120, 40, 3], [200, 70, 5], [260, 30, 4], [240, 130, 3], [30, 140, 3], [170, 24, 4], [104, 240, 4], [196, 300, 4], [140, 330, 3], [84, 380, 5], [226, 370, 4], [280, 260, 4], [14, 300, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`,
  space: `<rect width="300" height="480" fill="url(#dk-g-space)"/><g stroke="none">${[[40, 40, 9], [96, 26, 6], [262, 60, 8], [30, 132, 7], [264, 172, 7], [80, 200, 6], [212, 214, 5]].map(t => twinkle(...t)).join('')}</g>
    <g transform="translate(158 126) rotate(-16)"><path d="M-108 0A108 27 0 0 1 108 0L90 0A90 17 0 0 0 -90 0Z" fill="#ffd98a"/><circle r="62" fill="url(#dk-g-planet)"/><path d="M-60-14Q0 6 60-16M-61 8Q0 30 61 6M-46 40Q0 56 46 40" stroke="#fff" stroke-width="6" fill="none" opacity=".3"/><path d="M-108 0A108 27 0 0 0 108 0L90 0A90 17 0 0 1 -90 0Z" fill="#fff0c4"/></g>
    ${CLIFFS('#8a3aa8', '#6a2ab4', 'url(#dk-g-rockspace)', '#e06bff', '#ff5fc0')}${RIVER('#3fe07a', '#eaffd0', .9)}<path d="M20 172V96L30 74L40 96V172ZM262 146V84L270 66L278 84V146Z" fill="#241046"/><path d="M26 104H34V112H26ZM26 124H34V132H26ZM266 94H274V102H266ZM266 112H274V120H266Z" fill="#ff5a4a"/><circle cx="30" cy="70" r="5" fill="#ff5a4a"/><circle cx="270" cy="62" r="5" fill="#ff5a4a"/>
    ${gem(56, 178, .6, '#3fe0ff', '#c4f8ff')}${gem(64, 420, .9, '#ff5fd0', '#ffd0f2')}${gem(40, 430, .6, '#3fe0ff', '#c4f8ff')}${gem(240, 420, .9, '#3fe0ff', '#c4f8ff')}${gem(262, 426, .6, '#ff5fd0', '#ffd0f2')}`,
};
// The canyon behind the loading screen.
const canyon = () => svg(`<svg class="canyon" viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>${grad('haze', ['#ffb98f', '#ffd9b4', '#fff0d8'])}${grad('mesa', ['#f79a6a', '#ffbf94', '#ffe2c4'])}</defs>
  <path d="M0 340L90 330L120 262H210L236 320L520 350L556 268H700L730 338L900 350L930 286H1010L1036 344L1330 330L1360 250H1470L1496 322L1600 330V620H0Z" fill="url(#dk-g-haze)"/>
  <path d="M150 620L190 400L170 300H330L362 420L460 470L520 620ZM1450 620L1424 420L1440 280H1270L1236 410L1140 470L1060 620Z" fill="url(#dk-g-mesa)"/><path d="M176 340H342M186 390H354M170 460H440M1434 330H1258M1426 390H1242M1430 460H1160" stroke="#c4553f" stroke-width="8" opacity=".28"/>
  <path d="M0 240H190L214 380L300 420L330 520L430 620H0ZM1600 210H1390L1366 370L1270 420L1240 520L1130 620H1600Z" fill="url(#dk-g-rock)"/><path d="M0 290H196M0 350H208M0 440H300M0 520H326M1600 262H1384M1600 330H1372M1600 430H1268M1600 520H1240" stroke="#8f2f34" stroke-width="9" opacity=".35"/><path d="M150 240L190 240L214 380L300 420L330 520L430 620H372L282 536L250 440L170 396ZM1430 210H1390L1366 370L1270 420L1240 520L1130 620H1190L1284 536L1312 440L1408 390Z" fill="#8f2f34" opacity=".28"/>
  <path d="M96 232H132V600H88Z" fill="#c9f2ff"/><path d="M104 260V560M122 300V600" stroke="#fff" stroke-width="6"/><path d="M0 232Q100 198 196 238L194 268Q100 228 0 264ZM1600 202Q1490 164 1386 208L1388 238Q1490 196 1600 234Z" fill="#6fcf4a"/>
  ${tree(50, 232, 2, '#3fae4a')}${tree(168, 230, 1.3, '#5fc84a')}${tree(1500, 196, 2.2, '#3fae4a')}${tree(1430, 202, 1.3, '#5fc84a')}
  <g opacity=".75">${cloud(250, 550, 3.4)}${cloud(620, 570, 3.6)}${cloud(1010, 565, 3.8)}${cloud(1380, 550, 3.4)}</g>${cloud(60, 612, 3.6)}${cloud(440, 632, 3.8)}${cloud(820, 636, 4.2)}${cloud(1210, 632, 3.9)}${cloud(1560, 606, 3.6)}<path d="M-9 596H1609V640H-9Z" fill="#fff"/></svg>`);

function sprite() {
  const { 'g-defs': defs, ...symbols } = ART, board = n => n.startsWith('bust') ? '-22 -14 164 200' : '-5 -8 130 134';
  return svg(`<svg class="sprite" aria-hidden="true"><defs>${defs}${Object.entries(symbols).map(([n, d]) => `<symbol id="dk-${n}" viewBox="${board(n)}" overflow="visible"><g fill="none" stroke="${INK}" stroke-width="5.500" stroke-linejoin="round" stroke-linecap="round">${d}</g></symbol>`).join('')}${Object.entries(SCENES).map(([n, d]) => `<symbol id="dk-scene-${n}" viewBox="0 0 300 480" preserveAspectRatio="xMidYMid slice">${d}</symbol>`).join('')}</defs></svg>`);
}

// Painted pictures (assets/img): key art, logo and faces
const imageURL = name => { const p = `assets/img/${name}.webp`; return globalThis.__ASSETS?.[p] ?? new URL('../../' + p, import.meta.url).href; };
const image = (name, cls) => h('img', { class: cls, src: imageURL(name), alt: '', draggable: 'false' });
function logo() { const el = image('logo', 'logo painted'); el.alt = CONFIG.title; el.addEventListener('error', () => el.replaceWith(drawnLogo())); return el; }

// The drawn logo, in case the picture is missing: chunky 3D lettering on two arcs, fire on the first half of the title and rainbow on the second.
function drawnLogo() {
  const words = CONFIG.title.toUpperCase().split(' '), half = Math.ceil(words.length / 2), lines = [words.slice(0, half).join(' '), words.slice(half).join(' ')];
  const text = (i, extra) => `<text ${extra}><textPath href="#dk-arc${i}" startOffset="50%" text-anchor="middle" textLength="${i ? 836 : 760}" lengthAdjust="spacingAndGlyphs"></textPath></text>`;
  const depth = i => Array.from({ length: 7 }, (_, k) => text(i, `transform="translate(0 ${16 - k * 2})" stroke="${INK}" stroke-width="26" fill="${INK}"`)).join('');
  const flame = (x, y, s, d) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="flame" style="animation-delay:${d}s"><path d="M-22 40C-34 10-14-6-16-40C2-28 8-10 6 0C14-8 14-20 12-30C30-10 34 20 20 40Z" fill="#ff5a1a"/><path d="M-12 40C-20 18-6 8-6-12C6 0 6 10 5 16C12 10 12 4 12-2C22 12 20 30 12 40Z" fill="#ffc22e"/></g></g>`;
  const el = svg(`<svg class="logo" viewBox="0 0 1000 330" role="img"><defs>
    <path id="dk-arc0" d="M90 158Q500 92 910 158"/><path id="dk-arc1" d="M60 270Q500 246 940 270"/>
    <clipPath id="dk-gloss0">${text(0, 'class="l0"')}</clipPath><clipPath id="dk-gloss1">${text(1, 'class="l1"')}</clipPath>
    ${grad('logofire', ['#f01f1f', '#ff5a14', '#ff9a14', '#ffd52e', '#fff9b8'])}${grad('logorainbow', ['#ff4f8b', '#ff8f3a', '#ffd93a', '#4fdc78', '#36b9ff', '#8f6bff', '#ff62cf'], 1, 0)}</defs>
    <g class="flames">${[[150, 70, 1.25, 0], [232, 48, 1.5, -.5], [318, 38, 1.15, -.9], [402, 24, 1.6, -.2], [506, 20, 1.3, -.7], [648, 26, 1.6, -1.1], [724, 40, 1.15, -.35], [790, 52, 1.55, -.8], [848, 64, 1.05, -.15]].map(f => flame(...f)).join('')}</g>
    <g class="l0">${depth(0)}</g><g class="l1">${depth(1)}</g>
    <g class="l0">${text(0, 'stroke="#fff3c4" stroke-width="9" fill="none"')}${text(0, 'fill="url(#dk-g-logofire)"')}</g>
    <g class="l1">${text(1, 'stroke="#fff" stroke-width="8" fill="none"')}${text(1, 'fill="url(#dk-g-logorainbow)"')}</g>
    <path clip-path="url(#dk-gloss0)" d="M60 128Q500 58 940 128V60Q500 0 60 60Z" fill="#fff" opacity=".12"/><path clip-path="url(#dk-gloss1)" d="M30 240Q500 214 970 240V170H30Z" fill="#fff" opacity=".22"/>
    <g class="glints">${twinkle(104, 178, 26)}${twinkle(912, 210, 30)}${twinkle(742, 92, 20)}${twinkle(356, 286, 18)}</g></svg>`);
  el.setAttribute('aria-label', CONFIG.title);
  for (const t of el.querySelectorAll('textPath')) t.textContent = lines[+t.getAttribute('href').slice(-1)];
  return el;
}

// ---------------------------------------------------------------- widgets

const ACTIONS = ['blast', 'karate', 'special', 'pup'];
const KEYS = {
  'keys-left': { move: ['W', 'A', 'S', 'D'], blast: 'Space', karate: 'F', special: 'G', pup: 'E' },
  'keys-right': { move: ['up', 'left', 'down', 'right'], blast: 'Enter', karate: 'L', special: 'K', pup: 'J' },
};
const PAD_BUTTONS = { blast: 'a', karate: 'x', special: 'y', pup: 'b' };
const PAD_ART = { xbox: 'pad', ps: 'ps', pad: 'any' };             // symbol name prefix for each controller brand
const ARROW = { up: 0, right: 90, down: 180, left: 270 };

const pupOf = hero => CONFIG.pups[PUP[hero]];
const pupIcon = hero => PUP[hero] === 'blue' ? 'shuki' : 'taco';
const mountIcon = hero => hero === 'yuki' ? 'unicorn' : 'dragon';
const BOSS_ART = [[/serpent/i, 'serpent'], [/penguin/i, 'penguin'], [/yeti/i, 'yeti'], [/shark/i, 'shark'], [/mothership/i, 'octopus']];
const GUARDS = { day: ['mech'], night: ['serpent', 'mech'], ice: ['penguin', 'yeti'], space: ['shark', 'octopus'] };      // who waits on each flight
const bossIcon = name => BOSS_ART.find(([words]) => words.test(name))?.[1] ?? 'mech';
const actionIcon = (hero, action) => ({ karate: 'karate', pup: pupIcon(hero) })[action] ?? `${action}-${hero}`;
const actionName = (hero, action) => ({
  blast: hero === 'yuki' ? 'Magic' : 'Tech', karate: 'Karate', special: CONFIG.heroes[hero].special, pup: pupOf(hero).name,
})[action];

function keycap(key) {
  if (!(key in ARROW)) return h('kbd', { class: key.length > 1 ? 'key wide' : 'key' }, key);
  return h('kbd.key', svg(`<svg class="i" viewBox="0 0 40 40" style="transform:rotate(${ARROW[key]}deg)"><path d="M20 8L33 26H7Z" fill="currentColor"/></svg>`));
}
// The picture of the button that does `action` on this device.
function glyph(device, action) {
  if (KEYS[device]) return keycap(KEYS[device][action]);
  return icon(PAD_ART[device] ? `${PAD_ART[device]}-${PAD_BUTTONS[action]}` : 'tap', 'pad');
}
// Who steers this hero, as a picture.
function deviceArt(device) {
  if (!KEYS[device]) return icon({ touch: 'phone', ai: 'robot' }[device] ?? 'gamepad', 'device');
  const [up, left, down, right] = KEYS[device].move.map(keycap);
  return h('.keys', up, h('br'), left, down, right);
}

// A round gauge; setRing takes 0..100.
const ring = color => svg(`<svg class="ring ${color}" viewBox="0 0 120 120"><circle class="halo" cx="60" cy="60" r="61"/>
  <circle class="track" cx="60" cy="60" r="50"/><circle class="fill" cx="60" cy="60" r="50" pathLength="100"/></svg>`);
const setRing = (el, percent) => { el.lastElementChild.style.strokeDashoffset = 100 - percent; };

// A button that takes part in controller navigation.
function button(cls, onpress, ...kids) {
  const b = h('button', { type: 'button', class: 'btn ' + cls, 'data-nav': '' }, ...kids);
  b.onpress = onpress; return b;
}
const bigButton = (cls, ic, label, onpress) => button('big ' + cls, onpress, h('span.face', icon(ic), lettering(label, 'label')));
const roundButton = (cls, ic, label, onpress) => button('round ' + cls, onpress, h('span.face', icon(ic)), lettering(label, 'label soft'));
const heading = text => h('.heading', lettering(text));

// White karate-uniform panel with a tied belt as its title bar.
const panel = (cls, title, ...kids) => h('section', { class: 'panel ' + cls },
  title && h('header.belt', icon('knot', 'knot'), h('h2', lettering(title))), h('.panel-body', ...kids));

// A controller with the parts the game uses picked out.
const padDrawing = () => svg(`<svg class="pad-drawing" viewBox="0 0 260 128"><g fill="none" stroke="${INK}" stroke-width="5.500" stroke-linejoin="round" stroke-linecap="round">
  <path d="M84 10H176C216 10 234 44 242 92C246 124 212 130 194 108L176 88H84L66 108C48 130 14 124 18 92C26 44 44 10 84 10Z" fill="url(#dk-g-pearl)"/>
  <circle cx="74" cy="46" r="25" fill="#ffe36a"/><circle cx="74" cy="46" r="13" fill="#5d5488"/><path d="M74 24V29M74 63V68M52 46H57M91 46H96" stroke-width="5"/>
  <path d="M104 62V80M95 71H113" stroke="#5d5488" stroke-width="8"/><circle cx="156" cy="72" r="10" fill="#cfc2ea" stroke-width="4"/><path d="M122 32H138" stroke-width="7"/>
  <g stroke-width="4"><circle cx="190" cy="27" r="9.500" fill="url(#dk-g-gold)"/><circle cx="190" cy="65" r="9.500" fill="url(#dk-g-green)"/>
  <circle cx="171" cy="46" r="9.500" fill="url(#dk-g-cyan)"/><circle cx="209" cy="46" r="9.500" fill="url(#dk-g-heart)"/></g></g></svg>`);

// ---------------------------------------------------------------- the interface

export function createUI(root, cb = {}, { full: canFull = false } = {}) {
  const call = (name, ...args) => cb[name]?.(...args), sound = name => { if (!ui.classList.contains('rehearsal')) call('onSound', name); };
  const settings = store.get('settings', { music: .7, sfx: .9, voice: .9, quality: 'auto', autoYuki: true, autoPreston: false, full: false });
  const looks = { yuki: store.get('look.yuki', {}), preston: store.get('look.preston', {}) };
  const pick = store.get('pick', { mode: 'solo', hero: 'yuki', mission: 'day', level: 'normal' });
  const padded = () => HEROES.some(hero => ['xbox', 'ps', 'pad'].includes(players[hero].device));
  const players = { yuki: { human: true, device: 'keys-left' }, preston: { human: true, device: 'keys-right' } };

  const hudEl = h('.hud'), touchEl = h('.touch', { hidden: '' }), screensEl = h('.screens');
  const ui = h('.dk', { 'data-screen': 'none' }, sprite(), hudEl, touchEl, screensEl, h('.turn', h('.turn-phone', icon('phone')), lettering('Turn me!')));
  const ready = loadStyles(ui); root.append(ui);

  // Portraits follow the chosen colours through CSS variables.
  function applyLook(hero) {
    for (const part of ['skin', 'hair', 'outfit', 'mount']) {
      if (looks[hero][part]) ui.style.setProperty(`--${hero}-${part}`, looks[hero][part]); else ui.style.removeProperty(`--${hero}-${part}`);
    }
  }
  for (const hero of HEROES) { ui.style.setProperty('--' + hero, CONFIG.heroes[hero].color); applyLook(hero); }

  function setSetting(key, value) { settings[key] = value; store.set('settings', settings); call('onSetting', key, value); }
  function setPick(change) { Object.assign(pick, change); store.set('pick', pick); }
  // Tell the game about saved choices once it is up and showing its title.
  let restored = false;
  function restore() {
    if (restored) return; restored = true;
    for (const [key, value] of Object.entries(settings)) if (key !== 'quality' || value !== 'auto') call('onSetting', key, value);
    for (const hero of HEROES) if (Object.keys(looks[hero]).length) call('onLook', hero, { ...looks[hero] });
  }

  // Full screen: every button for it shows the same state. `chosen`: someone asked for the change, so remember it.
  const fullButtons = []; let isFull = false;
  function full(on, chosen) { isFull = on; if (chosen && settings.full !== on) { settings.full = on; store.set('settings', settings); } fullButtons.forEach(draw => draw(on)); }
  function fullButton(make) {
    if (!canFull) return null;
    const el = make('full', () => call('onFull')), use = el.querySelector('use'); el.dataset.full = '';
    const draw = on => { use.setAttribute('href', on ? '#dk-window' : '#dk-full'); el.setAttribute('aria-pressed', on); }; fullButtons.push(draw); draw(isFull); return el;
  }
  function note(text) { const el = h('.note', { role: 'status' }, icon('full'), h('span', text)); ui.querySelector('.note')?.remove(); ui.append(el); setTimeout(() => el.remove(), 4000); }

  // ---- focus and navigation: move to the nearest control in the pressed direction
  let screen = 'none', stack = [], page = null, focus = null;
  const pages = {}, paw = h('span.paw', icon('paw'));

  function setFocus(el, quiet) {
    if (!el || el === focus) return;
    focus?.classList.remove('focus'); focus = page.last = el; el.classList.add('focus'); el.append(paw);
    if (navigator.userActivation?.isActive) el.focus({ preventScroll: true });   // for screen readers; sandboxed frames forbid it before the first press
    if (!quiet) sound('select');
    el.onfocused?.();
  }
  // Where a control sits on the page, ignoring any animation it is in the middle of.
  function place(el) {
    let left = 0, top = 0;
    for (let e = el; e && e !== page.el; e = e.offsetParent) { left += e.offsetLeft; top += e.offsetTop; }
    return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight, height: el.offsetHeight };
  }
  const controls = () => [...page.el.querySelectorAll('[data-nav]')].filter(el => el.getClientRects().length);

  function nav(dir) {
    if (!page) return;
    if (!focus) return setFocus(page.first() ?? controls()[0]);
    const flat = dir === 'left' || dir === 'right', sign = dir === 'left' || dir === 'up' ? -1 : 1;
    if (flat && focus.onadjust) return focus.onadjust(sign);
    const a = place(focus); let best = null, low = Infinity;
    for (const el of controls()) {
      if (el === focus) continue;
      const b = place(el), dx = (b.left + b.right - a.left - a.right) / 2, dy = (b.top + b.bottom - a.top - a.bottom) / 2;
      const ahead = (flat ? dx : dy) * sign, aside = Math.abs(flat ? dy : dx);
      const gap = flat ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
      if (ahead < 4 || (flat && gap > a.height * 1.5)) continue;
      const cost = ahead + gap * 2.5 + aside * .3;
      if (cost < low) { low = cost; best = el; }
    }
    if (!best) { const by = `${sign * 8}px`; return focus.animate([{ translate: '0' }, { translate: flat ? by : `0 ${by}` }, { translate: '0' }], 160); }
    // Entering a group of choices lands on the chosen one.
    const group = best.closest('[data-group]');
    setFocus(group && !group.contains(focus) ? group.querySelector('.on') ?? best : best);
  }

  // Calls that hand over to the game. A second eager press is ignored while the game reacts to the first.
  let busy = 0;
  function handOver(name, ...args) { if (performance.now() < busy) return; busy = performance.now() + 700; call(name, ...args); }

  function press(el = focus) {
    if (!page) return;
    if (!el) return nav('down');
    setFocus(el, true); sound('confirm');
    el.animate([{ scale: '1' }, { scale: '.92' }, { scale: '1.03' }, { scale: '1' }], { duration: 260, easing: 'ease-out' });
    el.onpress?.();
  }
  function back() {
    if (stack.length > 1) { sound('select'); stack.pop(); open(stack.at(-1), true); }
    else if (screen === 'pause') { sound('confirm'); handOver('onResume'); }
  }
  function go(name) { stack.push(name); open(name); }
  const getPage = name => pages[name] ??= build[name]();
  function open(name, returning) {
    close(); page = getPage(name);
    if (!page.el.isConnected) screensEl.append(page.el);
    page.el.inert = false; page.enter?.(); page.el.classList.add('active'); ui.dataset.page = name;
    const first = (returning && page.last) || page.first();
    if (first) setFocus(first, true);
  }
  function close() {
    if (page) { page.el.classList.remove('active'); page.el.inert = true; }
    focus?.classList.remove('focus'); page = focus = null; paw.remove();
  }

  const controlAt = e => { const el = e.target.closest?.('[data-nav]'); return el && page?.el.contains(el) ? el : null; };
  screensEl.addEventListener('click', e => { const el = controlAt(e); if (el && !e.target.closest('[data-own]')) press(el); });
  screensEl.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) setFocus(controlAt(e)); });
  screensEl.addEventListener('focusin', e => setFocus(controlAt(e), true));
  // The game turns Enter and Space into press(); stop the browser from clicking a second time.
  ui.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); });
  ui.addEventListener('contextmenu', e => e.preventDefault());

  function sure(title, ic, event) {
    const stay = bigButton('go', 'play', 'Keep flying', () => handOver('onResume'));
    return { el: h('.page.modal', backButton(), panel('pause', title, stay, bigButton('coral', ic, 'Yes', () => handOver(event)))), first: () => stay };
  }

  // ---- screens. Each builder returns { el, first() -> control to focus, enter()?, set()? } and runs once.
  const backButton = () => button('round back', back, h('span.face', icon('back')));
  const preview = (mode, hero = pick.hero, more) => call('onPreview', { mode, hero, ...more });

  const build = {
    loading() {
      const TIPS = ['Saddling the unicorn...', 'Waking up the dragon...', 'Feeding the corgis...', 'Tying the karate belts...', 'Painting the sky...', 'Here we go!'];
      const words = lettering(TIPS[0], 'soft');
      const bar = h('.load', h('.load-track', h('.load-fill')), h('.load-riders', icon('unicorn'), icon('dragon')));
      const el = h('.page.loading', image('title', 'key-art'), logo(), bar, words);
      return { el, first: () => null, set(p, text) { el.style.setProperty('--p', clamp01(p)); setLettering(words, text || TIPS[Math.floor(clamp01(p) * (TIPS.length - 1))]); } };
    },

    home() {
      const one = bigButton('sunny', 'yuki', '1 Player', () => { setPick({ mode: 'solo' }); go('hero'); });
      const two = bigButton('sky', 'yuki', '2 Players', () => { setPick({ mode: 'coop' }); go('coop'); });
      two.querySelector('.i').after(icon('preston'));
      const el = h('.page.home', h('.top', logo()), h('.bar',
        h('.side', roundButton('pinkish', 'dress', 'Dress up', () => go('dress')), fullButton((ic, f) => roundButton('steel', ic, 'Full screen', f))),
        h('.mid', one, two),
        h('.side', roundButton('steel', 'gamepad', 'Controls', () => go('controls')), roundButton('steel', 'cog', 'Settings', () => go('settings')))));
      return {
        el, first: () => pick.mode === 'coop' ? two : one,
        enter() { one.querySelector('use').setAttribute('href', '#dk-' + pick.hero); preview('coop'); },
      };
    },

    hero() {
      const cards = {};
      for (const hero of HEROES) {
        const { name, mount, special } = CONFIG.heroes[hero];
        const card = cards[hero] = button('card hero-card ' + SIDE[hero], () => { setPick({ hero }); go('mission'); },
          h('span.face', { 'data-hero': hero },
            h('.art', h('.burst'), icon('mount-' + hero, 'mount'), icon('bust-' + hero, 'portrait')), h('.name', lettering(name)),
            h('.facts', h('span', icon(mountIcon(hero)), mount), h('span', icon('special-' + hero), special))));
        card.onfocused = () => preview('solo', hero);
      }
      return { el: h('.page.duo', backButton(), heading('Pick your hero!'), cards.yuki, cards.preston), first: () => cards[pick.hero] };
    },

    coop() {
      const seats = {};
      for (const hero of HEROES) {
        const who = h('.who'), status = h('.status');
        const el = h('.card.seat.' + SIDE[hero], h('.face', { 'data-hero': hero },
          h('.art', h('.burst'), icon('bust-' + hero, 'portrait')), h('.name', lettering(CONFIG.heroes[hero].name)), who, status));
        seats[hero] = { el, set({ human, device }) {
          el.classList.toggle('joined', !!human);
          who.replaceChildren(human ? deviceArt(device) : icon('gamepad', 'device wiggle'));
          status.replaceChildren(...(human ? [icon('check'), 'Ready!'] : ['Press any button']));
        } };
      }
      const start = bigButton('go', 'play', "Let's go!", () => go('mission')), swap = roundButton('steel', 'swap', 'Swap', () => call('onSwap'));
      const set = () => { HEROES.forEach(hero => seats[hero].set(players[hero])); swap.hidden = !padded(); if (swap.hidden && focus === swap) setFocus(start); };
      const hop = hero => { if (page === pages.coop) seats[hero].el.querySelector('.art').animate([{ translate: '0' }, { translate: '0 -7%' }, { translate: '0' }], { duration: 260, easing: 'ease-out' }); };
      return {
        el: h('.page.duo', backButton(), heading('Who plays?'), seats.yuki.el, seats.preston.el, h('.foot', swap, start)),
        first: () => start, set, hop, enter() { preview('coop'); set(); },
      };
    },

    mission() {
      const start = mission => { setPick({ mission }); handOver('onStart', { mode: pick.mode, hero: pick.hero, mission, level: pick.level }); };
      const card = (mission, side) => {
        const b = button('card mission-card ' + side, () => start(mission),
          h('span.face', h('.scene', svg(`<svg><use href="#dk-scene-${mission}"/></svg>`)), h('span.won', icon('knot')), h('span.guards', GUARDS[mission].map(b => icon(b))), h('.name', lettering(CONFIG.missions[mission])), h('.name.sub', lettering('Adventure'))));
        b.onfocused = () => { setPick({ mission }); preview(pick.mode, pick.hero, { mission }); }; return b;
      };
      const cards = { day: card('day', 'at-left'), night: card('night', 'at-left inner'), ice: card('ice', 'at-right inner'), space: card('space', 'at-right') };
      const level = (id, name, stars) => {
        const b = button('level ' + id, () => { setPick({ level: id }); mark(); },
          h('span.face', h('span.pips', [1, 2, 3].map(n => icon(n <= stars ? 'star' : 'star-off'))), h('span.label', name)));
        b.dataset.level = id; return b;
      };
      const levels = [level('easy', 'Easy', 1), level('normal', 'Normal', 2), level('hard', 'Hard', 3)];
      const mark = () => levels.forEach(b => { const on = b.dataset.level === pick.level; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      // The best belt won on each flight hangs on its card
      const won = () => { const belts = store.get('belts', {}); for (const m in cards) { const el = cards[m].querySelector('.won'); el.hidden = !belts[m]; el.style.setProperty('--belt', BELTS[belts[m] - 1]?.[1] ?? ''); } };
      return {
        el: h('.page.duo.four', backButton(), heading('Pick a flight!'), ...Object.values(cards), h('.foot.levels', { 'data-group': '' }, levels)),
        first: () => cards[pick.mission], enter() { mark(); won(); },
      };
    },

    dress() {
      // The first colour in each list is the one the 3D model is made with.
      const HAIR = ['#17131a', '#7a4527', '#b5562a', '#eab95c', '#ff7ec2', '#4a7dff', '#9a5cff'], SKIN = ['#ffe2cc', '#e8b088', '#cf9262', '#a86c44', '#7c4c30', '#5a3422', '#8fd46a'];
      const OUTFIT = ['#ff8fcd', '#a06bff', '#2b6bff', '#20222e', '#e8343b', '#2fb36a', '#ffc23a'];
      const COLORS = {
        yuki: { hair: ['#3d2318', ...HAIR], skin: ['#f3b48f', ...SKIN], outfit: ['#d9d9e4', ...OUTFIT], mount: ['#d9d9e4', '#ffb3dc', '#c9b0ff', '#a9dcff', '#aef0cf', '#ffdf8a', '#ff9a8a', '#3a3450'] },
        preston: { hair: ['#3a261d', ...HAIR], skin: ['#edb08c', ...SKIN], outfit: ['#d9d9e0', ...OUTFIT], mount: ['#b8130d', '#ff7a1a', '#ffc23a', '#2f9e4c', '#1fb5b0', '#2567e0', '#7a35cf', '#2a2a35'] },
      };
      let hero = pick.hero; const groups = [];

      // Always sends all four colours, so taking a colour back works too.
      function saveLook() {
        const own = Object.fromEntries(Object.entries(COLORS[hero]).map(([part, list]) => [part, list[0]]));
        store.set('look.' + hero, looks[hero]); applyLook(hero); call('onLook', hero, { ...own, ...looks[hero] });
      }
      function group(part, title, ic) {
        const head = h('h3', icon(ic), title);
        const swatches = Array.from({ length: 8 }, (_, i) => button('swatch', () => {
          if (i) looks[hero][part] = COLORS[hero][part][i]; else delete looks[hero][part];
          saveLook(); draw();
        }, icon('check')));
        const draw = () => {
          const list = COLORS[hero][part], chosen = looks[hero][part] ?? list[0];
          swatches.forEach((b, i) => { b.style.setProperty('--c', list[i]); b.classList.toggle('on', list[i] === chosen); b.setAttribute('aria-label', `${title} ${i + 1}`); });
          if (part === 'mount') head.replaceChildren(icon(mountIcon(hero)), CONFIG.heroes[hero].mount);
        };
        groups.push(draw); return h('.group', head, h('.swatches', { 'data-group': '' }, swatches));
      }
      const tabs = HEROES.map(id => button('tab', () => choose(id), h('span.face', { 'data-hero': id }, icon(id), h('span.label', CONFIG.heroes[id].name))));
      const reset = roundButton('steel', 'reset', 'Reset', () => {
        for (const part in looks[hero]) delete looks[hero][part];
        saveLook(); refresh();
      });
      const refresh = () => { groups.forEach(draw => draw()); tabs.forEach((tab, i) => tab.classList.toggle('on', HEROES[i] === hero)); };
      const choose = id => { hero = id; refresh(); preview('solo', hero); };
      const el = h('.page.dress', backButton(), heading('Dress up!'),
        panel('left', null, group('hair', 'Hair', 'hair'), group('skin', 'Skin', 'face')),
        panel('right', null, group('outfit', 'Outfit', 'dress'), group('mount', 'Ride', 'unicorn')),
        h('.foot', reset, h('.tabs', { 'data-group': '' }, tabs), roundButton('go', 'check', 'Done', back)));
      return { el, first: () => tabs[HEROES.indexOf(hero)], enter: () => choose(hero) };
    },

    settings() {
      const row = (ic, title, control, onadjust, onpress) => {
        const el = h('.setting', { 'data-nav': '', role: 'button', tabindex: '-1' }, icon(ic), h('span.label', title), control);
        return Object.assign(el, { onadjust, onpress });
      };
      const volume = (key, title) => {
        const bars = Array.from({ length: 10 }, (_, i) => h('i', { 'data-own': '', style: `--n:${i}`, onclick: () => set((i + 1) / 10) }));
        const draw = () => bars.forEach((bar, i) => bar.classList.toggle('on', i < Math.round(settings[key] * 10)));
        const set = v => { setSetting(key, Math.round(clamp01(v) * 10) / 10); draw(); sound('select'); };
        draw(); return row(key, title, h('.bars', bars), step => set(settings[key] + step * .1), () => set(settings[key] >= 1 ? .1 : settings[key] + .1));   // a press never silences it
      };
      const quality = () => {
        const names = ['auto', 'low', 'medium', 'high', 'ultra'], label = name => name[0].toUpperCase() + name.slice(1);
        const chips = names.map(name => h('i', { 'data-own': '', onclick: () => set(name) }, label(name)));
        const draw = () => chips.forEach((chip, i) => chip.classList.toggle('on', names[i] === settings.quality));
        const set = name => { setSetting('quality', name); draw(); sound('select'); };
        const step = by => set(names[(names.indexOf(settings.quality) + by + names.length) % names.length]);
        draw(); return row('screen', 'Graphics', h('.chips', chips), step, () => step(1));
      };
      const helper = hero => {
        const key = hero === 'yuki' ? 'autoYuki' : 'autoPreston', light = h('span.switch', h('i'));
        const draw = () => light.classList.toggle('on', !!settings[key]), set = on => { setSetting(key, on); draw(); };
        draw(); const el = row(hero, 'Auto blast', h('span.with', icon('blast-' + hero), light), step => setFocus(el.parentElement.children[+(step > 0)]), () => set(!settings[key])); return el;
      };
      const music = volume('music', 'Music');
      const el = h('.page.modal', backButton(), panel('settings', 'Settings',
        music, volume('sfx', 'Sounds'), volume('voice', 'Voices'), quality(), h('.pair', helper('yuki'), helper('preston'))));
      return { el, first: () => music };
    },

    controls() {
      const column = (hero, ic, title, move, rows) => h('.how', hero && { 'data-hero': hero }, h('.how-head', icon(ic), h('b', title)), h('.how-move', move), rows);
      const keys = (hero, device) => column(hero, hero, CONFIG.heroes[hero].name, deviceArt(device),
        ACTIONS.map(a => h('.how-row', h('span.cap', glyph(device, a)), icon(actionIcon(hero, a)), h('span', actionName(hero, a)))));
      const names = { blast: 'Blast', karate: 'Karate', special: 'Super', pup: 'Corgi' };
      const pad = column(null, 'gamepad', 'Controller', padDrawing(), ACTIONS.map(a => h('.how-row', h('span.cap', glyph('xbox', a), glyph('ps', a)), h('span', names[a]))));
      const exit = backButton();
      return {
        el: h('.page.modal', exit, panel('how-to', 'Controls', h('.hows', keys('yuki', 'keys-left'), pad, keys('preston', 'keys-right')),
          h('.how-foot', h('span', keycap('Esc'), icon('menu'), 'Pause'), canFull && h('span', keycap('V'), 'Full screen'), h('span', icon('view'), 'Swap heroes (when paused)')))),
        first: () => exit,
      };
    },

    paused() {
      const resume = bigButton('go', 'play', 'Keep flying', () => handOver('onResume')), swap = bigButton('steel', 'swap', 'Swap', () => call('onSwap')), home = bigButton('coral', 'home', 'Home', () => go('sureQuit'));
      return {
        el: h('.page.modal', panel('pause', 'Paused', resume,
          bigButton('steel', 'gamepad', 'Controls', () => go('controls')),
          bigButton('steel', 'cog', 'Settings', () => go('settings')), fullButton((ic, f) => bigButton('steel', ic, 'Full screen', f)),
          swap, bigButton('sunny', 'retry', 'Start over', () => go('sureRestart')), home)),
        first: () => resume, enter() { swap.hidden = pick.mode !== 'coop' || !padded(); home.style.gridColumn = swap.hidden === !!canFull ? '1 / -1' : 'auto'; },
      };
    },
    // Both end the flight, so they ask once more
    sureRestart: () => sure('Start over?', 'retry', 'onRestart'), sureQuit: () => sure('Go home?', 'home', 'onQuit'),

    results() {
      const medals = BELTS.map(() => h('.medal', icon('star-off'), icon('star', 'won'))), belt = lettering(''), values = {};
      const stat = (id, ic) => h('.stat', icon(ic), values[id] = h('b'));
      const next = bigButton('go', 'next', 'Next flight', () => handOver('onContinue')), again = bigButton('sunny', 'retry', 'Again', () => handOver('onRestart'));
      const home = bigButton('coral', 'home', 'Home', () => handOver('onQuit'));
      const paper = Array.from({ length: 36 }, (_, i) => h('i', { style: `--x:${i * 37 % 100}%;--d:${-(i * .43) % 5}s;--h:${i * 47 % 360}` }));
      const el = h('.page.results', h('.confetti', paper),
        h('.top', h('.medals', medals), lettering('Hooray!', 'gold'), h('.belt.rank', icon('knot', 'knot'), belt)),
        h('.foot', h('.stats', stat('stars', 'star'), stat('robots', 'robot'), stat('time', 'clock'), stat('score', 'trophy')), h('.row', home, again, next)));
      medals.forEach(m => m.lastElementChild.addEventListener('animationstart', () => sound('star')));
      return { el, first: () => next.hidden ? again : next, set(d) {
        const rank = Math.min(3, Math.max(1, Math.round(d.rank) || 1)), [name, color] = BELTS[rank - 1], seconds = Math.floor(+d.time || 0);
        const belts = store.get('belts', {}); if (d.mission && !(belts[d.mission] >= rank)) { belts[d.mission] = rank; store.set('belts', belts); }
        setLettering(belt, name); el.style.setProperty('--belt', color); medals.forEach((m, i) => m.classList.toggle('got', i < rank));
        for (const id of ['stars', 'robots', 'score']) values[id].textContent = fmt(d[id]);
        values.time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
        next.hidden = !d.next;
        setLettering(next.querySelector('.label'), CONFIG.missions[d.next] ? CONFIG.missions[d.next] + ' flight' : 'Next flight');
        if (page === pages.results) setFocus(this.first(), true);
      } };
    },

    gameover() {
      const score = lettering(''), tries = h('.tries'), again = bigButton('go huge', 'retry', 'Try again', () => handOver('onContinue'));
      const fan = (side, pup, words) => h('.fan.' + side, icon(pup), h('.bubble', words));
      const el = h('.page.gameover', h('.top', lettering('So close!', 'gold'), h('.tally-line', icon('trophy'), score)),
        fan('left', 'shuki', 'You can do it!'), fan('right', 'taco', 'Again! Again!'),
        h('.foot', tries, h('.row', bigButton('coral', 'home', 'Home', () => handOver('onQuit')), again)));
      return { el, first: () => again, set(d) {
        setLettering(score, fmt(d.score));
        const left = Number.isFinite(d.continues) ? Math.min(9, Math.max(0, d.continues)) : 0;
        tries.replaceChildren(...Array.from({ length: left }, () => icon('heart'))); setLettering(again.querySelector('.label'), left ? 'Try again' : 'Start over');
      } };
    },
  };

  // ---- in-game display
  let mode = 'solo', lead = 'yuki', touch = null;
  // The painted faces show the heroes in their own colours; dressed-up heroes get the drawn ones, which can change colour
  const dyed = hero => ['hair', 'skin', 'outfit'].some(k => looks[hero][k] && looks[hero][k] !== colorsOf(hero)[k]);
  const colorsOf = hero => ({ hair: hero === 'yuki' ? '#3d2318' : '#3a261d', skin: hero === 'yuki' ? '#f3b48f' : '#edb08c', outfit: hero === 'yuki' ? '#d9d9e4' : '#d9d9e0' });
  const faceOf = (hero, yell) => dyed(hero) ? icon('bust-' + hero) : image(`face_${hero}${yell ? '_yell' : ''}`, 'photo');

  const RADIO = { yuki: CONFIG.heroes.yuki.color, preston: CONFIG.heroes.preston.color, corgi_blue: '#2f7bff', corgi_red: '#ff3a3a', unicorn: '#c78bff', dragon: '#ff7a2a', octopus_king: '#b04bff' };
  let radioOff = 0;
  const views = { yuki: createView('yuki'), preston: createView('preston') }, shared = createShared(), wideLane = h('.lane'), radioEl = h('.radio');
  hudEl.append(views.yuki.el, views.preston.el, h('.divider'), shared.el, wideLane, radioEl);
  layout('solo', 'yuki');

  // One hero's half (or the whole screen in solo): hearts and lives, two meters, button hint, messages.
  function createView(hero) {
    const hearts = h('.hearts'), lives = h('.lives'), face = h('.badge-face'), badge = h('.badge', face, h('.badge-bubble'));
    const meter = (kind, color, ic) => { const gauge = ring(color), cue = h('.cue'); return { gauge, cue, el: h('.meter.' + kind, h('.rays'), gauge, kind === 'corgi' ? image(hero === 'yuki' ? 'face_corgi_blue' : 'face_corgi_red', 'art photo') : icon(ic, 'art'), cue) }; };
    const special = meter('special', 'gold', 'special-' + hero), pup = meter('corgi', PUP[hero], pupIcon(hero)), metersEl = h('.meters', special.el, pup.el);
    const hintEl = h('.hint'), lane = h('.lane'), edge = h('.edge'), restText = lettering('');
    const el = h('section.view', { 'data-hero': hero, hidden: '' }, edge, h('.life', badge, h('.vitals', hearts, lives)),
      metersEl, hintEl, h('.rest', icon(hero), restText), lane);

    let device = null, action = null, hintX = -1, hintY = -1, visible = false;
    function drawHint() {
      if (action) hintEl.replaceChildren(h('span.cap', glyph(device, action)), icon(actionIcon(hero, action)));
      hintEl.classList.toggle('show', !!action && visible);
    }
    // Keep the hint beside its hero, on the side with more room.
    function moveHint(x, y, seen) {
      x = Math.round(x * 250) / 250; y = Math.round(Math.min(.86, Math.max(.24, y)) * 250) / 250;
      if (x === hintX && y === hintY && seen === visible) return;
      hintX = x; hintY = y; visible = seen;
      hintEl.style.setProperty('--x', x); hintEl.style.setProperty('--y', y); hintEl.classList.toggle('flip', x > (mode === 'coop' ? .52 : .62)); hintEl.classList.toggle('show', !!action && seen);
    }
    const setMaxHp = watch(n => hearts.replaceChildren(...Array.from({ length: n }, () => h('span.heart', icon('heart-off'), icon('heart', 'full')))));
    const setHp = watch((hp, was) => {
      [...hearts.children].forEach((heart, i) => heart.classList.toggle('lost', i >= hp)); el.classList.toggle('danger', hp === 1);
      if (was > hp) badge.animate([{ rotate: '-14deg', scale: '1.15' }, { rotate: '12deg' }, { rotate: '-7deg' }, { rotate: '0deg', scale: '1' }], 420);
    });
    const setLives = watch(n => lives.replaceChildren(...(n > 5 ? [icon(hero), lettering('×' + n)] : Array.from({ length: Math.max(0, n) }, () => icon(hero)))));
    const setSpecial = watch(n => { setRing(special.gauge, n); el.classList.toggle('special-ready', n >= 100); touch?.level(hero, 'special', n); });
    const setPup = watch(n => { setRing(pup.gauge, n); el.classList.toggle('pup-ready', n >= 100); touch?.level(hero, 'pup', n); });
    const setDevice = watch(d => {
      device = d; const buttons = d in KEYS || d in PAD_ART;
      special.cue.replaceChildren(...(buttons ? [glyph(d, 'special')] : [])); pup.cue.replaceChildren(...(buttons ? [glyph(d, 'pup')] : [])); drawHint();
    });
    const setState = watch(state => {
      el.dataset.state = state;
      setLettering(restText, state === 'out' ? `Go ${CONFIG.heroes[other(hero)].name}!` : 'Bubble rest');
    });
    return {
      el, lane, edge, face() { face.replaceChildren(faceOf(hero)); },
      hint(next) { if (next !== action) { action = next; drawHint(); } },
      update(d) {
        setMaxHp(d.maxHp ?? 5); setHp(Math.ceil(d.hp)); setLives(d.lives | 0); setDevice(d.human ? d.device : 'ai');
        setSpecial(Math.floor(clamp01(d.special) * 100)); setPup(Math.floor(clamp01(d.pup) * 100));
        setState(d.out ? 'out' : d.bubble ? 'bubble' : 'fly');
        if (d.screen) moveHint(+d.screen.x || 0, +d.screen.y || 0, !!d.screen.visible);
        metersEl.classList.toggle('faint', mode === 'coop' && d.screen?.y > .7 && (hero === 'yuki' ? d.screen.x < .5 : d.screen.x > .5));   // the hero flies behind them
      },
    };
  }

  // Score, stars, combo, and the route to the boss (or the boss's health).
  function createShared() {
    const score = lettering(''), stars = lettering(''), starBox = h('.stars', icon('star'), stars), comboText = lettering('x2', 'gold'), combo = h('.combo', comboText);
    const route = h('.route', h('.route-track', h('.route-fill')), h('.riders', icon('yuki'), icon('preston')), icon('mech', 'goal'));
    const bossName = lettering(''), bossFace = h('.boss-face'), boss = h('.boss', bossFace, h('.boss-main', bossName, h('.boss-bar', h('i.ghost'), h('i.fill'))));
    const el = h('.shared', h('.tally', score, starBox, combo), h('.goalbar', route, boss));
    const bounce = { duration: 320, easing: 'cubic-bezier(.2,1.6,.4,1)' };

    const setScore = watch(n => setLettering(score, fmt(n)));
    const setStars = watch((n, was) => { setLettering(stars, fmt(n)); if (was != null) starBox.firstChild.animate([{ scale: '1.5', rotate: '-40deg' }, { scale: '1', rotate: '0deg' }], bounce); });
    const setCombo = watch(n => { combo.classList.toggle('show', n > 1); if (n > 1) { setLettering(comboText, 'x' + n); combo.animate([{ scale: '1.6' }, { scale: '1' }], bounce); } });
    const setGoal = watch(mission => { if (GUARDS[mission]) route.querySelector('.goal use').setAttribute('href', '#dk-' + GUARDS[mission].at(-1)); });
    const setProgress = watch(n => route.style.setProperty('--p', n / 1000));
    const setBoss = watch(name => { el.classList.toggle('fighting', !!name); if (name) { setLettering(bossName, name); bossFace.replaceChildren(icon(bossIcon(name))); } });
    const setBossHp = watch((n, was) => { boss.style.setProperty('--hp', n / 200); if (was > n) bossFace.animate([{ translate: '-6px 3px' }, { translate: '6px -3px' }, { translate: '0' }], 200); });
    let shown = 0;                                     // the score rolls up to its new value
    return { el, update(d) {
      const goal = +d.score || 0; shown = goal < shown || goal - shown < 2 ? goal : shown + (goal - shown) * .18;
      setScore(Math.round(shown)); setStars(d.stars | 0); setCombo(d.combo | 0); setGoal(d.mission); setProgress(Math.round(clamp01(d.progress) * 1000));
      setBoss(d.boss?.name ?? ''); if (d.boss) setBossHp(Math.round(clamp01(d.boss.hp) * 200));
    } };
  }

  // A short call over the radio with a face: who is yuki, preston, corgi_blue, corgi_red, unicorn, dragon or octopus_king
  function radio(who, text, { yell = false, time = 2600 } = {}) {
    clearTimeout(radioOff); const lines = lettering(String(text));
    radioEl.replaceChildren(h('.radio-face', HEROES.includes(who) ? faceOf(who, yell) : image('face_' + who, 'photo')), h('.radio-text', lines)); radioEl.style.setProperty('--hero', RADIO[who] ?? '#fff'); radioEl.dataset.who = who;
    radioEl.classList.remove('show'); void radioEl.offsetWidth; radioEl.classList.add('show'); radioOff = setTimeout(() => radioEl.classList.remove('show'), time);
  }

  function layout(newMode, hero = 'yuki') {
    mode = newMode; lead = hero; ui.dataset.mode = mode; ui.dataset.lead = lead; wideLane.replaceChildren();
    for (const id of HEROES) { views[id].el.hidden = mode === 'solo' && id !== lead; views[id].lane.replaceChildren(); views[id].hint(null); views[id].face(); } radioEl.classList.remove('show');
    touch?.dress();
  }

  // The picture that goes with a message, for players who cannot read yet.
  const PICTURES = [[/defeated|win/i, 'trophy'], [/life/i, 'heart'], [/fight|smash|kick/i, 'karate'], [/mech/i, 'mech'], ...BOSS_ART, [/checkpoint/i, 'check'], [/combo|star/i, 'star'], [/night/i, 'moon'], [/\bice\b/i, 'yeti'], [/space/i, 'octopus'], [/day/i, 'sun']];
  function shoutIcon(text, kind) {
    if (kind === 'boss') return icon(bossIcon(text));
    const pup = HEROES.find(hero => text.includes(pupOf(hero).name)), picture = PICTURES.find(([words]) => words.test(text))?.[1];
    return pup ? icon(pupIcon(pup)) : picture ? icon(picture) : kind === 'warn' ? icon('alert') : null;
  }
  // Long messages break into two lines at the middle space.
  function splitLines(text) {
    if (text.length < 17) return [text];
    const spaces = [...text.matchAll(/ /g)].map(m => m.index), middle = spaces.sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2))[0];
    return middle ? [text.slice(0, middle), text.slice(middle + 1)] : [text];
  }
  // One message at a time in the middle of each picture. With two players a short one for both appears in both halves; only the big banners cross the whole screen.
  function announce(text, { kind = 'good', who } = {}) {
    text = String(text); const small = kind === 'good' || kind === 'warn', big = '.level, .boss, .special', halves = HEROES.map(id => views[id].lane), own = mode === 'coop' && views[who]?.lane;
    if (own && wideLane.querySelector(big)) return;
    if (!own && !small) for (const lane of halves) lane.replaceChildren();
    for (const lane of own ? [own] : mode === 'coop' && small ? halves : [wideLane]) {
      if (small && (lane.querySelector(big) || wideLane.querySelector(big))) continue;      // small messages never cut off a big banner
      if (who && kind === 'good' && lane.querySelector('.warn')) continue;                  // and a cheer never covers a warning
      lane.replaceChildren(shout(text, kind, who));
    }
  }
  function shout(text, kind, who) {
    const lines = splitLines(text), words = h('.words', h('.lines', lines.map(line => lettering(line))));
    if (kind !== 'special') words.prepend(shoutIcon(text, kind) ?? '');
    else for (const hero of HEROES) if (!who || who === hero) words[hero === 'yuki' || who ? 'prepend' : 'append'](h('.cut-in', faceOf(hero, true)));   // no `who`: a move by both heroes
    const el = h('div', { class: 'shout ' + kind, style: `--len:${Math.max(7, ...lines.map(line => line.length))}` }, h('.band'), words);
    if (views[who]) el.dataset.hero = who; else if (kind === 'special') el.classList.add('duo-move');
    if (lines.length > 1) el.classList.add('two-lines');
    el.addEventListener('animationend', e => { if (e.target === el) el.remove(); }); return el;
  }

  // ---- touch controls: a floating thumb stick on the left, four round buttons on the right
  function createTouch(callback) {
    const state = { x: 0, y: 0, blast: false, karate: false, special: false, pup: false }, send = more => callback({ ...state, ...more });
    const capture = (el, e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ } };
    const whenLetGo = (el, fn) => { for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, fn); };

    const buttons = {}, art = {}, gauges = { special: ring('gold'), pup: ring('blue') };
    for (const action of ACTIONS) {
      const b = buttons[action] = h('.pad-btn.' + action, gauges[action], art[action] = h('span'));
      const set = down => { if (state[action] === down) return; state[action] = down; b.classList.toggle('down', down); send(); };
      b.addEventListener('pointerdown', e => { capture(b, e); set(true); }); whenLetGo(b, () => set(false));
    }

    const nub = h('.nub'), stick = h('.stick', nub), zone = h('.stick-zone', stick); let finger = null, startX = 0, startY = 0;
    zone.addEventListener('pointerdown', e => {
      if (finger !== null) return;
      capture(zone, e); finger = e.pointerId; startX = e.clientX; startY = e.clientY; const box = stick.getBoundingClientRect();
      stick.style.translate = `${startX - box.left - box.width / 2}px ${startY - box.top - box.height / 2}px`; stick.classList.add('down');
    });
    zone.addEventListener('pointermove', e => {
      if (e.pointerId !== finger) return;
      const reach = stick.offsetWidth * .42, dx = e.clientX - startX, dy = e.clientY - startY, k = Math.min(1, reach / (Math.hypot(dx, dy) || 1));
      nub.style.translate = `${dx * k}px ${dy * k}px`; state.x = dx * k / reach; state.y = -dy * k / reach; send();
    });
    const centre = () => { finger = null; stick.classList.remove('down'); stick.style.translate = nub.style.translate = ''; state.x = state.y = 0; send(); };
    whenLetGo(zone, e => { if (e.pointerId === finger) centre(); });

    const halt = () => { send({ pause: true }); call('onPause'); };
    const pause = h('button.pause-btn', { type: 'button', 'aria-label': 'Pause', tabindex: '-1', ontouchstart: e => { e.preventDefault(); halt(); }, onclick: () => halt() }, icon('pause'));
    touchEl.replaceChildren(zone, h('.pads', Object.values(buttons)), pause); touchEl.hidden = false; ui.classList.add('has-touch');

    const owner = () => mode === 'solo' ? lead : 'yuki';                       // in two-player mode the thumb controls steer Yuki
    return {
      dress() { touchEl.dataset.hero = owner(); for (const a of ACTIONS) art[a].replaceChildren(icon(actionIcon(owner(), a))); gauges.pup.setAttribute('class', 'ring ' + PUP[owner()]); },
      level(hero, action, n) { if (hero === owner()) { setRing(gauges[action], n); buttons[action].classList.toggle('ready', n >= 100); } },
      release() { for (const a of ACTIONS) { state[a] = false; buttons[a].classList.remove('down'); } centre(); },
    };
  }

  function hurt(hero) { views[hero]?.edge.animate([{ opacity: 1 }, { opacity: .75, offset: .3 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' }); }
  // Chrome draws the page with graphics programs of its own and builds each one when something first needs it. In a fight that stops the picture,
  // so everything a flight can show is shown once under the loading screen, which lets through one part in 250: too little to see, but enough for Chrome to draw it all.
  // Every scene has a second half, for what only shows up when something changes: a lost heart, a hit boss, the end of a combo.
  async function rehearse(limit) {                    // it ends early once limit.over is set
    // One picture later. Where the browser draws none, for example in a tab behind another, it goes on without.
    const frame = () => new Promise(done => { requestAnimationFrame(done); setTimeout(() => setTimeout(done, 100), 900); });
    const hold = async ms => { const from = performance.now(); for (let n = 0; !limit.over && !document.hidden && (n < 2 || performance.now() - from < ms); n++) await frame(); };
    const hero = (x, more) => ({ hp: 4, maxHp: 5, lives: 3, special: 1, pup: 1, human: true, device: 'keys-left', screen: { x, y: .5, visible: true }, ...more });
    const hud = (yuki, preston, more) => { views.yuki.update(hero(.3, yuki)); views.preston.update(hero(.7, { special: .5, pup: .5, device: 'xbox', ...preston })); shared.update({ score: 90210, stars: 7, combo: 0, progress: .4, mission: 'night', boss: null, ...more }); };
    const boss = hp => ({ boss: { name: CONFIG.bosses.yeti, hp } }), extra = ['results', 'paused'].map(name => getPage(name));
    const scenes = [
      ['coop', () => { hud({ special: .5 }, {}, { combo: 3 }); for (const id of HEROES) { views[id].hint('blast'); announce(`Go ${pupOf(id).name}!`, { who: id }); } radio('octopus_king', 'Ha ha ha!'); },
        () => { hud({ hp: 3 }, { hp: 1 }, { stars: 8 }); HEROES.forEach(hurt); }, 400],
      ['coop', () => { hud({ hp: 3 }, { hp: 1 }, boss(.9)); for (const id of HEROES) views[id].hint('special'); announce('DODGE!', { kind: 'warn' }); radio('yuki', 'Hi-ya!', { yell: true }); },
        () => { hud({ hp: 2, special: 0 }, { hp: 0, bubble: true }, boss(.6)); hurt('yuki'); announce('Checkpoint!', { who: 'preston' }); }, 230],
      ['coop', () => { hud({}, {}, boss(.6)); announce(CONFIG.bosses.yeti + '!', { kind: 'boss' }); }, () => { hud({}, { out: true }, boss(.3)); announce('Now he is angry!', { kind: 'warn' }); }, 230],      // after 230 ms the banner is gone, which small messages wait for
      ['coop', () => { hud({}, {}, boss(.3)); announce('Blaster Corn!', { kind: 'special', who: 'yuki' }); announce('Dragon Fireball!', { kind: 'special', who: 'preston' }); }],
      ['coop', () => { hud({}, {}, boss(.3)); announce(CONFIG.title, { kind: 'special' }); radio('preston', "Let's go!"); }],
      ['solo', () => { hud({ hp: 3 }); announce('Night flight', { kind: 'level' }); radio('corgi_red', 'Woof!'); }, () => { hud({ hp: 2 }); hurt('yuki'); }],
      ['solo', () => { hud({}, {}, boss(.9)); announce('DODGE!', { kind: 'warn' }); }, () => { hud({}, {}, boss(.6)); }],
      ['solo', () => { extra[0].set({ rank: 3, stars: 7, robots: 7, score: 90210, time: 90, next: 'ice' }); extra[0].el.classList.add('active'); }],
      ['solo', () => { extra[0].el.classList.remove('active'); extra[1].el.classList.add('active'); }],
    ];
    ui.classList.add('rehearsal'); for (const { el } of extra) { el.classList.add('faint'); el.inert = true; screensEl.append(el); }
    try {
      for (const [how, first, then, long = 100] of scenes) {
        if (limit.over) break;
        layout(how); first(); await Promise.race([Promise.all([...hudEl.querySelectorAll('img')].map(i => i.decode().catch(() => {}))), hold(1500)]); await hold(long); then?.(); await hold(then ? 450 : 100);      // long enough for what moves to come to rest, because Chrome paints that differently again
      }
    } finally {
      const fresh = { hp: 5, special: 0, pup: 0, device: 'keys-left' }; hud(fresh, fresh, { score: 0, stars: 0, progress: 0 }); layout('solo', 'yuki'); ui.classList.remove('rehearsal'); for (const { el } of extra) { el.classList.remove('active', 'faint'); el.remove(); }
    }
  }

  // ---- what the game calls
  const FIRST_PAGE = { loading: 'loading', title: 'home', pause: 'paused', results: 'results', gameover: 'gameover' };
  return {
    ready, settings, looks,
    show(name) {
      if (name === screen && name !== 'title') return;
      if (screen === 'none') touch?.release();
      screen = name; ui.dataset.screen = name; stack = []; busy = 0;
      if (FIRST_PAGE[name]) go(FIRST_PAGE[name]); else { close(); document.activeElement?.blur?.(); }
      if (name === 'title') restore();
    },
    loading(p, text) { getPage('loading').set(p, text); },
    hop(hero) { pages.coop?.hop(hero); },
    title(who) { for (const hero of HEROES) Object.assign(players[hero], who?.[hero]); pages.coop?.set(); },
    layout, announce, radio, rehearse, full, note, nav, back, press: () => press(),
    hud(d) { for (const hero of HEROES) if (d[hero] && !views[hero].el.hidden) views[hero].update(d[hero]); shared.update(d); },
    hint(hero, action) { views[hero]?.hint(action || null); },
    hurt,
    results(d) { getPage('results').set(d); },
    gameover(d) { getPage('gameover').set(d); },
    touch(callback) { touch = createTouch(callback); touch.dress(); },
  };
}

// The single-file build keeps the style sheet in __ASSETS; otherwise it sits next to this file.
function loadStyles(ui) {
  const packed = globalThis.__ASSETS?.['src/ui/ui.css'];
  if (packed && !/^(data|blob|https?):/.test(packed)) { document.head.append(h('style', packed)); return Promise.resolve(); }
  ui.style.visibility = 'hidden';                      // no flash of unstyled text
  return new Promise(done => {
    const show = () => { ui.style.visibility = ''; done(); };
    document.head.append(h('link', { rel: 'stylesheet', href: packed ?? new URL('./ui.css?v=4ce25411', import.meta.url).href, onload: show, onerror: show })); setTimeout(show, 10000);
  });
}
