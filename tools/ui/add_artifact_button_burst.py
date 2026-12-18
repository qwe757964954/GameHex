#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""给 HUD 的「神器按钮」补一圈**爆发光环**节点（2026-12-07 第 131 批）。

需求原文：「战斗中的神器激活特效没有展示」—— 用户确认指「拿到一次次数（×0 → ×1）那一刻
按钮上应该有一下爆发提示，现在只是数字跳了一下」。

结构（挂在 `BottomInfoPanel/ArtifactButton` 下、排在 `Glow` **之后**）：

    ArtifactButton
    ├─ ArtifactIcon / ArtifactChargeFill / ArtifactCountLabel
    ├─ Glow         （3px 呼吸光，2026-12-04）
    └─ GlowBurst    本脚本新增：127×127 Graphics + UIOpacity（初始 0）
       · Graphics 画一圈**与 Glow 同半径、线宽 5px** 的描边
       · 播放时只靠**节点 scale**（1 → 1.55）与 UIOpacity（235 → 0）走完 0.45s，不重画路径
       · 与 Glow 分两个节点：呼吸是常驻叠加，爆发是瞬时叠加，混在一个 UIOpacity 上会互相写

fileId 确定性派生（`sha1(seed)[:22]`），重复执行幂等。

    python tools/ui/add_artifact_button_burst.py            # 真正写入
    python tools/ui/add_artifact_button_burst.py --check    # 只校验节点在不在
"""
from __future__ import annotations

import io
import json
import sys

from add_artifact_button_glow import (
    PREFAB, comp_info, find_node, graphics, node, prefab_info, ui_opacity, uitransform,
)

PARENT_NAME = 'ArtifactButton'
NODE_NAME = 'GlowBurst'
AFTER_NAME = 'Glow'
# 与 `ZCGameHUDView.ARTIFACT_BURST_WIDTH_PX` 同值；半径运行时按按钮尺寸现算。
BURST_SIZE = 127
BURST_LINE_WIDTH = 5


def main() -> int:
    data = json.load(io.open(PREFAB, encoding='utf-8'))
    parent = find_node(data, PARENT_NAME)
    if parent < 0:
        print('找不到节点', PARENT_NAME)
        return 1
    for ref in data[parent].get('_children', []):
        if data[ref['__id__']].get('_name') == NODE_NAME:
            print(f'{NODE_NAME} 已存在（obj#{ref["__id__"]}），跳过')
            return 0
    if '--check' in sys.argv:
        print(f'{NODE_NAME} 缺失')
        return 1

    base = len(data)
    node_id = base
    ut_id, ut_info_id = base + 1, base + 2
    gfx_id, gfx_info_id = base + 3, base + 4
    op_id, op_info_id = base + 5, base + 6
    node_info_id = base + 7

    burst_node = node(NODE_NAME, parent, [ut_id, gfx_id, op_id], node_info_id, BURST_SIZE)
    data.append(burst_node)
    data.append(uitransform(node_id, ut_info_id, BURST_SIZE))
    data.append(comp_info('burst:uitransform'))
    burst_graphics = graphics(node_id, gfx_info_id)
    burst_graphics['_lineWidth'] = BURST_LINE_WIDTH
    burst_graphics['_strokeColor'] = {'__type__': 'cc.Color', 'r': 255, 'g': 226, 'b': 120, 'a': 255}
    data.append(burst_graphics)
    data.append(comp_info('burst:graphics'))
    data.append(ui_opacity(node_id, op_info_id))
    data.append(comp_info('burst:opacity'))
    data.append(prefab_info('burst', parent))

    # 位置：紧跟在 Glow 之后（Glow 不在就追到末尾）。两者都半透明，顺序只为「后来的压在上面」。
    children = data[parent].setdefault('_children', [])
    glow_index = next((i for i, ref in enumerate(children)
                       if data[ref['__id__']].get('_name') == AFTER_NAME), len(children) - 1)
    children.insert(glow_index + 1, {'__id__': node_id})

    view = next((obj for obj in data if 'artifactButton' in obj and 'artifactGlow' in obj), None)
    if view is None:
        print('找不到 HUD 视图组件（没有 artifactButton / artifactGlow 字段）')
        return 1
    view['artifactBurst'] = {'__id__': gfx_id}
    view['artifactBurstOpacity'] = {'__id__': op_id}

    io.open(PREFAB, 'w', encoding='utf-8', newline='').write(
        json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    print(f'已写入 {PREFAB}：{NODE_NAME} obj#{node_id}（共 {len(data)} 个对象）')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
