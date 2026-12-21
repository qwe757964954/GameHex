#!/usr/bin/env python
"""用「主角天赋图标·卡通版 PNG_120」整套替换 `icons/militia/图标_民兵天赋_N_{0,1}.png`（2026-12-21）。

- 映射：素材文件 `NN_<天赋名>.png` 的序号 NN 与 `天赋图标名称对照.csv` 的 1..21 一致，
  对应配置表 `leadLevel.json` 的 `图标_民兵天赋_<N>`（见下方 TALENT_NAMES，脚本启动会核对文件名）。
- `_1`（已解锁）：直接拷贝素材原字节（120×120 RGBA，保留原抗锯齿与配色）。
- `_0`（未解锁）：沿用旧 `_0` 的锁定配色口径 —— alpha 不变，亮度映射到暗棕→棕褐渐变
  （深色描边 ≈(37,20,20)、高光 ≈(102,85,70)），与旧 `图标_民兵天赋_*_0.png` 同色系。
- 覆盖 PNG 后**同步重写 .meta** 的 sprite-frame 可见框（trimX/trimY/offsetX/offsetY/width/height/
  rawWidth/rawHeight + vertices.rawPosition/uv/nuv/minPos/maxPos），uuid 保持不变；
  否则运行时仍按旧可见框采样新图（静默撕裂 / 错位）。公式见 docs/zcds-表现层与领地规范.md §65.3。

用法：python tools/art/replace_militia_talent_icons.py [源目录]
默认源目录：F:/豆包生成/天赋图标重设计/卡通版/PNG_120
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
TARGET_DIR = ROOT / "assets/bundles/main-pages/icons/militia"
DEFAULT_SOURCE_DIR = Path("F:/豆包生成/天赋图标重设计/卡通版/PNG_120")
BACKUP_DIR = ROOT / "tmp/_bak-20261221-militia-talent-icons"

# 序号 1..21 ↔ 天赋名（与 天赋图标名称对照.csv 同序；对应 图标_民兵天赋_N）
TALENT_NAMES = [
    "暴击强化", "暴击伤害强化", "生命强化", "攻击强化", "攻速强化", "移速强化", "僵尸强化",
    "战意燃烧", "盆栽强化", "蘑菇强化", "花果强化", "以暴治暴", "坦克增幅", "战士增幅",
    "射手增幅", "法师增幅", "射手精通", "战士精通", "坦克精通", "兵贵神速精通", "法师精通",
]

# 锁定态（_0）配色：亮度锚点 44（旧描边 #2b2b33 亮度）→ 暗棕；255 → 棕褐
LOCK_DARK = np.array([37, 20, 20], dtype=np.float64)
LOCK_LIGHT = np.array([102, 85, 70], dtype=np.float64)
LOCK_L_MIN = 44.0
LOCK_L_MAX = 255.0


def num(v: float) -> int | float:
    """整数值写成 int（与 Cocos 原 meta 的 0 / 1 口径一致），否则保留浮点。"""
    r = round(float(v), 6)
    return int(r) if r == int(r) else round(float(v), 6)


def trim_box(png_path: Path) -> dict:
    """按 alpha>0 包围盒算 Cocos auto trim 的可见框（上边原点口径）。"""
    with Image.open(png_path) as im:
        a = np.array(im.convert("RGBA"))
    h, w = a.shape[:2]
    ys, xs = np.where(a[:, :, 3] > 0)
    if len(xs) == 0:
        raise ValueError(f"{png_path} 是全透明图")
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    tw, th = x1 - x0 + 1, y1 - y0 + 1
    return {
        "trimX": x0,
        "trimY": y0,
        "width": tw,
        "height": th,
        "rawWidth": w,
        "rawHeight": h,
        "offsetX": x0 + tw / 2 - w / 2,
        "offsetY": h / 2 - y0 - th / 2,
    }


def apply_trim_to_meta(png_path: Path) -> None:
    meta_path = png_path.with_name(png_path.name + ".meta")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    frame = meta["subMetas"]["f9941"]["userData"]
    box = trim_box(png_path)
    x0, y0, w, h, W, H = (box[k] for k in ("trimX", "trimY", "width", "height", "rawWidth", "rawHeight"))
    v_top, v_bottom = H - y0, H - y0 - h
    # 与 Cocos 原 meta 逐位一致的口径：uv 先顶后底、nuv 先底后顶、rawPosition 先负后正
    uv = [x0, v_top, x0 + w, v_top, x0, v_bottom, x0 + w, v_bottom]
    nuv = [x0 / W, v_bottom / H, (x0 + w) / W, v_bottom / H, x0 / W, v_top / H, (x0 + w) / W, v_top / H]
    frame.update({
        "trimX": box["trimX"],
        "trimY": box["trimY"],
        "width": box["width"],
        "height": box["height"],
        "rawWidth": box["rawWidth"],
        "rawHeight": box["rawHeight"],
        "offsetX": num(box["offsetX"]),
        "offsetY": num(box["offsetY"]),
        "trimThreshold": 1,
    })
    frame["vertices"] = {
        "rawPosition": [num(v) for v in (-w / 2, -h / 2, 0, w / 2, -h / 2, 0, -w / 2, h / 2, 0, w / 2, h / 2, 0)],
        "indexes": [0, 1, 2, 2, 1, 3],
        "uv": uv,
        "nuv": nuv,
        "minPos": [num(-w / 2), num(-h / 2), 0],
        "maxPos": [num(w / 2), num(h / 2), 0],
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def make_locked(src_png: Path, dst_png: Path) -> None:
    """由已解锁图生成锁定态（_0）：alpha 不变，RGB 按亮度压到棕褐渐变。"""
    with Image.open(src_png) as im:
        arr = np.array(im.convert("RGBA"))
    out = np.zeros_like(arr)
    out[:, :, 3] = arr[:, :, 3]
    lum = arr[:, :, :3].astype(np.float64) @ np.array([0.299, 0.587, 0.114])
    t = np.clip((lum - LOCK_L_MIN) / (LOCK_L_MAX - LOCK_L_MIN), 0.0, 1.0)[..., None]
    rgb = np.rint(LOCK_DARK + t * (LOCK_LIGHT - LOCK_DARK)).astype(np.uint8)
    visible = arr[:, :, 3] > 0
    out[:, :, :3][visible] = rgb[visible]
    Image.fromarray(out, "RGBA").save(dst_png, optimize=True)


def main() -> int:
    src_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SOURCE_DIR
    if not src_dir.is_dir():
        raise SystemExit(f"素材目录不存在：{src_dir}")

    sources: list[Path] = []
    for idx, name in enumerate(TALENT_NAMES, start=1):
        png = src_dir / f"{idx:02d}_{name}.png"
        if not png.is_file():
            raise SystemExit(f"缺少素材：{png}")
        with Image.open(png) as im:
            if im.size != (120, 120) or im.mode != "RGBA":
                raise SystemExit(f"{png} 必须为 120×120 RGBA，实际 {im.size} {im.mode}")
        sources.append(png)

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    for idx in range(1, len(TALENT_NAMES) + 1):
        for suffix in ("_1", "_0"):
            base = f"图标_民兵天赋_{idx}{suffix}"
            for ext in (".png", ".png.meta"):
                src = TARGET_DIR / f"{base}{ext}"
                bak = BACKUP_DIR / f"{base}{ext}"
                if src.is_file() and not bak.exists():
                    shutil.copy2(src, bak)

    for idx, (name, src_png) in enumerate(zip(TALENT_NAMES, sources), start=1):
        unlocked = TARGET_DIR / f"图标_民兵天赋_{idx}_1.png"
        locked = TARGET_DIR / f"图标_民兵天赋_{idx}_0.png"
        if not unlocked.with_name(unlocked.name + ".meta").is_file() or not locked.with_name(locked.name + ".meta").is_file():
            raise SystemExit(f"缺少 meta：{unlocked.name} / {locked.name}")
        shutil.copyfile(src_png, unlocked)
        make_locked(src_png, locked)
        apply_trim_to_meta(unlocked)
        apply_trim_to_meta(locked)
        print(f"{idx:02d} {name} -> {unlocked.name} / {locked.name}")

    print(f"完成：{len(sources) * 2} 张 PNG + {len(sources) * 2} 份 .meta；旧图备份在 {BACKUP_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
