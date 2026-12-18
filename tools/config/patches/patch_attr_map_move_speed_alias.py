#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把旧字典里的 `移速` 别名补进 `pvpAttrMap`，与 `移动速度` 同口径。

背景：`ZCModifierRuntime` 删除 `ATTRIBUTE_TO_PATCH` 后，`pvpAttrMap` 成为唯一基表。
旧字典 21 个键里只有 `移速` 没有对应行；它目前没有被 `skillAttrModifier` 使用，
这里补一行纯别名兜底，避免旧数据/旧回放引用时落到「未映射属性」。

口径：domain=1(unit) / statId=moveSpeed / operation=1(add) / sourceUnit=1(flat) /
      scale=0.5 / priority=100 / enabled=1，与 `移动速度` 完全一致。

三写：assets/remoteRef/pvpAttrMap.json
    + doc/塔防数据配置/json/client/pvpAttrMap.json
    + 源表 PVP-修改器适配.xlsx / 属性映射

用法：python tools/config/patches/patch_attr_map_move_speed_alias.py [--check]
"""

from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from patch_multi_target_falloff import dump_packed, read_packed, read_rows, dump_rows  # noqa: E402
from sync_treant_excel import (  # noqa: E402
    ROOT as DOC_ROOT, find_row_by, read_zip_rows, upsert, write_zip,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
REMOTE_ATTR = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef', 'pvpAttrMap.json')
CLIENT_ATTR = os.path.join(DOC_ROOT, 'json', 'client', 'pvpAttrMap.json')
SOURCE_BOOK = os.path.join(DOC_ROOT, 'PVP-修改器适配.xlsx')
SHEET_ATTR = 'xl/worksheets/sheet1.xml'
BACKUP = os.path.join(PROJECT_ROOT, 'tmp', 'backup_attr_map_alias')

KEY = '移速'
ROW = {
    'legacyKey': KEY,
    'domain': 1,
    'statId': 'moveSpeed',
    'operation': 1,
    'sourceUnit': 1,
    'scale': 0.5,
    'priority': 100,
    'enabled': 1,
}
# 与 `属性映射` 表头 A~M 列一一对应：legacyKey/domain/statId/operation/sourceUnit/scale/
# min/max/priority/enabled/handlerKey/scope/scopeKey
XLSX_ROW = [KEY, 1, 'moveSpeed', 1, 1, 0.5, None, None, 100, 1, None, None, None]


def main() -> int:
    check_only = '--check' in sys.argv

    keys, values, remote_rows = read_packed(REMOTE_ATTR)
    client_rows, trailing = read_rows(CLIENT_ATTR)
    xml = read_zip_rows(SOURCE_BOOK, SHEET_ATTR)

    remote_exists = any(str(row.get('legacyKey') or '') == KEY for row in remote_rows)
    client_exists = any(str(row.get('legacyKey') or '') == KEY for row in client_rows)
    xlsx_row = find_row_by(xml, 'A', KEY)

    print('pvpAttrMap 移速：remote=%s client=%s xlsx=%s'
          % ('有' if remote_exists else '缺',
             '有' if client_exists else '缺',
             '有' if xlsx_row else '缺'))
    if check_only:
        return 0 if remote_exists and client_exists and xlsx_row else 1

    if not remote_exists:
        remote_rows.append(dict(ROW))
        packed_values = [[row.get(key) for key in keys] for row in remote_rows]
        with open(REMOTE_ATTR, 'w', encoding='utf-8', newline='') as handle:
            handle.write(dump_packed(keys, packed_values, 1))

    if not client_exists:
        client_rows.append(dict(ROW))
        with open(CLIENT_ATTR, 'w', encoding='utf-8', newline='') as handle:
            handle.write(dump_rows(client_rows, trailing))

    if not xlsx_row:
        xml, appended, rewritten = upsert(xml, 'A', lambda row: row[0], [XLSX_ROW])
        assert appended == 1 and rewritten == 0
        write_zip(SOURCE_BOOK, SHEET_ATTR, xml, BACKUP)

    print('已补齐：remote=%s client=%s xlsx=%s'
          % ('追加' if not remote_exists else '跳过',
             '追加' if not client_exists else '跳过',
             '追加' if not xlsx_row else '跳过'))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
