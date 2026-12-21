# -*- coding: utf-8 -*-
"""把 `chapter_02~07` 的**开格银币消耗**与**随机格触发银币**按「章序 × 5」放大。

用户 2026-12-18：

    「要把 chapter_02~07 的银币消耗和 triggerSilver 按 ×章节×5 同步相关指标」

规则（只动第 2~7 章，第 1 章保持原样）：

| 字段 | 规则 | ch02 | ch03 | ch04 | ch05 | ch06 | ch07 |
| :--- | :--- | --- | --- | --- | --- | --- | --- |
| 站点 `unlock.silverCost` | `原值 × 章序 × 5` | ×10 | ×15 | ×20 | ×25 | ×30 | ×35 |
| `randomSites.triggerSilver` | `15 × 章序 × 5` | 150 | 225 | 300 | 375 | 450 | 525 |

例：ch03 的 `stage` 30 → 450、`fixedResource` 15 → 225；ch07 的 `boss` 50 → 1750。

只动这两个字段，其余结构 / 字段一格不动（有硬断言）；`defaults.silverCost` 是缺省回退值，
所有站点都自带 `unlock.silverCost`，不在这次放大范围内。

脚本是**幂等**的：`triggerSilver` 已是 `15 × 章序 × 5` 且全部站点都是对应倍数时直接跳过；
若出现既不是原始基线、也不是目标值的混合状态会中止，不猜。

用法：

    python tools/map-editor/scale_chapter_silver_cost.py --dry-run
    python tools/map-editor/scale_chapter_silver_cost.py
    python tools/map-editor/scale_chapter_silver_cost.py --id chapter_03 --no-publish
"""

from __future__ import annotations

import argparse
import copy
import json
import shutil
from datetime import date
from pathlib import Path

import copy_territory_maps as publisher
import presets_io
import randomize_random_sites as randomizer
from territory_format import TerritoryValidationError, validate_territory_map

SOURCE = presets_io.ROOT / "presets" / "territory"
BACKUPS = presets_io.ROOT / "backups"
CHAPTERS = (2, 3, 4, 5, 6, 7)
# 改动前的基线（第 2~7 章现网同构：主线 30/boss 50/异步据点 100/固定格 15/默认 10）
BASE_SILVER = (10, 15, 30, 50, 100)
BASE_TRIGGER_SILVER = 15
FACTOR_PER_CHAPTER = 5


def multiplier(chapter: int) -> int:
    """第 `chapter` 章的放大倍数 = 章序 × 5。"""
    return chapter * FACTOR_PER_CHAPTER


def trigger_silver(chapter: int) -> int:
    """第 `chapter` 章随机格触发银币（基线 15 × 章序 × 5）。"""
    return BASE_TRIGGER_SILVER * multiplier(chapter)


def scaled_silver(base: int, chapter: int) -> int:
    """第 `chapter` 章的站点开格银币（基线值 × 章序 × 5）。"""
    return base * multiplier(chapter)


def distribution(data: dict) -> tuple[dict, int]:
    """统计本章站点 `unlock.silverCost` 分布与 `randomSites.triggerSilver`。"""
    counts: dict = {}
    for site in data["sites"]:
        value = site["unlock"]["silverCost"]
        counts[value] = counts.get(value, 0) + 1
    return dict(sorted(counts.items())), data["randomSites"]["triggerSilver"]


def state_of(data: dict, chapter: int) -> str:
    """判定预设当前处于 `base` / `target` / `mixed` 哪一态。"""
    trigger = data["randomSites"]["triggerSilver"]
    costs = {site["unlock"]["silverCost"] for site in data["sites"]}
    mult = multiplier(chapter)
    base_set = set(BASE_SILVER)
    target_set = {value * mult for value in BASE_SILVER}
    if trigger == BASE_TRIGGER_SILVER and costs <= base_set:
        return "base"
    if trigger == trigger_silver(chapter) and costs <= target_set:
        return "target"
    return "mixed"


def scale(data: dict, chapter: int) -> dict:
    """返回放大后的新 `data`；只改站点 `unlock.silverCost` 与 `triggerSilver`。"""
    result = copy.deepcopy(data)
    mult = multiplier(chapter)
    for site in result["sites"]:
        unlock = site["unlock"]
        unlock["silverCost"] = unlock["silverCost"] * mult
    result["randomSites"]["triggerSilver"] = BASE_TRIGGER_SILVER * mult
    return result


def diff_fields(before: dict, after: dict) -> list[str]:
    """列出除两个银币字段之外被改动的字段（应为空）。"""
    probe = copy.deepcopy(after)
    for site, origin in zip(probe["sites"], before["sites"]):
        site["unlock"]["silverCost"] = origin["unlock"]["silverCost"]
    probe["randomSites"]["triggerSilver"] = before["randomSites"]["triggerSilver"]
    return [] if probe == before else ["除银币字段外还有差异（见 diff）"]


def main() -> int:
    parser = argparse.ArgumentParser(description="把 02~07 章开格银币与随机格触发银币按章序 × 5 放大")
    parser.add_argument("--id", action="append", dest="ids", help="只处理这些章节（可重复），默认 02~07")
    parser.add_argument("--dry-run", action="store_true", help="只打印前后分布，不写盘")
    parser.add_argument("--no-publish", action="store_true", help="只改预设，不发布")
    args = parser.parse_args()

    chapters = [int(name.split("_")[1]) for name in args.ids] if args.ids else list(CHAPTERS)
    paths = [SOURCE / f"chapter_{chapter:02d}.json" for chapter in chapters]
    missing = [path for path in paths if not path.exists()]
    if missing:
        raise SystemExit(f"找不到预设：{', '.join(str(path) for path in missing)}")

    stamp = date.today().strftime("%Y%m%d")
    planned: list[tuple[Path, dict, dict, dict, str]] = []
    print("章节  倍数  站点银币分布 → 放大后（站点数）                    triggerSilver → 放大后")
    print("-" * 110)
    for path, chapter in zip(paths, chapters):
        data = json.loads(path.read_text(encoding="utf-8"))
        state = state_of(data, chapter)
        if state == "mixed":
            print(f"{path.stem}: 当前既不是原始基线也不是目标值，已中止（请人工核对）")
            return 1
        before = distribution(data)
        updated = data if state == "target" else scale(data, chapter)

        issues = diff_fields(data, updated)
        if issues:
            raise SystemExit(f"{path.stem}: {'；'.join(issues)}")
        try:
            normalized, warnings = validate_territory_map(updated, path.stem)
        except TerritoryValidationError as error:
            raise SystemExit(f"{path.stem} 校验没过：{error}") from error
        if warnings:
            print(f"  ⚠️ {path.stem} 校验警告：{'；'.join(warnings)}")

        after = distribution(normalized)
        note = "   （已是目标值，跳过）" if state == "target" else ""
        print(f"{path.stem}  ×{multiplier(chapter):<3}  {before[0]} → {after[0]}    {before[1]} → {after[1]}{note}")
        planned.append((path, data, updated, normalized, state))

    if args.dry_run:
        print("\n[dry-run] 没有写盘。")
        return 0

    written: list[tuple[str, dict]] = []
    for path, data, updated, normalized, state in planned:
        if state == "target":
            continue
        BACKUPS.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, BACKUPS / f"{path.stem}.pre-silver-scale-{stamp}.preset.json")
        randomizer.write_preset(path, updated, dry_run=False)
        written.append((path.stem, normalized))
        print(f"已改预设：{path.relative_to(presets_io.PROJECT)}")

    if not written:
        print("各章都已经是目标值，没有写盘。")
        return 0

    if args.no_publish:
        print("--no-publish：跳过发布。")
        return 0

    for name, _ in written:
        targets, _ = publisher.copy_one(SOURCE / f"{name}.json", dry_run=False)
        print(f"已发布 {len(targets)} 处：{name} → {targets[0].parent.name}/ + doc/sever")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
