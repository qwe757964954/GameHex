"""生成「品质加成」弹窗预制体（按效果图改版）。

    assets/bundles/main-pages/ui/card/LineupQualityBonus.prefab

结构（720×1280 全屏，面板 664×910 居中）：

    LineupQualityBonus          720×1280  Widget 全拉伸 + LineupQualityBonusPage
    ├─ Dim                      720×1280  white 染黑 alpha=150
    └─ Panel                    664×910   Sprite(qb_panel 9-slice)
        ├─ Title                (0, 444)  442×121 木板 + 「品质加成」44pt 白字棕描边
        ├─ DescBox              (0, 282)  573×130 Sprite(qb_desc 9-slice) + 说明文案 23pt
        ├─ PurpleCard           (0, 49)   576×276 Sprite(qb_card 9-slice)
        │   ├─ HeaderBand       (0, 97.5) 549×61  Sprite(qb_band_purple 9-slice)
        │   ├─ Icon             (-233, 97) 64×64  icon_quality_epic
        │   ├─ Title            (-187, 97.5, 锚点左) 史诗兵种 28pt
        │   ├─ CountPill        (189, 97.5) 145×36 Sprite(qb_pill_purple 9-slice)
        │   │   └─ Count        已上阵 N位 24pt 白字
        │   ├─ Divider          (0, -33.25) 527×2
        │   ├─ Tier1/Tier2      (0, 15.5) / (0, -82.25)
        │   │   ├─ Badge        (-209, 0) 110×70 Sprite(qb_badge_purple)
        │   │   │   ├─ Lock     (-31, 8) 22×27 qb_lock
        │   │   │   ├─ ProgressTrack (2, -21) 88×8 qb_progress_track_purple 9-slice
        │   │   │   │   └─ ProgressFill (-44, 0, 锚点左) 88×8 qb_progress_fill_purple 9-slice
        │   │   │   └─ TierCount (16, 7) 2/3 25pt 白字
        │   │   ├─ TierText     (-133.5, 0, 锚点左) 两行 23pt
        │   │   └─ TierState    (215.5, 0) 未生效/已生效 23pt
        │   └─ (同上 Tier1/Tier2)
        ├─ GoldCard             (0, -251) 576×276（同 PurpleCard，换金色资源）
        └─ CloseButton          (302, 434) 70×70  btn_close_red + Button(NONE)

fileId 用确定性派生（`sha1(seed)[:22]`）；重复执行覆盖同一份字节。

    python tools/ui/build_quality_bonus_prefab.py
"""
from __future__ import annotations

import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'assets/bundles/main-pages/ui/card/LineupQualityBonus.prefab')
META = OUT + '.meta'
SCRIPT_META = os.path.join(ROOT, 'assets/script/app/card/LineupQualityBonusPage.ts.meta')
ART_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/card_quality_bonus')
ICON_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/carddetail/identity')
RES_DIR = os.path.join(ROOT, 'assets/resources/image')

UI_2D_LAYER = 33554432
ROOT_SIZE = (720, 1280)
PANEL_SIZE = (664, 910)
CARD_SIZE = (576, 276)
BADGE_SIZE = (110, 70)
PROGRESS_WIDTH = 88

WHITE = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}
DIM_COLOR = {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 150}
TITLE_OUTLINE = {'__type__': 'cc.Color', 'r': 64, 'g': 38, 'b': 22, 'a': 255}
DESC_COLOR = {'__type__': 'cc.Color', 'r': 64, 'g': 46, 'b': 32, 'a': 255}
TIER_TEXT_COLOR = {'__type__': 'cc.Color', 'r': 66, 'g': 48, 'b': 33, 'a': 255}
TIER_IDLE_COLOR = {'__type__': 'cc.Color', 'r': 150, 'g': 154, 'b': 164, 'a': 255}

RARITY = {
    'purple': {
        'card': 'PurpleCard',
        'title': '史诗兵种',
        'titleColor': {'__type__': 'cc.Color', 'r': 121, 'g': 54, 'b': 168, 'a': 255},
        'icon': os.path.join(ICON_DIR, 'icon_quality_epic.png.meta'),
    },
    'gold': {
        'card': 'GoldCard',
        'title': '传说兵种',
        'titleColor': {'__type__': 'cc.Color', 'r': 160, 'g': 103, 'b': 34, 'a': 255},
        'icon': os.path.join(ICON_DIR, 'icon_quality_legendary.png.meta'),
    },
}


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'pow-quality-bonus:{seed}'.encode('utf8')).hexdigest()[:22]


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

    def make_node(seed: str, name: str, parent: int | None, pos=(0.0, 0.0)) -> int:
        idx = add({})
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
            '_outlineColor': color(outline[0]) if outline else color(TITLE_OUTLINE),
            '_outlineWidth': outline[1] if outline else 2,
            '_enableShadow': False,
            '_shadowColor': {'__type__': 'cc.Color', 'r': 0, 'g': 0, 'b': 0, 'a': 255},
            '_shadowOffset': {'__type__': 'cc.Vec2', 'x': 2, 'y': 2},
            '_shadowBlur': 2,
        }
        return add_component(node_idx, seed, body)

    art = lambda name: sprite_frame_uuid(os.path.join(ART_DIR, f'{name}.png.meta'))

    # 0 asset header
    add({
        '__type__': 'cc.Prefab', '_name': 'LineupQualityBonus', '_objFlags': 0, '__editorExtras__': {},
        '_native': '', 'data': {'__id__': 1}, 'optimizationPolicy': 0, 'persistent': False,
    })

    root = make_node('root', 'LineupQualityBonus', None)
    assert root == 1
    uitransform(root, 'root:uitransform', ROOT_SIZE)
    widget(root, 'root:widget', align=45, size=ROOT_SIZE)

    dim = make_node('dim', 'Dim', root)
    uitransform(dim, 'dim:uitransform', ROOT_SIZE)
    widget(dim, 'dim:widget', align=45, size=ROOT_SIZE)
    sprite(dim, 'dim:sprite', sprite_frame_uuid(os.path.join(RES_DIR, 'common/white.png.meta')), tint=DIM_COLOR)
    attach(root, dim)

    panel = make_node('panel', 'Panel', root)
    uitransform(panel, 'panel:uitransform', PANEL_SIZE)
    sprite(panel, 'panel:sprite', art('qb_panel'), sliced=True)
    attach(root, panel)

    # ---- Title ----
    title = make_node('title', 'Title', panel, (0, 444))
    uitransform(title, 'title:uitransform', (442, 121))
    attach(panel, title)
    plank = make_node('title:plank', 'Plank', title)
    uitransform(plank, 'title:plank:uitransform', (442, 121))
    sprite(plank, 'title:plank:sprite', art('qb_title_plank'))
    attach(title, plank)
    title_label_node = make_node('title:label', 'TitleLabel', title, (0, -2))
    uitransform(title_label_node, 'title:label:uitransform', (320, 64))
    title_label = label(title_label_node, 'title:label:label', '品质加成', font_size=44, line_height=56,
                        tint=WHITE, width=320, height=64, bold=True, outline=(TITLE_OUTLINE, 4))
    attach(title, title_label_node)

    # ---- DescBox ----
    desc_box = make_node('desc', 'DescBox', panel, (0, 282))
    uitransform(desc_box, 'desc:uitransform', (573, 130))
    sprite(desc_box, 'desc:sprite', art('qb_desc'), sliced=True)
    attach(panel, desc_box)
    desc_node = make_node('desc:label', 'Desc', desc_box, (16, 0))
    uitransform(desc_node, 'desc:label:uitransform', (540, 92))
    desc_label = label(desc_node, 'desc:label:label',
                       '上阵兵种达到指定品质组合时，可提升该品质兵种\n在战斗中出现概率（降低该兵营最低品质或没有\n的概率）',
                       font_size=23, line_height=30, tint=DESC_COLOR, width=540, height=92,
                       align=0, valign=1)
    attach(desc_box, desc_node)

    # ---- Cards ----
    cards = {}
    card_y = {'purple': 49, 'gold': -251}
    for rarity in ('purple', 'gold'):
        cfg = RARITY[rarity]
        card = make_node(f'card:{rarity}', cfg['card'], panel, (0, card_y[rarity]))
        uitransform(card, f'card:{rarity}:uitransform', CARD_SIZE)
        sprite(card, f'card:{rarity}:sprite', art('qb_card'), sliced=True)
        attach(panel, card)

        band = make_node(f'card:{rarity}:band', 'HeaderBand', card, (0, 97.5))
        uitransform(band, f'card:{rarity}:band:uitransform', (549, 61))
        sprite(band, f'card:{rarity}:band:sprite', art(f'qb_band_{rarity}'), sliced=True)
        attach(card, band)

        icon = make_node(f'card:{rarity}:icon', 'Icon', card, (-233, 97))
        uitransform(icon, f'card:{rarity}:icon:uitransform', (64, 64))
        sprite(icon, f'card:{rarity}:icon:sprite', sprite_frame_uuid(cfg['icon']))
        attach(card, icon)

        title_node = make_node(f'card:{rarity}:title', 'Title', card, (-187, 97.5))
        uitransform(title_node, f'card:{rarity}:title:uitransform', (180, 44), anchor=(0.0, 0.5))
        title_lbl = label(title_node, f'card:{rarity}:title:label', cfg['title'], font_size=28,
                          line_height=36, tint=cfg['titleColor'], width=180, height=44,
                          align=0, valign=1, bold=True)
        attach(card, title_node)

        pill = make_node(f'card:{rarity}:pill', 'CountPill', card, (189, 97.5))
        uitransform(pill, f'card:{rarity}:pill:uitransform', (145, 36))
        sprite(pill, f'card:{rarity}:pill:sprite', art(f'qb_pill_{rarity}'), sliced=True)
        attach(card, pill)
        count_node = make_node(f'card:{rarity}:count', 'Count', pill)
        uitransform(count_node, f'card:{rarity}:count:uitransform', (135, 34))
        count_lbl = label(count_node, f'card:{rarity}:count:label', '', font_size=24, line_height=32,
                          tint=WHITE, width=135, height=34, align=1, valign=1, bold=True)
        attach(pill, count_node)

        divider = make_node(f'card:{rarity}:divider', 'Divider', card, (0, -33.25))
        uitransform(divider, f'card:{rarity}:divider:uitransform', (527, 2))
        sprite(divider, f'card:{rarity}:divider:sprite', art('qb_divider'))
        attach(card, divider)

        tier_labels = []
        tier_states = []
        tier_counts = []
        tier_fills = []
        for index, row_y in ((0, 15.5), (1, -82.25)):
            tier = make_node(f'card:{rarity}:tier{index}', f'Tier{index + 1}', card, (0, row_y))
            uitransform(tier, f'card:{rarity}:tier{index}:uitransform', (530, 64))
            attach(card, tier)

            badge = make_node(f'card:{rarity}:tier{index}:badge', 'Badge', tier, (-209, 0))
            uitransform(badge, f'card:{rarity}:tier{index}:badge:uitransform', BADGE_SIZE)
            sprite(badge, f'card:{rarity}:tier{index}:badge:sprite', art(f'qb_badge_{rarity}'))
            attach(tier, badge)

            lock = make_node(f'card:{rarity}:tier{index}:lock', 'Lock', badge, (-31, 8))
            uitransform(lock, f'card:{rarity}:tier{index}:lock:uitransform', (22, 27))
            sprite(lock, f'card:{rarity}:tier{index}:lock:sprite', art('qb_lock'))
            attach(badge, lock)

            track = make_node(f'card:{rarity}:tier{index}:track', 'ProgressTrack', badge, (2, -21))
            uitransform(track, f'card:{rarity}:tier{index}:track:uitransform', (PROGRESS_WIDTH, 8))
            sprite(track, f'card:{rarity}:tier{index}:track:sprite', art(f'qb_progress_track_{rarity}'),
                   sliced=True)
            attach(badge, track)
            fill = make_node(f'card:{rarity}:tier{index}:fill', 'ProgressFill', track, (-PROGRESS_WIDTH / 2, 0))
            fill_ui = uitransform(fill, f'card:{rarity}:tier{index}:fill:uitransform',
                                  (PROGRESS_WIDTH, 8), anchor=(0.0, 0.5))
            sprite(fill, f'card:{rarity}:tier{index}:fill:sprite', art(f'qb_progress_fill_{rarity}'),
                   sliced=True)
            attach(track, fill)

            count_tier_node = make_node(f'card:{rarity}:tier{index}:count', 'TierCount', badge, (16, 7))
            uitransform(count_tier_node, f'card:{rarity}:tier{index}:count:uitransform', (70, 34))
            count_tier_lbl = label(count_tier_node, f'card:{rarity}:tier{index}:count:label', '0/0',
                                   font_size=25, line_height=32, tint=WHITE, width=70, height=34,
                                   align=1, valign=1, bold=True)
            attach(badge, count_tier_node)

            text_node = make_node(f'card:{rarity}:tier{index}:text', 'TierText', tier, (-133.5, 0))
            uitransform(text_node, f'card:{rarity}:tier{index}:text:uitransform', (300, 64), anchor=(0.0, 0.5))
            tier_lbl = label(text_node, f'card:{rarity}:tier{index}:text:label', '', font_size=23,
                             line_height=30, tint=TIER_TEXT_COLOR, width=300, height=64,
                             align=0, valign=1)
            attach(tier, text_node)

            state_node = make_node(f'card:{rarity}:tier{index}:state', 'TierState', tier, (215.5, 0))
            uitransform(state_node, f'card:{rarity}:tier{index}:state:uitransform', (110, 36))
            state_lbl = label(state_node, f'card:{rarity}:tier{index}:state:label', '',
                              font_size=23, line_height=32, tint=TIER_IDLE_COLOR,
                              width=110, height=36, align=1, valign=1)
            attach(tier, state_node)

            tier_labels.append(tier_lbl)
            tier_states.append(state_lbl)
            tier_counts.append(count_tier_lbl)
            tier_fills.append(fill_ui)

        cards[rarity] = {
            'card': card, 'title': title_lbl, 'count': count_lbl,
            'tierLabels': tier_labels, 'tierStates': tier_states,
            'tierCounts': tier_counts, 'tierFills': tier_fills,
        }

    # ---- CloseButton ----
    close = make_node('close', 'CloseButton', panel, (302, 434))
    uitransform(close, 'close:uitransform', (70, 70))
    sprite(close, 'close:sprite', sprite_frame_uuid(os.path.join(RES_DIR, 'common/ui/close/btn_close_red.png.meta')))
    close_button = button(close, 'close:button')
    attach(panel, close)

    # ---- Script ----
    script_meta = json.load(open(SCRIPT_META, encoding='utf8'))
    script_cid = compress_uuid(script_meta['uuid'])
    add_component(root, 'root:script', {
        '__type__': script_cid,
        'popupLayer': 0,
        'closeOnBlank': True,
        'contentNodes': [{'__id__': panel}],
        'motionEnabled': True,
        'descLabel': {'__id__': desc_label},
        'closeButton': {'__id__': close_button},
        'purpleCard': {'__id__': cards['purple']['card']},
        'purpleTitleLabel': {'__id__': cards['purple']['title']},
        'purpleCountLabel': {'__id__': cards['purple']['count']},
        'purpleTierLabels': [{'__id__': ref} for ref in cards['purple']['tierLabels']],
        'purpleTierStates': [{'__id__': ref} for ref in cards['purple']['tierStates']],
        'purpleTierCounts': [{'__id__': ref} for ref in cards['purple']['tierCounts']],
        'purpleTierFills': [{'__id__': ref} for ref in cards['purple']['tierFills']],
        'goldCard': {'__id__': cards['gold']['card']},
        'goldTitleLabel': {'__id__': cards['gold']['title']},
        'goldCountLabel': {'__id__': cards['gold']['count']},
        'goldTierLabels': [{'__id__': ref} for ref in cards['gold']['tierLabels']],
        'goldTierStates': [{'__id__': ref} for ref in cards['gold']['tierStates']],
        'goldTierCounts': [{'__id__': ref} for ref in cards['gold']['tierCounts']],
        'goldTierFills': [{'__id__': ref} for ref in cards['gold']['tierFills']],
    })

    return objects


def main() -> None:
    objects = build()
    with open(OUT, 'w', encoding='utf8') as handle:
        json.dump(objects, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    with open(META, encoding='utf8') as handle:
        meta = json.load(handle)
    meta['userData'] = {'syncNodeName': 'LineupQualityBonus', 'hasIcon': False}
    with open(META, 'w', encoding='utf8') as handle:
        json.dump(meta, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    print(f'written {os.path.relpath(OUT, ROOT)} ({len(objects)} objects)')


if __name__ == '__main__':
    main()