# -*- coding: utf-8 -*-
"""把 `K-卡牌升级.xlsx / 主角等级`（leadLevel）J 列 `icon` 按每行天赋修改器重导。

## 为什么

2026-12-21 核对发现：201 行「主角等级」的 `icon` 仍按等级顺序轮换
`图标_民兵天赋_1..21`（每 21 级循环一次），与每行 `attrList` / `modify` 指向的
`skillAttrModifier` 天赋名不一致。例如 level 2 = 僵尸强化(26610107) 配的是
`图标_民兵天赋_1`（暴击强化），导致天赋页名字/描述与图案错位。

## 怎么改

每行天赋修改器 id（`modify` 优先、否则 `attrList`，与 `MilitiaTable.effectOf` 一致）
→ `图标_民兵天赋_{id - 26610100}`：

    26610101 暴击强化 → 1    26610108 战意燃烧 → 8    26610115 射手增幅 → 15
    26610102 暴击伤害强化 → 2 26610109 盆栽强化 → 9    26610116 法师增幅 → 16
    26610103 生命强化 → 3    26610110 蘑菇强化 → 10   26610117 射手精通 → 17
    26610104 攻击强化 → 4    26610111 花果强化 → 11   26610118 战士精通 → 18
    26610105 攻速强化 → 5    26610112 以暴治暴 → 12   26610119 坦克精通 → 19
    26610106 移速强化 → 6    26610113 坦克增幅 → 13   26610120 兵贵神速精通 → 20
    26610107 僵尸强化 → 7    26610114 战士增幅 → 14   26610121 法师精通 → 21

level 1（无天赋修改器、无效果）保持原值 `图标_民兵天赋_21` 不动。

只改 `xl/worksheets/sheet4.xml` 中 J 列的 sharedStrings 索引（21 个字符串本来就在
sharedStrings 里），不改样式、公式或其他 sheet / 列；openpyxl 另存会清公式缓存，不用它写盘。

用法：
    python tools/config/patches/fix_lead_level_talent_icons_excel.py           # dry-run，只打印
    python tools/config/patches/fix_lead_level_talent_icons_excel.py --apply   # 写回，自动备份 + 回读校验
"""

import json
import os
import re
import shutil
import sys
import zipfile
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))   # Demo3.8 仓库根
WORKSPACE = os.path.dirname(ROOT)                               # POW 工作区根（doc 所在）
sys.path.insert(0, HERE)
import xlsx_read  # noqa: E402

PATH = os.path.join(WORKSPACE, 'doc', '塔防数据配置', 'K-卡牌升级.xlsx')
SHEET_NAME = '主角等级'
BACKUP_DIR = os.path.join(WORKSPACE, 'doc', '塔防数据配置', '_backup')
ICON_DIR = os.path.join(ROOT, 'assets', 'bundles', 'main-pages', 'icons', 'militia')
FIRST_DATA_ROW = 7
COL = 'J'
ID_BASE = 26610100

TALENT_NAMES = [
    '暴击强化', '暴击伤害强化', '生命强化', '攻击强化', '攻速强化', '移速强化', '僵尸强化',
    '战意燃烧', '盆栽强化', '蘑菇强化', '花果强化', '以暴治暴', '坦克增幅', '战士增幅',
    '射手增幅', '法师增幅', '射手精通', '战士精通', '坦克精通', '兵贵神速精通', '法师精通',
]

CELL_RE = re.compile(r'<c r="%s(\d+)"([^>]*?)(?:/>|>(.*?)</c>)' % COL, re.S)
V_RE = re.compile(r'<v>(\d+)</v>')


def icon_of_talent(n):
    return '图标_民兵天赋_%d' % n


def parse_ids(cell):
    text = (cell or '').strip()
    if not text:
        return []
    try:
        value = json.loads(text)
    except ValueError:
        raise SystemExit('[fail] 修改器列不是 JSON：%r' % text)
    if not isinstance(value, list):
        raise SystemExit('[fail] 修改器列不是数组：%r' % text)
    return [int(v) for v in value]


def shared_string_map(z):
    xml = z.read('xl/sharedStrings.xml').decode('utf-8')
    sst = []
    for m in re.finditer(r'<si>(.*?)</si>', xml, re.S):
        body = m.group(1)
        sst.append(''.join(re.findall(r'<t[^>]*>(.*?)</t>', body, re.S)))
    index = {}
    for i, text in enumerate(sst):
        if text.startswith('图标_民兵天赋_'):
            if text in index:
                raise SystemExit('[fail] sharedStrings 中 %s 重复（%d / %d）' % (text, index[text], i))
            index[text] = i
    missing = [icon_of_talent(n) for n in range(1, len(TALENT_NAMES) + 1) if icon_of_talent(n) not in index]
    if missing:
        raise SystemExit('[fail] sharedStrings 缺少：%s' % ', '.join(missing))
    return index


def main():
    apply = '--apply' in sys.argv[1:]
    if not os.path.exists(PATH):
        raise SystemExit('[fail] 源表不存在：%s' % PATH)

    with zipfile.ZipFile(PATH) as z:
        sheets = xlsx_read.list_sheets(PATH)
        sheet_index = next((i for i, (name, _m) in enumerate(sheets) if name == SHEET_NAME), None)
        if sheet_index is None:
            raise SystemExit('[fail] 找不到 sheet：%s' % SHEET_NAME)
        member = sheets[sheet_index][1]
        xml = z.read(member).decode('utf-8')
        sst_index = shared_string_map(z)
    _name, rows = xlsx_read.read_sheet(PATH, sheet_index, None)

    #  解析数据行：按「修改器（modify）优先、否则 attrList」得到目标天赋图标
    plan = []   # (row_no, attr_id, old_icon, new_icon)
    skipped = []
    for row_no, vals in rows:
        if row_no < FIRST_DATA_ROW:
            continue
        def cell(col):
            return vals[col - 1] if len(vals) >= col else ''
        ids = parse_ids(cell(8)) or parse_ids(cell(7))
        old_icon = cell(10).strip()
        if not ids:
            skipped.append((row_no, old_icon))
            continue
        attr_id = ids[0]
        if not (ID_BASE + 1 <= attr_id <= ID_BASE + len(TALENT_NAMES)):
            raise SystemExit('[fail] 第 %d 行修改器 id 不在 26610101..26610121：%s' % (row_no, ids))
        if len(ids) > 1:
            raise SystemExit('[fail] 第 %d 行有多个修改器：%s' % (row_no, ids))
        new_icon = icon_of_talent(attr_id - ID_BASE)
        if not os.path.exists(os.path.join(ICON_DIR, new_icon + '_0.png')):
            raise SystemExit('[fail] 缺少图标资源：%s_0.png' % new_icon)
        if old_icon != new_icon:
            plan.append((row_no, attr_id, old_icon, new_icon))

    used = {}
    for row_no, attr_id, _old, new_icon in plan:
        used.setdefault(new_icon, []).append(row_no)
    print('表：%s / %s（%s，%s）' % (PATH, SHEET_NAME, sheet_index, member))
    print('数据行 %d，无修改器保留 %d 行（level 1: %s），待改 %d 行' % (
        sum(1 for rn, _v in rows if rn >= FIRST_DATA_ROW),
        len(skipped),
        ', '.join('%d→%s' % s for s in skipped),
        len(plan),
    ))
    for n in range(1, len(TALENT_NAMES) + 1):
        icon = icon_of_talent(n)
        if icon not in used:
            continue
        print('  %d %-14s %-16s %d 行' % (ID_BASE + n, TALENT_NAMES[n - 1], icon, len(used[icon])))

    if not plan:
        print('[ok] 无需修改')
        return

    #  逐行替换 J 列 sharedStrings 索引（保留样式与其他属性）
    replaced = 0
    for row_no, _attr_id, old_icon, new_icon in plan:
        target = '<c r="%s%d"' % (COL, row_no)
        matches = list(re.finditer(r'<c r="%s%d"([^>]*?)(?:/>|>(.*?)</c>)' % (COL, row_no), xml, re.S))
        if len(matches) != 1:
            raise SystemExit('[fail] 第 %d 行 J 单元格数量异常：%d' % (row_no, len(matches)))
        m = matches[0]
        attrs, inner = m.group(1), m.group(2) or ''
        if 't="s"' not in attrs:
            raise SystemExit('[fail] 第 %d 行 J 列不是共享字符串：%s' % (row_no, m.group(0)[:120]))
        v = V_RE.search(inner)
        if not v:
            raise SystemExit('[fail] 第 %d 行 J 列缺索引：%s' % (row_no, m.group(0)[:120]))
        old_text = None
        for name, idx in sst_index.items():
            if int(v.group(1)) == idx:
                old_text = name
                break
        if old_text != old_icon:
            raise SystemExit('[fail] 第 %d 行 J 列索引 %s 对应 %r，与读表 %r 不一致' % (
                row_no, v.group(1), old_text, old_icon))
        new_cell = '<c r="%s%d"%s><v>%d</v></c>' % (
            COL, row_no, attrs, sst_index[new_icon])
        xml = xml[:m.start()] + new_cell + xml[m.end():]
        replaced += 1

    if not apply:
        print('[dry-run] 待替换 %d 行；加 --apply 写回' % replaced)
        return

    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    backup = os.path.join(BACKUP_DIR, '%s.bak-%s' % (os.path.basename(PATH), stamp))
    shutil.copy2(PATH, backup)

    tmp = PATH + '.tmp'
    with zipfile.ZipFile(PATH) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == member:
                data = xml.encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, PATH)

    #  回读校验：每行 icon 与修改器一一对应
    _name, after = xlsx_read.read_sheet(PATH, sheet_index, None)
    bad = []
    checked = 0
    for row_no, vals in after:
        if row_no < FIRST_DATA_ROW:
            continue
        def cell(col):
            return vals[col - 1] if len(vals) >= col else ''
        ids = parse_ids(cell(8)) or parse_ids(cell(7))
        icon = cell(10).strip()
        if not ids:
            if icon != '图标_民兵天赋_21':
                bad.append((row_no, icon, '(无修改器应为 图标_民兵天赋_21)'))
            continue
        expected = icon_of_talent(ids[0] - ID_BASE)
        checked += 1
        if icon != expected:
            bad.append((row_no, icon, expected))
    if bad:
        print('[fail] 回读不符 %d 行：%s' % (len(bad), bad[:8]))
        print('备份：%s' % backup)
        raise SystemExit(1)
    print('[ok] 已写回 %d 行，备份：%s；回读校验 %d 行通过' % (replaced, backup, checked))


if __name__ == '__main__':
    main()
