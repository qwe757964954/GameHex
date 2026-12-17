"""把所有弹窗的关闭按钮统一成「红色圆 X，贴在弹窗面板底边外侧居中」。

用法：
    python tools/ui/close_button_unify.py            # 预演，只打印
    python tools/ui/close_button_unify.py --apply    # 写盘

规则：
    · 贴图统一 `image/common/ui/close/btn_close_red.png`，显示 64×64；
    · 位置＝面板底边外侧水平居中，距底边 10px；超屏或被底部按钮/文字占住时保持原位（只换图）；
    · 面板内的 `×` 文字子节点（红图自带 X）一并隐藏。

例外（只换图、不动位置）在 `KEEP_POSITION` 里逐个注明原因。
"""

import argparse
import glob
import json
import os
import re

DW, DH = 720, 1280
SCREEN_BOTTOM = -DH / 2
GAP = 10
BTN = 64
EDGE_MARGIN = 4

RED = '25830478-5b3e-489c-81ca-848e1d152794@f9941'
CLOSE_NAMES = r'(Close|CloseBtn|BtnClose|btn_close|OverlayCloseBtn)'

SKIP = {
    ('CardUpgrade.prefab', 'CloseBtn'): '顶栏返回箭头（tabbar_back），不是关闭按钮',
    ('BigMapInfoPopup.prefab', 'Close'): '大地图浮层标题上的 30×30 小叉，浮层没有面板',
    ('BigMapPage.prefab', 'Close'): '剧情卡上的 32×32 小叉，卡片不是弹窗',
    ('TerritoryChestOpen.prefab', 'Close'): '开箱页「点击关闭」文字按钮，本来就在底部',
}
# 全屏页面，面板底边下方已被底栏/月卡条/进度条占满：只统一贴图，位置留在右上角
KEEP_POSITION = {
    ('Chat.prefab', 'CloseBtn'): '面板下方是 TabBar（-448~-376），放下会压住页签',
    ('Hang.prefab', 'CloseBtn'): '面板下方是月卡条（-602~-444），放下会压住',
    ('SevenDay.prefab', 'CloseBtn'): '面板下方只剩 44px，且底部是宝箱进度条',
    ('FirstRecharge.prefab', 'CloseBtn'): '充值页没有统一面板，Bg 只是顶部展示板',
    ('Activity.prefab', 'CloseBtn'): '面板 PanelBg 挂 Widget 随屏拉伸（top150/bottom110），按钮在根下不跟随',
}


def comp(o, node, tname):
    for c in node.get('_components', []):
        cc = o[c['__id__']]
        if cc.get('__type__') == tname:
            return cc
    return None


def size(o, i):
    ui = comp(o, o[i], 'cc.UITransform')
    if not ui:
        return 0.0, 0.0
    cs = ui.get('_contentSize', {})
    return float(cs.get('width') or 0), float(cs.get('height') or 0)


def anchor(o, i):
    ui = comp(o, o[i], 'cc.UITransform')
    if not ui:
        return 0.5, 0.5
    a = ui.get('_anchorPoint', {})
    return float(a.get('x') if a.get('x') is not None else 0.5), float(a.get('y') if a.get('y') is not None else 0.5)


def lpos(o, i):
    p = o[i].get('_lpos') or {}
    return float(p.get('x') or 0), float(p.get('y') or 0)


def parent_of(o, i):
    return (o[i].get('_parent') or {}).get('__id__')


def chain(o, i):
    out = []
    while i is not None and isinstance(o[i], dict) and o[i].get('__type__') == 'cc.Node':
        out.append(i)
        i = parent_of(o, i)
    return out


def anchor_point(o, i):
    x = y = 0.0
    for n in chain(o, i):
        px, py = lpos(o, n)
        x += px
        y += py
    return x, y


def rect(o, i):
    ax, ay = anchor_point(o, i)
    w, h = size(o, i)
    wax, way = anchor(o, i)
    return ax - w * wax, ay - h * way, w, h


def is_full_screen(o, i):
    w, h = size(o, i)
    return w >= DW * 0.9 and h >= DH * 0.9


def panel_of(o, close_id):
    ch = chain(o, close_id)
    root = ch[-1]
    for nid in ch[1:]:
        if nid == root:
            break
        if not is_full_screen(o, nid):
            return nid
    best, area = None, -1.0
    for child in o[root].get('_children', []):
        sid = child['__id__']
        if sid == close_id or is_full_screen(o, sid):
            continue
        w, h = size(o, sid)
        if w * h > area:
            best, area = sid, w * h
    return best


def overlaps(a, b):
    return not (a[0] + a[2] <= b[0] or b[0] + b[2] <= a[0]
                or a[1] + a[3] <= b[1] or b[1] + b[3] <= a[1])


def blockers(o, close_id, target_rect):
    pid = parent_of(o, close_id)
    if pid is None:
        return []

    def walk(parent, depth):
        out = []
        for child in o[parent].get('_children', []):
            sid = child['__id__']
            if sid == close_id:
                continue
            n = o[sid]
            if not n.get('_active', True):
                continue
            types = {o[c['__id__']].get('__type__') for c in n.get('_components', [])}
            solid = 'cc.Button' in types or 'cc.Label' in types or 'cc.EditBox' in types
            if solid and overlaps(rect(o, sid), target_rect):
                out.append(n.get('_name'))
            if depth < 3:
                out += walk(sid, depth + 1)
        return out

    return walk(pid, 0)


def visual_sprites(o, node_id):
    """关闭按钮自己的主视觉 Sprite 组件下标（自身优先，其次第一个 active 子节点）。"""
    node = o[node_id]
    own = comp(o, node, 'cc.Sprite')
    if own:
        return [(node_id, own)]
    for child in node.get('_children', []):
        cn = o[child['__id__']]
        if not cn.get('_active', True):
            continue
        sp = comp(o, cn, 'cc.Sprite')
        if sp:
            return [(child['__id__'], sp)]
    return []


def unify_one(o, close_id, base, path, apply):
    panel = panel_of(o, close_id)
    if panel is None:
        return f'[无面板] {base}'
    pl, pb, pw, ph = rect(o, panel)
    pcx = pl + pw / 2
    note = KEEP_POSITION.get((base, o[close_id].get('_name')))

    # 1) 贴图 + 尺寸
    changed = []
    for node_id, sp in visual_sprites(o, close_id):
        old = (sp.get('_spriteFrame') or {}).get('__uuid__')
        if old != RED:
            sp['_spriteFrame'] = {'__uuid__': RED, '__expectedType__': 'cc.SpriteFrame'}
            changed.append(f'图 {old} → red')
        ui = comp(o, o[node_id], 'cc.UITransform')
        if ui:
            ui['_contentSize']['width'] = BTN
            ui['_contentSize']['height'] = BTN
    # 按钮自身的点击框也统一成 64×64
    ui = comp(o, o[close_id], 'cc.UITransform')
    if ui:
        ui['_contentSize']['width'] = BTN
        ui['_contentSize']['height'] = BTN
    # 2) 面板里的「×」文字（红图自带 X）
    for child in o[close_id].get('_children', []):
        cn = o[child['__id__']]
        lab = comp(o, cn, 'cc.Label')
        if lab and (lab.get('_string') or '').strip() in ('×', 'x', 'X') and cn.get('_active', True):
            cn['_active'] = False
            changed.append('隐藏 × 文字')

    if note:
        return f'[保持位置] {base:32s} {o[close_id].get("_name"):16s} {note} | ' + ', '.join(changed)

    # 3) 位置：面板底边外侧居中；超屏或被占则原位
    target_y = pb - GAP - BTN / 2
    if target_y - BTN / 2 < SCREEN_BOTTOM + EDGE_MARGIN:
        return f'[超屏留原位] {base:32s} {o[close_id].get("_name"):16s} 目标Y={target_y:.0f} | ' + ', '.join(changed)
    hit = blockers(o, close_id, (pcx - BTN / 2, target_y - BTN / 2, BTN, BTN))
    if hit:
        return f'[被占留原位] {base:32s} {o[close_id].get("_name"):16s} 目标Y={target_y:.0f} 占用={hit} | ' + ', '.join(changed)

    pax, pay = anchor_point(o, parent_of(o, close_id))
    # 按钮自身锚点不一定是中心（老 prefab 里常见 (0,1) 左上锚点）：
    # `_lpos` 落的是 anchor 点，要把它偏移到「渲染框中心落在目标点」
    wax, way = anchor(o, close_id)
    old_pos = lpos(o, close_id)
    new_pos = (round(pcx - pax - (0.5 - wax) * BTN, 2),
               round(target_y - pay - (0.5 - way) * BTN, 2))
    if apply:
        o[close_id]['_lpos']['x'] = new_pos[0]
        o[close_id]['_lpos']['y'] = new_pos[1]
    return (f'[移动] {base:32s} {o[close_id].get("_name"):16s} '
            f'({old_pos[0]:.0f},{old_pos[1]:.0f}) → ({new_pos[0]:.0f},{new_pos[1]:.0f}) | ' + ', '.join(changed))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    touched = 0
    for path in sorted(glob.glob('assets/**/*.prefab', recursive=True)):
        try:
            with open(path, encoding='utf-8') as fp:
                raw = fp.read()
            o = json.loads(raw)
        except Exception:
            continue
        if not isinstance(o, list) or len(o) < 3:
            continue
        base = os.path.basename(path)
        ids = [i for i, n in enumerate(o)
               if isinstance(n, dict) and n.get('__type__') == 'cc.Node'
               and re.fullmatch(CLOSE_NAMES, n.get('_name') or '')
               and (base, n.get('_name')) not in SKIP]
        if not ids:
            continue
        before = json.dumps(o, ensure_ascii=False, sort_keys=True)
        for cid in ids:
            print(unify_one(o, cid, base, path, args.apply))
        after = json.dumps(o, ensure_ascii=False, sort_keys=True)
        if args.apply and before != after:
            out = json.dumps(o, ensure_ascii=False, indent=2)
            if raw.endswith('\n'):
                out += '\n'
            with open(path, 'w', encoding='utf-8', newline='') as fp:
                fp.write(out)
            touched += 1
    if args.apply:
        print(f'\n写入 {touched} 个 prefab')


if __name__ == '__main__':
    main()
