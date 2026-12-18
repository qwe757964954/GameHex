# -*- coding: utf-8 -*-
"""地块预告表：删掉第 2 章那三行关卡预告（2026-12-11）。

用户口径：「这几个关卡预告多余了，删除掉相关的预告功能」——截图指的就是
`previewId 4/5/6`（10011 开局整关展示、10015 等 10011、10020 等 10015）。

删完把后面的行整体上移，保持表格连续（不留空行：EsonCli 逐行读，空行会被当成数据行）。
`previewId` **不重排**：它是被 `requirePreviewId` 引用的稳定 id，中间留洞无所谓，
重排反而要同步改 7（10002）那三处引用。

只换 `xl/worksheets/sheet9.xml`，不 `wb.save()`（整簿落盘会把别人在途的 sheet 写坏）。
幂等：三个目标关卡号都不在表里就整段跳过。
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
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'PVP-kaqia.bak-before-rm-ch2-preview.xlsx')

# 要删掉的关卡（`previewType = 1` 的 `previewTarget`）
DROP_TARGETS = (10011, 10015, 10020)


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

    # 先按「C 列 = 关卡号」定位要删的行，拿不到就说明已经删过。
    blocks = {}
    for m in re.finditer(r'<row r="(\d+)"[^>]*>.*?</row>', sheet, re.S):
        blocks[int(m.group(1))] = m.group(0)

    dropped = []
    for row, block in blocks.items():
        target = re.search(r'<c r="C%d"[^>]*><v>(\d+)</v></c>' % row, block)
        if target and int(target.group(1)) in DROP_TARGETS:
            dropped.append(row)

    if not dropped:
        print('第 2 章三行预告已不存在，跳过')
        return
    assert len(dropped) == len(DROP_TARGETS), f'只找到 {len(dropped)} 行，期望 {len(DROP_TARGETS)}：{dropped}'

    shutil.copy2(XLSX, BACKUP)
    print(f'备份 → {BACKUP}')

    keep = sorted(row for row in blocks if row not in dropped)
    shift = {row: row - len([d for d in dropped if d < row]) for row in keep}

    def renumber(block, old, new):
        if old == new:
            return block
        block = block.replace(f'<row r="{old}"', f'<row r="{new}"', 1)
        # 单元格引用 A10 / B10 … 一起改；只改本行的，别碰到数值里的数字。
        block = re.sub(r'(<c r="[A-Z]+)%d"' % old, r'\g<1>%d"' % new, block)
        return block

    body = ''.join(renumber(blocks[row], row, shift[row]) for row in keep)

    start = sheet.index('<sheetData') if '<sheetData' in sheet else None
    assert start is not None, '表结构变了：没有 sheetData'
    open_tag = sheet.index('>', start) + 1
    end = sheet.index('</sheetData>')
    sheet = sheet[:open_tag] + body + sheet[end:]

    last = max(shift.values())
    sheet, count = re.subn(r'<dimension ref="A1:F\d+"/>', f'<dimension ref="A1:F{last}"/>', sheet, count=1)
    assert count == 1, '找不到 dimension，表结构变了'

    payload = sheet.encode('utf-8')
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            out.writestr(info, payload if info.filename == SHEET else data)
    os.replace(tmp, XLSX)
    print(f'已删除行 {sorted(dropped)}（previewId 4/5/6：10011 / 10015 / 10020），表尾收到第 {last} 行')


if __name__ == '__main__':
    main()
