// A bot with human-like limits: it looks for danger every `react` seconds and steers away, otherwise lines up with a target.
export function bot(g, h, skill) {
  h.bot ??= { t: 0, x: 0, y: 0 }; const b = h.bot; b.t -= 1 / 60; const o = { x: 0, y: 0, blast: true, karate: false, special: false, pup: false };
  if (b.t <= 0) {
    b.t = skill.react; const t = g.pickTarget(h, false, true); b.x = t ? t.pos.x * .8 : 0; b.y = t ? t.pos.y * .7 : 0; const pick = g.picks.find(p => !p.dead && p.pos.z > -60 && p.pos.z < -4); if (pick && Math.random() < .5) { b.x = pick.pos.x; b.y = pick.pos.y; }
    for (const s of g.shots) if (!s.ours) { const p = s.h.pos, v = s.h.vel, tt = -p.z / Math.max(1, v.z); if (tt > 0 && tt < 1.1) { const x = p.x + v.x * tt - h.pos.x, y = p.y + v.y * tt - h.pos.y; if (Math.hypot(x, y) < 2.2 && Math.random() < skill.dodge) { b.x = h.pos.x - Math.sign(x || 1) * 5; b.y = h.pos.y - Math.sign(y || 1) * 3; if (Math.abs(b.x) > 10) b.x = h.pos.x + Math.sign(x || 1) * 5; } } }
    if (g.boss?.s.action === 'punch' && g.boss.lane && Math.random() < skill.dodge && Math.hypot(h.pos.x - g.boss.lane.x, h.pos.y - g.boss.lane.y) < 5) b.x = g.boss.lane.x + (g.boss.lane.x > 0 ? -8 : 8);
    b.karate = Math.random() < skill.kick; b.special = h.special >= 1; b.pup = h.pupCharge >= 1 && g.foes.count() > 1;
  }
  o.x = Math.max(-1, Math.min(1, (b.x - h.pos.x) * .5)); o.y = Math.max(-1, Math.min(1, (b.y - h.pos.y) * .5)); for (const k of ['karate', 'special', 'pup']) { o[k] = b[k]; b[k] = false; } return o;
}
export const SKILL = { child4: { react: .8, dodge: .15, kick: .1 }, child8: { react: .35, dodge: .55, kick: .12 }, adult: { react: .2, dodge: .85, kick: .1 } };
