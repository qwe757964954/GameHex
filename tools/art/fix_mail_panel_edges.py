#!/usr/bin/env python
"""修复 main-pages/image/mail 两张面板切图「四角透明被米色底烤实」导致的缺角观感。

背景（2026-12-24 复查）：
  · bg_letter_paper.png（530×254，九宫格 border=60）与 banner_mail_inbox.png（540×236）
    两个 PNG 的 alpha 全为 255：圆角外侧本应透明的区域被米色底 (≈237,220,199) 填实，
    放在深色底/编辑器预览里四角像被斜切一块（用户反馈「边角倒角处多切了」）。
  · 其余 18 张 mail 切图 alpha 正常，不在本次范围内。
  · 两张图的边框外沿还带 1px 烤底 AA（顶行/左列/右列及圆角过渡像素），直接抠纯色底会留浅色毛边。

处理规则（PNG 尺寸、meta 的 border/trim/pivot 均不变）：
  1. 从四角低容差泛洪得到米色底区域，再以 dist>=60 实心像素按行/列拟合每角椭圆 (rx, ry)；
     用 8×8 超采样重绘四角圆角覆盖率，得到平滑抗锯齿轮廓，避免二值掩码阶梯。
  2. 泛洪底色里被几何轮廓判为内部的缺口（如 bg_letter_paper 顶部装饰缺口）保持透明。
  3. 轮廓外侧 + 半透明边缘像素的 RGB 用最近邻不透明内圈前景色外扩填充（预乘/双线性采样不泛白）。
  4. 直边最外 1px 若为米色底与内侧边框色的混合（投影覆盖率 0.05~0.93 且残差≤14），
     改为去污染后的边框色 + 对应 alpha，去掉顶部/左侧浅色边线。
"""
import argparse
import os
import shutil
import sys
from collections import deque

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, "assets", "bundles", "main-pages", "image", "mail")

NAMES = ("bg_letter_paper.png", "banner_mail_inbox.png")

BG_TOL = 22        # 米色底泛洪容差（max-channel 距离）
SOLID_TH = 60      # 实心边框/画面阈值，用于拟合圆角椭圆
SS = 8             # 圆角覆盖率超采样倍数
GROW = 0.0         # 拟合椭圆外扩（px）
BLEND_RESIDUAL = 14.0


def flood_exterior_bg(rgb, bg_tol=BG_TOL):
    """从画布边界泛洪低容差米色底；返回 (bg_mask, B, dist)。"""
    h, w = rgb.shape[:2]
    k = 3
    border = np.concatenate([
        rgb[:k, :k].reshape(-1, 3), rgb[:k, -k:].reshape(-1, 3),
        rgb[-k:, :k].reshape(-1, 3), rgb[-k:, -k:].reshape(-1, 3),
    ])
    B = np.median(border, axis=0)
    dist = np.abs(rgb - B).max(axis=2)
    bg = np.zeros((h, w), bool)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if dist[y, x] <= bg_tol and not bg[y, x]:
                bg[y, x] = True
                dq.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if dist[y, x] <= bg_tol and not bg[y, x]:
                bg[y, x] = True
                dq.append((y, x))
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and dist[ny, nx] <= bg_tol:
                bg[ny, nx] = True
                dq.append((ny, nx))
    return bg, B, dist


def erode(mask, n=1):
    m = mask.copy()
    for _ in range(n):
        e = m.copy()
        e[1:, :] &= m[:-1, :]
        e[:-1, :] &= m[1:, :]
        e[:, 1:] &= m[:, :-1]
        e[:, :-1] &= m[:, 1:]
        e[1:, 1:] &= m[:-1, :-1]
        e[1:, :-1] &= m[:-1, 1:]
        e[:-1, 1:] &= m[1:, :-1]
        e[:-1, :-1] &= m[1:, 1:]
        e[0, :] = False
        e[-1, :] = False
        e[:, 0] = False
        e[:, -1] = False
        m = e
    return m


def nearest_fill(src_mask, colors):
    """多源 BFS：把 src_mask 的颜色最近邻外扩到全画布。"""
    h, w = src_mask.shape
    seen = src_mask.copy()
    out = colors.copy()
    dq = deque(zip(*np.where(src_mask)))
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx]:
                seen[ny, nx] = True
                out[ny, nx] = out[y, x]
                dq.append((ny, nx))
    return out


def fit_corner_radius(solid, corner, max_span=26):
    """按行取角部首个实心像素，网格拟合椭圆 (rx, ry)（椭圆与画布两边相切）。"""
    h, w = solid.shape
    pts = []
    for y in range(max_span):
        yy = y if corner in ("TL", "TR") else h - 1 - y
        row = solid[yy, :max_span + 16] if corner in ("TL", "BL") else solid[yy, ::-1][:max_span + 16]
        nz = np.where(row)[0]
        if len(nz) and nz[0] > 0:
            pts.append((nz[0] - 0.5, y + 0.5))
    pts = np.array(pts)
    us, vs = pts[:, 0], pts[:, 1]
    best = None
    for rx in np.arange(7, 30.01, 0.25):
        for ry in np.arange(7, 30.01, 0.25):
            r = np.sqrt((us / rx - 1) ** 2 + (vs / ry - 1) ** 2)
            err = float(np.mean(np.abs(r - 1)))
            if best is None or err < best[0]:
                best = (err, float(rx), float(ry))
    return best[1], best[2], best[0], len(pts)


def geometric_alpha(h, w, radii, ss=SS, grow=GROW):
    """8×8 超采样圆角矩形覆盖率。radii: {corner: (rx, ry)}。"""
    mask = np.zeros((h, w), np.float64)
    rx_tl, ry_tl = radii["TL"][0] + grow, radii["TL"][1] + grow
    rx_tr, ry_tr = radii["TR"][0] + grow, radii["TR"][1] + grow
    rx_bl, ry_bl = radii["BL"][0] + grow, radii["BL"][1] + grow
    rx_br, ry_br = radii["BR"][0] + grow, radii["BR"][1] + grow
    SX = np.arange(w)[:, None] + (np.arange(ss)[None, :] + 0.5) / ss
    SY = np.arange(h)[:, None] + (np.arange(ss)[None, :] + 0.5) / ss
    for y in range(h):
        sx3 = SX[:, :, None]
        sy3 = SY[y][None, None, :]
        inside = np.ones((w, ss, ss), bool)
        m = (sx3 < rx_tl) & (sy3 < ry_tl)
        inside &= ~m | (((sx3 - rx_tl) / rx_tl) ** 2 + ((sy3 - ry_tl) / ry_tl) ** 2 <= 1.0)
        u = w - sx3
        m = (u < rx_tr) & (sy3 < ry_tr)
        inside &= ~m | (((u - rx_tr) / rx_tr) ** 2 + ((sy3 - ry_tr) / ry_tr) ** 2 <= 1.0)
        v = h - sy3
        m = (sx3 < rx_bl) & (v < ry_bl)
        inside &= ~m | (((sx3 - rx_bl) / rx_bl) ** 2 + ((v - ry_bl) / ry_bl) ** 2 <= 1.0)
        m = (u < rx_br) & (v < ry_br)
        inside &= ~m | (((u - rx_br) / rx_br) ** 2 + ((v - ry_br) / ry_br) ** 2 <= 1.0)
        mask[y] = inside.mean(axis=(1, 2))
    return mask


def fix_panel(im):
    arr = np.array(im.convert("RGBA")).astype(np.float64)
    rgb = arr[:, :, :3]
    h, w = rgb.shape[:2]
    bg, B, dist = flood_exterior_bg(rgb)
    solid = dist >= SOLID_TH
    radii = {}
    notes = []
    for corner in ("TL", "TR", "BL", "BR"):
        rx, ry, err, n = fit_corner_radius(solid, corner)
        radii[corner] = (rx, ry)
        notes.append(f"{corner}({rx:.1f},{ry:.1f})")
    alpha = geometric_alpha(h, w, radii)
    # 米色底里被几何轮廓判为内部的缺口 -> 保持透明
    notch = bg & (alpha >= 0.999)
    alpha[notch] = 0.0
    # 轮廓边/外部的 RGB：最近不透明内圈颜色外扩，避免直通米白产生浅色毛边
    solid_shape = alpha >= 0.999
    core = erode(solid_shape, 1) & solid
    if core.sum() == 0:
        core = solid_shape & solid
    bleed = nearest_fill(core, rgb)
    out_rgb = rgb.copy()
    replace = alpha < 0.999
    out_rgb[replace] = bleed[replace]
    # 清理几何轮廓内仍贴着透明边的烤底过渡像素
    cur = alpha < 0.999
    for _ in range(2):
        nxt = cur.copy()
        nxt[1:, :] |= cur[:-1, :]
        nxt[:-1, :] |= cur[1:, :]
        nxt[:, 1:] |= cur[:, :-1]
        nxt[:, :-1] |= cur[:, 1:]
        nxt[1:, 1:] |= cur[:-1, :-1]
        nxt[1:, :-1] |= cur[:-1, 1:]
        nxt[:-1, 1:] |= cur[1:, :-1]
        nxt[:-1, :-1] |= cur[1:, 1:]
        cur = nxt
    rim_bad = cur & solid_shape & (~solid)
    out_rgb[rim_bad] = bleed[rim_bad]
    # 画布直边最外 1px：若为米色底与内侧边框色混合，则去污染并补覆盖率 alpha
    rings = [((x, 0), (x, 1)) for x in range(w)]
    rings += [((x, h - 1), (x, h - 2)) for x in range(w)]
    rings += [((0, y), (1, y)) for y in range(h)]
    rings += [((w - 1, y), (w - 2, y)) for y in range(h)]
    rim_adj = 0
    for (x, y), (ix, iy) in rings:
        if alpha[y, x] < 0.999 or not solid[iy, ix]:
            continue
        F = out_rgb[iy, ix] if alpha[iy, ix] >= 0.999 else bleed[iy, ix]
        P = rgb[y, x]
        v = F - B
        den = float(np.dot(v, v))
        if den < 3600.0:
            continue
        a = float(np.dot(P - B, v)) / den
        if not (0.05 < a < 0.93):
            continue
        pred = a * F + (1.0 - a) * B
        if float(np.abs(P - pred).max()) > BLEND_RESIDUAL:
            continue
        alpha[y, x] = a
        out_rgb[y, x] = F
        rim_adj += 1
    out = np.dstack([np.clip(out_rgb, 0, 255), np.clip(alpha * 255, 0, 255)]).round().astype(np.uint8)
    note = "corner=" + ",".join(notes) + f" notch={int(notch.sum())} rim={rim_adj}"
    return Image.fromarray(out, "RGBA"), note


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", default="", help="输入目录（缺省 assets 下 mail；重生成时指向 backup）")
    ap.add_argument("--out-dir", default="", help="输出目录（缺省则原地覆盖 assets 下 PNG）")
    ap.add_argument("--backup-dir", default="", help="原地覆盖前备份原 PNG/meta 的目录")
    ap.add_argument("--only", default="", help="只处理指定文件（逗号分隔，调试用）")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    only = {s.strip() for s in args.only.split(",") if s.strip()}
    src_dir = os.path.join(ROOT, args.src_dir) if args.src_dir else SRC_DIR
    out_dir = os.path.join(ROOT, args.out_dir) if args.out_dir else SRC_DIR
    backup_dir = os.path.join(ROOT, args.backup_dir) if args.backup_dir else ""
    if out_dir != SRC_DIR:
        os.makedirs(out_dir, exist_ok=True)
    if backup_dir and not args.dry_run:
        os.makedirs(backup_dir, exist_ok=True)

    for name in NAMES:
        if only and name not in only:
            continue
        src = os.path.join(src_dir, name)
        if not os.path.exists(src):
            print(f"[skip] 缺文件 {name}")
            continue
        im = Image.open(src).convert("RGBA")
        out, note = fix_panel(im)
        dst = os.path.join(out_dir, name)
        print(f"{name:28s} {im.size[0]}x{im.size[1]} {note}")
        if args.dry_run:
            continue
        if backup_dir and dst == src:
            for ext in ("", ".meta"):
                bsrc = src + ext
                if os.path.exists(bsrc):
                    shutil.copy2(bsrc, os.path.join(backup_dir, name + ext))
        out.save(dst, optimize=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())