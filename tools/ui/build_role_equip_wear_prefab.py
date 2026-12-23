"""生成「装备穿戴 / 分解」弹窗预制体。

    assets/bundles/main-pages/ui/Role/RoleEquipWearPopup.prefab

结构（720x1280 全屏，面板 640x520 居中，带木牌标题、图标、名称/部位、属性加成行、分解/穿戴按钮）：

    RoleEquipWearPopup          720x1280  Widget 全拉伸 + RoleEquipWearPopup
    ├─ Dim                      720x1280  white 染黑 alpha=184
    └─ Panel                    640x520   Node（尺寸随附加属性行数增高）
        ├─ PanelShadow          (0,-12)   640x520 bg 9-slice 染黑 alpha=78
        ├─ PanelBg              (0,0)     640x520 bg 9-slice
        ├─ Top                  (0,0)     上半区（随附加行上移）
        │   ├─ Title            (0,262)   420x122 木牌 + 「头盔」36pt
        │   ├─ IconFrame        (-224,130) 112x112 品质框
        │   │   └─ EquipIcon    (0,0)     80x80 装备图标
        │   ├─ RankChip         (-108,148) 86x32 阶数胶囊
        │   │   └─ RankLabel    (0,0)     「1阶」22pt
        │   ├─ Name             (-152,106) 左对齐装备名 36pt
        │   ├─ Part             (-152,64)  左对齐部位类别 24pt
        │   ├─ SectionLineL/R   (±176,28) 140x12 细线
        │   ├─ SectionTitle     (0,28)    180x36 「属性加成」28pt
        │   ├─ BaseRow0/1       (0,-18)/(-72) 560x46 属性行
        │   └─ ExtraRowsRoot    (0,0)     附加属性行容器（默认隐藏）
        │       └─ ExtraRow0..3 (0,-126/-178/-230/-282) 560x46
        ├─ Bottom               (0,0)     下半区（随附加行下移）
            ├─ BtnDecompose     (-140,-184) 218x90 蓝色「分解」
            ├─ BtnWear          (140,-184)  218x90 黄色「穿戴」
            └─ Close            (0,-302)    64x64 红色圆 X（中心在面板底边下方 42，距底边 10 留白）

fileId 用确定性派生（`sha1(seed)[:22]`）；重复执行覆盖同一份字节。

    python tools/ui/build_role_equip_wear_prefab.py
"""
from __future__ import annotations

import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'assets/bundles/main-pages/ui/Role/RoleEquipWearPopup.prefab')
SCRIPT_META = os.path.join(ROOT, 'assets/script/app/role/RoleEquipWearPopup.ts.meta')
STAT_ROW_META = os.path.join(ROOT, 'assets/script/app/role/RoleStatRow.ts.meta')
RES_IMG = os.path.join(ROOT, 'assets/resources/image')
MAIN_IMG = os.path.join(ROOT, 'assets/bundles/main-pages/image')
MAIN_ICON = os.path.join(ROOT, 'assets/bundles/main-pages/icons')

UI_2D_LAYER = 33554432
ROOT_SIZE = (720, 1280)
PANEL_SIZE = (640, 520)

WHITE = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}
DIM_COLOR = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 184}
SHADOW_COLOR = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 78}
INK = {'__type__': 'cc.Color', 'r': 74, 'g': 46, 'b': 26, 'a': 255}
PART_COLOR = {'__type__': 'cc.Color', 'r': 160, 'g': 124, 'b': 88, 'a': 255}
CHIP_TINT = {'__type__': 'cc.Color', 'r': 222, 'g': 156, 'b': 60, 'a': 255}
VALUE_COLOR = {'__type__': 'cc.Color', 'r': 224, 'g': 134, 'b': 36, 'a': 255}
BTN_TEXT = {'__type__': 'cc.Color', 'r': 255, 'g': 254, 'b': 250, 'a': 255}
OUTLINE_BLACK = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 255}


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'pow-role-equip-wear:{seed}'.encode('utf8')).hexdigest()[:22]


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

    def make_node(seed: str, name: str, parent: int | None, pos=(0.0, 0.0), active: bool = True) -> int:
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
        objects[idx] = body
        objects[node_idx]['_components'].append({'__id__': idx})
        return idx

    def uitransform(node_idx: int, seed: str, size: tuple, anchor: tuple = (0.5, 0.5)) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.UITransform',
            '_contentSize': {'__type__': 'cc.Size', 'width': size[0], 'height': size[1]},
            '_anchorPoint': {'__type__': 'cc.Vec2', 'x': anchor[0], 'y': anchor[1]},
        })

    def widget(node_idx: int, seed: str, *, align: int, size: tuple, mode: int = 2) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Widget',
            '_alignFlags': align,
            '_target': None,
            '_left': 0, '_right': 0, '_top': 0, '_bottom': 0,
            '_horizontalCenter': 0, '_verticalCenter': 0,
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
              wrap: bool = False, bold: bool = False, outline: tuple[dict, int] | None = None) -> int:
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
            '_lineHeight': line_height,
            '_fontFamily': 'Arial',
            '_overflow': 1,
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
            '_outlineColor': color(outline[0]) if outline else color(OUTLINE_BLACK),
            '_outlineWidth': outline[1] if outline else 2,
            '_enableShadow': False,
            '_shadowColor': {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 255},
            '_shadowOffset': {'__type__': 'cc.Vec2', 'x': 2, 'y': 2},
            '_shadowBlur': 2,
        }
        return add_component(node_idx, seed, body)

    res_art = lambda rel: sprite_frame_uuid(os.path.join(RES_IMG, rel))
    main_art = lambda rel: sprite_frame_uuid(os.path.join(MAIN_IMG, rel))
    icon_art = lambda rel: sprite_frame_uuid(os.path.join(MAIN_ICON, rel))

    white_frame = res_art('common/white.png.meta')
    panel_bg_frame = res_art('common/ui/panel/bg.png.meta')
    title_frame = res_art('common/ui/panel/title.png.meta')
    close_frame = res_art('common/ui/close/btn_close_red.png.meta')
    cancel_frame = res_art('common/ui/button/btn_cancel_blue.png.meta')
    sure_frame = res_art('common/ui/button/btn_primary_yellow.png.meta')
    row_frame = main_art('role/equip_detail/equip_row_card.png.meta')
    line_frame = main_art('role/equip_detail/equip_section_line.png.meta')
    pill_frame = main_art('role/equip_detail/equip_chip_pill.png.meta')
    arrow_frame = main_art('role_forge/rl_forge_arrow.png.meta')
    quality_frame = main_art('role/rl_bag_quality_02.png.meta')
    hat_icon_frame = icon_art('equip/图标_装备_帽子1.png.meta')

    stat_row_cid = compress_uuid(json.load(open(STAT_ROW_META, encoding='utf8'))['uuid'])

    add({
        '__type__': 'cc.Prefab', '_name': 'RoleEquipWearPopup', '_objFlags': 0, '__editorExtras__': {},
        '_native': '', 'data': {'__id__': 1}, 'optimizationPolicy': 0, 'persistent': False,
    })

    root = make_node('root', 'RoleEquipWearPopup', None)
    assert root == 1
    uitransform(root, 'root:uitransform', ROOT_SIZE)
    widget(root, 'root:widget', align=45, size=ROOT_SIZE)

    dim = make_node('dim', 'Dim', root)
    uitransform(dim, 'dim:uitransform', ROOT_SIZE)
    widget(dim, 'dim:widget', align=45, size=ROOT_SIZE)
    sprite(dim, 'dim:sprite', white_frame, tint=DIM_COLOR)
    attach(root, dim)

    panel = make_node('panel', 'Panel', root)
    uitransform(panel, 'panel:uitransform', PANEL_SIZE)
    attach(root, panel)

    panel_shadow = make_node('panel:shadow', 'PanelShadow', panel, (0, -12))
    panel_shadow_ui = uitransform(panel_shadow, 'panel:shadow:uitransform', PANEL_SIZE)
    sprite(panel_shadow, 'panel:shadow:sprite', panel_bg_frame, sliced=True, tint=SHADOW_COLOR)
    attach(panel, panel_shadow)

    panel_bg = make_node('panel:bg', 'PanelBg', panel)
    panel_bg_ui = uitransform(panel_bg, 'panel:bg:uitransform', PANEL_SIZE)
    sprite(panel_bg, 'panel:bg:sprite', panel_bg_frame, sliced=True)
    attach(panel, panel_bg)

    top = make_node('top', 'Top', panel)
    uitransform(top, 'top:uitransform', PANEL_SIZE)
    attach(panel, top)

    title = make_node('title', 'Title', top, (0, 262))
    uitransform(title, 'title:uitransform', (420, 122))
    sprite(title, 'title:sprite', title_frame)
    attach(top, title)
    title_label_node = make_node('title:label', 'TitleLabel', title, (0, 0))
    uitransform(title_label_node, 'title:label:uitransform', (380, 80))
    title_label = label(title_label_node, 'title:label:label', '头盔', font_size=36, line_height=44,
                        tint=WHITE, width=380, height=80, bold=True, outline=(OUTLINE_BLACK, 2))
    attach(title, title_label_node)

    icon_frame = make_node('iconFrame', 'IconFrame', top, (-224, 130))
    uitransform(icon_frame, 'iconFrame:uitransform', (112, 112))
    icon_frame_sprite = sprite(icon_frame, 'iconFrame:sprite', quality_frame)
    attach(top, icon_frame)
    equip_icon = make_node('iconFrame:icon', 'EquipIcon', icon_frame, (0, 0))
    uitransform(equip_icon, 'iconFrame:icon:uitransform', (80, 80))
    equip_icon_sprite = sprite(equip_icon, 'iconFrame:icon:sprite', hat_icon_frame)
    attach(icon_frame, equip_icon)

    rank_chip = make_node('rankChip', 'RankChip', top, (-108, 148))
    uitransform(rank_chip, 'rankChip:uitransform', (86, 32))
    sprite(rank_chip, 'rankChip:sprite', pill_frame, sliced=True, tint=CHIP_TINT)
    attach(top, rank_chip)
    rank_label_node = make_node('rankChip:label', 'RankLabel', rank_chip, (0, 0))
    uitransform(rank_label_node, 'rankChip:label:uitransform', (80, 30))
    rank_label = label(rank_label_node, 'rankChip:label:label', '1阶', font_size=22, line_height=28,
                       tint=WHITE, width=80, height=30, bold=True)
    attach(rank_chip, rank_label_node)

    name_node = make_node('name', 'Name', top, (-152, 106))
    uitransform(name_node, 'name:uitransform', (320, 44), anchor=(0.0, 0.5))
    name_label = label(name_node, 'name:label', '头盔', font_size=36, line_height=44, tint=INK,
                       width=320, height=44, align=0, bold=True)
    attach(top, name_node)

    part_node = make_node('part', 'Part', top, (-152, 64))
    uitransform(part_node, 'part:uitransform', (320, 30), anchor=(0.0, 0.5))
    part_label = label(part_node, 'part:label', '头部装备', font_size=24, line_height=30, tint=PART_COLOR,
                       width=320, height=30, align=0)
    attach(top, part_node)

    sec_line_l = make_node('sec:lineL', 'SectionLineL', top, (-176, 28))
    uitransform(sec_line_l, 'sec:lineL:uitransform', (140, 12))
    sprite(sec_line_l, 'sec:lineL:sprite', line_frame)
    attach(top, sec_line_l)
    sec_line_r = make_node('sec:lineR', 'SectionLineR', top, (176, 28))
    uitransform(sec_line_r, 'sec:lineR:uitransform', (140, 12))
    sprite(sec_line_r, 'sec:lineR:sprite', line_frame)
    attach(top, sec_line_r)
    sec_title_node = make_node('sec:title', 'SectionTitle', top, (0, 28))
    uitransform(sec_title_node, 'sec:title:uitransform', (180, 36))
    label(sec_title_node, 'sec:title:label', '属性加成', font_size=28, line_height=36, tint=INK,
          width=180, height=36, bold=True)
    attach(top, sec_title_node)

    def build_row(prefix: str, parent: int, name: str, pos: tuple, key_text: str, value_text: str,
                  active: bool = True) -> int:
        row = make_node(prefix, name, parent, pos, active)
        uitransform(row, f'{prefix}:uitransform', (560, 46))
        sprite(row, f'{prefix}:sprite', row_frame, sliced=True)
        attach(parent, row)

        icon = make_node(f'{prefix}:icon', 'Icon', row, (130, 0))
        uitransform(icon, f'{prefix}:icon:uitransform', (36, 28))
        icon_sprite = sprite(icon, f'{prefix}:icon:sprite', arrow_frame)
        attach(row, icon)

        key_node = make_node(f'{prefix}:key', 'Key', row, (-252, 0))
        uitransform(key_node, f'{prefix}:key:uitransform', (260, 30), anchor=(0.0, 0.5))
        key_label = label(key_node, f'{prefix}:key:label', key_text, font_size=24, line_height=30,
                          tint=INK, width=260, height=30, align=0, bold=True)
        attach(row, key_node)

        value_node = make_node(f'{prefix}:value', 'Value', row, (252, 0))
        uitransform(value_node, f'{prefix}:value:uitransform', (140, 30), anchor=(1.0, 0.5))
        value_label = label(value_node, f'{prefix}:value:label', value_text, font_size=24, line_height=30,
                            tint=VALUE_COLOR, width=140, height=30, align=2, bold=True)
        attach(row, value_node)

        tag = make_node(f'{prefix}:tag', 'Tag', row, (200, 0), False)
        uitransform(tag, f'{prefix}:tag:uitransform', (66, 22))
        sprite(tag, f'{prefix}:tag:sprite', pill_frame, sliced=True)
        attach(row, tag)
        tag_label_node = make_node(f'{prefix}:tag:label', 'TagLabel', tag, (0, 0))
        uitransform(tag_label_node, f'{prefix}:tag:label:uitransform', (60, 20))
        tag_label = label(tag_label_node, f'{prefix}:tag:label:label', '宝石', font_size=16, line_height=20,
                          tint=INK, width=60, height=20, bold=True)
        attach(tag, tag_label_node)

        arrow_ref = {'__uuid__': arrow_frame, '__expectedType__': 'cc.SpriteFrame'}
        row_comp = add_component(row, f'{prefix}:statRow', {
            '__type__': stat_row_cid,
            'keyLabel': {'__id__': key_label},
            'valueLabel': {'__id__': value_label},
            'iconSprite': {'__id__': icon_sprite},
            'iconAttack': dict(arrow_ref),
            'iconLife': dict(arrow_ref),
            'iconEnhance': dict(arrow_ref),
            'iconExtra': dict(arrow_ref),
            'iconGem': dict(arrow_ref),
            'tagNode': {'__id__': tag},
            'tagLabel': {'__id__': tag_label},
        })
        return row_comp

    base_row0 = build_row('baseRow0', top, 'BaseRow0', (0, -18), '攻击力', '+6')
    base_row1 = build_row('baseRow1', top, 'BaseRow1', (0, -72), '生命', '+0.06%')

    extra_root = make_node('extraRowsRoot', 'ExtraRowsRoot', top, (0, 0), False)
    uitransform(extra_root, 'extraRowsRoot:uitransform', (560, 240))
    attach(top, extra_root)
    extra_rows = []
    for i, row_y in enumerate((-126, -178, -230, -282)):
        extra_rows.append(build_row(f'extraRow{i}', extra_root, f'ExtraRow{i}', (0, row_y), '附加属性', '+0'))

    bottom = make_node('bottom', 'Bottom', panel)
    uitransform(bottom, 'bottom:uitransform', PANEL_SIZE)
    attach(panel, bottom)

    def build_button(prefix: str, name: str, pos: tuple, frame: str, text: str) -> tuple[int, int]:
        node = make_node(prefix, name, bottom, pos)
        uitransform(node, f'{prefix}:uitransform', (218, 90))
        sprite(node, f'{prefix}:sprite', frame, sliced=True)
        btn = button(node, f'{prefix}:button')
        attach(bottom, node)
        label_node = make_node(f'{prefix}:label', 'Label', node, (0, 2))
        uitransform(label_node, f'{prefix}:label:uitransform', (200, 44))
        lbl = label(label_node, f'{prefix}:label:label', text, font_size=34, line_height=40, tint=BTN_TEXT,
                    width=200, height=44, bold=True, outline=(OUTLINE_BLACK, 2))
        attach(node, label_node)
        return btn, lbl

    decompose_btn, decompose_label = build_button(
        'btnDecompose', 'BtnDecompose', (-140, -184), cancel_frame, '分解')
    wear_btn, wear_label = build_button(
        'btnWear', 'BtnWear', (140, -184), sure_frame, '穿戴')

    close = make_node('close', 'Close', bottom, (0, -302))
    uitransform(close, 'close:uitransform', (64, 64))
    sprite(close, 'close:sprite', close_frame)
    close_btn = button(close, 'close:button')
    attach(bottom, close)

    script_cid = compress_uuid(json.load(open(SCRIPT_META, encoding='utf8'))['uuid'])
    add_component(root, 'root:script', {
        '__type__': script_cid,
        'popupLayer': 0,
        'closeOnBlank': True,
        'contentNodes': [{'__id__': panel}],
        'motionEnabled': True,
        'panel': {'__id__': panel},
        'panelBgTransform': {'__id__': panel_bg_ui},
        'panelShadowTransform': {'__id__': panel_shadow_ui},
        'topRoot': {'__id__': top},
        'bottomRoot': {'__id__': bottom},
        'titleLabel': {'__id__': title_label},
        'iconFrame': {'__id__': icon_frame_sprite},
        'iconSprite': {'__id__': equip_icon_sprite},
        'rankLabel': {'__id__': rank_label},
        'nameLabel': {'__id__': name_label},
        'partLabel': {'__id__': part_label},
        'baseRows': [{'__id__': base_row0}, {'__id__': base_row1}],
        'extraRows': [{'__id__': ref} for ref in extra_rows],
        'extraRowsRoot': {'__id__': extra_root},
        'decomposeBtn': {'__id__': decompose_btn},
        'decomposeLabel': {'__id__': decompose_label},
        'wearBtn': {'__id__': wear_btn},
        'wearLabel': {'__id__': wear_label},
        'btnClose': {'__id__': close_btn},
    })

    return objects


def main() -> None:
    objects = build()
    with open(OUT, 'w', encoding='utf8') as handle:
        json.dump(objects, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    print(f'written {os.path.relpath(OUT, ROOT)} ({len(objects)} objects)')


if __name__ == '__main__':
    main()