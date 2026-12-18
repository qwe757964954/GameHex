"""给挑战页五张卡片挂「与底栏同一套」的锁图标（2026-12-09）。

为什么是这个做法
----------------
底栏未解锁格是 `TabButton` 那套：`lockIcon` 子节点 + `setEnabled` 把 icon / bg / label
压成 `COMMON_THEME_COLORS.tabDisabledTint`。挑战页卡片没有「图标 + 文字」的分离结构
（整张卡就是一张美术底图），所以复用同一张锁图、同一份压暗色，但锁**居中压在卡片上**：

    资源：assets/resources/image/main/chest/chest_lock.png
    帧：  94b007e5-77ea-433b-8ca8-8027d6d48d74@f9941   （31×40 原图）

卡片 684×187，`Title` / `Rewards` 都排在 x=184 的右半侧，中间是空的 ⇒ 锁 56×70 居中
（`(0, 0)`）正好落在美术与文字之间，不压任何文字。锁图是卡片的**最后一个子节点**，
保证画在底图和奖励图标之上。

结构：

    Cards
    ├─ Equipment …  （已有）
    └─ 每张卡下新增
       └─ LockIcon     Sprite，默认 _active=false（解锁态），由 AdventurePage 开关

`AdventurePage` 按**节点名**取锁节点（与 `RoleNavItem` 取 `icon` / `title` 同一手法），
所以这里不需要回写任何组件引用 —— 少一处 Inspector 绑定，也就少一处会漏的地方。

幂等：已经插过就不重建；`--check` 只校验（数量 + 尺寸 + 位置）。

    python tools/ui/add_adventure_lock.py
    python tools/ui/add_adventure_lock.py --check
"""
from __future__ import annotations

import hashlib
import io
import json
import sys

PREFAB = 'assets/bundles/main-pages/ui/adventure/AdventurePage.prefab'
CARDS_NODE_NAME = 'Cards'
NODE_NAME = 'LockIcon'

# 底栏 TabButton / 角色页 RoleNavItem 用的同一张锁图。
LOCK_FRAME = '94b007e5-77ea-433b-8ca8-8027d6d48d74@f9941'
LOCK_W = 56
LOCK_H = 70
LOCK_X = 0
LOCK_Y = 0
# 卡片数（装备副本 / 城墙副本 / 金矿副本 / 排位赛 / 体力领取）。
CARD_COUNT = 5
UI_2D_LAYER = 33554432


def stable_file_id(seed: str) -> str:
    """确定性 fileId，重跑得到同一个 id（与 tools/ui/add_role_nav_lock.py 同款）。"""
    return hashlib.sha1(f'pow-adventure-lock:{seed}'.encode('utf8')).hexdigest()[:22]


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def make_node(name: str, parent: int, components: list, prefab_info: int) -> dict:
    return {
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {},
        '_parent': {'__id__': parent},
        '_children': [],
        '_active': False,
        '_components': [{'__id__': c} for c in components],
        '_prefab': {'__id__': prefab_info},
        '_lpos': vec3(LOCK_X, LOCK_Y),
        '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
        '_lscale': vec3(1, 1, 1),
        '_mobility': 0,
        '_layer': UI_2D_LAYER,
        '_euler': vec3(0, 0, 0),
        '_id': '',
    }


def make_uitransform(node_id: int, prefab_info: int) -> dict:
    return {
        '__type__': 'cc.UITransform',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': {'__id__': node_id},
        '_enabled': True,
        '__prefab': {'__id__': prefab_info},
        '_contentSize': {'__type__': 'cc.Size', 'width': LOCK_W, 'height': LOCK_H},
        '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
        '_id': '',
    }


def make_sprite(node_id: int, prefab_info: int) -> dict:
    return {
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
        '_color': {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255},
        '_spriteFrame': {'__uuid__': LOCK_FRAME, '__expectedType__': 'cc.SpriteFrame'},
        '_type': 0,
        '_sizeMode': 0,
        '_isTrimmedMode': False,
        '_useGrayscale': False,
        '_atlas': None,
        '_id': '',
    }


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


def build_lock(base: int, card_node: int, seed: str) -> tuple[list, int]:
    """返回（6 个对象, 锁节点下标）。"""
    node_id, ut_node, ut_info, sp_node, sp_info, node_info = range(base, base + 6)
    objects = [
        make_node(NODE_NAME, card_node, [ut_node, sp_node], node_info),
        make_uitransform(node_id, ut_info),
        comp_info(f'{seed}:uitransform'),
        make_sprite(node_id, sp_info),
        comp_info(f'{seed}:sprite'),
        prefab_info(seed),
    ]
    return objects, node_id


def card_nodes(objs: list) -> list[int]:
    """`Cards` 的子节点下标（顺序 = prefab 顺序 = `AdventurePage.cards` 顺序）。"""
    cards = next((i for i, o in enumerate(objs)
                  if isinstance(o, dict) and o.get('__type__') == 'cc.Node' and o.get('_name') == CARDS_NODE_NAME), None)
    if cards is None:
        raise SystemExit(f'{PREFAB} 里找不到 {CARDS_NODE_NAME} 节点')
    nodes = [ref['__id__'] for ref in objs[cards].get('_children', [])]
    if len(nodes) != CARD_COUNT:
        raise SystemExit(f'{CARDS_NODE_NAME} 子节点 {len(nodes)} 个，期望 {CARD_COUNT} 个，结构可能被改过')
    return nodes


def main() -> int:
    check_only = '--check' in sys.argv
    text = io.open(PREFAB, encoding='utf-8', newline='').read()
    got = text.count(f'"_name": "{NODE_NAME}"')
    if got not in (0, CARD_COUNT):
        print(f'{PREFAB}: {NODE_NAME} × {got}，既不是 0 也不是 {CARD_COUNT}，结构可能被改过，先人工确认')
        return 1

    objs = json.loads(text)
    nodes = card_nodes(objs)

    if got == CARD_COUNT:
        ok = True
        for index, node_id in enumerate(nodes):
            lock = next((objs[c['__id__']] for c in objs[node_id]['_children']
                         if objs[c['__id__']].get('_name') == NODE_NAME), None)
            if lock is None:
                print(f'  卡片 {index}: 缺 {NODE_NAME}  ✗')
                ok = False
                continue
            size = next(objs[c['__id__']] for c in lock['_components']
                        if objs[c['__id__']].get('__type__') == 'cc.UITransform')['_contentSize']
            pos = lock['_lpos']
            same = (size['width'], size['height'], pos['x'], pos['y'], lock['_active']) == \
                   (LOCK_W, LOCK_H, LOCK_X, LOCK_Y, False)
            ok = ok and same
            print(f'  卡片 {index}: {size["width"]}×{size["height"]} @ ({pos["x"]}, {pos["y"]}) '
                  f'active={lock["_active"]}' + ('' if same else '  ✗'))
        return 0 if ok else 1

    base = len(objs)
    for index, node_id in enumerate(nodes):
        children = objs[node_id].setdefault('_children', [])
        if any(objs[c['__id__']].get('_name') == NODE_NAME for c in children):
            raise SystemExit(f'卡片 {index} 下已有 {NODE_NAME}，与计数不一致，先人工确认')
        objects, lock_id = build_lock(base, node_id, f'card{index}')
        objs.extend(objects)
        base += len(objects)
        # 排最后 ⇒ 画在底图与奖励图标之上。
        children.append({'__id__': lock_id})

    if check_only:
        print(f'{PREFAB}: {NODE_NAME} × 0（期望 {CARD_COUNT}）')
        return 1
    out = json.dumps(objs, ensure_ascii=False, indent=2)
    io.open(PREFAB, 'w', encoding='utf-8', newline='').write(out + '\n')
    print(f'已给 {CARD_COUNT} 张卡片挂上 {NODE_NAME}（{LOCK_W}×{LOCK_H} 居中），新增对象 {CARD_COUNT * 6} 个')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
