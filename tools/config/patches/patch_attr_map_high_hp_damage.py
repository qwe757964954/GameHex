#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把阵营宝石词条 `对血量高于的怪物造成伤害百分比` 接入 pvpAttrMap。

旧端口径（TF_SystemDamage）：目标当前血量 > 70% 时把词条值加入伤害加成。
新端落为独立 statId `highHpDamageRate`（unit 域 addRate，百分比，scale=0.01），
由 ZCAttackResolutionSystem.unitDamage 在目标血量 > 70% 时并入 damageRatePct 同乘区。

三写：assets/remoteRef/pvpAttrMap.json
    + doc/塔防数据配置/json/client/pvpAttrMap.json
    + 源表 PVP-修改器适配.xlsx / 属性映射

用法：python tools/config/patches/patch_attr_map_high_hp_damage.py [--apply]
"""

from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from patch_multi_target_falloff import dump_packed, read_packed, read_rows  # noqa: E402
from sync_treant_excel import (  # noqa: E402
    ROOT as DOC_ROOT, build_row, find_row_by, read_zip_rows, row_of, row_tag, styles_of_row, write_zip,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
REMOTE_ATTR = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef', 'pvpAttrMap.json')
CLIENT_ATTR = os.path.join(DOC_ROOT, 'json', 'client', 'pvpAttrMap.json')
SOURCE_BOOK = os.path.join(DOC_ROOT, 'PVP-修改器适配.xlsx')
SHEET_ATTR = 'xl/worksheets/sheet1.xml'
BACKUP = os.path.join(PROJECT_ROOT, 'tmp', '_bak-20261221-attr-map-high-hp')

KEY = '对血量高于的怪物造成伤害百分比'
STAT_ID = 'highHpDamageRate'
ROW = {
    'domain': 1,
    'enabled': 1,
    'legacyKey': KEY,
    'operation': 2,
    'priority': 100,
    'scale': 0.01,
    'sourceUnit': 2,
    'statId': STAT_ID,
}
# 与 `属性映射` 表头 A~M 列一一对应：legacyKey/domain/statId/operation/sourceUnit/scale/
# min/max/priority/enabled/handlerKey/scope/scopeKey
XLSX_ROW = [KEY, 1, STAT_ID, 2, 2, 0.01, None, None, 100, 1, None, None, None]


def is_mapped(row: dict) -> bool:
    return (row.get('statId') == STAT_ID and row.get('operation') == 2
            and row.get('sourceUnit') == 2 and abs(float(row.get('scale', 0)) - 0.01) < 1e-9)


def patch_client_text(raw: str) -> str:
    needle = '{"domain":1,"enabled":1,"legacyKey":"%s","scale":1}' % KEY
    replacement = json.dumps(ROW, ensure_ascii=False, separators=(',', ':'))
    if needle not in raw:
        raise SystemExit('客户端 pvpAttrMap 中未找到目标占位行或已映射：%s' % KEY)
    return raw.replace(needle, replacement, 1)


def patch_xlsx(xml: str) -> tuple[str, int]:
    row_num = find_row_by(xml, 'A', KEY)
    if row_num is None:
        raise SystemExit('源表 属性映射 中未找到行：%s' % KEY)
    tag = row_tag(xml, row_num)
    row_match = row_of(xml, row_num)
    if not tag or not row_match:
        raise SystemExit('源表行读取失败：%d' % row_num)
    styles = {chr(ord('A') + index): '0' for index in range(13)}
    styles.update(styles_of_row(xml, row_num))
    row_xml = build_row(row_num, XLSX_ROW, styles)
    return xml[:row_match.start()] + row_xml + xml[row_match.end():], row_num


def main() -> int:
    apply = '--apply' in sys.argv

    keys, values, remote_rows = read_packed(REMOTE_ATTR)
    remote_index = next((i for i, row in enumerate(remote_rows) if row.get('legacyKey') == KEY), None)
    if remote_index is None:
        raise SystemExit('remoteRef pvpAttrMap 中未找到行：%s' % KEY)
    remote_row = remote_rows[remote_index]

    with open(CLIENT_ATTR, encoding='utf-8', newline='') as handle:
        client_raw = handle.read()
    client_rows, _ = read_rows(CLIENT_ATTR)
    client_row = next((row for row in client_rows if row.get('legacyKey') == KEY), None)
    if client_row is None:
        raise SystemExit('客户端 pvpAttrMap 中未找到行：%s' % KEY)

    xml = read_zip_rows(SOURCE_BOOK, SHEET_ATTR)
    row_num = find_row_by(xml, 'A', KEY)
    if row_num is None:
        raise SystemExit('源表 属性映射 中未找到行：%s' % KEY)

    print('pvpAttrMap %s：remote=%s client=%s xlsx_row=%d'
          % (KEY, is_mapped(remote_row), is_mapped(client_row), row_num))
    if not apply:
        print('dry-run：加 --apply 写入 remoteRef / 客户端 JSON / 源表 Excel')
        return 0

    if not is_mapped(remote_row):
        remote_rows[remote_index] = {key: ROW.get(key) for key in keys}
        packed_values = [[row.get(key) for key in keys] for row in remote_rows]
        with open(REMOTE_ATTR, 'w', encoding='utf-8', newline='') as handle:
            handle.write(dump_packed(keys, packed_values, 1))

    if not is_mapped(client_row):
        with open(CLIENT_ATTR, 'w', encoding='utf-8', newline='') as handle:
            handle.write(patch_client_text(client_raw))

    xml, row_num = patch_xlsx(xml)
    write_zip(SOURCE_BOOK, SHEET_ATTR, xml, BACKUP)

    _, _, verify_remote = read_packed(REMOTE_ATTR)
    verify_client, _ = read_rows(CLIENT_ATTR)
    verify_row = next(row for row in verify_remote if row.get('legacyKey') == KEY)
    verify_client_row = next(row for row in verify_client if row.get('legacyKey') == KEY)
    assert is_mapped(verify_row) and is_mapped(verify_client_row), '回读校验失败'
    print('已写入：remoteRef / 客户端 JSON / 源表 Excel 第 %d 行' % row_num)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())