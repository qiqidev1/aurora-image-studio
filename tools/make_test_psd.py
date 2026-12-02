from PIL import Image
import struct, os

W, H = 96, 64
os.makedirs("test-assets", exist_ok=True)

def rec(name, top, left, bottom, right, planes, blend=b'norm', opacity=255, flags=0, divider=None, blocks=()):
    chans = []
    if planes:
        for cid, data in planes:
            chans.append((cid, len(data)))
    out = struct.pack('>iiii', top, left, bottom, right)
    out += struct.pack('>H', len(chans))
    for cid, ln in chans:
        out += struct.pack('>hI', cid, ln)
    out += b'8BIM' + blend + struct.pack('>BBBB', opacity, 0, flags, 0)
    extra = struct.pack('>I', 0) + struct.pack('>I', 0)  # mask, ranges
    nm = name.encode('latin-1') if all(ord(ch) < 256 for ch in name) else b'layer'
    extra += bytes([len(nm)]) + nm
    while len(extra) % 4: extra += b'\0'
    # Unicode 图层名（luni），中文名走这里
    ub = name.encode('utf-16-be')
    extra += b'8BIMluni' + struct.pack('>I', 4 + len(ub)) + struct.pack('>I', len(name)) + ub
    while len(extra) % 4: extra += b'\0'
    if divider is not None:
        extra += b'8BIM' + b'lsct' + struct.pack('>I', 4) + struct.pack('>I', divider)
    for key, data in blocks:
        extra += b'8BIM' + key + struct.pack('>I', len(data)) + data
        while len(extra) % 4: extra += b'\0'
    out += struct.pack('>I', len(extra)) + extra
    return out, chans, planes

def plane(w, h, fn):
    b = bytearray()
    for y in range(h):
        for x in range(w):
            b.append(fn(x, y))
    return bytes(b)

# composite
base = Image.new('RGB', (W, H), (18, 22, 30))
for y in range(H):
    for x in range(W):
        base.putpixel((x, y), (18 + x // 4, 22 + y // 3, 46))
base.save('test-assets/layers-composite.png')

def solid(w, h, color, alpha=255, box=None):
    planes = []
    for c in range(3):
        if box:
            planes.append((c, plane(w, h, lambda x, y, c=c: color[c] if box[0] <= x < box[2] and box[1] <= y < box[3] else 0)))
        else:
            planes.append((c, plane(w, h, lambda x, y, c=c: color[c])))
    if alpha != 255:
        planes.append((-1, plane(w, h, lambda x, y: alpha)))
    return planes

# bottom layer: full-bleed red band; top layer: blue square with alpha
l1 = solid(80, 40, (200, 60, 80))
l2 = solid(40, 30, (60, 140, 220), 170)

# ---- 图层样式（lfx2）描述符 ----
def uni_s(s):
    b = s.encode('utf-16-be')
    return struct.pack('>I', len(s)) + b

def desc(entries):
    b = struct.pack('>I', 16) + uni_s('') + b'null' + struct.pack('>I', len(entries))
    for k, t, v in entries:
        b += k + t + v
    return b

def obj_v(entries):
    return b'null' + desc(entries)

def untf(code, val):
    return code + struct.pack('>d', val)

def rgb(r, g, b):
    return obj_v([(b'Rd  ', b'doub', struct.pack('>d', r)),
                  (b'Grn ', b'doub', struct.pack('>d', g)),
                  (b'Bl  ', b'doub', struct.pack('>d', b))])

fx = desc([
    (b'DrSh', b'obj ', obj_v([
        (b'enab', b'bool', b'\x01'),
        (b'Opct', b'UntF', untf(b'#Prc', 75.0)),
        (b'Dstn', b'UntF', untf(b'#Pnt', 6.0)),
        (b'blur', b'UntF', untf(b'#Pnt', 9.0)),
        (b'lagl', b'UntF', untf(b'#Ang', 120.0)),
        (b'Clr ', b'obj ', rgb(0, 0, 0)),
    ])),
    (b'OrGl', b'obj ', obj_v([
        (b'enab', b'bool', b'\x00'),
        (b'Opct', b'UntF', untf(b'#Prc', 70.0)),
        (b'blur', b'UntF', untf(b'#Pnt', 8.0)),
        (b'Clr ', b'obj ', rgb(255, 240, 120)),
    ])),
    (b'FrFX', b'obj ', obj_v([
        (b'enab', b'bool', b'\x01'),
        (b'Opct', b'UntF', untf(b'#Prc', 100.0)),
        (b'Sz  ', b'UntF', untf(b'#Pnt', 4.0)),
        (b'Clr ', b'obj ', rgb(255, 255, 255)),
        (b'styl', b'enum', uni_s('FStl') + uni_s('OutF')),
    ])),
])

recs = []
recs.append(rec('组 A', 0, 0, 0, 0, None, divider=1))
recs.append(rec('红色条', 10, 8, 10 + 40, 8 + 80, l1))
recs.append(rec('</Layer group>', 0, 0, 0, 0, None, divider=3))
recs.append(rec('蓝色方块', 20, 30, 20 + 30, 30 + 40, l2, blend=b'mul ', opacity=170, blocks=[(b'lfx2', fx)]))

# 曲线调整层：is_map=0, version=4, 1 个通道, 2 个点 (0,20) (255,235)
curve = struct.pack('>BHI', 0, 4, 1)
curve += struct.pack('>H', 2) + struct.pack('>HH', 0, 20) + struct.pack('>HH', 255, 235)
recs.append(rec('曲线调整', 0, 0, 0, 0, None, blocks=[(b'curv', curve)]))

layer_info = struct.pack('>h', len(recs))
for r in recs:
    layer_info += r[0]
for r in recs:
    for cid, ln in r[1]:
        layer_info += struct.pack('>H', 0) + dict(r[2])[cid]

lm = struct.pack('>I', len(layer_info)) + layer_info + struct.pack('>I', 0)
psd = b'8BPS' + struct.pack('>H', 1) + b'\0' * 6 + struct.pack('>HIIHH', 3, H, W, 8, 3)
psd += struct.pack('>I', 0) + struct.pack('>I', 0)
psd += struct.pack('>I', len(lm)) + lm
psd += struct.pack('>H', 0)
for c in range(3):
    psd += plane(W, H, lambda x, y, c=c: base.getpixel((x, y))[c])
open('test-assets/layers.psd', 'wb').write(psd)
print('psd bytes', len(psd), 'records', len(recs))

# ---------- 智能对象 PSD：内嵌 PNG + SoLd 描述符 ----------
def uni(s):
    b = s.encode('utf-16-be')
    return struct.pack('>I', len(s)) + b

def pascal(s):
    b = s.encode('latin-1')
    return bytes([len(b)]) + b

import io
buf = io.BytesIO()
Image.new('RGBA', (20, 20), (240, 80, 60, 255)).save(buf, 'PNG')
png = buf.getvalue()

UUID = 'AURORA-SMART-0001'
fname = 'smart-source.png'

item = b'liFD' + struct.pack('>I', 7)
item += pascal(UUID)
item += uni(fname)
item += b'png ' + b'    '
item += struct.pack('>Q', len(png))
item += b'\x00'
item += png
item += uni('')
item += struct.pack('>d', 0.0)
item += b'\x00'
while len(item) % 4: item += b'\x00'
linked = struct.pack('>Q', len(item)) + item
while len(linked) % 4: linked += b'\x00'

def desc(entries):
    b = struct.pack('>I', 16) + uni('') + b'null' + struct.pack('>I', len(entries))
    for k, t, v in entries:
        b += k + t + v
    return b

sold = desc([(b'Idnt', b'TEXT', uni(UUID))])

SW, SH = 64, 48
so_rec, _, _ = rec('智能对象层', 10, 10, 30, 30, None, blocks=[(b'SoLd', sold)])
so_info = struct.pack('>h', 1) + so_rec
lm2 = struct.pack('>I', len(so_info)) + so_info + struct.pack('>I', 0)
lm2 += b'8BIM' + b'lnkD' + struct.pack('>I', len(linked)) + linked
if len(lm2) % 2: lm2 += b'\x00'

base2 = Image.new('RGB', (SW, SH), (30, 40, 60))
psd2 = b'8BPS' + struct.pack('>H', 1) + b'\0' * 6 + struct.pack('>HIIHH', 3, SH, SW, 8, 3)
psd2 += struct.pack('>I', 0) + struct.pack('>I', 0)
psd2 += struct.pack('>I', len(lm2)) + lm2
psd2 += struct.pack('>H', 0)
for c in range(3):
    psd2 += plane(SW, SH, lambda x, y, c=c: base2.getpixel((x, y))[c])
open('test-assets/smart.psd', 'wb').write(psd2)
print('smart psd bytes', len(psd2), 'embedded png', len(png))
