# -*- coding: utf-8 -*-
"""把 PVP-克制羁绊.xlsx / 羁绊 sheet 同步成客户端两份 JSON（2026-12-11）。

产物：
  doc/塔防数据配置/json/client/pvpBond.json   策划 JSON 中间产物（单行数组）
  Demo3.8/assets/remoteRef/pvpBond.json       客户端列存 {k,v,c:1}

字段顺序与既有产物一致（字母序）：condition/effect/id/modifierId/name/target/threshold/trait。
`modifierId` 指向「J-技能表 / 修改器」sheet 的行 id，效果本体不在本表表达。
`target` 与表一致按字符串下发（`any` 原样），与 parseBondRules 的 traitValue 口径相同。
"""

import json
import os

from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-克制羁绊.xlsx'))
CLIENT_JSON = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'json', 'client', 'pvpBond.json'))
REMOTE_JSON = os.path.join(PROJECT, 'assets', 'remoteRef', 'pvpBond.json')
SHEET = '羁绊'
# 表列顺序（A..H）与产物字段顺序不同：表里先 id/name，产物按字母序。
TABLE_COLUMNS = ['id', 'name', 'condition', 'threshold', 'effect', 'trait', 'target', 'modifierId']
COLUMNS = ['condition', 'effect', 'id', 'modifierId', 'name', 'target', 'threshold', 'trait']


def read_rows():
    ws = load_workbook(XLSX)[SHEET]
    rows = []
    for values in ws.iter_rows(min_row=7, max_col=8, values_only=True):
        if values[0] is None:
            continue
        record = dict(zip(TABLE_COLUMNS, values))
        record['id'] = int(record['id'])
        record['threshold'] = int(record['threshold'])
        record['modifierId'] = int(record['modifierId'])
        record['target'] = str(record['target'])
        if not record['modifierId']:
            raise SystemExit(f'羁绊 {record["id"]} 的 modifierId 为空：效果必须挂在修改器行上')
        rows.append({key: record[key] for key in COLUMNS})
    return rows


def main():
    rows = read_rows()
    with open(CLIENT_JSON, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(rows, handle, ensure_ascii=False, separators=(',', ':'))
        handle.write('\n')

    payload = {'k': COLUMNS, 'v': [[row[key] for key in COLUMNS] for row in rows], 'c': 1}
    with open(REMOTE_JSON, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=0)
        handle.write('\n')
    print(f'pvpBond：{len(rows)} 行 -> {CLIENT_JSON}\n              -> {REMOTE_JSON}')


if __name__ == '__main__':
    main()
