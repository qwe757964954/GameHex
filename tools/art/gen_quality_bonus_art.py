# -*- coding: utf-8 -*-
"""生成「品质加成」弹窗（`ui/card/LineupQualityBonus.prefab`）的切图与 `.meta`。

设计基准：`tools/art/sources/quality_bonus_mockup.jpeg`（1728×2304，720 宽设计稿的 2x 图，
屏幕左边界 x=135）。所有设计坐标 = 画面 px / 2（宽度方向减 135 后 /2）。

产物目录：`assets/bundles/main-pages/image/card_quality_bonus/`
  · qb_panel.png            664×910 面板 9-slice（深灰外框 + 米色内板 + 四角螺丝），124×170，border 58/58/110/52
  · qb_title_plank.png      标题木板 442×121（含四角螺丝与两侧叶片，已抹除烘焙文字，透明底）
  · qb_desc.png             说明框 9-slice（573×130），66×66，border 24
  · qb_card.png             品质卡底 9-slice（576×276），66×66，border 22
  · qb_band_purple/gold.png 品质卡标题带 9-slice，48×40，border 12
  · qb_pill_purple/gold.png 「已上阵 N位」胶囊 9-slice，56×36，border 18/18/17/17
  · qb_badge_purple/gold.png 档位徽章底 110×70
  · qb_progress_track_purple/gold.png / qb_progress_fill_purple/gold.png 进度条胶囊 16×8，左右 border 4
  · qb_divider.png          分隔线 8×2
  · qb_lock.png             小锁图标 44×54（按 22×27 展示，2x 清晰度）
  · auto-atlas.pac(.meta)、目录 .meta

用法：`python tools/art/gen_quality_bonus_art.py`（幂等：UUID 由确定性种子生成，重复执行字节一致）
依赖：Pillow + numpy（可使用 `D:\\City1001\\tools\\lanhu-mcp\\venv\\Scripts\\python.exe`）。
"""
from __future__ import annotations

import hashlib
import json
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'tools', 'art', 'sources', 'quality_bonus_mockup.jpeg')
OUT_DIR = os.path.join(ROOT, 'assets', 'bundles', 'main-pages', 'image', 'card_quality_bonus')
MOCKUP_SCREEN_LEFT = 135
MOCKUP_SCALE = 2

IMAGE_VER = '1.0.27'
TEXTURE_VER = '1.0.22'
SPRITE_VER = '1.0.12'
TEXTURE_ID = '6c48a'
SPRITE_ID = 'f9941'

COLORS = {
    'beige': (233, 218, 201),
    'desc_fill': (216, 192, 165),
    'card_fill': (250, 234, 208),
    'card_border': (165, 134, 106),
    'card_bevel': (252, 243, 223),
    'band_purple': (221, 203, 203),
    'band_gold': (234, 210, 172),
    'pill_purple': (107, 78, 118),
    'pill_gold': (166, 110, 50),
    'badge_purple': (150, 133, 148),
    'badge_gold': (178, 128, 74),
    'track_purple': (90, 77, 92),
    'fill_purple': (214, 197, 203),
    'track_gold': (125, 82, 44),
    'fill_gold': (248, 205, 144),
    'divider': (226, 208, 181),
    'lock_outline': (46, 44, 48),
    'lock_fill': (201, 205, 211),
    'lock_fill_dark': (168, 173, 180),
}


def uuid_of(seed: str) -> str:
    h = hashlib.md5(f'quality-bonus:{seed}'.encode('utf8')).hexdigest()
    return f'{h[0:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:32]}'


def build_image_meta(name: str, root_uuid: str, width: int, height: int,
                     border: tuple[int, int, int, int] = (0, 0, 0, 0)) -> dict:
    top, bottom, left, right = border
    half_w = width / 2
    half_h = height / 2
    return {
        'ver': IMAGE_VER,
        'importer': 'image',
        'imported': True,
        'uuid': root_uuid,
        'files': ['.json', '.png'],
        'subMetas': {
            TEXTURE_ID: {
                'importer': 'texture',
                'uuid': f'{root_uuid}@{TEXTURE_ID}',
                'displayName': name,
                'id': TEXTURE_ID,
                'name': 'texture',
                'userData': {
                    'wrapModeS': 'clamp-to-edge',
                    'wrapModeT': 'clamp-to-edge',
                    'imageUuidOrDatabaseUri': root_uuid,
                    'isUuid': True,
                    'visible': False,
                    'minfilter': 'linear',
                    'magfilter': 'linear',
                    'mipfilter': 'none',
                    'anisotropy': 0,
                },
                'ver': TEXTURE_VER,
                'imported': True,
                'files': ['.json'],
                'subMetas': {},
            },
            SPRITE_ID: {
                'importer': 'sprite-frame',
                'uuid': f'{root_uuid}@{SPRITE_ID}',
                'displayName': name,
                'id': SPRITE_ID,
                'name': 'spriteFrame',
                'userData': {
                    'trimThreshold': 1,
                    'rotated': False,
                    'offsetX': 0,
                    'offsetY': 0,
                    'trimX': 0,
                    'trimY': 0,
                    'width': width,
                    'height': height,
                    'rawWidth': width,
                    'rawHeight': height,
                    'borderTop': top,
                    'borderBottom': bottom,
                    'borderLeft': left,
                    'borderRight': right,
                    'packable': True,
                    'pixelsToUnit': 100,
                    'pivotX': 0.5,
                    'pivotY': 0.5,
                    'meshType': 0,
                    'vertices': {
                        'rawPosition': [
                            -half_w, -half_h, 0,
                            half_w, -half_h, 0,
                            -half_w, half_h, 0,
                            half_w, half_h, 0,
                        ],
                        'indexes': [0, 1, 2, 2, 1, 3],
                        'uv': [0, height, width, height, 0, 0, width, 0],
                        'nuv': [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0],
                        'minPos': [-half_w, -half_h, 0],
                        'maxPos': [half_w, half_h, 0],
                    },
                    'isUuid': True,
                    'imageUuidOrDatabaseUri': f'{root_uuid}@{TEXTURE_ID}',
                    'atlasUuid': '',
                    'trimType': 'none',
                },
                'ver': SPRITE_VER,
                'imported': True,
                'files': ['.json'],
                'subMetas': {},
            },
        },
        'userData': {
            'type': 'sprite-frame',
            'fixAlphaTransparencyArtifacts': False,
            'hasAlpha': True,
            'redirect': f'{root_uuid}@{TEXTURE_ID}',
        },
    }


def save_asset(name: str, image: Image.Image, border: tuple[int, int, int, int] = (0, 0, 0, 0)) -> None:
    png_path = os.path.join(OUT_DIR, f'{name}.png')
    meta_path = png_path + '.meta'
    image.save(png_path)
    meta = build_image_meta(name, uuid_of(name), image.width, image.height, border)
    with open(meta_path, 'w', encoding='utf8') as handle:
        json.dump(meta, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def slice_render(texture: Image.Image, dest_w: int, dest_h: int,
                 l: int, r: int, t: int, b: int) -> Image.Image:
    tw, th = texture.size
    cw, ch = tw - l - r, th - t - b
    dw, dh = dest_w - l - r, dest_h - t - b
    out = Image.new('RGBA', (dest_w, dest_h), (0, 0, 0, 0))
    out.paste(texture.crop((0, 0, l, t)), (0, 0))
    out.paste(texture.crop((tw - r, 0, tw, t)), (dest_w - r, 0))
    out.paste(texture.crop((0, th - b, l, th)), (0, dest_h - b))
    out.paste(texture.crop((tw - r, th - b, tw, th)), (dest_w - r, dest_h - b))
    out.paste(texture.crop((l, 0, l + cw, t)).resize((dw, t), Image.BILINEAR), (l, 0))
    out.paste(texture.crop((l, th - b, l + cw, th)).resize((dw, b), Image.BILINEAR), (l, dest_h - b))
    out.paste(texture.crop((0, t, l, t + ch)).resize((l, dh), Image.BILINEAR), (0, t))
    out.paste(texture.crop((tw - r, t, tw, t + ch)).resize((r, dh), Image.BILINEAR), (dest_w - r, t))
    out.paste(texture.crop((l, t, l + cw, t + ch)).resize((dw, dh), Image.BILINEAR), (l, t))
    return out


# ---------------------------------------------------------------------------
# 面板 9-slice：从效果图取干净角/边，外圈圆角做透明裁切，右侧镜像左侧
# ---------------------------------------------------------------------------
def build_panel(im: Image.Image) -> Image.Image:
    panel = im.crop((199, 343, 1529, 2165)).resize((664, 910), Image.LANCZOS).convert('RGBA')
    mask = Image.new('L', (664 * 4, 910 * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 664 * 4 - 1, 910 * 4 - 1), radius=28 * 4, fill=255)
    mask = mask.resize((664, 910), Image.LANCZOS)
    panel.putalpha(mask)

    l, r, t, b, c = 58, 58, 110, 52, 8
    w, h = l + c + r, t + c + b
    tex = Image.new('RGBA', (w, h), COLORS['beige'] + (255,))
    tl = panel.crop((0, 0, l, t))
    tr = tl.transpose(Image.FLIP_LEFT_RIGHT)
    bl = panel.crop((0, 910 - b, l, 910))
    br = bl.transpose(Image.FLIP_LEFT_RIGHT)
    top_edge = im.crop((319, 343, 335, 563)).resize((c, t), Image.LANCZOS)
    bot_edge = im.crop((399, 343 + (910 - b) * 2, 415, 2165)).resize((c, b), Image.LANCZOS)
    left_edge = im.crop((199, 836, 315, 852)).resize((l, c), Image.LANCZOS)
    right_edge = left_edge.transpose(Image.FLIP_LEFT_RIGHT)
    tex.paste(tl, (0, 0))
    tex.paste(top_edge, (l, 0))
    tex.paste(tr, (l + c, 0))
    tex.paste(left_edge, (0, t))
    tex.paste(right_edge, (l + c, t))
    tex.paste(bl, (0, t + c))
    tex.paste(bot_edge, (l, t + c))
    tex.paste(br, (l + c, t + c))
    return tex


def build_desc(im: Image.Image) -> Image.Image:
    b, c = 24, 18
    size = b * 2 + c
    tex = Image.new('RGBA', (size, size), COLORS['desc_fill'] + (255,))
    # 四个角从效果图说明框的干净边距取（48×48 mockup → 24×24）
    tl = im.crop((290, 560, 338, 608)).resize((b, b), Image.LANCZOS)
    tr = im.crop((1388, 560, 1436, 608)).resize((b, b), Image.LANCZOS)
    bl = im.crop((290, 775, 338, 823)).resize((b, b), Image.LANCZOS)
    br = im.crop((1388, 775, 1436, 823)).resize((b, b), Image.LANCZOS)
    top = im.crop((388, 560, 424, 608)).resize((c, b), Image.LANCZOS)
    bot = im.crop((1240, 775, 1276, 823)).resize((c, b), Image.LANCZOS)
    left = im.crop((290, 720, 338, 756)).resize((b, c), Image.LANCZOS)
    right = im.crop((1388, 720, 1436, 756)).resize((b, c), Image.LANCZOS)
    tex.paste(tl, (0, 0))
    tex.paste(top, (b, 0))
    tex.paste(tr, (b + c, 0))
    tex.paste(left, (0, b))
    tex.paste(right, (b + c, b))
    tex.paste(bl, (0, b + c))
    tex.paste(bot, (b, b + c))
    tex.paste(br, (b + c, b + c))
    return tex


# ---------------------------------------------------------------------------
# 标题木板：从效果图抠出木板 + 叶片（连通域 + 边界清理），抹掉烘焙文字
# ---------------------------------------------------------------------------
def build_plank(im: Image.Image) -> Image.Image:
    x0, y0, x1, y1 = 414, 242, 1298, 484
    crop = im.crop((x0, y0, x1, y1))
    a = np.asarray(crop).astype(int)
    h, w, _ = a.shape
    mean = a.mean(axis=2)
    dark = mean < 60
    green = (a[:, :, 1] > a[:, :, 0] + 18) & (a[:, :, 1] > a[:, :, 2] + 18) & (a[:, :, 1] > 85)

    def flood(seeds, passable):
        vis = np.zeros((h, w), dtype=bool)
        q = deque()
        for (sy, sx) in seeds:
            if 0 <= sy < h and 0 <= sx < w and passable[sy, sx] and not vis[sy, sx]:
                vis[sy, sx] = True
                q.append((sy, sx))
        while q:
            cy, cx = q.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < h and 0 <= nx < w and not vis[ny, nx] and passable[ny, nx]:
                    vis[ny, nx] = True
                    q.append((ny, nx))
        return vis

    def largest_component(mask):
        vis = np.zeros_like(mask)
        best = []
        for cy in range(h):
            for cx in range(w):
                if mask[cy, cx] and not vis[cy, cx]:
                    comp = []
                    q = deque([(cy, cx)])
                    vis[cy, cx] = True
                    while q:
                        py, px = q.popleft()
                        comp.append((py, px))
                        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            ny, nx = py + dy, px + dx
                            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not vis[ny, nx]:
                                vis[ny, nx] = True
                                q.append((ny, nx))
                    if len(comp) > len(best):
                        best = comp
        out = np.zeros_like(mask)
        for (py, px) in best:
            out[py, px] = True
        return out

    sy, sx = 300 - y0, 520 - x0
    interior = flood([(sy, sx)], ~dark)
    border_seeds = [(0, x) for x in range(w)] + [(h - 1, x) for x in range(w)] + \
                   [(y, 0) for y in range(h)] + [(y, w - 1) for y in range(h)]
    barrier = interior | green | dark
    exterior = flood(border_seeds, ~barrier)
    fg = (~exterior) & (interior | dark | green)

    for cx in range(w):
        m = x0 + cx
        if not (460 <= m <= 1240):
            continue
        col = np.where(interior[:, cx])[0]
        if len(col) == 0:
            continue
        fg[:max(0, int(col.min()) - 10), cx] = False
        fg[min(h, int(col.max()) + 20):, cx] = False
    fg = largest_component(fg)

    holes = ~flood(border_seeds, ~fg)
    chroma = (a[:, :, 0] - a[:, :, 1] < 16) & (a[:, :, 1] - a[:, :, 2] < 14)
    _, xs_ = np.where(interior)
    x_min, x_max = int(xs_.min()), int(xs_.max())
    outside = np.zeros((h, w), dtype=bool)
    outside[:, :x_min - 6] = True
    outside[:, x_max + 6:] = True
    gray_pocket = (mean > 55) & (mean < 96) & chroma & outside
    fg = fg | (holes & ~gray_pocket)

    opened = Image.fromarray((fg * 255).astype(np.uint8), 'L') \
        .filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
    fg = largest_component(np.asarray(opened) > 127)

    # 平滑上边界，去掉贴在木板顶边的背景徽章残片
    for cx in range(460 - x0, 1241 - x0):
        col = np.where(fg[:, cx])[0]
        if len(col) == 0:
            continue
        top = int(col.min())
        neigh = [int(np.where(fg[:, xx])[0].min())
                 for xx in range(max(0, cx - 40), min(w, cx + 41)) if fg[:, xx].any()]
        med = int(np.median(neigh))
        if top < med:
            fg[top:med, cx] = False

    # 平滑下边界，去掉与描边断开的投影条
    for cx in range(460 - x0, 1291 - x0):
        col = np.where(fg[:, cx])[0]
        if len(col) == 0:
            continue
        bot = int(col.max())
        neigh = [int(np.where(fg[:, xx])[0].max())
                 for xx in range(max(0, cx - 60), min(w, cx + 61)) if fg[:, xx].any()]
        med = int(np.median(neigh))
        if bot > med:
            fg[med + 1:bot + 1, cx] = False

    for cx in range(460 - x0, 1241 - x0):
        col = np.where(interior[:, cx])[0]
        if len(col) == 0:
            continue
        y = int(col.max()) + 1
        while y < min(h, int(col.max()) + 50):
            if not fg[y, cx]:
                fg[y:, cx] = False
                break
            y += 1
    fg = largest_component(fg)

    # 清掉木板左右两侧贴着叶片的背景面板顶边线
    fg[max(0, 332 - y0):363 - y0, :444 - x0] = False
    fg[max(0, 336 - y0):354 - y0, 1270 - x0:] = False
    fg = largest_component(fg)

    # 抹掉烘焙文字：用左侧干净木纹镜像平铺覆盖，再羽化边缘
    tx0, ty0, tx1, ty1 = 699 - x0, 311 - y0, 1031 - x0, 392 - y0
    pad = 24
    rx0, ry0, rx1, ry1 = tx0 - pad, ty0 - pad, tx1 + pad, ty1 + pad
    src_x0, src_x1 = 118, 262
    block_img = Image.fromarray(a[ry0:ry1, src_x0:src_x1].astype(np.uint8), 'RGB')
    tile_w = src_x1 - src_x0
    need = rx1 - rx0
    repaired = a.copy().astype(np.uint8)
    x = 0
    flip = False
    while x < need:
        tile = block_img.transpose(Image.FLIP_LEFT_RIGHT) if flip else block_img
        seg_w = min(tile_w, need - x)
        repaired[ry0:ry1, rx0 + x:rx0 + x + seg_w] = np.asarray(tile)[:, :seg_w]
        x += tile_w
        flip = not flip
    orig = a.astype(float)
    rep = repaired.astype(float)
    blend = 10
    for i in range(blend):
        alpha = (i + 1) / (blend + 1)
        for xcol in (rx0 + i, rx1 - 1 - i):
            rep[:, xcol] = orig[:, xcol] * (1 - alpha) + rep[:, xcol] * alpha
        for yrow in (ry0 + i, ry1 - 1 - i):
            rep[yrow, rx0:rx1] = orig[yrow, rx0:rx1] * (1 - alpha) + rep[yrow, rx0:rx1] * alpha
    repaired = np.clip(rep, 0, 255).astype(np.uint8)
    fg[ry0:ry1, rx0:rx1] = True

    rgba = np.dstack([repaired, (fg * 255).astype(np.uint8)])
    return Image.fromarray(rgba, 'RGBA').resize((442, 121), Image.LANCZOS)


# ---------------------------------------------------------------------------
# 程序化圆角切图（4x 超采样后缩回，保证边缘干净）
# ---------------------------------------------------------------------------
def draw_round_rect(width: int, height: int, radius: float, fill: tuple[int, int, int],
                    ss: int = 4) -> Image.Image:
    big_w, big_h = width * ss, height * ss
    img = Image.new('RGBA', (big_w, big_h), (0, 0, 0, 0))
    ImageDraw.Draw(img).rounded_rectangle(
        (0, 0, big_w - 1, big_h - 1), radius=radius * ss, fill=fill + (255,))
    return img.resize((width, height), Image.LANCZOS)


def build_card() -> Image.Image:
    size = 66
    ss = 4
    big = size * ss
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    radius = 18 * ss
    draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=radius,
                           fill=COLORS['card_fill'] + (255,), outline=COLORS['card_border'] + (255,),
                           width=3 * ss)
    inset = int(4.5 * ss)
    draw.rounded_rectangle((inset, inset, big - 1 - inset, big - 1 - inset),
                           radius=max(0, radius - inset), outline=COLORS['card_bevel'] + (255,),
                           width=max(1, int(1.2 * ss)))
    return img.resize((size, size), Image.LANCZOS)


def build_lock() -> Image.Image:
    # 44×54（2x 图，按 22×27 展示）
    w, h, ss = 44, 54, 4
    img = Image.new('RGBA', (w * ss, h * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    outline = COLORS['lock_outline'] + (255,)
    fill = COLORS['lock_fill'] + (255,)
    # 锁梁
    draw.rounded_rectangle((10 * ss, 2 * ss, 34 * ss, 30 * ss), radius=12 * ss, fill=outline)
    draw.rounded_rectangle((15 * ss, 7 * ss, 29 * ss, 30 * ss), radius=7 * ss, fill=(0, 0, 0, 0))
    # 锁体
    draw.rounded_rectangle((3 * ss, 20 * ss, 41 * ss, 52 * ss), radius=7 * ss, fill=outline)
    draw.rounded_rectangle((7 * ss, 24 * ss, 37 * ss, 48 * ss), radius=4 * ss, fill=fill)
    # 锁体底部暗面
    draw.rounded_rectangle((7 * ss, 39 * ss, 37 * ss, 48 * ss), radius=4 * ss,
                           fill=COLORS['lock_fill_dark'] + (255,))
    draw.rectangle((7 * ss, 39 * ss, 37 * ss, 43 * ss), fill=fill)
    # 锁孔
    draw.ellipse((18 * ss, 29 * ss, 26 * ss, 37 * ss), fill=outline)
    draw.rectangle((20.5 * ss, 34 * ss, 23.5 * ss, 42 * ss), fill=outline)
    return img.resize((w, h), Image.LANCZOS)


def write_folder() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    folder_meta = OUT_DIR + '.meta'
    with open(folder_meta, 'w', encoding='utf8') as handle:
        json.dump({
            'ver': '1.2.0', 'importer': 'directory', 'imported': True,
            'uuid': uuid_of('dir'), 'files': [], 'subMetas': {}, 'userData': {},
        }, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    pac_path = os.path.join(OUT_DIR, 'auto-atlas.pac')
    with open(pac_path, 'w', encoding='utf8') as handle:
        json.dump({'__type__': 'cc.SpriteAtlas'}, handle, ensure_ascii=False, indent=4)
        handle.write('\n')
    with open(pac_path + '.meta', 'w', encoding='utf8') as handle:
        json.dump({
            'ver': '1.0.8', 'importer': 'auto-atlas', 'imported': True,
            'uuid': uuid_of('atlas'), 'files': ['.json'], 'subMetas': {},
            'userData': {
                'maxWidth': 1024, 'maxHeight': 1024, 'padding': 2, 'allowRotation': True,
                'forceSquared': False, 'powerOfTwo': False, 'algorithm': 'MaxRects',
                'format': 'png', 'quality': 80, 'contourBleed': True, 'paddingBleed': True,
                'filterUnused': True, 'removeTextureInBundle': True, 'removeImageInBundle': True,
                'removeSpriteAtlasInBundle': True, 'compressSettings': {},
                'textureSetting': {
                    'wrapModeS': 'repeat', 'wrapModeT': 'repeat', 'minfilter': 'linear',
                    'magfilter': 'linear', 'mipfilter': 'none', 'anisotropy': 0,
                },
            },
        }, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def main() -> None:
    im = Image.open(SRC).convert('RGB')
    write_folder()

    save_asset('qb_panel', build_panel(im), (110, 52, 58, 58))
    save_asset('qb_title_plank', build_plank(im))
    save_asset('qb_desc', build_desc(im), (24, 24, 24, 24))
    save_asset('qb_card', build_card(), (22, 22, 22, 22))

    for rarity, band_key, pill_key, badge_key, track_key, fill_key in (
        ('purple', 'band_purple', 'pill_purple', 'badge_purple', 'track_purple', 'fill_purple'),
        ('gold', 'band_gold', 'pill_gold', 'badge_gold', 'track_gold', 'fill_gold'),
    ):
        save_asset(f'qb_band_{rarity}', draw_round_rect(48, 40, 10, COLORS[band_key]), (12, 12, 12, 12))
        save_asset(f'qb_pill_{rarity}', draw_round_rect(56, 36, 18, COLORS[pill_key]), (17, 17, 18, 18))
        save_asset(f'qb_badge_{rarity}', draw_round_rect(110, 70, 14, COLORS[badge_key]))
        save_asset(f'qb_progress_track_{rarity}', draw_round_rect(16, 8, 4, COLORS[track_key]), (0, 0, 4, 4))
        save_asset(f'qb_progress_fill_{rarity}', draw_round_rect(16, 8, 4, COLORS[fill_key]), (0, 0, 4, 4))

    save_asset('qb_divider', draw_round_rect(8, 2, 1, COLORS['divider']))
    save_asset('qb_lock', build_lock())

    print('generated assets in', os.path.relpath(OUT_DIR, ROOT))


if __name__ == '__main__':
    main()