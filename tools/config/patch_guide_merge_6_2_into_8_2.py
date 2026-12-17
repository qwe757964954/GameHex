# -*- coding: utf-8 -*-
"""把「拯救完成」并进 `8-2`：主链尾巴从 `6-2` 收到 `8-2` 上（用户 2026-12-14 拍板）。

背景：`6-2` 与 `8-2` 是同一件事的两份配置 —— 都发 `10010×30`、都在救出艾莉丝之后。
用户直接删了 `6-2` 那一行，但 `6-1.nextStep` 还写着 `6-2`，表当场断链
（`GuideProgress` 构造会抛「nextStep 指向不存在的步骤」，整条引导不播）。

本脚本按用户选定的落法（B：把 `8-2` 升成主链尾巴）改三件事：
  ① `6-1` 的「下一步」（L 列）：`6-2` → `8-2`；
  ② `8-2` 的「触发方式」（D 列）：`event` → `prevDone` —— 它不再是点名播放的旁支；
  ③ 行序：`8-2` 挪到 `8-1` 之前。`GuideProgress.assertChainCloses` 要求

     · 所有 `event` 旁支必须排在**主链最后一步之后**（`remoteCursorToData` 拿行前缀当
       「已完成前缀」，旁支插在中间会被算成已完成，服务端游标错位）；
     · 主链行序必须与 `nextStep` 链一致。

     `8-2` 成为主链尾巴后，`8-1`（仍是 `event`，点巡逻宝箱面板播 `D19`）就得排到它后面。

`8-2` 的 `completeCond` 保持 `click`：`6-1` 的完成判据是 `battleStarted`，打完回城时这一拍
`8-2` 已经是当前步，`maskType=full` 的战斗内会被 `renderState` 按 phase 收掉，回城再上屏；
若写成 `backToMap` 就会在回城那一拍立刻完成、`D20` 三句根本没机会播。

幂等：已经是目标形态时打印 `[skip]` 且不写盘。

改完必须跑 `export_guide_step.py`，三份 JSON 由它统一重导。
"""

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_guide_dialog_ids import Book, STEP_SHEET, XLSX  # noqa: E402

FIRST_DATA_ROW = 7
COLUMNS = 'ABCDEFGHIJKL'
# A 列 `guideId` / J 列 `skipAble` 是整数列：写成字符串会让整列变文本。
INT_COLUMNS = ('A', 'J')

TAIL_FROM = '6-1'
TAIL_TO = '8-2'
SIDE = '8-1'


def find_row(cells, step_id):
    for row_no in range(FIRST_DATA_ROW, FIRST_DATA_ROW + 200):
        if (cells.get(('B', row_no)) or '').strip() == step_id:
            return row_no
        if not (cells.get(('B', row_no)) or '').strip():
            break
    return None


def read_row(cells, row_no):
    row = {}
    for column in COLUMNS:
        row[column] = (cells.get((column, row_no)) or '').strip()
    return row


def cell_exists(xml, ref):
    """源表里空单元格整格缺失（`<c>` 都没有），`Book.write` 遇到会直接退出。"""
    return re.search(r'<c r="%s"' % ref, xml) is not None


def ensure_cell(book, member, ref):
    """给缺失的格补一个空 `<c>`，按列序插进该行 —— 搬行会把「原来没有的列」带过去。"""
    xml = book.sheets[member]
    if cell_exists(xml, ref):
        return
    col, row = re.match(r'([A-Z]+)(\d+)', ref).groups()
    row_match = re.search(r'<row r="%s"[^>]*>(.*?)</row>' % row, xml, re.S)
    if not row_match:
        raise SystemExit('第 %s 行整行缺失，无法补 %s' % (row, ref))
    body = row_match.group(1)
    insert_at = None
    for match in re.finditer(r'<c r="([A-Z]+)%s"' % row, body):
        if match.group(1) > col:
            insert_at = match.start()
            break
    new_body = (body + '<c r="%s"/>' % ref) if insert_at is None \
        else (body[:insert_at] + '<c r="%s"/>' % ref + body[insert_at:])
    book.sheets[member] = xml[:row_match.start(1)] + new_body + xml[row_match.end(1):]


def main():
    book = Book(XLSX)
    cells = book.cells(STEP_SHEET)

    tail_row = find_row(cells, TAIL_FROM)
    side_row = find_row(cells, SIDE)
    merged_row = find_row(cells, TAIL_TO)
    if not tail_row or not side_row or not merged_row:
        raise SystemExit('源表缺行：%s=%s / %s=%s / %s=%s'
                         % (TAIL_FROM, tail_row, SIDE, side_row, TAIL_TO, merged_row))
    if find_row(cells, '6-2'):
        raise SystemExit('源表仍存在 6-2 行，先确认要删的是哪一条')

    tail = read_row(cells, tail_row)
    side = read_row(cells, side_row)
    merged = read_row(cells, merged_row)

    # 行序已是「8-2 在 8-1 之前」时不必搬行。
    need_swap = merged_row > side_row
    need_type = merged['D'] != 'prevDone'
    need_tail = tail['L'] != TAIL_TO

    if not need_tail and not need_type and not need_swap:
        print('[skip] 源表已是目标形态（6-1 → 8-2，8-2 为 prevDone 且排在 8-1 之前）')
        return

    edits = {}
    # ① 单格修改先落，再整体搬行 —— 搬行按「目标行内容」整行写，顺序反了会把改掉的 D 列换回去。
    if need_tail:
        edits[('L', tail_row)] = TAIL_TO
    if need_swap:
        merged_new = dict(merged)
        merged_new['D'] = 'prevDone'
        for column in COLUMNS:
            value = merged_new[column]
            edits[(column, tail_row + 1)] = int(value) if column in INT_COLUMNS and value else value
        for column in COLUMNS:
            value = side[column]
            edits[(column, tail_row + 2)] = int(value) if column in INT_COLUMNS and value else value
    elif need_type:
        edits[('D', merged_row)] = 'prevDone'

    for ref in sorted(list(edits), key=lambda item: (item[1], item[0])):
        if edits[ref] == '' and not cell_exists(book.sheets[STEP_SHEET], '%s%d' % ref):
            print('[ok] %s%d 本来就是空格（整格缺失），跳过' % (ref[0], ref[1]))
            del edits[ref]
            continue
        print('[ok] %s%d = %r' % (ref[0], ref[1], edits[ref]))
    for ref in edits:
        if edits[ref] != '':
            ensure_cell(book, STEP_SHEET, '%s%d' % ref)
    book.write(STEP_SHEET, edits)
    book.flush()
    print('[ok] 已写盘 %s' % os.path.basename(XLSX))


if __name__ == '__main__':
    main()
