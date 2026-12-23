# -*- coding: utf-8 -*-
"""把成长基金（Fund.prefab）改造成「皮肤页同款底栏」：
- 去掉左下角浮动的 Close（原 cu_btn_fan_hui 123×123，压在解锁按钮上）与 148 高 Actions 操作栏；
- 新 Footer 720×115（tabbar_bg）贴底：左返回 Back 145×105（btn_back，左 14 垂直居中），
  右侧复用原 Tabs 虚拟列表（415×101，右 10，间距 8），模板 133×101（tab_bg_off/on）+ 52×52 图标 + 24 号白字黑描边；
- 顶部 Tabs 移除后：Columns top 354、Rewards top 420 / bottom 234、ChapterArt top 839 / bottom 241；
- Unlock / Claim 299×96 上移到页签栏上方（bottom 127，中心 x ±170）；Preview 同步上移并补深色圆角底板。

幂等：脚本按节点名定位，重跑不会重复建节点（Back / TabIcon 已存在即拒绝写入）。
    python tools/ui/patch_fund_footer.py
    python tools/ui/patch_fund_footer.py --check
"""
from __future__ import annotations

import hashlib
import io
import json
import sys

PREFAB = 'assets/bundles/main-pages/ui/Fund/Fund.prefab'

ROOT = 1  # 脚本里写死，载入后校验
UI_2D_LAYER = 33554432

TABBAR_BG = '02149096-1afa-4050-8885-877ac4f8f01e@f9941'
TAB_BG_OFF = '15424d67-b837-45db-84b1-f923b0140a57@f9941'
TAB_BG_ON = 'a63fa0b6-950c-4f8e-bf3e-fb55e79bd551@f9941'
BTN_BACK = '343282ab-f8a4-4824-bb64-a21c226bb93b@f9941'
CARD_BG = '2669d410-abb9-4a15-8678-68bc87dbde50@f9941'
BOTTOM_FADE = 'dc9e764b-9383-42a4-afb1-c7f521f60c84@f9941'
# 解锁按钮与「一键领取」同款 chest 按钮造型（130×54），仅换金色配色
UNLOCK_BTN = '83bfb125-1ce6-4ac2-be50-52c1e14c839f@f9941'
LEVEL_ON = '587c60ff-a4e8-4401-8e76-f13493ec4c2b@f9941'
LEVEL_OFF = '7d141590-d28a-4fb0-aefb-3c9de2458bd6@f9941'
CHAPTER_ON = '12bdbc9d-ea58-40a1-a2ef-d582c5c89c90@f9941'
CHAPTER_OFF = '2a0beecb-ff43-4c12-9ef0-5e4c6563f957@f9941'


def stable_file_id(seed: str) -> str:
    return hashlib.sha1(f'fund-footer:{seed}'.encode('utf8')).hexdigest()[:22]


def vec3(x: float, y: float, z: float = 0) -> dict:
    return {'__type__': 'cc.Vec3', 'x': x, 'y': y, 'z': z}


def color(r: int, g: int, b: int, a: int = 255) -> dict:
    return {'__type__': 'cc.Color', 'r': r, 'g': g, 'b': b, 'a': a}


def make_node(name: str, parent: int, x: float, y: float, active: bool = True) -> dict:
    return {
        '__type__': 'cc.Node', '_name': name, '_objFlags': 0, '__editorExtras__': {},
        '_parent': {'__id__': parent}, '_children': [], '_active': active, '_components': [],
        '_prefab': None, '_lpos': vec3(x, y), '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
        '_lscale': vec3(1, 1, 1), '_mobility': 0, '_layer': UI_2D_LAYER, '_euler': vec3(0, 0, 0), '_id': '',
    }


def make_prefab_info(seed: str, root: int) -> dict:
    return {
        '__type__': 'cc.PrefabInfo', 'root': {'__id__': root}, 'asset': {'__id__': 0},
        'fileId': stable_file_id(seed), 'instance': None, 'targetOverrides': None, 'nestedPrefabInstanceRoots': None,
    }


def make_uitransform(node: int, w: float, h: float, ax: float = 0.5, ay: float = 0.5) -> dict:
    return {
        '__type__': 'cc.UITransform', '_name': '', '_objFlags': 0, '__editorExtras__': {},
        'node': {'__id__': node}, '_enabled': True, '__prefab': None,
        '_contentSize': {'__type__': 'cc.Size', 'width': w, 'height': h},
        '_anchorPoint': {'__type__': 'cc.Vec2', 'x': ax, 'y': ay}, '_id': '',
    }


def make_sprite(node: int, frame: str, c: dict | None = None, sp_type: int = 0, size_mode: int = 0) -> dict:
    return {
        '__type__': 'cc.Sprite', '_name': '', '_objFlags': 0, '__editorExtras__': {},
        'node': {'__id__': node}, '_enabled': True, '__prefab': None,
        '_customMaterial': None, '_srcBlendFactor': 2, '_dstBlendFactor': 4,
        '_color': c or color(255, 255, 255), '_spriteFrame': {'__uuid__': frame, '__expectedType__': 'cc.SpriteFrame'},
        '_type': sp_type, '_fillType': 0, '_sizeMode': size_mode, '_fillCenter': {'__type__': 'cc.Vec2', 'x': 0, 'y': 0},
        '_fillStart': 0, '_fillRange': 0, '_isTrimmedMode': False, '_useGrayscale': False, '_atlas': None, '_id': '',
    }


def make_widget(node: int, flags: int, left: float, right: float, top: float, bottom: float,
                hc: float, vc: float, ow: float, oh: float) -> dict:
    return {
        '__type__': 'cc.Widget', '_name': '', '_objFlags': 0, '__editorExtras__': {},
        'node': {'__id__': node}, '_enabled': True, '__prefab': None,
        '_alignFlags': flags, '_target': None, '_left': left, '_right': right, '_top': top, '_bottom': bottom,
        '_horizontalCenter': hc, '_verticalCenter': vc,
        '_isAbsLeft': True, '_isAbsRight': True, '_isAbsTop': True, '_isAbsBottom': True,
        '_isAbsHorizontalCenter': True, '_isAbsVerticalCenter': True,
        '_originalWidth': ow, '_originalHeight': oh, '_alignMode': 2, '_lockFlags': 0, '_id': '',
    }


def make_button(node: int) -> dict:
    return {
        '__type__': 'cc.Button', '_name': '', '_objFlags': 0, '__editorExtras__': {},
        'node': {'__id__': node}, '_enabled': True, '__prefab': None,
        'clickEvents': [], '_interactable': True, '_transition': 0,
        '_normalColor': color(255, 255, 255), '_hoverColor': color(211, 211, 211), '_pressedColor': color(255, 255, 255),
        '_disabledColor': color(124, 124, 124), '_normalSprite': None, '_hoverSprite': None, '_pressedSprite': None,
        '_disabledSprite': None, '_duration': 0.1, '_zoomScale': 1.2, '_target': None, '_id': '',
    }


class Prefab:
    def __init__(self, objects: list, root: int):
        self.objs = objects
        self.root = root

    def add(self, obj) -> int:
        self.objs.append(obj)
        return len(self.objs) - 1

    def add_comp(self, node_id: int, obj: dict, seed: str) -> int:
        cid = self.add(obj)
        info = self.add({'__type__': 'cc.CompPrefabInfo', 'fileId': stable_file_id(seed)})
        self.objs[cid]['__prefab'] = {'__id__': info}
        self.objs[node_id].setdefault('_components', []).append({'__id__': cid})
        return cid

    def add_node(self, name: str, parent_id: int, x: float, y: float, seed: str) -> int:
        obj = make_node(name, parent_id, x, y)
        nid = self.add(obj)
        info_id = self.add(make_prefab_info(seed, self.root))
        self.objs[nid]['_prefab'] = {'__id__': info_id}
        return nid

    def node(self, idx: int) -> dict:
        return self.objs[idx]

    def child(self, parent_id: int, name: str) -> int:
        for ref in self.objs[parent_id].get('_children', []):
            cid = ref['__id__']
            if self.objs[cid].get('_name') == name:
                return cid
        raise KeyError(f'{self.objs[parent_id].get("_name")} 下找不到子节点 {name}')

    def comp(self, node_id: int, ctype: str) -> dict | None:
        for ref in self.objs[node_id].get('_components', []):
            c = self.objs[ref['__id__']]
            if c.get('__type__') == ctype:
                return c
        return None

    def comp_id(self, node_id: int, ctype: str) -> int:
        for ref in self.objs[node_id].get('_components', []):
            if self.objs[ref['__id__']].get('__type__') == ctype:
                return ref['__id__']
        raise KeyError(f'{self.objs[node_id].get("_name")} 缺组件 {ctype}')

    def find_one(self, pred) -> int:
        hits = [i for i, o in enumerate(self.objs) if isinstance(o, dict) and pred(o)]
        assert len(hits) == 1, f'期望唯一命中，实际 {len(hits)}'
        return hits[0]

    def drop_from_parent(self, node_id: int) -> None:
        parent = self.objs[node_id]['_parent']['__id__']
        self.objs[parent]['_children'] = [r for r in self.objs[parent]['_children'] if r['__id__'] != node_id]

    def attach(self, node_id: int, parent_id: int) -> None:
        self.objs[node_id]['_parent'] = {'__id__': parent_id}
        children = self.objs[parent_id].setdefault('_children', [])
        if not any(r['__id__'] == node_id for r in children):
            children.append({'__id__': node_id})

    def set_ut(self, node_id: int, w: float, h: float, ax: float | None = None, ay: float | None = None) -> None:
        ut = self.comp(node_id, 'cc.UITransform')
        ut['_contentSize'] = {'__type__': 'cc.Size', 'width': w, 'height': h}
        if ax is not None:
            ut['_anchorPoint']['x'] = ax
        if ay is not None:
            ut['_anchorPoint']['y'] = ay

    def compact(self) -> None:
        """从 Prefab 根出发做可达性 GC 并重排 __id__（删除 Close/Actions/Divider 等孤岛对象）。"""
        objs = self.objs
        seen: set[int] = set()

        def walk(value) -> None:
            if isinstance(value, dict):
                if isinstance(value.get('__id__'), int):
                    target = value['__id__']
                    if target not in seen:
                        seen.add(target)
                        walk(objs[target])
                for k, v in value.items():
                    if k != '__id__':
                        walk(v)
            elif isinstance(value, list):
                for item in value:
                    walk(item)

        seen.add(0)
        walk(objs[0])
        order = sorted(seen)
        remap = {old: new for new, old in enumerate(order)}

        def rewrite(value) -> None:
            if isinstance(value, dict):
                if isinstance(value.get('__id__'), int):
                    value['__id__'] = remap[value['__id__']]
                for k, v in value.items():
                    if k != '__id__':
                        rewrite(v)
            elif isinstance(value, list):
                for item in value:
                    rewrite(item)

        new_objs = [objs[i] for i in order]
        rewrite(new_objs)
        self.objs = new_objs


def apply(prefab: Prefab) -> None:
    objs = prefab.objs
    root = prefab.root
    page_id = prefab.find_one(lambda o: 'tabs' in o and 'closeButton' in o)
    page = objs[page_id]
    assert objs[page['node']['__id__']]['_name'] == 'Fund'

    sky = prefab.child(root, 'Sky')
    panel = prefab.child(root, 'Panel')
    header = prefab.child(root, 'Header')
    tabs = prefab.child(root, 'Tabs')
    columns = prefab.child(root, 'Columns')
    chapter_art = prefab.child(root, 'ChapterArt')
    rewards = prefab.child(root, 'Rewards')
    actions = prefab.child(root, 'Actions')
    close = prefab.child(root, 'Close')

    footer = prefab.child(actions, 'Footer')
    unlock = prefab.child(actions, 'Unlock')
    claim = prefab.child(actions, 'Claim')
    preview = prefab.child(actions, 'Preview')

    assert prefab.comp(close, 'cc.Button') is not None
    prefab.drop_from_parent(close)
    # ---------- Footer 720×115（tabbar_bg，贴底） ----------
    objs[footer]['_parent'] = {'__id__': root}
    footer_sprite = prefab.comp(footer, 'cc.Sprite')
    footer_sprite['_spriteFrame'] = {'__uuid__': TABBAR_BG, '__expectedType__': 'cc.SpriteFrame'}
    footer_sprite['_type'] = 1
    footer_sprite['_sizeMode'] = 0
    footer_sprite['_color'] = color(255, 255, 255)
    footer_sprite['_isTrimmedMode'] = False
    prefab.set_ut(footer, 720, 115)
    objs[footer]['_lpos'] = vec3(0, -582.5)
    prefab.add_comp(footer, make_widget(footer, 44, 0, 0, 0, 0, 0, 0, 720, 115), 'footer:widget')

    # ---------- Back 145×105（btn_back，左 14 垂直居中） ----------
    back = prefab.add_node('Back', footer, -273.5, 0, 'back')
    prefab.add_comp(back, make_uitransform(back, 145, 105), 'back:ut')
    back_sprite_id = prefab.add_comp(back, make_sprite(back, BTN_BACK), 'back:sprite')
    prefab.add_comp(back, make_widget(back, 10, 14, 0, 0, 0, 0, 0, 145, 105), 'back:widget')
    back_button_id = prefab.add_comp(back, make_button(back), 'back:button')
    page['closeButton'] = {'__id__': back_button_id}

    # ---------- Tabs 进 Footer 右侧：415×101，右 10，间距 8 ----------
    prefab.drop_from_parent(tabs)
    objs[footer]['_children'] = [{'__id__': back}, {'__id__': tabs}]
    objs[tabs]['_parent'] = {'__id__': footer}
    objs[tabs]['_lpos'] = vec3(-65, 0)
    prefab.set_ut(tabs, 415, 101, ax=0, ay=0.5)
    tw = prefab.comp(tabs, 'cc.Widget')
    tw.update({'_alignFlags': 34, '_left': 0, '_right': 10, '_top': 0, '_bottom': 0,
               '_horizontalCenter': 0, '_verticalCenter': 0, '_originalWidth': 415, '_originalHeight': 101})
    vscroll = objs[prefab.find_one(lambda o: o.get('__type__') == '544earF5qRLB4JTuTnSr11+' and o.get('node', {}).get('__id__') == tabs)]
    vscroll['spacing'] = 8

    content = prefab.child(tabs, 'Content')
    objs[content]['_lpos'] = vec3(0, 0)
    prefab.set_ut(content, 415, 101, ax=0, ay=0.5)

    tab = prefab.child(content, 'Tab')
    objs[tab]['_lpos'] = vec3(66.5, 0)
    prefab.set_ut(tab, 133, 101)

    normal = prefab.child(tab, 'Normal')
    prefab.set_ut(normal, 133, 101)
    ns = prefab.comp(normal, 'cc.Sprite')
    ns['_spriteFrame'] = {'__uuid__': TAB_BG_OFF, '__expectedType__': 'cc.SpriteFrame'}
    ns['_color'] = color(255, 255, 255)
    ns['_type'] = 0
    ns['_sizeMode'] = 0
    ns['_isTrimmedMode'] = False

    selected = prefab.child(tab, 'Selected')
    prefab.set_ut(selected, 133, 101)
    ss = prefab.comp(selected, 'cc.Sprite')
    ss['_spriteFrame'] = {'__uuid__': TAB_BG_ON, '__expectedType__': 'cc.SpriteFrame'}
    ss['_color'] = color(255, 255, 255)
    ss['_type'] = 0
    ss['_sizeMode'] = 0
    ss['_isTrimmedMode'] = False

    label = prefab.child(tab, 'Label')
    objs[label]['_lpos'] = vec3(0, -25.5)
    prefab.set_ut(label, 52, 39.28)
    lc = prefab.comp(label, 'cc.Label')
    lc.update({'_color': color(255, 254, 250), '_fontSize': 24, '_actualFontSize': 24, '_lineHeight': 28,
               '_overflow': 0, '_enableWrapText': False, '_isBold': False,
               '_enableOutline': True, '_outlineColor': color(0, 0, 0), '_outlineWidth': 2})

    # TabIcon 52×52 在底板上方 17px，位于底板之上、文字与红点之下
    icon = prefab.add_node('TabIcon', tab, 0, 17, 'tabicon')
    prefab.add_comp(icon, make_uitransform(icon, 52, 52), 'tabicon:ut')
    icon_sprite_id = prefab.add_comp(icon, make_sprite(icon, LEVEL_OFF), 'tabicon:sprite')
    kids = [r['__id__'] for r in objs[tab]['_children'] if r['__id__'] != icon]
    kids.insert(2, icon)
    objs[tab]['_children'] = [{'__id__': k} for k in kids]

    tab_comp = prefab.comp(tab, '73074opuWNCL5oT9+NMRs+x')
    tab_comp['icon'] = {'__id__': icon_sprite_id}
    tab_comp['levelOn'] = {'__uuid__': LEVEL_ON, '__expectedType__': 'cc.SpriteFrame'}
    tab_comp['levelOff'] = {'__uuid__': LEVEL_OFF, '__expectedType__': 'cc.SpriteFrame'}
    tab_comp['chapterOn'] = {'__uuid__': CHAPTER_ON, '__expectedType__': 'cc.SpriteFrame'}
    tab_comp['chapterOff'] = {'__uuid__': CHAPTER_OFF, '__expectedType__': 'cc.SpriteFrame'}

    red_dot = None
    for ref in objs[tab]['_children']:
        cid = ref['__id__']
        if objs[cid].get('__type__') == 'cc.Node' and objs[cid].get('_parent', {}).get('__id__') == tab:
            info = objs[objs[cid]['_prefab']['__id__']]
            if info.get('asset', {}).get('__uuid__') == '1ac30828-4947-4428-a114-b89c4e7d6494':
                red_dot = cid
                break
    assert red_dot is not None, 'Tab 下找不到红点嵌套实例'
    info = objs[objs[red_dot]['_prefab']['__id__']]
    inst = objs[info['instance']['__id__']]
    # RedDot 根 30×30、含 Spine 子节点 33×38.4：必须整体落在 133×101 的 Mask 内，否则会被上沿裁掉
    for ref in inst['propertyOverrides']:
        ov = objs[ref['__id__']]
        if ov.get('propertyPath') == ['_lpos']:
            ov['value'] = vec3(45, 29)

    # ---------- Unlock / Claim 上移到页签栏上方 ----------
    prefab.drop_from_parent(unlock)
    prefab.drop_from_parent(claim)
    prefab.drop_from_parent(preview)
    objs[unlock]['_parent'] = {'__id__': root}
    objs[claim]['_parent'] = {'__id__': root}
    objs[preview]['_parent'] = {'__id__': root}
    objs[unlock]['_lpos'] = vec3(-170, -465)
    objs[claim]['_lpos'] = vec3(170, -465)
    unlock_sprite = prefab.comp(unlock, 'cc.Sprite')
    unlock_sprite['_spriteFrame'] = {'__uuid__': UNLOCK_BTN, '__expectedType__': 'cc.SpriteFrame'}
    prefab.add_comp(unlock, make_widget(unlock, 20, 0, 0, 0, 127, -170, 0, 299, 96), 'unlock:widget')
    prefab.add_comp(claim, make_widget(claim, 20, 0, 0, 0, 127, 170, 0, 299, 96), 'claim:widget')

    # Preview：同样上移，补深色圆角底板（章节预览态下替代按钮区）
    objs[preview]['_lpos'] = vec3(0, -461)
    prefab.set_ut(preview, 660, 104)
    preview_sprite = make_sprite(preview, CARD_BG, color(40, 38, 60, 240))
    preview_sprite['_type'] = 1
    # 插在 UITransform 之后，保持组件顺序可读
    comps = objs[preview]['_components']
    sprite_id = prefab.add(preview_sprite)
    sprite_info = prefab.add({'__type__': 'cc.CompPrefabInfo', 'fileId': stable_file_id('preview:sprite')})
    objs[sprite_id]['__prefab'] = {'__id__': sprite_info}
    comps.insert(1, {'__id__': sprite_id})
    prefab.add_comp(preview, make_widget(preview, 20, 0, 0, 0, 127, 0, 0, 660, 104), 'preview:widget')
    notice = prefab.child(preview, 'Notice')
    hint = prefab.child(preview, 'Hint')
    objs[notice]['_lpos'] = vec3(0, 18)
    objs[hint]['_lpos'] = vec3(0, -20)

    # ---------- 顶部让位：列头 / 列表 / 敬请期待 ----------
    prefab.set_ut(columns, 720, 64)
    objs[columns]['_lpos'] = vec3(0, 254)
    cw = prefab.comp(columns, 'cc.Widget')
    cw['_top'] = 354

    prefab.set_ut(rewards, 684, 610)
    objs[rewards]['_lpos'] = vec3(0, 220)
    rw = prefab.comp(rewards, 'cc.Widget')
    rw['_top'] = 420
    rw['_bottom'] = 250
    rewards_content = prefab.child(rewards, 'Content')
    prefab.set_ut(rewards_content, 684, 610)

    # BottomFade：列表底部 56px 渐隐到面板底色（#212339），避免滚动截断处的行边框线悬在按钮上方
    fade = prefab.add_node('BottomFade', root, 0, -362, 'bottomfade')
    prefab.add_comp(fade, make_uitransform(fade, 720, 56), 'bottomfade:ut')
    prefab.add_comp(fade, make_sprite(fade, BOTTOM_FADE, color(33, 35, 57)), 'bottomfade:sprite')
    prefab.add_comp(fade, make_widget(fade, 44, 0, 0, 0, 250, 0, 0, 720, 56), 'bottomfade:widget')

    prefab.set_ut(chapter_art, 680, 200)
    objs[chapter_art]['_lpos'] = vec3(0, -299)
    aw = prefab.comp(chapter_art, 'cc.Widget')
    aw['_top'] = 839
    aw['_bottom'] = 241

    # ---------- 根节点顺序：Rewards → BottomFade → ChapterArt（章节态盖在渐隐之上）→ 按钮区 → Footer ----------
    objs[root]['_children'] = [
        {'__id__': i} for i in (sky, panel, header, columns, rewards, fade, chapter_art, preview, unlock, claim, footer)
    ]

    # ---------- 断开旧 Actions/Close 引用，GC 掉 Close/Actions/Divider ----------
    prefab.compact()
    # 断言：Close / Actions / Divider 已清理；RedDot 实例 4 个仍在
    names = [o.get('_name') for o in prefab.objs if o.get('__type__') == 'cc.Node']
    for gone in ('Close', 'Actions', 'Divider'):
        assert gone not in names, f'{gone} 未清理'
    info_root = prefab.objs[prefab.objs[1]['_prefab']['__id__']]
    assert len(info_root['nestedPrefabInstanceRoots']) == 4, '红点嵌套实例数应为 4'


def check(objs: list) -> list[str]:
    errs = []
    by_name = {}
    for i, o in enumerate(objs):
        if isinstance(o, dict) and o.get('__type__') == 'cc.Node':
            by_name.setdefault(o.get('_name'), []).append(i)
    for gone in ('Close', 'Actions', 'Divider'):
        if gone in by_name:
            errs.append(f'残留节点 {gone}')
    footer = by_name.get('Footer', [None])[0]
    if footer is None:
        return errs + ['缺 Footer']
    kids = [objs[r['__id__']].get('_name') for r in objs[footer].get('_children', [])]
    if kids != ['Back', 'Tabs']:
        errs.append(f'Footer 子节点应为 [Back, Tabs]，实际 {kids}')
    return errs


def main() -> int:
    check_only = '--check' in sys.argv
    text = io.open(PREFAB, encoding='utf-8', newline='').read()
    objs = json.loads(text)
    if check_only:
        errs = check(objs)
        print('\n'.join(errs) if errs else f'{PREFAB}: 底栏结构 OK')
        return 1 if errs else 0
    names = [o.get('_name') for o in objs if isinstance(o, dict) and o.get('__type__') == 'cc.Node']
    if 'Back' in names:
        print(f'{PREFAB}: 已含 Back 节点，脚本已执行过，跳过')
        return 0
    assert objs[0]['data']['__id__'] == ROOT
    prefab = Prefab(objs, ROOT)
    apply(prefab)
    out = json.dumps(prefab.objs, ensure_ascii=False, indent=2) + '\n'
    json.loads(out)
    io.open(PREFAB, 'w', encoding='utf-8', newline='').write(out)
    print(f'{PREFAB}: 已改造为底栏方案，对象数 {len(objs)} -> {len(prefab.objs)}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())