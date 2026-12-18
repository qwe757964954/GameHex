# -*- coding: utf-8 -*-
"""救援宝箱承载格迁移：`cellId 387` → `267`（2026-12-14）。

用户：*「拯救主角的巡逻宝箱已经更新到 267 地块上，检查下 chapter 01 .json，
同步把绑定的引导和关卡预告迁移过去，同时同步相关的配置表」*

## 为什么是这两个格子

地图 `chapter_01.json` 里两组巡逻宝箱整体换了 `battleId`（下表「旧」= 11-20 的
`tmp/patrol-id-new/chapter_01.json` 实测；「新」= 当前工作区，与 SVN 基版 r2136 逐字段一致）：

| 组 | 旧（r2136 之前） | 新 |
| :-- | :-- | :-- |
| `patrolChest_155` | `battleId 1001`，格 `346/366/368/387`，锚点 `387`（`patrolId 50022`） | `battleId 1003`，格不变，锚点仍 `387` |
| `patrolChest_200` | `battleId 1003`，格 `208/226/227/228/246/247/267`，锚点 `208`（`patrolId 50031`） | `battleId 1001`，格 `226/246/247/267/287`，锚点 `267` |

⇒ 「怪物宝箱1-1」的承载格（带模型 `buildingId 69021` + `patrolId 50031`）现在是 **267**，
旧锚点 `387` 变成「怪物宝箱1-3」的承载格。救援主角这一格行为（气泡 / 强制引导 / 开箱台词）
与关卡预告都绑旧格子，必须跟着锚点走。

## 改两张表（都是 zip 级手术，不 `wb.save()`）

| 表 | 页签 | 单元格 | 旧 → 新 | 产物 |
| :-- | :-- | :-- | :-- | :-- |
| `PVP-建筑.xlsx` | `救援宝箱`（sheet2） | `B7` | 387 → 267 | `monsterBoxRescue.json` |
| `PVP-关卡.xlsx` | `地块预告表`（sheet9） | `C14`（`previewId 11`） | 387 → 267 | `territoryPreview.json` |

两格都是纯数字列（`<v>`，无 `t` 属性），只换 `<v>` 内容，样式 `s` 不动；不碰 sharedStrings，
因此 `sst count` / `<dimension>` 都不用重算。

## 同批手写产物（脚本只管源表，这两步由调用方做）

- `doc/塔防数据配置/json/client/monsterBoxRescue.json`、`.../territoryPreview.json`
- `assets/remoteRef/monsterBoxRescue.json`、`assets/remoteRef/territoryPreview.json`

用法：

    python tools/config/patches/move_rescue_box_cell.py --check
    python tools/config/patches/move_rescue_box_cell.py --apply

⚠️ 幂等：读到的已经是 `267` 就跳过；读到既不是 387 也不是 267 直接报错（说明有人手改过）。
"""

import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))

FROM_CELL = 387
TO_CELL = 267

TARGETS = [
    # (xlsx, sheet xml, 行, 列, 说明)
    ('PVP-建筑.xlsx', 'xl/worksheets/sheet2.xml', 7, 'B', '救援宝箱 B7（救援格子）'),
    ('PVP-关卡.xlsx', 'xl/worksheets/sheet9.xml', 14, 'C', '地块预告表 C14（previewId 11 目标）'),
]


def read_cell_value(xml, row, column):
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


def replace_cell_value(xml, row, column, old, new):
    pattern = re.compile(r'(<c r="%s%d"[^>]*>\s*<v>)%d(</v>)' % (column, row, old))
    replaced, count = pattern.subn(r'\g<1>%d\g<2>' % new, xml, count=1)
    if count != 1:
        raise SystemExit('替换 %s%d 失败（%d → %d）' % (column, row, old, new))
    return replaced


def rewrite_zip(path, replacements):
    """按原条目顺序重写 zip，只换指定条目。"""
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


def main(argv):
    apply = '--apply' in argv
    if not apply and '--check' not in argv:
        raise SystemExit('用 --check 或 --apply')
    todo = []
    for name, sheet, row, column, label in TARGETS:
        path = os.path.join(DOC, name)
        with zipfile.ZipFile(path) as z:
            xml = z.read(sheet).decode('utf-8')
        value = read_cell_value(xml, row, column)
        if value == TO_CELL:
            print('[skip] %s 已经是 %d' % (label, TO_CELL))
            continue
        if value != FROM_CELL:
            raise SystemExit('%s 现在是 %d，既不是 %d 也不是 %d —— 先人工核对' % (label, value, FROM_CELL, TO_CELL))
        print('[plan] %s: %d → %d' % (label, FROM_CELL, TO_CELL))
        todo.append((path, sheet, row, column, label))
    if not todo:
        print('无需改动')
        return
    if not apply:
        return
    grouped = {}
    for path, sheet, row, column, label in todo:
        grouped.setdefault(path, []).append((sheet, row, column))
    for path, items in grouped.items():
        replacements = {}
        with zipfile.ZipFile(path) as z:
            for sheet, row, column in items:
                xml = z.read(sheet).decode('utf-8')
                replacements[sheet] = replace_cell_value(xml, row, column, FROM_CELL, TO_CELL)
        backup = rewrite_zip(path, replacements)
        print('[done] %s（备份 %s）' % (os.path.basename(path), backup))


if __name__ == '__main__':
    main(sys.argv[1:])
