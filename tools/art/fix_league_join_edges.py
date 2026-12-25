#!/usr/bin/env python3
"""LeagueJoin 切图边缘修复：三张被烤死背景的面板/卡片/输入框改为透明圆角，
并生成对比预览图。
    python tools/art/fix_league_join_edges.py            # 仅输出到 tmp/.../fixed 并生成预览
    python tools/art/fix_league_join_edges.py --apply    # 备份原图后原地覆盖并更新 meta border
"""
from __future__ import annotations

import json
import shutil
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
LEAGUE_DIR = ROOT / "assets" / "bundles" / "main-pages" / "image" / "league"
OUT_DIR = ROOT / "tmp" / "league_join_fix_20261225"
FIXED_DIR = OUT_DIR / "fixed"
BACKUP_DIR = OUT_DIR / "backup"

LIST_FRAME = "league_entry_list_frame.png"
CARD_BASE = "league_entry_card_base.png"
SEARCH_INPUT = "league_entry_search_input.png"


# --------------------------------------------------------------- basic ops ---
def shift(arr, dy, dx, fill):
    out = np.full_like(arr, fill)
    h, w = arr.shape[:2]
    ys_src = slice(max(0, -dy), min(h, h - dy))
    xs_src = slice(max(0, -dx), min(w, w - dx))
    ys_dst = slice(max(0, dy), min(h, h + dy))
    xs_dst = slice(max(0, dx), min(w, w + dx))
    out[ys_dst, xs_dst] = arr[ys_src, xs_src]
    return out


def dilate(mask, n=1):
    out = mask.copy()
    for _ in range(n):
        out = out | shift(out, -1, 0, False) | shift(out, 1, 0, False)
        out = out | shift(out, 0, -1, False) | shift(out, 0, 1, False)
    return out


def erode(mask, n=1):
    out = mask.copy()
    for _ in range(n):
        out = out & shift(out, -1, 0, False) & shift(out, 1, 0, False)
        out = out & shift(out, 0, -1, False) & shift(out, 0, 1, False)
    return out


def propagate_colors(rgb, source, iterations=24):
    """多源 4 邻域外扩，把 source 区域的颜色铺到邻近区域。"""
    known = source.copy()
    cols = rgb.copy()
    for _ in range(iterations):
        changed = False
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            sk = shift(known, dy, dx, False)
            sc = shift(cols, dy, dx, 0)
            new = (~known) & sk
            if new.any():
                cols[new] = sc[new]
                known |= new
                changed = True
        if not changed or known.all():
            break
    return cols, known


def flood_from_border(allowed):
    h, w = allowed.shape
    ext = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if allowed[y, x] and not ext[y, x]:
                ext[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if allowed[y, x] and not ext[y, x]:
                ext[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and not ext[ny, nx] and allowed[ny, nx]:
                ext[ny, nx] = True
                q.append((ny, nx))
    return ext


def matte_boundary(rgb, ext):
    """ext 为外部区域；紧贴外部的 1px subject 环按背景/前景投影求 alpha 并去污。"""
    h, w = ext.shape
    subject = ~ext
    ring = subject & (
        shift(ext, -1, 0, False) | shift(ext, 1, 0, False)
        | shift(ext, 0, -1, False) | shift(ext, 0, 1, False)
    )
    deep = subject & ~ring
    p_rgb = rgb.astype(np.float32)

    e_cols, _ = propagate_colors(p_rgb, ext, 6)
    f_cols, _ = propagate_colors(p_rgb, deep, 8)
    # 环外背景像素也铺上最近的前景颜色，避免双线性采样出现底色晕边
    bleed_rgb, _ = propagate_colors(p_rgb, deep, 40)

    out_rgb = bleed_rgb.copy()
    out_rgb[deep] = p_rgb[deep]

    alpha = np.zeros((h, w), dtype=np.float32)
    alpha[deep] = 1.0

    ys, xs = np.where(ring)
    for y, x in zip(ys, xs):
        p = p_rgb[y, x]
        e = e_cols[y, x]
        f = f_cols[y, x]
        v = f - e
        d2 = float(np.dot(v, v))
        if d2 < 900.0:
            # 前景/背景色差过小（例如深棕描边贴在泥地上），按更接近哪边判定
            a = 1.0 if float(np.linalg.norm(p - f)) <= float(np.linalg.norm(p - e)) else 0.0
        else:
            a = float(np.dot(p - e, v) / d2)
            a = 0.0 if a < 0.0 else (1.0 if a > 1.0 else a)
        alpha[y, x] = a
        out_rgb[y, x] = f

    # 不在 ring/deep 的区域（例如被包围的小块）保持不透明原色
    other = ~(ring | deep | ext)
    if other.any():
        out_rgb[other] = p_rgb[other]
        alpha[other] = 1.0

    out = np.dstack([
        np.clip(np.rint(out_rgb), 0, 255).astype(np.uint8),
        np.clip(np.rint(alpha * 255.0), 0, 255).astype(np.uint8),
    ])
    return out, ring, deep, ext


# --------------------------------------------------------------- per-image ---
def fix_card_base(rgb, h, w):
    band = (255 - rgb.astype(np.int32)).max(axis=2)
    ext = flood_from_border(band <= 26)
    return matte_boundary(rgb, ext)


def fix_search_input(rgb, h, w):
    bg = np.array([60, 77, 92], dtype=np.int32)
    dist = np.abs(rgb.astype(np.int32) - bg).max(axis=2)
    ext = flood_from_border(dist <= 17)
    return matte_boundary(rgb, ext)


def inside_rounded_rect(X, Y, box, radii):
    """box=(x0,y0,x1,y1) 像素坐标边界，radii=(tl,tr,bl,br) 四角圆角半径。"""
    x0, y0, x1, y1 = box
    rtl, rtr, rbl, rbr = radii
    inside = (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1)
    if rtl > 0:
        m = inside & (X < x0 + rtl) & (Y < y0 + rtl)
        inside &= ~m | ((X - (x0 + rtl)) ** 2 + (Y - (y0 + rtl)) ** 2 <= rtl * rtl)
    if rtr > 0:
        m = inside & (X > x1 - rtr) & (Y < y0 + rtr)
        inside &= ~m | ((X - (x1 - rtr)) ** 2 + (Y - (y0 + rtr)) ** 2 <= rtr * rtr)
    if rbl > 0:
        m = inside & (X < x0 + rbl) & (Y > y1 - rbl)
        inside &= ~m | ((X - (x0 + rbl)) ** 2 + (Y - (y1 - rbl)) ** 2 <= rbl * rbl)
    if rbr > 0:
        m = inside & (X > x1 - rbr) & (Y > y1 - rbr)
        inside &= ~m | ((X - (x1 - rbr)) ** 2 + (Y - (y1 - rbr)) ** 2 <= rbr * rbr)
    return inside


def raster_shapes(w, h, shapes):
    ys = np.arange(h, dtype=np.float32) + 0.5
    xs = np.arange(w, dtype=np.float32) + 0.5
    X, Y = xs[None, :], ys[:, None]
    mask = np.zeros((h, w), dtype=bool)
    for box, radii in shapes:
        mask |= inside_rounded_rect(X, Y, box, radii)
    return mask


def coverage_supersampled(w, h, shapes, ss=4):
    """解析圆角矩形并集，ss×ss 超采样覆盖率。"""
    ys = np.arange(h, dtype=np.float32)
    xs = np.arange(w, dtype=np.float32)
    acc = np.zeros((h, w), dtype=np.float32)
    for sy in range(ss):
        Y = (ys + (sy + 0.5) / ss)[:, None]
        for sx in range(ss):
            X = (xs + (sx + 0.5) / ss)[None, :]
            inside = np.zeros((h, w), dtype=bool)
            for box, radii in shapes:
                inside |= inside_rounded_rect(X, Y, box, radii)
            acc += inside.astype(np.float32)
    return acc / float(ss * ss)


def extract_sprite(rgb, cov, erode_px=1, bleed_iters=12):
    """按覆盖率输出透明 Sprite：内部保留原像素，1px 环与外部用最近内部颜色外扩去污。"""
    solid = cov >= 0.999
    core = erode(solid, erode_px)
    cols, _ = propagate_colors(rgb, core, bleed_iters)
    out_rgb = np.where(core[..., None], rgb, cols)
    alpha = np.clip(np.rint(cov * 255.0), 0, 255).astype(np.uint8)
    return np.dstack([out_rgb.astype(np.uint8), alpha])


# --------------------------------------------------------------- per-image ---
def fix_card_base(rgb, h, w):
    # 顶部 1px 是原图烤死的白底高光噪点，上边界收 1.5px 由内部描边色外扩覆盖
    shapes = [((1.4, 1.5, 555.8, 118.9), (12.5, 16.5, 16.0, 16.0))]
    cov = coverage_supersampled(w, h, shapes, ss=4)
    return extract_sprite(rgb, cov, erode_px=1)


def fix_search_input(rgb, h, w):
    shapes = [((0.6, 2.6, 477.4, 48.0), (10.5, 10.5, 10.5, 10.5))]
    cov = coverage_supersampled(w, h, shapes, ss=4)
    return extract_sprite(rgb, cov, erode_px=1)


def fix_list_frame(rgb, h, w):
    # 主体轮廓：中段框体 + 顶/底横梁 + 四角金饰；顶部与金饰之间留出真实凹口，
    # 避免把原图烤死的草地/泥地噪点包进主体。
    shapes = [
        ((5.0, 52.0, 722.0, 810.0), (0.0, 0.0, 0.0, 0.0)),
        ((62.0, 0.0, 668.0, 54.0), (0.0, 0.0, 0.0, 0.0)),
        ((54.0, 0.0, 62.0, 54.0), (0.0, 0.0, 0.0, 0.0)),
        ((666.0, 0.0, 675.0, 54.0), (0.0, 0.0, 0.0, 0.0)),
        ((50.0, 806.0, 678.0, 857.8), (0.0, 0.0, 0.0, 0.0)),
        ((1.6, 2.8, 54.5, 56.5), (18.5, 0.0, 0.0, 0.0)),
        ((673.0, 2.8, 724.8, 56.5), (0.0, 22.0, 0.0, 0.0)),
        ((1.6, 802.0, 54.5, 857.8), (0.0, 0.0, 14.0, 0.0)),
        ((672.0, 802.0, 724.8, 857.8), (0.0, 0.0, 0.0, 15.0)),
    ]
    cov = coverage_supersampled(w, h, shapes, ss=4)
    out = extract_sprite(rgb, cov, erode_px=1)
    # 金饰与上横梁之间的凹口直接用同排上横梁像素补齐，让上横梁看起来自然延伸到金饰后方
    for x0, x1, src_x in ((54, 62, 70), (666, 673, 660)):
        out[0:54, x0:x1, :3] = rgb[0:54, src_x:src_x + 1, :3]
    return out


FIXERS = {
    LIST_FRAME: fix_list_frame,
    CARD_BASE: fix_card_base,
    SEARCH_INPUT: fix_search_input,
}


# ---------------------------------------------------------------- previews ---
def checker(w, h, size=8, c1=150, c2=185):
    yy, xx = np.mgrid[0:h, 0:w]
    m = ((xx // size + yy // size) % 2).astype(np.uint8)
    arr = np.where(m[..., None] == 0, c1, c2).astype(np.uint8)
    return Image.fromarray(np.dstack([arr, arr, arr, np.full((h, w), 255, np.uint8)]), "RGBA")


def overlay(img, bg):
    return Image.alpha_composite(bg.convert("RGBA"), img.convert("RGBA")).convert("RGB")


def corner_patch(img, corner, size=90, zoom=4, bg=None):
    w, h = img.size
    if corner == "TL":
        box = (0, 0, min(size, w), min(size, h))
    elif corner == "TR":
        box = (max(0, w - size), 0, w, min(size, h))
    elif corner == "BL":
        box = (0, max(0, h - size), min(size, w), h)
    else:
        box = (max(0, w - size), max(0, h - size), w, h)
    patch = img.crop(box)
    if bg is not None:
        patch = overlay(patch, bg.crop(box))
    return patch.resize((patch.width * zoom, patch.height * zoom), Image.NEAREST)


def make_preview(name, orig_img, fixed_img, bg_color):
    fixed_img = fixed_img.convert("RGBA")
    w, h = fixed_img.size
    chk = checker(w, h, 8)
    orig_on_bg = overlay(orig_img.convert("RGBA"), Image.new("RGBA", (w, h), bg_color + (255,)))
    fixed_on_chk = overlay(fixed_img, chk)
    fixed_on_dark = overlay(fixed_img, Image.new("RGBA", (w, h), (24, 30, 40, 255)))
    gap = 6
    top = Image.new("RGB", (w * 2 + gap, h), (255, 0, 255))
    top.paste(orig_on_bg, (0, 0))
    top.paste(fixed_on_chk, (w + gap, 0))
    rows = []
    for corner in ("TL", "TR", "BL", "BR"):
        before = corner_patch(orig_img.convert("RGBA"), corner, size=80, bg=Image.new("RGBA", (w, h), bg_color + (255,)))
        after_chk = corner_patch(fixed_img, corner, size=80, bg=chk)
        after_dark = corner_patch(fixed_img, corner, size=80, bg=Image.new("RGBA", (w, h), (24, 30, 40, 255)))
        row = Image.new("RGB", (before.width * 3 + gap * 2, before.height), (255, 0, 255))
        row.paste(before, (0, 0))
        row.paste(after_chk, (before.width + gap, 0))
        row.paste(after_dark, ((before.width + gap) * 2, 0))
        rows.append(row)
    sheet = Image.new("RGB", (top.width, top.height + sum(r.height for r in rows) + gap * 5), (20, 22, 28))
    sheet.paste(top, (0, 0))
    y = top.height + gap
    for row in rows:
        sheet.paste(row, (0, y))
        y += row.height + gap
    out = OUT_DIR / f"preview_{Path(name).stem}.png"
    sheet.save(out)
    return out


def main():
    apply = "--apply" in sys.argv
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    FIXED_DIR.mkdir(parents=True, exist_ok=True)
    bg_map = {
        LIST_FRAME: (34, 45, 57),
        CARD_BASE: (255, 255, 255),
        SEARCH_INPUT: (60, 77, 92),
    }
    for name, fixer in FIXERS.items():
        src = LEAGUE_DIR / name
        img = Image.open(src).convert("RGB")
        w, h = img.size
        rgb = np.array(img)
        out = fixer(rgb, h, w)
        fixed = Image.fromarray(out, "RGBA")
        fixed.save(FIXED_DIR / name)
        pv = make_preview(name, img, fixed, bg_map[name])
        print(f"{name}: {w}x{h} -> {fixed.size}, preview {pv}")
        if apply:
            meta_src = LEAGUE_DIR / f"{name}.meta"
            BACKUP_DIR.mkdir(parents=True, exist_ok=True)
            if not (BACKUP_DIR / name).exists():
                shutil.copy2(src, BACKUP_DIR / name)
                shutil.copy2(meta_src, BACKUP_DIR / f"{name}.meta")
            shutil.copy2(FIXED_DIR / name, src)
            if name == LIST_FRAME:
                meta = json.loads(meta_src.read_text(encoding="utf-8"))
                for sub in meta.get("subMetas", {}).values():
                    if sub.get("importer") == "sprite-frame":
                        ud = sub["userData"]
                        ud["borderTop"] = 97
                        ud["borderBottom"] = 120
                        ud["borderLeft"] = 54
                        ud["borderRight"] = 54
                meta_src.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print("  applied ->", src)


if __name__ == "__main__":
    main()