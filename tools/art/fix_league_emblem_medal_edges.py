#!/usr/bin/env python
"""修复 main-pages/image/league 里 5 张联盟徽章与 3 张排行奖牌的切图缺陷。

背景（2026-12-24 复查）：
  · league_entry_emblem_01..05 的透明边缘是被白色背景"烤"过的直通色（半透明像素 RGB 远亮于相邻
    不透明描边，且 alpha=0 的背景 RGB 也是米白色，alpha 只有 7/43/212/248 等几档跳变），
    叠在棋盘格/深色底上会有一圈米白/灰白毛边，轮廓也不够平滑。
  · alliance_hall_rank_medal_1/2 的左侧 x=0..5 整列残留一条金色竖边线 + 左上角横线
    （与奖牌主体分离的 292px 碎域），奖牌 3 同样有这条竖边；奖牌 3 的皇冠右上还残留一块
    被画布上边裁断的米色斜条，破坏了皇冠轮廓。

处理规则（保持 prefab 布局与显示尺寸不变；两处 prefab 的 Sprite 均为 CUSTOM）：
  1. 5 张 emblem（91×98 左右）：
     - 颜色去污染：从 alpha>=250 的不透明像素做最近邻多源 BFS，把前景色外扩到所有半透明和
       全透明像素（画布外围也填前景色），避免直通色与引擎双线性采样混入米白底；
     - 1x 轮廓平滑：对 alpha 做 radius=0.8 高斯后按 [0.30, 0.70] 重映射，去掉抠图掩码的 1px 毛刺；
     - 预乘 alpha 后 LANCZOS 放大 2x，得到自然抗锯齿；meta 为 trimType=none，refresh_assets 后
       rawWidth/rawHeight 自动变为 182×196，节点 CUSTOM 尺寸不变。
  2. alliance_hall_rank_medal_1/2/3（73×72）：清掉左侧 x=0..5 与左上角 y=0..2,x=0..11 的残留边框线；
     奖牌 3 另用奖牌 2 的皇冠顶部（y=0..10,x=40..53）按在完整皇冠区域拟合的银→铜 3x3 颜色矩阵
     重着色后补回，去掉右上角被裁断的米色斜条。

用法：
  python tools/art/fix_league_emblem_medal_edges.py --out-dir tmp/league-edge-fix-20261224/out
  python tools/art/fix_league_emblem_medal_edges.py --backup-dir tmp/league-edge-fix-20261224/backup
  python tools/art/fix_league_emblem_medal_edges.py            # 原地覆盖 assets 下切图
"""
import argparse
import os
import shutil
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fix_rally_sprite_antialias as sprite_aa  # noqa: E402  同目录共享预乘放大实现

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, "assets", "bundles", "main-pages", "image", "league")

EMBLEMS = [
    "league_entry_emblem_01_cactus.png",
    "league_entry_emblem_02_sprout.png",
    "league_entry_emblem_03_nut.png",
    "league_entry_emblem_04_sunflower.png",
    "league_entry_emblem_05_mushroom.png",
]
MEDALS = [
    "alliance_hall_rank_medal_1.png",
    "alliance_hall_rank_medal_2.png",
    "alliance_hall_rank_medal_3.png",
]
MEDAL2 = "alliance_hall_rank_medal_2.png"
MEDAL3 = "alliance_hall_rank_medal_3.png"
NAMES = EMBLEMS + MEDALS

# 轮廓平滑参数（1x 源图坐标）：小半径高斯抹掉 1px 毛刺，再做区间重映射保留硬边感。
ALPHA_SIGMA = 0.8
ALPHA_LO = 0.30
ALPHA_HI = 0.70
UPSCALE = 2.0


def bleed_foreground_colors(im):
    """从 alpha>=250 的不透明像素做多源 BFS，把前景色外扩到所有非不透明像素。

    原图半透明边缘和 alpha=0 背景的 RGB 都是白底混色后的米白（如 (220,188,142)），
    直接缩放/采样会在轮廓外形成一圈浅色毛边。用最近的不透明前景色覆盖这些像素的 RGB，
    透明度通道保持不变。
    """
    arr = np.array(im.convert("RGBA")).astype(np.int16)
    h, w = arr.shape[:2]
    alpha = arr[..., 3]
    rgb = arr[..., :3].copy()
    filled = rgb.copy()
    dist = -np.ones((h, w), dtype=np.int32)
    seeds = alpha >= 250
    dist[seeds] = 0
    queue = deque((int(y), int(x)) for y, x in zip(*np.where(seeds)))
    while queue:
        y, x = queue.popleft()
        c = filled[y, x]
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and dist[ny, nx] < 0:
                dist[ny, nx] = dist[y, x] + 1
                filled[ny, nx] = c
                queue.append((ny, nx))
    arr[..., :3] = np.where((alpha < 250)[..., None], filled, rgb)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def smooth_alpha(im, radius=ALPHA_SIGMA, lo=ALPHA_LO, hi=ALPHA_HI):
    """1x 源图上平滑 alpha 轮廓：高斯模糊后按 [lo, hi] 线性重映射到 0..255。"""
    arr = np.array(im.convert("RGBA")).astype(np.float64)
    alpha = arr[..., 3] / 255.0
    blurred = Image.fromarray(np.round(alpha * 255).astype(np.uint8), "L").filter(
        ImageFilter.GaussianBlur(radius)
    )
    b = np.asarray(blurred, dtype=np.float64) / 255.0
    arr[..., 3] = np.round(np.clip((b - lo) / (hi - lo), 0.0, 1.0) * 255.0)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def fix_emblem(im):
    """emblem：去白底污染色 + 平滑 alpha + 预乘 LANCZOS 放大 2x。"""
    decontaminated = bleed_foreground_colors(im)
    smoothed = smooth_alpha(decontaminated)
    return sprite_aa.upscale(smoothed, UPSCALE)


def clear_medal_strip(arr):
    """清掉奖牌左侧整列残留金线（x=0..5）与左上角圆角残线（y=0..2,x=0..11）。"""
    arr[:, :6] = 0
    arr[:3, :12] = 0
    return arr


def repair_medal3_crown(arr3, arr2):
    """用奖牌 2 的完整皇冠顶部修复奖牌 3 右上的米色斜条残留。

    奖牌 2/3 的皇冠轮廓在 y=10..24 同一位置（IoU≈0.96），在未损坏的皇冠区域
    (y=5..25, x=28..55，排除斜条覆盖区 x>=38 & y<11) 拟合银色→铜色 3x3+偏置颜色矩阵，
    再把奖牌 2 的 y=0..10,x=40..53 按矩阵重着色写回奖牌 3。
    """
    a2 = arr2.astype(np.float64)
    a3 = arr3.astype(np.float64)
    ys, xs = np.mgrid[5:26, 28:56]
    mask = (
        (a2[5:26, 28:56, 3] > 240)
        & (a3[5:26, 28:56, 3] > 240)
        & ~((xs >= 38) & (ys < 11))
    )
    src_px = a2[5:26, 28:56, :3][mask]
    dst_px = a3[5:26, 28:56, :3][mask]
    design = np.c_[src_px, np.ones(len(src_px))]
    coef, *_ = np.linalg.lstsq(design, dst_px, rcond=None)

    y0, y1, x0, x1 = 0, 11, 40, 54
    src = a2[y0:y1, x0:x1]
    flat = src[..., :3].reshape(-1, 3)
    recolored = np.clip(np.c_[flat, np.ones(len(flat))] @ coef, 0.0, 255.0)
    a3[y0:y1, x0:x1, :3] = recolored.reshape(src[..., :3].shape)
    a3[y0:y1, x0:x1, 3] = src[..., 3]
    return a3


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", default="", help="输入目录（缺省 assets 下 league；重生成时指向 backup）")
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

    # 先读奖牌 2 供奖牌 3 修复使用（即使 --only 只选了奖牌 3 也能拿到参照）
    medal2_arr = None
    medal2_path = os.path.join(src_dir, MEDAL2)
    if os.path.exists(medal2_path):
        medal2_arr = np.array(Image.open(medal2_path).convert("RGBA"))

    for name in NAMES:
        if only and name not in only:
            continue
        src = os.path.join(src_dir, name)
        if not os.path.exists(src):
            print(f"[skip] 缺文件 {name}")
            continue
        im = Image.open(src).convert("RGBA")
        if name in EMBLEMS:
            out = fix_emblem(im)
            note = f"{im.size[0]}x{im.size[1]} -> {out.size[0]}x{out.size[1]} (2x upscale)"
        else:
            arr = clear_medal_strip(np.array(im).astype(np.float64).copy())
            if name == MEDAL3:
                if medal2_arr is None:
                    raise FileNotFoundError(f"修复奖牌 3 需要参照 {MEDAL2}")
                arr = repair_medal3_crown(arr, medal2_arr)
            out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
            note = f"{im.size[0]}x{im.size[1]} 清残线" + (" + 修复皇冠" if name == MEDAL3 else "")
        dst = os.path.join(out_dir, name)
        print(f"{name:36s} {note}")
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