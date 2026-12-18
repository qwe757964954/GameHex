# -*- coding: utf-8 -*-
"""地块预告表改造（2026-12-10）：

1. **1-5 的预告延后到「1-2 通关后」**：新增一行 `previewId=7`（type=1 关卡，target=10002，
   前置=1），并把 `10005` 那行的前置从 `1` 改成 `7`。原来打完 1-1 就露出 1-5 虚影，
   与「胜利通过 1-1 衔接升级卡牌引导」撞在同一拍。
2. **巡逻宝箱 1-1 的预告**（仅此一个）：把 `patrolChest_155` 的 4 格（346/366/368/387）作为
   地块类型预告行（`previewType=2`）挂到 1-1 之后 —— 打完 1-1 就能看到这一片：
   地块虚影（宝箱）+ 锁 + 「救救我！」气泡，巡逻野怪仍不出现（未激活）。
   解锁的额外条件（`requiredOpenedCellCount=7`，见 `chapter_01.json`）由地图上的进度胶囊展示。

只换 `xl/worksheets/sheet9.xml`（地块预告表）里的单元格，不 `wb.save()` —— 整簿落盘会把其它
sheet 的列宽 / 条件格式 / 数据校验一起写坏。数字列直接改 `<v>`，备注列走 `inlineStr`
（必须删掉原来的 `t="s"`，否则一个 `<c>` 上两个 `t` 会让 Piccolo 解析失败）。

幂等：目标状态已成立就整段跳过。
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
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'PVP-kaqia.bak-before-patrol-preview.xlsx')

# (previewId, previewType, previewTarget, requirePreviewId, 备注)
NEW_ROWS = [
    (7, 1, 10002, 1, '第1章第2关：通关 10001 后展示'),
    (8, 2, 346, 1, '第1章巡逻宝箱1-1（1/4）：通关 10001 后预告，未解锁'),
    (9, 2, 366, 1, '第1章巡逻宝箱1-1（2/4）：通关 10001 后预告，未解锁'),
    (10, 2, 368, 1, '第1章巡逻宝箱1-1（3/4）：通关 10001 后预告，未解锁'),
    (11, 2, 387, 1, '第1章巡逻宝箱1-1（4/4 承载格）：通关 10001 后预告，锁 + 宝箱 + 进度'),
]


def cell_int(col, row, value):
    return f'<c r="{col}{row}" s="6"><v>{value}</v></c>'


def cell_str(col, row, value):
    # inlineStr 必须**不带** `t="s"`：两个 t 属性 Piccolo 解析失败。
    text = (value.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))
    return f'<c r="{col}{row}" s="6" t="inlineStr"><is><t>{text}</t></is></c>'


def row_xml(row, values):
    cells = [cell_int('A', row, values[0]), cell_int('B', row, values[1]),
             cell_int('C', row, values[2]), cell_int('D', row, values[3]),
             cell_str('E', row, values[4])]
    return f'<row r="{row}" ht="16.5" customHeight="1" spans="1:6">{"".join(cells)}</row>'


def main():
    if not os.path.exists(XLSX):
        sys.exit(f'找不到源表：{XLSX}')
    shutil.copy2(XLSX, BACKUP)
    print(f'备份 → {BACKUP}')

    with zipfile.ZipFile(XLSX) as z:
        items = [(info, z.read(info.filename)) for info in z.infolist()]
    sheet = None
    for info, data in items:
        if info.filename == SHEET:
            sheet = data.decode('utf-8')
            break
    if sheet is None:
        sys.exit(f'{SHEET} 不在簿里')

    if '>10002<' in sheet and sheet.count('t="inlineStr"') >= 5:
        print('已改造过，跳过')
        return

    # ① 10005 的前置 1 → 7（D8），备注同步。
    before = sheet
    sheet = re.sub(r'<c r="D8" s="6"><v>1</v></c>', '<c r="D8" s="6"><v>7</v></c>', sheet)
    assert sheet != before, 'D8 不是预期的 1，表结构变了，先看一眼'
    sheet = re.sub(r'<c r="E8" s="6" t="s"><v>\d+</v></c>',
                   cell_str('E', 8, '第1章首领：通关 10002 后展示'), sheet)
    assert '第1章首领：通关 10002 后展示' in sheet

    # ② 表尾空行 13 换成 5 行数据（13~17）。
    rows = ''.join(row_xml(13 + i, values) for i, values in enumerate(NEW_ROWS))
    pattern = re.compile(r'<row r="13"[^>]*>.*?</row>', re.S)
    assert pattern.search(sheet), '找不到空行 13'
    sheet = pattern.sub(rows, sheet, count=1)

    # ③ 使用区域跟着扩到 F17，否则部分工具只认 13 行。
    sheet = sheet.replace('<dimension ref="A1:F13"/>', f'<dimension ref="A1:F{12 + len(NEW_ROWS)}"/>')

    payload = sheet.encode('utf-8')
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            out.writestr(info, payload if info.filename == SHEET else data)
    os.replace(tmp, XLSX)
    print(f'已写入 {len(NEW_ROWS)} 行，1-5 前置改为 10002')


if __name__ == '__main__':
    main()
