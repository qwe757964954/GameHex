"""扫描所有带关闭按钮的 prefab，算出「挪到弹窗下方居中」的目标坐标（只读，不写盘）。

用法：
    python tools/ui/close_button_plan.py             # 目标坐标
    python tools/ui/close_button_plan.py --detail    # 附带底部邻接元素与冲突判定

规则（与 docs/zcds-表现层与领地规范.md「弹窗关闭按钮」一节一致）：
    · 关闭按钮统一贴图 `image/common/ui/close/btn_close_red.png`，显示 64×64；
    · 位置＝弹窗面板**底边外侧**水平居中，距底边 `GAP`；
    · 面板下方放不下（超出屏幕）或被底部元素占住时，退到面板内底部。
"""

import argparse
import glob
import json
import os
import re

DW, DH = 720, 1280          # 设计分辨率
SCREEN_BOTTOM = -DH / 2     # -640
GAP = 10                    # 按钮与面板底边的间距
BTN = 64                    # 统一显示边长
EDGE_MARGIN = 6             # 距屏幕底至少留这么多

CLOSE_NAMES = r'(Close|CloseBtn|BtnClose|btn_close|OverlayCloseBtn)'
# 语义不是「关闭」的，或形态特殊不能挪的
SKIP = {
    ('CardUpgrade.prefab', 'CloseBtn'): '顶栏返回箭头（tabbar_back），不是关闭按钮',
    ('BigMapInfoPopup.prefab', 'Close'): '大地图浮层标题上的 30×30 小叉，浮层没有面板',
    ('BigMapPage.prefab', 'Close'): '剧情卡上的 32×32 小叉，卡片不是弹窗',
    ('TerritoryChestOpen.prefab', 'Close'): '开箱页「点击关闭」文字按钮，本来就在底部',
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
    """节点 anchor 点的世界坐标（假设整条链无缩放/旋转）。"""
    x = y = 0.0
    for n in chain(o, i):
        px, py = lpos(o, n)
        x += px
        y += py
    return x, y


def rect(o, i):
    """节点渲染矩形（世界，x/y 为左下角）。"""
    ax, ay = anchor_point(o, i)
    w, h = size(o, i)
    wax, way = anchor(o, i)
    left = ax - w * wax
    bottom = ay - h * way
    return left, bottom, w, h


def is_full_screen(o, i):
    w, h = size(o, i)
    return w >= DW * 0.9 and h >= DH * 0.9


def panel_of(o, close_id):
    """按钮所属弹窗的「面板」节点下标：第一个非全屏的非根祖先；没有就取根下面积最大的非全屏兄弟。"""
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
    """与按钮目标矩形相交的可见「可交互 / 有文字」元素（底图与阴影不算冲突）。"""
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
            # 纯装饰（底图 / 遮罩 / 投影）不算占用：只有按钮与文字会真的挡到按钮
            solid = 'cc.Button' in types or 'cc.Label' in types or 'cc.EditBox' in types
            if solid and overlaps(rect(o, sid), target_rect):
                out.append(f"{n.get('_name')}{rect(o, sid)[1]:.0f}+{size(o, sid)[1]:.0f}")
            if depth < 3:
                out += walk(sid, depth + 1)
        return out

    return walk(pid, 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--detail', action='store_true')
    args = ap.parse_args()

    rows = []
    for path in sorted(glob.glob('assets/**/*.prefab', recursive=True)):
        try:
            with open(path, encoding='utf-8') as fp:
                o = json.load(fp)
        except Exception:
            continue
        if not isinstance(o, list) or len(o) < 3:
            continue
        base = os.path.basename(path)
        for i, n in enumerate(o):
            if not isinstance(n, dict) or n.get('__type__') != 'cc.Node':
                continue
            name = n.get('_name') or ''
            if not re.fullmatch(CLOSE_NAMES, name):
                continue
            if (base, name) in SKIP:
                print(f'[跳过] {base:32s} {name:14s} {SKIP[(base, name)]}')
                continue
            panel = panel_of(o, i)
            if panel is None:
                print(f'[无面板] {base:32s} {name}')
                continue
            pcx = None
            pl, pb, pw, ph = rect(o, panel)
            pcx = pl + pw / 2
            bottom = pb

            outside_y = bottom - GAP - BTN / 2
            if outside_y - BTN / 2 < SCREEN_BOTTOM + EDGE_MARGIN:
                mode = '面板内底部'
                target_y = pb + ph - GAP - BTN / 2 - ph + (ph - GAP)  # 占位，下面重算
                target_y = pb + ph - GAP - BTN / 2   # 面板顶 - gap - 半径
                target_y = pb + GAP + BTN / 2        # 面板底 + gap + 半径（内底部）
            else:
                mode = '面板外下方'
                target_y = outside_y

            target_rect = (pcx - BTN / 2, target_y - BTN / 2, BTN, BTN)
            hit = blockers(o, i, target_rect)
            if hit and mode == '面板外下方':
                inner_y = pb + GAP + BTN / 2
                inner_rect = (pcx - BTN / 2, inner_y - BTN / 2, BTN, BTN)
                inner_hit = blockers(o, i, inner_rect)
                if not inner_hit:
                    mode, target_y, target_rect = '面板内底部(外下方被占)', inner_y, inner_rect
                    hit = []
                else:
                    hit = inner_hit

            rows.append(dict(prefab=base, path=path, close=name, close_index=i,
                             panel=o[panel].get('_name'), panel_index=panel,
                             pcx=pcx, bottom=bottom, mode=mode,
                             target_y=target_y, hit=hit, cur=rect(o, i)))

    print()
    print(f"{'prefab':32s} {'关闭按钮':16s} {'面板':16s} {'面板底':>7s} {'目标Y':>7s}  模式")
    bad = 0
    for r in rows:
        flag = '  ⚠ ' + ','.join(r['hit']) if r['hit'] else ''
        if r['hit']:
            bad += 1
        print(f"{r['prefab']:32s} {r['close']:16s} {r['panel']:16s} {r['bottom']:7.0f} "
              f"{r['target_y']:7.0f}  {r['mode']}{flag}")
    print(f'\n共 {len(rows)} 处，其中 {bad} 处落点被占')


if __name__ == '__main__':
    main()
