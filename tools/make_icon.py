from PIL import Image, ImageDraw, ImageFilter, ImageFont
import numpy as np, os, math

S = 1024
os.makedirs("assets", exist_ok=True)

# --- aurora background: deep space + three soft gradient blobs ---
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
base = np.zeros((S, S, 3), np.float32)
base[..., 0] = 14; base[..., 1] = 16; base[..., 2] = 24

def blob(cx, cy, rx, ry, color, power=2.0):
    d = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
    w = np.clip(1 - d, 0, 1) ** power
    for i in range(3):
        base[..., i] += color[i] * w

blob(300, 300, 620, 520, (40, 220, 190), 1.7)
blob(760, 250, 560, 460, (110, 110, 255), 1.8)
blob(620, 820, 620, 460, (230, 90, 200), 1.9)
blob(220, 800, 420, 360, (30, 140, 255), 2.2)

img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB").filter(ImageFilter.GaussianBlur(40))

# vignette
v = np.clip(1.15 - (((xx - S / 2) ** 2 + (yy - S / 2) ** 2) ** 0.5) / (S * 0.78), 0.35, 1.0)
arr = np.asarray(img).astype(np.float32) * v[..., None]
img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")

d = ImageDraw.Draw(img)
# subtle star dust
rng = np.random.default_rng(7)
for _ in range(240):
    x, y = rng.integers(0, S, 2)
    r = rng.integers(0, 3)
    a = rng.integers(40, 150)
    d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, int(a)))

# --- mark: geometric "A" (two legs + crossbar) with gradient fill and glow ---
mark = Image.new("RGBA", (S, S), (0, 0, 0, 0))
md = ImageDraw.Draw(mark)
cx, top, bottom = S // 2, 250, 790
half_w = 300
bar_y = bottom - 190
leg = 86
pts_l = [(cx - 34, top), (cx - half_w, bottom), (cx - half_w + leg, bottom), (cx - 34 + leg * 0.2, top + 40)]
pts_r = [(cx + 34, top), (cx + half_w, bottom), (cx + half_w - leg, bottom), (cx + 34 - leg * 0.2, top + 40)]
md.polygon(pts_l, fill=(255, 255, 255, 255))
md.polygon(pts_r, fill=(255, 255, 255, 255))
md.rounded_rectangle([cx - 210, bar_y, cx + 210, bar_y + 70], radius=34, fill=(255, 255, 255, 255))
# triangle counter (the hole of the A), connected to the apex
md.polygon([(cx, top + 118), (cx - 132, bar_y - 26), (cx + 132, bar_y - 26)], fill=(0, 0, 0, 0))

# glow
glow = mark.filter(ImageFilter.GaussianBlur(26))
glow = Image.eval(glow, lambda p: p)
img = img.convert("RGBA")
img.alpha_composite(glow)
img.alpha_composite(mark)

# --- rounded-square mask (app icon shape) ---
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=210, fill=255)
out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
out.paste(img, (0, 0), mask)

# edge highlight
edge = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(edge).rounded_rectangle([6, 6, S - 7, S - 7], radius=206, outline=(255, 255, 255, 46), width=6)
out.alpha_composite(edge)

out.save("assets/icon.png")
sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)]
out.resize((256, 256), Image.LANCZOS).save("assets/icon.ico", sizes=sizes)
out.resize((512, 512), Image.LANCZOS).save("../aurora/docs/app-icon.png")
print("icon ok", out.size)
