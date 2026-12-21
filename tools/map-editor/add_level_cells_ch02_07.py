# -*- coding: utf-8 -*-
"""给 `chapter_02~07` 的关卡 `10011~10070` 各补 2 个空格子（关卡地块）。

用户 2026-12-18：

    「现在请给1011~1070的格子补上关卡补上1~2个地块，被替换掉的固定格和随机格开来
     允许扩充地图破坏地图形状」

## 做法

`chapter_02~07` 的 60 个关卡当前每关只有 1 个站点（带 `buildingId` 的承载格），
领地上没有空格子 ⇒ `levelFirstPassReward.firstPassRewardShow` 无处展示。

本脚本给每一关补 **2 个空格子**（`buildingId` 为空、`type`/`configId` 与该关一致）：
- 1 个来自**固定资源格**（`fixedResource` 叶子：没被任何站点 `requiredCells` 引用、
  `buildingId` 为空、`rewardId` 为本章标准值 `1015 + 章节`）—— 原固定格站点从 `sites` 移除；
- 1 个来自**随机候选格**（`randomSites.candidateCells`）—— 从候选格与 `buildingIds` 中移除。

选取按「离该关主站点 footprint 最近的格子」贪心分配（同距取 cellId 小的），
新站点追加在 `sites` 末尾（不改既有站点顺序），`unlock` 沿用该关主站点的前置与消耗。
允许地图形状变化（用户明确放开）。

用法：

    python tools/map-editor/add_level_cells_ch02_07.py --dry-run
    python tools/map-editor/add_level_cells_ch02_07.py
    python tools/map-editor/add_level_cells_ch02_07.py --id chapter_03 --no-publish

幂等：每关已经是「1 个承载格 + 2 个空格」时直接跳过；出现其它形态中止。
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
ROWS = COLUMNS = 20
EXTRA_PER_LEVEL = 2


def hex_distance(a: int, b: int) -> int:
    def axial(cell: int) -> tuple[int, int]:
        row, col = divmod(cell, COLUMNS)
        return col, row - (col + (col & 1)) // 2

    aq, ar = axial(a)
    bq, br = axial(b)
    dq, dr = aq - bq, ar - br
    return (abs(dq) + abs(dr) + abs(dq + dr)) // 2


def main_groups(data: dict, chapter: int) -> dict[int, list[dict]]:
    base = 10001 + (chapter - 1) * 10
    target = set(range(base, base + 10))
    groups: dict[int, list[dict]] = {}
    for site in data["sites"]:
        if site.get("type") not in ("stage", "boss"):
            continue
        cid = str(site.get("configId", ""))
        if not cid.isdigit() or int(cid) not in target:
            continue
        groups.setdefault(int(cid), []).append(site)
    missing = sorted(target - set(groups))
    if missing:
        raise SystemExit(f"chapter_{chapter:02d} 缺少关卡：{missing}")
    return groups


def state_of(groups: dict[int, list[dict]]) -> str:
    shapes = set()
    for members in groups.values():
        carriers = [s for s in members if str(s.get("buildingId", "")).strip()]
        empties = [s for s in members if not str(s.get("buildingId", "")).strip()]
        if len(carriers) == 1 and not empties:
            shapes.add("base")
        elif len(carriers) == 1 and len(empties) == EXTRA_PER_LEVEL:
            shapes.add("target")
        else:
            shapes.add("other")
    if shapes == {"base"}:
        return "base"
    if shapes == {"target"}:
        return "target"
    return "other"


def main() -> int:
    parser = argparse.ArgumentParser(description="给 02~07 章关卡 10011~10070 各补 2 个空格子")
    parser.add_argument("--id", action="append", dest="ids", help="只处理这些章节（可重复），默认 02~07")
    parser.add_argument("--dry-run", action="store_true", help="只打印计划，不写盘")
    parser.add_argument("--no-publish", action="store_true", help="只改预设，不发布")
    args = parser.parse_args()

    chapters = [int(name.split("_")[1]) for name in args.ids] if args.ids else list(CHAPTERS)
    paths = [SOURCE / f"chapter_{chapter:02d}.json" for chapter in chapters]
    missing = [path for path in paths if not path.exists()]
    if missing:
        raise SystemExit(f"找不到预设：{', '.join(str(path) for path in missing)}")

    stamp = date.today().strftime("%Y%m%d")
    planned: list[tuple[Path, dict, dict, str]] = []
    for path, chapter in zip(paths, chapters):
        data = json.loads(path.read_text(encoding="utf-8"))
        groups = main_groups(data, chapter)
        state = state_of(groups)
        if state == "target":
            print(f"{path.stem}: 已是目标形态（每关 1 承载 + 2 空格），跳过")
            planned.append((path, data, data, state))
            continue
        if state != "base":
            print(f"{path.stem}: 关卡分组形态异常（既不是原始 1 格也不是目标 3 格），已中止")
            return 1

        referenced = {cell for site in data["sites"] for cell in site["unlock"].get("requiredCells", [])}
        expected_reward = 1015 + chapter
        fixed_pool = [
            site for site in data["sites"]
            if site.get("type") == "fixedResource"
            and site["cellId"] not in referenced
            and not str(site.get("buildingId", "")).strip()
            and site.get("rewardId") == expected_reward
            and list(site.get("footprint", [])) == [site["cellId"]]
        ]
        random_sites = data["randomSites"]
        random_pool = [int(cell) for cell in random_sites["candidateCells"]]
        if len(fixed_pool) < 10 or len(random_pool) < 10:
            raise SystemExit(f"{path.stem}: 可替换池不足（fixed={len(fixed_pool)}, random={len(random_pool)}）")

        next_id: dict[str, int] = {}
        for site in data["sites"]:
            prefix, _, suffix = str(site["id"]).partition("_")
            if suffix.isdigit():
                next_id[prefix] = max(next_id.get(prefix, 0), int(suffix))

        def take_id(site_type: str) -> str:
            prefix = "boss" if site_type == "boss" else "stage"
            next_id[prefix] = next_id.get(prefix, 0) + 1
            return f"{prefix}_{next_id[prefix]}"

        removed_fixed: set[str] = set()
        removed_random: set[int] = set()
        new_sites: list[dict] = []
        fixed_remaining = list(fixed_pool)
        random_remaining = list(random_pool)
        rows: list[str] = []
        for level_id in sorted(groups):
            main_site = [s for s in groups[level_id] if str(s.get("buildingId", "")).strip()][0]
            footprint = list(main_site["footprint"])
            fixed_choice = min(
                fixed_remaining,
                key=lambda s: (min(hex_distance(s["cellId"], f) for f in footprint), s["cellId"]),
            )
            random_choice = min(
                random_remaining,
                key=lambda c: (min(hex_distance(c, f) for f in footprint), c),
            )
            fixed_remaining.remove(fixed_choice)
            random_remaining.remove(random_choice)
            removed_fixed.add(fixed_choice["id"])
            removed_random.add(random_choice)
            for cell_id in (fixed_choice["cellId"], random_choice):
                unlock = copy.deepcopy(main_site["unlock"])
                unlock["requiredCells"] = list(main_site["unlock"]["requiredCells"])
                site_type = main_site["type"]
                site_id = take_id(site_type)
                new_sites.append({
                    "id": site_id,
                    "type": site_type,
                    "cellId": cell_id,
                    "footprint": [cell_id],
                    "unlock": unlock,
                    "configId": str(main_site["configId"]),
                    "buildingId": "",
                })
            rows.append(
                f"  {level_id} 主格 {main_site['cellId']}: 固定格 {fixed_choice['cellId']}({fixed_choice['id']}) + "
                f"随机格 {random_choice} → {new_sites[-2]['id']}/{new_sites[-1]['id']}"
            )

        updated = copy.deepcopy(data)
        updated["sites"] = [s for s in data["sites"] if s["id"] not in removed_fixed] + new_sites
        remaining_candidates = [c for c in random_sites["candidateCells"] if int(c) not in removed_random]
        updated["randomSites"]["candidateCells"] = remaining_candidates
        updated["randomSites"]["buildingIds"] = {
            str(cell): building
            for cell, building in random_sites.get("buildingIds", {}).items()
            if int(cell) not in removed_random
        }
        try:
            normalized, warnings = validate_territory_map(updated, path.stem)
        except TerritoryValidationError as error:
            raise SystemExit(f"{path.stem} 校验没过：{error}") from error
        if warnings:
            print(f"  ⚠️ {path.stem} 校验警告：{'；'.join(warnings)}")

        print(f"=== {path.stem}：{len(rows)} 关各补 2 格；固定格移除 {len(removed_fixed)} 个，候选格移除 {len(removed_random)} 个")
        print("\n".join(rows))
        print(f"  换掉的固定格 cell: {sorted(s['cellId'] for s in fixed_pool if s['id'] in removed_fixed)}")
        print(f"  换掉的随机格 cell: {sorted(removed_random)}")
        planned.append((path, data, normalized, state))

    if args.dry_run:
        print("\n[dry-run] 没有写盘。")
        return 0

    written: list[str] = []
    for path, data, updated, state in planned:
        if state == "target":
            continue
        BACKUPS.mkdir(parents=True, exist_ok=True)
        backup = BACKUPS / f"{path.stem}.pre-level-cells-{stamp}.preset.json"
        if not backup.exists():
            shutil.copy2(path, backup)
        randomizer.write_preset(path, updated, dry_run=False)
        written.append(path.stem)
        print(f"已改预设：{path.relative_to(presets_io.PROJECT)}")

    if not written:
        print("各章都已经是目标形态，没有写盘。")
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
