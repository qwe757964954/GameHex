# -*- coding: utf-8 -*-
"""生成「主角皮肤」改版预制体（按效果图 + 720×1280 切图规格）。

    assets/bundles/main-pages/ui/RoleSkin/RoleSkinPage.prefab

所有切图坐标来自 `tools/art/sources/role_skin/layout_spec_720x1280.json`
（左上原点 x/y/w/h → Cocos 中心原点 `x + w/2 - 360, 640 - (y + h/2)`）：

    RoleSkinPage                 720×1280  Widget 全拉伸 + Sprite(bg_armory_full) + RoleSkinPage
    ├─ Detail                    720×1280  Widget 全拉伸
    │   ├─ CollectPill           (24,26)   320×44  bg_collect_pill 9-slice + icon_info + 收集/加成
    │   ├─ RarityTag             (210,108) 76×36   tag_rarity_default 9-slice + 品质标签(初始/史诗/传说)
    │   ├─ Title                 (285,97)  260×58  皮肤名 44pt 白字深描边
    │   ├─ ArrowLeft / ArrowRight (20,370)/(656,370) 44×64 切换预览皮肤按钮
    │   ├─ Pedestal              (90,315)  540×283 stage_pedestal（光环中心 y≈419）
    │   ├─ HeroSpine             (center)  382×326 sp.Skeleton scale=0.25（脚底落在光环中心 y≈496）
    │   ├─ SkillWidget           (0,466)   148×136 widget_skill_frame + icon_skill_fist + 播放角标 + 技能名
    │   ├─ MainButton            (232,636) 256×74  btn_green_base / btn_yellow_base + check_green + 文案
    │   ├─ SkinPanel             (0,740)   720×424 bg_bottom_panel 9-slice（底边贴底栏上沿）
    │   │   └─ CardList          (32,778)  656×302 Layout 横向 3 列，间距 22
    │   │       └─ CardTemplate 204×302    RoleSkinCard（品质底/名称/星级/缩略图/锁/底部状态/选中框）
    │   └─ Footer                (0,1164)  720×115.28 tabbar_bg 9-slice（与 EquipEvolve 等页标准底栏一致）
    │       ├─ Back              (14,1164) 145×105 公共 btn_back + 返回
    │       ├─ Talent            (right 153) 133×101 tab_bg_off 按钮 + tab_talent_off + 天赋
    │       └─ Skin              (right 10)  133×101 tab_bg_on + tab_skin_on + 皮肤
    ├─ LoadStatus                (0,8)     600×50  加载中文案
    └─ Retry                     (0,-70)   192×68  btn_yellow_base + 重试

fileId 用确定性派生（`sha1(seed)[:22]`）；重复执行覆盖同一份字节。

    python tools/ui/build_role_skin_prefab.py
"""
from __future__ import annotations

import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'assets/bundles/main-pages/ui/RoleSkin/RoleSkinPage.prefab')
PAGE_META = os.path.join(ROOT, 'assets/script/app/role/RoleSkinPage.ts.meta')
CARD_META = os.path.join(ROOT, 'assets/script/app/role/RoleSkinCard.ts.meta')
ART_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/roleSkin')
TABBAR_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/tabbar')
BACK_FRAME_META = os.path.join(ROOT, 'assets/resources/image/common/ui/button/btn_back.png.meta')
CHECK_FRAME_META = os.path.join(ROOT, 'assets/resources/image/common/ui/icon/check_green.png.meta')

UI_2D_LAYER = 33554432
ROOT_SIZE = (720, 1280)
CARD_SIZE = (204, 302)
HERO_SCALE = 0.25
HERO_TOP = 205
FOOTER_HEIGHT = 115.27950310559007

WHITE = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}
CREAM = {'__type__': 'cc.Color', 'r': 255, 'g': 247, 'b': 232, 'a': 255}
DIVIDER = {'__type__': 'cc.Color', 'r': 214, 'g': 216, 'b': 226, 'a': 255}
OUTLINE_DARK = {'__type__': 'cc.Color', 'r': 16, 'g': 18, 'b': 26, 'a': 255}
OUTLINE_TITLE = {'__type__': 'cc.Color', 'r': 46, 'g': 30, 'b': 18, 'a': 255}
OUTLINE_TAG = {'__type__': 'cc.Color', 'r': 52, 'g': 34, 'b': 16, 'a': 255}
OUTLINE_EQUIPPED = {'__type__': 'cc.Color', 'r': 22, 'g': 74, 'b': 18, 'a': 255}
OUTLINE_IDLE = {'__type__': 'cc.Color', 'r': 96, 'g': 54, 'b': 10, 'a': 255}
OUTLINE_CARD = {'__type__': 'cc.Color', 'r': 28, 'g': 20, 'b': 16, 'a': 255}
OUTLINE_CARD_STATUS = {'__type__': 'cc.Color', 'r': 12, 'g': 42, 'b': 10, 'a': 255}
BLACK = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 255}
CARD_EQUIPPED = {'__type__': 'cc.Color', 'r': 124, 'g': 232, 'b': 84, 'a': 255}
CARD_PROGRESS = {'__type__': 'cc.Color', 'r': 198, 'g': 198, 'b': 206, 'a': 255}
TAB_TEXT = {'__type__': 'cc.Color', 'r': 255, 'g': 254, 'b': 250, 'a': 255}

# Widget align flags: TOP=1 MID=2 BOT=4 LEFT=8 CENTER=16 RIGHT=32
W_STRETCH = 45
W_TOP_LEFT = 9
W_TOP_RIGHT = 33
W_TOP_HCENTER = 17
W_LEFT_VC = 10
W_RIGHT_VC = 34
W_BOTTOM_STRETCH = 44
W_LEFT_RIGHT_TOP = 41


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'pow-role-skin:{seed}'.encode('utf8')).hexdigest()[:22]


def compress_uuid(value: str) -> str:
    b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    raw = value.replace('-', '')
    assert len(raw) == 32, value
    out = raw[:5]
    for i in range(5, 32, 3):
        a, b, c = int(raw[i], 16), int(raw[i + 1], 16), int(raw[i + 2], 16)
        out += b64[(a << 2) | (b >> 2)] + b64[((b & 3) << 4) | c]
    return out


def sprite_frame_uuid(meta_path: str) -> str:
    with open(meta_path, encoding='utf8') as handle:
        meta = json.load(handle)
    for sub in meta.get('subMetas', {}).values():
        if sub.get('importer') == 'sprite-frame':
            return sub['uuid']
    raise ValueError(f'{meta_path} 没有 sprite-frame 子资源')


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def color(value: dict) -> dict:
    return dict(value)


def top_left(x: float, y: float, w: float, h: float) -> tuple[float, float]:
    return (x + w / 2 - 360, 640 - (y + h / 2))


def build() -> list:
    objects: list = []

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
            'nestedPrefabInstanceRoots': None,
        }
        if parent is not None:
            body['parent'] = {'__id__': parent}
        return add(body)

    def make_node(seed: str, name: str, parent: int | None, pos=(0.0, 0.0),
                  active: bool = True, scale=(1.0, 1.0)) -> int:
        idx = add({})
        objects[idx] = {
            '__type__': 'cc.Node',
            '_name': name,
            '_objFlags': 0,
            '__editorExtras__': {},
            '_parent': {'__id__': parent} if parent is not None else None,
            '_children': [],
            '_active': active,
            '_components': [],
            '_prefab': {'__id__': prefab_info(seed, parent)},
            '_lpos': vec3(pos[0], pos[1]),
            '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
            '_lscale': vec3(scale[0], scale[1], 1),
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
        objects[idx] = body
        objects[node_idx]['_components'].append({'__id__': idx})
        return idx

    def uitransform(node_idx: int, seed: str, size: tuple, anchor: tuple = (0.5, 0.5)) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.UITransform',
            '_contentSize': {'__type__': 'cc.Size', 'width': size[0], 'height': size[1]},
            '_anchorPoint': {'__type__': 'cc.Vec2', 'x': anchor[0], 'y': anchor[1]},
        })

    def widget(node_idx: int, seed: str, *, align: int, size: tuple, mode: int = 2,
               left: float = 0, right: float = 0, top: float = 0, bottom: float = 0,
               hcenter: float = 0, vcenter: float = 0) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Widget',
            '_alignFlags': align,
            '_target': None,
            '_left': left, '_right': right, '_top': top, '_bottom': bottom,
            '_horizontalCenter': hcenter, '_verticalCenter': vcenter,
            '_isAbsLeft': True, '_isAbsRight': True, '_isAbsTop': True, '_isAbsBottom': True,
            '_isAbsHorizontalCenter': True, '_isAbsVerticalCenter': True,
            '_originalWidth': size[0], '_originalHeight': size[1],
            '_alignMode': mode,
            '_lockFlags': 0,
        })

    def sprite(node_idx: int, seed: str, frame: str, sliced: bool = False,
               tint: dict = WHITE) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Sprite',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': color(tint),
            '_spriteFrame': {'__uuid__': frame, '__expectedType__': 'cc.SpriteFrame'},
            '_type': 1 if sliced else 0,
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
            '_normalColor': color(WHITE),
            '_hoverColor': {'__type__': 'cc.Color', 'r': 211, 'g': 211, 'b': 211, 'a': 255},
            '_pressedColor': color(WHITE),
            '_disabledColor': {'__type__': 'cc.Color', 'r': 124, 'g': 124, 'b': 124, 'a': 255},
            '_normalSprite': None, '_hoverSprite': None, '_pressedSprite': None, '_disabledSprite': None,
            '_duration': 0.1,
            '_zoomScale': 1.2,
            '_target': None,
        })

    def label(node_idx: int, seed: str, text: str, *, font_size: int, line_height: int,
              tint: dict, width: int, height: int, align: int = 1, valign: int = 1,
              wrap: bool = False, bold: bool = True, overflow: int = 2,
              font_family: str = 'Arial', outline: tuple[dict, float] | None = None) -> int:
        body = {
            '__type__': 'cc.Label',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': color(tint),
            '_string': text,
            '_horizontalAlign': align,
            '_verticalAlign': valign,
            '_actualFontSize': font_size,
            '_fontSize': font_size,
            '_fontFamily': font_family,
            '_lineHeight': line_height,
            '_overflow': overflow,
            '_enableWrapText': wrap,
            '_font': None,
            '_isSystemFontUsed': True,
            '_spacingX': 0,
            '_isItalic': False,
            '_isBold': bold,
            '_isUnderline': False,
            '_underlineHeight': 2,
            '_cacheMode': 0,
            '_enableOutline': outline is not None,
            '_outlineColor': color(outline[0]) if outline else color(OUTLINE_DARK),
            '_outlineWidth': outline[1] if outline else 0,
            '_enableShadow': False,
            '_shadowColor': color(BLACK),
            '_shadowOffset': {'__type__': 'cc.Vec2', 'x': 2, 'y': 2},
            '_shadowBlur': 2,
        }
        return add_component(node_idx, seed, body)

    def layout_horizontal(node_idx: int, seed: str, spacing_x: float) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Layout',
            '_resizeMode': 0,
            '_layoutType': 1,
            '_cellSize': {'__type__': 'cc.Size', 'width': CARD_SIZE[0], 'height': CARD_SIZE[1]},
            '_startAxis': 0,
            '_paddingLeft': 0,
            '_paddingRight': 0,
            '_paddingTop': 0,
            '_paddingBottom': 0,
            '_spacingX': spacing_x,
            '_spacingY': 0,
            '_verticalDirection': 1,
            '_horizontalDirection': 0,
            '_constraint': 0,
            '_constraintNum': 0,
            '_affectedByScale': False,
            '_isAlign': False,
        })

    def skeleton(node_idx: int, seed: str) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'sp.Skeleton',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': color(WHITE),
            '_skeletonData': None,
            'defaultSkin': '',
            'defaultAnimation': '',
            '_premultipliedAlpha': True,
            '_timeScale': 1,
            '_preCacheMode': -1,
            '_cacheMode': 0,
            '_sockets': [],
            '_useTint': False,
            '_debugMesh': False,
            '_debugBones': False,
            '_debugSlots': False,
            '_enableBatch': True,
            'loop': True,
        })

    art = lambda name: sprite_frame_uuid(os.path.join(ART_DIR, f'{name}.png.meta'))
    tab = lambda name: sprite_frame_uuid(os.path.join(TABBAR_DIR, f'{name}.png.meta'))
    check_frame = sprite_frame_uuid(CHECK_FRAME_META)

    # ---- 0 asset header ----
    add({
        '__type__': 'cc.Prefab', '_name': 'RoleSkinPage', '_objFlags': 0, '__editorExtras__': {},
        '_native': '', 'data': {'__id__': 1}, 'optimizationPolicy': 0, 'persistent': False,
    })

    # ---- 1 root ----
    root = make_node('root', 'RoleSkinPage', None)
    assert root == 1
    uitransform(root, 'root:uitransform', ROOT_SIZE)
    sprite(root, 'root:sprite', art('bg_armory_full_720x1280'))
    widget(root, 'root:widget', align=W_STRETCH, size=ROOT_SIZE)

    # ---- Detail ----
    detail = make_node('detail', 'Detail', root)
    uitransform(detail, 'detail:uitransform', ROOT_SIZE)
    widget(detail, 'detail:widget', align=W_STRETCH, size=ROOT_SIZE)
    attach(root, detail)

    # CollectPill (24,26) 320x44
    pill_pos = top_left(24, 26, 320, 44)
    pill = make_node('pill', 'CollectPill', detail, pill_pos)
    uitransform(pill, 'pill:uitransform', (320, 44))
    sprite(pill, 'pill:sprite', art('bg_collect_pill'), sliced=True)
    widget(pill, 'pill:widget', align=W_TOP_LEFT, size=(320, 44), left=24, top=26)
    attach(detail, pill)

    info = make_node('pill:info', 'InfoIcon', pill, (-134, 0))
    uitransform(info, 'pill:info:uitransform', (28, 28))
    sprite(info, 'pill:info:sprite', art('icon_info'))
    attach(pill, info)

    count_node = make_node('pill:count', 'Count', pill, (-66, 0))
    uitransform(count_node, 'pill:count:uitransform', (104, 36))
    count_label = label(count_node, 'pill:count:label', '收集 0/2', font_size=22, line_height=28,
                        tint=CREAM, width=104, height=36, bold=True, outline=(OUTLINE_DARK, 2))
    attach(pill, count_node)

    divider_node = make_node('pill:divider', 'Divider', pill, (-8, 0))
    uitransform(divider_node, 'pill:divider:uitransform', (16, 30))
    label(divider_node, 'pill:divider:label', '|', font_size=22, line_height=26,
          tint=DIVIDER, width=16, height=30, bold=False)
    attach(pill, divider_node)

    bonus_node = make_node('pill:bonus', 'Bonus', pill, (83, 0))
    uitransform(bonus_node, 'pill:bonus:uitransform', (146, 36))
    bonus_label = label(bonus_node, 'pill:bonus:label', '攻+0%  血+0%', font_size=22, line_height=28,
                        tint=CREAM, width=146, height=36, align=0, bold=True, outline=(OUTLINE_DARK, 2))
    attach(pill, bonus_node)

    # RarityTag (210,108) 76x36
    tag_pos = top_left(210, 108, 76, 36)
    tag = make_node('tag', 'RarityTag', detail, tag_pos)
    uitransform(tag, 'tag:uitransform', (76, 36))
    sprite(tag, 'tag:sprite', art('tag_rarity_default'), sliced=True)
    widget(tag, 'tag:widget', align=W_TOP_LEFT, size=(76, 36), left=210, top=108)
    attach(detail, tag)

    tag_label_node = make_node('tag:label', 'RarityLabel', tag, (0, 0))
    uitransform(tag_label_node, 'tag:label:uitransform', (72, 30))
    rarity_label = label(tag_label_node, 'tag:label:label', '初始', font_size=24, line_height=30,
                         tint=CREAM, width=72, height=30, bold=True, outline=(OUTLINE_TAG, 2))
    attach(tag, tag_label_node)

    # Title (285,97) 260x58
    title_pos = top_left(285, 97, 260, 58)
    title_node = make_node('title', 'Title', detail, title_pos)
    uitransform(title_node, 'title:uitransform', (260, 58))
    title_label = label(title_node, 'title:label', '默认皮肤', font_size=44, line_height=54,
                        tint=WHITE, width=260, height=58, bold=True, outline=(OUTLINE_TITLE, 4))
    widget(title_node, 'title:widget', align=W_TOP_LEFT, size=(260, 58), left=285, top=97)
    attach(detail, title_node)

    # Arrows (20,370)/(656,370) 44x64
    arrow_l_pos = top_left(20, 370, 44, 64)
    arrow_l = make_node('arrowLeft', 'ArrowLeft', detail, arrow_l_pos)
    uitransform(arrow_l, 'arrowLeft:uitransform', (44, 64))
    sprite(arrow_l, 'arrowLeft:sprite', art('btn_arrow_left'))
    arrow_l_btn = button(arrow_l, 'arrowLeft:button')
    widget(arrow_l, 'arrowLeft:widget', align=W_TOP_LEFT, size=(44, 64), left=20, top=370)
    attach(detail, arrow_l)

    arrow_r_pos = top_left(656, 370, 44, 64)
    arrow_r = make_node('arrowRight', 'ArrowRight', detail, arrow_r_pos)
    uitransform(arrow_r, 'arrowRight:uitransform', (44, 64))
    sprite(arrow_r, 'arrowRight:sprite', art('btn_arrow_right'))
    arrow_r_btn = button(arrow_r, 'arrowRight:button')
    widget(arrow_r, 'arrowRight:widget', align=W_TOP_RIGHT, size=(44, 64), right=20, top=370)
    attach(detail, arrow_r)

    # Pedestal (90,315) 540x283
    pedestal_pos = top_left(90, 315, 540, 283)
    pedestal = make_node('pedestal', 'Pedestal', detail, pedestal_pos)
    uitransform(pedestal, 'pedestal:uitransform', (540, 283))
    sprite(pedestal, 'pedestal:sprite', art('stage_pedestal'))
    widget(pedestal, 'pedestal:widget', align=W_TOP_HCENTER, size=(540, 283), top=315)
    attach(detail, pedestal)

    # HeroSpine: skeleton origin sits at (360, 368) top-down so the boots land on the pedestal ring (≈496)
    hero_origin_top = HERO_TOP + 163
    hero = make_node('hero', 'HeroSpine', detail, (0, 640 - hero_origin_top), scale=(HERO_SCALE, HERO_SCALE))
    uitransform(hero, 'hero:uitransform', (382, 326))
    hero_skel = skeleton(hero, 'hero:skeleton')
    widget(hero, 'hero:widget', align=W_TOP_HCENTER, size=(382, 326), top=HERO_TOP)
    attach(detail, hero)

    # SkillWidget (0,466) 148x136
    widget_pos = top_left(0, 466, 148, 136)
    skill_widget = make_node('skillWidget', 'SkillWidget', detail, widget_pos)
    uitransform(skill_widget, 'skillWidget:uitransform', (148, 136))
    sprite(skill_widget, 'skillWidget:sprite', art('widget_skill_frame'))
    widget(skill_widget, 'skillWidget:widget', align=W_TOP_LEFT, size=(148, 136), left=0, top=466)
    attach(detail, skill_widget)

    skill_icon = make_node('skillWidget:icon', 'SkillIcon', skill_widget, (-2, 20))
    uitransform(skill_icon, 'skillWidget:icon:uitransform', (72, 72))
    sprite(skill_icon, 'skillWidget:icon:sprite', art('icon_skill_fist'))
    attach(skill_widget, skill_icon)

    play_badge = make_node('skillWidget:badge', 'PlayBadge', skill_widget, (32, -4))
    uitransform(play_badge, 'skillWidget:badge:uitransform', (28, 28))
    sprite(play_badge, 'skillWidget:badge:sprite', art('icon_play_badge'))
    attach(skill_widget, play_badge)

    skill_label_node = make_node('skillWidget:label', 'SkillLabel', skill_widget, (0, -28))
    uitransform(skill_label_node, 'skillWidget:label:uitransform', (140, 30))
    attack_label = label(skill_label_node, 'skillWidget:label:label', '主角铁拳', font_size=21, line_height=26,
                         tint=WHITE, width=140, height=30, bold=True, outline=(OUTLINE_DARK, 2))
    attach(skill_widget, skill_label_node)

    # MainButton (232,636) 256x74
    equip_pos = top_left(232, 636, 256, 74)
    equip = make_node('equip', 'MainButton', detail, equip_pos)
    uitransform(equip, 'equip:uitransform', (256, 74))
    equip_btn = button(equip, 'equip:button')
    widget(equip, 'equip:widget', align=W_TOP_HCENTER, size=(256, 74), top=636)
    attach(detail, equip)

    equip_green_node = make_node('equip:green', 'BgGreen', equip)
    uitransform(equip_green_node, 'equip:green:uitransform', (256, 74))
    equip_green = sprite(equip_green_node, 'equip:green:sprite', art('btn_green_base'), sliced=True)
    attach(equip, equip_green_node)

    equip_yellow_node = make_node('equip:yellow', 'BgYellow', equip)
    uitransform(equip_yellow_node, 'equip:yellow:uitransform', (256, 74))
    equip_yellow = sprite(equip_yellow_node, 'equip:yellow:sprite', art('btn_yellow_base'), sliced=True)
    objects[equip_yellow_node]['_active'] = False
    attach(equip, equip_yellow_node)

    equip_check_node = make_node('equip:check', 'CheckIcon', equip, (-54, 1))
    uitransform(equip_check_node, 'equip:check:uitransform', (44, 44))
    sprite(equip_check_node, 'equip:check:sprite', check_frame)
    attach(equip, equip_check_node)

    equip_text_node = make_node('equip:text', 'Action', equip, (22, 1))
    uitransform(equip_text_node, 'equip:text:uitransform', (170, 46))
    equip_text = label(equip_text_node, 'equip:text:label', '使用中', font_size=34, line_height=42,
                       tint=WHITE, width=170, height=46, bold=True, outline=(OUTLINE_EQUIPPED, 3))
    attach(equip, equip_text_node)

    # SkinPanel (0,740) 720x424
    panel_pos = top_left(0, 740, 720, 424)
    panel = make_node('panel', 'SkinPanel', detail, panel_pos)
    uitransform(panel, 'panel:uitransform', (720, 424))
    sprite(panel, 'panel:sprite', art('bg_bottom_panel_720x424'), sliced=True)
    widget(panel, 'panel:widget', align=W_STRETCH, size=(720, 424), top=740, bottom=FOOTER_HEIGHT)
    attach(detail, panel)

    # CardList (32,778) 656x302; panel center top-down 952 → list center 929 → local y +23
    card_list = make_node('panel:list', 'CardList', panel, (0, 23))
    uitransform(card_list, 'panel:list:uitransform', (656, CARD_SIZE[1]))
    cards_layout = layout_horizontal(card_list, 'panel:list:layout', 22)
    widget(card_list, 'panel:list:widget', align=W_LEFT_RIGHT_TOP, size=(656, CARD_SIZE[1]), left=32, right=32, top=38)
    attach(panel, card_list)

    # CardTemplate (204x302)
    card = make_node('card', 'CardTemplate', card_list, (-226, 0), active=False)
    uitransform(card, 'card:uitransform', CARD_SIZE)
    card_btn = button(card, 'card:button')
    attach(card_list, card)

    card_bg = make_node('card:bg', 'CardBg', card)
    uitransform(card_bg, 'card:bg:uitransform', CARD_SIZE)
    card_frame = sprite(card_bg, 'card:bg:sprite', art('card_bg_blue'))
    attach(card, card_bg)

    card_name_node = make_node('card:name', 'Name', card, (0, 123))
    uitransform(card_name_node, 'card:name:uitransform', (190, 44))
    card_name = label(card_name_node, 'card:name:label', '默认皮肤', font_size=26, line_height=34,
                      tint=WHITE, width=190, height=44, bold=True, outline=(OUTLINE_CARD, 3))
    attach(card, card_name_node)

    stars_node = make_node('card:stars', 'Stars', card, (0, 89))
    uitransform(stars_node, 'card:stars:uitransform', (140, 28))
    attach(card, stars_node)
    star_sprites = []
    for i, star_x in enumerate((-56, -28, 0, 28, 56)):
        star = make_node(f'card:star{i}', f'Star{i + 1}', stars_node, (star_x, 0))
        uitransform(star, f'card:star{i}:uitransform', (28, 28))
        star_sprite = sprite(star, f'card:star{i}:sprite', art('icon_star_empty'))
        star_sprites.append(star_sprite)
        attach(stars_node, star)

    thumb = make_node('card:thumb', 'Thumbnail', card, (0, 6))
    thumb_ui = uitransform(thumb, 'card:thumb:uitransform', (181, 176))
    thumb_sprite = sprite(thumb, 'card:thumb:sprite', art('assassin'))
    attach(card, thumb)

    lock = make_node('card:lock', 'LockIcon', card, (0, 0), active=False)
    uitransform(lock, 'card:lock:uitransform', (56, 64))
    sprite(lock, 'card:lock:sprite', art('icon_lock'))
    attach(card, lock)

    footer_node = make_node('card:footer', 'Footer', card, (0, -116))
    uitransform(footer_node, 'card:footer:uitransform', (204, 44))
    attach(card, footer_node)

    status_group = make_node('card:statusGroup', 'StatusGroup', footer_node)
    uitransform(status_group, 'card:statusGroup:uitransform', (204, 44))
    attach(footer_node, status_group)

    status_check = make_node('card:statusCheck', 'CheckIcon', status_group, (-36, 0))
    uitransform(status_check, 'card:statusCheck:uitransform', (28, 28))
    sprite(status_check, 'card:statusCheck:sprite', check_frame)
    attach(status_group, status_check)

    status_node = make_node('card:status', 'StatusLabel', status_group, (15, 0))
    uitransform(status_node, 'card:status:uitransform', (130, 32))
    status_label = label(status_node, 'card:status:label', '使用中', font_size=22, line_height=28,
                         tint=CARD_EQUIPPED, width=130, height=32, bold=True,
                         outline=(OUTLINE_CARD_STATUS, 2))
    attach(status_group, status_node)

    progress_node = make_node('card:progress', 'Progress', footer_node, (0, 0))
    uitransform(progress_node, 'card:progress:uitransform', (160, 34))
    progress_label = label(progress_node, 'card:progress:label', '0/50', font_size=24, line_height=30,
                           tint=CARD_PROGRESS, width=160, height=34, bold=True)
    objects[progress_node]['_active'] = False
    attach(footer_node, progress_node)

    select_node = make_node('card:select', 'SelectFrame', card, (0, 0), active=False)
    uitransform(select_node, 'card:select:uitransform', (220, 318))
    select_frame = sprite(select_node, 'card:select:sprite', art('card_select_frame'), sliced=True)
    attach(card, select_node)

    # RoleSkinCard component
    card_script_cid = compress_uuid(json.load(open(CARD_META, encoding='utf8'))['uuid'])
    card_script = add_component(card, 'card:script', {
        '__type__': card_script_cid,
        'button': {'__id__': card_btn},
        'frame': {'__id__': card_frame},
        'cardFrames': [
            {'__uuid__': art('card_bg_blue'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': art('card_bg_purple'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': art('card_bg_gold'), '__expectedType__': 'cc.SpriteFrame'},
        ],
        'title': {'__id__': card_name},
        'stars': {'__id__': stars_node},
        'starSprites': [{'__id__': ref} for ref in star_sprites],
        'starFrames': [
            {'__uuid__': art('icon_star_gold'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': art('icon_star_empty'), '__expectedType__': 'cc.SpriteFrame'},
        ],
        'picture': {'__id__': thumb_sprite},
        'pictureTransform': {'__id__': thumb_ui},
        'lockIcon': {'__id__': lock},
        'statusGroup': {'__id__': status_group},
        'checkIcon': {'__id__': status_check},
        'status': {'__id__': status_label},
        'progress': {'__id__': progress_label},
        'selectedFrame': {'__id__': select_frame},
    })

    # Footer：与 EquipEvolve / 其他整备室页一致的标准底栏（tabbar_bg + 公共 btn_back + tab_bg_on/off）
    footer_pos = (0, -640 + FOOTER_HEIGHT / 2)
    footer = make_node('footer', 'Footer', root, footer_pos)
    uitransform(footer, 'footer:uitransform', (720, FOOTER_HEIGHT))
    sprite(footer, 'footer:sprite', tab('tabbar_bg'), sliced=True)
    widget(footer, 'footer:widget', align=W_BOTTOM_STRETCH, size=(720, FOOTER_HEIGHT))
    attach(root, footer)

    back = make_node('back', 'Back', footer, (-273.5, 0))
    uitransform(back, 'back:uitransform', (145, 105))
    sprite(back, 'back:sprite', sprite_frame_uuid(BACK_FRAME_META))
    back_btn = button(back, 'back:button')
    widget(back, 'back:widget', align=W_LEFT_VC, size=(145, 105), left=14)
    attach(footer, back)

    talent = make_node('talent', 'Talent', footer, (140.5, 0))
    uitransform(talent, 'talent:uitransform', (133, 101))
    sprite(talent, 'talent:sprite', tab('tab_bg_off'))
    talent_btn = button(talent, 'talent:button')
    widget(talent, 'talent:widget', align=W_RIGHT_VC, size=(133, 101), right=153)
    attach(footer, talent)

    talent_icon = make_node('talent:icon', 'TabIcon', talent, (0, 17))
    uitransform(talent_icon, 'talent:icon:uitransform', (52, 52))
    sprite(talent_icon, 'talent:icon:sprite', tab('tab_talent_off'))
    attach(talent, talent_icon)

    talent_label_node = make_node('talent:label', 'TabLabel', talent, (0, -25.5))
    uitransform(talent_label_node, 'talent:label:uitransform', (52, 39.28))
    label(talent_label_node, 'talent:label:label', '天赋', font_size=24, line_height=28,
          tint=TAB_TEXT, width=52, height=39.28, bold=False, overflow=0, wrap=False,
          font_family='Microsoft YaHei', outline=(BLACK, 2))
    attach(talent, talent_label_node)

    skin_tab = make_node('skinTab', 'Skin', footer, (283.5, 0))
    uitransform(skin_tab, 'skinTab:uitransform', (133, 101))
    sprite(skin_tab, 'skinTab:sprite', tab('tab_bg_on'))
    widget(skin_tab, 'skinTab:widget', align=W_RIGHT_VC, size=(133, 101), right=10)
    attach(footer, skin_tab)

    skin_icon = make_node('skinTab:icon', 'TabIcon', skin_tab, (0, 17))
    uitransform(skin_icon, 'skinTab:icon:uitransform', (52, 52))
    sprite(skin_icon, 'skinTab:icon:sprite', tab('tab_skin_on'))
    attach(skin_tab, skin_icon)

    skin_label_node = make_node('skinTab:label', 'TabLabel', skin_tab, (0, -25.5))
    uitransform(skin_label_node, 'skinTab:label:uitransform', (52, 39.28))
    label(skin_label_node, 'skinTab:label:label', '皮肤', font_size=24, line_height=28,
          tint=TAB_TEXT, width=52, height=39.28, bold=False, overflow=0, wrap=False,
          font_family='Microsoft YaHei', outline=(BLACK, 2))
    attach(skin_tab, skin_label_node)

    # LoadStatus / Retry
    loading_node = make_node('loading', 'LoadStatus', root, (0, 8))
    uitransform(loading_node, 'loading:uitransform', (600, 50))
    loading_label = label(loading_node, 'loading:label', '皮肤加载中…', font_size=30, line_height=36,
                          tint=CREAM, width=600, height=50, bold=True, outline=(OUTLINE_DARK, 3))
    attach(root, loading_node)

    retry = make_node('retry', 'Retry', root, (0, -70), active=False)
    uitransform(retry, 'retry:uitransform', (192, 68))
    sprite(retry, 'retry:sprite', art('btn_yellow_base'), sliced=True)
    retry_btn = button(retry, 'retry:button')
    attach(root, retry)

    retry_label_node = make_node('retry:label', 'RetryLabel', retry, (0, 1))
    uitransform(retry_label_node, 'retry:label:uitransform', (160, 44))
    label(retry_label_node, 'retry:label:label', '重试', font_size=28, line_height=34,
          tint=WHITE, width=160, height=44, bold=True, outline=(OUTLINE_IDLE, 2))
    attach(retry, retry_label_node)

    # ---- root script ----
    page_cid = compress_uuid(json.load(open(PAGE_META, encoding='utf8'))['uuid'])
    add_component(root, 'root:script', {
        '__type__': page_cid,
        'popupLayer': 0,
        'closeOnBlank': False,
        'contentNodes': [],
        'motionEnabled': False,
        'back': {'__id__': back_btn},
        'talent': {'__id__': talent_btn},
        'equip': {'__id__': equip_btn},
        'retry': {'__id__': retry_btn},
        'prevSkin': {'__id__': arrow_l_btn},
        'nextSkin': {'__id__': arrow_r_btn},
        'equipText': {'__id__': equip_text},
        'loading': {'__id__': loading_label},
        'detail': {'__id__': detail},
        'count': {'__id__': count_label},
        'bonus': {'__id__': bonus_label},
        'title': {'__id__': title_label},
        'rarity': {'__id__': rarity_label},
        'attack': {'__id__': attack_label},
        'equipGreen': {'__id__': equip_green},
        'equipYellow': {'__id__': equip_yellow},
        'equipCheck': {'__id__': equip_check_node},
        'preview': {'__id__': hero_skel},
        'cards': {'__id__': cards_layout},
        'template': {'__id__': card_script},
        'assassin': {'__uuid__': art('assassin'), '__expectedType__': 'cc.SpriteFrame'},
        'knight': {'__uuid__': art('knight'), '__expectedType__': 'cc.SpriteFrame'},
        'fallback': {'__uuid__': sprite_frame_uuid(os.path.join(ROOT, 'assets/resources/icons/main/zjm_icon01_PiFu02.png.meta')), '__expectedType__': 'cc.SpriteFrame'},
        'defaultSkinIcon': {'__uuid__': art('skin_default'), '__expectedType__': 'cc.SpriteFrame'},
    })

    return objects


def main() -> None:
    objects = build()
    with open(OUT, 'w', encoding='utf8') as handle:
        json.dump(objects, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    with open(OUT + '.meta', encoding='utf8') as handle:
        meta = json.load(handle)
    meta['userData'] = {'syncNodeName': 'RoleSkinPage'}
    with open(OUT + '.meta', 'w', encoding='utf8') as handle:
        json.dump(meta, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    print(f'written {os.path.relpath(OUT, ROOT)} ({len(objects)} objects)')


if __name__ == '__main__':
    main()