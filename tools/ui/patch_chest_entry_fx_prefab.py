# -*- coding: utf-8 -*-
"""给 `ui/main/ArenaRoot.prefab` 的 `BottomHud/ChestEntry` 预挂宝箱金光特效节点树。

2026-12-21：`ChestEntryFx` 的 14 个特效节点（光环 / 本体发光 / 遮罩容器 / 流光三层 /
星点 6 颗）从运行时 `new Node + addComponent` 挪进预制体，运行时只按名绑定 + 逐帧驱动。
节点 / 组件配置必须与 `assets/script/app/main/ChestEntryFx.ts` 的 `CHEST_ENTRY_FX` 保持一致
（改了常量要同步改本脚本并重跑，或直接在编辑器里改 prefab）。

脚本只做 **append**：新对象追加到数组末尾，不动任何既有 `__id__`；已打过补丁则直接跳过。
跑完自检：节点树 / 组件配置 / UI_2D / 引用闭环 / fileId 唯一且 22 位。

用法：python tools/ui/patch_chest_entry_fx_prefab.py
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREFAB = ROOT / 'assets/resources/ui/main/ArenaRoot.prefab'

ENTRY_NODE_ID = 532
PREFAB_ROOT_ID = 1
PREFAB_ASSET_ID = 0
UI_2D = 33554432

HUD_CHEST_FRAME = 'caf45666-de76-4987-a5c6-787a9faafe06@f9941'
SOFT_GLOW_FRAME = 'a9298e0b-3cb0-4651-9577-e43fb8c35aa1@f9941'
WHITE_FRAME = 'fbe1f245-51ca-46cb-a726-e3bda54f8dd6@f9941'

ENTRY_WIDTH = 100
ENTRY_HEIGHT = 83
HALO_DIAMETER = 124
HALO_COLOR = (255, 208, 118, 92)
GLOW_COLOR = (255, 208, 118, 40)
SWEEP_WIDTH = 34
SWEEP_HEIGHT = 132
SWEEP_ANGLE = -18
SWEEP_ALPHA_MAX = 200
SWEEP_BANDS = ((34, 0.35), (20, 0.7), (10, 1.0))
SPARK_COUNT = 6
SPARK_DIAMETER = 7.04
SPARK_COLOR = (255, 238, 190, 235)
RGB = (255, 208, 118)

BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


def file_id(seed: str) -> str:
    digest = hashlib.sha256(seed.encode('utf-8')).digest()
    return ''.join(BASE64[byte % 64] for byte in digest)[:22]


def ref(index: int) -> dict:
    return {'__id__': index}


def comp_info(seed: str) -> dict:
    return {'__type__': 'cc.CompPrefabInfo', 'fileId': file_id(seed)}


def append_component(data: list, node_id: int, seed: str, body: dict) -> int:
    comp_id = len(data)
    comp = {
        '__type__': body.pop('__type__'),
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': ref(node_id),
        '_enabled': True,
        '__prefab': None,
    }
    comp.update(body)
    comp['_id'] = ''
    data.append(comp)
    info_id = len(data)
    data.append(comp_info(seed))
    comp['__prefab'] = ref(info_id)
    data[node_id]['_components'].append(ref(comp_id))
    return comp_id


def add_node(
    data: list, name: str, parent_id: int, width: float, height: float,
    active: bool, x: float = 0.0, y: float = 0.0, angle: float = 0.0,
) -> int:
    node_id = len(data)
    rad = math.radians(angle / 2)
    quat_z = round(math.sin(rad), 8) if angle else 0
    quat_w = round(math.cos(rad), 8) if angle else 1
    data.append({
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {},
        '_parent': ref(parent_id),
        '_children': [],
        '_active': active,
        '_components': [],
        '_prefab': None,
        '_lpos': {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': 0},
        '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': quat_z, 'w': quat_w},
        '_lscale': {'__type__': 'cc.Vec3', 'x': 1, 'y': 1, 'z': 1},
        '_mobility': 0,
        '_layer': UI_2D,
        '_euler': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': angle},
        '_id': '',
    })
    data[parent_id]['_children'].append(ref(node_id))
    append_component(data, node_id, f'chest-entry-fx/{name}/UITransform', {
        '__type__': 'cc.UITransform',
        '_contentSize': {'__type__': 'cc.Size', 'width': width, 'height': height},
        '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
    })
    return node_id


def add_sprite(data: list, node_id: int, name: str, frame_uuid: str, color: tuple) -> int:
    return append_component(data, node_id, f'chest-entry-fx/{name}/Sprite', {
        '__type__': 'cc.Sprite',
        '_customMaterial': None,
        '_srcBlendFactor': 2,
        '_dstBlendFactor': 4,
        '_color': {'__type__': 'cc.Color', 'r': color[0], 'g': color[1], 'b': color[2], 'a': color[3]},
        '_spriteFrame': {'__uuid__': frame_uuid, '__expectedType__': 'cc.SpriteFrame'},
        '_type': 0,
        '_fillType': 0,
        '_sizeMode': 0,
        '_fillCenter': {'__type__': 'cc.Vec2', 'x': 0, 'y': 0},
        '_fillStart': 0,
        '_fillRange': 0,
        '_isTrimmedMode': False,
        '_useGrayscale': False,
        '_atlas': None,
    })


def add_mask(data: list, node_id: int, name: str) -> int:
    return append_component(data, node_id, f'chest-entry-fx/{name}/Mask', {
        '__type__': 'cc.Mask',
        '_type': 3,
        '_inverted': False,
        '_segments': 64,
        '_alphaThreshold': 0.1,
    })


def add_uiopacity(data: list, node_id: int, name: str) -> int:
    return append_component(data, node_id, f'chest-entry-fx/{name}/UIOpacity', {
        '__type__': 'cc.UIOpacity',
        '_opacity': 255,
    })


def seal_node(data: list, node_id: int, name: str) -> None:
    info_id = len(data)
    data.append({
        '__type__': 'cc.PrefabInfo',
        'root': ref(PREFAB_ROOT_ID),
        'asset': ref(PREFAB_ASSET_ID),
        'fileId': file_id(f'chest-entry-fx/{name}/Node'),
        'instance': None,
        'targetOverrides': None,
        'nestedPrefabInstanceRoots': None,
    })
    data[node_id]['_prefab'] = ref(info_id)


def build_nodes(data: list) -> None:
    entry = data[ENTRY_NODE_ID]
    assert entry['__type__'] == 'cc.Node' and entry['_name'] == 'ChestEntry', '入口节点下标变了'
    assert not entry['_children'], 'ChestEntry 已有子节点，可能已打过补丁'

    halo = add_node(data, 'ChestFxHalo', ENTRY_NODE_ID, HALO_DIAMETER, HALO_DIAMETER, False)
    add_sprite(data, halo, 'ChestFxHalo', SOFT_GLOW_FRAME, HALO_COLOR)
    seal_node(data, halo, 'ChestFxHalo')

    glow = add_node(data, 'ChestFxGlow', ENTRY_NODE_ID, ENTRY_WIDTH, ENTRY_HEIGHT, False)
    add_sprite(data, glow, 'ChestFxGlow', HUD_CHEST_FRAME, GLOW_COLOR)
    seal_node(data, glow, 'ChestFxGlow')

    sweep_mask = add_node(data, 'ChestFxSweepMask', ENTRY_NODE_ID, ENTRY_WIDTH, ENTRY_HEIGHT, False)
    add_sprite(data, sweep_mask, 'ChestFxSweepMask', HUD_CHEST_FRAME, (255, 255, 255, 255))
    add_mask(data, sweep_mask, 'ChestFxSweepMask')
    seal_node(data, sweep_mask, 'ChestFxSweepMask')

    sweep = add_node(
        data, 'ChestFxSweep', sweep_mask, SWEEP_WIDTH, SWEEP_HEIGHT, False, angle=SWEEP_ANGLE,
    )
    add_uiopacity(data, sweep, 'ChestFxSweep')
    seal_node(data, sweep, 'ChestFxSweep')

    for index, (band_width, alpha_scale) in enumerate(SWEEP_BANDS):
        band_name = f'ChestFxSweepBand_{index}'
        band = add_node(data, band_name, sweep, band_width, SWEEP_HEIGHT, True)
        alpha = round(SWEEP_ALPHA_MAX * alpha_scale)
        add_sprite(data, band, band_name, WHITE_FRAME, (RGB[0], RGB[1], RGB[2], alpha))
        seal_node(data, band, band_name)

    sparks = add_node(data, 'ChestFxSparks', ENTRY_NODE_ID, ENTRY_WIDTH, ENTRY_HEIGHT, False)
    seal_node(data, sparks, 'ChestFxSparks')
    half_w = ENTRY_WIDTH / 2
    half_h = ENTRY_HEIGHT / 2
    for index in range(SPARK_COUNT):
        slot = index % 3
        column = -0.82 if slot == 0 else (0.0 if slot == 1 else 0.82)
        row = -0.28 if index < 3 else 0.12
        spark_name = f'ChestFxSpark_{index}'
        spark = add_node(
            data, spark_name, sparks, SPARK_DIAMETER, SPARK_DIAMETER, False,
            x=round(half_w * column, 4), y=round(half_h * row, 4),
        )
        add_sprite(data, spark, spark_name, SOFT_GLOW_FRAME, SPARK_COLOR)
        seal_node(data, spark, spark_name)


def verify(data: list, before_len: int) -> None:
    assert data[ENTRY_NODE_ID]['_children'], 'ChestEntry 子节点没挂上'
    names = [data[item['__id__']]['_name'] for item in data[ENTRY_NODE_ID]['_children']]
    assert names == ['ChestFxHalo', 'ChestFxGlow', 'ChestFxSweepMask', 'ChestFxSparks'], names

    file_ids = [obj['fileId'] for obj in data
                if isinstance(obj, dict) and 'fileId' in obj
                and not (obj.get('__type__') == 'cc.PrefabInfo' and obj.get('instance'))]
    assert len(file_ids) == len(set(file_ids)), 'fileId 重复'
    own_infos = [obj for obj in data
                 if isinstance(obj, dict) and obj.get('__type__') == 'cc.PrefabInfo' and not obj.get('instance')]
    nodes = [obj for obj in data
             if isinstance(obj, dict) and obj.get('__type__') == 'cc.Node' and isinstance(obj.get('_children'), list)]
    assert len(own_infos) == len(nodes), '每个自有节点应恰好一个 cc.PrefabInfo'
    for obj in data[before_len:]:
        if isinstance(obj, dict) and obj.get('__type__') == 'cc.CompPrefabInfo':
            assert len(obj['fileId']) == 22, f"CompPrefabInfo.fileId 长度异常：{obj['fileId']}"

    def walk(value):
        if isinstance(value, list):
            for item in value:
                walk(item)
        elif isinstance(value, dict):
            if isinstance(value.get('__id__'), int):
                assert 0 <= value['__id__'] < len(data), f'悬空 __id__: {value}'
                return
            for key, item in value.items():
                if key.startswith('__') and key != '__prefab':
                    continue
                walk(item)

    walk(data)

    def node_id_by_name(name: str) -> int:
        found = [i for i, obj in enumerate(data[before_len:], start=before_len)
                 if isinstance(obj, dict) and obj.get('__type__') == 'cc.Node' and obj.get('_name') == name]
        assert len(found) == 1, f'{name} 数量异常：{len(found)}'
        return found[0]

    def node_by_name(name: str) -> dict:
        return data[node_id_by_name(name)]

    def comp_of(node: dict, comp_type: str) -> dict | None:
        for item in node['_components']:
            comp = data[item['__id__']]
            if comp.get('__type__') == comp_type:
                return comp
        return None

    for name in ['ChestFxHalo', 'ChestFxGlow', 'ChestFxSweepMask', 'ChestFxSweep', 'ChestFxSparks']:
        node = node_by_name(name)
        expected_parent = node_id_by_name('ChestFxSweepMask') if name == 'ChestFxSweep' else ENTRY_NODE_ID
        assert node['_parent']['__id__'] == expected_parent, f'{name} 挂错父节点'
        assert node['_layer'] == UI_2D
        transform = comp_of(node, 'cc.UITransform')
        assert transform and transform['_contentSize']['width'] > 0 and transform['_contentSize']['height'] > 0
        assert node['_prefab'] is not None and data[node['_prefab']['__id__']]['__type__'] == 'cc.PrefabInfo'

    mask_node = node_by_name('ChestFxSweepMask')
    mask = comp_of(mask_node, 'cc.Mask')
    assert mask and mask['_type'] == 3 and mask['_inverted'] is False and mask['_alphaThreshold'] == 0.1
    template = comp_of(mask_node, 'cc.Sprite')
    assert template and template['_spriteFrame']['__uuid__'] == HUD_CHEST_FRAME
    assert template['_sizeMode'] == 0 and template['_isTrimmedMode'] is False

    sweep = node_by_name('ChestFxSweep')
    assert comp_of(sweep, 'cc.UIOpacity') is not None
    assert sweep['_euler']['z'] == SWEEP_ANGLE
    assert len(sweep['_children']) == len(SWEEP_BANDS)

    sparks = node_by_name('ChestFxSparks')
    assert len(sparks['_children']) == SPARK_COUNT
    for index in range(SPARK_COUNT):
        spark = data[sparks['_children'][index]['__id__']]
        assert spark['_name'] == f'ChestFxSpark_{index}' and spark['_active'] is False


def main() -> None:
    data = json.loads(PREFAB.read_text(encoding='utf-8'))
    before_len = len(data)
    build_nodes(data)
    verify(data, before_len)
    text = json.dumps(data, ensure_ascii=False, indent=2)
    with open(PREFAB, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write(text)
    print(f'patched {PREFAB.name}: {before_len} -> {len(data)} objects (+{len(data) - before_len})')


if __name__ == '__main__':
    main()