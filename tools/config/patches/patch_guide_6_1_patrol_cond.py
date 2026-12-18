# -*- coding: utf-8 -*-
"""把 `6-1 前往救援` 的完成判据从 `battleStarted` 换成 `patrolChestWon`（2026-12-14 第 223 批）。

背景（用户）：「巡逻宝箱的引导要检测下关卡 1-1 是否胜利通过，没有胜利通过点击后可以继续去打 1-1，
直到 1-1 胜利通过才重新触发巡逻宝箱 1001 的强制引导」。

`battleStarted` 太粗：`TerritoryIntent.Battle` 是**所有**开战（1-1 关卡、巡逻宝箱、异步据点）都走，
玩家回头去打 1-1 的那一拍就把 `6-1` 判过了 ⇒ 主链直接进 `8-2` 播 `D20「解救完成」`，巡逻宝箱根本
没打。新判据 `patrolChestWon` 只在「巡逻宝箱那一场胜利结算」时上报
（`TerritoryModel.applyStoredBattleResult` 的 Victory 分支、且这一格 `type=patrolChest`）。

只改一格：`新手引导步骤` 表 `6-1` 行的 I 列（完成判定）。幂等：已经是目标值就 `[skip]`。
改完必须跑 `export_guide_step.py`，三份 JSON 由它统一重导。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_guide_dialog_ids import Book, STEP_SHEET, XLSX  # noqa: E402

FIRST_DATA_ROW = 7
COL_STEP = 'B'
COL_COND = 'I'

STEP_ID = '6-1'
COND_FROM = 'battleStarted'
COND_TO = 'patrolChestWon'


def find_row(cells, step_id):
    for row_no in range(FIRST_DATA_ROW, FIRST_DATA_ROW + 200):
        if (cells.get((COL_STEP, row_no)) or '').strip() == step_id:
            return row_no
        if not (cells.get((COL_STEP, row_no)) or '').strip():
            break
    return None


def main():
    book = Book(XLSX)
    cells = book.cells(STEP_SHEET)
    row_no = find_row(cells, STEP_ID)
    if row_no is None:
        raise SystemExit('找不到步骤 %s 那一行' % STEP_ID)
    current = (cells.get((COL_COND, row_no)) or '').strip()
    if current == COND_TO:
        print('[skip] 6-1 完成判定已是 %s（第 %d 行 I 列）' % (COND_TO, row_no))
        return
    if current != COND_FROM:
        raise SystemExit('6-1 完成判定当前是 %r（不是预期的 %r），请人工确认后再改' % (current, COND_FROM))
    book.write(STEP_SHEET, {(COL_COND, row_no): COND_TO})
    book.flush()
    print('[ok] %s%d: %r -> %r' % (COL_COND, row_no, current, COND_TO))


if __name__ == '__main__':
    main()
