# -*- coding: utf-8 -*-
"""云块「让位」换图前后的对照图（离线判图，不进运行时）。

用法（两步，先导出真铺法再画）：
    npx tsx --require ./tools/cocos-easing-loader.cjs tools/preview/preview_cloud_variant_dump.ts
    python tools/preview/preview_cloud_variant.py

产物：docs/章节地图云块让位对比.png（左 = 全部完整云体，右 = 按重叠侧换 `cloud_idle_N`）

判图看三件事：
  ① 红圈里的云轮廓是否被切掉一瓣（切口朝**已解锁地块**那侧）；
  ② 红圈外的云是否仍是完整圆弧（换图只该影响压着地块的那几朵）；
  ③ 云与云之间有没有被换出破洞（透出深色底 = 换过头了）。
"""
import json, os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CLOUD = os.path.join(ROOT, 'assets', 'resources', 'image', 'territory', 'cloud')
OUT = os.path.join(ROOT, 'docs', '章节地图云块让位对比.png')

data = json.load(open(os.path.join(ROOT, 'tmp', 'slots_variants.json')))
cells, slots = data['cells'], data['slots']
# 与运行时同口径：体 / 影是**拆开的两层**（cloud_body_N / cloud_shadow_N 同下标配对）。
bodies = [Image.open(os.path.join(CLOUD, f'cloud_body_{i}.png')).convert('RGBA') for i in range(5)]
shadows = [Image.open(os.path.join(CLOUD, f'cloud_shadow_{i}.png')).convert('RGBA') for i in range(5)]
art = [Image.alpha_composite(shadows[i], bodies[i]) for i in range(5)]

xs = [c['x'] for c in cells]; ys = [c['y'] for c in cells]
PAD = 170
minx, maxx, miny, maxy = min(xs) - PAD, max(xs) + PAD, min(ys) - PAD, max(ys) + PAD
W, H = int(maxx - minx), int(maxy - miny)
HEAD = 54

def to_px(x, y):
    return (x - minx, maxy - y)   # y 轴翻过来（cocos 向上为正）

def draw_panel(title, use_variant):
    img = Image.new('RGBA', (W, H + HEAD), (26, 30, 36, 255))
    d = ImageDraw.Draw(img)
    d.text((16, 18), title, fill=(238, 240, 244, 255))
    # 地块
    for c in cells:
        if c['kind'] == 'empty':
            continue
        px, py = to_px(c['x'], c['y'])
        fw, fh = 123 / 2, 90 / 2
        pts = [(px - fw, py), (px - fw / 2, py + fh), (px + fw / 2, py + fh),
               (px + fw, py), (px + fw / 2, py - fh), (px - fw / 2, py - fh)]
        if c['kind'] == 'revealed':
            fill, edge = (196, 168, 124, 255), (236, 206, 150, 255)
        elif c['kind'] == 'footprint':
            fill, edge = (150, 122, 84, 255), (206, 168, 108, 255)
        else:
            fill, edge = (44, 48, 56, 255), (62, 68, 78, 255)
        d.polygon(pts, fill=fill, outline=edge)
    # 云
    swapped = 0
    for s in slots:
        v = s['variant'] if use_variant else 0
        frame = art[v]
        px, py = to_px(s['x'], s['y'])
        img.alpha_composite(frame, (int(px - 100), int(py - 120)))
        if v > 0:
            swapped += 1
            d.ellipse([px - 104, py - 124, px + 104, py + 124], outline=(255, 96, 96, 210), width=2)
    d.text((16, 36), f'换图 {swapped} / {len(slots)} 朵（红圈 = 换了 cloud_idle_N）', fill=(255, 150, 150, 255))
    return img

a = draw_panel('A · 现状（全部完整云体）', False)
b = draw_panel('B · 压住已解锁地块 ≥50% ⇒ 按重叠侧换变体', True)
out = Image.new('RGBA', (W * 2 + 20, H + HEAD), (18, 20, 24, 255))
out.alpha_composite(a, (0, 0))
out.alpha_composite(b, (W + 20, 0))
out.save(OUT)
print('->', OUT, out.size)
