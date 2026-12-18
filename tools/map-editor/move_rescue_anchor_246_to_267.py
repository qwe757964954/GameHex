# -*- coding: utf-8 -*-
"""救援宝箱承载格迁回：`cellId 246` → `267`（2026-12-15 第 221 批后回滚）。

## 为什么

用户 2026-12-15 晚间裁决：救援宝箱（`chapter_01` 的 `patrolChest_200`，`battleId 1001`）
的承载格统一为 **267**：

- 预告特例只展示 `267`（承载格）与 `247`（兄弟格），其余 `226 / 246 / 287` 留云里；
- `monsterBoxRescue.cellId`、聊天/AI 气泡、6-1 手指引导（`Map/Chest_Rescue`）、宝箱模型
  全部以 267 为准。

`center_patrol_chests.py --strict` 曾按「视觉重心最近」把锚点迁到 246；这里按用户口径
迁回 267，并在 `center_patrol_chests.PINNED_ANCHORS` 固定住，避免脚本再次自动挪走。

## 改哪里

| 落点 | 旧 → 新 |
| :-- | :-- |
| `tools/map-editor/presets/territory/chapter_01.json` | `patrolChest_200`：`246`（`patrolId 50031` + `buildingId 69021`）→ `267` |
| `assets/resources/config/territory-maps/chapter_01.json` | 由 `copy_territory_maps.copy_one` 同步发布 |
| `doc/塔防数据配置/json/sever/territorymap/chapter_01.json` | 同上同步发布 |

配套表（`PVP-建筑.xlsx` B7 / 两份 `monsterBoxRescue.json`）由
`tools/config/patches/move_rescue_box_cell_246_to_267.py` 同步迁移。

## 用法

    python tools/map-editor/move_rescue_anchor_246_to_267.py --check
    python tools/map-editor/move_rescue_anchor_246_to_267.py --apply
"""

from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path

import center_patrol_chests as centering
import copy_territory_maps as publisher
from territory_format import validate_territory_map

SOURCE = publisher.SOURCE
CHAPTER_ID = 'chapter_01'
SITE_ID = 'patrolChest_200'
FROM_CELL = 246
TO_CELL = 267


def load_preset() -> Path:
    path = SOURCE / f'{CHAPTER_ID}.json'
    if not path.exists():
        raise SystemExit(f'找不到预设 {path}')
    return path


def read_state(path: Path) -> tuple[dict, dict]:
    data = json.loads(path.read_text(encoding='utf-8'))
    members = [site for site in data.get('sites') or []
               if site.get('type') == 'patrolChest' and str(site.get('id') or '') == SITE_ID]
    anchors = [site for site in members if site.get('patrolId')]
    if len(anchors) != 1:
        raise SystemExit(f'{CHAPTER_ID} 的 {SITE_ID} 应有且只有 1 个 patrolId 锚点，实得 {len(anchors)} 个')
    return data, {'anchor': anchors[0], 'members': members}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='把 1001 救援宝箱锚点从 246 迁到 267')
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--check', action='store_true', help='只校验，不写盘')
    group.add_argument('--apply', action='store_true', help='修改预设并发布到两处')
    args = parser.parse_args(argv)

    path = load_preset()
    data, state = read_state(path)
    anchor = state['anchor']
    anchor_cell = int(anchor['cellId'])
    print(f'{CHAPTER_ID} / {SITE_ID}: anchor={anchor_cell}, patrolId={anchor.get("patrolId")}, '
          f'buildingId={anchor.get("buildingId")}')
    if anchor_cell not in (FROM_CELL, TO_CELL):
        raise SystemExit(f'锚点现在是 {anchor_cell}，既不是 {FROM_CELL} 也不是 {TO_CELL} —— 先人工核对')

    target = next((site for site in state['members'] if int(site['cellId']) == TO_CELL), None)
    if target is None:
        raise SystemExit(f'{TO_CELL} 没有 {SITE_ID} 站点对象')
    if anchor_cell == TO_CELL:
        print(f'无需改动（锚点已经是 {TO_CELL}）')
        return 0
    if target.get('patrolId') or str(target.get('buildingId') or '').strip():
        raise SystemExit(f'{TO_CELL} 已经带有 patrolId / buildingId，拒绝覆盖')
    print(f'[plan] {SITE_ID}: {FROM_CELL} → {TO_CELL}（patrolId + buildingId 同进同退）')
    if not args.apply:
        return 0

    before_raw = copy.deepcopy(data)
    before_members = {int(site['cellId']): site for site in before_raw['sites']
                      if site.get('type') == 'patrolChest' and str(site.get('id') or '') == SITE_ID}
    old = before_members[FROM_CELL]
    anchor.pop('patrolId', None)
    anchor['buildingId'] = ''
    target['patrolId'] = old.get('patrolId')
    target['buildingId'] = old.get('buildingId', '')

    normalized_before, _ = validate_territory_map(before_raw, CHAPTER_ID)
    normalized, warnings = validate_territory_map(data, CHAPTER_ID)
    centering.assert_only_anchor_fields_changed(normalized_before, normalized)
    for warning in warnings:
        print(f'⚠️ {warning}')
    centering.write_preset(path, normalized, dry_run=False)
    targets, publish_warnings = publisher.copy_one(path, dry_run=False)
    for warning in publish_warnings:
        print(f'⚠️ {warning}')
    print(f'[done] 预设与 {len(targets)} 处发布已同步为 {TO_CELL}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
