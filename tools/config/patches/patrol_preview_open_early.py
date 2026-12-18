# -*- coding: utf-8 -*-
"""巡逻宝箱 1-1 的预告提前到「进入游戏即披露」（2026-12-14 第 212 批）。

用户：*「巡逻宝箱1001进入游戏内就展示预告（只是锁着的状态），和关卡1-1同时展示，
持续播放救救我的气泡，但是需要等待解锁后才能点击出弹窗」*

## 改什么

`PVP-关卡.xlsx` · 地块预告表里 1-1 组那 5 行（`previewId 8/9/10/11/14` → 226/246/247/267/287）
的 `requirePreviewId` 从 `1`（通关 10001 后）改成 **`0`（不填前置 = 进入游戏直接展示）**，
与 `previewId 1`（关卡 1-1 整关披露，本来就是 0）同拍。

| 行 | previewId | target |
| :-- | :-- | :-- |
| 11 | 8 | 226 |
| 12 | 9 | 246 |
| 13 | 10 | 247 |
| 14 | 11 | 267（承载格） |
| 17 | 14 | 287 |

行为侧**一行代码都不用改**（现有链路全部已经吃 `previewCells`）：

- 披露：`territoryPreviewRuleCells` 里 `requireId === 0` ⇒ 直接收；
- 揭示：`territoryRevealedCells` 把 `previewCells` 无条件并入 ⇒ 云底下的这 5 格开局即揭开；
- 模型：`territoryPatrolChestPreview`（`patrolChest` ∧ 有 `patrolId` ∧ 在 `previewCells`）⇒
  267 开局立真模型（灰地 + 锁 + 价格），兄弟格没有 `buildingId` 仍是锁态地皮；
- 气泡：`buildTerritoryChestRescueBubbles` 判据 ② `revealedCells` ✓（上面并入）+ ③ 已披露 ✓
  ⇒ 开局就常驻「救救我！」；④ 未通关 ⇒ 一直喊；
- 锁态点击：`selectSite` 的 `patrolChest` 分支 —— 未解锁只走 `handleUnlockOnly`（`canAffordUnlock`
  校验前置/银币，不弹面板），解锁后再点才 `detailSite = site` 弹宝箱面板。

## 源表手术（zip 级，不 `wb.save()`）

- `C11/C12/C13/C14/C17` 的 `D` 列（前置预告 id）是纯数字格 ⇒ 只换 `<v>`，样式 `s="6"` 不动；
- 备注列 `F`（共享串 `2703..2707`，上一批新增、只被这 5 格引用）⇒ 直接换 `<si><t>` 文本。

用法：

    python tools/config/patches/patrol_preview_open_early.py --check
    python tools/config/patches/patrol_preview_open_early.py --apply

改完源表再跑导表：`python tools/config/patches/sync_patrol_preview_json.py`（落 `json/client` 与
`assets/remoteRef` 两份产物；本工程 `npm run config:export` 有既有错、且会整簿重导别人的在途改动）。

⚠️ 幂等：读到 5 个 `requirePreviewId` 都已经是 `0` 就跳过。
"""

import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))
XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
SHEET = 'xl/worksheets/sheet9.xml'
SST = 'xl/sharedStrings.xml'

# (行, previewId, 旧备注, 新备注)
ROWS = [
    (11, 8,
     '第1章巡逻宝箱1-1（1/5）：通关 10001 后预告，未解锁',
     '第1章巡逻宝箱1-1（1/5）：进入游戏即预告（与 1-1 同时），锁着'),
    (12, 9,
     '第1章巡逻宝箱1-1（2/5）：通关 10001 后预告，未解锁',
     '第1章巡逻宝箱1-1（2/5）：进入游戏即预告（与 1-1 同时），锁着'),
    (13, 10,
     '第1章巡逻宝箱1-1（3/5）：通关 10001 后预告，未解锁',
     '第1章巡逻宝箱1-1（3/5）：进入游戏即预告（与 1-1 同时），锁着'),
    (14, 11,
     '第1章巡逻宝箱1-1（4/5 承载格）：通关 10001 后预告，锁 + 宝箱 + 进度',
     '第1章巡逻宝箱1-1（4/5 承载格）：进入游戏即预告（与 1-1 同时），锁 + 宝箱 + 进度'),
    (17, 14,
     '第1章巡逻宝箱1-1（5/5）：通关 10001 后预告，未解锁',
     '第1章巡逻宝箱1-1（5/5）：进入游戏即预告（与 1-1 同时），锁着'),
]

OLD_REQUIRE = 1
NEW_REQUIRE = 0


def read_require(xml, row):
    body = re.search(r'<row r="%d"[^>]*>(.*?)</row>' % row, xml, re.S)
    if not body:
        raise SystemExit('找不到第 %d 行' % row)
    cell = re.search(r'<c r="D%d"[^>]*>\s*<v>(-?\d+)</v>' % row, body.group(1))
    if not cell:
        raise SystemExit('D%d 不是数字格' % row)
    return int(cell.group(1))


def set_require(xml, row, value):
    pattern = re.compile(r'(<c r="D%d"[^>]*>\s*<v>)\d+(</v>)' % row)
    replaced, count = pattern.subn(r'\g<1>%d\g<2>' % value, xml, count=1)
    if count != 1:
        raise SystemExit('替换 D%d 失败' % row)
    return replaced


def rewrite_zip(path, replacements):
    backup = os.path.join(os.environ.get('TEMP', '.'), 'patrol-preview-early-' + os.path.basename(path))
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

    with zipfile.ZipFile(XLSX) as z:
        sheet = z.read(SHEET).decode('utf-8')
        sst = z.read(SST).decode('utf-8')

    current = [read_require(sheet, row) for row, _pid, _old, _new in ROWS]
    if all(value == NEW_REQUIRE for value in current):
        print('[skip] 5 行 requirePreviewId 已经是 %d' % NEW_REQUIRE)
        return
    for (row, preview_id, _old, _new), value in zip(ROWS, current):
        if value not in (OLD_REQUIRE, NEW_REQUIRE):
            raise SystemExit('D%d（previewId %d）现在是 %d，既不是 %d 也不是 %d —— 先人工核对'
                             % (row, preview_id, value, OLD_REQUIRE, NEW_REQUIRE))
        print('[plan] D%d（previewId %d）：%d → %d' % (row, preview_id, value, NEW_REQUIRE))

    if not apply:
        return

    for row, _preview_id, _old, _new in ROWS:
        if read_require(sheet, row) == OLD_REQUIRE:
            sheet = set_require(sheet, row, NEW_REQUIRE)

    for _row, preview_id, old_note, new_note in ROWS:
        old_si = '<si><t>%s</t></si>' % old_note
        new_si = '<si><t>%s</t></si>' % new_note
        if old_si not in sst:
            if new_si in sst:
                continue
            raise SystemExit('sharedStrings 找不到 previewId %d 的旧备注' % preview_id)
        sst = sst.replace(old_si, new_si, 1)

    backup = rewrite_zip(XLSX, {SHEET: sheet, SST: sst})
    print('[done] %s（备份 %s）' % (os.path.basename(XLSX), backup))


if __name__ == '__main__':
    main(sys.argv[1:])
