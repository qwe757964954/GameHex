# -*- coding: utf-8 -*-
"""激活格 332 后的「更换阵容」引导：给 `X-新手引导.xlsx` 追加旁支步 `11-1` 与台词组 `D21`。

用户 2026-12-15（附两张截图：领地 332 格的水手菇模型 / 卡牌阵容页的「队伍编辑」按钮）：
「激活格子 332 后触发更换阵容的引导提示」。

## 为什么是旁支步（`triggerType = event`）

激活 332 是玩家在领地图上的自由操作：可能永远不点、也可能主链早走完了才点。
塞进 `nextStep` 链会让「行前缀 = 已完成前缀」的服务端游标算歪，也会把不打这一格的玩家卡住 ——
所以按 `guideStep.triggerType = event` 配，由 `TerritoryModel.applyFixedResourcePass` 在
332 通关回包成功那一拍点名请求（`requestGuideEventStep('D21')`）。

## 只追加行 + 更新 H4 提示

台词页 38 句 / 16 组 → 追加 `D21` 两句（2101 / 2102，豌豆游侠，各 ≤ 30 字）；
步骤页末尾（第 27 行）追加 `11-1`：`event` / `hole` / `CardLineup/TeamEdit` / `click` /
`teamEditTapped` / `D21` / `nextStep=end`。
H4 表头提示 `D01~D20` → `D01~D21`（新字符串用 inlineStr，不往 `sharedStrings.xml` 里塞）。

幂等：行已存在时 `[skip]`；只存在其中一半时退出让人工确认。
"""
import html
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sync_guide_dialog_ids import Book, XLSX, STEP_SHEET, DIALOG_SHEET, PROJECT  # noqa: E402

# 台词：id / 组 / 序 / 说话人 / 正文（F 焦点列、G 选项列留空，H = replyId 0）
NEW_LINES = [
    [2101, 'D21', 1, '豌豆游侠', '水手菇入伙啦！快把新伙伴编进队伍。', '', '', 0],
    [2102, 'D21', 2, '豌豆游侠', '点底栏「英雄」，再点「队伍编辑」调整阵容。', '', '', 0],
]

# 步骤：guideId / stepId / 流程名 / 触发 / 遮罩 / 焦点 / 操作 / 台词组 / 完成判定 / 可跳过 / 奖励 / 下一步
NEW_STEPS = [
    [1, '11-1', '更换阵容', 'event', 'hole', 'CardLineup/TeamEdit', 'click', 'D21', 'teamEditTapped', 0, '', 'end'],
]

DIMENSION_RE = re.compile(r'<dimension ref="([^"]+)"/>')
H4_TEXT = '台词组 D01~D21（D04/D13/D14/D15 已删，编号留洞不重排）'


def col_letter(index):
    return chr(ord('A') + index)


def cell(ref, value, style):
    if isinstance(value, int):
        return '<c r="%s" s="%s"><v>%d</v></c>' % (ref, style, value)
    if value == '':
        return ''
    return '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, style, html.escape(value))


def append_rows(xml, start_row, rows, styles):
    last_row = max(int(value) for value in re.findall(r'<row r="(\d+)"', xml))
    if start_row <= last_row:
        raise SystemExit('行号推算错误：表里已有第 %d 行' % last_row)
    chunks = []
    for offset, values in enumerate(rows):
        number = start_row + offset
        cells = ''.join(cell('%s%d' % (col_letter(index), number), value, styles[index])
                        for index, value in enumerate(values))
        chunks.append('<row r="%d" spans="1:%d">%s</row>' % (number, len(values), cells))
    return xml.replace('</sheetData>', ''.join(chunks) + '</sheetData>', 1), start_row + len(rows) - 1


def set_dimension(xml, last_row, last_col):
    return DIMENSION_RE.sub('<dimension ref="A1:%s%d"/>' % (last_col, last_row), xml, count=1)


def set_inline_cell(xml, ref, text):
    match = re.search(r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref, xml, re.S)
    if not match:
        raise SystemExit('单元格 %s 不存在' % ref)
    style = re.search(r's="(\d+)"', match.group(0))
    attr = ' s="%s"' % style.group(1) if style else ''
    new = '<c r="%s"%s t="inlineStr"><is><t>%s</t></is></c>' % (ref, attr, html.escape(text))
    return xml[:match.start()] + new + xml[match.end():]


def main():
    book = Book(XLSX)
    steps = book.cells(STEP_SHEET)
    dialogs = book.cells(DIALOG_SHEET)
    sheet1 = book.sheets[STEP_SHEET]
    sheet2 = book.sheets[DIALOG_SHEET]

    last_step_row = max(row for (_, row) in steps)
    last_dialog_row = max(row for (_, row) in dialogs)
    have_steps = {steps.get(('B', row), '') for (_, row) in steps if row >= 7}
    have_ids = {str(dialogs.get(('A', row), '')) for (_, row) in dialogs if row >= 7}
    step_ids = [str(step[1]) for step in NEW_STEPS]
    line_ids = [str(line[0]) for line in NEW_LINES]

    changed = False
    if all(step_id in have_steps for step_id in step_ids):
        print('[skip] 步骤页已有 %s' % ' / '.join(step_ids))
    else:
        if any(step_id in have_steps for step_id in step_ids):
            raise SystemExit('步骤页只存在 %s 其中之一，先人工确认再跑' % ' / '.join(step_ids))
        new_xml, last_row = append_rows(sheet1, last_step_row + 1, NEW_STEPS, ['2'] + ['3'] * 11)
        book.sheets[STEP_SHEET] = set_dimension(new_xml, last_row, 'L')
        print('[ok] 步骤页追加 %s（第 %d 行）' % (' / '.join(step_ids), last_step_row + 1))
        changed = True

    if all(line_id in have_ids for line_id in line_ids):
        print('[skip] 台词页已有 %s' % ' / '.join(line_ids))
    else:
        if any(line_id in have_ids for line_id in line_ids):
            raise SystemExit('台词页只存在 %s 其中之一，先人工确认再跑' % ' / '.join(line_ids))
        new_xml, last_row = append_rows(sheet2, last_dialog_row + 1, NEW_LINES, ['2'] * 8)
        book.sheets[DIALOG_SHEET] = set_dimension(new_xml, last_row, 'H')
        print('[ok] 台词页追加 D21（第 %d~%d 行）' % (last_dialog_row + 1, last_row))
        changed = True

    current_h4 = steps.get(('H', 4), '')
    if current_h4 == H4_TEXT:
        print('[skip] H4 提示已是 D01~D21')
    else:
        book.sheets[STEP_SHEET] = set_inline_cell(book.sheets[STEP_SHEET], 'H4', H4_TEXT)
        print('[ok] H4 提示：%s → %s' % (current_h4, H4_TEXT))
        changed = True

    if changed:
        book.flush()
        print('[ok] 已写 %s（备份在 %%TEMP%%/guide_step_backup）' % os.path.basename(XLSX))
    print('下一步：python tools/config/patches/export_guide_step.py && python tools/config/patches/apply_guide_dialog_from_xlsx.py')


if __name__ == '__main__':
    main()
