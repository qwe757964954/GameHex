"""生成「解锁新功能」弹窗预制体（2026-12-18）。

    assets/bundles/main-pages/ui/featureUnlock/FeatureUnlocked.prefab

结构（720×1280 全屏，整屏点击关闭）：

    FeatureUnlocked           UITransform + Widget(全拉伸) + FeatureUnlockedPopupPage
    ├─ Dim                    Sprite(dot_white 染黑 alpha=150，与 ShowReward 的 Dim 一致，最底渲染)
    ├─ Touch                  UITransform + Widget(全拉伸) + Button(NONE) —— 点任意处
    ├─ BannerRoot             UITransform + Widget(顶部居中) + Sprite(feat_unlock_banner 艺术字)
    ├─ IconRoot               UITransform + Widget(居中) —— 关闭后整块 220px/s 飞向底栏目标图标中心
    │  ├─ Glow                Sprite(feat_unlock_glow，用户提供的 212 通用 icon 底光纯白图，
    │  │                             原生 212×212 不放大，运行时按图标主色染色，普通 Alpha 混合)
    │  └─ Icon                Sprite(nav_role，角色页签图标)
    ├─ Message                Label（【功能名称】：功能描述）
    └─ Hint                   Label（点击空白处关闭）

fileId 用确定性派生（`sha1(seed)[:22]`）；重复执行覆盖同一份字节。

    python tools/ui/build_feature_unlock_prefab.py
    python tools/ui/build_feature_unlock_prefab.py --check
"""
from __future__ import annotations

import hashlib
import json
import sys

OUT = 'assets/bundles/main-pages/ui/featureUnlock/FeatureUnlocked.prefab'
META = OUT + '.meta'
PREFAB_UUID = '5b9e2d7c-1a4f-4e8b-9c3d-7f2a6b0e1c58'
SCRIPT_META = 'assets/script/app/main/FeatureUnlockedPopupPage.ts.meta'
BANNER_META = 'assets/bundles/main-pages/image/featureUnlock/feat_unlock_banner.png.meta'
DIM_META = 'assets/bundles/main-pages/image/card/dot_white.png.meta'
GLOW_META = 'assets/bundles/main-pages/image/featureUnlock/feat_unlock_glow.png.meta'
ICON_META = 'assets/resources/image/main/city/nav_role.png.meta'

UI_2D_LAYER = 33554432
ROOT_SIZE = (720, 1280)
BANNER_SIZE = (640, 154)
GLOW_SIZE = (212, 212)
ICON_SIZE = (156, 156)
MESSAGE_SIZE = (620, 96)
HINT_SIZE = (420, 40)
BANNER_TOP = 150
ICON_CENTER_Y = 100
MESSAGE_CENTER_Y = -150
HINT_BOTTOM = 110

WHITE = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}
DIM_COLOR = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 150}
OUTLINE = {'__type__': 'cc.Color', 'r': 38, 'g': 26, 'b': 18, 'a': 255}
HINT_COLOR = {'__type__': 'cc.Color', 'r': 245, 'g': 238, 'b': 220, 'a': 255}


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'pow-feature-unlock:{seed}'.encode('utf8')).hexdigest()[:22]


def compress_uuid(uuid: str) -> str:
    b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    s = uuid.replace('-', '')
    assert len(s) == 32, uuid
    out = s[:5]
    for i in range(5, 32, 3):
        a, b, c = int(s[i], 16), int(s[i + 1], 16), int(s[i + 2], 16)
        out += b64[(a << 2) | (b >> 2)] + b64[((b & 3) << 4) | c]
    return out


def sprite_frame_uuid(meta_path: str) -> str:
    meta = json.load(open(meta_path, encoding='utf8'))
    for sub in meta.get('subMetas', {}).values():
        if sub.get('importer') == 'sprite-frame':
            return sub['uuid']
    raise ValueError(f'{meta_path} 没有 sprite-frame 子资源')


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def build() -> list:
    objects: list = []
    seeds: dict[str, str] = {}

    def add(obj: dict) -> int:
        objects.append(obj)
        return len(objects) - 1

    def comp_info(seed: str) -> int:
        return add({'__type__': 'cc.CompPrefabInfo', 'fileId': stable_file_id(seed)})

    def prefab_info(seed: str, parent: int | None) -> int:
        body = {
            '__type__': 'cc.PrefabInfo',
            'root': {'__id__': 1},
            'asset': {'__id__': 0},
            'fileId': stable_file_id(seed),
            'instance': None,
            'targetOverrides': None,
        }
        if parent is not None:
            body['parent'] = {'__id__': parent}
        return add(body)

    def make_node(seed: str, name: str, parent: int | None, pos=(0.0, 0.0)) -> int:
        idx = add({})
        seeds[str(idx)] = seed
        objects[idx] = {
            '__type__': 'cc.Node',
            '_name': name,
            '_objFlags': 0,
            '__editorExtras__': {},
            '_parent': {'__id__': parent} if parent is not None else None,
            '_children': [],
            '_active': True,
            '_components': [],
            '_prefab': {'__id__': prefab_info(seed, parent)},
            '_lpos': vec3(pos[0], pos[1]),
            '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
            '_lscale': vec3(1, 1, 1),
            '_mobility': 0,
            '_layer': UI_2D_LAYER,
            '_euler': vec3(0, 0, 0),
            '_id': '',
        }
        return idx

    def attach(parent_idx: int, child_idx: int) -> None:
        objects[parent_idx]['_children'].append({'__id__': child_idx})

    def add_component(node_idx: int, seed: str, body: dict) -> int:
        idx = add({})
        body.update({
            '_name': '',
            '_objFlags': 0,
            '__editorExtras__': {},
            'node': {'__id__': node_idx},
            '_enabled': True,
            '__prefab': {'__id__': comp_info(seed)},
            '_id': '',
        })
        # 字段顺序与引擎导出一致：__prefab 放中间也行，引擎按 key 读。
        objects[idx] = body
        objects[node_idx]['_components'].append({'__id__': idx})
        return idx

    def uitransform(node_idx: int, seed: str, size: tuple) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.UITransform',
            '_contentSize': {'__type__': 'cc.Size', 'width': size[0], 'height': size[1]},
            '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
        })

    def widget(node_idx: int, seed: str, *, align: int, size: tuple, mode: int = 1,
               top: float = 0, bottom: float = 0, left: float = 0, right: float = 0,
               hc: float = 0, vc: float = 0) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Widget',
            '_alignFlags': align,
            '_target': None,
            '_left': left,
            '_right': right,
            '_top': top,
            '_bottom': bottom,
            '_horizontalCenter': hc,
            '_verticalCenter': vc,
            '_isAbsLeft': True,
            '_isAbsRight': True,
            '_isAbsTop': True,
            '_isAbsBottom': True,
            '_isAbsHorizontalCenter': True,
            '_isAbsVerticalCenter': True,
            '_originalWidth': size[0],
            '_originalHeight': size[1],
            '_alignMode': mode,
            '_lockFlags': 0,
        })

    def sprite(node_idx: int, seed: str, frame: str, color: dict = WHITE) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Sprite',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': color,
            '_spriteFrame': {'__uuid__': frame, '__expectedType__': 'cc.SpriteFrame'},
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

    def button(node_idx: int, seed: str) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Button',
            'clickEvents': [],
            '_interactable': True,
            '_transition': 0,
            '_normalColor': WHITE,
            '_hoverColor': {'__type__': 'cc.Color', 'r': 211, 'g': 211, 'b': 211, 'a': 255},
            '_pressedColor': WHITE,
            '_disabledColor': {'__type__': 'cc.Color', 'r': 124, 'g': 124, 'b': 124, 'a': 255},
            '_normalSprite': None,
            '_hoverSprite': None,
            '_pressedSprite': None,
            '_disabledSprite': None,
            '_duration': 0.1,
            '_zoomScale': 1.2,
            '_target': None,
        })

    def label(node_idx: int, seed: str, text: str, *, font_size: int, line_height: int,
              color: dict, width: int, height: int, wrap: bool) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Label',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': color,
            '_string': text,
            '_horizontalAlign': 1,
            '_verticalAlign': 1,
            '_actualFontSize': font_size,
            '_fontSize': font_size,
            '_lineHeight': line_height,
            '_fontFamily': 'Arial',
            '_overflow': 1,
            '_enableWrapText': wrap,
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
        })

    # 0 asset header
    add({
        '__type__': 'cc.Prefab', '_name': 'FeatureUnlocked', '_objFlags': 0, '__editorExtras__': {},
        '_native': '', 'data': {'__id__': 1}, 'optimizationPolicy': 0, 'persistent': False,
    })

    root = make_node('root', 'FeatureUnlocked', None)
    assert root == 1
    uitransform(root, 'root:uitransform', ROOT_SIZE)
    widget(root, 'root:widget', align=45, size=ROOT_SIZE, mode=2)

    # 全屏黑色遮罩（和 ShowReward 的 Dim 一致：dot_white 染黑 alpha=150），最底渲染盖住主城。
    dim = make_node('dim', 'Dim', root)
    uitransform(dim, 'dim:uitransform', ROOT_SIZE)
    widget(dim, 'dim:widget', align=45, size=ROOT_SIZE, mode=2)
    dim_sprite = sprite(dim, 'dim:sprite', sprite_frame_uuid(DIM_META), DIM_COLOR)
    attach(root, dim)

    touch = make_node('touch', 'Touch', root)
    uitransform(touch, 'touch:uitransform', ROOT_SIZE)
    widget(touch, 'touch:widget', align=45, size=ROOT_SIZE, mode=2)
    touch_button = button(touch, 'touch:button')
    attach(root, touch)

    banner = make_node('banner', 'BannerRoot', root, (0, ROOT_SIZE[1] / 2 - BANNER_TOP - BANNER_SIZE[1] / 2))
    uitransform(banner, 'banner:uitransform', BANNER_SIZE)
    widget(banner, 'banner:widget', align=17, size=BANNER_SIZE, top=BANNER_TOP)
    banner_sprite = sprite(banner, 'banner:sprite', sprite_frame_uuid(BANNER_META))
    attach(root, banner)

    icon_root = make_node('iconRoot', 'IconRoot', root, (0, ICON_CENTER_Y))
    uitransform(icon_root, 'iconRoot:uitransform', GLOW_SIZE)
    widget(icon_root, 'iconRoot:widget', align=18, size=GLOW_SIZE, vc=ICON_CENTER_Y)
    attach(root, icon_root)

    glow = make_node('glow', 'Glow', icon_root)
    uitransform(glow, 'glow:uitransform', GLOW_SIZE)
    glow_sprite = sprite(glow, 'glow:sprite', sprite_frame_uuid(GLOW_META))
    attach(icon_root, glow)

    icon = make_node('icon', 'Icon', icon_root)
    uitransform(icon, 'icon:uitransform', ICON_SIZE)
    icon_sprite = sprite(icon, 'icon:sprite', sprite_frame_uuid(ICON_META))
    attach(icon_root, icon)

    message = make_node('message', 'Message', root, (0, MESSAGE_CENTER_Y))
    uitransform(message, 'message:uitransform', MESSAGE_SIZE)
    widget(message, 'message:widget', align=18, size=MESSAGE_SIZE, vc=MESSAGE_CENTER_Y)
    message_label = label(message, 'message:label', '【角色】：解锁角色系统', font_size=26, line_height=36,
                          color=WHITE, width=MESSAGE_SIZE[0], height=MESSAGE_SIZE[1], wrap=True)
    attach(root, message)

    hint = make_node('hint', 'Hint', root, (0, -ROOT_SIZE[1] / 2 + HINT_BOTTOM + HINT_SIZE[1] / 2))
    uitransform(hint, 'hint:uitransform', HINT_SIZE)
    widget(hint, 'hint:widget', align=20, size=HINT_SIZE, bottom=HINT_BOTTOM)
    hint_label = label(hint, 'hint:label', '点击空白处关闭', font_size=20, line_height=28,
                       color=HINT_COLOR, width=HINT_SIZE[0], height=HINT_SIZE[1], wrap=False)
    attach(root, hint)

    script_meta = json.load(open(SCRIPT_META, encoding='utf8'))
    script_cid = compress_uuid(script_meta['uuid'])
    add_component(root, 'root:script', {
        '__type__': script_cid,
        'popupLayer': 0,
        'closeOnBlank': False,
        'contentNodes': [],
        'motionEnabled': False,
        'dim': {'__id__': dim_sprite},
        'bannerRoot': {'__id__': banner},
        'iconRoot': {'__id__': icon_root},
        'glow': {'__id__': glow_sprite},
        'icon': {'__id__': icon_sprite},
        'messageLabel': {'__id__': message_label},
        'hintLabel': {'__id__': hint_label},
        'touchButton': {'__id__': touch_button},
    })

    return objects


def main() -> None:
    objects = build()
    check = '--check' in sys.argv
    if check:
        print(f'{OUT}: {len(objects)} objects')
        return
    with open(OUT, 'w', encoding='utf8') as f:
        json.dump(objects, f, ensure_ascii=False, indent=2)
        f.write('\n')
    meta = {
        'ver': '1.1.50', 'importer': 'prefab', 'imported': True, 'uuid': PREFAB_UUID,
        'files': ['.json'], 'subMetas': {}, 'userData': {'syncNodeName': 'FeatureUnlocked', 'hasIcon': False},
    }
    with open(META, 'w', encoding='utf8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'written {OUT} ({len(objects)} objects)')


if __name__ == '__main__':
    main()
