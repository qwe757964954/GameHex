"""生成「商城 · 概率说明」弹窗预制体。

    assets/bundles/main-pages/ui/Store/StoreProbability.prefab

结构（720x1280 全屏，面板 600 宽居中，高度随内容自适应；必得/稀有/保底三个独立分组，
每组 = 装饰线标题 + Layout 竖向列表，奖励行由模板动态克隆）：

    StoreProbability          720x1280  Widget 全拉伸 + StoreProbabilityPage
    ├─ Dim                    720x1280  white 染黑 alpha=150
    └─ Panel                  600x760   Sprite(qb_panel 9-slice)
        ├─ Title              (0, 369)  442x121 木板 + 「概率说明」44pt
        ├─ Content            (0, 276, 锚点顶中) 516 宽  Layout(竖向/容器自适应)
        │   ├─ MustSection    Header(线+点+「必得奖励」) + MustList(Layout)
        │   ├─ RareSection    Header(线+点+「稀有奖励」) + RareList(Layout)
        │   └─ GuaranteeSection Header(线+点+「保底说明」) + GuaranteeList(Layout)
        ├─ ConfirmButton      (0, -308) 244x84 黄色「确定」+ Button(NONE)
        ├─ Templates          (0, 0, 隐藏)  动态行模板容器
        │   └─ RowTemplate    516x62  StoreProbabilityRow（行卡 qb_card 9-slice）
        │       ├─ Bg / Tag(TagBorder+TagFill+TagLabel) / Icon / NameLabel / PercentLabel
        └─ EmptyLabel         (0, 610, 隐藏) 未配置奖励兜底文字

fileId 用确定性派生（`sha1(seed)[:22]`）；重复执行覆盖同一份字节。

    python tools/ui/build_store_probability_prefab.py
"""
from __future__ import annotations

import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'assets/bundles/main-pages/ui/Store/StoreProbability.prefab')
SCRIPT_META = os.path.join(ROOT, 'assets/script/app/store/StoreProbabilityPage.ts.meta')
ROW_META = os.path.join(ROOT, 'assets/script/app/store/StoreProbabilityRow.ts.meta')
RES_IMG = os.path.join(ROOT, 'assets/resources/image')
MAIN_IMG = os.path.join(ROOT, 'assets/bundles/main-pages/image')
MAIN_ICON = os.path.join(ROOT, 'assets/bundles/main-pages/icons')

UI_2D_LAYER = 33554432
ROOT_SIZE = (720, 1280)
PANEL_SIZE = (600, 760)
ROW_SIZE = (516, 62)

WHITE = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}
DIM_COLOR = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 150}
TITLE_OUTLINE = {'__type__': 'cc.Color', 'r': 64, 'g': 38, 'b': 22, 'a': 255}
HEADING_COLOR = {'__type__': 'cc.Color', 'r': 84, 'g': 52, 'b': 26, 'a': 255}
NAME_COLOR = {'__type__': 'cc.Color', 'r': 74, 'g': 46, 'b': 26, 'a': 255}
PERCENT_COLOR = {'__type__': 'cc.Color', 'r': 198, 'g': 106, 'b': 22, 'a': 255}
BTN_TEXT = {'__type__': 'cc.Color', 'r': 255, 'g': 254, 'b': 250, 'a': 255}
DOT_TINT = {'__type__': 'cc.Color', 'r': 150, 'g': 112, 'b': 74, 'a': 255}
TAG_BORDER_TINT = {'__type__': 'cc.Color', 'r': 124, 'g': 76, 'b': 20, 'a': 255}
TAG_FILL_TINT = {'__type__': 'cc.Color', 'r': 224, 'g': 158, 'b': 66, 'a': 255}


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'pow-store-probability:{seed}'.encode('utf8')).hexdigest()[:22]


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

    def layout(node_idx: int, seed: str, *, spacing_y: int, width: int, height: int) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Layout',
            '_resizeMode': 1,
            '_layoutType': 2,
            '_cellSize': {'__type__': 'cc.Size', 'width': width, 'height': height},
            '_startAxis': 0,
            '_paddingLeft': 0, '_paddingRight': 0, '_paddingTop': 0, '_paddingBottom': 0,
            '_spacingX': 0, '_spacingY': spacing_y,
            '_verticalDirection': 1,
            '_horizontalDirection': 0,
            '_constraint': 0,
            '_constraintNum': 0,
            '_affectedByScale': False,
            '_isAlign': False,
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
              bold: bool = False, outline: tuple[dict, int] | None = None) -> int:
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
            '_enableWrapText': False,
            '_font': None,
            '_isSystemFontUsed': True,
            '_spacingX': 0,
            '_isItalic': False,
            '_isBold': bold,
            '_isUnderline': False,
            '_underlineHeight': 2,
            '_cacheMode': 0,
            '_enableOutline': outline is not None,
            '_outlineColor': color(outline[0]) if outline else color(TITLE_OUTLINE),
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
    round_rect_frame = res_art('common/prim_round_rect.png.meta')
    confirm_frame = res_art('common/ui/button/btn_primary_yellow.png.meta')
    panel_frame = main_art('card_quality_bonus/qb_panel.png.meta')
    plank_frame = main_art('card_quality_bonus/qb_title_plank.png.meta')
    row_frame = main_art('card_quality_bonus/qb_card.png.meta')
    divider_frame = main_art('card_quality_bonus/qb_divider.png.meta')
    dot_frame = main_art('card/dot_white.png.meta')
    icon_frame = icon_art('gem/图标_随机宝石宝箱.png.meta')

    row_cid = compress_uuid(json.load(open(ROW_META, encoding='utf8'))['uuid'])
    page_cid = compress_uuid(json.load(open(SCRIPT_META, encoding='utf8'))['uuid'])

    add({
        '__type__': 'cc.Prefab', '_name': 'StoreProbability', '_objFlags': 0, '__editorExtras__': {},
        '_native': '', 'data': {'__id__': 1}, 'optimizationPolicy': 0, 'persistent': False,
    })

    root = make_node('root', 'StoreProbability', None)
    assert root == 1
    uitransform(root, 'root:uitransform', ROOT_SIZE)
    widget(root, 'root:widget', align=45, size=ROOT_SIZE)

    dim = make_node('dim', 'Dim', root)
    uitransform(dim, 'dim:uitransform', ROOT_SIZE)
    widget(dim, 'dim:widget', align=45, size=ROOT_SIZE)
    sprite(dim, 'dim:sprite', white_frame, tint=DIM_COLOR)
    attach(root, dim)

    panel = make_node('panel', 'Panel', root)
    panel_ui = uitransform(panel, 'panel:uitransform', PANEL_SIZE)
    sprite(panel, 'panel:sprite', panel_frame, sliced=True)
    attach(root, panel)

    title = make_node('title', 'Title', panel, (0, PANEL_SIZE[1] / 2 - 11))
    uitransform(title, 'title:uitransform', (442, 121))
    attach(panel, title)
    plank = make_node('title:plank', 'Plank', title)
    uitransform(plank, 'title:plank:uitransform', (442, 121))
    sprite(plank, 'title:plank:sprite', plank_frame)
    attach(title, plank)
    title_label_node = make_node('title:label', 'TitleLabel', title, (0, -2))
    uitransform(title_label_node, 'title:label:uitransform', (320, 64))
    title_label = label(title_label_node, 'title:label:label', '概率说明', font_size=44, line_height=56,
                        tint=WHITE, width=320, height=64, bold=True, outline=(TITLE_OUTLINE, 4))
    attach(title, title_label_node)

    content = make_node('content', 'Content', panel, (0, PANEL_SIZE[1] / 2 - 104))
    content_ui = uitransform(content, 'content:uitransform', (516, 0), anchor=(0.5, 1.0))
    content_layout = layout(content, 'content:layout', spacing_y=26, width=516, height=60)
    attach(panel, content)

    def build_section(prefix: str, heading_text: str) -> tuple[int, int, int]:
        section = make_node(prefix, prefix, content)
        uitransform(section, f'{prefix}:uitransform', (516, 36), anchor=(0.5, 1.0))
        layout(section, f'{prefix}:layout', spacing_y=8, width=516, height=36)
        attach(content, section)

        header = make_node(f'{prefix}:header', 'Header', section)
        uitransform(header, f'{prefix}:header:uitransform', (516, 36), anchor=(0.5, 1.0))
        attach(section, header)

        line_l = make_node(f'{prefix}:lineL', 'LineL', header, (-171, 0))
        uitransform(line_l, f'{prefix}:lineL:uitransform', (174, 2))
        sprite(line_l, f'{prefix}:lineL:sprite', divider_frame)
        attach(header, line_l)

        dot_l = make_node(f'{prefix}:dotL', 'DotL', header, (-78, 0))
        uitransform(dot_l, f'{prefix}:dotL:uitransform', (10, 10))
        sprite(dot_l, f'{prefix}:dotL:sprite', dot_frame, tint=DOT_TINT)
        attach(header, dot_l)

        heading_node = make_node(f'{prefix}:heading', 'Heading', header)
        uitransform(heading_node, f'{prefix}:heading:uitransform', (130, 36))
        heading_label = label(heading_node, f'{prefix}:heading:label', heading_text, font_size=26, line_height=34,
                              tint=HEADING_COLOR, width=130, height=36, bold=True)
        attach(header, heading_node)

        dot_r = make_node(f'{prefix}:dotR', 'DotR', header, (78, 0))
        uitransform(dot_r, f'{prefix}:dotR:uitransform', (10, 10))
        sprite(dot_r, f'{prefix}:dotR:sprite', dot_frame, tint=DOT_TINT)
        attach(header, dot_r)

        line_r = make_node(f'{prefix}:lineR', 'LineR', header, (171, 0))
        uitransform(line_r, f'{prefix}:lineR:uitransform', (174, 2))
        sprite(line_r, f'{prefix}:lineR:sprite', divider_frame)
        attach(header, line_r)

        list_node = make_node(f'{prefix}:list', 'List', section)
        uitransform(list_node, f'{prefix}:list:uitransform', (516, 0), anchor=(0.5, 1.0))
        list_layout = layout(list_node, f'{prefix}:list:layout', spacing_y=12, width=516, height=ROW_SIZE[1])
        attach(section, list_node)
        return section, heading_label, list_layout

    must_section, must_heading, must_list = build_section('MustSection', '必得奖励')
    rare_section, rare_heading, rare_list = build_section('RareSection', '稀有奖励')
    guarantee_section, guarantee_heading, guarantee_list = build_section('GuaranteeSection', '保底说明')

    confirm = make_node('confirm', 'ConfirmButton', panel, (0, -PANEL_SIZE[1] / 2 + 72))
    uitransform(confirm, 'confirm:uitransform', (244, 84))
    sprite(confirm, 'confirm:sprite', confirm_frame, sliced=True)
    confirm_btn = button(confirm, 'confirm:button')
    attach(panel, confirm)
    confirm_label_node = make_node('confirm:label', 'Label', confirm, (0, 2))
    uitransform(confirm_label_node, 'confirm:label:uitransform', (220, 48))
    confirm_label = label(confirm_label_node, 'confirm:label:label', '确定', font_size=34, line_height=42,
                          tint=BTN_TEXT, width=220, height=48, bold=True, outline=(TITLE_OUTLINE, 3))
    attach(confirm, confirm_label_node)

    templates = make_node('templates', 'Templates', panel, (0, 0), False)
    uitransform(templates, 'templates:uitransform', ROW_SIZE)
    attach(panel, templates)

    row = make_node('row', 'RowTemplate', templates, (0, 0), False)
    uitransform(row, 'row:uitransform', ROW_SIZE)
    attach(templates, row)

    row_bg = make_node('row:bg', 'Bg', row)
    uitransform(row_bg, 'row:bg:uitransform', ROW_SIZE)
    sprite(row_bg, 'row:bg:sprite', row_frame, sliced=True)
    attach(row, row_bg)

    tag = make_node('row:tag', 'Tag', row, (-202, 0))
    uitransform(tag, 'row:tag:uitransform', (88, 38))
    attach(row, tag)
    tag_border_node = make_node('row:tag:border', 'TagBorder', tag)
    uitransform(tag_border_node, 'row:tag:border:uitransform', (88, 38))
    tag_border = sprite(tag_border_node, 'row:tag:border:sprite', round_rect_frame, sliced=True, tint=TAG_BORDER_TINT)
    attach(tag, tag_border_node)
    tag_fill_node = make_node('row:tag:fill', 'TagFill', tag)
    uitransform(tag_fill_node, 'row:tag:fill:uitransform', (82, 32))
    tag_fill = sprite(tag_fill_node, 'row:tag:fill:sprite', round_rect_frame, sliced=True, tint=TAG_FILL_TINT)
    attach(tag, tag_fill_node)
    tag_label_node = make_node('row:tag:label', 'TagLabel', tag)
    uitransform(tag_label_node, 'row:tag:label:uitransform', (76, 30))
    tag_label = label(tag_label_node, 'row:tag:label:label', '传说', font_size=22, line_height=28,
                      tint=WHITE, width=76, height=30, bold=True)
    attach(tag, tag_label_node)

    row_icon = make_node('row:icon', 'Icon', row, (-202, 0))
    uitransform(row_icon, 'row:icon:uitransform', (54, 54))
    row_icon_sprite = sprite(row_icon, 'row:icon:sprite', icon_frame)
    attach(row, row_icon)

    name_node = make_node('row:name', 'NameLabel', row, (-148, 0))
    uitransform(name_node, 'row:name:uitransform', (240, 40), anchor=(0.0, 0.5))
    name_label = label(name_node, 'row:name:label', '传世宝石箱 x1', font_size=26, line_height=36,
                       tint=NAME_COLOR, width=240, height=40, align=0, bold=True)
    attach(row, name_node)

    percent_node = make_node('row:percent', 'PercentLabel', row, (238, 0))
    uitransform(percent_node, 'row:percent:uitransform', (134, 40), anchor=(1.0, 0.5))
    percent_label = label(percent_node, 'row:percent:label', '100%', font_size=28, line_height=36,
                          tint=PERCENT_COLOR, width=134, height=40, align=2, bold=True)
    attach(row, percent_node)

    add_component(row, 'row:script', {
        '__type__': row_cid,
        'tagNode': {'__id__': tag},
        'tagBorder': {'__id__': tag_border},
        'tagFill': {'__id__': tag_fill},
        'tagLabel': {'__id__': tag_label},
        'icon': {'__id__': row_icon_sprite},
        'nameLabel': {'__id__': name_label},
        'percentLabel': {'__id__': percent_label},
    })

    empty_node = make_node('empty', 'EmptyLabel', panel, (0, PANEL_SIZE[1] / 2 - 150), False)
    uitransform(empty_node, 'empty:uitransform', (460, 40))
    empty_label = label(empty_node, 'empty:label', '该宝箱未配置奖励', font_size=26, line_height=34,
                        tint=NAME_COLOR, width=460, height=40)
    attach(panel, empty_node)

    add_component(root, 'root:script', {
        '__type__': page_cid,
        'popupLayer': 0,
        'closeOnBlank': True,
        'contentNodes': [{'__id__': panel}],
        'motionEnabled': True,
        'panel': {'__id__': panel},
        'panelTransform': {'__id__': panel_ui},
        'titleNode': {'__id__': title},
        'titleLabel': {'__id__': title_label},
        'content': {'__id__': content},
        'contentTransform': {'__id__': content_ui},
        'contentLayout': {'__id__': content_layout},
        'mustSection': {'__id__': must_section},
        'mustHeading': {'__id__': must_heading},
        'mustList': {'__id__': must_list},
        'rareSection': {'__id__': rare_section},
        'rareHeading': {'__id__': rare_heading},
        'rareList': {'__id__': rare_list},
        'guaranteeSection': {'__id__': guarantee_section},
        'guaranteeHeading': {'__id__': guarantee_heading},
        'guaranteeList': {'__id__': guarantee_list},
        'rowTemplate': {'__id__': row},
        'emptyLabel': {'__id__': empty_label},
        'confirmButton': {'__id__': confirm_btn},
        'confirmLabel': {'__id__': confirm_label},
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