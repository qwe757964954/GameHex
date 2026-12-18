# -*- coding: utf-8 -*-
"""把 1-1 相关的引导步改成**弱引导**（`maskType = none`）：`4-1` / `4-2` / `6-1`。

用户 2026-12-16：
  ① 首次挑战 1-1 失败 → 升级卡牌引导结束回领地 → 再次点 1-1 时，引导光圈不消失、
     点不到「开始战斗」：整个 1-1 的引导都要改成「点击后光圈和手指就消失的弱引导」；
  ② 点「开始战斗」后在云层过渡加载期间光圈 / 手指还在播，同样要点击即消失。

三步都是「点一下就推进 / 去点焦点里的控件」的步，不再压暗、不再铺遮罩挡点击：
  · `4-1` 点 1-1 关卡格（`Map/Level_10001`）：`full` → `none`；
  · `4-2` 点关卡面板「开始战斗」（`LevelList/Item_10001`）：`hole` → `none`；
  · `6-1` 前往救援（`Map/Chest_Rescue`；1-1 未通过时回退指到 1-1 格）：`hole` → `none`。

只改 `新手引导步骤` 页的 `maskType`（E 列）三格，zip 级手术（`sync_guide_dialog_ids.Book`）；
改完必须跑 `tools/config/patches/export_guide_step.py` 同步 remoteRef / client / sever 三份 JSON。

幂等：已经是 `none` 时打印 `[skip]` 且不写盘。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_guide_dialog_ids import Book, STEP_SHEET, XLSX  # noqa: E402

# 目标步 ⇒ 新的遮罩形态。
TARGETS = {
    '4-1': 'none',
    '4-2': 'none',
    '6-1': 'none',
}

FIRST_DATA_ROW = 7


def main():
    book = Book(XLSX)
    cells = book.cells(STEP_SHEET)
    edits = {}
    found = set()
    for row_no in range(FIRST_DATA_ROW, FIRST_DATA_ROW + 200):
        step_id = (cells.get(('B', row_no)) or '').strip()
        if not step_id:
            break
        wanted = TARGETS.get(step_id)
        if not wanted:
            continue
        found.add(step_id)
        current = (cells.get(('E', row_no)) or '').strip()
        if current == wanted:
            print('[skip] %s 的 maskType 已经是 %s' % (step_id, wanted))
            continue
        edits[('E', row_no)] = wanted
        print('[ok] %s 的 maskType：%s → %s' % (step_id, current or '（空）', wanted))

    missing = [step for step in TARGETS if step not in found]
    if missing:
        raise SystemExit('源表里找不到步骤行：%s' % '、'.join(missing))

    if not edits:
        print('[skip] 源表已经是目标遮罩，无需改动')
        return
    book.write(STEP_SHEET, edits)
    book.flush()
    print('[ok] 已写盘 %s；接着跑 export_guide_step.py 同步 JSON' % os.path.basename(XLSX))


if __name__ == '__main__':
    main()
