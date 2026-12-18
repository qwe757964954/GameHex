# -*- coding: utf-8 -*-
"""云层格点「交错 / 行距」参数扫描（离线判图用，不参与运行时）。

用法：python tools/preview/preview_cloud_lattice.py

为什么要有这个脚本：`TerritoryCloud.territoryCloudSlots` 的纵向重叠（`ROW_OVERLAP`）和
隔列上移量（`COLUMN_STAGGER`）是**一对**参数 —— 老口径没有交错，只能靠"叠掉四成"把缝捂住；
交错之后缝由邻列的云填，叠压才敢还给美术。单改任何一个都会退化成老毛病，所以先在这里扫一遍
「露出底图的比例」，再动代码。

产物：
· 终端打印 7 档纵向重叠 × 3 档交错比例的露底比例表；
· `docs/章节地图云层交错对比.png`（现状 / 只加交错 / 相接 + 交错 三格对照）。
"""
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CLOUD = os.path.join(ROOT, 'assets', 'resources', 'image', 'territory', 'cloud')
OUT = os.path.join(ROOT, 'docs', '章节地图云层交错对比.png')

ART_W, ART_H = 200, 240       # 画布（云体在上半）
BODY_W, BODY_H = 200, 120     # 云体
STEP_X = 124                  # 列距 = 云宽 − SLOT_OVERLAP(76)
ZOOM = 2

SAND = (201, 179, 143)
TILE = (150, 108, 62)
TILE_EDGE = (206, 128, 70)
CELL_W, CELL_H, CELL_STEP_X = 123, 90, 92.25

PANEL_W, PANEL_H = 400, 330
MARGIN, HEAD = 16, 64

# (标题, 纵向重叠, 交错比例)
CASES = [
    ('A 不交错（第八轮）：纵叠 47 / 行距 73', 47, 0.0),
    ('B 只加交错：纵叠 47 / 行距 73 / 上移 36.5', 47, 0.5),
    ('C 相接 + 交错（第九轮现行）：纵叠 16 / 行距 104 / 上移 52', 16, 0.5),
]


def font(size, bold=False):
    path = 'C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'
    return ImageFont.truetype(path, size)


def draw_tiles(panel):
    draw = ImageDraw.Draw(panel)
    row = -2
    y = -CELL_H / 2
    while y < PANEL_H + CELL_H:
        x = -CELL_W / 2 + (CELL_STEP_X / 2 if row % 2 else 0)
        while x < PANEL_W + CELL_W:
            draw.polygon([(x, y + CELL_H / 2), (x + CELL_W / 2, y),
                          (x + CELL_W, y + CELL_H / 2), (x + CELL_W / 2, y + CELL_H)],
                         fill=TILE, outline=TILE_EDGE)
            x += CELL_STEP_X
        y += CELL_H
        row += 1


def build(overlap, ratio, step_x=STEP_X):
    """铺一格云田，返回 (合成图, 露出底图的比例)。"""
    step_y = BODY_H - overlap
    stagger = step_y * ratio
    layer = Image.new('RGBA', (PANEL_W, PANEL_H), (0, 0, 0, 0))
    body = Image.open(os.path.join(CLOUD, 'cloud_body_0.png')).convert('RGBA')
    shadow = Image.open(os.path.join(CLOUD, 'cloud_shadow_0.png')).convert('RGBA')
    spots = []
    for column in range(int(PANEL_W / step_x) + 3):
        x = -BODY_W / 2 + column * step_x
        dy = -(stagger if column % 2 else 0)
        for row in range(int(PANEL_H / step_y) + 3):
            spots.append((x, -BODY_H / 2 + row * step_y + dy))
    # 影子先铺、云体后铺（与运行时层序一致）
    for art in (shadow, body):
        for x, y in spots:
            layer.alpha_composite(art, (int(round(x)), int(round(y + ART_H / 2 - 120))))
    alpha = layer.split()[3]
    xs = range(40, PANEL_W - 40, 2)
    ys = range(40, PANEL_H - 40, 2)
    blank = sum(1 for x in xs for y in ys if alpha.getpixel((x, y)) < 128)
    total = len(range(40, PANEL_W - 40, 2)) * len(range(40, PANEL_H - 40, 2))
    panel = Image.new('RGBA', (PANEL_W, PANEL_H), SAND + (255,))
    draw_tiles(panel)
    panel.alpha_composite(layer)
    return panel.resize((PANEL_W * ZOOM, PANEL_H * ZOOM), Image.LANCZOS), blank * 100.0 / max(1, total)


def sweep():
    print('纵向重叠  行距  交错0.5(露%)  交错0.4  交错0.6   不交错')
    for overlap in (0, 8, 16, 24, 32, 40, 47):
        row = [build(overlap, s)[1] for s in (0.5, 0.4, 0.6)]
        print(f'{overlap:>6}  {BODY_H - overlap:>5}  {row[0]:>10.2f}  {row[1]:>7.2f}'
              f'  {row[2]:>6.2f}  {build(overlap, 0.0)[1]:>7.2f}')


def main():
    sweep()
    built = [build(overlap, ratio) for _, overlap, ratio in CASES]
    cell_w, cell_h = PANEL_W * ZOOM, PANEL_H * ZOOM
    out = Image.new('RGBA', (cell_w * 3 + MARGIN * 4, cell_h + HEAD + MARGIN * 2), (250, 248, 244, 255))
    draw = ImageDraw.Draw(out)
    for index, ((title, _, _), (panel, ratio)) in enumerate(zip(CASES, built)):
        x = MARGIN + index * (cell_w + MARGIN)
        draw.text((x, MARGIN), title, font=font(18, True), fill=(30, 30, 30))
        draw.text((x, MARGIN + 26), f'露底图 {ratio:.2f}%', font=font(13), fill=(90, 90, 90))
        out.alpha_composite(panel, (x, MARGIN + HEAD))
    out.convert('RGB').save(OUT)
    print('saved', OUT)


main()
