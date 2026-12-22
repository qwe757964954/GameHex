# -*- coding: utf-8 -*-
"""把每片巡逻宝箱（怪物宝箱）的宝箱锚点挪到**这一片格子的中心附近**。

## 口径（2026-12-15 用户）

    「让宝箱在怪物宝箱关联的格子 id 大概中心的位置；所有章节，所有怪物宝箱。」

一片巡逻区 = 同一个 `site.id` 的全部 `patrolChest` 格。宝箱模型 / 银币价 / 锁只长在
**带 `patrolId` 的那一格**（`territoryPatrolAnchorByCell` + `territoryNodeMutedCells`），
这一格同时是巡逻野怪的出发点、后端上报格。此前锚点是建点时随手点的，常常落在片区角落
（例：`chapter_01` 的 `patrolChest_158` 锚在 331，片区 6 格的中心在 350）。

本脚本把 `patrolId` 与装饰宝箱 `buildingId`（69021）一起迁到片区中心格 ——
两者必须同进同退：只迁 `patrolId` 会丢宝箱外观，只迁 `buildingId` 宝箱根本画不出来
（`patrolChestIconOf` 先看 `patrolId`）。

## 「中心」怎么算

两个度量，先按六边步数、再按视觉距离：

1. **六边步数**：该格到片区内其它所有格的 `hexGridDistance` 之和（与 `HexGridLayout.ts` 同一公式）。
   取最小者 —— 它就是「从这一格出发走遍全片最省步」的格。
2. **视觉距离**：上一步并列时，取离片区内所有格的**视图像素重心**最近的那一格
   （`hexGridLogicalPoint`：列距 36 / 行距 42 / 列相位 10.5）。
3. 仍并列（2×2 方块四格完全等价）⇒ 取 `cellId` 小的。

**保留条件（默认）**：现锚点的步数和已经等于最小值（= 它本来就是最中心的那些格之一）就不动 ——
2×2 / 等距的 L 形不该被无意义地整体挪一格，也避免牵动绑在格子上的救援表 / 预告表。
只有明显落在片区角落、步数和更大的锚点才会迁走。

**`--strict`（2026-12-15 第二次收紧）**：并列最小也要落到**视觉重心最近**的那一格。
用户看完第一版后要求「把这 9 片再统一到视觉重心最近的格」—— 9 片都是步数和并列、只差 1 格；
其中 `chapter_01` 的 1001 救援宝箱曾被迁到 246，但当天晚间用户裁决全部迁回 **267**（预告只展示
267 / 247、手指引导点 267），故 267 在 `PINNED_ANCHORS` 里固定，本脚本不再自动挪走它。
2026-12-21 用户再裁决：野怪宝箱从 267 **挪到 247**，267 只摆女主形象 + 「救救我！」气泡 ⇒
1001 锚点改固定为 **247**（`PINNED_ANCHORS` 已迁），配置补丁见
`tools/config/patches/apply_newbie_preview_presentation.py`。

## 牵连的配置

- `monsterBoxRescue` / `territoryPreview` 按 `cellId` 索引。脚本跑完会打印**被移动的格子**，
  发布后必须核对这两张表有没有指到旧锚点；有就同步改源表再打表（见 `docs/zcds-表现层与领地规范.md`）。
  `chapter_01` 的 `monsterBoxRescue.cellId` 固定为 `247`（见 `PINNED_ANCHORS`）。
- 地图有两份产物：`assets/resources/config/territory-maps/`（客户端）与
  `doc/塔防数据配置/json/sever/territorymap/`（策划）。默认走 `copy_territory_maps.copy_one`
  一次写两处，不要手改其中一份。

## 用法

    python tools/map-editor/center_patrol_chests.py --dry-run
    python tools/map-editor/center_patrol_chests.py
    python tools/map-editor/center_patrol_chests.py --id chapter_01
    python tools/map-editor/center_patrol_chests.py --check      # 只校验，不写盘；有偏移就非 0
    python tools/map-editor/center_patrol_chests.py --no-publish # 只改预设，不发布

⚠️ 幂等：跑第二遍不会再改任何一格。
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import re
from pathlib import Path
from typing import Any, Iterable

import copy_territory_maps as publisher
import presets_io
from territory_format import TerritoryValidationError, validate_territory_map

SOURCE = publisher.SOURCE
CHAPTER_PATTERN = re.compile(r"chapter_\d{2}")

#: 与 `HexGridLayout.ts` 同一套逻辑坐标口径。
LOGICAL_COLUMN_STEP = 36.0
LOGICAL_ROW_STEP = 42.0
LOGICAL_COLUMN_PHASE = LOGICAL_ROW_STEP / 4


def hex_distance(a: int, b: int, columns: int) -> float:
    """`hexGridDistance` 的 Python 版（奇偶列相位换算成轴向坐标后取六边形距离）。"""
    row_a, column_a = divmod(a, columns)
    row_b, column_b = divmod(b, columns)
    dq = column_b - column_a
    dr = (row_b - (column_b + (column_b & 1)) / 2) - (row_a - (column_a + (column_a & 1)) / 2)
    return (abs(dq) + abs(dr) + abs(dq + dr)) / 2


def logical_point(cell: int, rows: int, columns: int) -> tuple[float, float]:
    """`hexGridLogicalPoint` 的 Python 版（列距 36 / 行距 42 / 列相位 10.5）。"""
    row, column = divmod(cell, columns)
    x = (column - (columns - 1) / 2) * LOGICAL_COLUMN_STEP
    y = ((rows - 1) / 2 - row) * LOGICAL_ROW_STEP + (
        -LOGICAL_COLUMN_PHASE if column % 2 == 0 else LOGICAL_COLUMN_PHASE
    )
    return x, y


def group_cells(sites: Iterable[dict[str, Any]]) -> dict[str, set[int]]:
    """`site.id → 这一片的全部格子`（footprint 并集；同 id 多站点算一片）。"""
    groups: dict[str, set[int]] = {}
    for site in sites:
        if site.get("type") != "patrolChest":
            continue
        site_id = str(site.get("id") or "")
        if not site_id:
            continue
        cells = groups.setdefault(site_id, set())
        footprint = site.get("footprint")
        if isinstance(footprint, list) and footprint:
            cells.update(int(cell) for cell in footprint)
        else:
            cells.add(int(site.get("cellId") or 0))
    return groups


def step_sums(cells: Iterable[int], columns: int) -> dict[int, float]:
    """每格到片区内其它所有格的六边步数之和（越小越靠中心）。"""
    ordered = sorted(cells)
    return {cell: sum(hex_distance(cell, other, columns) for other in ordered) for cell in ordered}


def center_cell(cells: Iterable[int], rows: int, columns: int,
                candidates: Iterable[int] | None = None) -> int:
    """片区的「大概中心」格：先六边步数和，再视觉重心，最后 cellId 小的。

    `cells` 是片区的全部格（含 footprint）；`candidates` 是能落锚点的格
    （= 这一片有站点对象、能写 `patrolId` 的格）。缺省 = 全部格。
    """
    ordered = sorted(cells)
    if len(ordered) == 1:
        return ordered[0]

    sums = step_sums(ordered, columns)
    points = {cell: logical_point(cell, rows, columns) for cell in ordered}
    center_x = sum(point[0] for point in points.values()) / len(points)
    center_y = sum(point[1] for point in points.values()) / len(points)

    def visual_distance(cell: int) -> float:
        x, y = points[cell]
        return math.hypot(x - center_x, y - center_y)

    pool = sorted(set(candidates)) if candidates is not None else ordered
    if not pool:
        raise SystemExit("片区没有可落锚点的格（footprint 与站点格对不上）")
    return min(pool, key=lambda cell: (sums.get(cell, math.inf), visual_distance(cell), cell))


def anchor_of(sites: Iterable[dict[str, Any]], site_id: str) -> dict[str, Any] | None:
    """这一片里带 `patrolId` 的锚点站点；一片多锚点会直接中止（会长两只巡逻怪）。"""
    found: list[dict[str, Any]] = []
    for site in sites:
        if site.get("type") != "patrolChest" or str(site.get("id") or "") != site_id:
            continue
        if site.get("patrolId"):
            found.append(site)
    if len(found) > 1:
        raise SystemExit(f"片区 {site_id}: 有 {len(found)} 个 patrolId 锚点 —— 一片只能有一只巡逻怪")
    return found[0] if found else None


#: 2026-12-15 晚间用户裁决：`chapter_01` 的救援宝箱（`patrolChest_200`，1001）承载格固定为
#: **267**；2026-12-21 用户再裁决野怪宝箱从 267 挪到 **247**（267 只摆女主 +「救救我！」气泡）
#: ⇒ 固定锚点改 **247**。它在片区里与 246 / 267 步数和并列，但全链路以 247 为宝箱唯一承载格，
#: `--strict` 也不许再自动挪走。
PINNED_ANCHORS: dict[tuple[str, str], int] = {
    ("chapter_01", "patrolChest_200"): 247,
}


def plan_chapter(data: dict[str, Any], strict: bool = False) -> list[dict[str, Any]]:
    """算出一章的迁移计划（不动入参）。

    `strict=False`：锚点已经并列最小就保留；`strict=True`：并列也迁到视觉最近的 `target`。
    `PINNED_ANCHORS` 里的片区按用户指定格固定，不参与自动迁移。
    """
    sites = data.get("sites") or []
    rows = int(data.get("rows") or 0)
    columns = int(data.get("columns") or 0)
    chapter_id = str(data.get("id") or "")
    groups = group_cells(sites)
    by_cell: dict[int, dict[str, Any]] = {}
    site_cells: dict[str, set[int]] = {}
    for site in sites:
        if site.get("type") != "patrolChest" or not isinstance(site.get("cellId"), int):
            continue
        cell = int(site["cellId"])
        by_cell[cell] = site
        site_cells.setdefault(str(site.get("id") or ""), set()).add(cell)

    plans: list[dict[str, Any]] = []
    for site_id, cells in groups.items():
        anchor = anchor_of(sites, site_id)
        if anchor is None:
            continue
        anchor_cell = int(anchor["cellId"])
        sums = step_sums(cells, columns)
        best_sum = min(sums.values())
        pinned = PINNED_ANCHORS.get((chapter_id, site_id))
        if pinned is not None:
            if pinned not in site_cells.get(site_id, set()):
                raise SystemExit(f"片区 {chapter_id}/{site_id} 的固定锚点 {pinned} 不在片区站点格内")
            target = pinned
            move = anchor_cell != pinned
        else:
            target = center_cell(cells, rows, columns, site_cells.get(site_id))
            # 默认：锚点已经是「步数和最小」的格之一 ⇒ 本来就在中心，不动。
            # --strict：并列也要落到视觉最近的 target（差 1 格也迁）。
            move = (anchor_cell != target) if strict else (sums[anchor_cell] > best_sum)
        plans.append({
            "siteId": site_id,
            "cells": cells,
            "anchor": anchor,
            "anchorCell": anchor_cell,
            "target": target,
            "targetSite": by_cell.get(target),
            "steps": hex_distance(anchor_cell, target, columns),
            "move": move,
            "pinned": pinned is not None,
        })
    return plans


def apply_plans(plans: list[dict[str, Any]]) -> list[tuple[str, int, int, float]]:
    """把计划写进站点（原地改），返回 `[(siteId, 旧格, 新格, 步数)]`。"""
    changes: list[tuple[str, int, int, float]] = []
    for plan in plans:
        if not plan["move"]:
            continue
        target_site = plan["targetSite"]
        if target_site is None:
            raise SystemExit(f"片区 {plan['siteId']} 的中心格 {plan['target']} 没有站点对象")
        if target_site.get("patrolId"):
            raise SystemExit(f"片区 {plan['siteId']} 的中心格 {plan['target']} 已经有 patrolId")
        if target_site.get("buildingId"):
            raise SystemExit(f"片区 {plan['siteId']} 的中心格 {plan['target']} 已经有 buildingId")
        anchor = plan["anchor"]
        target_site["patrolId"] = anchor["patrolId"]
        target_site["buildingId"] = anchor.get("buildingId", "")
        anchor["buildingId"] = ""
        anchor.pop("patrolId", None)
        changes.append((plan["siteId"], plan["anchorCell"], plan["target"], plan["steps"]))
    return changes


def assert_only_anchor_fields_changed(normalized_before: dict[str, Any],
                                      normalized_after: dict[str, Any]) -> None:
    """硬断言：除巡逻格的 `patrolId` / `buildingId` 外，其余字段一个都没动。"""
    stripped_before = copy.deepcopy(normalized_before)
    stripped_after = copy.deepcopy(normalized_after)
    for payload in (stripped_before, stripped_after):
        for site in payload.get("sites") or []:
            if site.get("type") != "patrolChest":
                continue
            site.pop("patrolId", None)
            site.pop("buildingId", None)
    if stripped_before != stripped_after:
        raise SystemExit("❌ 除巡逻格 patrolId / buildingId 外还有字段变了 —— 中止，别写盘")


def write_preset(path: Path, data: dict[str, Any], dry_run: bool) -> None:
    """按发布口径回写预设：`indent=2` / `ensure_ascii=False` / LF / 结尾一个换行。"""
    if dry_run:
        return
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(payload)


def iter_presets(ids: list[str] | None) -> list[Path]:
    if ids:
        paths = [SOURCE / f"{name}.json" for name in ids]
    else:
        paths = sorted(SOURCE.glob("chapter_*.json"))
    # 只认 `chapter_01` 这种两位章节号 —— `chapter_smile` 是试验图，不该被顺手改掉。
    return [path for path in paths if path.exists() and CHAPTER_PATTERN.fullmatch(path.stem)]


def describe(plan: dict[str, Any], strict: bool = False) -> str:
    cells = ",".join(str(cell) for cell in sorted(plan["cells"]))
    detail = (f"{plan['siteId']:<20} cells=[{cells}] "
              f"anchor={plan['anchorCell']} center={plan['target']} "
              f"steps={plan['steps']:g}")
    if plan.get("pinned"):
        if plan["move"]:
            return detail + "  → MOVE（固定锚点）"
        return detail + "  （固定锚点，用户指定）"
    if plan["move"]:
        if strict and plan["steps"] > 0:
            return detail + "  → MOVE（并列，视觉更近）"
        return detail + "  → MOVE"
    if plan["steps"] > 0:
        return detail + "  （同样最中心，并列，保留）"
    return detail + "  （已在中心）"


def main() -> int:
    parser = argparse.ArgumentParser(description="把巡逻宝箱锚点挪到片区中心格")
    parser.add_argument("--id", action="append", dest="ids", help="只处理这些预设 id（可重复）")
    parser.add_argument("--dry-run", action="store_true", help="只打印结果，不写盘")
    parser.add_argument("--check", action="store_true", help="只校验，有偏移就非 0（不写盘）")
    parser.add_argument("--strict", action="store_true",
                        help="并列最小也迁到视觉重心最近的那一格（默认保留现锚点）")
    parser.add_argument("--no-publish", action="store_true", help="只改预设，不发布到资源目录 / 策划 JSON")
    args = parser.parse_args()

    paths = iter_presets(args.ids)
    if not paths:
        raise SystemExit("没找到任何 chapter 预设")

    dry_run = args.dry_run or args.check
    if args.strict:
        print("口径：strict —— 并列最小也取视觉重心最近格")
    print(f"{'预设':<14}{'迁移片数':>8}  明细")
    total = 0
    pending = 0
    for path in paths:
        before_raw = json.loads(path.read_text(encoding="utf-8"))
        data = copy.deepcopy(before_raw)
        name = path.stem
        plans = plan_chapter(data, strict=args.strict)
        for plan in plans:
            print(f"  {name} {describe(plan, args.strict)}")
        changes = apply_plans(plans)
        pending += sum(1 for plan in plans if plan["move"])
        if not changes:
            print(f"{name:<14}{0:>8}  （全部已在中心格，跳过）")
            continue

        # 先过校验再动盘：一份坏档写进去，编辑器打开就会红，比报错更难查。
        try:
            normalized_before, _ = validate_territory_map(before_raw, name)
            normalized, warnings = validate_territory_map(data, name)
        except TerritoryValidationError as error:
            raise SystemExit(f"{name} 校验没过：{error}") from error
        assert_only_anchor_fields_changed(normalized_before, normalized)
        for warning in warnings:
            print(f"  ⚠️ {name}: {warning}")

        write_preset(path, normalized, dry_run)
        if not args.no_publish:
            if dry_run:
                print(f"  [dry-run] 会发布 {name} 到资源目录 / 策划 JSON")
            else:
                targets, publish_warnings = publisher.copy_one(path, dry_run=False)
                for warning in publish_warnings:
                    print(f"  ⚠️ {name}: {warning}")
                print(f"  已发布 {len(targets)} 处")

        detail = ", ".join(
            f"{site_id}@{old}({old}→{new}，{steps:g} 步)"
            for site_id, old, new, steps in changes[:6]
        )
        more = "" if len(changes) <= 6 else f" …共 {len(changes)} 片"
        print(f"{name:<14}{len(changes):>8}  {detail}{more}")
        total += len(changes)

    print(f"{'合计':<14}{total:>8}")
    if args.check:
        if pending:
            print(f"❌ {pending} 片巡逻宝箱的锚点不在片区的{'视觉' if args.strict else ''}中心格")
            return 1
        if args.strict:
            print("✅ 全部巡逻宝箱锚点都落在片区的视觉中心格（步数和最小 + 视觉重心最近）")
        else:
            print("✅ 全部巡逻宝箱锚点都在片区的中心格（步数和最小，并列的保留现锚点）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())