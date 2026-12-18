"""生成「神器发动横栏」预制体：assets/bundles/battle/ui/ZCGameArtifactBanner.prefab（2026-12-04）。

需求：敌方玩家放全屏序列帧神器时不再播特效，改用一条横幅通报
「玩家名 使用了神器 【神器名】」，底板与头像盘按席位取本色、并带上该玩家的头像。

结构与 `ZCGameKillBanner.prefab` 同源（同高 70、同 Slant 抬头 2.1°、同 `kill_banner_01..04`
四色底图、同 `zd_txk_01..04` 四色头像盘）：

    ZCGameArtifactBanner      UITransform + UIOpacity + ZCGameArtifactBannerView
    ├─ Slant                  (抬头 2.1°)
    │  ├─ Plate               Sprite CUSTOM / 不裁边，按 owner 换图
    │  └─ Name                Label 白字 + 深藏青描边，SHRINK 不换行
    └─ Portrait               (不跟着抬头转；排 Slant 之后 ⇒ 画在底板之上)
       ├─ Disc                Sprite CUSTOM，zd_txk 圆盘，按 owner 换图
       └─ Head                Sprite CUSTOM + CircleAvatar 圆裁，头像帧由视图注入

fileId 必须是确定性派生（`sha1(seed)[:22]`，与仓库里既有 22 位 fileId 同规格）：
手敲会每次都不一样，SVN 里就成了一份看不懂的 diff。

    python tools/ui/build_artifact_banner_prefab.py            # 写入（覆盖）
    python tools/ui/build_artifact_banner_prefab.py --check    # 只校验结构
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import sys

OUT = 'assets/bundles/battle/ui/ZCGameArtifactBanner.prefab'
META = OUT + '.meta'
SCRIPT_META = 'assets/script/app/zcds/view/ZCGameArtifactBannerView.ts.meta'
# 圆裁组件（Head 上那个）：与击杀横栏 / 传说卡横幅用的同一个脚本。
AVATAR_META = 'assets/script/engine/CircleAvatar.ts.meta'
# 预制体资源自身的 uuid：只在 meta 里出现一次，之后由引擎沿用（别重跑换值）。
PREFAB_UUID = 'e4c1b7a2-5f36-4d8b-9c60-2a7d51f0b934'

# 四色底图（720×70）：与击杀横栏同一套，按色相对齐 蓝 02 / 红 01 / 黄 04 / 紫 03。
PLATE = {
    'player': 'd90770d4-6171-4365-8ac9-c82b9f3d4401@f9941',
    'enemy': 'da9af101-bf43-42b2-9dde-19e0e823527c@f9941',
    'enemy2': 'd572796a-7768-4c81-930c-60f3017d91ad@f9941',
    'enemy3': 'bb882519-9edf-4e1c-9068-b4af8753084e@f9941',
}
# 四色头像盘（zd_txk_01..04）：按席位 01 / 02 / 03 / 04（与底板映射方向相反，见 kill_banner）。
DISC = {
    'player': '5bdecc50-0c1b-4e44-b9b2-6ca5935a67fe@f9941',
    'enemy': '972fe43f-1edf-460a-9b2e-9fb5019e1147@f9941',
    'enemy2': 'b19e4645-1f8b-4854-9a69-f766092fef6f@f9941',
    'enemy3': '3bc19b79-8270-48e8-a088-116d94979810@f9941',
}
UI_2D_LAYER = 33554432
BANNER_SIZE = (720, 70)
# 文字区：左起 218、右留 20 ⇒ 482 宽，中心 x = (−360+218 + 360−20)/2 = 99。
TEXT_SIZE = (482, 44)
TEXT_CENTER_X = 99
PORTRAIT_SIZE = 88
HEAD_SIZE = 74
SLANT_DEGREES = 2.1
PLACEHOLDER = '茶味孤笛 使用了神器 【希瓦的守护】'
OUTLINE = {'__type__': 'cc.Color', 'r': 7, 'g': 22, 'b': 60, 'a': 255}


def stable_file_id(seed: str) -> str:
    """确定性 fileId：同一个名字重跑得到同一个 id（与 tools/ui/add_hex_respawn_badge.py 同款）。"""
    return hashlib.sha1(f'pow-artifact-banner:{seed}'.encode('utf8')).hexdigest()[:22]


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def quat_from_z_degrees(degrees: float) -> dict:
    import math
    half = math.radians(degrees) / 2
    return {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': round(math.sin(half), 6), 'w': round(math.cos(half), 6)}


def node(name: str, parent: int | None, children: list, components: list, prefab_info: int,
         *, size: tuple, pos: tuple = (0, 0), euler: float = 0) -> dict:
    return {
        '__type__': 'cc.Node',
        '_name': name,
        '_objFlags': 0,
        '__editorExtras__': {},
        '_parent': {'__id__': parent} if parent is not None else None,
        '_children': [{'__id__': c} for c in children],
        '_active': True,
        '_components': [{'__id__': c} for c in components],
        '_prefab': {'__id__': prefab_info},
        '_lpos': vec3(pos[0], pos[1]),
        '_lrot': quat_from_z_degrees(euler),
        '_lscale': vec3(1, 1, 1),
        '_mobility': 0,
        '_layer': UI_2D_LAYER,
        '_euler': vec3(0, 0, euler),
        '_id': '',
    }


def uitransform(node_id: int, prefab_info: int, size: tuple) -> dict:
    return {
        '__type__': 'cc.UITransform',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        'node': {'__id__': node_id},
        '_enabled': True,
        '__prefab': {'__id__': prefab_info},
        '_contentSize': {'__type__': 'cc.Size', 'width': size[0], 'height': size[1]},
        '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
        '_id': '',
    }


def sprite(node_id: int, prefab_info: int, frame: str | None) -> dict:
    return {
        '__type__': 'cc.Sprite',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_enabled': True,
        '_customMaterial': None,
        '_srcBlendFactor': 2,
        '_dstBlendFactor': 4,
        '_color': {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255},
        '_spriteFrame': {'__uuid__': frame, '__expectedType__': 'cc.SpriteFrame'} if frame else None,
        # CUSTOM：尺寸由视图按层宽 / 席位写（底板 720 × 1.16、盘 88 / 77），不跟图走。
        '_type': 0,
        '_fillType': 0,
        '_sizeMode': 0,
        '_fillCenter': {'__type__': 'cc.Vec2', 'x': 0, 'y': 0},
        '_fillStart': 0,
        '_fillRange': 0,
        # meta trimType = auto 会裁掉两端透明斜切 ⇒ CUSTOM 满铺时左右各少一截，必须关。
        '_isTrimmedMode': False,
        '_useGrayscale': False,
        '_atlas': None,
        '_id': '',
        'node': {'__id__': node_id},
        '__prefab': {'__id__': prefab_info},
    }


def label(node_id: int, prefab_info: int) -> dict:
    return {
        '__type__': 'cc.Label',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_enabled': True,
        '_customMaterial': None,
        '_srcBlendFactor': 2,
        '_dstBlendFactor': 4,
        '_color': {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255},
        '_string': PLACEHOLDER,
        # 居中：文字区已经让开头像盘（左起 218），区内居中。
        '_horizontalAlign': 1,
        '_verticalAlign': 1,
        '_actualFontSize': 34,
        '_fontSize': 34,
        '_fontFamily': 'Arial',
        '_lineHeight': 44,
        # SHRINK：神器名 + 长昵称超宽时缩字号，不换行（同击杀横栏）。
        '_overflow': 2,
        '_enableWrapText': False,
        '_font': None,
        '_isSystemFontUsed': True,
        '_spacingX': 0,
        '_isItalic': False,
        '_isBold': True,
        '_isUnderline': False,
        '_underlineHeight': 2,
        '_cacheMode': 0,
        '_enableOutline': True,
        '_outlineColor': OUTLINE,
        '_outlineWidth': 3,
        '_enableShadow': False,
        '_shadowColor': {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 255},
        '_shadowOffset': {'__type__': 'cc.Vec2', 'x': 2, 'y': 2},
        '_shadowBlur': 2,
        '_id': '',
        'node': {'__id__': node_id},
        '__prefab': {'__id__': prefab_info},
    }


def circle_avatar(cid: str, node_id: int, prefab_info: int) -> dict:
    return {
        '__type__': cid,
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_enabled': True,
        'radius': 0.5,
        'feather': 0.4,
        'cover': True,
        '_id': '',
        'node': {'__id__': node_id},
        '__prefab': {'__id__': prefab_info},
    }


def ui_opacity(node_id: int, prefab_info: int) -> dict:
    return {
        '__type__': 'cc.UIOpacity',
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_enabled': True,
        '_opacity': 255,
        '_id': '',
        'node': {'__id__': node_id},
        '__prefab': {'__id__': prefab_info},
    }


def comp_info(seed: str) -> dict:
    return {'__type__': 'cc.CompPrefabInfo', 'fileId': stable_file_id(seed)}


def prefab_info(seed: str, parent_id: int | None) -> dict:
    body = {
        '__type__': 'cc.PrefabInfo',
        'root': {'__id__': 1},
        'asset': {'__id__': 0},
        'fileId': stable_file_id(seed),
        'instance': None,
        'targetOverrides': None,
    }
    if parent_id is not None:
        body['parent'] = {'__id__': parent_id}
    return body


def script_cid(uuid: str) -> str:
    """uuid → 23 位压缩 cid（Cocos 脚本组件的 `__type__`）。"""
    b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    s = uuid.replace('-', '')
    assert len(s) == 32, uuid
    out = s[:5]
    for i in range(5, 32, 3):
        a, b, c = (int(s[i], 16), int(s[i + 1], 16), int(s[i + 2], 16))
        out += b64[(a << 2) | (b >> 2)] + b64[((b & 3) << 4) | c]
    return out


def build(view_cid: str, avatar_cid: str) -> list:
    objects: list = []
    idx = {}

    def push(key: str, obj: dict) -> int:
        idx[key] = len(objects)
        objects.append(obj)
        return idx[key]

    # 0 资源头
    push('asset', {
        '__type__': 'cc.Prefab',
        '_name': 'ZCGameArtifactBanner',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_native': '',
        'data': {'__id__': 1},
        'optimizationPolicy': 0,
        'persistent': False,
    })

    # 以下顺序固定；每个引用都先占位再回填，保证 __id__ 与写入顺序一致。
    push('root', {})
    push('root:uitransform', {})
    push('root:uitransform:info', comp_info('root:uitransform'))
    push('root:info', prefab_info('root', None))
    push('slant', {})
    push('slant:uitransform', {})
    push('slant:uitransform:info', comp_info('slant:uitransform'))
    push('slant:info', prefab_info('slant', 1))
    push('plate', {})
    push('plate:uitransform', {})
    push('plate:uitransform:info', comp_info('plate:uitransform'))
    push('plate:info', prefab_info('plate', 5))
    push('plate:sprite', {})
    push('plate:sprite:info', comp_info('plate:sprite'))
    push('name', {})
    push('name:uitransform', {})
    push('name:uitransform:info', comp_info('name:uitransform'))
    push('name:info', prefab_info('name', 5))
    push('name:label', {})
    push('name:label:info', comp_info('name:label'))
    push('portrait', {})
    push('portrait:uitransform', {})
    push('portrait:uitransform:info', comp_info('portrait:uitransform'))
    push('portrait:info', prefab_info('portrait', 1))
    push('disc', {})
    push('disc:uitransform', {})
    push('disc:uitransform:info', comp_info('disc:uitransform'))
    push('disc:info', prefab_info('disc', 21))
    push('disc:sprite', {})
    push('disc:sprite:info', comp_info('disc:sprite'))
    push('head', {})
    push('head:uitransform', {})
    push('head:uitransform:info', comp_info('head:uitransform'))
    push('head:info', prefab_info('head', 21))
    push('head:sprite', {})
    push('head:sprite:info', comp_info('head:sprite'))
    push('head:avatar', {})
    push('head:avatar:info', comp_info('head:avatar'))
    push('opacity', {})
    push('opacity:info', comp_info('opacity'))
    push('view', {})
    push('view:info', comp_info('view'))

    objects[idx['root']] = node('ZCGameArtifactBanner', None, [idx['slant'], idx['portrait']],
                                [idx['root:uitransform'], idx['opacity'], idx['view']],
                                idx['root:info'], size=BANNER_SIZE)
    objects[idx['root:uitransform']] = uitransform(idx['root'], idx['root:uitransform:info'], BANNER_SIZE)
    objects[idx['slant']] = node('Slant', idx['root'], [idx['plate'], idx['name']],
                                 [idx['slant:uitransform']], idx['slant:info'],
                                 size=BANNER_SIZE, euler=SLANT_DEGREES)
    objects[idx['slant:uitransform']] = uitransform(idx['slant'], idx['slant:uitransform:info'], BANNER_SIZE)
    objects[idx['plate']] = node('Plate', idx['slant'], [], [idx['plate:uitransform'], idx['plate:sprite']],
                                 idx['plate:info'], size=BANNER_SIZE)
    objects[idx['plate:uitransform']] = uitransform(idx['plate'], idx['plate:uitransform:info'], BANNER_SIZE)
    objects[idx['plate:sprite']] = sprite(idx['plate'], idx['plate:sprite:info'], PLATE['player'])
    objects[idx['name']] = node('Name', idx['slant'], [], [idx['name:uitransform'], idx['name:label']],
                                idx['name:info'], size=TEXT_SIZE, pos=(TEXT_CENTER_X, 0))
    objects[idx['name:uitransform']] = uitransform(idx['name'], idx['name:uitransform:info'], TEXT_SIZE)
    objects[idx['name:label']] = label(idx['name'], idx['name:label:info'])
    # 头像盘：挂在根上（不跟 Slant 抬头转），排 Slant 之后 ⇒ 压住底板。
    objects[idx['portrait']] = node('Portrait', idx['root'], [idx['disc'], idx['head']],
                                    [idx['portrait:uitransform']], idx['portrait:info'],
                                    size=(PORTRAIT_SIZE, PORTRAIT_SIZE), pos=(-360 + 160, 0))
    objects[idx['portrait:uitransform']] = uitransform(
        idx['portrait'], idx['portrait:uitransform:info'], (PORTRAIT_SIZE, PORTRAIT_SIZE))
    objects[idx['disc']] = node('Disc', idx['portrait'], [], [idx['disc:uitransform'], idx['disc:sprite']],
                                idx['disc:info'], size=(PORTRAIT_SIZE, PORTRAIT_SIZE))
    objects[idx['disc:uitransform']] = uitransform(
        idx['disc'], idx['disc:uitransform:info'], (PORTRAIT_SIZE, PORTRAIT_SIZE))
    objects[idx['disc:sprite']] = sprite(idx['disc'], idx['disc:sprite:info'], DISC['player'])
    objects[idx['head']] = node('Head', idx['portrait'], [],
                                [idx['head:uitransform'], idx['head:sprite'], idx['head:avatar']],
                                idx['head:info'], size=(HEAD_SIZE, HEAD_SIZE))
    objects[idx['head:uitransform']] = uitransform(
        idx['head'], idx['head:uitransform:info'], (HEAD_SIZE, HEAD_SIZE))
    # 头像帧原先没有：运行时由视图按 owner 注入，取不到就只留圆盘（`enabled = false`）。
    objects[idx['head:sprite']] = sprite(idx['head'], idx['head:sprite:info'], None)
    objects[idx['head:avatar']] = circle_avatar(avatar_cid, idx['head'], idx['head:avatar:info'])
    objects[idx['opacity']] = ui_opacity(idx['root'], idx['opacity:info'])
    objects[idx['view']] = {
        '__type__': view_cid,
        '_name': '',
        '_objFlags': 0,
        '__editorExtras__': {},
        '_enabled': True,
        '_id': '',
        'bannerOpacity': {'__id__': idx['opacity']},
        'slantNode': {'__id__': idx['slant']},
        'plateSprite': {'__id__': idx['plate:sprite']},
        'nameLabel': {'__id__': idx['name:label']},
        'portraitNode': {'__id__': idx['portrait']},
        'discSprite': {'__id__': idx['disc:sprite']},
        'headSprite': {'__id__': idx['head:sprite']},
        'platePlayer': {'__uuid__': PLATE['player'], '__expectedType__': 'cc.SpriteFrame'},
        'plateEnemy': {'__uuid__': PLATE['enemy'], '__expectedType__': 'cc.SpriteFrame'},
        'plateEnemy2': {'__uuid__': PLATE['enemy2'], '__expectedType__': 'cc.SpriteFrame'},
        'plateEnemy3': {'__uuid__': PLATE['enemy3'], '__expectedType__': 'cc.SpriteFrame'},
        'discPlayer': {'__uuid__': DISC['player'], '__expectedType__': 'cc.SpriteFrame'},
        'discEnemy': {'__uuid__': DISC['enemy'], '__expectedType__': 'cc.SpriteFrame'},
        'discEnemy2': {'__uuid__': DISC['enemy2'], '__expectedType__': 'cc.SpriteFrame'},
        'discEnemy3': {'__uuid__': DISC['enemy3'], '__expectedType__': 'cc.SpriteFrame'},
        'node': {'__id__': idx['root']},
        '__prefab': {'__id__': idx['view:info']},
    }
    return objects


def main() -> int:
    script_uuid = json.load(io.open(SCRIPT_META, encoding='utf-8'))['uuid']
    avatar_uuid = json.load(io.open(AVATAR_META, encoding='utf-8'))['uuid']
    view_cid = script_cid(script_uuid)
    avatar_cid = script_cid(avatar_uuid)
    objects = build(view_cid, avatar_cid)

    if '--check' in sys.argv:
        if not os.path.exists(OUT):
            print('缺失', OUT)
            return 1
        data = json.load(io.open(OUT, encoding='utf-8'))
        nodes = [o for o in data if o.get('__type__') == 'cc.Node']
        ok = (len(data) == len(objects) and data[-2]['__type__'] == view_cid
              and len(nodes) == 7
              and any(o.get('__type__') == avatar_cid for o in data))
        print(OUT, 'OK' if ok else '结构不符',
              f'obj={len(data)} nodes={len(nodes)} viewCid={view_cid} avatarCid={avatar_cid}')
        return 0 if ok else 1

    text = json.dumps(objects, ensure_ascii=False, indent=2) + '\n'
    io.open(OUT, 'w', encoding='utf-8', newline='').write(text)
    io.open(META, 'w', encoding='utf-8', newline='').write(json.dumps({
        'ver': '1.1.50',
        'importer': 'prefab',
        'imported': True,
        'uuid': PREFAB_UUID,
        'files': ['.json'],
        'subMetas': {},
        'userData': {'syncNodeName': 'ZCGameArtifactBanner'},
    }, ensure_ascii=False, indent=2) + '\n')
    print(f'已写入 {OUT}（{len(objects)} 个对象，视图 {view_cid}，圆裁 {avatar_cid}）')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
