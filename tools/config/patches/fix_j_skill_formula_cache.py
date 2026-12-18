# -*- coding: utf-8 -*-
"""给 `J-技能表.xlsx` 里被 openpyxl 洗掉缓存值的公式格补回缓存值（保留公式）。

## 背景

`docProps/app.xml` 显示这个工作簿最后一次保存是 `Openpyxl 3.1.5`。
openpyxl 保存时只写 `<f>` 不写 `<v>`，而 eSon（POI）读的是缓存值：

    报错等位:sheetName[skillLevelUP.json],字段[icon],表位置[E,184]
    Cannot get a numeric value from a text cell

无头 `EsonCli` 遇到这种格子会把整本工作簿后续 sheet 全部丢掉
（skillAttr / skillBuff / pvpSkillPlan 连锁「不存在」）。

## 处理范围

只补导出列里的公式格，其余公式等 Excel/WPS 打开时自己重算：

* `技能属性` F 列 numberType：`IF(OR(RIGHT(Dn,2)="提升",…),1,0)` → 补 0/1
* `技能总表（技能注册）` A58~A63：新守卫塔技能 id 的 `=A{n-2}+10` 链 → 补 id

公式本身保留，只在 `<v />` 里写缓存值；`战斗中卡牌` E 列（icon）的下拉公式
已由 `fix_skill_levelup_icon_excel.py` 改成字面值。

用法：
    python tools/config/patches/fix_j_skill_formula_cache.py           # dry-run
    python tools/config/patches/fix_j_skill_formula_cache.py --apply   # 写回 + 回读校验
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
BACKUP_DIR = os.path.join(ROOT, 'doc', '塔防数据配置', '_backup')

ATTR_SHEET = 'xl/worksheets/sheet5.xml'      # 技能属性 → skillAttr.json
TYPE_SHEET = 'xl/worksheets/sheet6.xml'      # 技能总表（技能注册） → skillType.json

CELL_RE = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)
FORMULA_RE = re.compile(r'<f[^>]*>(.*?)</f>', re.S)
VALUE_RE = re.compile(r'<v\s*/>|<v>\s*</v>')
INLINE_RE = re.compile(r'<is><t[^>]*>(.*?)</t></is>', re.S)

NUMBER_TYPE_FORMULA = ('IF(OR(RIGHT(D{r},2)="提升",RIGHT(D{r},2)="系数",'
                       'RIGHT(D{r},2)="分比",RIGHT(D{r},2)="速度",'
                       'RIGHT(D{r},2)="击率"),1,0)')
NUMBER_SUFFIXES = ('提升', '系数', '分比', '速度', '击率')


def cell_text(inner):
    if inner is None:
        return None
    hit = INLINE_RE.search(inner)
    if hit:
        return hit.group(1)
    value = re.search(r'<v>(.*?)</v>', inner, re.S)
    return value.group(1) if value is not None else None


def parse_cells(xml):
    """→ {row: {col: (ref, attrs, inner, formula)}}"""
    rows = {}
    for match in CELL_RE.finditer(xml):
        col, row = match.group(1), int(match.group(2))
        inner = match.group(4)
        formula = FORMULA_RE.search(inner or '')
        rows.setdefault(row, {})[col] = ('%s%d' % (col, row), match.group(3), inner,
                                         formula.group(1) if formula else None)
    return rows


def set_cached(xml, ref, value):
    """把指定公式格的 `<v />` 换成 `<v>value</v>`，公式与样式保留。"""
    pattern = re.compile(r'<c r="%s"[^>]*>.*?</c>' % ref, re.S)
    hit = pattern.search(xml)
    if not hit:
        raise SystemExit('单元格 %s 不存在' % ref)
    cell = hit.group(0)
    if '<f' not in cell:
        raise SystemExit('单元格 %s 不是公式格' % ref)
    if not VALUE_RE.search(cell):
        raise SystemExit('单元格 %s 没有空 <v /> 可填' % ref)
    new = VALUE_RE.sub('<v>%s</v>' % escape(str(value)), cell, count=1)
    return xml[:hit.start()] + new + xml[hit.end():]


def plan_attribute_cache(xml):
    rows = parse_cells(xml)
    plan = []
    for row in sorted(rows):
        if row < 7:
            continue
        cells = rows[row]
        ref, attrs, inner, formula = cells.get('F', (None, None, None, None))
        if formula is None:
            continue
        expect = NUMBER_TYPE_FORMULA.format(r=row)
        if formula.strip() != expect:
            raise SystemExit('F%d 公式与预期不一致：%r' % (row, formula))
        text_value = cell_text(cells.get('D', (None, None, None, None))[2])
        value = 1 if text_value and text_value.endswith(NUMBER_SUFFIXES) else 0
        plan.append((ref, value))
    return plan


def plan_id_cache(xml, first_row=58, last_row=63):
    rows = parse_cells(xml)
    plan = []
    known = {}
    for row in range(56, last_row + 1):
        cells = rows.get(row, {})
        ref, attrs, inner, formula = cells.get('A', (None, None, None, None))
        if formula is None:
            if row in known:
                continue
            known[row] = int(cell_text(inner))
            continue
        expect = 'A%d+10' % (row - 2)
        if formula.strip() != expect:
            raise SystemExit('A%d 公式与预期不一致：%r' % (row, formula))
        known[row] = known[row - 2] + 10
        if row >= first_row:
            plan.append((ref, known[row]))
    return plan


def main():
    apply = '--apply' in sys.argv[1:]
    with zipfile.ZipFile(PATH) as z:
        attr_xml = z.read(ATTR_SHEET).decode('utf-8')
        type_xml = z.read(TYPE_SHEET).decode('utf-8')

    attr_plan = plan_attribute_cache(attr_xml)
    type_plan = plan_id_cache(type_xml)
    print('表：%s' % PATH)
    print('技能属性 F 列：%d 个公式待补缓存（1：%d 行，0：%d 行）'
          % (len(attr_plan), sum(1 for _, v in attr_plan if v == 1),
             sum(1 for _, v in attr_plan if v == 0)))
    print('技能总表 A58~A63：%s' % ', '.join('%s=%s' % pair for pair in type_plan))
    for ref, value in type_plan:
        print('  %s → %s' % (ref, value))

    if not apply:
        print('[dry-run] 加 --apply 写回')
        return

    for ref, value in attr_plan:
        attr_xml = set_cached(attr_xml, ref, value)
    for ref, value in type_plan:
        type_xml = set_cached(type_xml, ref, value)

    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    backup = os.path.join(BACKUP_DIR, '%s.bak-%s' % (os.path.basename(PATH), stamp))
    shutil.copy2(PATH, backup)

    tmp = PATH + '.tmp'
    with zipfile.ZipFile(PATH) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == ATTR_SHEET:
                data = attr_xml.encode('utf-8')
            elif info.filename == TYPE_SHEET:
                data = type_xml.encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, PATH)

    #  回读：公式还在，<v> 已有值
    with zipfile.ZipFile(PATH) as z:
        check_attr = z.read(ATTR_SHEET).decode('utf-8')
        check_type = z.read(TYPE_SHEET).decode('utf-8')
    for xml, plan, label in ((check_attr, attr_plan, '技能属性'),
                             (check_type, type_plan, '技能总表')):
        rows = parse_cells(xml)
        for ref, value in plan:
            col = re.match(r'[A-Z]+', ref).group(0)
            row = int(re.search(r'\d+', ref).group(0))
            _raw, _attrs, inner, formula = rows[row][col]
            got = cell_text(inner)
            if formula is None or got != str(value):
                raise SystemExit('[fail] 回读不一致：%s %s 公式=%r 值=%r 期望=%r'
                                 % (label, ref, formula, got, value))
    print('[ok] 已补缓存 %d + %d 个单元格；备份 %s'
          % (len(attr_plan), len(type_plan), backup))


if __name__ == '__main__':
    main()
