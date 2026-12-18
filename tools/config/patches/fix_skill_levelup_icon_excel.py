# -*- coding: utf-8 -*-
"""把 `J-技能表.xlsx / 战斗中卡牌`（skillLevelUP）E 列 icon 的下拉公式改成字面值。

## 为什么

导表器（eSon + POI）按「取缓存值」的方式读单元格。E184 起是 `=E上一行` 的下拉公式，
缓存值是空的，POI 走到数值分支就抛：

    报错等位:sheetName[skillLevelUP.json],字段[icon],表位置[E,184]
    Cannot get a numeric value from a text cell

无头 `EsonCli` 里这条错误会把整本工作簿后续 sheet 全部丢掉（表现为
skillAttr / skillEffect / pvpBuff / pvpSkillPlan「不存在」连锁报错）。

## 怎么改

公式链都是 `=E{n-1}`，按列往上找到最近一条字面值即可还原。
只替换 E 列的 `<c>` 元素，改成 `t="inlineStr"`，样式 `s=` 原样保留；
其余 sheet / 列 / 公式字节不动（openpyxl 另存会清掉所有公式缓存，这里不用它写盘）。

用法：
    python tools/config/patches/fix_skill_levelup_icon_excel.py           # dry-run，只打印
    python tools/config/patches/fix_skill_levelup_icon_excel.py --apply   # 写回，自动备份 + 回读校验
"""

import os
import re
import shutil
import sys
import zipfile
from datetime import datetime
from xml.sax.saxutils import escape

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
PATH = os.path.join(ROOT, 'doc', '塔防数据配置', 'J-技能表.xlsx')
MEMBER = 'xl/worksheets/sheet2.xml'          # 战斗中卡牌
BACKUP_DIR = os.path.join(ROOT, 'doc', '塔防数据配置', '_backup')
COL = 'E'
FIRST_DATA_ROW = 7
LAST_DATA_ROW = 428

CELL_RE = re.compile(r'<c r="%s(\d+)"([^>]*?)(?:/>|>(.*?)</c>)' % COL, re.S)
FORMULA_RE = re.compile(r'<f[^>]*>(.*?)</f>', re.S)
INLINE_RE = re.compile(r'<is><t[^>]*>(.*?)</t></is>', re.S)
STYLE_RE = re.compile(r's="(\d+)"')


def cell_text(inner):
    if inner is None:
        return None
    hit = INLINE_RE.search(inner)
    if hit:
        return hit.group(1)
    value = re.search(r'<v>(.*?)</v>', inner, re.S)
    return value.group(1) if value is not None else None


def collect(xml):
    """→ (字面值表 {row: text}, 公式表 {row: (ref, style, formula)})"""
    literals, formulas = {}, {}
    for match in CELL_RE.finditer(xml):
        row = int(match.group(1))
        attrs, inner = match.group(2), match.group(3)
        formula = FORMULA_RE.search(inner or '')
        style = STYLE_RE.search(attrs)
        if formula:
            formulas[row] = (match.group(0), style.group(1) if style else None, formula.group(1))
        else:
            literals[row] = cell_text(inner)
    return literals, formulas


def resolve(row, literals):
    for probe in range(row - 1, FIRST_DATA_ROW - 1, -1):
        if probe in literals:
            return literals[probe]
    return None


def main():
    apply = '--apply' in sys.argv[1:]
    with zipfile.ZipFile(PATH) as z:
        xml = z.read(MEMBER).decode('utf-8')

    literals, formulas = collect(xml)
    print('表：%s' % PATH)
    print('字面值 %d 行，公式 %d 行' % (len(literals), len(formulas)))

    missing, changed = [], []
    for row in sorted(formulas):
        raw, style, formula = formulas[row]
        expected = 'E%d' % (row - 1)
        if formula.strip() != expected:
            missing.append((row, formula))
            continue
        value = resolve(row, literals)
        if value is None:
            missing.append((row, formula))
            continue
        changed.append((row, style, value, raw))

    if missing:
        for row, formula in missing[:10]:
            print('  [skip] 第 %d 行公式 %r 不是「引用上一行 / 找不到字面值」' % (row, formula))
        raise SystemExit('[fail] %d 个公式无法按上一行还原，未写盘' % len(missing))

    groups = {}
    for row, _style, value, _raw in changed:
        groups.setdefault(value, []).append(row)
    for value, rows in groups.items():
        print('  %s → %d 行（%d..%d）' % (value, len(rows), rows[0], rows[-1]))

    if not apply:
        print('[dry-run] 共 %d 个公式待替换；加 --apply 写回' % len(changed))
        return

    for row, style, value, raw in changed:
        style_attr = ' s="%s"' % style if style else ''
        new = '<c r="%s%d"%s t="inlineStr"><is><t>%s</t></is></c>' % (
            COL, row, style_attr, escape(value))
        xml = xml.replace(raw, new, 1)

    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    backup = os.path.join(BACKUP_DIR, '%s.bak-%s' % (os.path.basename(PATH), stamp))
    shutil.copy2(PATH, backup)

    tmp = PATH + '.tmp'
    with zipfile.ZipFile(PATH) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == MEMBER:
                data = xml.encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, PATH)

    #  回读：E 列不应再有公式，值应与预期一致
    with zipfile.ZipFile(PATH) as z:
        check = z.read(MEMBER).decode('utf-8')
    literals_after, formulas_after = collect(check)
    left = sorted(row for row in formulas_after if FIRST_DATA_ROW <= row <= LAST_DATA_ROW)
    if left:
        raise SystemExit('[fail] 回读仍有公式：%s' % left[:10])
    for row, _style, value, _raw in changed:
        if literals_after.get(row) != value:
            raise SystemExit('[fail] 回读不一致：E%d = %r，期望 %r'
                             % (row, literals_after.get(row), value))
    print('[ok] 已写回 %d 个单元格；备份 %s' % (len(changed), backup))


if __name__ == '__main__':
    main()
