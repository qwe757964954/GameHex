# -*- coding: utf-8 -*-
"""把「卡牌升级」两步（`5-2` / `5-3`）改成**强制引导**：`maskType = holeLock`。

用户 2026-12-09：「卡牌升级 引导要做成强制引导，只能点击光圈内的卡牌去升级，不能点击其他
界面，点击对话框也不会继续别的对话」。

`holeLock` 与 `hole` 视觉完全一致（压暗 / 挖孔 / 光圈 / 手指），差别只有两条：
  ① 对话条自己也不吃点击（点它不推进、不收层）；
  ② 8s 空闲不自动收（那句台词就是「去点它」的指令）。
孔外照样由四块遮罩挡住 —— 也就是说整层只认孔里那个控件。

只改 `新手引导步骤` 页的 `maskType`（E 列）两格，zip 级手术只替换单元格 XML
（见 `sync_guide_dialog_ids.Book` 顶部说明：openpyxl 会把整表按 16384 列重写）。
改完必须跑 `export_guide_step.py` 把两份 JSON 重新导出。

幂等：已经是 `holeLock` 时打印 `[skip]` 且不写盘。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_guide_dialog_ids import Book, STEP_SHEET, XLSX  # noqa: E402

# 目标步 ⇒ 新的遮罩形态。
TARGETS = {
    '5-2': 'holeLock',
    '5-3': 'holeLock',
}

FIRST_DATA_ROW = 7


def main():
    book = Book(XLSX)
    cells = book.cells(STEP_SHEET)
    edits = {}
    for row_no in range(FIRST_DATA_ROW, FIRST_DATA_ROW + 200):
        step_id = (cells.get(('B', row_no)) or '').strip()
        if not step_id:
            break
        wanted = TARGETS.get(step_id)
        if not wanted:
            continue
        current = (cells.get(('E', row_no)) or '').strip()
        if current == wanted:
            continue
        edits[('E', row_no)] = wanted
        print('[ok] %s 的 maskType：%s → %s' % (step_id, current or '（空）', wanted))

    if not edits:
        print('[skip] 源表已经是 holeLock，无需改动')
        return
    book.write(STEP_SHEET, edits)
    book.flush()
    print('[ok] 已写盘 %s' % os.path.basename(XLSX))


if __name__ == '__main__':
    main()
