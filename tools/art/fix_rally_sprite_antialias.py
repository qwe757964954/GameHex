#!/usr/bin/env python
"""修复 bigmap/image/rally 切图边缘锯齿/发虚（v3）。

背景（2026-12-24 实测）：
  · 该目录 58 张切图里 13 张轮廓是硬边（alpha 0→255 无过渡）：
    btn_circle、tab_normal、icon_lock、tab_selected、avatar_frame_red/green/blue、
    badge_level、btn_info、tag_recruit_purple、dot_online、tag_server_blue、tag_recruit_orange；
  · 其余精灵虽已有 AA，但按 720 逻辑像素 1:1 切图，在 1.5x~2x 高清屏上被线性放大，弧边发虚起台阶。

处理规则（保持 prefab 布局不变）：
  1. 无边框（九宫格 border 全 0 或 simple）的精灵：预乘 alpha 后 LANCZOS 放大 1.5x/2x，
     由重采样在透明边界生成自然的抗锯齿过渡；不重画轮廓、不改色。
     prefab 均为 sizeMode=CUSTOM，节点尺寸不变。
  2. 有边框的九宫格精灵：尺寸与边框不动（Cocos sliced 的边框按纹理像素 1:1 映射到设计像素，
     改尺寸会改圆角/边框的显示大小），只对 5 张硬边的做同尺寸「仅拐角」超采样 AA：
     直边与像素网格对齐、不存在锯齿，保持原始像素；只重建斜向/弧形轮廓带的覆盖率。
  3. 沿轮廓切向平滑（tangent_smooth）：给 v2 仍残留的「1px 深色描边断点/珠点」收尾。
     原画在 84px/132px 低分下用 1px 阶梯画描边，拐角处描边在贴轮廓与内缩 1px 之间来回跳，
     放大或缩略后读成断续珠点——单纯重采样/覆盖率重建消不掉。做法：由 alpha 0.5 掩码求有符号
     距离 D，在轮廓内侧 band_max 像素带内取 D 的梯度得法向/切向，沿切向按高斯权重（sigma）双向
     采样预乘浮点 RGB，并用 D 把采样点沿法向投影回同一深度 s；alpha 不变（轮廓几何不动），
     只把同深度带内的颜色沿轮廓方向抹平，让描边连续。
       · avatar_frame_*：放大 1.5x 后 band=2.6 sigma=2.6（消除外缘珠点，保留上亮下暗渐变）
       · 5 张 sliced：corner_aa 之后用更窄的带 band=1.3 sigma=1.0（只接线，不洗淡深棕描边）
  4. 总像素量控制在 rally auto-atlas 1024² 单页内（该目录 pac 三条 remove*InBundle=true，
     构建期分页会有坏帧风险，见 tests/auto-atlas-capacity.test.ts 的 settlement 说明）。

v1 教训（已废弃）：先二值化轮廓再用高斯软化覆盖率重画 alpha，会把 1px 描边放大成断续深色
「虚线」，并在贴图边界外侧多出半透明浅色毛边；改为整体重采样 + 拐角局部重建后消失。
v2 教训：重采样 + 拐角 AA 只修了「轮廓线」的平滑度，没修「描边颜色沿轮廓的连续性」，
avatar_frame 外圈珠点与 tab 四角深棕断点在编辑器缩略图里仍可见；v3 补切向平滑。
（sliced 精灵若用头像框的宽带 sigma=2.2 会把深棕描边洗淡、发灰，已实测否决。）

用法：
  python tools/art/fix_rally_sprite_antialias.py --out-dir tmp/rally-aa-fix-20261224/out
  python tools/art/fix_rally_sprite_antialias.py            # 原地覆盖 assets 下的切图（须先由 backup 还原原图）
  python tools/art/fix_rally_sprite_antialias.py --src-dir tmp/rally-aa-fix-20261224/backup --out-dir tmp/rally-aa-fix-20261224/out_v3
"""
import argparse
import math
import os
import shutil
import sys
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, "assets", "bundles", "bigmap", "image", "rally")

# 模式：
#   upscale    -> 预乘 alpha 后 LANCZOS 放大到 round(src * scale)（无边框精灵）
#   corner_aa  -> 同尺寸，仅重建弧形/斜向轮廓带的抗锯齿（有边框的 sliced 精灵）
# 第三项可选 dict：{"tangent": (band_max, sigma, step, kmax, s_tol)}，输出后沿轮廓切向平滑描边带。
T_AVATAR = (2.6, 2.6, 0.7, 4, 1.1)
T_SLICED = (1.3, 1.0, 0.5, 3, 0.75)
PLAN = {
    # --- 无边框精灵：放大重采样（含原硬边精灵，由重采样产生自然 AA） ---
    "btn_circle.png": ("upscale", 1.5),
    "avatar_frame_blue.png": ("upscale", 1.5, {"tangent": T_AVATAR}),
    "avatar_frame_green.png": ("upscale", 1.5, {"tangent": T_AVATAR}),
    "avatar_frame_red.png": ("upscale", 1.5, {"tangent": T_AVATAR}),
    "badge_level.png": ("upscale", 2.0),
    "btn_info.png": ("upscale", 2.0),
    "dot_online.png": ("upscale", 2.0),
    "icon_lock.png": ("upscale", 2.0),
    "slot_item_blue.png": ("upscale", 1.5),
    "bg_header_wood.png": ("upscale", 1.5),
    "rally_icon_64.png": ("upscale", 2.0),
    "btn_stepper_minus.png": ("upscale", 2.0),
    "btn_stepper_plus.png": ("upscale", 2.0),
    "checkbox_checked.png": ("upscale", 2.0),
    "checkbox_unchecked.png": ("upscale", 2.0),
    "icon_clock_gold.png": ("upscale", 2.0),
    "icon_crown_leader.png": ("upscale", 2.0),
    "icon_rally_shield.png": ("upscale", 2.0),
    "icon_refresh.png": ("upscale", 2.0),
    "icon_stamina_bolt.png": ("upscale", 2.0),
    "icon_sword_cross.png": ("upscale", 2.0),
    "rally_arrow_left.png": ("upscale", 2.0),
    "rally_arrow_right.png": ("upscale", 2.0),
    "rally_divider.png": ("upscale", 2.0),
    "rally_status_dot_on.png": ("upscale", 2.0),
    "rally_toggle_off.png": ("upscale", 2.0),
    "rally_toggle_on.png": ("upscale", 2.0),
    "rally_toggle_thumb.png": ("upscale", 2.0),
    "slider_handle.png": ("upscale", 2.0),
    # --- 有边框的硬边 sliced 精灵：同尺寸，仅拐角重建抗锯齿 ---
    "tab_normal.png": ("corner_aa", 1.0, {"tangent": T_SLICED}),
    "tab_selected.png": ("corner_aa", 1.0, {"tangent": T_SLICED}),
    "tag_recruit_orange.png": ("corner_aa", 1.0, {"tangent": T_SLICED}),
    "tag_recruit_purple.png": ("corner_aa", 1.0, {"tangent": T_SLICED}),
    "tag_server_blue.png": ("corner_aa", 1.0, {"tangent": T_SLICED}),
}


def extended_rgb(rgba, radius=2.0):
    """把不透明区域的颜色外扩到全透明像素，避免斜边补覆盖率时混入黑边。"""
    prem = rgba.convert("RGBa")
    p = prem.split()
    a = p[3]
    br = [c.filter(ImageFilter.GaussianBlur(radius)) for c in p[:3]]
    ba = a.filter(ImageFilter.GaussianBlur(radius)).load()
    brp = [c.load() for c in br]
    orig = rgba.load()
    out = Image.new("RGB", rgba.size)
    px = out.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            r0, g0, b0, a0 = orig[x, y]
            den = ba[x, y]
            if a0 >= 64 or den < 24:
                px[x, y] = (r0, g0, b0)
            else:
                px[x, y] = (
                    min(255, int(brp[0][x, y] * 255.0 / den + 0.5)),
                    min(255, int(brp[1][x, y] * 255.0 / den + 0.5)),
                    min(255, int(brp[2][x, y] * 255.0 / den + 0.5)),
                )
    return out


def upscale(rgba, scale, resample=Image.LANCZOS):
    """无边框精灵：预乘 alpha 后 LANCZOS 放大，透明边不发黑、轮廓自带平滑过渡。"""
    w, h = rgba.size
    tw, th = int(round(w * scale)), int(round(h * scale))
    return rgba.convert("RGBa").resize((tw, th), resample).convert("RGBA")


def corner_aa(rgba, ss=8, diag_min=0.08):
    """有边框 sliced 精灵同尺寸修边：只重建弧形/斜向轮廓带的覆盖率。

    用 ss 倍超采样二值掩码做面积平均得到每像素覆盖率；仅当像素处轮廓在 x、y
    两个方向都有梯度（斜向/弧形）且覆盖率非 0/1 时替换 alpha——直边与像素网格
    对齐，保持原始像素，不会在贴图边界外侧产生半透明毛边。
    """
    w, h = rgba.size
    a_src = rgba.getchannel("A")
    hi = a_src.resize((w * ss, h * ss), Image.BILINEAR).point(lambda v: 255 if v >= 128 else 0)
    cov = hi.resize((w, h), Image.BOX).load()
    ext = extended_rgb(rgba, 2.0).load()
    orig = rgba.load()
    out = rgba.copy()
    o = out.load()
    for y in range(h):
        for x in range(w):
            dx = (cov[min(x + 1, w - 1), y] - cov[max(x - 1, 0), y]) / 255.0
            dy = (cov[x, min(y + 1, h - 1)] - cov[x, max(y - 1, 0)]) / 255.0
            if abs(dx) <= diag_min or abs(dy) <= diag_min:
                continue
            c = cov[x, y] / 255.0
            if c <= 0.015 or c >= 0.985:
                continue
            r0, g0, b0, a0 = orig[x, y]
            if abs(c * 255 - a0) <= 12:
                continue
            if a0 < 64:
                r, g, b = ext[x, y]
            else:
                r, g, b = r0, g0, b0
            o[x, y] = (r, g, b, int(round(c * 255)))
    return out


def _bilinear(arr, w, h, x, y):
    x = min(max(x, 0.0), w - 1.0)
    y = min(max(y, 0.0), h - 1.0)
    x0, y0 = int(x), int(y)
    x1, y1 = min(x0 + 1, w - 1), min(y0 + 1, h - 1)
    fx, fy = x - x0, y - y0
    return (arr[y0][x0] * (1 - fx) * (1 - fy) + arr[y0][x1] * fx * (1 - fy)
            + arr[y1][x0] * (1 - fx) * fy + arr[y1][x1] * fx * fy)


def signed_distance(mask, w, h):
    """到最近边界像素中心的距离：掩码内为正、掩码外为负（纯 PIL/Python，无 numpy）。"""
    edge = []
    for y in range(h):
        for x in range(w):
            if mask[y][x]:
                if (x == 0 or x == w - 1 or y == 0 or y == h - 1
                        or not (mask[y][x - 1] and mask[y][x + 1] and mask[y - 1][x] and mask[y + 1][x])):
                    edge.append((x, y))
            else:
                if ((x > 0 and mask[y][x - 1]) or (x < w - 1 and mask[y][x + 1])
                        or (y > 0 and mask[y - 1][x]) or (y < h - 1 and mask[y + 1][x])):
                    edge.append((x, y))
    D = [[0.0] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            best = 1e18
            for ex, ey in edge:
                d = (x - ex) * (x - ex) + (y - ey) * (y - ey)
                if d < best:
                    best = d
            d = math.sqrt(best)
            D[y][x] = d if mask[y][x] else -d
    return D


def tangent_smooth(im, band_max, sigma, step, kmax, s_tol):
    """沿轮廓切向平滑轮廓内侧 [0, band_max] 深度带的颜色（alpha 不变）。

    对带内每个像素：D 的梯度给法向/切向；沿切向按高斯权重双向采样预乘浮点 RGB
    （采样点用 D 沿法向投影回同一深度 s），再按原 alpha 还原直通色写回。
    """
    w, h = im.size
    px = im.load()
    A = [[px[x, y][3] / 255.0 for x in range(w)] for y in range(h)]
    mask = [[A[y][x] >= 0.5 for x in range(w)] for y in range(h)]
    D = signed_distance(mask, w, h)
    PR = [[px[x, y][0] * A[y][x] for x in range(w)] for y in range(h)]
    PG = [[px[x, y][1] * A[y][x] for x in range(w)] for y in range(h)]
    PB = [[px[x, y][2] * A[y][x] for x in range(w)] for y in range(h)]
    out = im.copy()
    op = out.load()
    n_changed = 0
    for y in range(h):
        for x in range(w):
            s = D[y][x]
            if s < -0.01 or s > band_max or A[y][x] < 0.02:
                continue
            gx = (D[y][min(x + 1, w - 1)] - D[y][max(x - 1, 0)]) * 0.5
            gy = (D[min(y + 1, h - 1)][x] - D[max(y - 1, 0)][x]) * 0.5
            gl = math.hypot(gx, gy)
            if gl < 1e-6:
                continue
            nx, ny = gx / gl, gy / gl
            tx, ty = -ny, nx
            wr = wg = wb = ws = wa = 0.0
            for k in range(-kmax, kmax + 1):
                off = k * step
                qx = x + off * tx
                qy = y + off * ty
                iqx, iqy = int(round(qx)), int(round(qy))
                if iqx < 0 or iqy < 0 or iqx >= w or iqy >= h:
                    continue
                sq = D[iqy][iqx]
                if abs(sq - s) > s_tol:
                    continue
                dqx = (D[iqy][min(iqx + 1, w - 1)] - D[iqy][max(iqx - 1, 0)]) * 0.5
                dqy = (D[min(iqy + 1, h - 1)][iqx] - D[max(iqy - 1, 0)][iqx]) * 0.5
                dql = math.hypot(dqx, dqy)
                if dql > 1e-6:
                    shift = (s - sq) / dql
                    qx += dqx / dql * shift
                    qy += dqy / dql * shift
                wk = math.exp(-(off * off) / (2 * sigma * sigma))
                wr += wk * _bilinear(PR, w, h, qx, qy)
                wg += wk * _bilinear(PG, w, h, qx, qy)
                wb += wk * _bilinear(PB, w, h, qx, qy)
                wa += wk * _bilinear(A, w, h, qx, qy)
                ws += wk
            if ws <= 0 or wa <= 1e-6:
                continue
            # 直通色 = 采样到的预乘色 / 采样到的 alpha（半透明边缘像素不能除自身小 alpha，否则过曝成浅色毛边）
            r = min(255, max(0, int(wr / wa + 0.5)))
            g = min(255, max(0, int(wg / wa + 0.5)))
            b = min(255, max(0, int(wb / wa + 0.5)))
            op[x, y] = (r, g, b, int(round(A[y][x] * 255)))
            n_changed += 1
    return out, n_changed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", default="", help="输入目录（缺省 assets 下 rally；重新生成时指向 backup 原图）")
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

    for name, spec in PLAN.items():
        mode, scale = spec[0], spec[1]
        tangent = spec[2].get("tangent") if len(spec) > 2 else None
        if only and name not in only:
            continue
        src = os.path.join(src_dir, name)
        if not os.path.exists(src):
            print(f"[skip] 缺文件 {name}")
            continue
        im = Image.open(src).convert("RGBA")
        if mode == "upscale":
            out = upscale(im, scale)
        elif mode == "corner_aa":
            out = corner_aa(im)
        else:
            raise ValueError(f"未知模式 {mode}")
        note = ""
        if tangent:
            out, n = tangent_smooth(out, *tangent)
            note = f" tangent_px={n}"
        dst = os.path.join(out_dir, name)
        print(f"{name:28s} {mode:9s} {im.size[0]}x{im.size[1]} -> {out.size[0]}x{out.size[1]}{note}")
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