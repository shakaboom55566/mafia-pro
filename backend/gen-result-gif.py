# Raw material of the result GIF (called by gen-result-gif.mjs): the animated picture at the top (three winners) and the letters.
# python3 backend/gen-result-gif.py <out dir> <file with the texts of the titles>
import sys, json, math, random, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
out, texts = sys.argv[1], open(sys.argv[2], encoding='utf8').read(); W, H, N, S = 540, 150, 8, 2
INTER = '/usr/share/fonts/opentype/inter/Inter-%s.otf'; ARM = json.loads(os.popen("fc-list :lang=hy:style=Bold file | head -1 | sed 's/.*/\"&\"/;s/: *\"/\"/'").read())
MOON = {'mafia': (214, 74, 74), 'city': (244, 206, 122), 'neutral': (178, 140, 240)}; SKY = {'mafia': ((20, 8, 16), (92, 22, 34)), 'city': ((12, 14, 34), (118, 78, 40)), 'neutral': ((14, 10, 34), (78, 44, 120))}
def art(v):
    rnd = random.Random(7); a, b = SKY[v]; w, h = W * S, H * S; base = Image.new('RGB', (w, h)); d = ImageDraw.Draw(base)
    for y in range(h): k = (y // (6 * S)) * 6 * S / h; d.line([(0, y), (w, y)], fill=tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3)))
    for _ in range(46): x, y = rnd.randrange(w), rnd.randrange(int(h * .5)); d.ellipse([x, y, x + 2, y + 2], fill=(200, 196, 214))
    cx, cy, r = w // 2, int(h * .47), int(h * .37); glow = Image.new('L', (w, h), 0); ImageDraw.Draw(glow).ellipse([cx - r * 1.5, cy - r * 1.5, cx + r * 1.5, cy + r * 1.5], fill=95); glow = glow.filter(ImageFilter.GaussianBlur(40)); base.paste(MOON[v], (0, 0), glow); d = ImageDraw.Draw(base); d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=MOON[v])
    wins = []
    for layer, (lo, hi, col) in enumerate([(.36, .62, tuple(int(c * .55) for c in b)), (.2, .42, (13, 11, 18))]):
        x = -10
        while x < w:
            bw = rnd.randrange(44, 104); bh = int(h * rnd.uniform(lo, hi)); mid = abs(x + bw / 2 - cx) < r * 1.15; bh = int(bh * .55) if mid else bh; d.rectangle([x, h - bh, x + bw, h], fill=col)
            if rnd.random() < .4: d.polygon([(x, h - bh), (x + bw / 2, h - bh - 22), (x + bw, h - bh)], fill=col)
            if layer:
                for wy in range(h - bh + 14, h - 10, 22):
                    for wx in range(int(x) + 12, int(x + bw) - 12, 20):
                        if rnd.random() < .34: wins.append((wx, wy, rnd.random() < .22))
            x += bw + rnd.randrange(0, 8)
    ink = (13, 11, 18)
    if v == 'mafia': # a hat and a coat against the moon
        d.ellipse([cx - 118, cy - 14, cx + 118, cy + 26], fill=ink); d.polygon([(cx - 66, cy + 4), (cx - 52, cy - 66), (cx - 14, cy - 58), (cx, cy - 50), (cx + 14, cy - 58), (cx + 52, cy - 66), (cx + 66, cy + 4)], fill=ink); d.rectangle([cx - 66, cy - 12, cx + 66, cy - 2], fill=(150, 34, 46)); d.ellipse([cx - 46, cy - 6, cx + 46, cy + 84], fill=ink); d.polygon([(cx - 150, h), (cx - 96, cy + 92), (cx - 30, cy + 70), (cx + 30, cy + 70), (cx + 96, cy + 92), (cx + 150, h)], fill=ink)
    elif v == 'city': # the star
        pts = [(cx + (78 if i % 2 == 0 else 34) * math.sin(i * math.pi / 5), cy + 4 - (78 if i % 2 == 0 else 34) * math.cos(i * math.pi / 5)) for i in range(10)]; d.polygon(pts, fill=ink)
        for i in range(0, 10, 2): d.ellipse([pts[i][0] - 9, pts[i][1] - 9, pts[i][0] + 9, pts[i][1] + 9], fill=ink)
    else: # a mask
        d.pieslice([cx - 92, cy - 78, cx + 92, cy + 70], 0, 180, fill=ink); d.rectangle([cx - 92, cy - 34, cx + 92, cy - 2], fill=ink); d.ellipse([cx - 62, cy - 22, cx - 16, cy + 8], fill=MOON[v]); d.ellipse([cx + 16, cy - 22, cx + 62, cy + 8], fill=MOON[v])
    sparks = [(rnd.randrange(w), rnd.random(), rnd.randrange(3, 7), rnd.uniform(-20, 20)) for _ in range(34)]; fr = []
    for k in range(N):
        im = base.copy(); q = ImageDraw.Draw(im)
        for wx, wy, bl in wins:
            if not bl or (k + wx) % N < 5: q.rectangle([wx, wy, wx + 7, wy + 10], fill=(236, 190, 96))
        for x, p, sz, dx in sparks: # one full pass per loop
            t = (p + k / N) % 1; y = h * (1 - t); X = x + dx * math.sin(t * 6.28); q.ellipse([X, y, X + sz, y + sz], fill=(255, 176, 92) if v != 'neutral' else (206, 176, 255))
        fr.append(im.resize((W, H), Image.LANCZOS))
    return fr
for v in MOON:
    fr = art(v); sheet = Image.new('RGB', (W, H * N)); [sheet.paste(f, (0, H * i)) for i, f in enumerate(fr)]
    q = sheet.quantize(72, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE); open(f'{out}/{v}.idx', 'wb').write(q.tobytes()); json.dump(q.getpalette()[:72 * 3], open(f'{out}/{v}.pal', 'w'))
full = ''.join(chr(c) for r in [(0x21, 0x7f), (0xc0, 0x180), (0x401, 0x460), (0x490, 0x492), (0x531, 0x557), (0x561, 0x588)] for c in range(*r)) + '«»“”„’‘—–…·№։՝՛՞'
def font(name, style, size, chars):
    lat, arm = ImageFont.truetype(INTER % style, size), ImageFont.truetype(ARM, size); asc = int(size * 1.0); h = int(size * 1.32); g = {}; blob = bytearray()
    for ch in sorted(set(chars)):
        if ch.isspace(): continue
        f = arm if 0x530 <= ord(ch) < 0x590 else lat; adv = max(1, round(f.getlength(ch))); w = adv + 4; im = Image.new('L', (w, h), 0); ImageDraw.Draw(im).text((2, asc), ch, font=f, fill=255, anchor='ls')
        px = [min(3, (p + 42) // 85) for p in im.tobytes()]; px += [0] * (-len(px) % 4); g[ch] = [len(blob), w, adv]; blob += bytes(px[i] | px[i + 1] << 2 | px[i + 2] << 4 | px[i + 3] << 6 for i in range(0, len(px), 4))
    open(f'{out}/{name}.bin', 'wb').write(blob); json.dump({'h': h, 'sp': round(lat.getlength(' ')), 'g': g}, open(f'{out}/{name}.json', 'w'))
font('big', 'ExtraBold', 40, texts); font('mid', 'Bold', 23, full); font('small', 'Medium', 18, full)

ids = json.load(open(f'{out}/cards/ids.json'))
for i in ids + ['back']:
    for k in 'LS':
        q = Image.open(f'{out}/cards/{i}-{k}.png').convert('RGB').quantize(62, method=Image.Quantize.MEDIANCUT, kmeans=2, dither=Image.Dither.NONE); open(f'{out}/{i}-{k}.idx', 'wb').write(q.tobytes()); json.dump((q.getpalette() + [0] * 186)[:186], open(f'{out}/{i}-{k}.pal', 'w'))
