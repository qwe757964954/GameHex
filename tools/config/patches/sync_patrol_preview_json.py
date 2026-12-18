# -*- coding: utf-8 -*-
"""把 `PVP-关卡.xlsx / 地块预告表` 同步成两份 JSON（`json/client` 数组 + `assets/remoteRef` 的 k/v 表）。

不走整簿导出脚本：`0-syncTafangAll.bat` 会把这本表里其它 sheet 的在途改动一起落盘，
把别人的工作覆盖掉。这张表只有 5 列整数（第 6 列备注不导出），按行直读没有转表风险。
"""

import io
import json
import os
import sys

from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))
XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
SHEET = '地块预告表'
KEYS = ['previewId', 'previewType', 'previewTarget', 'requirePreviewId', 'previewCardId']
CLIENT = os.path.join(DOC, 'json', 'client', 'territoryPreview.json')
REMOTE = os.path.join(PROJECT, 'assets', 'remoteRef', 'territoryPreview.json')


def read_rows():
    wb = load_workbook(XLSX, read_only=True, data_only=True)
    ws = wb[SHEET]
    rows = []
    header_seen = False
    for values in ws.iter_rows(min_row=1, values_only=True):
        if not values:
            continue
        first = values[0]
        if isinstance(first, str):
            # 表头两行（字段名 / 类型名）跳过；遇到第一个整数才开始收。
            if first.strip() == KEYS[0]:
                header_seen = True
            continue
        if not isinstance(first, int):
            continue
        if not header_seen:
            continue
        rows.append([int(values[i] or 0) for i in range(len(KEYS))])
    return rows


def main():
    rows = read_rows()
    if not rows:
        sys.exit('没读到任何预告行，表结构可能变了')

    os.makedirs(os.path.dirname(CLIENT), exist_ok=True)
    with io.open(CLIENT, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write('[')
        fp.write(',\n'.join(json.dumps(dict(zip(KEYS, row)), ensure_ascii=False, separators=(',', ':'))
                            for row in rows))
        fp.write(']\n')

    with io.open(REMOTE, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write('{\n"k":[\n' + ',\n'.join(json.dumps(k) for k in KEYS) + '\n],\n"v":[\n')
        fp.write(',\n'.join('[\n' + ',\n'.join(str(v) for v in row) + '\n]' for row in rows))
        fp.write('\n],\n"c":1\n}\n')

    print(f'client → {CLIENT}')
    print(f'remote → {REMOTE}')
    for row in rows:
        print(' ', row)


if __name__ == '__main__':
    main()
