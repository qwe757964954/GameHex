# -*- coding: utf-8 -*-
"""云层「上下排行距」新旧对照预览（离线判图用，不参与运行时）。

用法：python tools/preview/preview_cloud_field.py

按 `territoryCloudSlots` 的口径铺真美术帧（列步长 = 200 − 70~82；行步长 = 120 − 行重叠；
每排一个按行号确定的相位），并画出**同尺度的蜂窝地块**当参照物 —— 没有地块就看不出缝有多大。
每档量「各列能透出地块的最长竖缝」（上下都被云夹住才算，画幅边缘不算）。

产物：docs/章节地图云层行距对比.png
"""
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CLOUD = os.path.join(ROOT, 'assets', 'resources', 'image', 'territory', 'cloud')
OUT = os.path.join(ROOT, 'docs', '章节地图云层行距对比.png')

ART_W, ART_H = 200, 240       # 画布
BODY_W, BODY_H = 200, 120     # 云体（画布上半）
SLOT_OVERLAP = (70, 82)       # 横向重叠（本轮不动）

# 地块（与 HEX_GRID_FACE_WIDTH/HEIGHT、视图列间距同口径）
CELL_W, CELL_H, CELL_STEP_X = 123, 90, 92.25

SAND = (201, 179, 143)
TILE = (150, 108, 62)
TILE_EDGE = (206, 128, 70)

# (标题, 行重叠下限, 行重叠上限)
CASES = [
    ('旧 34~46（行距 74~86）', 34, 46),
    ('新 44~50（行距 70~76）', 44, 50),
]

PANEL_W, PANEL_H = 560, 470
MARGIN, HEAD = 22, 116


def font(size, bold=False):
    path = 'C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'
    return ImageFont.truetype(path, size)


F_TITLE = font(26, True)
F_SUB = font(13)
F_CAP = font(14, True)


def noise(a, b, salt):
    """确定性伪随机（0~1），与模型里的 slotNoise 同用途。"""
    h = (a * 374761393 + b * 668265263 + salt * 2246822519) & 0xFFFFFFFF
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def draw_tiles(panel):
    """平顶蜂窝：列距 92.25、列内行距 90、奇数列下移半格。"""
    draw = ImageDraw.Draw(panel)
    columns = int(PANEL_W / CELL_STEP_X) + 2
    rows = int(PANEL_H / CELL_H) + 2
    for column in range(columns):
        cx = column * CELL_STEP_X + 30
        for row in range(rows):
            cy = row * CELL_H + (column % 2) * (CELL_H / 2) + 10
            hw, hh, qw = CELL_W / 2, CELL_H / 2, CELL_W / 4
            draw.polygon(
                [(cx + hw, cy), (cx + qw, cy - hh), (cx - qw, cy - hh),
                 (cx - hw, cy), (cx - qw, cy + hh), (cx + qw, cy + hh)],
                fill=TILE, outline=TILE_EDGE, width=2,
            )


def build(overlap_min, overlap_max):
    """铺一张云田，返回 (合成图, (最宽竖缝, 平均竖缝))。"""
    width, height = PANEL_W, PANEL_H
    # 云先铺在**透明**底上：量缝隙要看 alpha，铺在实色底上会一律读到 255。
    layer = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    body = Image.open(os.path.join(CLOUD, 'cloud_body_0.png')).convert('RGBA')
    shadow = Image.open(os.path.join(CLOUD, 'cloud_shadow_0.png')).convert('RGBA')

    step_x = BODY_W - SLOT_OVERLAP[1]           # 用最紧那档算覆盖范围
    step_y = BODY_H - overlap_max
    row_count = int(height / max(1, step_y)) + 3
    column_count = int(width / max(1, step_x)) + 3
    spots = []
    for row in range(row_count):
        # 每排一个相位（0~1 个云宽）= walkRow 的"整排平移"；**两档用同一份相位**才好对比
        phase = noise(row, 0, 7)
        step = BODY_H - (overlap_min + noise(row, 0, 31) * (overlap_max - overlap_min))
        y = -BODY_H / 2 + row * step
        x = -BODY_W / 2 - phase * BODY_W
        for column in range(column_count):
            x += BODY_W - (SLOT_OVERLAP[0] + noise(row, column, 53) * (SLOT_OVERLAP[1] - SLOT_OVERLAP[0]))
            spots.append((x, y))

    # 影子先铺、云体后铺（与运行时层序一致）
    for art in (shadow, body):
        for x, y in spots:
            layer.alpha_composite(art, (int(round(x)), int(round(y + ART_H / 2 - 120))))

    # 量「看得见的竖缝」：逐列找 alpha 低于阈值的连续段，只算**上下都被云夹住**的
    alpha = layer.split()[3]
    widest = 0
    total = 0
    samples = 0
    for x in range(80, width - 80, 2):          # 左右各留 80px：画幅两边是"铺不满"，不是缝
        covered = [alpha.getpixel((x, y)) >= 128 for y in range(height)]
        column_worst = 0
        index = 0
        while index < height:
            if covered[index]:
                index += 1
                continue
            start = index
            while index < height and not covered[index]:
                index += 1
            if start > 0 and index < height:
                column_worst = max(column_worst, index - start)
        widest = max(widest, column_worst)
        total += column_worst
        samples += 1

    panel = Image.new('RGBA', (width, height), SAND + (255,))
    draw_tiles(panel)
    panel.alpha_composite(layer)
    return panel, (widest, round(total / max(1, samples), 1))


def main():
    panels = []
    for title, lo, hi in CASES:
        art, (gap, avg) = build(lo, hi)
        panels.append((title, art, gap, avg))

    width = MARGIN * 2 + len(panels) * PANEL_W + (len(panels) - 1) * 16
    height = HEAD + PANEL_H + MARGIN
    sheet = Image.new('RGBA', (width, height), (247, 248, 250, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text((MARGIN, 20), '云层上下排行距：把「最宽竖缝」从 19px 压到 6px（真美术帧 + 同尺度地块）',
              font=F_TITLE, fill=(30, 34, 40))
    draw.text((MARGIN, 56),
              f'列步长固定 {BODY_W - SLOT_OVERLAP[1]}~{BODY_W - SLOT_OVERLAP[0]}（横向 70~82 重叠不动）｜ '
              '行步长 = 120 − 行重叠｜两档用同一份相位，只有行距不同',
              font=F_SUB, fill=(108, 116, 128))
    draw.text((MARGIN, 76),
              '数字 = 各列「能透出地块」的最长竖缝（上下都被云夹住才算，画幅边缘不计）',
              font=F_SUB, fill=(150, 158, 170))
    draw.text((MARGIN, 94), '地块口径：格面 123×90、列距 92.25、奇数列下移半格（与实机同一套蜂窝）',
              font=F_SUB, fill=(150, 158, 170))

    for index, (title, art, gap, avg) in enumerate(panels):
        x = MARGIN + index * (PANEL_W + 16)
        sheet.alpha_composite(art, (x, HEAD))
        draw.rectangle((x, HEAD, x + PANEL_W - 1, HEAD + PANEL_H - 1), outline=(210, 214, 220), width=1)
        draw.rectangle((x, HEAD - 28, x + PANEL_W, HEAD - 2), fill=(255, 255, 255, 235))
        draw.text((x + 6, HEAD - 26), f'{title}   最宽竖缝 {gap}px / 平均 {avg}px',
                  font=F_CAP, fill=(30, 34, 40))

    sheet.convert('RGB').save(OUT)
    print(OUT)
    for title, _, gap, avg in panels:
        print(f'  {title}: 最宽竖缝 {gap}px / 平均 {avg}px')


if __name__ == '__main__':
    main()
