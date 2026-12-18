# -*- coding: utf-8 -*-
"""地块预告表：追加两行 bonus 格预告（2026-12-10 第 185 批）。

需求：「通过第 2 关弹出 332 / 249 的地块预告」——两格都是 `bonus` 站点
（`chapter_01.json` 的 `bonus_178` / `bonus_177`，`requiredOpenedCellCount` 48 / 70），
达成 `territoryPreview` 表里「等 `previewId=7`（= 第 1 章第 2 关 10002）通关」就披露。

只追加行（表尾 17 → 19），不动已有的 11 行 —— 与 `apply_patrol_preview.py` 同一套
zip 级改法（只换 `xl/worksheets/sheet9.xml`，不 `wb.save()`）。

幂等：目标行已存在就整段跳过。
"""

import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-关卡.xlsx'))
SHEET = 'xl/worksheets/sheet9.xml'
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'PVP-kaqia.bak-before-bonus-preview.xlsx')

# (previewId, previewType, previewTarget, requirePreviewId, 备注)
NEW_ROWS = [
    (12, 2, 332, 7, '第1章 bonus 格（水手菇 68011）：通关 10002 后预告'),
    (13, 2, 249, 7, '第1章 bonus 格（分裂菇 68014）：通关 10002 后预告'),
]
FIRST_ROW = 18


def cell_int(col, row, value):
    return f'<c r="{col}{row}" s="6"><v>{value}</v></c>'


def cell_str(col, row, value):
    # inlineStr 必须**不带** `t="s"`：一个 `<c>` 上两个 t 会让 Piccolo 解析失败。
    text = value.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    return f'<c r="{col}{row}" s="6" t="inlineStr"><is><t>{text}</t></is></c>'


def row_xml(row, values):
    cells = [cell_int('A', row, values[0]), cell_int('B', row, values[1]),
             cell_int('C', row, values[2]), cell_int('D', row, values[3]),
             cell_str('E', row, values[4])]
    return f'<row r="{row}" ht="16.5" customHeight="1" spans="1:6">{"".join(cells)}</row>'


def main():
    if not os.path.exists(XLSX):
        sys.exit(f'找不到源表：{XLSX}')

    with zipfile.ZipFile(XLSX) as z:
        items = [(info, z.read(info.filename)) for info in z.infolist()]
    sheet = None
    for info, data in items:
        if info.filename == SHEET:
            sheet = data.decode('utf-8')
            break
    if sheet is None:
        sys.exit(f'{SHEET} 不在簿里')

    targets = [values[2] for values in NEW_ROWS]
    if all(f'>{cell}<' in sheet for cell in targets):
        print('两行 bonus 预告已存在，跳过')
        return

    shutil.copy2(XLSX, BACKUP)
    print(f'备份 → {BACKUP}')

    rows = ''.join(row_xml(FIRST_ROW + i, values) for i, values in enumerate(NEW_ROWS))
    assert '</sheetData>' in sheet, '表结构变了：没有 sheetData 收尾'
    sheet = sheet.replace('</sheetData>', f'{rows}</sheetData>', 1)

    last = FIRST_ROW + len(NEW_ROWS) - 1
    sheet, count = re.subn(r'<dimension ref="A1:F\d+"/>', f'<dimension ref="A1:F{last}"/>', sheet, count=1)
    assert count == 1, '找不到 dimension，表结构变了'

    payload = sheet.encode('utf-8')
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            out.writestr(info, payload if info.filename == SHEET else data)
    os.replace(tmp, XLSX)
    print(f'已追加 {len(NEW_ROWS)} 行（{FIRST_ROW}~{last}）：bonus 332 / 249，前置 = previewId 7')


if __name__ == '__main__':
    main()
