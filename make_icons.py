"""Generates the app icons with no dependencies — a plate with one bite taken.
Re-run with: python3 make_icons.py"""
import zlib, struct, math

GREEN = (47, 107, 79)
CREAM = (251, 247, 240)
SS = 3  # supersample factor for smooth edges

def render(size):
    n = size * SS
    px = bytearray()
    pcx, pcy, pr = n * 0.5, n * 0.52, n * 0.285          # plate
    bcx, bcy, br = n * 0.5 + n * 0.225, n * 0.52 - n * 0.2, n * 0.125  # bite
    acc = [[0, 0, 0] for _ in range(size * size)]

    for y in range(n):
        for x in range(n):
            inside_plate = (x - pcx) ** 2 + (y - pcy) ** 2 <= pr * pr
            inside_bite  = (x - bcx) ** 2 + (y - bcy) ** 2 <= br * br
            c = CREAM if (inside_plate and not inside_bite) else GREEN
            i = (y // SS) * size + (x // SS)
            acc[i][0] += c[0]; acc[i][1] += c[1]; acc[i][2] += c[2]

    d = SS * SS
    for y in range(size):
        px.append(0)  # filter byte: none
        for x in range(size):
            r, g, b = acc[y * size + x]
            px += bytes((r // d, g // d, b // d, 255))
    return bytes(px)

def chunk(tag, data):
    return (struct.pack('>I', len(data)) + tag + data
            + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))

def write_png(path, size):
    raw = render(size)
    png = (b'\x89PNG\r\n\x1a\n'
           + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
           + chunk(b'IDAT', zlib.compress(raw, 9))
           + chunk(b'IEND', b''))
    open(path, 'wb').write(png)
    print(f'{path}  {size}x{size}  {len(png)/1024:.1f} KB')

for s in (180, 192, 512):
    write_png(f'icons/icon-{s}.png', s)
