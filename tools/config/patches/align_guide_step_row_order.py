# -*- coding: utf-8 -*-
"""把 `X-新手引导.xlsx / 新手引导步骤` 的行序对齐成「主链连续 + 旁支最后」。

`GuideProgress.assertChainCloses` 要求：主链步骤在表里的行序必须与 `nextStep` 链一致，
且所有 `event` 旁支步必须排在主链最后一步之后（旧档恢复/热更前缀都靠行序判断）。
2026-12-22 下午策划把新版 `PVP-新手引导` 表覆盖进源表后，`8-1`（event）排到了 `8-2`
（主链尾步）前面，导出的 `guideStep` 会让运行时构造直接抛错 —— 这里只做行序对齐：
主链按 `firstLogin → nextStep` 链序排在前面，旁支步保持原相对顺序排在其后；内容不改。

幂等：行序已合法时打印 `[skip]`。改完必须跑 `export_guide_step.py` 重导三份 JSON。

用法：
    python tools/config/patches/align_guide_step_row_order.py [--dry-run]
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sync_guide_dialog_ids import Book, STEP_SHEET, XLSX  # noqa: E402

FIRST_DATA_ROW = 7
COLUMNS = 'ABCDEFGHIJKL'
FIELDS = ('guideId', 'stepId', 'flowName', 'triggerType', 'maskType', 'focusNode',
          'requireAction', 'dialogId', 'completeCond', 'skipAble', 'rewardJson', 'nextStep')
INT_FIELDS = ('guideId', 'skipAble')


def read_rows(cells):
    rows = []
    for row_no in range(FIRST_DATA_ROW, FIRST_DATA_ROW + 200):
        step_id = (cells.get(('B', row_no)) or '').strip()
        if not step_id:
            break
        rows.append({'row': row_no, 'values': {field: cells.get((column, row_no), '')
                                              for column, field in zip(COLUMNS, FIELDS)}})
    return rows


def aligned_rows(rows):
    by_id = {row['values']['stepId'].strip(): row for row in rows}
    main = [row for row in rows if row['values']['triggerType'].strip() != 'event']
    events = [row for row in rows if row['values']['triggerType'].strip() == 'event']
    entries = [row for row in main if row['values']['triggerType'].strip() == 'firstLogin']
    if len(entries) != 1:
        raise SystemExit('firstLogin 入口不是 1 个（实际 %d 个），请人工确认' % len(entries))
    chain = []
    visited = set()
    cursor = entries[0]['values']['stepId'].strip()
    while cursor and cursor != 'end':
        if cursor in visited:
            raise SystemExit('nextStep 链上有环：%s' % cursor)
        if cursor not in by_id:
            raise SystemExit('nextStep 指向不存在的步骤：%s' % cursor)
        visited.add(cursor)
        chain.append(by_id[cursor])
        cursor = by_id[cursor]['values']['nextStep'].strip()
    if len(chain) != len(main):
        missing = sorted({r['values']['stepId'].strip() for r in main} - visited)
        raise SystemExit('有主链步骤不在 nextStep 链上：%s' % ' / '.join(missing))
    return chain + events


def main():
    dry_run = '--dry-run' in sys.argv
    book = Book(XLSX)
    rows = read_rows(book.cells(STEP_SHEET))
    target = aligned_rows(rows)
    changed = [i for i, (old, new) in enumerate(zip(rows, target)) if old is not new]
    if not changed:
        print('[skip] 步骤页行序已合法（%d 步）' % len(rows))
        return
    print('行序需对齐：%s -> %s' % (
        ', '.join(row['values']['stepId'].strip() for row in rows),
        ', '.join(row['values']['stepId'].strip() for row in target)))
    if dry_run:
        print('[dry-run] 将重写步骤页第 %d~%d 行的行序' % (
            FIRST_DATA_ROW, FIRST_DATA_ROW + len(rows) - 1))
        return
    edits = {}
    for index, (old, new) in enumerate(zip(rows, target)):
        if old is new:
            continue
        row_no = FIRST_DATA_ROW + index
        for column, field in zip(COLUMNS, FIELDS):
            value = new['values'][field]
            if old['values'][field] == value:
                continue
            edits[(column, row_no)] = int(value or 0) if field in INT_FIELDS else value
    book.write(STEP_SHEET, edits)
    book.flush()
    print('[ok] 已对齐步骤页行序（%d 行）' % len(rows))
    print('下一步：python tools/config/patches/export_guide_step.py')


if __name__ == '__main__':
    main()
