# -*- coding: utf-8 -*-
"""删除新手引导「翻第2块地」（`3-1`）这一步，并把后续步骤号顺延补位。

用户口径（2026-12-03）：弱引导里「点地块」那一步不要了，表格 id 顺延。

改法（**只动源表**，两份导出 JSON 一律交给 `export_guide_step.py` 重生成）：
  · 删掉 `3-1`（翻第2块地 / none / Map/Tile_2）整行；
  · 其后每一步的 `stepId` 前移一段：`4-1`→`3-1`、`5-1..5-4`→`4-1..4-4`、
    `6-1..6-3`→`5-1..5-3`、`7-1`→`6-1`、`8-1`→`7-1`；
  · `nextStep` 按新行序重写（最后一行 `end`），不依赖旧值叠加映射。

Excel 写盘走 zip 级手术（见 `sync_treant_excel.py` 顶部：openpyxl 另存会把整表
按 16384 列重写）。删行必须连 `<row r>` 与每个 `<c r>` 的行号一起前移，
否则会出现「行号跳号 + 空行」，导表脚本读到空 stepId 就 break、后面全丢。

幂等：源表里已找不到 `3-1` 行时打印 `[skip]` 并原样返回。
"""

import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))
XLSX = os.path.join(DOC, 'X-新手引导.xlsx')
SHEET = 'xl/worksheets/sheet1.xml'
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_step_backup')

DROP_STEP = '3-1'
FIRST_DATA_ROW = 7
ROW_RE = re.compile(r'<row r="(\d+)"[^>]*>.*?</row>', re.S)
CELL_RE = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)
TEXT_RE = re.compile(r'<t[^>]*>(.*?)</t>', re.S)
VALUE_RE = re.compile(r'<v>(.*?)</v>', re.S)


def read_strings(archive):
    raw = archive.read('xl/sharedStrings.xml').decode('utf-8')
    values = []
    for body in re.findall(r'<si>(.*?)</si>', raw, re.S):
        values.append(''.join(re.findall(r'<t[^>]*>(.*?)</t>', body, re.S)))
    return values


def cell_text(cell_xml, strings):
    """单元格文本：inlineStr / 共享字符串 / 数字都兜。"""
    inline = TEXT_RE.findall(cell_xml)
    if inline:
        return inline[0]
    value = VALUE_RE.search(cell_xml)
    if not value:
        return ''
    if 't="s"' in cell_xml:
        return strings[int(value.group(1))]
    return value.group(1)


def read_rows(xml, strings):
    """[(row_no, cells_xml, {col: text})]，按行号升序。"""
    rows = []
    for match in ROW_RE.finditer(xml):
        row_no = int(match.group(1))
        body = match.group(0)
        cells = {}
        for cell in CELL_RE.finditer(body):
            cells[cell.group(1)] = cell_text(cell.group(0), strings)
        rows.append((row_no, body, cells))
    return rows


def rewrite_row(body, new_row_no, step_id, next_step):
    """行号前移 + 重写 B（stepId）/ L（nextStep），其余单元格原样保留。"""
    # 1) `<row r>` 与每个 `<c r>` 的行号一起前移（表里 r= 只出现在这两处）
    body = re.sub(r'r="([A-Z]*)\d+"', lambda m: 'r="%s%d"' % (m.group(1), new_row_no), body)
    # 2) 值改写（样式位保留 s 属性；统一用 inlineStr，免去共享字符串索引维护）
    body = rewrite_cell(body, 'B', new_row_no, step_id)
    body = rewrite_cell(body, 'L', new_row_no, next_step)
    return body


def rewrite_cell(body, col, row_no, text):
    pattern = re.compile(r'<c r="%s%d"([^>]*?)(?:/>|>.*?</c>)' % (col, row_no), re.S)
    match = pattern.search(body)
    if not match:
        raise SystemExit('找不到单元格 %s%d，拒绝继续（表结构可能已变）' % (col, row_no))
    style = re.search(r's="(\d+)"', match.group(1))
    style_attr = ' s="%s"' % style.group(1) if style else ''
    new_cell = '<c r="%s%d"%s t="inlineStr"><is><t>%s</t></is></c>' % (col, row_no, style_attr, text)
    return body[:match.start()] + new_cell + body[match.end():]


def main():
    with zipfile.ZipFile(XLSX) as archive:
        strings = read_strings(archive)
        xml = archive.read(SHEET).decode('utf-8')

    rows = read_rows(xml, strings)
    data = [(r, body, cells) for (r, body, cells) in rows if r >= FIRST_DATA_ROW and cells.get('B')]
    if not data:
        raise SystemExit('源表步骤表为空，先确认 %s' % os.path.basename(XLSX))

    drop = [item for item in data if item[2]['B'] == DROP_STEP]
    if not drop:
        print('[skip] 源表里已经没有 %s，无需改动' % DROP_STEP)
        return
    if len(drop) > 1:
        raise SystemExit('stepId %s 出现 %d 次，表里有重复，先人工确认' % (DROP_STEP, len(drop)))

    kept = [item for item in data if item[2]['B'] != DROP_STEP]
    print('[ok] 删除 %s（原第 %d 行，%s）' % (DROP_STEP, drop[0][0], drop[0][2].get('C', '')))

    # 新步骤号：按行序重新编号（段号 = 原段号 - 1，被删的那一段后面整体前移）
    old_ids = [item[2]['B'] for item in kept]
    new_ids = []
    for old in old_ids:
        group, index = old.split('-')
        new_ids.append('%d-%s' % (int(group) - (1 if int(group) > 3 else 0), index))

    rebuilt = []
    for position, (row_no, body, _cells) in enumerate(kept):
        target_no = FIRST_DATA_ROW + position
        next_step = new_ids[position + 1] if position + 1 < len(new_ids) else 'end'
        rebuilt.append(rewrite_row(body, target_no, new_ids[position], next_step))
        print('  %s %-6s → %-6s next=%s' % (row_no, old_ids[position], new_ids[position], next_step))

    # 拼回 sheetData：只替换数据行区间，表头 1~6 行原样
    head_end = xml.index('<row r="%d"' % FIRST_DATA_ROW)
    tail_start = xml.index('</sheetData>')
    old_block = xml[head_end:tail_start]
    if ROW_RE.sub('', old_block).strip():
        raise SystemExit('数据行区间里夹着非 row 内容，先人工确认：%r' % ROW_RE.sub('', old_block)[:80])
    xml = xml[:head_end] + ''.join(rebuilt) + xml[tail_start:]

    last_row = FIRST_DATA_ROW + len(rebuilt) - 1
    xml = re.sub(r'<dimension ref="A1:L\d+"/>', '<dimension ref="A1:L%d"/>' % last_row, xml)

    # 备份 + 重打包（其余条目字节级照抄，只换 sheet1.xml）
    os.makedirs(BACKUP, exist_ok=True)
    backup = os.path.join(BACKUP, 'X-新手引导.%s.xlsx' % os.path.getmtime(XLSX).__int__())
    shutil.copy2(XLSX, backup)
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(XLSX) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            payload = xml.encode('utf-8') if item.filename == SHEET else src.read(item.filename)
            dst.writestr(item, payload)
    os.replace(tmp, XLSX)
    print('[ok] 已写盘 %s（备份 %s）' % (os.path.basename(XLSX), backup))
    print('完成：%d 步，%s ~ %s' % (len(new_ids), new_ids[0], new_ids[-1]))


if __name__ == '__main__':
    main()
