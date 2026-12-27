// Who says what, and when: Shuki and Taco, the Octopus King and his big robots. The voices are recordings listed in assets/audio/manifest.json
// under "voice", as a file or as { "file": …, "words": "what is said" }. More takes have a number at the end: "jet_taco", "jet_taco2" …
//   puppies   key_shuki, key_taco     keys: see LINES, and yap, growl, whimper, howl for sounds without words. Without a recording they bark.
//   the king  king_key                keys: see king(…) in level.js; ready_/mad_/lost_ + boss; and ready, intro, mad, hurt, lost, defeat, attack, laugh for any time.
//                                     A line without a recording gets his laugh. Until there is a laugh, the computer voice reads it.
//   bosses    penguin_key, yeti_key … keys: intro, attack, hurt, roar, defeat
const PUP_OF = { yuki: 'shuki', preston: 'taco' }, FACE = { shuki: 'corgi_blue', taco: 'corgi_red' };
const LINES = {
  shuki: { ready: 'Shuki, ready for takeoff!', jet: 'Jetpack, go!', bad: 'Bark bark, bad robot!', behind: 'Watch out! Behind you!', save: "I've got you, Yuki!", praise: "Who's a good girl? Yuki is!", won: 'We did it! Belly rubs, please!' },
  taco:  { ready: 'Taco time!', jet: 'Wheeee!', bad: "I'm gonna bite his butt!", big: 'Uh oh, big robot!', save: 'Hang on, Preston!', pick: 'Did somebody say snacks?', won: 'We won! Treats for everybody!' },
};
// Seconds until the same one says the same thing again. Shouts of the attack come without a picture. GAP: quiet between two puppy lines.
const REST = { jet: 14, bad: 14, behind: 45, big: 30, save: 25, praise: 45, pick: 50, yap: 28, attack: 17, hurt: 13 }, SHOUT = { jet: 1, bad: 1 }, GAP = 4.5;

export class Talk {
  constructor(game) { this.game = game; this.reset(); }
  reset() { this.queue = []; this.said = {}; this.last = -99; this.turn = 0; }
  takes(name) { const has = this.game.audio.has, out = []; if (has) for (let i = 1; i < 7; i++) { const n = i > 1 ? name + i : name; if (has(n) === true) out.push(n); } return out; }
  rested(id, key) { return this.game.time - (this.said[id] ?? -99) >= (REST[key] ?? 0) && !this.queue.some(q => q.id === id); }
  add(q, wait) { this.queue.push({ keep: 1.6, ...q, at: this.game.time + wait }); }

  // hero: only this hero's puppy; otherwise they take turns. wait: seconds until then. text: a line of the story. force: says it even when there was talk just now.
  pup(key, { hero = null, wait = 0, text = null, force = false } = {}) {
    let who = PUP_OF[hero] ?? (this.turn++ % 2 ? 'shuki' : 'taco'); const other = who === 'shuki' ? 'taco' : 'shuki';
    if (!hero && (text ? !this.takes(`${key}_${who}`).length && this.takes(`${key}_${other}`).length : !LINES[who][key])) who = other; text ??= LINES[who][key]; const id = `${key}_${who}`;
    if (text && (force ? !this.queue.some(q => q.id === id) : this.rested(id, key))) this.add({ id, names: [id], face: FACE[who], text, force, pup: true, quiet: SHOUT[key], bark: who === 'shuki' ? 0 : 1, keep: force ? 7 : 1.6 }, wait);
  }
  // A growl, whimper or howl of a puppy. keep: how long it may wait for the others to finish
  sound(name, hero = null, wait = 0, keep = 1.6) { const id = `${name}_${PUP_OF[hero] ?? (this.turn++ % 2 ? 'shuki' : 'taco')}`; if (this.rested(id, name)) this.add({ id, names: [id], keep }, wait); }
  // A line of the king with his picture. keys: the recordings that fit, best first
  king(keys, text, wait = 0) { this.add({ id: 'king', names: [...[keys].flat(), 'laugh'].map(k => 'king_' + k), face: 'octopus_king', text, force: true, keep: 3 }, wait); }
  // Cries in the middle of a fight, only from recordings: the boss and the king take turns
  cry(kind, key, wait = 0) {
    const names = [[`${kind}_${key}`], [`king_${key}`]]; if (key === 'attack') names[1].push('king_laugh'); if (key === 'intro' || key === 'defeat') names.pop(); if (key !== 'defeat') names[0].push(`${kind}_roar`); if (this.turn++ % 2) names.reverse();
    if (this.rested('cry_' + key, key) && names.flat().some(n => this.takes(n).length)) this.add({ id: 'cry_' + key, names: names.flat(), keep: 1.2 }, wait);
  }
  laugh(wait = 0) { this.add({ id: 'laugh', names: ['king_laugh'], keep: 3 }, wait); }

  // One at a time, and never over the voices of the kids: a line waits its turn. When its moment has passed it is dropped, or only shown if it belongs to the story.
  update() {
    const g = this.game, now = g.time, a = g.audio; if (!this.queue.length) return; const busy = a.speaking > 0;
    for (let i = 0; i < this.queue.length; i++) {
      const q = this.queue[i]; if (now < q.at) continue; const late = now - q.at > q.keep; if (!late && (busy || q.pup && !q.force && now - this.last < GAP)) continue;
      this.queue.splice(i, 1); let clip = null; for (const n of q.names) { const t = this.takes(n); if (t.length) { clip = t[Math.floor(Math.random() * t.length)]; break; } }
      if (late && !q.force || !q.text && !clip) return; this.said[q.id] = now; if (q.pup) this.last = now;
      const show = q.text && !q.quiet && (q.force || now - (g.radioT ?? -9) > 6); if (show) { g.radioT = now; g.ui.radio?.(q.face, (clip && a.words?.(clip)) || q.text, { time: q.pup ? 3000 : 3200 }); }
      if (late && busy) return; if (clip) a.clip(clip); else if (q.pup) { if (show) a.play('bark', { variant: q.bark }); } else if (a.has?.('king_laugh') !== true) a.say(q.text, 'boss'); return;
    }
  }
}
