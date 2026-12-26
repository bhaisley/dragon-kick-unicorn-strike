"""Bake the tiling surface detail maps used by src/lib/materials.js.

    python3 tools/bake_textures.py               all maps -> assets/tex/<name>.png
    python3 tools/bake_textures.py rock ice      only these
    python3 tools/bake_textures.py --sheet out.png   also write a contact sheet (2x2 tiles, relit)

Each map starts as a height field on a wrapped 1024 grid and is averaged down to 512.
R, G = tangent-space normal x, y (128 neutral, y up). B = roughness (128 neutral): dark is smooth and
raised, light is rough and recessed. Arrays here are indexed [v, u] with v pointing up; the image is
flipped when it is saved.
"""
import io
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

N, OUT, MAX_KB = 1024, 512, 440
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'tex')
U, V = np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N)


# --- Building blocks. Everything wraps around, so every map tiles. ---------------------------------

def rand(seed):
    return np.random.default_rng(seed)


def blur(a, s):
    return ndimage.gaussian_filter(a, s, mode='wrap')


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def norm(a, lo=1, hi=99):
    """Stretch to 0..1 between two percentiles."""
    p, q = np.percentile(a[::4, ::4], [lo, hi])
    return np.clip((a - p) / (q - p), 0, 1)


def perlin(fu, fv, seed, u=U, v=V):
    """Gradient noise with fu x fv cells per tile, about -1..1."""
    ang = rand(seed).random((fv, fu)) * 2 * np.pi
    gx, gy = np.cos(ang), np.sin(ang)
    x, y = u * fu, v * fv
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    x, y = x - i, y - j
    sx, sy = x ** 3 * (x * (x * 6 - 15) + 10), y ** 3 * (y * (y * 6 - 15) + 10)

    def corner(a, b):
        q = (j + b) % fv, (i + a) % fu
        return gx[q] * (x - a) + gy[q] * (y - b)
    lo = corner(0, 0) * (1 - sx) + corner(1, 0) * sx
    hi = corner(0, 1) * (1 - sx) + corner(1, 1) * sx
    return (lo * (1 - sy) + hi * sy) * 1.5


def fbm(fu, fv, seed, octaves=5, gain=.5, u=U, v=V, shape=None):
    """Layered noise. shape='billow' gives round lumps with sharp creases."""
    total, amp, s = 0, 1, 0
    for k in range(octaves):
        n = perlin(fu << k, fv << k, seed + k * 101, u, v)
        if shape == 'billow':
            n = np.abs(n) * 2 - .6
        total, s, amp = total + n * amp, s + amp, amp * gain
    return total / s


def worley(fu, fv, seed, u=U, v=V, jitter=.9):
    """Voronoi cells. Returns the distance to the nearest border, the cell's number, and x, y from its centre (in cells)."""
    r = rand(seed)
    px, py = .5 + (r.random((fv, fu)) - .5) * jitter, .5 + (r.random((fv, fu)) - .5) * jitter
    x, y = u * fu, v * fv
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    best = np.full(x.shape, 9e9)
    ident, bx, by = np.zeros(x.shape, int), np.zeros(x.shape), np.zeros(x.shape)
    around = [(a, b) for b in range(-2, 3) for a in range(-2, 3)]
    for a, b in [c for c in around if max(map(abs, c)) < 2]:
        q = (j + b) % fv, (i + a) % fu
        dx, dy = i + a + px[q] - x, j + b + py[q] - y
        d = dx * dx + dy * dy
        m = d < best
        best = np.where(m, d, best)
        ident, bx, by = np.where(m, q[0] * fu + q[1], ident), np.where(m, dx, bx), np.where(m, dy, by)
    edge = np.full(x.shape, 9e9)
    for a, b in around:
        q = (j + b) % fv, (i + a) % fu
        dx, dy = i + a + px[q] - x, j + b + py[q] - y
        ex, ey = dx - bx, dy - by
        l2 = ex * ex + ey * ey
        with np.errstate(divide='ignore', invalid='ignore'):
            e = ((bx + dx) * ex + (by + dy) * ey) * .5 / np.sqrt(l2)
        edge = np.where(l2 > 1e-9, np.minimum(edge, e), edge)
    return edge, ident, -bx, -by


def chisel(fu, fv, seed, u=U, v=V, tilt=1., bowl=.8, uneven=.25):
    """Broken-stone facets: the lowest of many tilted planes, so edges are crisp and stick out."""
    r = rand(seed)
    px, py = r.random((fv, fu)), r.random((fv, fu))
    # Limit the tilt so that a far plane can never win: only the 5 x 5 nearest are compared.
    gx, gy = (np.clip(r.normal(0, tilt, (fv, fu)), -1.4 * bowl, 1.4 * bowl) for _ in range(2))
    o = r.random((fv, fu)) * uneven
    x, y = u * fu, v * fv
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    h = np.full(x.shape, 9e9)
    for b in range(-2, 3):
        for a in range(-2, 3):
            q = (j + b) % fv, (i + a) % fu
            dx, dy = x - i - a - px[q], y - j - b - py[q]
            h = np.minimum(h, o[q] + gx[q] * dx + gy[q] * dy + bowl * (dx * dx + dy * dy))
    return h


def strokes(x, y, angle, length, width, level, rise=.5, dome=.5, bend=0, taper=None):
    """Lay thousands of tapered strands over each other, highest on top. Sizes are in pixels, angle 0 = +v.
    Returns the height field, the winning strand's index (-1 = none) and the position along it (0 root .. 1 tip)."""
    count = len(x)
    length, width, bend, level, rise = (np.broadcast_to(np.asarray(a, float), count) for a in (length, width, bend, level, rise))
    ns, nt = int(length.max() * 1.45) + 2, int(width.max() * 1.6) + 3
    s, t = np.meshgrid(np.linspace(0, 1, ns), np.linspace(-1, 1, nt), indexing='ij')
    s, t = s.ravel(), t.ravel()
    w = taper(s) if taper else np.minimum(1, s * 8 + .3) * (1 - s ** 3)
    key = np.full(N * N, -1, np.int64)
    for c in range(0, count, 1500):
        k = slice(c, c + 1500)
        L, W, A, B = length[k, None], width[k, None] * .5, angle[k, None], bend[k, None]
        a = A + B * s
        # Midpoint rule keeps curved strands continuous.
        am = A + B * s * .5
        px = x[k, None] + np.sin(am) * L * s + np.cos(a) * W * w * t
        py = y[k, None] + np.cos(am) * L * s - np.sin(a) * W * w * t
        h = level[k, None] + rise[k, None] * s + dome * (np.sqrt(1.02 - t * t) - 1) * (W / width.max() * 2)
        q = np.clip((h + 8) * 65536, 0, 2 ** 24).astype(np.int64)
        val = (q << 36) | (np.arange(c, min(c + 1500, count))[:, None] << 12) | np.rint(s * 4095).astype(np.int64)
        idx = (np.floor(py).astype(np.int64) % N) * N + np.floor(px).astype(np.int64) % N
        np.maximum.at(key, idx.ravel(), val.ravel())
    key = key.reshape(N, N)
    hit = key >= 0
    return (np.where(hit, (key >> 36) / 65536 - 8, np.nan), np.where(hit, (key >> 12) & 0xffffff, -1), np.where(hit, (key & 4095) / 4095, 0))


def save(name, h, rough, slope, spread=.8, extra=(0, 0)):
    """slope: steepness (rise/run) of the 97th percentile. spread: how much of the B range the middle 96% covers.
    extra: slopes added directly, for facets that have no continuous height."""
    du = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5
    dv = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5
    k = slope / np.percentile(np.hypot(du, dv), 97)
    nx, ny = -du * k - extra[0], -dv * k - extra[1]
    nz = 1 / np.sqrt(1 + nx * nx + ny * ny)
    lo, hi = np.percentile(rough, [2, 98])
    b = (rough - lo) / (hi - lo) * spread
    b = np.clip(b - b.mean() + .5, 0, 1)
    rgb = np.stack([nx * nz * .5 + .5, ny * nz * .5 + .5, np.clip(b - b.mean() + .5, 0, 1)], -1)
    f = N // OUT
    rgb = rgb.reshape(OUT, f, OUT, f, 3).mean((1, 3))[::-1]
    rgb[..., :2] -= rgb[..., :2].mean((0, 1)) - .5
    for q in range(1, 9):       # coarser steps only if the file is too big
        img = Image.fromarray(np.clip(np.rint((rgb * 255 - 127.5) / q) * q + 128, 0, 255).astype(np.uint8))
        buf = io.BytesIO()
        img.save(buf, 'PNG', optimize=True)
        if buf.tell() < MAX_KB * 1024:
            break
    os.makedirs(DIR, exist_ok=True)
    with open(os.path.join(DIR, name + '.png'), 'wb') as f:
        f.write(buf.getvalue())
    print(f'{name:8s} {buf.tell() / 1024:4.0f} KB  step {q}  slope rms {np.sqrt((nx * nx + ny * ny).mean()):.2f}  B std {b.std():.2f}', flush=True)


# --- Surfaces --------------------------------------------------------------------------------------

def hide():
    """Short fur lying along +v, gathered in soft tufts."""
    r = rand(11)
    n = 24000
    x, y = r.random(n) * N, r.random(n) * N
    i, j = y.astype(int), x.astype(int)
    flow = fbm(3, 2, 20, 3) * .7
    tuft = fbm(11, 6, 30, 3, shape='billow')
    h, ident, s = strokes(x, y, flow[i, j] + r.normal(0, .1, n), r.uniform(50, 100, n), r.uniform(5, 9, n),
                          tuft[i, j] * .35 + r.random(n) * .5, rise=.6, dome=.35, bend=r.normal(0, .3, n))
    h = np.nan_to_num(h, nan=np.nanmin(h))
    shade = r.random(n)[ident]
    h = blur(np.maximum(h, blur(h, 12) - .55), 1.2)
    deep = np.tanh((blur(h, 10) - h) * 3) / 3                  # soft limit: no black pits between hairs
    save('hide', h, deep * 1.6 - .25 * s + .22 * shade + .08 * fbm(5, 4, 50, 3), slope=.52, spread=.5)


def scales():
    """Overlapping shield scales, tips along +v."""
    cols, rows = 7, 12
    u, v = U + fbm(3, 3, 1, 3) * .016, V + fbm(3, 3, 2, 3) * .016
    r = rand(5)
    size, lift, tilt, tone = (r.random((rows, cols)) for _ in range(4))
    height = np.full(U.shape, np.nan)
    rough = np.zeros(U.shape)
    x, y = u * cols, v * rows
    j0 = np.floor(y).astype(int)
    # A scale from a lower row lies over the next one, so paint from high rows to low rows.
    for back in range(1, -3, -1):
        j = j0 + back
        off = (j % 2) * .5
        i = np.floor(x - off).astype(int)
        q = j % rows, i % cols
        lx = (x - off - i - .5) * 2                        # -1..1 across
        ly = (y - j) / (2.02 + .22 * size[q])              # 0 root .. 1 tip, two rows long
        tip = np.clip((ly - .42) / .58, 0, 1)
        half = np.maximum(1.04 * (1 - tip ** 2.6) ** .75, 1e-6)
        inside = (np.abs(lx) < half) & (ly >= 0) & (ly < 1)
        rim = np.minimum((half - np.abs(lx)) * .9, (1 - ly) * 1.9)
        dome = np.sqrt(np.clip(1 - (1 - np.clip(rim / .6, 0, 1)) ** 2, 0, 1))
        keel = np.exp(-np.abs(lx / .11) ** 1.6) * step(.3, .6, ly) * step(1.0, .78, ly)
        rings = np.sin((ly + .25 * lx * lx) * 60) * step(.05, .3, rim) * step(.75, .3, rim)
        hh = ly * .9 + .42 * dome + .1 * keel + .012 * rings + (lift[q] - .5) * .14 + (tilt[q] - .5) * .26 * lx
        bb = -.55 * dome - .3 * keel + .4 * (tone[q] - .5) + .05 * rings + .35 * step(.1, 0, rim)
        height, rough = np.where(inside, hh, height), np.where(inside, bb, rough)
    height = np.where(np.isnan(height), np.nanmin(height), height)
    crease = norm(blur(height, 12) - height, 10, 99)
    grain = fbm(48, 48, 60, 3)
    nick = np.minimum(fbm(30, 30, 61, 3), -.3) + .3
    save('scales', blur(height, 1.2) + grain * .012 + nick * .12, rough + 1.2 * crease ** 1.4 + .12 * grain - nick, slope=1.0, spread=.8)


def leather():
    """Pebbled grain with soft folds."""
    wu, wv = U + fbm(7, 7, 1, 3) * .018, V + fbm(7, 7, 2, 3) * .018
    big, _, _, _ = worley(18, 18, 3, wu, wv)
    mid, ident, _, _ = worley(38, 38, 4, wu, wv)
    pebble, grain = 1 - np.exp(-big * 6), 1 - np.exp(-mid * 6)
    fold = fbm(4, 4, 5, 4, .5, u=wu, v=wv, shape='billow')
    crease = np.exp(-np.abs(fbm(4, 5, 9, 3, u=wu, v=wv)) * 30) * step(-.1, .35, fbm(3, 3, 10, 2))
    tone = rand(6).random(38 * 38)[ident]
    h = pebble * .6 + grain * .7 + tone * .18 - crease * .45 + fold * .9
    save('leather', blur(h, 1.7), -.6 * pebble - .8 * grain + .8 * crease + .3 * tone - .5 * fold, slope=.6, spread=.65)


def skin():
    """Very soft: fine cells, pores and slow variation. Also used for moulded plastic."""
    wu, wv = U + fbm(8, 8, 1, 2) * .012, V + fbm(8, 8, 2, 2) * .012
    cell, _, _, _ = worley(56, 56, 3, wu, wv)
    _, ident, dx, dy = worley(44, 44, 4)
    pit = np.exp(-(dx * dx + dy * dy) * 45) * (rand(5).random(44 * 44)[ident] < .3)
    h = np.minimum(cell, .3) * .3 - pit * .14 + fbm(6, 6, 6, 4) * .6
    save('skin', blur(h, 2), pit * .3 - cell * .45 + .3 * fbm(9, 9, 9, 4), slope=.22, spread=.26)


def hair():
    """Flowing locks and strands along v."""
    wave = fbm(2, 1, 1, 3) * .045 + np.sin((V + U) * 2 * np.pi) * .015
    u = U + wave
    # Rounded locks with creases between them, each split into strands.
    lock = np.abs(perlin(6, 1, 2, u, V)) ** .55 + .6 * np.abs(perlin(16, 1, 3, u + .01 * fbm(4, 2, 9, 2), V)) ** .6
    fine = fbm(44, 1, 4, 3, .65, u=u, shape='billow')
    r = rand(5)
    n = 1300
    x, y = r.random(n) * N, r.random(n) * N
    i, j = y.astype(int), x.astype(int)
    lean = np.arctan(-(np.roll(wave, -1, 0) - np.roll(wave, 1, 0)) * N / 2)
    top, ident, _ = strokes(x, y, lean[i, j] + r.normal(0, .014, n), r.uniform(260, 560, n), r.uniform(6, 15, n),
                            lock[i, j] * .62 + r.random(n) * .2, rise=0, dome=.3, bend=r.normal(0, .05, n), taper=lambda s: np.sin(np.pi * s) ** .5)
    h = blur(np.fmax(lock * .8 + fine * .22, np.nan_to_num(top, nan=-9)), 1.2)
    save('hair', h, 1.5 * (blur(h, 14) - h) - .5 * norm(h) + .3 * r.random(n)[ident] + .15 * fine, slope=.6, spread=.65)


def fabric():
    """Woven gi cotton: plump warp and weft yarns crossing over and under, with slubs and soft wrinkles."""
    n = 48
    r = rand(3)
    u, v = U + fbm(5, 5, 1, 4) * .006, V + fbm(5, 5, 2, 4) * .006

    def yarn(a, b, seed):
        """Yarns running along b. Returns height and yarn index."""
        i = np.floor(a * n).astype(int)
        x = (a * n - i) * 2 - 1
        fat = perlin(n, 7, seed) * .12                         # slubs: slow thick and thin
        body = np.sqrt(np.clip(1 - np.abs(x / (.94 + fat)) ** 2.2, 0, 1))
        over = np.cos(np.pi * (b * n - .5 + i))                # +1 where this yarn is on top
        ply = np.sin((b * n * 1.5 + x * .55 + i * .37) * 2 * np.pi)
        return body * (.62 + .1 * r.random(n)[i % n]) + .5 * np.sign(over) * np.abs(over) ** .7 + ply * .05 * body, i % n
    warp, i = yarn(u, v, 11)
    weft, j = yarn(v, u + 1 / n, 12)
    h = np.maximum(warp, weft)
    tone = np.where(warp > weft, r.random(n)[i], r.random(n)[j])
    fold = fbm(3, 3, 4, 4, .45)
    fuzz = fbm(110, 110, 5, 2)
    save('fabric', blur(h, 1.2) + fold * 3 + fuzz * .04, -.8 * norm(h) + .3 * tone + .3 * fold + .1 * fuzz, slope=.6, spread=.5)


def metal():
    """Brushed plate: fine grain along u, a few scratches and dings, slow polish variation."""
    r = rand(9)
    brush = fbm(3, 110, 1, 3, .7) + .5 * fbm(9, 260, 2, 1)
    n = 90
    x, y = r.random(n) * N, r.random(n) * N
    ang = np.where(r.random(n) < .65, np.pi / 2 + r.normal(0, .3, n), r.random(n) * 6.28)
    depth = r.uniform(.3, 1, n)
    _, ident, _ = strokes(x, y, ang, r.uniform(30, 260, n), r.uniform(1.6, 2.6, n), depth, rise=0, dome=.5, bend=r.normal(0, .3, n), taper=lambda s: np.sin(np.pi * s) ** .4)
    cut = blur(np.where(ident >= 0, depth[ident], 0), .8)
    _, k, dx, dy = worley(8, 8, 4)
    dent = np.exp(-(dx * dx + dy * dy) * 60) * (rand(5).random(64)[k] < .08)
    slow, wear = fbm(4, 4, 6, 4, .4), fbm(6, 14, 7, 5, .6)
    h = brush * .15 - cut * .5 - dent * 2 + slow * 1.6
    save('metal', h, brush * .55 + cut * .7 + wear * .35 + dent * .2, slope=.28, spread=.6)


def panel():
    """Sci-fi hull plating: large plates with tight seams, then engraved lines, armour pads, vents, hatches and bolts."""
    r = rand(23)
    h, b = np.zeros((N, N)), np.zeros((N, N))

    def split(x, y, w, t):
        if max(w, t) < 300 or (max(w, t) < 430 and r.random() < .45):
            return [(x, y, w, t)]
        k = r.choice([.38, .5, .62])
        if w > t:
            a = int(w * k / 8) * 8
            return split(x, y, a, t) + split(x + a, y, w - a, t)
        a = int(t * k / 8) * 8
        return split(x, y, w, a) + split(x, y + a, w, t - a)

    def inside(X, Y, x0, y0, x1, y1, cut=0):
        """Distance to the outline of a box with cut-off corners, positive inside."""
        ax, ay = np.minimum(X - x0, x1 - X), np.minimum(Y - y0, y1 - Y)
        return np.minimum(np.minimum(ax, ay), (ax + ay - cut) * .7071)

    class Plate:
        """Height and roughness of one plate; every method adds a feature. Depths are in pixels."""
        def __init__(self, w, t):
            self.w, self.t = w, t
            self.X, self.Y = np.meshgrid(np.arange(w) + .5, np.arange(t) + .5)
            d = inside(self.X, self.Y, 0, 0, w, t, r.choice([0, 0, 14, 34]))
            self.h = step(1.5, 6.5, d) * 9 + r.uniform(0, 3)
            # Dirt in the seam, bare polished metal along the edge.
            self.b = r.uniform(-.2, .2) + 1.2 * step(5, 1.5, d) - .5 * step(4.5, 7, d) * step(12, 7, d)

        def line(self, d, deep=3.5, wide=2):
            k = np.exp(-(d / wide) ** 2)
            self.h -= deep * k
            self.b += .75 * k

        def pad(self, d, up=5):
            """Raised (or sunk, when up < 0) area where d > 0."""
            self.h += up * step(0, 5, d)
            self.b += .55 * np.exp(-((d + 1) / 2.5) ** 2) - .4 * np.exp(-((d - 5) / 2.5) ** 2) - np.sign(up) * .1 * (d > 4)

        def bolt(self, cx, cy, rad=6.5):
            d = np.hypot(self.X - cx, self.Y - cy)
            ring = np.exp(-((d - rad - 1.5) / 2) ** 2)
            self.h += np.sqrt(np.clip(1 - (d / rad) ** 2, 0, 1)) * 4.5 - ring * 3
            self.b += .8 * ring - .4 * (d < rad)

        def corners(self, x0, y0, x1, y1, inset=15, rad=6.5):
            for cx in (x0 + inset, x1 - inset):
                for cy in (y0 + inset, y1 - inset):
                    self.bolt(cx, cy, rad)

        def vent(self, x0, y0, x1, y1):
            d = inside(self.X, self.Y, x0, y0, x1, y1, 14)
            f = ((self.Y - y0) % 22) / 22
            slat = step(0, .7, f) * step(1, .84, f)
            self.h = np.where(d > 0, self.h + (13 * slat - 15) * step(0, 4, d), self.h)
            self.b = np.where(d > 0, .75 - 1.2 * slat, self.b) - .4 * np.exp(-((d + 3) / 2.5) ** 2)

    def decorate(p, w, t):
        m = 26
        wide = w >= t
        k = r.random()
        if w > 900:                                          # one long service channel with pipes per tile
            p.pad(np.minimum(p.Y - 24, t - 24 - p.Y), -9)
            for cy, rad in ((t * .34, 15), (t * .62, 20)):
                q = np.sqrt(np.clip(1 - ((p.Y - cy) / rad) ** 2, 0, 1))
                clamp = step(13, 10, np.abs(p.X % 204.8 - 102))
                p.h = np.where(q > 0, np.maximum(p.h, q * rad * .9 - 4 + clamp * 3), p.h)
                p.b = np.where(q > 0, .35 - .7 * q + .25 * clamp, p.b)
        elif k < .24:                                        # armour pad, bolted
            c = r.choice([12, 30, 46])
            p.pad(inside(p.X, p.Y, m, m, w - m, t - m, c), 6)
            p.corners(m, m, w - m, t - m, 15 + c * .45)
        elif k < .46:                                        # vent block with an engraved partner
            a = (w if wide else t) * r.choice([.45, .55])
            if wide:
                p.vent(m, m + 8, a, t - m - 8)
                p.line(np.abs(inside(p.X, p.Y, a + 22, m, w - m, t - m, 20)))
                p.corners(a + 22, m, w - m, t - m, 16, 5)
            else:
                p.vent(m, m, w - m, a)
                p.line(np.abs(inside(p.X, p.Y, m, a + 22, w - m, t - m, 20)))
                p.corners(m, a + 22, w - m, t - m, 16, 5)
        elif k < .62:                                        # round hatch
            rad = min(w, t) * .34
            d = rad - np.hypot(p.X - w / 2, p.Y - t / 2)
            p.line(d, 5, 3)
            p.pad(d - 9, 4)
            p.pad(d - rad * .5, -5)
            for a in np.arange(8) * np.pi / 4 + .2:
                p.bolt(w / 2 + np.cos(a) * rad * .72, t / 2 + np.sin(a) * rad * .72, 5)
            p.corners(0, 0, w, t, 20)
        elif k < .82:                                        # jogged panel line, small access cover, rivets
            c, j = (t if wide else w) * r.uniform(.35, .6), r.choice([-34, 34])
            a, e = (p.X, p.Y) if wide else (p.Y, p.X)
            L = w if wide else t
            path = c + j * np.clip((a - L * .5) / 34 + .5, 0, 1)
            p.line(np.where(np.abs(a - L * .5) < 17, .7, 1) * (e - path))
            x0, y0 = (L * .62, m) if wide else (m, L * .62)
            if min(w, t) > 150:
                x1, y1 = min(x0 + 86, w - m), min(y0 + 58, t - m)
                p.pad(inside(p.X, p.Y, x0, y0, x1, y1, 8), -4)
                p.corners(x0, y0, x1, y1, 12, 4)
            for q in np.arange(24, L - 20, 46):
                p.bolt(*((q, t - 20) if wide else (w - 20, q)), 4.5)
        else:                                                # bank of small heat tiles
            nx, ny = max(1, int((w - 2 * m) // 58)), max(1, int((t - 2 * m) // 58))
            x, y = (p.X - m) / (w - 2 * m) * nx, (p.Y - m) / (t - 2 * m) * ny
            fx, fy = np.minimum(x % 1, 1 - x % 1) * (w - 2 * m) / nx, np.minimum(y % 1, 1 - y % 1) * (t - 2 * m) / ny
            d = np.where((x > 0) & (x < nx) & (y > 0) & (y < ny), np.minimum(fx, fy) - 2, -9)
            p.pad(d, 5)

    y = 0
    for t in (296, 336, 120, 272):
        x = int(r.integers(0, N))
        for x, y1, w, t1 in ([(x, y, N, t)] if t == 120 else split(x, y, N, t)):
            p = Plate(w, t1)
            decorate(p, w, t1)
            at = np.ix_((np.arange(t1) + y1) % N, (np.arange(w) + x) % N)
            h[at], b[at] = p.h, p.b
        y += t
    grime = fbm(5, 5, 1, 5)
    drip = fbm(36, 2, 2, 3) * step(-.1, .5, perlin(5, 4, 3))
    scratch = fbm(4, 160, 4, 2)
    save('panel', blur(h, 1.2) + scratch * .12, blur(b, .8) + .35 * grime + .3 * drip + .12 * scratch, slope=1.1, spread=.75)


def rock():
    """Weathered sandstone: ledges and undercuts along u, broken faces, thin strata, pits, a few cracks."""
    r = rand(33)
    wu = U + fbm(3, 3, 1, 5) * .03
    wv = V + fbm(2, 3, 2, 3) * .05 + fbm(9, 9, 3, 4) * .014
    # Beds of random thickness that stick out by different amounts; the top of each slopes, the underside is cut in.
    beds = 11
    cuts = np.cumsum(r.uniform(.35, 1.7, beds))
    cuts = np.concatenate([[0], cuts / cuts[-1]])
    out = r.uniform(-1, 1, beds)
    vv = wv % 1
    i = np.clip(np.searchsorted(cuts, vv, side='right') - 1, 0, beds - 1)
    lo, t = cuts[i], (vv - cuts[i]) / (cuts[i + 1] - cuts[i])
    keep = .35 + .65 * step(-.25, .3, fbm(3, 5, 4, 3))       # ledges fade in and out along the wall
    bed = (out[i] + (out[(i + 1) % beds] - out[i]) * step(.55, 1, t)) * keep
    under = np.exp(-(vv - lo) * 90) * keep * step(-.45, .1, fbm(5, 4, 18, 3))
    slab = chisel(4, 6, 5, wu, wv, .55, .7)
    chip = chisel(13, 19, 6, wu, wv, .7, .8)
    strata = perlin(2, 60, 7, wu, wv) + .6 * perlin(3, 130, 8, wu, wv)
    strata *= step(-.35, .35, fbm(3, 6, 9, 3))
    coarse = fbm(9, 11, 10, 6, .55)
    _, k, dx, dy = worley(38, 38, 11, wu, wv)
    pit = np.exp(-(dx * dx + dy * dy) * 11) * (rand(12).random(38 * 38)[k] < .5) * step(.05, .5, fbm(4, 4, 13, 3))
    joint, _, _, _ = worley(8, 5, 14, U + fbm(7, 7, 16, 4) * .018, V + fbm(7, 7, 17, 4) * .018)
    crack = np.exp(-joint * 48) * step(-.05, .35, fbm(7, 7, 15, 2))
    h = bed * .5 - under * .35 + slab * .95 + chip * .24 + strata * .07 + coarse * .36 - pit * .16 - crack * .28
    hollow = blur(h, 18) - h
    save('rock', blur(h, .9), 2.2 * hollow + .5 * (blur(h, 5) - h) + .5 * under + .25 * crack + .3 * pit + .16 * strata + .15 * coarse, slope=1.0, spread=.8)


def grass():
    """Layered blades seen from above, growing out of tufts and combed by the wind."""
    r = rand(44)
    n = 6500
    x, y = r.random(n) * N, r.random(n) * N
    i, j = y.astype(int), x.astype(int)
    _, _, dx, dy = worley(8, 8, 3)
    wind = perlin(3, 3, 4) * 2
    away = np.arctan2(dx + .35 * np.sin(wind), dy + .35 * np.cos(wind))[i, j]
    tuft = np.exp(-(dx * dx + dy * dy) * 2.6)[i, j]
    h, ident, s = strokes(x, y, away + r.normal(0, .5, n), r.uniform(80, 165, n), r.uniform(13, 23, n),
                          tuft * .8 + r.random(n) * .55, rise=.7, dome=.3, bend=r.normal(0, .8, n), taper=lambda s: np.minimum(1, s * 3 + .35) * (1 - s ** 2))
    h = np.nan_to_num(h, nan=np.nanmin(h) - .15)
    deep = blur(h, 11) - h
    save('grass', blur(h, 1.7), 1.6 * deep - .45 * s + .3 * r.random(n)[ident] + .12 * fbm(4, 4, 6, 3), slope=1.0, spread=.8)


def ice():
    """Cleaved facets with growth lines, straight fractures and frost in the corners."""
    r = rand(55)
    wu, wv = U + fbm(3, 3, 1, 2) * .008, V + fbm(3, 3, 2, 2) * .008
    e1, a, x1, y1 = worley(5, 5, 3, wu, wv)
    e2, c, _, _ = worley(12, 12, 4, wu, wv)
    t1, t2 = r.normal(0, .2, (2, 25)), r.normal(0, .07, (2, 144))
    tilt = [blur(t1[k][a] + t2[k][c], 1.4) for k in (0, 1)]
    turn = r.random(25)[a] * np.pi
    lines = np.sin((x1 * np.cos(turn) + y1 * np.sin(turn)) * 55 + 3 * perlin(5, 5, 6)) * step(-.2, .5, perlin(6, 6, 7))
    e3, _, _, _ = worley(4, 4, 8, U + fbm(6, 6, 9, 4) * .012, V + fbm(6, 6, 10, 4) * .012)
    split = np.exp(-e3 * 90) * step(-.05, .3, fbm(3, 3, 11, 2))
    ridge, fine = np.exp(-e1 * 34), np.exp(-e2 * 34) * step(-.3, .3, fbm(5, 5, 12, 2))
    frost = fbm(16, 16, 13, 5, .65)
    cover = step(.1, .75, fbm(5, 5, 14, 5) + .75 * np.exp(-e1 * 7))
    h = ridge * .8 + fine * .3 - split * .6 + frost * .5 * cover + lines * .03
    tone = r.random(25)[a] * .5 + r.random(144)[c] * .25
    save('ice', blur(h, 1), .15 * ridge + .2 * fine + .45 * split + cover * (.6 + .6 * frost) + tone * .7 + .05 * lines, slope=.42, spread=.75, extra=tilt)


MAPS = {f.__name__: f for f in (hide, scales, leather, skin, hair, fabric, metal, panel, rock, grass, ice)}


def sheet(path, names):
    """Contact sheet: each map repeated 2 x 2, relit from the upper left with its cavity shading, next to the raw map."""
    rows = []
    for n in names:
        a = np.asarray(Image.open(os.path.join(DIR, n + '.png'))) / 255
        a = np.tile(a, (2, 2, 1))
        x, y = a[..., 0] * 2 - 1, a[..., 1] * 2 - 1
        z = np.sqrt(np.clip(1 - x * x - y * y, .05, 1))
        lit = np.clip(x * -.45 + y * .6 + z * .66, 0, 1) * np.clip((1 - a[..., 2]) * 1.6 + .2, 0, 1)
        rows.append(np.hstack([np.repeat(lit[..., None], 3, 2), a]))
    Image.fromarray((np.vstack(rows) * 235).astype(np.uint8)).save(path)


if __name__ == '__main__':
    args = sys.argv[1:]
    out = args.pop(args.index('--sheet') + 1) if '--sheet' in args else None
    names = [a for a in args if a != '--sheet'] or list(MAPS)
    for name in names:
        MAPS[name]()
    if out:
        sheet(out, names)
