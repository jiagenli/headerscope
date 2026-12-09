"""Generate active and inactive toolbar icons using Python's standard library."""
from math import hypot
from pathlib import Path
from struct import pack
from zlib import compress, crc32

SAMPLES = 4
ROOT = Path(__file__).resolve().parents[1] / "icons"


def stroke(x, y, a, b, radius):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((x-a[0])*dx + (y-a[1])*dy) / (dx*dx + dy*dy)))
    return hypot(x-a[0]-t*dx, y-a[1]-t*dy) <= radius


# Coordinates share a 32-unit grid. The stepped upper edge reads as a tab;
# the two free-standing bars remain separated at toolbar size.
TAB_EDGE = ((6.5, 24), (6.5, 8), (14, 8), (17, 11), (25.5, 11), (25.5, 15))
HEADER_BARS = (((11.5, 16.5), (20, 16.5)), ((11.5, 22), (16.5, 22)))
ACTIVE = ((59, 130, 246), (29, 78, 216), (255, 255, 255))
INACTIVE = ((100, 116, 139), (71, 85, 105), (203, 213, 225))


def pixel(x, y, inactive=False):
    if hypot(max(abs(x-16)-9, 0), max(abs(y-16)-9, 0)) > 6.5:
        return (0, 0, 0, 0)
    start, end, ink = INACTIVE if inactive else ACTIVE
    outline = any(stroke(x, y, a, b, 1.3) for a, b in zip(TAB_EDGE, TAB_EDGE[1:]))
    bars = any(stroke(x, y, a, b, 1.45) for a, b in HEADER_BARS)
    if outline or bars or hypot(x-24, y-22) <= 2:
        return (*ink, 255)
    t = (x + y) / 64
    return (*(round(a + (b-a)*t) for a, b in zip(start, end)), 255)


def chunk(tag, data):
    return pack(">I", len(data)) + tag + data + pack(">I", crc32(tag + data))


def generate(size, inactive=False):
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            samples = [pixel((x+(i+.5)/SAMPLES)*32/size, (y+(j+.5)/SAMPLES)*32/size, inactive)
                       for i in range(SAMPLES) for j in range(SAMPLES)]
            opaque = [p for p in samples if p[3]]
            for c in range(3):
                raw.append(round(sum(p[c] for p in opaque)/max(1, len(opaque))))
            raw.append(round(255*len(opaque)/SAMPLES**2))
    return (bytes.fromhex("89504e470d0a1a0a")
            + chunk(b"IHDR", pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", compress(raw, 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    for n in (16, 32, 48, 128):
        (ROOT / f"icon{n}.png").write_bytes(generate(n))
        (ROOT / f"icon{n}-off.png").write_bytes(generate(n, inactive=True))

