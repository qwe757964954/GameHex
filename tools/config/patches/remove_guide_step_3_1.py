# -*- coding: utf-8 -*-
"""删除引导步 `3-1`（翻第 3 块地）与它的台词组 `D04`（2026-12-14 第 193 批）。

用户：「删除 3-1 的引导步骤和 D04 的引导对话，同步配置源表」。

## 为什么可以删

- `3-1` 是**弱引导**（`maskType=none`，只剩一根手指指在 `Map/Tile_3` 上），只等玩家
  `tileFlipped`；它不属于任何解锁前置 —— 1-1（`stage_4` / `327`）的 `requiredCells` 是 `348`，
  而 `348` 正是 `2-2`「打开宝箱」翻开的那个 `fixedResource` 格子 ⇒ 走完 `2-3` 时 1-1 已经可打，
  `4-1` 的焦点（`Map/Level_10001`）不会指空。
- `D04` 与 `D03` 是**同一句**（「收获更多卡牌碎片，可解锁升级系统。」）：`2-3` 播完 `D03`，
  一翻地又播一遍 `D04`，现场就是连着说两句一样的话。删 `D04` 顺带消掉这次重复。

## 改哪几格

| 页 | 改动 |
|---|---|
| `新手引导步骤` | 删 `3-1` 那一行；`2-3` 的 `nextStep`（L 列）由 `3-1` 改成 `4-1` |
| `新手引导台词` | 删 `D04` 那一行（`401`） |

行要整行删掉而不是清空：`export_guide_step.py` 逐行读到空 `stepId` 就 `break`
（`apply_guide_dialog_from_xlsx.py` 同理按 `group` 判数据行），留空行等于把后面的步全丢掉。
删完后把该行之后的行号统一上移 1（`<row r>` 与每个 `<c r>` 都要跟着改），
`<dimension>` 的末行同步。

## 不重排组号 / 步号

`D04` 删掉后台词组出现 `D01,D02,D03,D05…D18` 的洞，与 `stepId` 里 `3-1` 的洞一样**故意保留**：
- `sync_guide_dialog_ids.py` 那套「补满连续」是给「整组重编」用的；这里一旦重排，
  `D05→D04`、`501→401` 起全表位移，而 `PREVIEW_GUIDE_DIALOG = 'D18'`（关卡预告）等代码常量、
  以及一批钉住组号的用例都要跟着改 —— 收益为零、风险不小。
- 组号只是一串 key，运行时按 `dialogId` 字符串取，洞不影响任何链路。

## 走哪支脚本

改完表**必须**重出三份 JSON（源表是唯一真源）：
    python tools/config/patches/export_guide_step.py
    python tools/config/patches/apply_guide_dialog_from_xlsx.py

幂等：`3-1` 行已不在表里 ⇒ 打印 `[skip]` 且不写盘。
"""

import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sync_guide_dialog_ids import Book, DIALOG_SHEET, STEP_SHEET, XLSX  # noqa: E402

DROP_STEP = '3-1'
DROP_GROUP = 'D04'
PREV_STEP = '2-3'
NEW_NEXT = '4-1'

BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_drop_3_1_backup')
DRY_RUN = '--dry-run' in sys.argv

ROW_RE = re.compile(r'<row\b[^>]*?(?:/>|>.*?</row>)', re.S)


def data_rows(cells, column, pattern):
    """按行号列出 `column` 匹配 `pattern` 的数据行（表头/类型行不参与）。"""
    rows = []
    for (col, row), text in cells.items():
        if col != column or not text:
            continue
        if re.fullmatch(pattern, text.strip()):
            rows.append(row)
    return sorted(set(rows))


def drop_and_shift(xml, drop_rows):
    """删掉 `drop_rows` 里指定的行，并把后面的行整体上移（`<row r>` + 每个 `<c r>`）。

    逐块改写，避免 `r="13"→"12"` 之后再被下一条规则二次位移。
    """
    dropped = set(drop_rows)
    out = []
    shift = 0
    for block in ROW_RE.finditer(xml):
        number = int(re.search(r'<row r="(\d+)"', block.group(0)).group(1))
        if number in dropped:
            shift += 1
            continue
        new_number = number - shift
        text = block.group(0)
        if shift:
            text = text.replace('<row r="%d"' % number, '<row r="%d"' % new_number, 1)
            text = re.sub(r'r="([A-Z]+)%d"' % number, r'r="\g<1>%d"' % new_number, text)
        out.append(text)
    start = ROW_RE.search(xml).start()
    end = xml.rindex('</sheetData>')
    return xml[:start] + ''.join(out) + xml[end:]


def fix_dimension(xml, last_row):
    return re.sub(r'(<dimension ref="A1:[A-Z]+)\d+(")', r'\g<1>%d\2' % last_row, xml, count=1)


def set_next_step(xml, row, value, index):
    """把 `L<row>` 换成共享字符串 `value` 的索引（保留原样式）。"""
    ref = 'L%d' % row
    pattern = r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref
    match = re.search(pattern, xml, re.S)
    if not match:
        raise SystemExit('单元格 %s 不存在' % ref)
    style = re.search(r's="(\d+)"', match.group(0))
    attr = ' s="%s"' % style.group(1) if style else ''
    new = '<c r="%s"%s t="s"><v>%d</v></c>' % (ref, attr, index)
    return xml[:match.start()] + new + xml[match.end():]


def main():
    if not os.path.exists(XLSX):
        raise SystemExit('找不到源表 %s' % XLSX)

    book = Book(XLSX)
    steps = book.cells(STEP_SHEET)
    dialogs = book.cells(DIALOG_SHEET)

    step_rows = data_rows(steps, 'B', r'\d+-\d+')
    drop_step_rows = [row for row in step_rows if steps[('B', row)].strip() == DROP_STEP]
    if not drop_step_rows:
        print('[skip] 步骤页已没有 %s，无需改动' % DROP_STEP)
        return
    if len(drop_step_rows) != 1:
        raise SystemExit('步骤页 %s 命中 %d 行，先人工确认' % (DROP_STEP, len(drop_step_rows)))
    step_row = drop_step_rows[0]

    prev_rows = [row for row in step_rows if steps[('B', row)].strip() == PREV_STEP]
    if len(prev_rows) != 1:
        raise SystemExit('找不到唯一的 %s 行，先人工确认' % PREV_STEP)
    prev_row = prev_rows[0]
    if (steps.get(('L', prev_row)) or '').strip() != DROP_STEP:
        raise SystemExit('%s 的 nextStep 不是 %s（是 %r），先人工确认'
                         % (PREV_STEP, DROP_STEP, steps.get(('L', prev_row))))

    dialog_rows = data_rows(dialogs, 'B', r'D\d{2}')
    drop_dialog_rows = [row for row in dialog_rows if (dialogs.get(('B', row)) or '').strip() == DROP_GROUP]
    if not drop_dialog_rows:
        raise SystemExit('台词页找不到 %s，先人工确认（台词组已删过？）' % DROP_GROUP)

    print('[info] 步骤页：删第 %d 行（%s），%s（第 %d 行）nextStep %s → %s'
          % (step_row, DROP_STEP, PREV_STEP, prev_row, DROP_STEP, NEW_NEXT))
    print('[info] 台词页：删第 %s 行（%s，%d 句）'
          % (','.join(map(str, drop_dialog_rows)), DROP_GROUP, len(drop_dialog_rows)))

    if NEW_NEXT not in book.index:
        raise SystemExit('共享字符串里没有 %s，先人工确认' % NEW_NEXT)

    with zipfile.ZipFile(XLSX) as archive:
        step_xml = archive.read(STEP_SHEET).decode('utf-8')
        dialog_xml = archive.read(DIALOG_SHEET).decode('utf-8')
        sst_xml = archive.read('xl/sharedStrings.xml').decode('utf-8')

    step_xml = set_next_step(step_xml, prev_row, NEW_NEXT, book.index[NEW_NEXT])
    step_xml = drop_and_shift(step_xml, [step_row])
    step_xml = fix_dimension(step_xml, max(step_rows) - 1)

    dialog_xml = drop_and_shift(dialog_xml, drop_dialog_rows)
    dialog_xml = fix_dimension(dialog_xml, max(dialog_rows) - len(drop_dialog_rows))

    # `sst` 的 `count` = 全表 `t="s"` 引用总数：删行后声明值会偏大，落盘前按实际数对齐。
    total = len(re.findall(r't="s"', step_xml)) + len(re.findall(r't="s"', dialog_xml))
    sst_fixed, hits = re.subn(r'(<sst\b[^>]*\bcount=")\d+(")', r'\g<1>%d\2' % total, sst_xml, count=1)
    if not hits:
        raise SystemExit('sharedStrings 里找不到 count 属性，先人工确认')

    if DRY_RUN:
        print('[dry-run] 步骤页剩 %d 行、台词页剩 %d 行、sst count=%d'
              % (len(step_rows) - 1, len(dialog_rows) - len(drop_dialog_rows), total))
        return

    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))

    overrides = {STEP_SHEET: step_xml, DIALOG_SHEET: dialog_xml, 'xl/sharedStrings.xml': sst_fixed}
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(XLSX) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename in overrides:
                data = overrides[info.filename].encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, XLSX)
    print('[ok] 已改源表（备份在 %s）' % BACKUP)
    print('     接着跑：python tools/config/patches/export_guide_step.py && '
          'python tools/config/patches/apply_guide_dialog_from_xlsx.py')


if __name__ == '__main__':
    main()
