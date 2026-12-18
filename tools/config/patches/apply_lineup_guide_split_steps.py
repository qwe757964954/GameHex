# -*- coding: utf-8 -*-
"""把「解锁分裂菇 + 上阵」拆成两段引导：`11-1` 改字段 + 追加 `11-2~11-5` + 台词组 `D22~D25`。

用户 2026-12-16（附两张截图：卡牌详情「解锁」按钮 / 卡牌详情返回按钮）：
「将解锁分裂菇和上阵拆成两部分的引导
1. 进入到卡牌界面只有【分裂菇】卡牌挖孔高亮伴随手指动画，豌豆游侠讲话【点击分裂菇卡牌】，
   进入卡牌详情界面后，【解锁】按钮挖孔高亮伴随手指动画，关闭新英雄解锁界面后，点击返回按钮挖孔高亮
   （点击英雄 icon 进入卡片界面后，整套流程都是强制引导）
2. 回到卡牌界面 队伍编辑按钮挖孔高亮伴随手指点击动画，豌豆游侠讲话【点击队伍编辑按钮】
   （打开队伍编辑弹窗以前都是强制引导）打开弹窗以后变成弱引导，
   豌豆游侠讲话【点击下阵绿品卡牌，再点击新卡牌即可上阵】」

## 步骤表（全部 `event / nextStep=end`，排在主链 8-2 之后）

| 步 | 掩码 | 焦点 | 台词 | 完成判据 | 说明 |
|---|---|---|---|---|---|
| 11-1 | holeLock | CardList/Card_68014 | D21 | cardSelected:68014 | 领地图指底栏「英雄」，切到卡牌页后只亮分裂菇卡 |
| 11-2 | holeLock | CardDetail/BtnUpgrade | D22 | cardLevelUp:68014 | 详情页「解锁」按钮 |
| 11-3 | holeLock | CardDetail/Back | D23 | cardDetailBackTapped:68014 | 关掉新英雄解锁页后，详情页返回按钮 |
| 11-4 | holeLock | CardLineup/TeamEdit | D24 | teamEditTapped | 回卡牌页点「队伍编辑」（原来 11-1 的焦点） |
| 11-5 | none | （空） | D25 | lineupCardDeployed | 布阵弹窗打开后的弱引导：下阵绿品卡再点新卡上阵 |

## 台词表

- `D21` 由两句收成一句（`holeLock` 对话条不吃点击、不翻句，两句里第二句永远念不到）；
- 第 46 行（原 `2102 / D21`）改写成 `2201 / D22`，再追加 `2301 / D23`、`2401 / D24`、`2501 / D25`；
- H4 提示 `D01~D21` → `D01~D25`。

幂等：行/格已是目标值时 `[skip]`；只改了一半（例如只有 `11-2` 没有 `11-3`）时退出让人工确认。
"""

import html
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sync_guide_dialog_ids import Book, XLSX, STEP_SHEET, DIALOG_SHEET  # noqa: E402

# 步骤表第 27 行（11-1）改这几个格：流程名 / 遮罩 / 焦点 / 完成判据
STEP_11_1_ROW = 27
STEP_11_1_EDITS = {
    'C': '解锁分裂菇',
    'E': 'holeLock',
    'F': 'CardList/Card_68014',
    'I': 'cardSelected:68014',
}

# 追加行：guideId / stepId / flowName / trigger / mask / focus / action / dialog / cond / skipAble / reward / next
NEW_STEPS = [
    [1, '11-2', '解锁分裂菇', 'event', 'holeLock', 'CardDetail/BtnUpgrade', 'click', 'D22', 'cardLevelUp:68014', 0, '', 'end'],
    [1, '11-3', '解锁分裂菇', 'event', 'holeLock', 'CardDetail/Back', 'click', 'D23', 'cardDetailBackTapped:68014', 0, '', 'end'],
    [1, '11-4', '更换阵容', 'event', 'holeLock', 'CardLineup/TeamEdit', 'click', 'D24', 'teamEditTapped', 0, '', 'end'],
    [1, '11-5', '更换阵容', 'event', 'none', '', 'click', 'D25', 'lineupCardDeployed', 0, '', 'end'],
]

D21_TEXT = '分裂菇入伙啦！点底栏「英雄」，点击分裂菇卡牌。'
D22_TEXT = '点击「解锁」，让分裂菇加入队伍。'
D23_TEXT = '点击返回按钮，回到卡牌界面。'
D24_TEXT = '点击「队伍编辑」按钮，调整上阵阵容。'
D25_TEXT = '点击下阵绿品卡牌，再点击新卡牌即可上阵。'

# 台词行：id / 组 / 序 / 说话人 / 正文（F/G 留空，H = replyId 0）
ROW_46_REWRITE = [2201, 'D22', 1, '豌豆游侠', D22_TEXT, '', '', 0]
NEW_LINES = [
    [2301, 'D23', 1, '豌豆游侠', D23_TEXT, '', '', 0],
    [2401, 'D24', 1, '豌豆游侠', D24_TEXT, '', '', 0],
    [2501, 'D25', 1, '豌豆游侠', D25_TEXT, '', '', 0],
]

H4_FROM = '台词组 D01~D21（D04/D13/D14/D15 已删，编号留洞不重排）'
H4_TEXT = '台词组 D01~D25（D04/D13/D14/D15 已删，编号留洞不重排）'

DIMENSION_RE = re.compile(r'<dimension ref="([^"]+)"/>')
DLG_ROW_RE = re.compile(r'<row r="%d"[^>]*?(?:/>|>.*?</row>)' % 46, re.S)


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


def cell_text(cells, column, row):
    return cells.get((column, row), None)


def main():
    book = Book(XLSX)
    steps = book.cells(STEP_SHEET)
    dialogs = book.cells(DIALOG_SHEET)
    changed = False

    # ---- 步骤表：11-1 改字段 ----
    if steps.get(('B', STEP_11_1_ROW)) != '11-1':
        raise SystemExit('步骤页第 %d 行不是 11-1（%r）' % (STEP_11_1_ROW, steps.get(('B', STEP_11_1_ROW))))
    edits = {key: value for key, value in STEP_11_1_EDITS.items()
             if steps.get((key, STEP_11_1_ROW)) != value}
    if edits:
        book.write(STEP_SHEET, {(key, STEP_11_1_ROW): value for key, value in edits.items()})
        print('[ok] 步骤页 11-1 改字段：%s' % ', '.join('%s%d→%s' % (key, STEP_11_1_ROW, value) for key, value in edits.items()))
        changed = True
    else:
        print('[skip] 步骤页 11-1 已是拆分后的字段')

    # ---- 步骤表：追加 11-2 ~ 11-5 ----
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

    # ---- 台词表：D21 正文 ----
    if dialogs.get(('E', 45)) != D21_TEXT:
        book.write(DIALOG_SHEET, {('E', 45): D21_TEXT})
        print('[ok] 台词页 D21 正文改为单句')
        changed = True
    else:
        print('[skip] 台词页 D21 正文已是单句')

    # ---- 台词表：第 46 行改写为 D22 ----
    row46_id = str(dialogs.get(('A', 46), ''))
    if row46_id == str(ROW_46_REWRITE[0]):
        current = [dialogs.get((column, 46)) for column in 'ABCDEFGH']
        expected = ['2201', 'D22', '1', '豌豆游侠', D22_TEXT, None, None, '0']
        same = all((value or '') == (want or '') for value, want in zip(current, expected))
        if not same:
            raise SystemExit('台词页第 46 行已是 2201 但内容不符：%r' % (current,))
        print('[skip] 台词页第 46 行已是 D22')
    elif row46_id == '2102':
        xml = book.sheets[DIALOG_SHEET]
        new_row = build_row(46, ROW_46_REWRITE, ['2'] * 8)
        if not DLG_ROW_RE.search(xml):
            raise SystemExit('台词页第 46 行 XML 找不到')
        book.sheets[DIALOG_SHEET] = DLG_ROW_RE.sub(new_row, xml, count=1)
        print('[ok] 台词页第 46 行：2102/D21 → 2201/D22')
        changed = True
    else:
        raise SystemExit('台词页第 46 行既不是 2102 也不是 2201（%r）' % row46_id)

    # ---- 台词表：追加 D23 ~ D25 ----
    have_ids = {dialogs.get(('A', row), '') for (_, row) in dialogs}
    new_line_ids = [str(line[0]) for line in NEW_LINES]
    present = [line_id for line_id in new_line_ids if line_id in have_ids]
    if len(present) == len(new_line_ids):
        print('[skip] 台词页已有 %s' % ' / '.join(new_line_ids))
    elif present:
        raise SystemExit('台词页只存在 %s 其中一部分，先人工确认再跑' % ' / '.join(present))
    else:
        # 第 46 行之后可能还留着空行（第 51 行孤格），追加在其后由 openpyxl 跳过空行无碍
        last_dialog_row = max(max(row for (_, row) in dialogs), 46)
        xml, last_row = append_rows(book.sheets[DIALOG_SHEET], last_dialog_row + 1, NEW_LINES, ['2'] * 8)
        book.sheets[DIALOG_SHEET] = set_dimension(xml, last_row, 'H')
        print('[ok] 台词页追加 D23~D25（第 %d~%d 行）' % (last_dialog_row + 1, last_row))
        changed = True

    # ---- H4 提示 ----
    current_h4 = steps.get(('H', 4), '')
    if current_h4 == H4_TEXT:
        print('[skip] H4 提示已是 D01~D25')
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
        print('[skip] 源表已是拆分后的目标状态')
    print('下一步：python tools/config/patches/export_guide_step.py && python tools/config/patches/apply_guide_dialog_from_xlsx.py')


if __name__ == '__main__':
    main()
