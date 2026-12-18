# -*- coding: utf-8 -*-
"""`PVP-建筑.xlsx / 救援宝箱`：追加两列气泡秒数（2026-12-11 第 186 批）。

需求：「巡逻宝箱 1-1 的救救我的文字气泡互斥，救救我显示 3 秒，条件气泡展示 12 秒，交替展示」。
两个秒数是**可调的设计参数**，所以进源表而不是写死在代码里（代码侧只留默认值 3 / 12）。

只换 `xl/worksheets/sheet2.xml`（救援宝箱页签）的单元格 XML，不 `wb.save()` ——
`wb.save()` 会把别人在这本表里的在途改动一起重排，并且丢掉样式 / 合并信息。

幂等：目标列已存在就整段跳过。
"""

import io
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-建筑.xlsx'))
SHEET = 'xl/worksheets/sheet2.xml'

LABEL_RESCUE = '救救我气泡秒数'
LABEL_CONDITION = '条件气泡秒数'
NOTE_RESCUE = '「救救我」露脸的秒数；不填=3'
NOTE_CONDITION = '同格条件气泡露脸的秒数；不填=12'
FIELD_RESCUE = 'bubbleSeconds'
FIELD_CONDITION = 'conditionSeconds'
VALUE_RESCUE = 3
VALUE_CONDITION = 12


def cell_inline_str(ref, text, style='2'):
    text = text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    # inlineStr 必须**不带** `t="s"`：一个 <c> 上两个 t 会让 Piccolo 解析失败。
    return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t>{text}</t></is></c>'


def cell_int(ref, value, style='2'):
    return f'<c r="{ref}" s="{style}"><v>{value}</v></c>'


def append_cells(row_xml, cells):
    """把 cells 插到 `</row>` 之前，并把 spans 从 1:10 扩到 1:12。"""
    assert '</row>' in row_xml, row_xml[:80]
    body = row_xml.replace('</row>', ''.join(cells) + '</row>')
    return body.replace('spans="1:10"', 'spans="1:12"')


def main():
    if not os.path.exists(XLSX):
        sys.exit('找不到源表：' + XLSX)

    with zipfile.ZipFile(XLSX) as z:
        items = [(info, z.read(info.filename)) for info in z.infolist()]
    sheet = None
    for info, data in items:
        if info.filename == SHEET:
            sheet = data.decode('utf-8')
            break
    if sheet is None:
        sys.exit('找不到页签 XML：' + SHEET)
    if 'r="K5"' in sheet:
        print('已存在 K 列 ⇒ 跳过（幂等）')
        return

    for row, cells in (
        (2, [f'<c r="K2" s="2" t="s"><v>73</v></c>', f'<c r="L2" s="2" t="s"><v>73</v></c>']),
        (3, [cell_inline_str('K3', LABEL_RESCUE), cell_inline_str('L3', LABEL_CONDITION)]),
        (4, [cell_inline_str('K4', NOTE_RESCUE, '3'), cell_inline_str('L4', NOTE_CONDITION, '3')]),
        (5, [cell_inline_str('K5', FIELD_RESCUE), cell_inline_str('L5', FIELD_CONDITION)]),
        (6, [f'<c r="K6" s="2" t="s"><v>15</v></c>', f'<c r="L6" s="2" t="s"><v>15</v></c>']),
        (7, [cell_int('K7', VALUE_RESCUE), cell_int('L7', VALUE_CONDITION)]),
    ):
        start = sheet.find(f'<row r="{row}"')
        if start < 0:
            sys.exit(f'找不到第 {row} 行')
        end = sheet.find('</row>', start) + len('</row>')
        sheet = sheet[:start] + append_cells(sheet[start:end], cells) + sheet[end:]

    backup = os.path.join(os.environ.get('TEMP', '.'), 'PVP-jianzhu.bak-before-bubble-seconds.xlsx')
    # 表维度也要一起扩：`<dimension ref="A1:J7">` 不动的话，Excel / openpyxl 读出来
    # 仍然只到 J 列，新加的两列等于「写了但看不见」（read_only 模式尤其明显）。
    sheet = re.sub(r'<dimension ref="A1:J(\d+)"', r'<dimension ref="A1:L\1"', sheet)
    # 列宽同理：`min=1 max=10` ⇒ 扩到 12，K / L 才不是默认窄列。
    sheet = sheet.replace('<col min="1" max="10"', '<col min="1" max="12"')
    shutil.copyfile(XLSX, backup)
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            payload = sheet.encode('utf-8') if info.filename == SHEET else data
            out.writestr(info, payload)
    os.replace(tmp, XLSX)
    print('已写入 K / L 两列；备份：' + backup)


if __name__ == '__main__':
    main()
