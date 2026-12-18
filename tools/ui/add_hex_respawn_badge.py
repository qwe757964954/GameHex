"""把「主角复活徽标」节点树插进 ZCGameHex.prefab（2026-12-02 第 81 批）。

结构（与 prefab 里 `HealthBar` / `Cooldown` 同一套写法，逐字段对齐既有节点）：

    ZCGameHex
    └─ RespawnBadge        (空节点，默认 _active=false，位置在基地上方)
       ├─ Ring             Sprite FILLED / RADIAL，jindutiao_01 染绿 = 复活进度环
       └─ Head             Sprite SIMPLE，image/gameui/tx_01 = 主角头像（默认皮肤）

为什么用脚本而不是手改 JSON：fileId 必须是确定性派生（`sha1(seed)[:22]`，与本文件里
既有 fileId 同为 22 位小写十六进制），手敲会每次都不一样，SVN 里就成了一份看不懂的 diff。
重复执行是幂等的：已经插过就直接退出。

    python tools/ui/add_hex_respawn_badge.py            # 真正写入
    python tools/ui/add_hex_respawn_badge.py --check    # 只校验节点在不在
"""
from __future__ import annotations

import hashlib
import io
import json
import sys

PREFAB = 'assets/bundles/battle/ui/ZCGameHex.prefab'
NODE_NAME = 'RespawnBadge'

# 头像（默认皮肤 tx_01）与进度环（jindutiao_01，神器充能同款）的 spriteFrame 子资源。
HEAD_FRAME = '397d8465-a840-45ae-8462-5eb2c8e57ead@f9941'
RING_FRAME = 'd5c69f90-8aa4-4c24-8cc0-66ea05fe7a1c@f9941'
# 徽标落点只是编辑器里的默认值：运行时由 `ZCHexView.placeRespawnBadge` 按
# 「建筑可见顶 + 2px + 半个徽标」现算（`base_main` 归一后顶边 ≈ 46.8 ⇒ 圆心 ≈ 70.8）。
BADGE_Y = 71
# 尺寸口径（2026-12-04 同事实测后修订）：「和生产倒计时的 UI 圈大小相近，略大 10%」——
# 生产 / 建造倒计时圈是 `Cooldown`（`jindu_02`，39×40）⇒ 外径 44、头像 40（等大）。
HEAD_SIZE = 40
RING_SIZE = 44
UI_2D_LAYER = 33554432
# 🔴 素材是纯黄 (252,229,0)，染色是**乘算** ⇒ 蓝色通道乘什么都还是 0，只能得到黄绿色 (#77DA00)。
# 想让环变纯绿（带蓝通道）必须让美术出图，或另做一张换色贴图，别在这里继续调数字。
RING_TINT = {'__type__': 'cc.Color', 'r': 120, 'g': 243, 'b': 255, 'a': 255}


def stable_file_id(seed: str) -> str:
    """确定性 fileId：同一个名字重跑得到同一个 id（与 tools/fx/build_card_bullet_fx.py 同款）。"""
    return hashlib.sha1(f'pow-hex-respawn:{seed}'.encode('utf8')).hexdigest()[:22]


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def node(name: str, parent: int, children: list, components: list, prefab_info: int,
         active: bool, y: float = 0) -> dict:
    return {
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {},
        '_parent': {'__id__': parent},
        '_children': [{'__id__': c} for c in children],
        '_active': active,
        '_components': [{'__id__': c} for c in components],
        '_prefab': {'__id__': prefab_info},
        '_lpos': vec3(0, y),
        '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
        '_lscale': vec3(1, 1, 1),
        '_mobility': 0,
        '_layer': UI_2D_LAYER,
        '_euler': vec3(0, 0, 0),
        '_id': '',
    }


def uitransform(node_id: int, prefab_info: int, size: float) -> dict:
    return {
        '__type__': 'cc.UITransform',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': {'__id__': node_id},
        '_enabled': True,
        '__prefab': {'__id__': prefab_info},
        '_contentSize': {'__type__': 'cc.Size', 'width': size, 'height': size},
        '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
        '_id': '',
    }


def sprite(node_id: int, prefab_info: int, frame: str, *, filled: bool,
           color: dict | None = None) -> dict:
    body = {
        '__type__': 'cc.Sprite',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': {'__id__': node_id},
        '_enabled': True,
        '__prefab': {'__id__': prefab_info},
        '_customMaterial': None,
        '_srcBlendFactor': 2,
        '_dstBlendFactor': 4,
        '_color': color or {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255},
        '_spriteFrame': {'__uuid__': frame, '__expectedType__': 'cc.SpriteFrame'},
        '_type': 3 if filled else 0,
    }
    if filled:
        body.update({
            '_fillType': 2,
            '_sizeMode': 0,
            '_fillCenter': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
            # 0.25 = 从正上方起画；与神器充能环同一口径，环才会从 12 点方向顺时针长。
            '_fillStart': 0.25,
            '_fillRange': 0,
        })
    else:
        body.update({'_sizeMode': 0})
    body.update({'_isTrimmedMode': False, '_useGrayscale': False, '_atlas': None, '_id': ''})
    return body


def comp_info(seed: str) -> dict:
    return {'__type__': 'cc.CompPrefabInfo', 'fileId': stable_file_id(seed)}


def prefab_info(seed: str) -> dict:
    return {
        '__type__': 'cc.PrefabInfo',
        'root': {'__id__': 1},
        'asset': {'__id__': 0},
        'fileId': stable_file_id(seed),
        'instance': None,
        'targetOverrides': None,
    }


def build_objects(base: int) -> tuple[list, dict]:
    """返回（追加到数组末尾的对象列表, 视图组件要绑的 id）。"""
    badge_uitransform = base + 1
    badge_uti_info = base + 2
    badge_info = base + 3
    ring_node = base + 4
    ring_uitransform = base + 5
    ring_uti_info = base + 6
    ring_sprite = base + 7
    ring_sprite_info = base + 8
    ring_info = base + 9
    head_node = base + 10
    head_uitransform = base + 11
    head_uti_info = base + 12
    head_sprite = base + 13
    head_sprite_info = base + 14
    head_info = base + 15

    objects = [
        # 根：空节点，只做定位锚点；默认关着，由 `ZCHexView.renderCaptainRespawn` 开。
        node(NODE_NAME, 1, [ring_node, head_node], [badge_uitransform], badge_info, False, BADGE_Y),
        uitransform(base, badge_uti_info, RING_SIZE),
        comp_info('badge:uitransform'),
        prefab_info('badge'),
        # Ring 先于 Head ⇒ 环画在头像下面（环是外圈，视觉上谁上谁都行，但排在后面会被头像压住内沿）。
        node('Ring', base, [], [ring_uitransform, ring_sprite], ring_info, True),
        uitransform(ring_node, ring_uti_info, RING_SIZE),
        comp_info('ring:uitransform'),
        sprite(ring_node, ring_sprite_info, RING_FRAME, filled=True, color=RING_TINT),
        comp_info('ring:sprite'),
        prefab_info('ring'),
        node('Head', base, [], [head_uitransform, head_sprite], head_info, True),
        uitransform(head_node, head_uti_info, HEAD_SIZE),
        comp_info('head:uitransform'),
        sprite(head_node, head_sprite_info, HEAD_FRAME, filled=False),
        comp_info('head:sprite'),
        prefab_info('head'),
    ]
    return objects, {
        'node': base,
        'ring': ring_sprite,
        'head': head_sprite,
    }


def main() -> int:
    check_only = '--check' in sys.argv
    text = io.open(PREFAB, encoding='utf-8').read()
    present = f'"_name": "{NODE_NAME}"' in text
    if check_only:
        print('RespawnBadge', '已存在' if present else '缺失')
        return 0 if present else 1
    if present:
        print('已存在 RespawnBadge，跳过（幂等）')
        return 0

    data = json.loads(text)
    base = len(data)
    objects, refs = build_objects(base)

    # ① 根节点 _children 末尾挂上徽标（用整段文本定位，避免动到别的节点的同名数组）。
    tail = '      {\n        "__id__": 93\n      }\n    ],\n    "_active": true,'
    assert text.count(tail) == 1, '根节点 children 尾部锚点不唯一，prefab 结构可能已变'
    text = text.replace(tail, f'      {{\n        "__id__": 93\n      }},\n      {{\n        "__id__": {refs["node"]}\n      }}\n    ],\n    "_active": true,')

    # ② 视图组件补四个引用（名字与 `ZCHexView` 的 @property 一一对应）。
    anchor = '    "monsterGround": {\n      "__id__": 112\n    }\n  },'
    assert text.count(anchor) == 1, 'ZCHexView 组件尾锚点不唯一'
    text = text.replace(anchor, '    "monsterGround": {\n      "__id__": 112\n    },\n'
                                f'    "respawnBadge": {{\n      "__id__": {refs["node"]}\n    }},\n'
                                f'    "respawnRing": {{\n      "__id__": {refs["ring"]}\n    }},\n'
                                f'    "respawnHead": {{\n      "__id__": {refs["head"]}\n    }},\n'
                                '    "respawnHeadFrame": {\n'
                                f'      "__uuid__": "{HEAD_FRAME}",\n'
                                '      "__expectedType__": "cc.SpriteFrame"\n'
                                '    }\n  },')

    # ③ 末尾追加新对象（保持 2 空格缩进 / 数组元素之间的逗号）。
    # 逐个对象序列化再拼：直接把整个 list 丢进 json.dumps 会在数组里嵌一层数组。
    body = ',\n'.join(
        '\n'.join('  ' + line for line in json.dumps(obj, ensure_ascii=False, indent=2).split('\n'))
        for obj in objects
    )
    stripped = text.rstrip()
    assert stripped.endswith(']'), 'prefab 结尾不是数组'
    text = stripped[:-1].rstrip() + ',\n' + body + '\n]\n'

    io.open(PREFAB, 'w', encoding='utf-8', newline='').write(text)
    print(f'已插入 {NODE_NAME}，新对象 {len(objects)} 个（{base}..{base + len(objects) - 1}）')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
