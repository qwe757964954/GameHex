"""给 HUD 的「神器按钮」加一圈边缘光节点（2026-12-04 第 120 批）。

需求原文：「神器按钮激活增肌边缘发光的呼吸效果，边缘光大约 3px 循环」。

结构（挂在 `BottomInfoPanel/ArtifactButton` 下、**最后一个子节点**）：

    ArtifactButton              (119×119，圆形底盘)
    ├─ ArtifactIcon             (58×66，沙漏)
    ├─ ArtifactChargeFill       (109×109，进度环)
    ├─ ArtifactCountLabel       (×N)
    └─ Glow                     本脚本新增：127×127 Graphics + UIOpacity
       · Graphics 画一圈**半径 = 按钮半径 + 1.5、线宽 3px** 的描边（贴外缘）
       · 呼吸只改 UIOpacity.opacity（由 `ZCGameHUDView.update` 推进），不重画路径
       · 节点排在最后 ⇒ 画在底盘之上，环只落在 119 外的那 3px，不挡图标

为什么用 Graphics 而不是贴图：3px 环要「正好贴外缘」，用 Sprite 得让美术按 127×127
出一张带透明边的图、还要和 119 的底盘对齐；Graphics 直接按按钮 UITransform 算半径，
换尺寸也不会错位。prefab 里预画的这一圈只是编辑器里看得见，运行时视图会 `clear()` 重画。

fileId 确定性派生（`sha1(seed)[:22]`），重复执行幂等。

    python tools/ui/add_artifact_button_glow.py            # 真正写入
    python tools/ui/add_artifact_button_glow.py --check    # 只校验节点在不在
"""
from __future__ import annotations

import hashlib
import io
import json
import sys

PREFAB = 'assets/bundles/battle/ui/ZCGameHUD.prefab'
NODE_NAME = 'Glow'
PARENT_NAME = 'ArtifactButton'

# 按钮 119 ⇒ 环半径 61、节点直径 127（环外沿 62.5，两侧各留 1px 余量）。
GLOW_SIZE = 127
GLOW_RADIUS = 61
GLOW_LINE_WIDTH = 3
# 暖金：与按钮内黄绿进度环同一色系；运行时视图按同一组常量重画。
STROKE = {'__type__': 'cc.Color', 'r': 255, 'g': 226, 'b': 120, 'a': 255}
UI_2D_LAYER = 33554432


def stable_file_id(seed: str) -> str:
    """确定性 fileId：同一个名字重跑得到同一个 id（与 tools/ui/build_artifact_banner_prefab.py 同款）。"""
    return hashlib.sha1(f'pow-artifact-glow:{seed}'.encode('utf8')).hexdigest()[:22]


def comp_info(seed: str) -> dict:
    return {'__type__': 'cc.CompPrefabInfo', 'fileId': stable_file_id(seed)}


def prefab_info(seed: str, parent_id: int) -> dict:
    return {
        '__type__': 'cc.PrefabInfo',
        'root': {'__id__': 1},
        'asset': {'__id__': 0},
        'fileId': stable_file_id(seed),
        'instance': None,
        'targetOverrides': None,
        'parent': {'__id__': parent_id},
    }


def node(name: str, parent: int, components: list, prefab_id: int, size: int) -> dict:
    return {
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {},
        '_parent': {'__id__': parent},
        '_children': [],
        '_active': True,
        '_components': [{'__id__': c} for c in components],
        '_prefab': {'__id__': prefab_id},
        '_lpos': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
        '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
        '_lscale': {'__type__': 'cc.Vec3', 'x': 1, 'y': 1, 'z': 1},
        '_mobility': 0,
        '_layer': UI_2D_LAYER,
        '_euler': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
        '_id': '',
    }


def uitransform(node_id: int, prefab_id: int, size: int) -> dict:
    return {
        '__type__': 'cc.UITransform',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': {'__id__': node_id},
        '_enabled': True,
        '__prefab': {'__id__': prefab_id},
        '_contentSize': {'__type__': 'cc.Size', 'width': size, 'height': size},
        '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
        '_id': '',
    }


def graphics(node_id: int, prefab_id: int) -> dict:
    """字段逐字照 HUD prefab 里 `MapScrollView/view` 那个 cc.Graphics（同引擎版本）。"""
    return {
        '__type__': 'cc.Graphics',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': {'__id__': node_id},
        '_enabled': True,
        '__prefab': {'__id__': prefab_id},
        '_customMaterial': None,
        '_srcBlendFactor': 2,
        '_dstBlendFactor': 4,
        '_color': {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255},
        '_lineWidth': GLOW_LINE_WIDTH,
        '_strokeColor': dict(STROKE),
        '_lineJoin': 2,
        '_lineCap': 0,
        '_fillColor': {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 0},
        '_miterLimit': 10,
        '_id': '',
    }


def ui_opacity(node_id: int, prefab_id: int) -> dict:
    """初始 0：不可释放时这圈光不能先亮一帧。"""
    return {
        '__type__': 'cc.UIOpacity',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_enabled': True,
        '_opacity': 0,
        '_id': '',
        'node': {'__id__': node_id},
        '__prefab': {'__id__': prefab_id},
    }


def find_node(objects: list, name: str) -> int:
    for index, item in enumerate(objects):
        if item.get('__type__') == 'cc.Node' and item.get('_name') == name:
            return index
    return -1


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
    data.append(node(NODE_NAME, parent, [ut_id, gfx_id, op_id], node_info_id, GLOW_SIZE))
    data.append(uitransform(node_id, ut_info_id, GLOW_SIZE))
    data.append(comp_info('glow:uitransform'))
    data.append(graphics(node_id, gfx_info_id))
    data.append(comp_info('glow:graphics'))
    data.append(ui_opacity(node_id, op_info_id))
    data.append(comp_info('glow:opacity'))
    data.append(prefab_info('glow', parent))
    data[parent].setdefault('_children', []).append({'__id__': node_id})

    # 视图两处新引用：Graphics 与它自己的 UIOpacity。
    view = next((obj for obj in data if 'artifactButton' in obj), None)
    if view is None:
        print('找不到 HUD 视图组件（没有 artifactButton 字段）')
        return 1
    view['artifactGlow'] = {'__id__': gfx_id}
    view['artifactGlowOpacity'] = {'__id__': op_id}

    io.open(PREFAB, 'w', encoding='utf-8', newline='').write(
        json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    print(f'已写入 {PREFAB}：{NODE_NAME} obj#{node_id}（共 {len(data)} 个对象）')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
