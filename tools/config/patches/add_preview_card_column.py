# -*- coding: utf-8 -*-
"""地块预告表：新增第 5 列 `previewCardId`（2026-12-10 第 185 批）。

需求：「通过第 2 关弹出 332 / 249 的地块预告，**地块上放置对应的卡牌形象**并播待机」。
卡牌 id 落在预告表（用户 18:0x 定案）—— 不动章节 json / 地图编辑器 / 服务端。

表结构变化（地块预告表，`xl/worksheets/sheet9.xml`）：

    改前：A previewId | B previewType | C previewTarget | D requirePreviewId | E 备注
    改后：A previewId | B previewType | C previewTarget | D requirePreviewId | E previewCardId | F 备注

`备注` 整列从 E 挪到 F（它没有字段名，本来就不导出）。行 2 是列标记行：
真字段写 `3`、备注写 `0` —— 与 A~D / E 现状一致，只是把 E 让给新字段、F 变成备注。

单元格风格沿用本表：表头 13/14、字段名与类型 11、数据行 6；文本走 `inlineStr`
（不碰 sharedStrings.xml，也就不需要维护 count / uniqueCount）。

幂等：E5 已是 `previewCardId` 就跳过。
"""

import os
import re
import shutil
import sys
import zipfile

from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-关卡.xlsx'))
SHEET = 'xl/worksheets/sheet9.xml'
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'PVP-kaqia.bak-before-preview-card.xlsx')

# 哪几格站哪张卡（`pvpCard.id`）：332 = 水手菇 68011、249 = 分裂菇 68014。
CARD_BY_CELL = {332: 68011, 249: 68014}

HEADER = {
    3: ('卡牌id', '备注'),
    4: ('地块上站的卡牌（pvpCard.id）：0 / 留空 = 不站人；仅地块类型用', ''),
    5: ('previewCardId', ''),
    6: ('int', ''),
}
DATA_FIRST, DATA_LAST = 7, 19


def esc(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def cell_text(col, row, value, style):
    return f'<c r="{col}{row}" s="{style}" t="inlineStr"><is><t>{esc(value)}</t></is></c>'


def cell_int(col, row, value, style=6):
    return f'<c r="{col}{row}" s="{style}"><v>{value}</v></c>'


def replace_tail(row_xml, row, tail_cells):
    """把一行的 E / F 两个格子换掉（A~D 原样保留），并把 spans 补到 1:6。"""
    cells = re.findall(r'<c r="[A-Z]+\d+"[^>]*?(?:/>|>.*?</c>)', row_xml, re.S)
    kept = [cell for cell in cells if not re.match(rf'<c r="[EF]{row}"', cell)]
    body = ''.join(kept) + ''.join(tail_cells)
    head = re.match(r'<row r="\d+"[^>]*>', row_xml).group(0)
    head = re.sub(r'spans="[^"]*"', 'spans="1:6"', head)
    return f'{head}{body}</row>'


def main():
    if not os.path.exists(XLSX):
        sys.exit(f'找不到源表：{XLSX}')

    # 先读一遍现值：备注文案（当前在 E 列）与数据行。
    wb = load_workbook(XLSX, read_only=True, data_only=True)
    ws = wb['地块预告表']
    notes, rows = {}, {}
    for index, values in enumerate(ws.iter_rows(min_row=3, max_row=DATA_LAST, values_only=True), 3):
        rows[index] = list(values) + [None] * (6 - len(values))
        notes[index] = rows[index][4]
    wb.close()

    with zipfile.ZipFile(XLSX) as z:
        items = [(info, z.read(info.filename)) for info in z.infolist()]
    sheet = None
    for info, data in items:
        if info.filename == SHEET:
            sheet = data.decode('utf-8')
            break
    if sheet is None:
        sys.exit(f'{SHEET} 不在簿里')

    if '>previewCardId<' in sheet:
        print('previewCardId 列已存在，跳过')
        return

    shutil.copy2(XLSX, BACKUP)
    print(f'备份 → {BACKUP}')

    # ① 列标记行：E 让给真字段（3），F 变备注（0）。
    row2 = re.search(r'<row r="2"[^>]*>.*?</row>', sheet, re.S).group(0)
    sheet = sheet.replace(row2, replace_tail(row2, 2, [cell_int('E', 2, 3, 11), cell_int('F', 2, 0, 11)]), 1)

    # ② 表头三行（中文说明 / 详细说明 / 字段名 / 类型）。
    for row, (label, note_label) in HEADER.items():
        style = 13 if row == 3 else 14 if row == 4 else 11
        tail = []
        for col, text in (('E', label), ('F', note_label)):
            tail.append(cell_text(col, row, text, style) if text else f'<c r="{col}{row}" s="{style}"/>')
        original = re.search(rf'<row r="{row}"[^>]*>.*?</row>', sheet, re.S).group(0)
        sheet = sheet.replace(original, replace_tail(original, row, tail), 1)

    # ③ 数据行：E = 卡牌 id，F = 原备注。
    for row in range(DATA_FIRST, DATA_LAST + 1):
        cell_id = int(rows[row][2] or 0)
        card = CARD_BY_CELL.get(cell_id, 0)
        note = notes[row] or ''
        original = re.search(rf'<row r="{row}"[^>]*>.*?</row>', sheet, re.S).group(0)
        tail = [cell_int('E', row, card), cell_text('F', row, note, 6) if note else f'<c r="F{row}" s="6"/>']
        sheet = sheet.replace(original, replace_tail(original, row, tail), 1)

    payload = sheet.encode('utf-8')
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            out.writestr(info, payload if info.filename == SHEET else data)
    os.replace(tmp, XLSX)
    print(f'已新增 previewCardId 列：332 → 68011、249 → 68014；备注整列挪到 F')


if __name__ == '__main__':
    main()
