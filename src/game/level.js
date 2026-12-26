// What happens when. A section is a script: `yield 3` waits three seconds, `yield 'clear'` waits until the enemies are gone
// (15 s at most), `yield 'boss'` waits until the boss is beaten. Each section start is a checkpoint.
const king = (g, text) => g.radio('octopus_king', text, { force: true, time: 3200 }), pup = (g, text) => g.radio(Math.random() < .5 ? 'corgi_blue' : 'corgi_red', text, { force: true, time: 3000 });
const say = (g, text, kind = 'good') => { g.ui.announce(text, { kind }); g.audio.say(text); };

function* dayOne(g) {
  yield 1.2; g.radio(g.talker(), "Let's go!", { clip: 'start', force: true }); yield 1.4; g.ui.announce('Day Adventure', { kind: 'level' }); g.starTrail(8, 0, 0, 'wave'); yield 3.5;
  g.teach('blast'); g.foes.group('drone', 4, 'line', { y: 1, z: -34, gap: 5 }); yield 'clear'; king(g, 'Hey! Who broke my robots?');
  g.starTrail(8, 0, 1, 'circle'); g.foes.group('bird', 5, 'sweep', { y: 1.5, lag: .4, side: 1 }); yield 3.5; g.foes.group('bird', 5, 'sweep', { y: -1, lag: .4, side: -1 }); yield 'clear';
  g.teach('karate'); g.foes.group('spinner', 3, 'dive', { gap: 7 }); g.pick('gem', 5, 2); yield 5; g.foes.group('drone', 6, 'ring', { y: .5, z: -32, gap: 3 }); yield 'clear';
  pup(g, 'Woof! Fly through the rings!'); g.rings([[0, 0], [4, 1.5], [6, 3], [2, 1], [-4, -1]]); g.starTrail(10, -4, 0, 'wave'); yield 6;
  g.audio.music('battle'); g.teach('pup'); g.foes.group('jelly', 4, 'line', { y: 1.5, z: -30, gap: 5.5 }); yield 6; g.foes.group('spinner', 4, 'dive', { gap: 5 }); g.foes.group('drone', 4, 'snake', { z: -36, lag: .35 }); yield 'clear';
  g.foes.group('bird', 7, 'snake', { z: -30, lag: .28, y: 1 }); yield 4; g.foes.group('jelly', 3, 'ring', { y: 0, z: -30, gap: 3.4 }); yield 'clear'; g.pick('heart', 0, 1); yield 3;
}
function* dayTwo(g) {
  yield 1.5; king(g, 'My crabs will pinch you!'); g.foes.group('crab', 3, 'line', { y: 0, z: -30, gap: 7 }); g.starTrail(6, 0, 3, 'circle'); yield 6; g.foes.group('bird', 6, 'snake', { z: -32, lag: .3, side: -1 }); yield 'clear';
  say(g, 'Alien mech!', 'warn'); g.audio.play('warn'); g.foes.spawn('mech', 'mech', { x: 0, y: 0, z: -30, stay: 34 }); yield 5; g.foes.group('drone', 4, 'line', { y: 3, z: -40, gap: 7 }); yield 'clear'; yield 'clear';
  pup(g, 'I bit his foot. Yucky!'); g.pick('gem', -4, 0); g.pick('gem', 4, 0); g.rings([[-5, 2], [0, 0], [5, -2], [0, 1]]); yield 6;
  g.foes.group('spinner', 5, 'dive', { gap: 4.6 }); yield 3; g.foes.group('jelly', 4, 'ring', { y: .5, z: -28, gap: 3.6 }); yield 'clear';
  g.foes.group('crab', 4, 'ring', { y: .5, z: -30, gap: 4 }); yield 3; g.foes.group('bird', 6, 'sweep', { y: 2, lag: .35, side: 1 }); g.foes.group('bird', 6, 'sweep', { y: -2, lag: .35, side: -1, delay: 1.5 }); yield 'clear'; g.starTrail(10, 2, 0, 'wave'); yield 4;
  say(g, 'Two mechs!', 'warn'); g.foes.spawn('mech', 'mech', { x: -7, y: .5, z: -32, i: 0, stay: 40 }); g.foes.spawn('mech', 'mech', { x: 7, y: -.5, z: -28, i: 1, delay: 1.2, stay: 40 }); yield 'clear'; yield 'clear'; g.pick('heart', -3, 1); g.pick('heart', 3, 1); yield 4;
}
function* dayBoss(g) { yield 1; king(g, 'Enough! Now I come myself!'); g.pick('gem', 0, 0); yield 3; g.startBoss('mech', 1050); yield* helpers(g, 'drone'); g.foes.clear(); yield 2.5; }

function* nightOne(g) {
  yield 1.2; g.radio(g.talker(), "Let's go!", { clip: 'start', force: true }); yield 1.4; g.ui.announce('Night Adventure', { kind: 'level' }); g.starTrail(8, 0, 0, 'wave'); yield 3.5;
  g.teach('blast'); king(g, 'You again? It is bedtime!'); g.foes.group('jelly', 5, 'snake', { z: -32, lag: .5 }); yield 5; g.foes.group('bird', 6, 'sweep', { y: 1, lag: .32, side: 1 }); g.foes.group('bird', 6, 'sweep', { y: -2, lag: .32, side: -1, delay: 1 }); yield 'clear';
  g.audio.music('battle'); g.teach('karate'); g.foes.group('crab', 4, 'line', { y: .5, z: -30, gap: 6 }); yield 5; g.foes.group('spinner', 5, 'dive', { gap: 4.5 }); yield 'clear'; g.pick('heart', 0, 0); g.rings([[0, 0], [-4, 2], [-6, 3], [0, 0], [5, -2], [6, -3]]); yield 7;
  g.teach('pup'); g.foes.group('drone', 8, 'ring', { y: .5, z: -34, gap: 3.6 }); g.foes.spawn('mech', 'mech', { x: 0, y: 0, z: -36, stay: 36, delay: 3 }); yield 'clear'; yield 'clear'; g.pick('gem', 0, 2);
  g.foes.group('spinner', 6, 'dive', { gap: 3.8 }); yield 2; g.foes.group('jelly', 5, 'line', { y: 1, z: -32, gap: 5 }); yield 'clear'; g.starTrail(10, 0, 0, 'wave'); yield 4;
}
function* nightSerpent(g) { yield 1.5; g.startBoss('serpent', 850); yield* helpers(g, 'bird'); g.foes.clear(); g.audio.music('battleWords'); g.pick('heart', -3, 0); g.pick('heart', 3, 0); g.starTrail(12, 0, 1, 'wave'); yield 4; }
function* nightTwo(g) {
  pup(g, 'Bye bye, big worm! Woof!'); g.foes.group('crab', 4, 'ring', { y: 0, z: -28, gap: 4 }); g.foes.group('bird', 6, 'sweep', { y: 3, lag: .35, side: 1, delay: 2 }); yield 'clear';
  g.foes.group('spinner', 6, 'dive', { gap: 4 }); g.foes.group('jelly', 4, 'line', { y: 2, z: -34, gap: 6, delay: 2 }); yield 'clear'; g.rings([[5, 0], [0, 2], [-5, 0], [0, -2]]); g.pick('gem', -5, 1); yield 6;
  g.foes.group('drone', 9, 'ring', { y: .5, z: -32, gap: 3.8 }); yield 3; g.foes.group('crab', 3, 'line', { y: 2, z: -36, gap: 8 }); yield 'clear'; g.pick('heart', 0, -1);
  say(g, 'Mech squad!', 'warn'); for (let i = 0; i < 3; i++) g.foes.spawn('mech', 'mech', { x: (i - 1) * 9, y: i % 2 ? 1.5 : -.5, z: -34 + i * 2, i, delay: i * 1.1, stay: 44, tough: .85 }); yield 'clear'; yield 'clear'; yield 'clear'; g.pick('heart', 0, 1); g.pick('heart', 4, 1); yield 4;
}
function* nightBoss(g) { yield 1; king(g, 'I fixed my robot. Ha ha ha!'); g.pick('gem', -3, 0); g.pick('gem', 3, 0); yield 3; g.startBoss('mech', 1400); yield* helpers(g, 'spinner'); g.foes.clear(); yield 2.5; }

// While a boss fights, small robots join in from time to time, and hearts and gems float by.
function* helpers(g, type) {
  for (let i = 0; !g.bossGone; i++) { for (let t = 0; t < 13 && !g.bossGone; t++) yield 1; if (g.bossGone || g.boss?.dead) continue; const k = i % 3; if (k === 2) g.pick('heart', Math.random() * 10 - 5, 0); else { g.foes.group(type, 3, type === 'spinner' ? 'dive' : 'sweep', { y: 2 - k * 3, lag: .5, side: k ? 1 : -1, gap: 6 }); g.pick('gem', k ? 5 : -5, 0); } }
}

// sky: [time of day at the start, at the end, seconds to get there]. See world.setTime for the scale.
export const MISSIONS = {
  day:   { seed: 1, sections: [dayOne, dayTwo, dayBoss], music: ['fly', 'battleWords', 'battle'], sky: [[.2, .3, 70], [.3, .43, 80], [.43, .52, 80]] },
  night: { seed: 2, sections: [nightOne, nightSerpent, nightTwo, nightBoss], music: ['fly', 'battle', 'battleWords', 'battle'], sky: [[.6, .72, 60], [.72, .78, 60], [.78, .82, 70], [.82, .88, 80]] },
};
