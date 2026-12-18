"""给角色页左侧导航七格挂上「与底栏同一套」的锁图标（2026-12-08）。

为什么是这个做法
----------------
主界面底栏的未解锁格是 `TabButton` 那套：`lockIcon` 子节点 + `setEnabled` 把
icon / bg / label 压成 `COMMON_THEME_COLORS.tabDisabledTint`。角色页导航
（`RoleNavItem`）已经复用了同一个压暗色，但 prefab 里**没有锁节点**，所以只有变灰、
看不到锁。这里把底栏实际用的那张锁图原样搬过来，视觉才统一：

    资源：assets/resources/image/main/chest/chest_lock.png
    帧：  94b007e5-77ea-433b-8ca8-8027d6d48d74@f9941   （31×40 原图）

尺寸沿用底栏那张锁的观感，但**位置不再照 `TabButton` 等比换算**（老版把中心放在
`(17, 43)`，在 60×82 的格子里就是悬在图标正上方 33px 的空中 —— 截图里一眼就看着「飘」）。
现在的口径是「贴对应图标的右上角、与图标轻微重叠」：

    格子 anchor = (0,1)，原点在格子左上角，x 向右、y **向上**为正
    六个 60×82 的格子：icon 60×60 贴左上角 ⇒ 图标右上角 ≈ (60, 0)
    锁 16×20 中心取 (50, -4) ⇒ 右边缘 58（留 2px）、下边缘 -14
    ⇒ 锁的上 1/4 在格子外，下 3/4 压在图标右上角（≈图标高的 1/4）

神器格（`NavLeaderSkill`，62.4×67.2、icon 49.92×53.76 @ (7.2,-3.6)）的图标右上角是
`(57.12, -3.6)`，沿用同一条「相对图标右上角 -10 / -4」的偏移 ⇒ 中心 `(47.12, -7.6)`。

结构（与 `add_hex_respawn_badge.py` 同一套手写节点写法）：

    NavHero / NavMilitia / … / NavArtifact
    └─ LockIcon     Sprite，默认 _active=false（解锁态），由 RoleNavItem 开关

同时给七格的 `RoleNavItem` 组件补 `lockIcon` 引用。

幂等：已经插过就不重建，只把 `_lpos` 对齐到上表（位置是常量，改了常量重跑即可生效）；
`--check` 只校验（数量 + 每一格的位置）。

    python tools/ui/add_role_nav_lock.py
    python tools/ui/add_role_nav_lock.py --check
"""
from __future__ import annotations

import hashlib
import io
import json
import sys

PREFAB = 'assets/bundles/main-pages/ui/Role/Role.prefab'
NAV_ITEM_CID = 'assets/script/app/role/RoleNavItem.ts.meta'
NODE_NAME = 'LockIcon'

# 底栏 TabButton 用的锁帧（assets/resources/image/main/chest/chest_lock.png）。
LOCK_FRAME = '94b007e5-77ea-433b-8ca8-8027d6d48d74@f9941'
LOCK_W = 16
LOCK_H = 20
# 60×82 格子的锁中心：贴图标（60×60，左上角对齐）右上角、下沿压进图标 14px。
LOCK_X = 50
LOCK_Y = -4
# 神器格（`NavLeaderSkill`）图标内缩且尺寸不同，单独给一组中心点。
LOCK_POS_BY_NAV = {7: (47.12, -7.6)}
UI_2D_LAYER = 33554432


def lock_pos_of(nav_id: int) -> tuple[float, float]:
    """这一格锁的中心点（格子局部坐标，原点 = 格子左上角）。"""
    return LOCK_POS_BY_NAV.get(nav_id, (LOCK_X, LOCK_Y))


_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


def compress_uuid(uuid: str) -> str:
    """与引擎 `compressUuid` 同算法：前 5 个 hex 原样 + 每 3 个 hex（12bit）编 2 个 base64 字符。"""
    hex_s = uuid.replace('-', '')
    out = hex_s[:5]
    for i in range(9):
        value = int(hex_s[5 + i * 3: 8 + i * 3], 16)
        out += _ALPHABET[value >> 6] + _ALPHABET[value & 0x3f]
    return out


def stable_file_id(seed: str) -> str:
    """确定性 fileId，重跑得到同一个 id（与 tools/ui/add_hex_respawn_badge.py 同款）。"""
    return hashlib.sha1(f'pow-role-nav-lock:{seed}'.encode('utf8')).hexdigest()[:22]


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def make_node(name: str, parent: int, components: list, prefab_info: int,
              active: bool, x: float, y: float) -> dict:
    return {
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {},
        '_parent': {'__id__': parent},
        '_children': [],
        '_active': active,
        '_components': [{'__id__': c} for c in components],
        '_prefab': {'__id__': prefab_info},
        '_lpos': vec3(x, y),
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


def build_lock(base: int, nav_node: int, seed: str, nav_id: int) -> tuple[list, int]:
    """返回（6 个对象, 锁节点下标）。"""
    node_id, ut_node, ut_info, sp_node, sp_info, node_info = range(base, base + 6)
    x, y = lock_pos_of(nav_id)
    objects = [
        make_node(NODE_NAME, nav_node, [ut_node, sp_node], node_info, False, x, y),
        make_uitransform(node_id, ut_info),
        comp_info(f'{seed}:uitransform'),
        make_sprite(node_id, sp_info),
        comp_info(f'{seed}:sprite'),
        prefab_info(seed),
    ]
    return objects, node_id


def realign_locks(objs: list, nav_components: list) -> list:
    """把已存在的锁节点挪到 `lock_pos_of()` 的中心点；返回被改动的 navId。"""
    moved = []
    for nav_id, comp_idx in nav_components:
        lock_ref = objs[comp_idx].get('lockIcon')
        if not lock_ref:
            raise SystemExit(f'navId {nav_id} 有 {NODE_NAME} 节点但组件没绑 lockIcon，先人工确认结构')
        node = objs[lock_ref['__id__']]
        x, y = lock_pos_of(nav_id)
        pos = node['_lpos']
        if pos['x'] == x and pos['y'] == y:
            continue
        pos['x'] = x
        pos['y'] = y
        moved.append(nav_id)
    return moved


def read_nav_components(objs: list, cid: str) -> list:
    """navId → 组件对象下标（顺序即 prefab 里 navItems 的顺序，不依赖节点名）。"""
    nav_components = [
        (int(o.get('navId', 0)), i)
        for i, o in enumerate(objs)
        if isinstance(o, dict) and o.get('__type__') == cid
    ]
    nav_components.sort()
    assert len(nav_components) == 7, f'RoleNavItem 组件数 {len(nav_components)}，期望 7'
    return nav_components


def main() -> int:
    check_only = '--check' in sys.argv
    text = io.open(PREFAB, encoding='utf-8', newline='').read()
    got = text.count(f'"_name": "{NODE_NAME}"')
    if got not in (0, 7):
        print(f'{PREFAB}: {NODE_NAME} × {got}，既不是 0 也不是 7，结构可能被改过，先人工确认')
        return 1

    objs = json.loads(text)
    cid = compress_uuid(json.load(io.open(NAV_ITEM_CID, encoding='utf-8'))['uuid'])
    nav_components = read_nav_components(objs, cid)

    if got == 7:
        if check_only:
            ok = True
            for nav_id, comp_idx in nav_components:
                node = objs[objs[comp_idx]['lockIcon']['__id__']]
                pos = node['_lpos']
                want = lock_pos_of(nav_id)
                same = pos['x'] == want[0] and pos['y'] == want[1]
                ok = ok and same
                print(f'  navId {nav_id}: ({pos["x"]}, {pos["y"]}) 期望 {want}' + ('' if same else '  ✗'))
            return 0 if ok else 1
        moved = realign_locks(objs, nav_components)
        if not moved:
            print(f'{NODE_NAME} × 7 已在位（{LOCK_W}×{LOCK_H} @ {LOCK_X},{LOCK_Y}），无需改动')
            return 0
        io.open(PREFAB, 'w', encoding='utf-8', newline='').write(
            json.dumps(objs, ensure_ascii=False, indent=2) + '\n')
        print(f'已把 {len(moved)} 格的 {NODE_NAME} 挪到图标右上角：navId {moved}')
        return 0

    base = len(objs)
    for seq, (nav_id, comp_idx) in enumerate(nav_components):
        comp = objs[comp_idx]
        nav_node = comp['node']['__id__']
        assert not comp.get('lockIcon'), f'navId {nav_id} 已绑 lockIcon，结构可能已改'
        children = objs[nav_node].setdefault('_children', [])
        assert not any(objs[c['__id__']].get('_name') == NODE_NAME for c in children), \
            f'Nav(navId {nav_id}) 下已有 {NODE_NAME}'

        objects, lock_id = build_lock(base, nav_node, f'nav{nav_id}', nav_id)
        objs.extend(objects)
        base += len(objects)

        children.append({'__id__': lock_id})
        comp['lockIcon'] = {'__id__': lock_id}

    out = json.dumps(objs, ensure_ascii=False, indent=2)
    if check_only:
        print(f'{PREFAB}: {NODE_NAME} × 0（期望 7）')
        return 1
    io.open(PREFAB, 'w', encoding='utf-8', newline='').write(out + '\n')
    print(f'已给 7 格挂上 {NODE_NAME}（{LOCK_W}×{LOCK_H}，贴图标右上角），新增对象 {7 * 6} 个')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
