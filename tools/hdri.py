# Convert a Radiance .hdr sky photo into a PNG the game can read everywhere: python3 tools/hdri.py in.hdr out.png [width]
import sys, numpy as np
from PIL import Image
def read(p):
    f = open(p, 'rb'); l = f.readline()
    while l.strip(): l = f.readline()
    d = f.readline().split(); h, w = int(d[1]), int(d[3]); b = np.frombuffer(f.read(), np.uint8); o = np.zeros((h, w, 4), np.uint8); i = 0
    for y in range(h):
        assert b[i] == 2 and b[i+1] == 2; i += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(b[i]); i += 1
                if n > 128: n -= 128; o[y, x:x+n, c] = b[i]; i += 1
                else: o[y, x:x+n, c] = b[i:i+n]; i += n
                x += n
    return o[..., :3].astype(np.float64) * np.exp2(o[..., 3:].astype(np.float64) - 136)
def write(rgb, p):
    m = rgb.max(-1); e = np.ceil(np.log2(np.maximum(m, 1e-9))); s = np.where(m > 1e-9, 256 / np.exp2(e), 0)
    top = np.clip(rgb * s[..., None], 0, 255).astype(np.uint8); ex = np.clip(e + 128, 0, 255).astype(np.uint8)
    Image.fromarray(np.vstack([top, np.repeat(ex[..., None], 3, 2)])).save(p, optimize=True)
if __name__ == '__main__':
    a = read(sys.argv[1]); w = int(sys.argv[3]) if len(sys.argv) > 3 else 1024; k = a.shape[1] // w
    if k > 1: a = a.reshape(a.shape[0]//k, k, a.shape[1]//k, k, 3).mean((1, 3))
    write(a, sys.argv[2]); print(sys.argv[2], a.shape, 'mean', a.mean(), 'max', a.max())
