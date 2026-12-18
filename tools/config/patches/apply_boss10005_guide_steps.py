# -*- coding: utf-8 -*-
"""10005 首领战「战前 / 战后」两段旁支引导：步骤 `12-1` / `13-1` + 台词组 `D26` / `D27`。

用户 2026-12-17：
「进入第10005战斗前触发引导对话
豌豆游侠讲话【终于来打这个大家伙了】
冒险家回答1：手拿把捏，出战
冒险家回答2：上吧，小豌豆，决定就是你了
豌豆游侠 对回答1的回应：等等我，一起
豌豆游侠 对回答2的回应：呵呵呵
10005胜利通过后返回领地弹出
豌豆游侠讲话【没想到我们已经这么强了，轻轻松松就解决了他】
对话引导强制弹出，不设遮罩，点击就关闭
同步相关的配置源表」

## 步骤表（`event / nextStep=end`，排在主链 8-2 与 11-x 之后）

| 步 | 触发 | 掩码 | 焦点 | 台词 | 完成判据 | 说明 |
|---|---|---|---|---|---|---|
| 12-1 | event | none | （空） | D26 | click | 进入 10005 战斗前（`TerritoryController` 门控先播对话，播完重放开战意图） |
| 13-1 | event | none | （空） | D27 | click | 10005 胜利返回领地后（`TerritoryModel.applyStoredBattleResult` 点名请求） |

「对话引导强制弹出，不设遮罩，点击就关闭」= `maskType=none` + `requireAction=click` +
`completeCond=click` + `skipAble=0`（与 `2-3` / `4-4` 的弱引导弹窗同一口径，点击推进 / 收层）。

## 台词表

- `D26`（5 句，`2601~2605`）：1 句豌豆游侠 + 2 个冒险家选项（`a` → `2604`、`b` → `2605`）+
  2 句反馈，排版同 `D18` / `D19`；
- `D27`（1 句，`2701`）：豌豆游侠战后独白；
- 追加在台词页最后一行（第 54 行）之后；H4 提示 `D01~D25` → `D01~D27`。

幂等：行/格已是目标值时 `[skip]`；只改了一半（例如只有 `12-1` 没有 `13-1`）时退出让人工确认。
"""

import html
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sync_guide_dialog_ids import Book, XLSX, STEP_SHEET, DIALOG_SHEET  # noqa: E402

# 追加行：guideId / stepId / flowName / trigger / mask / focus / action / dialog / cond / skipAble / reward / next
NEW_STEPS = [
    [1, '12-1', '首领战前', 'event', 'none', '', 'click', 'D26', 'click', 0, '', 'end'],
    [1, '13-1', '首领战后', 'event', 'none', '', 'click', 'D27', 'click', 0, '', 'end'],
]

D26_LINE1 = '终于来打这个大家伙了'
D26_OPTION_A = '手拿把捏，出战'
D26_OPTION_B = '上吧，小豌豆，决定就是你了'
D26_REPLY_A = '等等我，一起'
D26_REPLY_B = '呵呵呵'
D27_TEXT = '没想到我们已经这么强了，轻轻松松就解决了他'

# 台词行：id / 组 / 序 / 说话人 / 正文 / 焦点控件 / 选项键 / 回复ID
NEW_LINES = [
    [2601, 'D26', 1, '豌豆游侠', D26_LINE1, '', '', 0],
    [2602, 'D26', 2, '冒险家', D26_OPTION_A, '', 'a', 2604],
    [2603, 'D26', 3, '冒险家', D26_OPTION_B, '', 'b', 2605],
    [2604, 'D26', 4, '豌豆游侠', D26_REPLY_A, '', '', 0],
    [2605, 'D26', 5, '豌豆游侠', D26_REPLY_B, '', '', 0],
    [2701, 'D27', 1, '豌豆游侠', D27_TEXT, '', '', 0],
]

H4_FROM = '台词组 D01~D25（D04/D13/D14/D15 已删，编号留洞不重排）'
H4_TEXT = '台词组 D01~D27（D04/D13/D14/D15 已删，编号留洞不重排）'

DIMENSION_RE = re.compile(r'<dimension ref="([^"]+)"/>')


def col_letter(index):
    return chr(ord('A') + index)


def cell(ref, value, style):
    if isinstance(value, int):
        return '<c r="%s" s="%s"><v>%d</v></c>' % (ref, style, value)
    if value == '':
        return ''
    return '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, style, html.escape(value))


def build_row(number, values, styles):
    cells = ''.join(cell('%s%d' % (col_letter(index), number), value, styles[index])
                    for index, value in enumerate(values))
    return '<row r="%d" spans="1:%d">%s</row>' % (number, len(values), cells)


def append_rows(xml, start_row, rows, styles):
    chunks = [build_row(start_row + offset, values, styles) for offset, values in enumerate(rows)]
    return xml.replace('</sheetData>', ''.join(chunks) + '</sheetData>', 1), start_row + len(rows) - 1


def set_dimension(xml, last_row, last_col):
    return DIMENSION_RE.sub('<dimension ref="A1:%s%d"/>' % (last_col, last_row), xml, count=1)


def main():
    book = Book(XLSX)
    steps = book.cells(STEP_SHEET)
    dialogs = book.cells(DIALOG_SHEET)
    changed = False

    # ---- 步骤表：追加 12-1 / 13-1 ----
    step_ids = {steps.get(('B', row), '') for (column, row) in steps if column == 'B'}
    new_step_ids = [str(row[1]) for row in NEW_STEPS]
    present = [step_id for step_id in new_step_ids if step_id in step_ids]
    if len(present) == len(new_step_ids):
        print('[skip] 步骤页已有 %s' % ' / '.join(new_step_ids))
    elif present:
        raise SystemExit('步骤页只存在 %s 其中一部分，先人工确认再跑' % ' / '.join(present))
    else:
        last_step_row = max(row for (_, row) in steps)
        xml, last_row = append_rows(book.sheets[STEP_SHEET], last_step_row + 1, NEW_STEPS, ['2'] + ['3'] * 11)
        book.sheets[STEP_SHEET] = set_dimension(xml, last_row, 'L')
        print('[ok] 步骤页追加 %s（第 %d~%d 行）' % (' / '.join(new_step_ids), last_step_row + 1, last_row))
        changed = True

    # ---- 台词表：追加 D26 / D27 ----
    have_ids = {dialogs.get(('A', row), '') for (_, row) in dialogs}
    new_line_ids = [str(line[0]) for line in NEW_LINES]
    present = [line_id for line_id in new_line_ids if line_id in have_ids]
    if len(present) == len(new_line_ids):
        print('[skip] 台词页已有 %s' % ' / '.join(new_line_ids))
    elif present:
        raise SystemExit('台词页只存在 %s 其中一部分，先人工确认再跑' % ' / '.join(present))
    else:
        # 第 54 行（D25）之后可能还留着空行（第 47~51 行孤格），追加在其后由 openpyxl 跳过空行无碍
        last_dialog_row = max(max(row for (_, row) in dialogs), 54)
        xml, last_row = append_rows(book.sheets[DIALOG_SHEET], last_dialog_row + 1, NEW_LINES, ['2'] * 8)
        book.sheets[DIALOG_SHEET] = set_dimension(xml, last_row, 'H')
        print('[ok] 台词页追加 D26~D27（第 %d~%d 行）' % (last_dialog_row + 1, last_row))
        changed = True

    # ---- H4 提示 ----
    current_h4 = steps.get(('H', 4), '')
    if current_h4 == H4_TEXT:
        print('[skip] H4 提示已是 D01~D27')
    elif current_h4 == H4_FROM:
        book.sheets[STEP_SHEET] = book._rewrite(book.sheets[STEP_SHEET], 'H4', H4_TEXT)
        print('[ok] H4 提示：%s → %s' % (H4_FROM, H4_TEXT))
        changed = True
    else:
        raise SystemExit('H4 提示未预料：%r' % current_h4)

    if changed:
        book.flush()
        print('[ok] 已写 %s（备份在 %%TEMP%%/guide_step_backup）' % os.path.basename(XLSX))
    else:
        print('[skip] 源表已是 10005 引导的目标状态')
    print('下一步：python tools/config/patches/export_guide_step.py && python tools/config/patches/apply_guide_dialog_from_xlsx.py')


if __name__ == '__main__':
    main()
