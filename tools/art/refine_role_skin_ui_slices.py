# -*- coding: utf-8 -*-
"""按效果图重制「主角皮肤」按钮、左右箭头与勾选图标切图（输出到 `tools/art/sources/role_skin/`）。

生成：
  · `buttons/btn_green_base.png`  从 `mockup.jpeg` 高分辨率绿色按钮抠出底板，抹掉烘焙的勾选/文字后缩到 256×74
  · `buttons/btn_yellow_base.png` 同结构底板按金色渐变映射（供「使用 / 恢复默认 / 未解锁 / 重试」）
  · `buttons/btn_arrow_left.png` / `btn_arrow_right.png` 圆头半透明白边折角箭头（44×64）
  · `icons/icon_check.png` 圆角亮绿勾选图标（44×44，深绿描边）

之后运行 `python tools/art/import_role_skin_slices.py` 导入 `assets/`。
依赖：Pillow + numpy（可使用 `D:\\City1001\\tools\\lanhu-mcp\\venv\\Scripts\\python.exe`）。
"""
from __future__ import annotations

import math
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, 'tools', 'art', 'sources', 'role_skin')
MOCKUP = os.path.join(SRC_DIR, 'mockup.jpeg')

BUTTON_SIZE = (256, 74)
ARROW_SIZE = (44, 64)
CHECK_SIZE = (44, 44)

GOLD_STOPS = [
    (0.00, (18, 16, 24)),
    (0.10, (30, 26, 18)),
    (0.20, (56, 42, 18)),
    (0.30, (112, 76, 18)),
    (0.40, (178, 124, 24)),
    (0.48, (220, 162, 32)),
    (0.54, (250, 194, 42)),
    (0.648, (255, 226, 86)),
    (0.76, (255, 230, 108)),
    (0.85, (255, 238, 128)),
    (1.00, (255, 248, 172)),
]


def resize_rgba_premultiplied(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    arr = np.asarray(image.convert('RGBA')).astype(np.float32)
    alpha = arr[:, :, 3:4] / 255.0
    premul = arr[:, :, :3] * alpha
    channels = []
    for idx in range(3):
        ch = Image.fromarray(premul[:, :, idx], mode='F').resize(size, Image.LANCZOS)
        channels.append(np.asarray(ch))
    alpha_img = Image.fromarray(arr[:, :, 3], mode='F').resize(size, Image.LANCZOS)
    out_alpha = np.clip(np.asarray(alpha_img), 0.0, 255.0)
    out = np.zeros((size[1], size[0], 4), dtype=np.float32)
    safe = np.maximum(out_alpha / 255.0, 1e-4)
    for idx in range(3):
        out[:, :, idx] = np.clip(channels[idx] / safe, 0.0, 255.0)
    out[:, :, 3] = out_alpha
    return Image.fromarray(np.round(out).astype(np.uint8), 'RGBA')


def largest_component(mask: np.ndarray) -> np.ndarray:
    height, width = mask.shape
    visited = np.zeros_like(mask)
    best: list[tuple[int, int]] = []
    for y in range(height):
        for x in range(width):
            if not mask[y, x] or visited[y, x]:
                continue
            queue = deque([(y, x)])
            visited[y, x] = True
            comp: list[tuple[int, int]] = []
            while queue:
                cy, cx = queue.popleft()
                comp.append((cy, cx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < height and 0 <= nx < width and mask[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            queue.append((ny, nx))
            if len(comp) > len(best):
                best = comp
    out = np.zeros_like(mask)
    for y, x in best:
        out[y, x] = True
    return out


def fill_holes(mask: np.ndarray) -> np.ndarray:
    height, width = mask.shape
    inv = ~mask
    outside = np.zeros_like(inv)
    queue: deque[tuple[int, int]] = deque()

    def seed(y: int, x: int) -> None:
        if inv[y, x] and not outside[y, x]:
            outside[y, x] = True
            queue.append((y, x))

    for x in range(width):
        seed(0, x)
        seed(height - 1, x)
    for y in range(height):
        seed(y, 0)
        seed(y, width - 1)
    while queue:
        cy, cx = queue.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < height and 0 <= nx < width and inv[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True
                queue.append((ny, nx))
    return ~outside


def bbox_of(mask: np.ndarray) -> tuple[int, int, int, int] | None:
    ys, xs = np.where(mask)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def build_green_button() -> Image.Image:
    mock = Image.open(MOCKUP).convert('RGB')
    box = (420, 1370, 960, 1590)
    crop = np.asarray(mock.crop(box)).astype(np.int32)
    r, g, b = crop[:, :, 0], crop[:, :, 1], crop[:, :, 2]
    green = (g > r + 8) & (g > b + 18) & (g > 35)
    shape = fill_holes(largest_component(green))
    bounds = bbox_of(shape)
    assert bounds is not None
    x0, y0, x1, y1 = bounds
    rgb = crop[y0:y1 + 1, x0:x1 + 1].copy()
    alpha = shape[y0:y1 + 1, x0:x1 + 1]
    height, width = alpha.shape

    sr, sg, sb = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    white = (sr > 215) & (sg > 215) & (sb > 200)
    lime = (sr > 135) & (sg > 205) & (sb < 150) & (sr - sb > 45)
    roi = np.zeros_like(alpha)
    roi[16:height - 16, 60:width - 60] = True
    glyph = (white | lime) & roi
    glyph_box = bbox_of(glyph)
    assert glyph_box is not None
    gx0, gy0, gx1, gy1 = glyph_box
    pad = 14
    rx0, ry0 = max(8, gx0 - pad), max(12, gy0 - pad)
    rx1, ry1 = min(width - 9, gx1 + pad), min(height - 13, gy1 + pad)

    for y in range(ry0, ry1 + 1):
        left = rgb[y, max(0, rx0 - 14):max(1, rx0 - 2)].mean(axis=0)
        right = rgb[y, min(width - 1, rx1 + 3):min(width, rx1 + 15)].mean(axis=0)
        row = rgb[y]
        span = max(1, rx1 - rx0)
        for x in range(rx0, rx1 + 1):
            t = (x - rx0) / span
            row[x] = np.round(left * (1.0 - t) + right * t).astype(np.int32)

    rgba = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), (alpha * 255).astype(np.uint8)])
    cutout = Image.fromarray(rgba, 'RGBA')
    return resize_rgba_premultiplied(cutout, BUTTON_SIZE)


def recolor_gold(green: Image.Image) -> Image.Image:
    arr = np.asarray(green.convert('RGBA')).astype(np.float32)
    rgb = arr[:, :, :3]
    lum = (0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]) / 255.0
    positions = np.array([stop[0] for stop in GOLD_STOPS], dtype=np.float32)
    colors = np.array([stop[1] for stop in GOLD_STOPS], dtype=np.float32)
    out = np.zeros_like(rgb)
    for channel in range(3):
        out[:, :, channel] = np.interp(lum, positions, colors[:, channel])
    result = np.dstack([np.clip(out, 0, 255).astype(np.uint8), arr[:, :, 3].astype(np.uint8)])
    return Image.fromarray(result, 'RGBA')


def draw_round_polyline(draw: ImageDraw.ImageDraw, points: list[tuple[float, float]], width: float, fill) -> None:
    draw.line(points, fill=fill, width=int(round(width)), joint='curve')
    radius = width / 2.0
    for px, py in points:
        draw.ellipse((px - radius, py - radius, px + radius, py + radius), fill=fill)


def build_arrow(direction: int) -> Image.Image:
    scale = 4
    width, height = ARROW_SIZE[0] * scale, ARROW_SIZE[1] * scale
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    if direction < 0:
        pts = [(33.0, 9.5), (11.0, 32.0), (33.0, 54.5)]
    else:
        pts = [(11.0, 9.5), (33.0, 32.0), (11.0, 54.5)]
    pts = [(x * scale, y * scale) for x, y in pts]

    shadow = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw_round_polyline(ImageDraw.Draw(shadow), [(x + 1.5 * scale, y + 2.0 * scale) for x, y in pts], 13.0 * scale, (8, 12, 18, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(2.2 * scale))
    canvas.alpha_composite(shadow)

    border = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw_round_polyline(ImageDraw.Draw(border), pts, 14.0 * scale, (255, 255, 250, 246))
    canvas.alpha_composite(border)

    body = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw_round_polyline(ImageDraw.Draw(body), pts, 10.0 * scale, (236, 238, 233, 202))
    canvas.alpha_composite(body)
    return resize_rgba_premultiplied(canvas, ARROW_SIZE)


def build_check() -> Image.Image:
    scale = 4
    width, height = CHECK_SIZE[0] * scale, CHECK_SIZE[1] * scale
    pts = [(7.5 * scale, 22.0 * scale), (17.0 * scale, 31.5 * scale), (36.5 * scale, 10.0 * scale)]

    outline = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw_round_polyline(ImageDraw.Draw(outline), pts, 12.6 * scale, (25, 72, 18, 255))

    mask = Image.new('L', (width, height), 0)
    draw_round_polyline(ImageDraw.Draw(mask), pts, 6.8 * scale, 255)
    mask_arr = np.asarray(mask).astype(np.float32) / 255.0
    top = np.array([188, 240, 116], dtype=np.float32)
    bottom = np.array([116, 212, 62], dtype=np.float32)
    gradient = np.zeros((height, width, 3), dtype=np.float32)
    for y in range(height):
        t = y / max(1, height - 1)
        gradient[y, :, :] = top * (1.0 - t) + bottom * t
    fill = np.dstack([
        np.clip(gradient, 0, 255).astype(np.uint8),
        np.round(mask_arr * 255).astype(np.uint8),
    ])
    outline.alpha_composite(Image.fromarray(fill, 'RGBA'))

    if width % 2 == 0:
        pass
    out = resize_rgba_premultiplied(outline, CHECK_SIZE)
    return out


def main() -> None:
    green = build_green_button()
    yellow = recolor_gold(green)
    outputs = {
        os.path.join('buttons', 'btn_green_base.png'): green,
        os.path.join('buttons', 'btn_yellow_base.png'): yellow,
        os.path.join('buttons', 'btn_arrow_left.png'): build_arrow(-1),
        os.path.join('buttons', 'btn_arrow_right.png'): build_arrow(1),
        os.path.join('icons', 'icon_check.png'): build_check(),
    }
    for rel, image in outputs.items():
        path = os.path.join(SRC_DIR, rel)
        image.save(path)
        print('written', rel, image.size)


if __name__ == '__main__':
    main()