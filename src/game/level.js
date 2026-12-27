// What happens when. A section is a script: `yield 3` waits three seconds, `yield 'clear'` waits until the enemies are gone
// (15 s at most), `yield 'boss'` waits until the boss is beaten. Each section start is a checkpoint.
const king = (g, key, text) => g.talk.king(key, text), pup = (g, key, text) => g.talk.pup(key, { text, force: true });
const say = (g, text, kind = 'good') => { g.ui.announce(text, { kind }); if (g.audio.has?.('big_taco') !== true) g.audio.say(text); };      // with recordings, Taco warns of big robots

// The first seconds of every flight
function* takeoff(g, name) { yield 1.2; g.radio(g.talker(), "Let's go!", { clip: 'start', force: true }); yield 1.4; g.ui.announce(name, { kind: 'level' }); g.starTrail(8, 0, 0, 'wave'); yield 1.2; g.talk.pup('ready', { hero: 'yuki', force: true }); g.talk.pup('ready', { hero: 'preston', wait: 2.2, force: true }); yield 2.3; }

function* dayOne(g) {
  yield* takeoff(g, 'Day Adventure');
  g.teach('blast'); g.foes.group('drone', 4, 'line', { y: 1, z: -34, gap: 5 }); yield 'clear'; king(g, 'broke', 'Hey! Who broke my robots?');
  g.starTrail(8, 0, 1, 'circle'); g.foes.group('bird', 5, 'sweep', { y: 1.5, lag: .4, side: 1 }); yield 3.5; g.foes.group('bird', 5, 'sweep', { y: -1, lag: .4, side: -1 }); yield 'clear';
  g.teach('karate'); g.foes.group('spinner', 3, 'dive', { gap: 7 }); g.pick('gem', 5, 2); yield 5; g.foes.group('drone', 6, 'ring', { y: .5, z: -32, gap: 3 }); yield 'clear';
  pup(g, 'rings', 'Woof! Fly through the rings!'); g.rings([[0, 0], [4, 1.5], [6, 3], [2, 1], [-4, -1]]); g.starTrail(10, -4, 0, 'wave'); yield 6;
  g.audio.music('battle'); g.teach('pup'); g.foes.group('jelly', 4, 'line', { y: 1.5, z: -30, gap: 5.5 }); yield 6; g.foes.group('spinner', 4, 'dive', { gap: 5 }); g.foes.group('drone', 4, 'snake', { z: -36, lag: .35 }); yield 'clear';
  g.foes.group('bird', 7, 'snake', { z: -30, lag: .28, y: 1 }); yield 4; g.foes.group('jelly', 3, 'ring', { y: 0, z: -30, gap: 3.4 }); yield 'clear'; g.pick('heart', 0, 1); yield 3;
}
function* dayTwo(g) {
  yield 1.5; king(g, 'crabs', 'My crabs will pinch you!'); g.foes.group('crab', 3, 'line', { y: 0, z: -30, gap: 7 }); g.starTrail(6, 0, 3, 'circle'); yield 6; g.foes.group('bird', 6, 'snake', { z: -32, lag: .3, side: -1 }); yield 'clear';
  say(g, 'Alien mech!', 'warn'); g.audio.play('warn'); g.foes.spawn('mech', 'mech', { x: 0, y: 0, z: -30, stay: 34 }); yield 5; g.foes.group('drone', 4, 'line', { y: 3, z: -40, gap: 7 }); yield 'clear'; yield 'clear';
  pup(g, 'foot', 'I bit his foot. Yucky!'); g.pick('gem', -4, 0); g.pick('gem', 4, 0); g.rings([[-5, 2], [0, 0], [5, -2], [0, 1]]); yield 6;
  g.foes.group('spinner', 5, 'dive', { gap: 4.6 }); yield 3; g.foes.group('saucer', 4, 'ring', { y: .5, z: -29, gap: 3.8 }); yield 'clear';
  g.foes.group('crab', 4, 'ring', { y: .5, z: -30, gap: 4 }); yield 3; g.foes.group('bird', 6, 'sweep', { y: 2, lag: .35, side: 1 }); g.foes.group('bird', 6, 'sweep', { y: -2, lag: .35, side: -1, delay: 1.5 }); yield 'clear'; g.starTrail(10, 2, 0, 'wave'); yield 4;
  say(g, 'Two mechs!', 'warn'); g.foes.spawn('mech', 'mech', { x: -7, y: .5, z: -32, i: 0, stay: 40 }); g.foes.spawn('mech', 'mech', { x: 7, y: -.5, z: -28, i: 1, delay: 1.2, stay: 40 }); yield 'clear'; yield 'clear'; g.pick('heart', -3, 1); g.pick('heart', 3, 1); yield 4;
}
function* dayBoss(g) { yield 1; king(g, 'enough', 'Enough! Now I come myself!'); g.pick('gem', 0, 0); yield 3; g.startBoss('mech', 1050); yield* helpers(g, 'drone'); g.foes.clear(); yield 2.5; }

function* nightOne(g) {
  yield* takeoff(g, 'Night Adventure');
  g.teach('blast'); king(g, 'bedtime', 'You again? It is bedtime!'); g.foes.group('jelly', 5, 'snake', { z: -32, lag: .5 }); yield 5; g.foes.group('bird', 6, 'sweep', { y: 1, lag: .32, side: 1 }); g.foes.group('bird', 6, 'sweep', { y: -2, lag: .32, side: -1, delay: 1 }); yield 'clear';
  g.audio.music('battle'); g.teach('karate'); g.foes.group('crab', 4, 'line', { y: .5, z: -30, gap: 6 }); yield 5; g.foes.group('spinner', 5, 'dive', { gap: 4.5 }); yield 'clear'; g.pick('heart', 0, 0); g.rings([[0, 0], [-4, 2], [-6, 3], [0, 0], [5, -2], [6, -3]]); yield 7;
  g.teach('pup'); g.foes.group('drone', 8, 'ring', { y: .5, z: -34, gap: 3.6 }); g.foes.spawn('mech', 'mech', { x: 0, y: 0, z: -36, stay: 36, delay: 3 }); yield 'clear'; yield 'clear'; g.pick('gem', 0, 2);
  g.foes.group('spinner', 6, 'dive', { gap: 3.8 }); yield 2; g.foes.group('saucer', 4, 'line', { y: 1, z: -32, gap: 6 }); yield 'clear'; g.starTrail(10, 0, 0, 'wave'); yield 4;
}
function* nightSerpent(g) { yield 1.5; g.startBoss('serpent', 850); yield* helpers(g, 'bird'); g.foes.clear(); g.audio.music('battleWords'); g.pick('heart', -3, 0); g.pick('heart', 3, 0); g.starTrail(12, 0, 1, 'wave'); yield 4; }
function* nightTwo(g) {
  pup(g, 'worm', 'Bye bye, big worm! Woof!'); g.foes.group('crab', 4, 'ring', { y: 0, z: -28, gap: 4 }); g.foes.group('bird', 6, 'sweep', { y: 3, lag: .35, side: 1, delay: 2 }); yield 'clear';
  g.foes.group('spinner', 6, 'dive', { gap: 4 }); g.foes.group('saucer', 4, 'line', { y: 2, z: -34, gap: 6.5, delay: 2 }); yield 'clear'; g.rings([[5, 0], [0, 2], [-5, 0], [0, -2]]); g.pick('gem', -5, 1); yield 6;
  g.foes.group('drone', 9, 'ring', { y: .5, z: -32, gap: 3.8 }); yield 3; g.foes.group('crab', 3, 'line', { y: 2, z: -36, gap: 8 }); yield 'clear'; g.pick('heart', 0, -1);
  say(g, 'Mech squad!', 'warn'); for (let i = 0; i < 3; i++) g.foes.spawn('mech', 'mech', { x: (i - 1) * 9, y: i % 2 ? 1.5 : -.5, z: -34 + i * 2, i, delay: i * 1.1, stay: 44, tough: .85 }); yield 'clear'; yield 'clear'; yield 'clear'; g.pick('heart', 0, 1); g.pick('heart', 4, 1); yield 4;
}
function* nightBoss(g) { yield 1; king(g, 'fixed', 'I fixed my robot. Ha ha ha!'); g.pick('gem', -3, 0); g.pick('gem', 3, 0); yield 3; g.startBoss('mech', 1400, { rage: .75 }); yield* helpers(g, 'spinner'); g.foes.clear(); yield 2.5; }

// --- Ice Adventure -------------------------------------------------------------------------------------------------
function* iceOne(g) {
  yield* takeoff(g, 'Ice Adventure');
  g.teach('blast'); g.foes.group('bird', 5, 'wedge', { y: 1, gap: 3.6, lag: .05 }); yield 'clear'; king(g, 'freezer', 'Welcome to my freezer!');
  g.starTrail(8, 0, 1, 'circle'); g.foes.group('drone', 5, 'rise', { y: .5, z: -32, gap: 5 }); yield 'clear';
  g.teach('karate'); g.foes.group('spinner', 5, 'dive', { gap: 4.6 }); yield 5; g.foes.group('bird', 7, 'wedge', { y: 0, gap: 3.2, lag: .05 }); yield 'clear'; g.pick('gem', -4, 2);
  pup(g, 'snow', 'Woof! Snow! Snow! Snow!'); g.rings([[0, 0], [-4, 2], [-7, 3], [-3, 0], [3, -2], [7, -1]]); g.starTrail(10, 3, 0, 'wave'); yield 7;
  g.audio.music('iceBattle'); g.teach('pup'); g.foes.group('jelly', 6, 'helix', { y: .5, z: -30, gap: 3.2, lag: .3 }); yield 'clear'; g.foes.group('crab', 4, 'rise', { y: .5, z: -30, gap: 6 }); yield 4; g.foes.group('bird', 6, 'sweep', { y: 2, lag: .32, side: -1 }); yield 'clear'; g.pick('heart', 0, 1); g.pick('gem', 4, 0); yield 3;
}
function* icePenguin(g) { yield 1; king(g, 'penguin', 'Penguin! They are on your ice!'); yield 2.5; g.startBoss('penguin', 800); yield* helpers(g, 'watcher'); g.foes.clear(); g.audio.music('ice'); g.pick('heart', -3, 0); g.pick('heart', 3, 0); g.starTrail(12, 0, 1, 'wave'); yield 4; }
function* iceTwo(g) {
  pup(g, 'penguin', 'Bye bye, penguin! Woof!'); g.foes.group('spinner', 6, 'dive', { gap: 4 }); yield 2.5; g.foes.group('saucer', 4, 'line', { y: 2, z: -34, gap: 6.5 }); yield 'clear';
  g.foes.group('watcher', 8, 'helix', { y: .5, z: -30, gap: 3.4, lag: .25, side: -1 }); yield 5; g.foes.group('bird', 7, 'wedge', { y: 2, gap: 3.4, lag: .05 }); yield 'clear'; g.rings([[5, 1], [0, 3], [-5, 1], [-5, -3], [0, -4]]); g.pick('gem', 5, 1); yield 6;
  say(g, 'Alien mech!', 'warn'); g.audio.play('warn'); g.foes.spawn('mech', 'mech', { x: 0, y: 0, z: -31, stay: 36 }); yield 4; g.foes.group('crab', 3, 'rise', { y: 2, z: -36, gap: 9 }); yield 'clear'; yield 'clear'; g.pick('heart', 0, 0); yield 3;
}
function* iceThree(g) {
  yield 1; king(g, 'lollies', 'You will be ice lollies!'); g.foes.group('bird', 7, 'snake', { z: -30, lag: .28, y: 1 }); g.foes.group('bird', 6, 'sweep', { y: -2, lag: .32, side: 1, delay: 3 }); yield 'clear'; g.starTrail(10, 0, 0, 'wave');
  g.foes.group('crab', 5, 'ring', { y: .5, z: -29, gap: 3.8 }); yield 4; g.foes.group('spinner', 5, 'dive', { gap: 4.6 }); yield 'clear'; g.rings([[0, 2], [5, 0], [0, -3], [-5, 0], [0, 2]]); g.pick('gem', 0, 2); yield 6;
  say(g, 'Two mechs!', 'warn'); g.audio.play('warn'); for (let i = 0; i < 2; i++) g.foes.spawn('mech', 'mech', { x: i ? 7 : -7, y: i ? -.5 : .5, z: i ? -29 : -33, i, delay: i * 1.2, stay: 42 }); yield 6; g.foes.group('jelly', 4, 'rise', { y: 3, z: -40, gap: 6 }); yield 'clear'; yield 'clear'; g.pick('heart', -3, 1); g.pick('heart', 3, 1); yield 4;
}
function* iceYeti(g) { yield 1; pup(g, 'coming', 'Woof? Something big is coming!'); g.pick('gem', -3, 0); g.pick('gem', 3, 0); yield 3; g.startBoss('yeti', 1450, { rage: .65 }); yield* helpers(g, 'bird'); g.foes.clear(); yield 2.5; }

// --- Space Adventure, the last one --------------------------------------------------------------------------------
function* spaceOne(g) {
  yield* takeoff(g, 'Space Adventure');
  g.teach('blast'); king(g, 'planet', 'How did you find my planet?'); g.foes.group('saucer', 5, 'helix', { y: .5, z: -30, gap: 3.4, lag: .3 }); yield 'clear';
  g.teach('karate'); g.foes.group('spinner', 6, 'dive', { gap: 4 }); yield 3.5; g.foes.group('watcher', 7, 'wedge', { y: 1, gap: 3.4, lag: .05 }); yield 'clear'; g.pick('gem', 0, 2); g.rings([[0, 0], [4, 2], [7, 3], [4, 0], [-2, -2], [-6, 0]]); yield 7;
  g.audio.music('battle'); g.teach('pup'); g.foes.group('crab', 5, 'rise', { y: .5, z: -30, gap: 5 }); yield 4; g.foes.group('bird', 7, 'snake', { z: -34, lag: .28, y: 2 }); yield 'clear'; g.pick('heart', 0, 1); yield 3;
}
function* spaceTwo(g) {
  pup(g, 'cookie', 'Woof! That moon looks like a cookie!'); g.starTrail(10, 0, 0, 'wave'); g.foes.group('watcher', 8, 'helix', { y: .5, z: -28, gap: 3.6, lag: .22, side: -1 }); yield 'clear'; g.pick('heart', 0, 1);
  say(g, 'Alien mech!', 'warn'); g.audio.play('warn'); g.foes.spawn('mech', 'mech', { x: 0, y: 0, z: -31, stay: 36 }); g.foes.group('bird', 5, 'wedge', { y: 3, gap: 3.8, lag: .05, delay: 5 }); yield 'clear'; yield 'clear'; g.pick('gem', 4, 0); g.pick('heart', 0, 0); g.pick('gem', -4, 0);
  g.foes.group('saucer', 4, 'rise', { y: 1, z: -32, gap: 5.8 }); yield 3; g.foes.group('spinner', 5, 'dive', { gap: 4.6 }); yield 'clear'; g.pick('heart', -3, 0); g.pick('heart', 3, 0); yield 3;
}
function* spaceShark(g) { yield 1; king(g, 'shark', 'Dinner time, my shark!'); yield 2.5; g.startBoss('shark', 1000); yield* helpers(g, 'bird'); g.foes.clear(); g.audio.music('space'); g.pick('heart', -3, 0); g.pick('heart', 3, 0); g.starTrail(12, 0, 1, 'wave'); yield 4; }
function* spaceThree(g) {
  pup(g, 'fish', 'No bones in that fish. Woof!'); g.foes.group('bird', 9, 'wedge', { y: 1, gap: 2.9, lag: .05 }); yield 4; g.foes.group('crab', 5, 'ring', { y: .5, z: -29, gap: 3.8, side: -1 }); yield 'clear';
  g.foes.group('spinner', 7, 'dive', { gap: 3.4 }); g.foes.group('jelly', 4, 'line', { y: 2.5, z: -36, gap: 6, delay: 2.5 }); yield 'clear'; g.rings([[-5, 0], [0, 3], [5, 0], [0, -3], [-5, 0], [0, 3]]); g.pick('gem', 0, 0); yield 7;
  say(g, 'Two mechs!', 'warn'); g.audio.play('warn'); for (let i = 0; i < 2; i++) g.foes.spawn('mech', 'mech', { x: i ? 7 : -7, y: i ? -.5 : .5, z: i ? -29 : -33, i, delay: i * 1.2, stay: 42 }); yield 6; g.foes.group('watcher', 6, 'rise', { y: 3, z: -40, gap: 5 }); yield 'clear'; yield 'clear'; g.pick('heart', -3, 1); g.pick('heart', 3, 1); yield 4;
}
function* spaceFour(g) {
  yield 1; king(g, 'robots', 'Send ALL the robots!'); g.foes.group('watcher', 10, 'helix', { y: .5, z: -30, gap: 3.6, lag: .2 }); yield 5; g.foes.group('bird', 7, 'sweep', { y: 2, lag: .3, side: 1 }); g.foes.group('bird', 7, 'sweep', { y: -2, lag: .3, side: -1, delay: 1.5 }); yield 'clear'; g.starTrail(10, 0, 0, 'wave');
  g.foes.group('crab', 4, 'rise', { y: 1, z: -28, gap: 6 }); g.foes.group('spinner', 6, 'dive', { gap: 4, delay: 3 }); yield 'clear'; g.pick('heart', 0, -1);
  say(g, 'Mech squad!', 'warn'); g.audio.play('warn'); for (let i = 0; i < 3; i++) g.foes.spawn('mech', 'mech', { x: (i - 1) * 9, y: i % 2 ? 1.5 : -.5, z: -34 + i * 2, i, delay: i * 1.1, stay: 46, tough: .9 }); yield 'clear'; yield 'clear'; yield 'clear'; g.pick('heart', 0, 1); g.pick('heart', 4, 1); g.pick('heart', -4, 1); yield 4;
}
function* spaceBoss(g) { yield 1; king(g, 'house', 'Now you made me fly my HOUSE!'); g.pick('gem', -3, 0); g.pick('gem', 3, 0); yield 3.5; g.startBoss('mothership', 1750, { rage: .7, song: 'finalBoss' }); yield* helpers(g, 'saucer'); g.foes.clear(); yield 2.5; }

// While a boss fights, small robots join in from time to time, and hearts and gems float by.
function* helpers(g, type) {
  for (let i = 0; !g.bossGone; i++) { for (let t = 0; t < 13 && !g.bossGone; t++) yield 1; if (g.bossGone || g.boss?.dead) continue; const k = i % 3; if (k === 2) g.pick('heart', Math.random() * 10 - 5, 0); else { g.foes.group(type, type === 'saucer' ? 2 : 3, type === 'spinner' ? 'dive' : 'sweep', { y: 2 - k * 3, lag: .5, side: k ? 1 : -1, gap: 6 }); g.pick('gem', k ? 5 : -5, 0); } }
}

// songs: the songs that only this mission plays (src/audio/audio.js). land: what the world is made of (world/look.js). sky: [time of day at the start, at the end, seconds to get there], on the scale of that land.
export const MISSIONS = {
  day:   { seed: 1, sections: [dayOne, dayTwo, dayBoss], music: ['fly', 'battleWords', 'battle'], sky: [[.2, .3, 70], [.3, .43, 80], [.43, .52, 80]] },
  night: { seed: 2, sections: [nightOne, nightSerpent, nightTwo, nightBoss], music: ['fly', 'battle', 'battleWords', 'battle'], sky: [[.6, .72, 60], [.72, .78, 60], [.78, .82, 70], [.82, .88, 80]] },
  ice:   { seed: 3, land: 'ice', sections: [iceOne, icePenguin, iceTwo, iceThree, iceYeti], songs: ['ice', 'iceBattle'], music: ['ice', 'battle', 'ice', 'iceBattle', 'battle'], sky: [[0, .16, 60], [.16, .32, 70], [.32, .5, 70], [.5, .66, 60], [.7, 1, 90]] },
  space: { seed: 4, land: 'space', sections: [spaceOne, spaceTwo, spaceShark, spaceThree, spaceFour, spaceBoss], songs: ['space', 'spaceBattle', 'finalBoss'], music: ['space', 'spaceBattle', 'battle', 'space', 'spaceBattle', 'battle'], sky: [[0, .16, 60], [.16, .34, 70], [.34, .48, 80], [.48, .62, 70], [.62, .8, 70], [.86, 1, 90]] },
};
