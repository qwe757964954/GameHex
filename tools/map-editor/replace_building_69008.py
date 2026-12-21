# -*- coding: utf-8 -*-
"""把 `chapter_01~07` 随机格里配置的 `69008` 全部替换成 `69010~69013` 之一。

用户 2026-12-20：

    「所有章节的69008 全部都用 69010~69013 的任意id代替」

## 范围与做法

只改各章预设 `randomSites.buildingIds` 中**值等于 `69008`** 的条目（按 cellId 升序
循环分配 `69010 / 69011 / 69012 / 69013`，保持原字符串类型与键名不变）；
其余建筑 id（69009 / 69014 / 69015 等）与格子结构不动。

用法：

    python tools/map-editor/replace_building_69008.py --dry-run
    python tools/map-editor/replace_building_69008.py
    python tools/map-editor/replace_building_69008.py --no-publish

幂等：地图中已没有 `69008` 时跳过。
"""

from __future__ import annotations

import argparse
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
CHAPTERS = (1, 2, 3, 4, 5, 6, 7)
OLD_ID = "69008"
REPLACEMENTS = ("69010", "69011", "69012", "69013")


def main() -> int:
    parser = argparse.ArgumentParser(description="全章节随机格 69008 → 69010~69013")
    parser.add_argument("--id", action="append", dest="ids", help="只处理这些章节（可重复），默认 01~07")
    parser.add_argument("--dry-run", action="store_true", help="只打印计划，不写盘")
    parser.add_argument("--no-publish", action="store_true", help="只改预设，不发布")
    args = parser.parse_args()

    chapters = [int(name.split("_")[1]) for name in args.ids] if args.ids else list(CHAPTERS)
    paths = [SOURCE / f"chapter_{chapter:02d}.json" for chapter in chapters]
    missing = [path for path in paths if not path.exists()]
    if missing:
        raise SystemExit(f"找不到预设：{', '.join(str(path) for path in missing)}")

    stamp = date.today().strftime("%Y%m%d")
    planned: list[tuple[Path, dict, str]] = []
    for path in paths:
        data = json.loads(path.read_text(encoding="utf-8"))
        building_ids = (data.get("randomSites") or {}).get("buildingIds") or {}
        hit_cells = sorted(
            (cell for cell, value in building_ids.items() if str(value) == OLD_ID),
            key=int,
        )
        if not hit_cells:
            print(f"{path.stem}: 无 {OLD_ID}，跳过")
            planned.append((path, data, "skip"))
            continue

        updated = json.loads(path.read_text(encoding="utf-8"))
        mapping: list[str] = []
        for index, cell in enumerate(hit_cells):
            replacement = REPLACEMENTS[index % len(REPLACEMENTS)]
            updated["randomSites"]["buildingIds"][cell] = replacement
            mapping.append(f"{cell}→{replacement}")
        try:
            normalized, warnings = validate_territory_map(updated, path.stem)
        except TerritoryValidationError as error:
            raise SystemExit(f"{path.stem} 校验没过：{error}") from error
        if warnings:
            print(f"  ⚠️ {path.stem} 校验警告：{'；'.join(warnings)}")
        print(f"=== {path.stem}：替换 {len(hit_cells)} 处 {OLD_ID}：{' '.join(mapping)}")
        planned.append((path, normalized, "write"))

    if args.dry_run:
        print("\n[dry-run] 没有写盘。")
        return 0

    written: list[str] = []
    for path, data, action in planned:
        if action == "skip":
            continue
        BACKUPS.mkdir(parents=True, exist_ok=True)
        backup = BACKUPS / f"{path.stem}.pre-replace-69008-{stamp}.preset.json"
        if not backup.exists():
            shutil.copy2(path, backup)
        randomizer.write_preset(path, data, dry_run=False)
        written.append(path.stem)
        print(f"已改预设：{path.relative_to(presets_io.PROJECT)}")

    if not written:
        print("各章均无 69008，没有写盘。")
        return 0
    if args.no_publish:
        print("--no-publish：跳过发布。")
        return 0
    for name in written:
        targets, _ = publisher.copy_one(SOURCE / f"{name}.json", dry_run=False)
        print(f"已发布 {len(targets)} 处：{name} → {targets[0].parent.name}/ + doc/sever")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
