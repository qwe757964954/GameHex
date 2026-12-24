#!/usr/bin/env python
"""修复 main-pages/image/league 里轮廓硬边/锯齿的切图（v1）。

背景（2026-12-24 审计）：
  · 该目录 200 张切图，按「轮廓边界上 alpha=255 直接贴 alpha=0 的像素占比（hard-edge ratio）」
    扫描，180 张带透明的切图里只有 8 张是真正的硬边/漏 AA：其余 170 张 <1%（已有 AA），
    另有 panel_window_*、TY_btn*、BB_img03 等 9 张是羊皮纸撕边/木牌缺口画风，硬边是画风本身，不动；
    league_hall_label_duel_idle、zx_zl_pic01、icon_lm07 的硬边只落在水平/垂直直边上（与像素网格对齐），不动。
  · 这 8 张全部只被 LeagueNorthExpedition / League.prefab 等 CUSTOM 尺寸节点引用，sliced 仅 dock_frame。

处理规则（复用 tools/art/fix_rally_sprite_antialias.py 的 upscale / corner_aa / tangent_smooth）：
  1. alliance_boss_dock_frame.png（220×220，九宫格 border 92）：sliced 纹理不可改尺寸，
     同尺寸只重建弧形/斜向轮廓带的覆盖率（corner_aa），直边保持原始像素；
  2. 其余 7 张无边框（border 全 0）精灵：预乘 alpha 后 LANCZOS 放大 2x，
     由重采样在透明边界生成自然抗锯齿；prefab 节点 sizeMode=CUSTOM，显示尺寸不变。
     原图 trimType=auto 的 4 张（icon_swords / icon_drum / btn_rank / pill_attempts）按
     原 meta 的 trim 框 ×2 裁掉放大渗出的透明留白，保证导入后 frame = 2×原 frame，显示大小不变。
  3. league auto-atlas 为 2048²（remove*InBundle=true）：本次 +83,820 px，
     总像素 3,335,650 -> 3,419,470，仍 < 4,194,304（单页可装，atlasReport ok）。

用法：
  python tools/art/fix_league_sprite_antialias.py --out-dir tmp/league-aa-fix-20261224/out
  python tools/art/fix_league_sprite_antialias.py --src-dir tmp/league-aa-fix-20261224/backup --out-dir tmp/league-aa-fix-20261224/out
  python tools/art/fix_league_sprite_antialias.py            # 原地覆盖 assets 下的切图（须先由 backup 还原原图）
"""
import argparse
import json
import os
import shutil
import sys
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fix_rally_sprite_antialias as sprite_aa  # noqa: E402  同目录共享实现

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, "assets", "bundles", "main-pages", "image", "league")

# 模式同 rally：upscale（预乘 LANCZOS 放大）/ corner_aa（同尺寸仅弧形轮廓带覆盖率重建）
# 第三项可选 {"tangent": (band_max, sigma, step, kmax, s_tol)}：输出后再沿轮廓切向平滑描边带。
PLAN = {
    # --- 九宫格 sliced，纹理尺寸与 border 不动 ---
    "alliance_boss_dock_frame.png": ("corner_aa", 1.0),
    # --- 无边框精灵：放大 2x 重采样出 AA ---
    "alliance_boss_damage_gauge_fill.png": ("upscale", 2.0),
    "alliance_boss_icon_swords.png": ("upscale", 2.0),
    "alliance_boss_icon_drum.png": ("upscale", 2.0),
    "alliance_boss_btn_rank.png": ("upscale", 2.0),
    "alliance_boss_pill_attempts.png": ("upscale", 2.0),
    "alliance_boss_energy_cell.png": ("upscale", 2.0),
    "alliance_boss_energy_cell_glow.png": ("upscale", 2.0),
}


def crop_to_trim(out, meta_path, scale):
    """按源图 meta 的 trim 框裁掉放大后重采样渗出的透明留白，保持 frame 显示尺寸与放大前一致。

    原图 trimType=auto 的精灵（icon_swords / icon_drum / btn_rank / pill_attempts）带 1~3px 全透明留白；
    LANCZOS 放大后淡 alpha 会渗进留白，Cocos 重新导入时 trim 归零，frame 变成 2×raw 而不是 2×frame，
    在图内会被压小 2%~4%。按 (trimX, trimY, width, height) × scale 裁回即可。
    """
    if not os.path.exists(meta_path):
        return out
    try:
        meta = json.load(open(meta_path, encoding="utf-8"))
        ud = next(v["userData"] for v in meta["subMetas"].values() if v.get("importer") == "sprite-frame")
    except (ValueError, KeyError, StopIteration):
        return out
    if ud.get("trimType") != "auto" or (ud["width"] >= ud["rawWidth"] and ud["height"] >= ud["rawHeight"]):
        return out
    k = int(round(scale))
    box = (ud["trimX"] * k, ud["trimY"] * k, (ud["trimX"] + ud["width"]) * k, (ud["trimY"] + ud["height"]) * k)
    if box[2] > out.width or box[3] > out.height or box == (0, 0, out.width, out.height):
        return out
    return out.crop(box)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", default="", help="输入目录（缺省 assets 下 league；重生成时指向 backup 原图）")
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
            out = sprite_aa.upscale(im, scale)
            out = crop_to_trim(out, src + ".meta", scale)
        elif mode == "corner_aa":
            out = sprite_aa.corner_aa(im)
        else:
            raise ValueError(f"未知模式 {mode}")
        note = ""
        if tangent:
            out, n = sprite_aa.tangent_smooth(out, *tangent)
            note = f" tangent_px={n}"
        dst = os.path.join(out_dir, name)
        print(f"{name:36s} {mode:9s} {im.size[0]}x{im.size[1]} -> {out.size[0]}x{out.size[1]}{note}")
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