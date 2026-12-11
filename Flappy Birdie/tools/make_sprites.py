"""Regenerates the game's derived sprites from the original art.

    python tools/make_sprites.py

Reads  images/bird-sheet0.png  (the original single-frame bird)
Writes images/bird-flap.png    (3 frames: wing up, mid, down; 35x33 each)
       icon-16/32/114/128/256.png

Only needed if you redraw the bird -- the game itself has no build step.
Requires Pillow (pip install pillow).
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = Image.open(os.path.join(ROOT, 'images', 'bird-sheet0.png')).convert('RGBA')
W, H = src.size  # 33 x 19
BLACK = (0, 0, 0, 255)

# Wing region (incl. outline) per row of the original sprite: row -> (x0, x1)
WING = {4: (2, 10), 5: (1, 15), 6: (1, 16), 7: (0, 17), 8: (0, 17), 9: (0, 16),
        10: (0, 16), 11: (0, 16), 12: (1, 15), 13: (2, 14), 14: (4, 13)}
# Body silhouette left outline (2px thick) for rows hidden behind the wing
BODY_LEFT = {4: 9, 5: 8, 6: 7, 7: 7, 8: 6, 9: 6, 10: 6, 11: 6, 12: 6, 13: 6, 14: 6}
BODY_FILL = {4: '0099ff', 5: '0099ff', 6: '0099ff', 7: '0099ff', 8: '0099ff',
             9: '0096ff', 10: '008bff', 11: '0081ff', 12: '0076ff', 13: '006cff', 14: '0066ff'}

def hexc(h):
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)

# --- wing layer: just the wing pixels
wing = Image.new('RGBA', (W, H), (0, 0, 0, 0))
for y, (a, b) in WING.items():
    for x in range(a, b + 1):
        wing.putpixel((x, y), src.getpixel((x, y)))

# --- body layer: original minus wing, with the hidden part of the body filled in
body = src.copy()
for y, (a, b) in WING.items():
    for x in range(a, b + 1):
        body.putpixel((x, y), (0, 0, 0, 0))
for y, left in BODY_LEFT.items():
    # find where the visible original body resumes on this row
    x = left
    body.putpixel((x, y), BLACK); body.putpixel((x + 1, y), BLACK)
    x += 2
    while x < W and body.getpixel((x, y))[3] == 0:
        body.putpixel((x, y), hexc(BODY_FILL[y]))
        x += 1
# bottom outline of the body under the old wing
for x in range(7, 14):
    body.putpixel((x, 15), BLACK)

PAD_T, PAD_B, PAD_L = 7, 7, 2
FW, FH = W + PAD_L, H + PAD_T + PAD_B
PIVOT = (15.5, 8.5)

def clean_rotate(layer, angle, center):
    """Rotate pixel art without broken outlines: take the silhouette from a smooth
    rotation, colours from a nearest rotation, and re-ink the silhouette edge."""
    col = layer.rotate(angle, resample=Image.NEAREST, center=center)
    sil = layer.split()[3].rotate(angle, resample=Image.BICUBIC, center=center)
    out = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    w, h = layer.size
    inside = lambda x, y: 0 <= x < w and 0 <= y < h and sil.getpixel((x, y)) >= 110
    for y in range(h):
        for x in range(w):
            if not inside(x, y):
                continue
            edge = not all(inside(x + dx, y + dy) for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)))
            c = col.getpixel((x, y))
            if edge or c[3] == 0:
                c = BLACK if edge else next((col.getpixel((x+dx, y+dy)) for dx, dy in
                     ((1,0),(-1,0),(0,1),(0,-1)) if col.getpixel((x+dx, y+dy))[3]), BLACK)
            out.putpixel((x, y), c)
    return out

def frame(angle):
    f = Image.new('RGBA', (FW, FH), (0, 0, 0, 0))
    f.alpha_composite(body, (PAD_L, PAD_T))
    big = Image.new('RGBA', (FW, FH), (0, 0, 0, 0))
    big.alpha_composite(wing, (PAD_L, PAD_T))
    if angle:
        big = clean_rotate(big, angle, (PIVOT[0] + PAD_L, PIVOT[1] + PAD_T))
    f.alpha_composite(big)
    return f

frames = [frame(-38), frame(0), frame(32)]   # up, mid, down
sheet = Image.new('RGBA', (FW * len(frames), FH), (0, 0, 0, 0))
for i, f in enumerate(frames):
    sheet.alpha_composite(f, (i * FW, 0))
sheet.save(os.path.join(ROOT, 'images', 'bird-flap.png'))

# ---- app icons: the bird on a sky tile with the grass + checker ground
grass = Image.open(os.path.join(ROOT, 'images', 'tiledbackground2.png')).convert('RGBA')
checker = Image.open(os.path.join(ROOT, 'images', 'tiledbackground.png')).convert('RGBA')
mid = frames[1].crop(frames[1].getbbox())

def icon(size):
    big = 256  # draw at 256 and downscale for smooth corners
    im = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    tile = Image.new('RGBA', (big, big), (0x66, 0xcc, 0xff, 255))
    if size >= 64:
        gy = int(big * 0.74)
        for x in range(0, big, grass.width * 2):
            tile.alpha_composite(grass.resize((grass.width * 2, grass.height * 2), Image.NEAREST), (x, gy))
        for x in range(0, big, checker.width * 2):
            tile.alpha_composite(checker.resize((checker.width * 2, checker.height * 2), Image.NEAREST), (x, gy + grass.height * 2))
    mask = Image.new('L', (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=big // 5, fill=255)
    im.paste(tile, (0, 0), mask)
    k = max(1, int(big * (0.62 if size >= 64 else 0.92) / mid.width))
    b = mid.resize((mid.width * k, mid.height * k), Image.NEAREST)
    cy = big * (0.44 if size >= 64 else 0.5)
    im.alpha_composite(b, ((big - b.width) // 2, int(cy - b.height / 2)))
    return im.resize((size, size), Image.LANCZOS)

for n in (16, 32, 114, 128, 256):
    icon(n).save(os.path.join(ROOT, 'icon-%d.png' % n))
print('wrote images/bird-flap.png (frame %dx%d, body offset %d,%d) and icons' % (FW, FH, PAD_L, PAD_T))
