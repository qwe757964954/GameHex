# -*- coding: utf-8 -*-
"""`center_patrol_chests.py` 的口径守卫：宝箱锚点 = 片区中心格。

只测纯函数 + 一份 5×5 的合成图，不读真表（真表的守卫在
`tests/territory-patrol-node-ui.test.ts`「所有章节：每片巡逻宝箱的锚点都在片区中心格」）。
"""

from __future__ import annotations

import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools' / 'map-editor'))
import center_patrol_chests as centering
from territory_format import validate_territory_map


def patrol_site(site_id: str, cell_id: int, *, patrol_id: int | None = None,
                building: str = '') -> dict:
    site = {
        'id': site_id,
        'type': 'patrolChest',
        'cellId': cell_id,
        'footprint': [cell_id],
        'battleId': 1001,
        'buildingId': building,
        'unlock': {'requiredCells': []},
    }
    if patrol_id is not None:
        site['patrolId'] = patrol_id
    return site


def patrol_map(cells: list[int], anchor: int) -> dict:
    sites = []
    for cell in cells:
        sites.append(patrol_site('patrol_p', cell,
                                 patrol_id=50001 if cell == anchor else None,
                                 building='69021' if cell == anchor else ''))
    return {
        'version': 1, 'mapKind': 'territoryChapter', 'id': 'patrol_center_test',
        'chapterId': 1, 'rows': 5, 'columns': 5, 'startCellId': 0, 'defaults': {},
        'sites': sites,
    }


class CenterPatrolChestsTests(unittest.TestCase):
    def test_hex_distance_matches_hex_grid_layout(self):
        # HexGridLayout：同列相邻 1 步；同列隔两行 2 步；斜邻居 1 步。
        self.assertEqual(centering.hex_distance(12, 17, 5), 1)
        self.assertEqual(centering.hex_distance(12, 7, 5), 1)
        self.assertEqual(centering.hex_distance(7, 17, 5), 2)
        self.assertEqual(centering.hex_distance(12, 12, 5), 0)

    def test_center_cell_picks_the_plus_junction(self):
        cells = [7, 11, 12, 13, 17]
        self.assertEqual(centering.center_cell(cells, 5, 5), 12)
        self.assertEqual(centering.step_sums(cells, 5)[12], 4)
        self.assertEqual(centering.step_sums(cells, 5)[7], 5)

    def test_off_center_anchor_moves_patrol_and_building_together(self):
        data = patrol_map([7, 11, 12, 13, 17], anchor=7)
        plan = centering.plan_chapter(data)[0]
        self.assertTrue(plan['move'])
        self.assertEqual(plan['target'], 12)

        changes = centering.apply_plans([plan])
        self.assertEqual(changes, [('patrol_p', 7, 12, 1.0)])
        by_cell = {site['cellId']: site for site in data['sites']}
        self.assertNotIn('patrolId', by_cell[7])
        self.assertEqual(by_cell[7]['buildingId'], '')
        self.assertEqual(by_cell[12]['patrolId'], 50001)
        self.assertEqual(by_cell[12]['buildingId'], '69021')

        # 迁移后必须仍然是合法地图，且再跑一遍不再动（幂等）。
        normalized, _ = validate_territory_map(data, 'patrol_center_test')
        self.assertEqual(normalized['sites'][0]['battleId'], 1001)
        again = centering.plan_chapter(data)[0]
        self.assertFalse(again['move'])

    def test_tied_anchor_stays(self):
        # 六边网格里的 2×2 方块其实是个菱形：7 / 11 两格步数和并列最小。
        # 锚点已经在最中心的那一档 ⇒ 不白挪；落在角落（6）才迁。
        tied = centering.plan_chapter(patrol_map([6, 7, 11, 12], anchor=7))[0]
        self.assertFalse(tied['move'])
        self.assertEqual(centering.apply_plans([tied]), [])
        corner = centering.plan_chapter(patrol_map([6, 7, 11, 12], anchor=6))[0]
        self.assertTrue(corner['move'])
        self.assertEqual(corner['target'], 7)

    def test_strict_moves_tied_anchor_to_visual_center(self):
        # 7 / 11 步数和并列最小（都是 3），视觉重心更靠 7。默认保留 11，--strict 迁到 7。
        data = patrol_map([6, 7, 11, 12], anchor=11)
        normal = centering.plan_chapter(data)[0]
        self.assertFalse(normal['move'])
        strict = centering.plan_chapter(data, strict=True)[0]
        self.assertTrue(strict['move'])
        self.assertEqual(strict['target'], 7)

    def test_pinned_rescue_anchor_is_not_moved_away(self):
        # 2026-12-21 用户裁决：野怪宝箱从 267 挪到 247（267 只摆女主 + 气泡），
        # chapter_01 的 patrolChest_200 固定锚点 247，`--strict` 也不许自动迁走。
        data = patrol_map([226, 246, 247, 267, 287], anchor=247)
        data['id'] = 'chapter_01'
        for site in data['sites']:
            site['id'] = 'patrolChest_200'
        stay = centering.plan_chapter(data, strict=True)[0]
        self.assertTrue(stay['pinned'])
        self.assertEqual(stay['target'], 247)
        self.assertFalse(stay['move'])

        moved = patrol_map([226, 246, 247, 267, 287], anchor=246)
        moved['id'] = 'chapter_01'
        for site in moved['sites']:
            site['id'] = 'patrolChest_200'
        plan = centering.plan_chapter(moved, strict=True)[0]
        self.assertTrue(plan['move'])
        self.assertEqual(plan['target'], 247)
        self.assertEqual(centering.apply_plans([plan]), [('patrolChest_200', 246, 247, 1.0)])

    def test_only_anchor_fields_change_guard(self):
        data = patrol_map([7, 11, 12, 13, 17], anchor=7)
        before, _ = validate_territory_map(copy.deepcopy(data), 'patrol_center_test')
        plan = centering.plan_chapter(data)[0]
        centering.apply_plans([plan])
        after, _ = validate_territory_map(data, 'patrol_center_test')
        centering.assert_only_anchor_fields_changed(before, after)

        # 顺手改一个别的字段 ⇒ 断言必须抛（防止脚本悄悄改了地图）。
        after['sites'][0]['footprint'] = [7, 11]
        with self.assertRaises(SystemExit):
            centering.assert_only_anchor_fields_changed(before, after)


if __name__ == '__main__':
    unittest.main()