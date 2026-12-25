# -*- coding: utf-8 -*-
"""生成排位赛改版预制体（720×1280 三页全屏 + 战报浮层 + 底栏）。

    assets/bundles/main-pages/ui/adventure/RankMatch.prefab

布局来自 `ranked_ui_slice_pack_720x1280` 效果图与切图规格（左上原点 → Cocos 中心原点
`x + w/2 - 360, 640 - (y + h/2)`）。子节点的局部坐标以父节点中心为原点直接给出。
fileId 用确定性派生（`sha1(seed)[:22]`）；重复执行覆盖同一份字节。

    python tools/ui/build_rank_match_prefab.py
"""
from __future__ import annotations

import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'assets/bundles/main-pages/ui/adventure/RankMatch.prefab')
PAGE_META = os.path.join(ROOT, 'assets/script/app/rankMatch/view/RankMatchPage.ts.meta')
OPPONENT_META = os.path.join(ROOT, 'assets/script/app/rankMatch/view/RankMatchOpponentRow.ts.meta')
LEADERBOARD_META = os.path.join(ROOT, 'assets/script/app/rankMatch/view/RankMatchLeaderboardRow.ts.meta')
REPORT_META = os.path.join(ROOT, 'assets/script/app/rankMatch/view/RankMatchReportRow.ts.meta')
ART_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/rankMatch')
TABBAR_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/tabbar')
BACK_FRAME_META = os.path.join(ROOT, 'assets/resources/image/common/ui/button/btn_back.png.meta')
CLOSE_FRAME_META = os.path.join(ROOT, 'assets/resources/image/common/ui/close/btn_close_red.png.meta')
WHITE_FRAME_META = os.path.join(ROOT, 'assets/resources/image/common/white.png.meta')

UI_2D_LAYER = 33554432
ROOT_SIZE = (720, 1280)
HERO_SCALE = 0.20
HERO_Y = 77  # 脚底落在 rm_pedestal_stone 顶面中心（原 140 悬在石台上方）
FOOTER_HEIGHT = 115.27950310559007


def c(r: int, g: int, b: int, a: int = 255) -> dict:
    return {'__type__': 'cc.Color', 'r': r, 'g': g, 'b': b, 'a': a}


WHITE = c(255, 255, 255)
BLACK = c(0, 0, 0)
TAB_TEXT = c(255, 254, 250)
CREAM_TEXT = c(246, 242, 230)
GOLD_TITLE = c(255, 227, 110)
GOLD_VALUE = c(255, 212, 90)
GREEN_VALUE = c(155, 232, 106)
SCORE_GREEN = c(92, 230, 92)
BODY_TEXT = c(59, 45, 34)
BODY_SUB = c(107, 90, 72)
BROWN_VALUE = c(107, 74, 36)
INK_DARK = c(74, 46, 22)
OUT_LINE_GLOD = c(74, 37, 8)
OUT_LINE_DARK = c(30, 34, 45)
OUT_LINE_BROWN = c(44, 30, 16)
OUT_LINE_GREEN = c(27, 46, 18)
OUT_LINE_PLAQUE = c(58, 58, 68)
OUT_LINE_BADGE = c(58, 36, 18)

DARK_PILL_TINT = c(128, 134, 156, 232)
LIGHT_PILL_TINT = c(190, 196, 214, 255)
INFO_BOX_TINT = c(116, 122, 146, 228)
LIST_INNER_TINT = c(232, 220, 200, 255)
ROW_TINT = c(255, 250, 240, 255)
STATS_TINT = c(244, 234, 216, 255)
COLUMN_HEAD_TINT = c(226, 231, 246, 255)
MASK_TINT = c(8, 12, 24, 170)
BLOCK_TINT = c(0, 0, 0, 170)
DOT_RED = c(255, 82, 70)
STATUS_TINT = c(110, 116, 136, 240)

# Widget align flags: TOP=1 MID=2 BOT=4 LEFT=8 CENTER=16 RIGHT=32
W_STRETCH = 45
W_TOP_LEFT = 9
W_TOP_RIGHT = 33
W_LEFT_VC = 10
W_RIGHT_VC = 34
W_BOTTOM_STRETCH = 44


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'pow-rank-match:{seed}'.encode('utf8')).hexdigest()[:22]


def compress_uuid(value: str) -> str:
    b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    raw = value.replace('-', '')
    assert len(raw) == 32, value
    out = raw[:5]
    for i in range(5, 32, 3):
        a, b, cc = int(raw[i], 16), int(raw[i + 1], 16), int(raw[i + 2], 16)
        out += b64[(a << 2) | (b >> 2)] + b64[((b & 3) << 4) | cc]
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
            '_id__': '',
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
               left: float = 0, right: float = 0, top: float = 0, bottom: float = 0) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Widget',
            '_alignFlags': align,
            '_target': None,
            '_left': left, '_right': right, '_top': top, '_bottom': bottom,
            '_horizontalCenter': 0, '_verticalCenter': 0,
            '_isAbsLeft': True, '_isAbsRight': True, '_isAbsTop': True, '_isAbsBottom': True,
            '_isAbsHorizontalCenter': True, '_isAbsVerticalCenter': True,
            '_originalWidth': size[0], '_originalHeight': size[1],
            '_alignMode': mode,
            '_lockFlags': 0,
        })

    def sprite(node_idx: int, seed: str, frame: str | None, sliced: bool = False,
               tint: dict = WHITE) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Sprite',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': dict(tint),
            '_spriteFrame': {'__uuid__': frame, '__expectedType__': 'cc.SpriteFrame'} if frame else None,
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

    def button(node_idx: int, seed: str, interactable: bool = True) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'cc.Button',
            'clickEvents': [],
            '_interactable': interactable,
            '_transition': 0,
            '_normalColor': dict(WHITE),
            '_hoverColor': c(211, 211, 211),
            '_pressedColor': dict(WHITE),
            '_disabledColor': c(124, 124, 124),
            '_normalSprite': None, '_hoverSprite': None, '_pressedSprite': None, '_disabledSprite': None,
            '_duration': 0.1,
            '_zoomScale': 1.2,
            '_target': None,
        })

    def block_input(node_idx: int, seed: str) -> int:
        return add_component(node_idx, seed, {'__type__': 'cc.BlockInputEvents'})

    def label(node_idx: int, seed: str, text: str, *, font_size: int, line_height: int,
              tint: dict, width: int, height: int, align: int = 1, valign: int = 1,
              wrap: bool = False, bold: bool = True, overflow: int = 2,
              font_family: str = 'Microsoft YaHei', outline: tuple[dict, float] | None = None) -> int:
        body = {
            '__type__': 'cc.Label',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': dict(tint),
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
            '_outlineColor': dict(outline[0]) if outline else dict(OUT_LINE_DARK),
            '_outlineWidth': outline[1] if outline else 0,
            '_enableShadow': False,
            '_shadowColor': dict(BLACK),
            '_shadowOffset': {'__type__': 'cc.Vec2', 'x': 2, 'y': 2},
            '_shadowBlur': 2,
        }
        return add_component(node_idx, seed, body)

    def skeleton(node_idx: int, seed: str) -> int:
        return add_component(node_idx, seed, {
            '__type__': 'sp.Skeleton',
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': dict(WHITE),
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
    white_frame = sprite_frame_uuid(WHITE_FRAME_META)

    def mk(parent: int | None, seed: str, name: str, pos, size, active: bool = True, scale=(1.0, 1.0)) -> int:
        node = make_node(seed, name, parent, pos, active=active, scale=scale)
        uitransform(node, f'{seed}:ut', size)
        if parent is not None:
            attach(parent, node)
        return node

    def full_view(seed: str, name: str, parent: int, active: bool = True) -> int:
        node = mk(parent, seed, name, (0, 0), ROOT_SIZE, active=active)
        widget(node, f'{seed}:widget', align=W_STRETCH, size=ROOT_SIZE)
        return node

    def full_mask(parent: int, seed: str, name: str, tint: dict) -> int:
        node = mk(parent, seed, name, (0, 0), ROOT_SIZE)
        sprite(node, f'{seed}:sprite', white_frame, tint=tint)
        block_input(node, f'{seed}:block')
        return node

    def text(parent: int, seed: str, name: str, pos, size, content: str, *, font_size: int,
             line_height: int, tint: dict, align: int = 1, bold: bool = True, overflow: int = 2,
             wrap: bool = False, outline: tuple[dict, float] | None = None,
             valign: int = 1) -> int:
        node = mk(parent, seed, name, pos, size)
        label(node, f'{seed}:label', content, font_size=font_size, line_height=line_height,
              tint=tint, width=size[0], height=size[1], align=align, valign=valign, bold=bold,
              overflow=overflow, wrap=wrap, outline=outline)
        return node

    def icon(parent: int, seed: str, name: str, pos, size, frame: str | None, tint: dict = WHITE) -> int:
        node = mk(parent, seed, name, pos, size)
        sprite(node, f'{seed}:sprite', frame, tint=tint)
        return node

    def rounded(parent: int, seed: str, name: str, pos, size, frame: str, tint: dict = WHITE,
                sliced: bool = True) -> tuple[int, int]:
        node = mk(parent, seed, name, pos, size)
        sp_idx = sprite(node, f'{seed}:sprite', frame, sliced=sliced, tint=tint)
        return node, sp_idx

    def nav_button(parent: int, seed: str, name: str, top: int, left: int, icon_frame: str,
                   caption: str, width: int = 78, height: int = 78) -> tuple[int, int]:
        node = mk(parent, seed, name, top_left(left, top, width, height), (72, 72))
        btn = button(node, f'{seed}:button')
        icon(parent=node, seed=f'{seed}:icon', name='Icon', pos=(0, 2), size=(44, 44), frame=icon_frame)
        text(node, f'{seed}:label', 'Label', (0, -34), (100, 24), caption, font_size=19, line_height=22,
             tint=WHITE, outline=(OUT_LINE_DARK, 2))
        return node, btn

    def cream_panel(parent: int, seed: str, name: str, top: int, height: int, width: int = 724,
                    center_x: float = 360, frame: str = 'rm_panel_cream') -> int:
        node = mk(parent, seed, name, top_left(center_x - width / 2, top, width, height), (width, height))
        sprite(node, f'{seed}:sprite', art(frame), sliced=True)
        return node

    def panel_plaque(panel: int, seed: str, content: str, *, font_size: int = 26, width: int = 300) -> int:
        size = objects[panel]['_components'][0]['__id__']
        panel_h = objects[size]['_contentSize']['height']
        return text(panel, seed, 'TitleLabel', (0, panel_h / 2 - 94), (width, 40), content,
                    font_size=font_size, line_height=40, tint=CREAM_TEXT, outline=(OUT_LINE_PLAQUE, 2))

    # ---- 0 asset header ----
    add({
        '__type__': 'cc.Prefab', '_name': 'RankMatch', '_objFlags': 0, '__editorExtras__': {},
        '_native': '', 'data': {'__id__': 1}, 'optimizationPolicy': 0, 'persistent': False,
    })

    # ---- 1 root ----
    root = make_node('root', 'RankMatch', None)
    assert root == 1
    uitransform(root, 'root:ut', ROOT_SIZE)
    sprite(root, 'root:sprite', art('rm_bg_arena'))
    widget(root, 'root:widget', align=W_STRETCH, size=ROOT_SIZE)
    block_input(root, 'root:block')

    # =====================================================================
    # OpponentsView
    # =====================================================================
    opponents_view = full_view('opponents', 'OpponentsView', root)

    ribbon = mk(opponents_view, 'opponents:ribbon', 'TitleRibbon', top_left(140, 20, 440, 148), (440, 148))
    sprite(ribbon, 'opponents:ribbon:sprite', art('rm_title_ribbon'))
    text(ribbon, 'opponents:title', 'TitleLabel', (0, 0), (360, 76), '排位赛', font_size=58,
         line_height=66, tint=GOLD_TITLE, outline=(OUT_LINE_GLOD, 4))
    preview_tag = text(opponents_view, 'opponents:previewTag', 'PreviewTag', top_left(14, 24, 126, 26),
                       (126, 26), '预览', font_size=18, line_height=24, tint=GOLD_TITLE, align=0,
                       outline=(OUT_LINE_DARK, 2))
    objects[preview_tag]['_active'] = False

    season_pill, _ = rounded(opponents_view, 'opponents:seasonPill', 'SeasonPill', top_left(18, 172, 246, 40),
                             (246, 40), art('rm_subtab_track'), tint=DARK_PILL_TINT)
    icon(season_pill, 'opponents:seasonPill:icon', 'Icon', (-106, 0), (24, 26), art('rm_icon_clock'))
    season_pill_label = text(season_pill, 'opponents:seasonPill:label', 'Label', (12, 0), (204, 32),
                             '第8赛季 · 丛林争霸', font_size=18, line_height=26, tint=GREEN_VALUE,
                             outline=(OUT_LINE_GREEN, 2))

    power_pill, _ = rounded(opponents_view, 'opponents:powerPill', 'PowerPill', top_left(266, 172, 186, 40),
                            (186, 40), art('rm_subtab_track'), tint=DARK_PILL_TINT)
    icon(power_pill, 'opponents:powerPill:icon', 'Icon', (-68, 1), (28, 26), art('rm_icon_fist'))
    point_value_label = text(power_pill, 'opponents:powerPill:label', 'Label', (14, 1), (112, 34),
                             '0', font_size=24, line_height=32, tint=GOLD_VALUE, outline=(OUT_LINE_DARK, 2))

    info_btn = mk(opponents_view, 'opponents:infoBtn', 'InfoButton', top_left(462, 176, 34, 34), (34, 34))
    sprite(info_btn, 'opponents:infoBtn:sprite', art('rm_subtab_active'), sliced=True)
    info_btn_comp = button(info_btn, 'opponents:infoBtn:button')
    text(info_btn, 'opponents:infoBtn:label', 'Label', (0, 1), (30, 30), '!', font_size=24, line_height=28,
         tint=BODY_TEXT)

    attempts_pill, _ = rounded(opponents_view, 'opponents:attemptsPill', 'AttemptsPill', top_left(504, 172, 200, 40),
                               (200, 40), art('rm_subtab_track'), tint=DARK_PILL_TINT)
    icon(attempts_pill, 'opponents:attemptsPill:icon', 'Icon', (-80, 0), (26, 24), art('rm_icon_swords'))
    challenge_count_label = text(attempts_pill, 'opponents:attemptsPill:label', 'Label', (-14, 0), (132, 32),
                                 '挑战次数 0', font_size=20, line_height=28, tint=WHITE,
                                 outline=(OUT_LINE_DARK, 2))
    plus_node, _ = rounded(attempts_pill, 'opponents:attemptsPill:plus', 'PlusBadge', (78, 0), (28, 28),
                           art('rm_subtab_active'))
    text(plus_node, 'opponents:attemptsPill:plus:label', 'Label', (0, 1), (26, 26), '+', font_size=22,
         line_height=26, tint=BODY_TEXT)

    info_box, _ = rounded(opponents_view, 'opponents:infoBox', 'InfoBox', top_left(20, 222, 168, 88),
                          (168, 88), art('rm_subtab_track'), tint=INFO_BOX_TINT)
    icon(info_box, 'opponents:infoBox:pointIcon', 'PointIcon', (-60, 20), (30, 32), art('rm_icon_point'))
    text(info_box, 'opponents:infoBox:pointCap', 'PointCaption', (-26, 20), (40, 30), '积分', font_size=20,
         line_height=28, tint=WHITE, outline=(OUT_LINE_DARK, 2))
    info_point_label = text(info_box, 'opponents:infoBox:pointValue', 'PointValue', (30, 20), (76, 30), '0',
                            font_size=22, line_height=30, tint=GOLD_VALUE, outline=(OUT_LINE_DARK, 2))
    icon(info_box, 'opponents:infoBox:starIcon', 'StarIcon', (-60, -20), (26, 24), art('rm_prog_star'))
    rank_value_label = text(info_box, 'opponents:infoBox:rankValue', 'RankValue', (12, -20), (124, 30), '未上榜',
                            font_size=22, line_height=30, tint=GOLD_TITLE, outline=(OUT_LINE_DARK, 2))

    report_btn_node, report_btn_comp = nav_button(opponents_view, 'opponents:reportBtn', 'ReportButton',
                                                  234, 622, art('rm_icon_btn_report'), '战报')
    icon(report_btn_node, 'opponents:reportBtn:dot', 'RedDot', (24, 24), (16, 16), art('rm_subtab_active'),
         tint=DOT_RED)
    rule_btn_node, rule_btn_comp = nav_button(opponents_view, 'opponents:ruleBtn', 'RuleButton',
                                              330, 622, art('rm_icon_btn_rule'), '规则')

    grade_badge = mk(opponents_view, 'opponents:badge', 'GradeBadge', top_left(286, 228, 148, 128), (148, 128))
    sprite(grade_badge, 'opponents:badge:sprite', art('rm_badge_bronze'))
    grade_badge_label = text(grade_badge, 'opponents:badge:label', 'Label', (0, -4), (116, 36), '青铜Ⅰ',
                             font_size=23, line_height=30, tint=c(255, 243, 208), outline=(OUT_LINE_BADGE, 3))

    pedestal = mk(opponents_view, 'opponents:pedestal', 'Pedestal', top_left(190, 498, 340, 181), (340, 181))
    sprite(pedestal, 'opponents:pedestal:sprite', art('rm_pedestal_stone'))

    hero = mk(opponents_view, 'opponents:hero', 'HeroSpine', (0, HERO_Y), (382, 326),
              scale=(HERO_SCALE, HERO_SCALE))
    hero_skel = skeleton(hero, 'opponents:hero:skeleton')

    progress_row = mk(opponents_view, 'opponents:progress', 'TierProgress', (0, 640 - 697), (720, 40))
    icon(progress_row, 'opponents:progress:leftBadge', 'LeftBadge', (-236, 0), (38, 34), art('rm_grade_mini'))
    tier_current_label = text(progress_row, 'opponents:progress:current', 'CurrentTier', (-180, 0), (72, 30),
                              '青铜Ⅰ', font_size=20, line_height=28, tint=WHITE, outline=(OUT_LINE_BROWN, 2))
    progress_track = mk(progress_row, 'opponents:progress:track', 'ProgressTrack', (0, 0), (280, 26))
    sprite(progress_track, 'opponents:progress:track:sprite', art('rm_subtab_track'), sliced=True)
    progress_track_ui = objects[progress_track]['_components'][0]
    progress_fill = make_node('opponents:progress:fill', 'ProgressFill', progress_track, (-140, 0))
    uitransform(progress_fill, 'opponents:progress:fill:ut', (280, 26), anchor=(0.0, 0.5))
    sprite(progress_fill, 'opponents:progress:fill:sprite', art('rm_prog_fill'), sliced=True)
    attach(progress_track, progress_fill)
    progress_fill_ui = objects[progress_fill]['_components'][0]
    progress_star = icon(progress_row, 'opponents:progress:star', 'ProgressStar', (-140, 12), (44, 40),
                         art('rm_prog_star'))
    tier_value_label = text(progress_row, 'opponents:progress:value', 'ValueLabel', (0, 0), (220, 26),
                            '0 / 100', font_size=21, line_height=26, tint=WHITE, outline=(OUT_LINE_DARK, 3))
    icon(progress_row, 'opponents:progress:rightBadge', 'RightBadge', (180, 0), (38, 34), art('rm_badge_silver'))
    tier_next_label = text(progress_row, 'opponents:progress:next', 'NextTier', (240, 0), (84, 30),
                           '白银Ⅰ', font_size=20, line_height=28, tint=WHITE, outline=(OUT_LINE_BROWN, 2))

    opponent_row_script = compress_uuid(json.load(open(OPPONENT_META, encoding='utf8'))['uuid'])
    opponent_rows = []
    opponent_card_xs = (18, 252, 486)
    for i, card_x in enumerate(opponent_card_xs):
        seed = f'opponent{i}'
        card = mk(opponents_view, seed, f'OpponentCard{i + 1}', top_left(card_x, 724, 216, 316), (216, 316))
        sprite(card, f'{seed}:frame', art('rm_opponent_card'))
        avatar = mk(card, f'{seed}:avatar', 'Avatar', (0, 47), (114, 114))
        avatar_sp = sprite(avatar, f'{seed}:avatar:sprite', None)
        frame_node = mk(card, f'{seed}:avatarFrame', 'AvatarFrame', (0, 47), (122, 122))
        sprite(frame_node, f'{seed}:avatarFrame:sprite', art('rm_avatar_frame'), sliced=True)
        name_label = text(card, f'{seed}:name', 'NameLabel', (0, -37), (196, 26), '对手', font_size=22,
                          line_height=26, tint=WHITE, outline=(OUT_LINE_DARK, 3))
        power_pill_node, _ = rounded(card, f'{seed}:power', 'PowerPill', (0, -60), (176, 26),
                                     art('rm_subtab_track'), tint=LIGHT_PILL_TINT)
        icon(power_pill_node, f'{seed}:power:icon', 'Icon', (-58, 0), (20, 18), art('rm_icon_fist'))
        power_label = text(power_pill_node, f'{seed}:power:label', 'Label', (14, 0), (128, 24), '战力 0',
                           font_size=17, line_height=22, tint=GOLD_VALUE, outline=(OUT_LINE_DARK, 2))
        expect_label = text(card, f'{seed}:expect', 'ExpectScoreLabel', (0, -82), (190, 24), '+0 分',
                            font_size=21, line_height=24, tint=SCORE_GREEN, outline=(OUT_LINE_DARK, 2))
        challenge_btn_node = mk(card, f'{seed}:challenge', 'ChallengeButton', (0, -110), (162, 40))
        challenge_bg = sprite(challenge_btn_node, f'{seed}:challenge:sprite', art('rm_btn_orange'), sliced=True)
        challenge_btn = button(challenge_btn_node, f'{seed}:challenge:button')
        challenge_label = text(challenge_btn_node, f'{seed}:challenge:label', 'Label', (0, 1), (144, 32),
                               '挑战', font_size=23, line_height=30, tint=WHITE, outline=(OUT_LINE_BROWN, 3))
        script = add_component(card, f'{seed}:script', {
            '__type__': opponent_row_script,
            'avatarSprite': {'__id__': avatar_sp},
            'nameLabel': objects[name_label]['_components'][1],
            'powerLabel': objects[power_label]['_components'][1],
            'expectScoreLabel': objects[expect_label]['_components'][1],
            'challengeButton': {'__id__': challenge_btn},
            'challengeButtonBg': {'__id__': challenge_bg},
            'challengeLabel': objects[challenge_label]['_components'][1],
        })
        opponent_rows.append(script)

    refresh_btn = mk(opponents_view, 'opponents:refreshBtn', 'RefreshBatchButton', top_left(132, 1078, 216, 64),
                     (216, 64))
    refresh_bg = sprite(refresh_btn, 'opponents:refreshBtn:sprite', art('rm_btn_orange'), sliced=True)
    refresh_btn_comp = button(refresh_btn, 'opponents:refreshBtn:button')
    icon(refresh_btn, 'opponents:refreshBtn:icon', 'Icon', (-68, 1), (28, 28), art('rm_icon_refresh_dark'))
    refresh_label = text(refresh_btn, 'opponents:refreshBtn:label', 'Label', (14, 1), (172, 40),
                         '换一批(免费0)', font_size=23, line_height=30, tint=WHITE, outline=(OUT_LINE_BROWN, 3))

    locked_btn = mk(opponents_view, 'opponents:lockedBtn', 'LockedActionButton', top_left(372, 1078, 216, 64),
                    (216, 64))
    sprite(locked_btn, 'opponents:lockedBtn:sprite', art('rm_btn_gray'), sliced=True)
    locked_btn_comp = button(locked_btn, 'opponents:lockedBtn:button', interactable=False)
    icon(locked_btn, 'opponents:lockedBtn:icon', 'Icon', (-74, 1), (24, 26), art('rm_icon_lock'))
    text(locked_btn, 'opponents:lockedBtn:label', 'Label', (10, 1), (150, 40), '暂未开放', font_size=23,
         line_height=30, tint=WHITE, outline=(OUT_LINE_DARK, 3))

    # =====================================================================
    # LeaderboardView
    # =====================================================================
    leaderboard_view = full_view('leaderboard', 'LeaderboardView', root, active=False)

    lb_ribbon = mk(leaderboard_view, 'leaderboard:ribbon', 'TitleRibbon', top_left(140, 14, 440, 148), (440, 148))
    sprite(lb_ribbon, 'leaderboard:ribbon:sprite', art('rm_title_ribbon'))
    leaderboard_title_label = text(lb_ribbon, 'leaderboard:title', 'TitleLabel', (0, 0), (400, 64),
                                   '第8赛季 · 丛林争霸', font_size=34, line_height=44, tint=GOLD_TITLE,
                                   outline=(OUT_LINE_GLOD, 4))

    podium = mk(leaderboard_view, 'leaderboard:podium', 'Podium', top_left(30, 200, 660, 371), (660, 371))
    sprite(podium, 'leaderboard:podium:sprite', art('rm_podium_top3'))
    podium_specs = (
        ('first', (0, 131), 92, (0, -84), 18, (0, -116)),
        ('second', (-210, 81), 88, (-200, -92), 18, (-200, -116)),
        ('third', (215, 71), 88, (212, -92), 18, (212, -116)),
    )
    podium_entries = []
    podium_avatar_sprites = []
    podium_name_labels = []
    podium_point_labels = []
    for idx, (tag, avatar_pos, avatar_size, name_pos, point_size, point_pos) in enumerate(podium_specs):
        seed = f'leaderboard:podium:{tag}'
        entry = mk(podium, seed, f'PodiumEntry{idx + 1}', (0, 0), (660, 371))
        avatar = mk(entry, f'{seed}:avatar', 'Avatar', avatar_pos, (avatar_size, avatar_size))
        avatar_sp = sprite(avatar, f'{seed}:avatar:sprite', None)
        avatar_frame = mk(entry, f'{seed}:avatarFrame', 'AvatarFrame', avatar_pos,
                          (avatar_size + 10, avatar_size + 10))
        sprite(avatar_frame, f'{seed}:avatarFrame:sprite', art('rm_avatar_frame'), sliced=True)
        name_node = text(entry, f'{seed}:name', 'NameLabel', name_pos, (170, 28), '玩家', font_size=20,
                         line_height=26, tint=BODY_TEXT)
        point_node = text(entry, f'{seed}:point', 'PointLabel', point_pos, (160, 24), '0 分',
                          font_size=16, line_height=22, tint=GOLD_TITLE, outline=(OUT_LINE_PLAQUE, 2))
        podium_entries.append(entry)
        podium_avatar_sprites.append(avatar_sp)
        podium_name_labels.append(objects[name_node]['_components'][1])
        podium_point_labels.append(objects[point_node]['_components'][1])

    list_panel = cream_panel(leaderboard_view, 'leaderboard:panel', 'ListPanel', 520, 598)
    panel_plaque(list_panel, 'leaderboard:panelTitle', '赛季排行', font_size=26, width=320)

    column_head = mk(list_panel, 'leaderboard:columns', 'ColumnHeader', (0, 598 / 2 - (668 - 520)), (608, 40))
    sprite(column_head, 'leaderboard:columns:sprite', art('rm_subtab_track'), sliced=True, tint=COLUMN_HEAD_TINT)
    text(column_head, 'leaderboard:columns:rank', 'RankCol', (-248, 0), (80, 32), '排名', font_size=21,
         line_height=28, tint=WHITE, outline=(OUT_LINE_DARK, 2))
    text(column_head, 'leaderboard:columns:name', 'NameCol', (-40, 0), (260, 32), '玩家', font_size=21,
         line_height=28, tint=WHITE, outline=(OUT_LINE_DARK, 2))
    text(column_head, 'leaderboard:columns:point', 'PointCol', (246, 0), (110, 32), '积分', font_size=21,
         line_height=28, tint=WHITE, outline=(OUT_LINE_DARK, 2))

    leaderboard_row_script = compress_uuid(json.load(open(LEADERBOARD_META, encoding='utf8'))['uuid'])
    leaderboard_rows = []
    row_centers = (716, 768, 820, 872, 924)
    for i, center_y in enumerate(row_centers):
        seed = f'leaderboard:row{i}'
        local_y = 598 / 2 - (center_y - 520)
        row = mk(list_panel, seed, f'LeaderboardRow{i + 1}', (0, local_y), (604, 48))
        sprite(row, f'{seed}:bg', art('rm_row_card'), sliced=True, tint=ROW_TINT)
        rank_label = text(row, f'{seed}:rank', 'RankLabel', (-248, 0), (72, 32), f'{i + 1}', font_size=24,
                          line_height=30, tint=BODY_TEXT)
        avatar = mk(row, f'{seed}:avatar', 'Avatar', (-192, 0), (36, 36))
        avatar_sp = sprite(avatar, f'{seed}:avatar:sprite', None)
        avatar_frame = mk(row, f'{seed}:avatarFrame', 'AvatarFrame', (-192, 0), (44, 44))
        sprite(avatar_frame, f'{seed}:avatarFrame:sprite', art('rm_avatar_frame'), sliced=True)
        name_label = text(row, f'{seed}:name', 'NameLabel', (-28, 0), (250, 34), '玩家', font_size=23,
                          line_height=30, tint=BODY_TEXT, align=0)
        point_label = text(row, f'{seed}:point', 'PointLabel', (244, 0), (110, 32), '0 分', font_size=23,
                           line_height=30, tint=BROWN_VALUE, align=2)
        script = add_component(row, f'{seed}:script', {
            '__type__': leaderboard_row_script,
            'rankLabel': objects[rank_label]['_components'][1],
            'avatarSprite': {'__id__': avatar_sp},
            'nameLabel': objects[name_label]['_components'][1],
            'pointLabel': objects[point_label]['_components'][1],
        })
        leaderboard_rows.append(script)

    lb_empty = mk(list_panel, 'leaderboard:empty', 'LeaderboardEmpty', (0, 598 / 2 - (840 - 520)), (560, 260),
                  active=False)
    icon(lb_empty, 'leaderboard:empty:icon', 'EmptyIcon', (0, 36), (150, 150), art('rm_icon_empty_swords'))
    leaderboard_empty_label = text(lb_empty, 'leaderboard:empty:label', 'EmptyLabel', (0, -62), (440, 44),
                                   '暂无排名数据', font_size=32, line_height=40, tint=BODY_TEXT)
    text(lb_empty, 'leaderboard:empty:hint', 'EmptyHint', (0, -100), (440, 30), '本赛季暂无匹配排名数据',
         font_size=21, line_height=28, tint=BODY_SUB, bold=False)

    lb_pager = mk(list_panel, 'leaderboard:pager', 'LeaderboardPager', (0, 598 / 2 - (1002 - 520)), (604, 52))
    lb_prev = mk(lb_pager, 'leaderboard:prev', 'PrevButton', (-188, 0), (140, 46))
    lb_prev_bg = sprite(lb_prev, 'leaderboard:prev:sprite', art('rm_btn_gray'), sliced=True)
    lb_prev_btn = button(lb_prev, 'leaderboard:prev:button')
    text(lb_prev, 'leaderboard:prev:label', 'Label', (0, 1), (130, 36), '‹ 上一页', font_size=21,
         line_height=26, tint=WHITE, outline=(OUT_LINE_DARK, 3))
    leaderboard_page_label = text(lb_pager, 'leaderboard:page', 'PageLabel', (0, 0), (160, 40), '1 / 1',
                                  font_size=26, line_height=32, tint=BODY_TEXT)
    lb_next = mk(lb_pager, 'leaderboard:next', 'NextButton', (188, 0), (140, 46))
    lb_next_bg = sprite(lb_next, 'leaderboard:next:sprite', art('rm_btn_orange'), sliced=True)
    lb_next_btn = button(lb_next, 'leaderboard:next:button')
    text(lb_next, 'leaderboard:next:label', 'Label', (0, 1), (130, 36), '下一页 ›', font_size=21,
         line_height=26, tint=WHITE, outline=(OUT_LINE_BROWN, 3))

    my_bar = mk(leaderboard_view, 'leaderboard:myBar', 'MyRankBar', top_left(28, 1064, 664, 80), (664, 80))
    sprite(my_bar, 'leaderboard:myBar:sprite', art('rm_my_rank_bar'), sliced=True)
    text(my_bar, 'leaderboard:myBar:caption', 'Caption', (-262, 0), (110, 32), '我的排名', font_size=21,
         line_height=28, tint=INK_DARK, align=0)
    icon(my_bar, 'leaderboard:myBar:icon', 'PointIcon', (-176, 0), (34, 38), art('rm_icon_point'))
    my_rank_num_label = text(my_bar, 'leaderboard:myBar:num', 'RankNumber', (-112, 0), (92, 36), '--',
                             font_size=27, line_height=34, tint=BODY_TEXT)
    my_avatar = mk(my_bar, 'leaderboard:myBar:avatar', 'Avatar', (-34, 0), (56, 56))
    my_avatar_sp = sprite(my_avatar, 'leaderboard:myBar:avatar:sprite', None)
    my_avatar_frame = mk(my_bar, 'leaderboard:myBar:avatarFrame', 'AvatarFrame', (-34, 0), (64, 64))
    sprite(my_avatar_frame, 'leaderboard:myBar:avatarFrame:sprite', art('rm_avatar_frame'), sliced=True)
    my_rank_grade_label = text(my_bar, 'leaderboard:myBar:grade', 'GradeLabel', (64, 0), (110, 32), '青铜Ⅰ',
                               font_size=24, line_height=30, tint=INK_DARK, align=0)
    my_rank_point_label = text(my_bar, 'leaderboard:myBar:point', 'PointLabel', (196, 0), (140, 34), '0 分',
                               font_size=25, line_height=32, tint=BODY_TEXT, align=2)
    icon(my_bar, 'leaderboard:myBar:trophy', 'TrophyIcon', (294, 0), (40, 37), art('rm_icon_trophy'))

    # =====================================================================
    # SeasonView
    # =====================================================================
    season_view = full_view('season', 'SeasonView', root, active=False)

    season_ribbon = mk(season_view, 'season:ribbon', 'TitleRibbon', top_left(140, 14, 440, 148), (440, 148))
    sprite(season_ribbon, 'season:ribbon:sprite', art('rm_title_ribbon'))
    season_title_label = text(season_ribbon, 'season:title', 'TitleLabel', (0, 0), (400, 64),
                              '第8赛季 · 丛林争霸', font_size=34, line_height=44, tint=GOLD_TITLE,
                              outline=(OUT_LINE_GLOD, 4))

    countdown_pill = mk(season_view, 'season:countdown', 'CountdownPill', top_left(214, 172, 292, 40), (292, 40))
    sprite(countdown_pill, 'season:countdown:sprite', art('rm_season_countdown_bg'), sliced=True)
    icon(countdown_pill, 'season:countdown:icon', 'Icon', (-122, 0), (24, 26), art('rm_icon_clock'))
    season_countdown_label = text(countdown_pill, 'season:countdown:label', 'Label', (14, 0), (244, 32),
                                  '赛季倒计时：5天 4小时', font_size=20, line_height=28, tint=c(230, 247, 212),
                                  outline=(OUT_LINE_GREEN, 2))

    reward_preview_node, reward_preview_btn = nav_button(season_view, 'season:rewardPreviewBtn',
                                                         'RewardPreviewButton', 150, 624,
                                                         art('rm_icon_btn_reward_preview'), '奖励预览')
    season_rules_node, season_rules_btn = nav_button(season_view, 'season:rulesBtn', 'SeasonRulesButton',
                                                     252, 624, art('rm_icon_btn_rule'), '赛季规则')

    roadmap_panel = cream_panel(season_view, 'season:roadmap', 'RoadmapPanel', 260, 374)
    panel_plaque(roadmap_panel, 'season:roadmapTitle', '段位晋级之路', font_size=26, width=320)
    roadmap_cy = 260 + 187
    icon(roadmap_panel, 'season:roadmap:curBadge', 'CurrentBadge',
         (-214, roadmap_cy - 430), (112, 97), art('rm_badge_bronze'))
    current_grade_label = text(roadmap_panel, 'season:roadmap:curLabel', 'CurrentGrade',
                               (-204, roadmap_cy - 500), (290, 32), '当前段位：青铜Ⅰ', font_size=19,
                               line_height=28, tint=BODY_TEXT)
    icon(roadmap_panel, 'season:roadmap:nextBadge', 'NextBadge',
         (214, roadmap_cy - 430), (112, 97), art('rm_badge_silver'))
    next_grade_label = text(roadmap_panel, 'season:roadmap:nextLabel', 'NextGrade',
                            (192, roadmap_cy - 500), (280, 32), '下一段位：白银Ⅰ', font_size=18,
                            line_height=28, tint=BODY_TEXT)
    roadmap_track_pos = (0, roadmap_cy - 430)
    roadmap_track = mk(roadmap_panel, 'season:roadmap:track', 'ProgressTrack', roadmap_track_pos, (280, 26))
    sprite(roadmap_track, 'season:roadmap:track:sprite', art('rm_subtab_track'), sliced=True)
    roadmap_fill = make_node('season:roadmap:fill', 'ProgressFill', roadmap_track, (-140, 0))
    uitransform(roadmap_fill, 'season:roadmap:fill:ut', (280, 26), anchor=(0.0, 0.5))
    sprite(roadmap_fill, 'season:roadmap:fill:sprite', art('rm_prog_fill'), sliced=True)
    attach(roadmap_track, roadmap_fill)
    roadmap_fill_ui = objects[roadmap_fill]['_components'][0]
    progress_star_node = icon(roadmap_panel, 'season:roadmap:star', 'ProgressStar',
                              (-140, roadmap_track_pos[1] + 12), (44, 40), art('rm_prog_star'))
    progress_value_label = text(roadmap_panel, 'season:roadmap:value', 'ValueLabel', roadmap_track_pos,
                                (220, 26), '0 / 100', font_size=21, line_height=26, tint=WHITE,
                                outline=(OUT_LINE_DARK, 3))

    tray_panel = cream_panel(season_view, 'season:tray', 'RewardTrayPanel', 513, 388, center_x=356,
                             frame='rm_tray_dark')
    panel_plaque(tray_panel, 'season:trayTitle', '赛季结算奖励', font_size=26, width=320)
    tray_cy = 513 + 388 / 2
    reward_card_specs = (
        ('chest', 'rm_reward_chest', 90, 62, '段位宝箱'),
        ('gem', 'rm_reward_gem', 64, 52, '钻石奖励'),
        ('shard', 'rm_reward_shard', 58, 58, '皮肤碎片'),
    )
    reward_icon_sprites = []
    reward_name_labels = []
    for idx, (tag, card_icon, icon_w, icon_h, caption) in enumerate(reward_card_specs):
        seed = f'season:tray:card{idx}'
        card_x = (-190, 0, 190)[idx]
        card = mk(tray_panel, seed, f'RewardCard{idx + 1}', (card_x, tray_cy - 714), (150, 150))
        sprite(card, f'{seed}:bg', art('rm_reward_card'), sliced=True)
        reward_icon_sprites.append(icon(card, f'{seed}:icon', 'Icon', (0, 20), (icon_w, icon_h),
                                        art(card_icon)))
        reward_name_labels.append(text(card, f'{seed}:name', 'NameLabel', (0, -46), (140, 26), caption,
                                       font_size=19, line_height=24, tint=WHITE, outline=(OUT_LINE_BROWN, 2)))

    mission_panel = cream_panel(season_view, 'season:mission', 'MissionPanel', 769, 442)
    panel_plaque(mission_panel, 'season:missionTitle', '赛季任务', font_size=26, width=320)
    mission_cy = 769 + 221
    mission_specs = (
        ('swords', 'rm_icon_swords', (0, 46), 600, 104, '累计挑战20次', '0/20'),
        ('trophy', 'rm_icon_trophy', (0, -63), 600, 104, '排位赛胜场达10次', '0/10'),
    )
    season_task_rows = []
    season_task_title_labels = []
    season_task_progress_labels = []
    season_task_track_transforms = []
    season_task_fill_transforms = []
    season_task_go_buttons = []
    season_task_go_bg_sprites = []
    season_task_go_labels = []
    for idx, (tag, task_icon, row_pos, row_w, row_h, title, progress) in enumerate(mission_specs):
        seed = f'season:mission:row{idx}'
        row = mk(mission_panel, seed, f'MissionRow{idx + 1}', row_pos, (row_w, row_h))
        sprite(row, f'{seed}:bg', art('rm_row_card'), sliced=True, tint=ROW_TINT)
        plate = mk(row, f'{seed}:plate', 'IconPlate', (-250, 0), (78, 78))
        sprite(plate, f'{seed}:plate:sprite', art('rm_reward_card'), sliced=True)
        icon(row, f'{seed}:icon', 'TaskIcon', (-250, 2), (48, 44), art(task_icon))
        title_label = text(row, f'{seed}:title', 'TitleLabel', (-52, 20), (290, 34), title, font_size=24,
                           line_height=30, tint=BODY_TEXT, align=0)
        track = mk(row, f'{seed}:track', 'ProgressTrack', (-52, -20), (280, 26))
        sprite(track, f'{seed}:track:sprite', art('rm_subtab_track'), sliced=True)
        fill = make_node(f'{seed}:fill', 'ProgressFill', track, (-140, 0))
        uitransform(fill, f'{seed}:fill:ut', (120, 26), anchor=(0.0, 0.5))
        sprite(fill, f'{seed}:fill:sprite', art('rm_prog_fill'), sliced=True)
        attach(track, fill)
        progress_label = text(track, f'{seed}:progress', 'ProgressLabel', (0, 0), (240, 26), progress,
                              font_size=20, line_height=26, tint=WHITE, outline=(OUT_LINE_DARK, 3))
        go_btn = mk(row, f'{seed}:go', 'GoButton', (222, 0), (132, 54))
        go_bg = sprite(go_btn, f'{seed}:go:sprite', art('rm_btn_orange'), sliced=True)
        go_btn_comp = button(go_btn, f'{seed}:go:button')
        go_label = text(go_btn, f'{seed}:go:label', 'Label', (0, 1), (110, 40), '前往', font_size=24,
                        line_height=30, tint=WHITE, outline=(OUT_LINE_BROWN, 3))
        season_task_rows.append(row)
        season_task_title_labels.append(objects[title_label]['_components'][1])
        season_task_progress_labels.append(objects[progress_label]['_components'][1])
        season_task_track_transforms.append(objects[track]['_components'][0])
        season_task_fill_transforms.append(objects[fill]['_components'][0])
        season_task_go_buttons.append(go_btn_comp)
        season_task_go_bg_sprites.append(go_bg)
        season_task_go_labels.append(objects[go_label]['_components'][1])

    achieved_stamp = mk(mission_panel, 'season:mission:stamp', 'AchievedStamp', (236, -128), (100, 50),
                        active=False)
    sprite(achieved_stamp, 'season:mission:stamp:sprite', art('rm_stamp_done'))

    # =====================================================================
    # Footer（与 RoleSkin / EquipEvolve 标准底栏同源）
    # =====================================================================
    footer = mk(root, 'footer', 'Footer', (0, -640 + FOOTER_HEIGHT / 2), (720, FOOTER_HEIGHT))
    sprite(footer, 'footer:sprite', tab('tabbar_bg'), sliced=True)
    widget(footer, 'footer:widget', align=W_BOTTOM_STRETCH, size=(720, FOOTER_HEIGHT))

    back = mk(footer, 'back', 'Back', (-273.5, 0), (145, 105))
    sprite(back, 'back:sprite', sprite_frame_uuid(BACK_FRAME_META))
    back_btn = button(back, 'back:button')
    widget(back, 'back:widget', align=W_LEFT_VC, size=(145, 105), left=14)

    def tab_slot(seed: str, name: str, right_margin: float, icon_stem: str, caption: str,
                 active: bool) -> tuple[int, int, int, int]:
        x = 360 - right_margin - 133 / 2
        node = mk(footer, seed, name, (x, 0), (133, 101))
        frame = tab('tab_bg_on' if active else 'tab_bg_off')
        sp_idx = sprite(node, f'{seed}:sprite', frame)
        btn = button(node, f'{seed}:button')
        widget(node, f'{seed}:widget', align=W_RIGHT_VC, size=(133, 101), right=right_margin)
        icon_node = icon(node, f'{seed}:icon', 'TabIcon', (0, 17), (52, 52),
                         tab(f'{icon_stem}_{"on" if active else "off"}'))
        label_node = text(node, f'{seed}:label', 'TabLabel', (0, -25.5), (52, 39.28), caption,
                          font_size=24, line_height=28, tint=TAB_TEXT, overflow=0, bold=False,
                          outline=(BLACK, 2))
        return node, sp_idx, btn, objects[icon_node]['_components'][1]['__id__']

    _, opponents_tab_sp, opponents_tab_btn, opponents_tab_icon = tab_slot(
        'tabOpponent', 'OpponentTab', 296, 'tab_opponent', '对手', True)
    _, leaderboard_tab_sp, leaderboard_tab_btn, leaderboard_tab_icon = tab_slot(
        'tabLeaderboard', 'LeaderboardTab', 153, 'tab_leaderboard', '排行榜', False)
    _, season_tab_sp, season_tab_btn, season_tab_icon = tab_slot(
        'tabSeason', 'SeasonTab', 10, 'tab_season', '赛季', False)

    # =====================================================================
    # ReportLayer（战报浮层，覆盖全屏含底栏）
    # =====================================================================
    report_layer = full_view('report', 'ReportLayer', root, active=False)
    full_mask(report_layer, 'report:mask', 'DimMask', MASK_TINT)

    report_panel = cream_panel(report_layer, 'report:panel', 'ReportPanel', 176, 930)
    block_input(report_panel, 'report:panel:block')
    report_cy = 176 + 465

    text(report_panel, 'report:title', 'TitleLabel', (0, 930 / 2 - 94), (320, 50), '排位战报', font_size=34,
         line_height=42, tint=GOLD_TITLE, outline=(OUT_LINE_GLOD, 4))

    report_close = mk(report_panel, 'report:close', 'CloseButton', (304, report_cy - 272), (58, 58))
    sprite(report_close, 'report:close:sprite', sprite_frame_uuid(CLOSE_FRAME_META))
    report_close_btn = button(report_close, 'report:close:button')

    stats_bar, _ = rounded(report_panel, 'report:stats', 'StatsBar', (0, report_cy - 382), (544, 68),
                           art('rm_row_card'), tint=STATS_TINT)
    stats_specs = (
        ('total', -184, 'rm_icon_swords', '总场次 0', 38, 34),
        ('winRate', 0, 'rm_icon_trophy', '胜率 0%', 38, 36),
        ('streak', 184, 'rm_report_win_icon', '连胜 0', 42, 32),
    )
    stats_labels = []
    for tag, gx, icon_name, caption, iw, ih in stats_specs:
        icon(stats_bar, f'report:stats:{tag}:icon', 'Icon', (gx - 74, 0), (iw, ih), art(icon_name))
        node = text(stats_bar, f'report:stats:{tag}:label', 'Label', (gx + 18, 0), (160, 34), caption,
                    font_size=22, line_height=30, tint=BODY_TEXT)
        stats_labels.append(node)
    report_total_label, report_win_rate_label, report_streak_label = stats_labels

    seg_track = mk(report_panel, 'report:seg', 'SegmentTrack', (0, report_cy - 456), (580, 62))
    sprite(seg_track, 'report:seg:sprite', art('rm_subtab_track'), sliced=True)
    cells = []
    for idx, (tag, x, caption, active) in enumerate((
        ('attack', -144, '挑战记录', True),
        ('defense', 144, '防守记录', False),
    )):
        seed = f'report:seg:{tag}'
        cell = mk(seg_track, seed, f'{tag.capitalize()}Tab', (x, 0), (282, 52))
        btn = button(cell, f'{seed}:button')
        bg_node = mk(cell, f'{seed}:activeBg', 'ActiveBg', (0, 0), (282, 52), active=active)
        sprite(bg_node, f'{seed}:activeBg:sprite', art('rm_subtab_active'), sliced=True)
        label_node = text(cell, f'{seed}:label', 'Label', (0, 0), (240, 40), caption, font_size=24,
                          line_height=30, tint=BODY_TEXT)
        cells.append((cell, btn, bg_node, label_node))
    (_, attack_sub_btn, attack_active_bg, attack_label_node), \
        (_, defense_sub_btn, defense_active_bg, defense_label_node) = cells

    list_box, _ = rounded(report_panel, 'report:list', 'ListBox', (0, report_cy - 708), (536, 424),
                          art('rm_row_card'), tint=LIST_INNER_TINT)

    report_row_script = compress_uuid(json.load(open(REPORT_META, encoding='utf8'))['uuid'])
    report_rows = []
    report_row_centers = (546, 622, 698, 774, 850)
    for i, center_y in enumerate(report_row_centers):
        seed = f'report:row{i}'
        row = mk(list_box, seed, f'ReportRow{i + 1}', (0, 708 - center_y), (504, 68))
        sprite(row, f'{seed}:bg', art('rm_row_card'), sliced=True, tint=ROW_TINT)
        avatar = mk(row, f'{seed}:avatar', 'Avatar', (-210, 0), (42, 42))
        avatar_sp = sprite(avatar, f'{seed}:avatar:sprite', None)
        avatar_frame = mk(row, f'{seed}:avatarFrame', 'AvatarFrame', (-210, 0), (50, 50))
        sprite(avatar_frame, f'{seed}:avatarFrame:sprite', art('rm_avatar_frame'), sliced=True)
        name_label = text(row, f'{seed}:name', 'NameLabel', (-64, 12), (220, 28), '玩家', font_size=22,
                          line_height=26, tint=BODY_TEXT, align=0)
        time_label = text(row, f'{seed}:time', 'TimeLabel', (-64, -14), (190, 24), '--', font_size=16,
                          line_height=22, tint=BODY_SUB, align=0, bold=False)
        result_icon = icon(row, f'{seed}:resultIcon', 'ResultIcon', (64, 0), (40, 32),
                           art('rm_report_win_icon'))
        result_label = text(row, f'{seed}:result', 'ResultLabel', (124, 0), (66, 32), '胜利', font_size=22,
                            line_height=28, tint=c(46, 134, 45))
        delta_label = text(row, f'{seed}:delta', 'DeltaLabel', (206, 0), (76, 32), '+0', font_size=22,
                           line_height=28, tint=c(198, 122, 18), align=2)
        script = add_component(row, f'{seed}:script', {
            '__type__': report_row_script,
            'avatarSprite': {'__id__': avatar_sp},
            'nameLabel': objects[name_label]['_components'][1],
            'timeLabel': objects[time_label]['_components'][1],
            'resultIconSprite': objects[result_icon]['_components'][1],
            'resultLabel': objects[result_label]['_components'][1],
            'deltaLabel': objects[delta_label]['_components'][1],
        })
        report_rows.append(script)

    reports_empty = mk(list_box, 'report:empty', 'ReportsEmpty', (0, 0), (480, 340), active=False)
    icon(reports_empty, 'report:empty:icon', 'EmptyIcon', (0, 40), (150, 150), art('rm_icon_empty_swords'))
    reports_empty_label = text(reports_empty, 'report:empty:label', 'EmptyLabel', (0, -58), (400, 42),
                               '暂无战报记录', font_size=32, line_height=40, tint=BODY_TEXT)
    text(reports_empty, 'report:empty:hint', 'EmptyHint', (0, -98), (440, 28),
         '参与排位挑战或防守后将在此展示记录', font_size=20, line_height=26, tint=BODY_SUB, bold=False)

    report_pager = mk(report_panel, 'report:pager', 'ReportPager', (0, report_cy - 968), (540, 52))
    rp_prev = mk(report_pager, 'report:prev', 'PrevButton', (-192, 0), (140, 46))
    reports_prev_bg = sprite(rp_prev, 'report:prev:sprite', art('rm_btn_gray'), sliced=True)
    reports_prev_btn = button(rp_prev, 'report:prev:button')
    text(rp_prev, 'report:prev:label', 'Label', (0, 1), (130, 36), '‹ 上一页', font_size=21,
         line_height=26, tint=WHITE, outline=(OUT_LINE_DARK, 3))
    reports_page_label = text(report_pager, 'report:page', 'PageLabel', (0, 0), (140, 36), '1 / 1',
                              font_size=26, line_height=32, tint=BODY_TEXT)
    rp_next = mk(report_pager, 'report:next', 'NextButton', (192, 0), (140, 46))
    reports_next_bg = sprite(rp_next, 'report:next:sprite', art('rm_btn_orange'), sliced=True)
    reports_next_btn = button(rp_next, 'report:next:button')
    text(rp_next, 'report:next:label', 'Label', (0, 1), (130, 36), '下一页 ›', font_size=21,
         line_height=26, tint=WHITE, outline=(OUT_LINE_BROWN, 3))

    # =====================================================================
    # OverlayLayer（规则 / 奖励预览浮层）
    # =====================================================================
    overlay_layer = full_view('overlay', 'OverlayLayer', root, active=False)
    overlay_mask = mk(overlay_layer, 'overlay:mask', 'Mask', (0, 0), ROOT_SIZE)
    sprite(overlay_mask, 'overlay:mask:sprite', white_frame, tint=BLOCK_TINT)
    overlay_mask_btn = button(overlay_mask, 'overlay:mask:button')

    overlay_panel = cream_panel(overlay_layer, 'overlay:panel', 'OverlayPanel', 230, 760, width=640)
    block_input(overlay_panel, 'overlay:panel:block')
    overlay_cy = 230 + 380
    overlay_title_label = text(overlay_panel, 'overlay:title', 'TitleLabel', (0, 760 / 2 - 94), (340, 44),
                               '排位赛赛季规则', font_size=29, line_height=38, tint=GOLD_TITLE,
                               outline=(OUT_LINE_GLOD, 3))
    overlay_body_label = text(overlay_panel, 'overlay:body', 'BodyLabel', (0, overlay_cy - 636), (544, 480),
                              '排位赛规则说明', font_size=18, line_height=21, tint=BODY_TEXT, align=0,
                              valign=0, bold=False, overflow=1, wrap=True)
    overlay_close = mk(overlay_panel, 'overlay:close', 'CloseButton', (266, overlay_cy - 320), (56, 56))
    sprite(overlay_close, 'overlay:close:sprite', sprite_frame_uuid(CLOSE_FRAME_META))
    overlay_close_btn = button(overlay_close, 'overlay:close:button')

    # =====================================================================
    # StatusBar（加载 / 失败 / 提示条）
    # =====================================================================
    status_bar = mk(root, 'status', 'StatusBar', (0, 640 - 612), (620, 60), active=False)
    sprite(status_bar, 'status:sprite', art('rm_subtab_track'), sliced=True, tint=STATUS_TINT)
    status_label = text(status_bar, 'status:label', 'StatusLabel', (-30, 0), (480, 36), '正在读取排位赛数据…',
                        font_size=22, line_height=28, tint=WHITE, outline=(OUT_LINE_DARK, 2))
    reload_btn_node = mk(status_bar, 'status:reload', 'ReloadButton', (236, 0), (120, 44))
    sprite(reload_btn_node, 'status:reload:sprite', art('rm_btn_orange'), sliced=True)
    reload_btn = button(reload_btn_node, 'status:reload:button')
    text(reload_btn_node, 'status:reload:label', 'Label', (0, 1), (110, 34), '重试', font_size=22,
         line_height=28, tint=WHITE, outline=(OUT_LINE_BROWN, 2))
    objects[reload_btn_node]['_active'] = False

    # ---- root script ----
    page_cid = compress_uuid(json.load(open(PAGE_META, encoding='utf8'))['uuid'])

    def ref(node_idx: int) -> dict:
        comps = objects[node_idx]['_components']
        return {'__id__': comps[0]}

    add_component(root, 'root:script', {
        '__type__': page_cid,
        'popupLayer': 0,
        'closeOnBlank': False,
        'contentNodes': [],
        'motionEnabled': False,
        'closeButton': {'__id__': back_btn},
        'opponentsTabBtn': {'__id__': opponents_tab_btn},
        'leaderboardTabBtn': {'__id__': leaderboard_tab_btn},
        'seasonTabBtn': {'__id__': season_tab_btn},
        'mainTabSprites': [{'__id__': opponents_tab_sp}, {'__id__': leaderboard_tab_sp}, {'__id__': season_tab_sp}],
        'tabActiveFrame': {'__uuid__': tab('tab_bg_on'), '__expectedType__': 'cc.SpriteFrame'},
        'tabInactiveFrame': {'__uuid__': tab('tab_bg_off'), '__expectedType__': 'cc.SpriteFrame'},
        'mainTabIconSprites': [{'__id__': opponents_tab_icon}, {'__id__': leaderboard_tab_icon}, {'__id__': season_tab_icon}],
        'mainTabIconFrames': [
            {'__uuid__': tab('tab_opponent_on'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': tab('tab_opponent_off'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': tab('tab_leaderboard_on'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': tab('tab_leaderboard_off'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': tab('tab_season_on'), '__expectedType__': 'cc.SpriteFrame'},
            {'__uuid__': tab('tab_season_off'), '__expectedType__': 'cc.SpriteFrame'},
        ],
        'opponentsView': {'__id__': opponents_view},
        'leaderboardView': {'__id__': leaderboard_view},
        'seasonView': {'__id__': season_view},
        'reportLayer': {'__id__': report_layer},
        'pointValueLabel': objects[info_point_label]['_components'][1],
        'powerValueLabel': objects[point_value_label]['_components'][1],
        'rankValueLabel': objects[rank_value_label]['_components'][1],
        'previewTagLabel': objects[preview_tag]['_components'][1],
        'seasonPillLabel': objects[season_pill_label]['_components'][1],
        'gradeBadgeLabel': objects[grade_badge_label]['_components'][1],
        'heroPreview': {'__id__': hero_skel},
        'challengeCountLabel': objects[challenge_count_label]['_components'][1],
        'opponentRows': [{'__id__': s} for s in opponent_rows],
        'refreshBatchBtn': {'__id__': refresh_btn_comp},
        'refreshBatchBg': objects[refresh_btn]['_components'][1],
        'refreshBatchLabel': objects[refresh_label]['_components'][1],
        'lockedActionBtn': {'__id__': locked_btn_comp},
        'reportBtn': {'__id__': report_btn_comp},
        'ruleBtn': {'__id__': rule_btn_comp},
        'infoBtn': {'__id__': info_btn_comp},
        'leaderboardTitleLabel': objects[leaderboard_title_label]['_components'][1],
        'leaderboardRows': [{'__id__': s} for s in leaderboard_rows],
        'podiumEntries': [{'__id__': n} for n in podium_entries],
        'podiumAvatarSprites': [{'__id__': s} for s in podium_avatar_sprites],
        'podiumNameLabels': podium_name_labels,
        'podiumPointLabels': podium_point_labels,
        'leaderboardEmptyNode': {'__id__': lb_empty},
        'leaderboardEmptyLabel': objects[leaderboard_empty_label]['_components'][1],
        'leaderboardPrevBtn': {'__id__': lb_prev_btn},
        'leaderboardPrevBg': {'__id__': lb_prev_bg},
        'leaderboardPageLabel': objects[leaderboard_page_label]['_components'][1],
        'leaderboardNextBtn': {'__id__': lb_next_btn},
        'leaderboardNextBg': {'__id__': lb_next_bg},
        'myRankBarNode': {'__id__': my_bar},
        'myRankNumLabel': objects[my_rank_num_label]['_components'][1],
        'myRankAvatarSprite': {'__id__': my_avatar_sp},
        'myRankGradeLabel': objects[my_rank_grade_label]['_components'][1],
        'myRankPointLabel': objects[my_rank_point_label]['_components'][1],
        'reportCloseBtn': {'__id__': report_close_btn},
        'reportTotalLabel': objects[report_total_label]['_components'][1],
        'reportWinRateLabel': objects[report_win_rate_label]['_components'][1],
        'reportStreakLabel': objects[report_streak_label]['_components'][1],
        'attackSubTabBtn': {'__id__': attack_sub_btn},
        'defenseSubTabBtn': {'__id__': defense_sub_btn},
        'attackSubTabActiveBg': {'__id__': attack_active_bg},
        'defenseSubTabActiveBg': {'__id__': defense_active_bg},
        'attackSubTabLabel': objects[attack_label_node]['_components'][1],
        'defenseSubTabLabel': objects[defense_label_node]['_components'][1],
        'reportRows': [{'__id__': s} for s in report_rows],
        'reportWinIconFrame': {'__uuid__': art('rm_report_win_icon'), '__expectedType__': 'cc.SpriteFrame'},
        'reportLoseIconFrame': {'__uuid__': art('rm_report_lose_icon'), '__expectedType__': 'cc.SpriteFrame'},
        'reportsEmptyNode': {'__id__': reports_empty},
        'reportsEmptyLabel': objects[reports_empty_label]['_components'][1],
        'reportsPrevBtn': {'__id__': reports_prev_btn},
        'reportsPrevBg': {'__id__': reports_prev_bg},
        'reportsPageLabel': objects[reports_page_label]['_components'][1],
        'reportsNextBtn': {'__id__': reports_next_btn},
        'reportsNextBg': {'__id__': reports_next_bg},
        'seasonTitleLabel': objects[season_title_label]['_components'][1],
        'seasonCountdownLabel': objects[season_countdown_label]['_components'][1],
        'currentGradeLabel': objects[current_grade_label]['_components'][1],
        'nextGradeLabel': objects[next_grade_label]['_components'][1],
        'progressTrackTransform': objects[roadmap_track]['_components'][0],
        'progressFillTransform': roadmap_fill_ui,
        'progressStarNode': {'__id__': progress_star_node},
        'progressValueLabel': objects[progress_value_label]['_components'][1],
        'tierCurrentLabel': objects[tier_current_label]['_components'][1],
        'tierNextLabel': objects[tier_next_label]['_components'][1],
        'tierProgressTrackTransform': progress_track_ui,
        'tierProgressFillTransform': progress_fill_ui,
        'tierProgressStarNode': {'__id__': progress_star},
        'tierProgressValueLabel': objects[tier_value_label]['_components'][1],
        'rewardIconSprites': [objects[n]['_components'][1] for n in reward_icon_sprites],
        'rewardNameLabels': [objects[n]['_components'][1] for n in reward_name_labels],
        'rewardChestFrame': {'__uuid__': art('rm_reward_chest'), '__expectedType__': 'cc.SpriteFrame'},
        'rewardGemFrame': {'__uuid__': art('rm_reward_gem'), '__expectedType__': 'cc.SpriteFrame'},
        'rewardShardFrame': {'__uuid__': art('rm_reward_shard'), '__expectedType__': 'cc.SpriteFrame'},
        'rewardPreviewBtn': {'__id__': reward_preview_btn},
        'seasonRulesBtn': {'__id__': season_rules_btn},
        'seasonTaskRows': [{'__id__': n} for n in season_task_rows],
        'seasonTaskTitleLabels': season_task_title_labels,
        'seasonTaskProgressLabels': season_task_progress_labels,
        'seasonTaskTrackTransforms': season_task_track_transforms,
        'seasonTaskFillTransforms': season_task_fill_transforms,
        'seasonTaskGoButtons': [{'__id__': b} for b in season_task_go_buttons],
        'seasonTaskGoBgSprites': [{'__id__': b} for b in season_task_go_bg_sprites],
        'seasonTaskGoLabels': season_task_go_labels,
        'achievedStampNode': {'__id__': achieved_stamp},
        'statusBarNode': {'__id__': status_bar},
        'statusLabel': objects[status_label]['_components'][1],
        'reloadBtn': {'__id__': reload_btn},
        'overlayNode': {'__id__': overlay_layer},
        'overlayTitleLabel': objects[overlay_title_label]['_components'][1],
        'overlayBodyLabel': objects[overlay_body_label]['_components'][1],
        'overlayCloseBtn': {'__id__': overlay_close_btn},
        'overlayMaskBtn': {'__id__': overlay_mask_btn},
    })

    return objects


def main() -> None:
    objects = build()
    with open(OUT, 'w', encoding='utf8') as handle:
        json.dump(objects, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    with open(OUT + '.meta', encoding='utf8') as handle:
        meta = json.load(handle)
    meta['userData'] = {'syncNodeName': 'RankMatch'}
    with open(OUT + '.meta', 'w', encoding='utf8') as handle:
        json.dump(meta, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    print(f'written {os.path.relpath(OUT, ROOT)} ({len(objects)} objects)')


if __name__ == '__main__':
    main()