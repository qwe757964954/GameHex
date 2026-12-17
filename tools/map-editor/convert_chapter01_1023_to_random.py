# -*- coding: utf-8 -*-
"""`chapter_01`：只保留 6 个 1023 银币宝箱，其余 5 格改成随机候选格（2026-12-16）。

用户口径：只保留 `314 / 49 / 55 / 109 / 157 / 175` 这 6 格为 `rewardId 1023` 的固定资源格，
其余 `87 / 115 / 139 / 181 / 250` 全部改成随机格。

## 改法（与地图编辑器 candidate 笔刷同口径）

1. 删掉这 5 格的 `fixedResource` 站点对象（含 `rewardId / buildingId 69020 / unlock`）；
2. 把这 5 格并入 `randomSites.candidateCells`（升序，去重）；不补 `buildingIds` 键
   （随机格留空 = 统一交给奖励池）；
3. 它们若被别的站点写进 `unlock.requiredCells`，一并摘掉 —— 校验器要求 `requiredCells`
   必须指向固定站点格；改成随机格后不能再作为解锁前置；
4. 校验后经 `copy_territory_maps.copy_one` 同步发布到资源目录与策划 sever 两处。

用法：

    python tools/map-editor/convert_chapter01_1023_to_random.py --check
    python tools/map-editor/convert_chapter01_1023_to_random.py --apply
"""

from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path

import copy_territory_maps as publisher
import presets_io
from territory_format import TerritoryValidationError, validate_territory_map

SOURCE = publisher.SOURCE
CHAPTER = "chapter_01"
REWARD_ID = 1023
KEEP_CELLS = (49, 55, 109, 157, 175, 314)


def target_cells(data: dict) -> tuple[list[int], list[int]]:
    reward_cells: list[int] = []
    for site in data.get("sites") or []:
        if site.get("type") != "fixedResource" or int(site.get("rewardId") or 0) != REWARD_ID:
            continue
        reward_cells.append(int(site.get("cellId") or 0))
    kept = sorted(cell for cell in reward_cells if cell in KEEP_CELLS)
    converted = sorted(cell for cell in reward_cells if cell not in KEEP_CELLS)
    return kept, converted


def convert(data: dict) -> tuple[dict, list[int], list[tuple[str, int]]]:
    before = copy.deepcopy(data)
    kept, converted = target_cells(data)
    if sorted(kept) != sorted(KEEP_CELLS):
        raise SystemExit(f"{CHAPTER} 不符合前置：期望保留 {list(KEEP_CELLS)}，实测 {kept}")

    converted_set = set(converted)
    removed_sites = [site for site in data.get("sites") or []
                     if site.get("type") == "fixedResource"
                     and int(site.get("cellId") or 0) in converted_set
                     and int(site.get("rewardId") or 0) == REWARD_ID]
    data["sites"] = [site for site in data.get("sites") or [] if site not in removed_sites]

    random_sites = data.get("randomSites")
    if not isinstance(random_sites, dict):
        raise SystemExit(f"{CHAPTER} 缺 randomSites")
    candidates = set(int(cell) for cell in random_sites.get("candidateCells") or [])
    candidates.update(converted_set)
    random_sites["candidateCells"] = sorted(candidates)
    building_ids = random_sites.get("buildingIds") or {}
    for cell in converted_set:
        building_ids.pop(str(cell), None)

    dependency_changes: list[tuple[str, int]] = []
    for site in data.get("sites") or []:
        unlock = site.get("unlock")
        if not isinstance(unlock, dict):
            continue
        required = unlock.get("requiredCells")
        if not isinstance(required, list):
            continue
        dropped = [int(cell) for cell in required if int(cell) in converted_set]
        if dropped:
            unlock["requiredCells"] = [cell for cell in required if int(cell) not in converted_set]
            dependency_changes.append((str(site.get("id") or ""), len(dropped)))

    return data, converted, dependency_changes


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--check", action="store_true", help="只校验，不写盘；有待迁移时非 0")
    group.add_argument("--apply", action="store_true", help="写回预设并发布")
    args = parser.parse_args(argv)

    path = SOURCE / f"{CHAPTER}.json"
    if not path.exists():
        raise SystemExit(f"找不到 {path}")
    raw = json.loads(path.read_text(encoding="utf-8"))
    kept, converted = target_cells(raw)
    print(f"{CHAPTER}: 1023 格现为 {sorted(kept + converted)}；保留 {kept}；待转随机 {converted}")
    if not converted:
        print("无需改动（没有待转换的 1023 格）")
        return 0
    if not args.apply:
        print(f"[plan] 移除 {converted} 的 fixedResource 站点并并入 randomSites.candidateCells")
        return 1

    before = copy.deepcopy(raw)
    after, converted_cells, dep_changes = convert(raw)
    try:
        normalized_before, _ = validate_territory_map(before, CHAPTER)
        normalized, warnings = validate_territory_map(after, CHAPTER)
    except TerritoryValidationError as error:
        raise SystemExit(f"{CHAPTER} 校验没过：{error}") from error
    for warning in warnings:
        print(f"⚠️ {warning}")

    # 校验归一后的差异必须只落在预期格子 / 依赖列表里。
    old_sites = {int(s["cellId"]): s for s in normalized_before.get("sites") or []}
    new_sites = {int(s["cellId"]): s for s in normalized.get("sites") or []}
    removed = sorted(set(old_sites) - set(new_sites))
    if removed != sorted(converted_cells):
        raise SystemExit(f"删除站点与计划不符：{removed} vs {converted_cells}")
    for cell, site in new_sites.items():
        if cell not in old_sites:
            raise SystemExit(f"意外新增站点 {cell}")
        if cell in converted_cells:
            continue
        old_required = old_sites[cell].get("unlock", {}).get("requiredCells", [])
        new_required = site.get("unlock", {}).get("requiredCells", [])
        if new_required != [c for c in old_required if int(c) not in set(converted_cells)]:
            raise SystemExit(f"站点 {site.get('id')} 的前置被意外改动")

    payload = json.dumps(normalized, ensure_ascii=False, indent=2) + "\n"
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(payload)
    targets, publish_warnings = publisher.copy_one(path, dry_run=False)
    for warning in publish_warnings:
        print(f"⚠️ {warning}")
    print(f"[done] 已移除 {len(removed)} 个固定资源格并转为候选格：{converted_cells}")
    if dep_changes:
        print(f"[done] 清理 {len(dep_changes)} 个站点的 requiredCells 引用：{dep_changes}")
    print(f"[done] 已发布 {len(targets)} 处")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
