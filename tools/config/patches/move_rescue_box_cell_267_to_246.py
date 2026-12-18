# -*- coding: utf-8 -*-
"""救援宝箱承载格迁移：`cellId 267` → `246`（2026-12-15 第 221 批）。

## 为什么

用户 2026-12-15 要求「把这 9 片再统一到视觉重心最近的格」。`chapter_01` 的
`patrolChest_200`（1001 救援宝箱）锚点从 267 迁到 246（片区 226/246/247/267/287 的
步数和并列，246 离视觉重心更近）。救援主角的气泡 / 6-1 引导 / 开箱台词都按
`monsterBoxRescue.cellId` 找格，必须跟锚点一起走。

## 改哪里

| 表 | 页签 / 单元格 | 旧 → 新 | 产物 |
| :-- | :-- | :-- | :-- |
| `PVP-建筑.xlsx` | `救援宝箱` `B7` | 267 → 246 | `assets/remoteRef/monsterBoxRescue.json`、`json/client/monsterBoxRescue.json` |

- **只改 B7**。`territoryPreview` 的 5 行（226/246/247/267/287）是「每格一条预告」，
  246 本来就有 `previewId 9`；锚点在组内换格不改预告集合，所以 `PVP-关卡.xlsx C14` 不动。
- 6-1 引导的 `focusNode = Map/Chest_Rescue` 是**逻辑焦点**，`guideMapFocusCells` 直接读
  `monsterBoxRescue` 的 key（见 `TerritoryViewState.ts`）⇒ 改表即跟随，不需要动预制体。
- xlsx 仍是唯一编辑入口：B7 用 zip 级手术（不 `wb.save()`，避免清掉公式 / 样式），
  两份 JSON 按现有磁盘格式逐字重写（`assets/remoteRef` 是 `{k,v,c}` 竖排，client 是紧凑行数组）。

## 用法

    python tools/config/patches/move_rescue_box_cell_267_to_246.py --check
    python tools/config/patches/move_rescue_box_cell_267_to_246.py --apply

⚠️ 幂等：读到 246 就跳过；读到既不是 267 也不是 246 直接报错（说明有人手改过）。
"""

from __future__ import annotations

import io
import json
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))

FROM_CELL = 267
TO_CELL = 246

XLSX = os.path.join(DOC, 'PVP-建筑.xlsx')
SHEET_XML = 'xl/worksheets/sheet2.xml'
ROW = 7
COLUMN = 'B'

CLIENT_JSON = os.path.join(DOC, 'json', 'client', 'monsterBoxRescue.json')
REMOTE_JSON = os.path.join(PROJECT, 'assets', 'remoteRef', 'monsterBoxRescue.json')


def read_cell_value(xml: str, row: int, column: str) -> int:
    row_match = re.search(r'<row r="%d"[^>]*>(.*?)</row>' % row, xml, re.S)
    if not row_match:
        raise SystemExit('找不到第 %d 行' % row)
    cell_match = re.search(r'<c r="%s%d"[^>]*>(.*?)</c>' % (column, row), row_match.group(1), re.S)
    if not cell_match:
        raise SystemExit('找不到单元格 %s%d' % (column, row))
    value_match = re.search(r'<v>(-?\d+)</v>', cell_match.group(1))
    if not value_match:
        raise SystemExit('单元格 %s%d 不是数字' % (column, row))
    return int(value_match.group(1))


def replace_cell_value(xml: str, row: int, column: str, old: int, new: int) -> str:
    pattern = re.compile(r'(<c r="%s%d"[^>]*>\s*<v>)%d(</v>)' % (column, row, old))
    replaced, count = pattern.subn(r'\g<1>%d\g<2>' % new, xml, count=1)
    if count != 1:
        raise SystemExit('替换 %s%d 失败（%d → %d）' % (column, row, old, new))
    return replaced


def rewrite_zip(path: str, replacements: dict[str, str]) -> str:
    """按原条目顺序重写 zip，只换指定条目；返回备份路径。"""
    backup = os.path.join(os.environ.get('TEMP', '.'), 'move-rescue-cell-' + os.path.basename(path))
    shutil.copy2(path, backup)
    tmp_path = path + '.tmp'
    with zipfile.ZipFile(path, 'r') as zin, zipfile.ZipFile(tmp_path, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in replacements:
                data = replacements[item.filename].encode('utf-8')
            zout.writestr(item, data)
    os.replace(tmp_path, path)
    return backup


def read_json_cell(path: str) -> int:
    with io.open(path, encoding='utf-8') as fp:
        payload = json.load(fp)
    if isinstance(payload, list):
        rows = payload
    else:
        keys = payload['k']
        rows = [dict(zip(keys, row)) for row in payload['v']]
    if len(rows) != 1:
        raise SystemExit('%s 期望 1 行，读到 %d 行' % (path, len(rows)))
    return int(rows[0]['cellId'])


def write_json_cell(path: str, cell: int) -> None:
    with io.open(path, encoding='utf-8') as fp:
        payload = json.load(fp)
    if isinstance(payload, list):
        payload[0]['cellId'] = cell
        text = json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
    else:
        index = payload['k'].index('cellId')
        payload['v'][0][index] = cell
        # 与磁盘现有格式逐字一致：`{k,v,c}` 竖排、无缩进、条目各自一行、结尾不带换行。
        text = json.dumps(payload, ensure_ascii=False, indent=0, separators=(',', ':'))
    with io.open(path, 'w', encoding='utf-8', newline='') as fp:
        fp.write(text)


def main(argv: list[str]) -> int:
    apply = '--apply' in argv
    if not apply and '--check' not in argv:
        raise SystemExit('用 --check 或 --apply')

    with zipfile.ZipFile(XLSX) as z:
        xml = z.read(SHEET_XML).decode('utf-8')
    sheet_cell = read_cell_value(xml, ROW, COLUMN)
    client_cell = read_json_cell(CLIENT_JSON)
    remote_cell = read_json_cell(REMOTE_JSON)
    print('源表 B7=%d，client=%d，remoteRef=%d' % (sheet_cell, client_cell, remote_cell))

    for label, value in (('PVP-建筑.xlsx B7', sheet_cell),
                         ('json/client/monsterBoxRescue.json', client_cell),
                         ('assets/remoteRef/monsterBoxRescue.json', remote_cell)):
        if value not in (FROM_CELL, TO_CELL):
            raise SystemExit('%s 现在是 %d，既不是 %d 也不是 %d —— 先人工核对'
                             % (label, value, FROM_CELL, TO_CELL))

    todo = [label for label, value in (
        ('PVP-建筑.xlsx B7', sheet_cell),
        ('json/client/monsterBoxRescue.json', client_cell),
        ('assets/remoteRef/monsterBoxRescue.json', remote_cell),
    ) if value == FROM_CELL]
    if not todo:
        print('无需改动（三处都已经是 %d）' % TO_CELL)
        return 0
    print('[plan] %s：%d → %d' % ('、'.join(todo), FROM_CELL, TO_CELL))
    if not apply:
        return 0

    if sheet_cell == FROM_CELL:
        backup = rewrite_zip(XLSX, {SHEET_XML: replace_cell_value(xml, ROW, COLUMN, FROM_CELL, TO_CELL)})
        print('[done] PVP-建筑.xlsx（备份 %s）' % backup)
    if client_cell == FROM_CELL:
        write_json_cell(CLIENT_JSON, TO_CELL)
        print('[done] client JSON')
    if remote_cell == FROM_CELL:
        write_json_cell(REMOTE_JSON, TO_CELL)
        print('[done] remoteRef JSON')

    # 落盘后复读：三处必须一致，避免只改了一半。
    with zipfile.ZipFile(XLSX) as z:
        after = read_cell_value(z.read(SHEET_XML).decode('utf-8'), ROW, COLUMN)
    assert after == TO_CELL, after
    assert read_json_cell(CLIENT_JSON) == TO_CELL
    assert read_json_cell(REMOTE_JSON) == TO_CELL
    print('✅ 三处都是 %d' % TO_CELL)
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))