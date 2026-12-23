# -*- coding: utf-8 -*-
"""把 `男女主拯救版新手引导2.xlsx`「新手引导台词」同步进工程源表 `X-新手引导.xlsx`。

用户 2026-12-22：「将新手引导表打进工程里」—— 策划在
`D:/Alan/占城玩法/策划文档/新手引导/男女主拯救版新手引导2.xlsx` 里改了引导文案
（D01 扩成 6 句、D02/D03/D12/D18/D19/D20 重写，共 51 句 / 23 组；步骤页与现有
`guideStep.json` 语义一致，只有 8-1/8-2 行序不同，由 `export_guide_step.py` 兜底）。

本脚本只做一件事：以新表台词页为准，重写源表 `X-新手引导.xlsx / 新手引导台词`
的数据行（第 7 行起，整段 `sheetData` 重建以容纳 D01 多出的一行），随后照旧跑
`tools/config/patches/apply_guide_dialog_from_xlsx.py` 导出三份 `guideDialog.json`。

写法遵循工程红线：xlsx **不开 openpyxl 另存**，复用 `sync_guide_dialog_ids.Book`
做 zip 级手术；字符串优先复用共享字符串索引，表里没有的新文案写 `inlineStr`（与
`Book._rewrite` 同一口径），不新增 sst 条目。

幂等：目标行已与源表一致时 `[skip]`。

用法：
    python tools/config/patches/apply_newbie_guide_from_xlsx2.py [--dry-run]
"""

import html
import os
import re
import sys

import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sync_guide_dialog_ids import Book, PROJECT, XLSX, DIALOG_SHEET, STEP_SHEET  # noqa: E402

SOURCE = os.path.abspath(os.path.join(
    PROJECT, '..', '..', '..', '占城玩法', '策划文档', '新手引导', '男女主拯救版新手引导2.xlsx'))

SHEET = '新手引导台词'
FIELDS = ('id', 'group', 'order', 'speaker', 'content', 'focusNode', 'optionKey', 'replyId')
INT_FIELDS = ('id', 'order', 'replyId')
COLUMNS = 'ABCDEFGH'
FIRST_DATA_ROW = 7
CELL_STYLE = '6'
ROW_ATTR = 'ht="17.25" spans="1:8"'
SHEET3 = 'xl/worksheets/sheet3.xml'

DIMENSION_RE = re.compile(r'<dimension ref="[^"]*"\s*/>')
SHEET_DATA_RE = re.compile(r'<sheetData>.*?</sheetData>', re.S)


def read_source_rows():
    wb = openpyxl.load_workbook(SOURCE, data_only=True)
    if SHEET not in wb.sheetnames:
        raise SystemExit('源表缺少页签：%s' % SHEET)
    ws = wb[SHEET]
    if [str(ws.cell(5, c).value or '').strip() for c in range(1, len(FIELDS) + 1)] != list(FIELDS):
        raise SystemExit('源表第 5 行字段名与脚本不一致')
    rows = []
    for r in range(FIRST_DATA_ROW, ws.max_row + 1):
        raw = [ws.cell(r, c).value for c in range(1, len(FIELDS) + 1)]
        if all(v is None or str(v).strip() == '' for v in raw):
            continue
        row = {}
        for name, value in zip(FIELDS, raw):
            if name in INT_FIELDS:
                row[name] = int(value or 0)
            else:
                row[name] = str(value or '').strip()
        rows.append(row)
    return rows


def current_rows(cells):
    """源表现有数据行，按表序（A 列为数字且 B 列是 Dxx 的行）。"""
    rows = []
    for row_no in sorted({row for (_, row) in cells if row >= FIRST_DATA_ROW}):
        first = cells.get(('A', row_no), '')
        group = cells.get(('B', row_no), '')
        if not first.isdigit() or not re.fullmatch(r'D\d{2}', group):
            continue
        rows.append({
            'id': int(first),
            'group': group,
            'order': int(cells.get(('C', row_no), '0') or 0),
            'speaker': cells.get(('D', row_no), ''),
            'content': cells.get(('E', row_no), ''),
            'focusNode': cells.get(('F', row_no), ''),
            'optionKey': cells.get(('G', row_no), ''),
            'replyId': int(cells.get(('H', row_no), '0') or 0),
        })
    return rows


def build_cell(ref, value, book):
    if isinstance(value, int):
        return '<c r="%s" s="%s"><v>%d</v></c>' % (ref, CELL_STYLE, value)
    if value == '':
        return '<c r="%s" s="%s"/>' % (ref, CELL_STYLE)
    if value in book.index:
        return '<c r="%s" s="%s" t="s"><v>%d</v></c>' % (ref, CELL_STYLE, book.index[value])
    return '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (
        ref, CELL_STYLE, html.escape(value))


def build_rows(rows, book):
    chunks = []
    for offset, row in enumerate(rows):
        number = FIRST_DATA_ROW + offset
        cells = ''.join(build_cell('%s%d' % (column, number), row[field], book)
                        for column, field in zip(COLUMNS, FIELDS))
        chunks.append('<row r="%d" %s>%s</row>' % (number, ROW_ATTR, cells))
    return ''.join(chunks)


STEP_SHEET_SRC = '新手引导步骤'
STEP_COLUMNS = 'ABCDEFGHIJKL'
STEP_FIELDS = ('guideId', 'stepId', 'flowName', 'triggerType', 'maskType', 'focusNode',
               'requireAction', 'dialogId', 'completeCond', 'skipAble', 'rewardJson', 'nextStep')
STEP_INT_FIELDS = ('guideId', 'skipAble')


def read_source_steps():
    wb = openpyxl.load_workbook(SOURCE, data_only=True)
    ws = wb[STEP_SHEET_SRC]
    rows = []
    for r in range(FIRST_DATA_ROW, ws.max_row + 1):
        raw = [ws.cell(r, c).value for c in range(1, len(STEP_FIELDS) + 1)]
        if all(v is None or str(v).strip() == '' for v in raw):
            continue
        row = {}
        for name, value in zip(STEP_FIELDS, raw):
            if name in STEP_INT_FIELDS:
                row[name] = int(value or 0)
            else:
                row[name] = str(value or '').strip()
        rows.append(row)
    return rows


def current_steps(cells):
    rows = []
    for row_no in sorted({row for (_, row) in cells if row >= FIRST_DATA_ROW}):
        if not cells.get(('B', row_no), ''):
            continue
        row = {}
        for column, name in zip(STEP_COLUMNS, STEP_FIELDS):
            text = cells.get((column, row_no), '')
            row[name] = int(text or 0) if name in STEP_INT_FIELDS else text
        rows.append(row)
    return rows


def step_edits(current, target):
    edits = {}
    for index, row in enumerate(target):
        number = FIRST_DATA_ROW + index
        for column, name in zip(STEP_COLUMNS, STEP_FIELDS):
            value = row[name]
            if index < len(current) and current[index][name] == value:
                continue
            edits[(column, number)] = value
    # 目标比现有少行时清掉多余行
    for index in range(len(target), len(current)):
        number = FIRST_DATA_ROW + index
        for column in STEP_COLUMNS:
            edits[(column, number)] = ''
    return edits


def rebuild_sheet2(xml, rows, book):
    header_end = xml.find('<row r="%d"' % FIRST_DATA_ROW)
    if xml.find('<sheetData>') < 0 or header_end < 0:
        raise SystemExit('源表找不到 sheetData / 第 %d 行数据起点' % FIRST_DATA_ROW)
    # 表头 1~6 行原样保留（含 `<sheetData>` 开标签），只替换第 7 行起的数据行。
    prefix = xml[:header_end]
    tail = xml[xml.find('</sheetData>', header_end) + len('</sheetData>'):]
    last_row = FIRST_DATA_ROW + len(rows) - 1
    prefix = DIMENSION_RE.sub('<dimension ref="A1:H%d"/>' % last_row, prefix, count=1)
    return prefix + build_rows(rows, book) + '</sheetData>' + tail


def main():
    dry_run = '--dry-run' in sys.argv
    target = read_source_rows()
    target_steps = read_source_steps()
    print('源表 %d 句 / %d 步：%s' % (
        len(target), len(target_steps), ', '.join(sorted({r['group'] for r in target}))))

    book = Book(XLSX)
    steps = book.cells(STEP_SHEET)
    dialog = book.cells(DIALOG_SHEET)
    book.cells(SHEET3)  # flush 要按全表统计 sst 引用数，三页都先读进来

    dialog_changed = current_rows(dialog) != target
    edits = step_edits(current_steps(steps), target_steps)
    if not dialog_changed and not edits:
        print('[skip] 源表两页已与 %s 一致' % os.path.basename(SOURCE))
        return

    current = current_rows(dialog)
    if dialog_changed:
        old_ids = {r['id'] for r in current}
        new_ids = {r['id'] for r in target}
        print('台词页改动：新增 %s，删除 %s，改写 %d 行' % (
            sorted(new_ids - old_ids) or '无',
            sorted(old_ids - new_ids) or '无',
            sum(1 for rid in sorted(old_ids & new_ids)
                if next(r for r in current if r['id'] == rid)
                != next(r for r in target if r['id'] == rid))))
    if edits:
        print('步骤页改动：%d 格（行序 / 内容对齐）' % len(edits))
    if dry_run:
        print('[dry-run] 将重写 %s 台词页（%d 行）%s' % (
            os.path.basename(XLSX), len(target), '并同步步骤页' if edits else ''))
        return
    if dialog_changed:
        book.sheets[DIALOG_SHEET] = rebuild_sheet2(book.sheets[DIALOG_SHEET], target, book)
    if edits:
        book.write(STEP_SHEET, edits)
    book.flush()
    print('[write] 已同步 %s%s' % (
        os.path.basename(XLSX),
        '（台词页 %d 行，第 %d~%d 行）' % (len(target), FIRST_DATA_ROW, FIRST_DATA_ROW + len(target) - 1)
        if dialog_changed else ''))
    print('下一步：python tools/config/patches/apply_guide_dialog_from_xlsx.py'
          ' && python tools/config/patches/export_guide_step.py')


if __name__ == '__main__':
    main()
