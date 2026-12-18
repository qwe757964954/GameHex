# -*- coding: utf-8 -*-
"""关卡预告引导（首次看到 1-5 的地块虚影）：追加一个旁支步 + 一组带选项的台词。

用户 2026-12-08：*「首次触发关卡预告时（1-5），镜头移动到对应的关卡，播放 1 句引导对话」*，
给了四句原文要求润色。润色后的文案见 `NEW_LINES`。

## 为什么是**旁支步**（`triggerType = event`）

第一版把它做成主链步插在 `4-6` 与 `5-1` 之间，跑了 `tests/guide-progress.test.ts` 才发现硬约束：
`GuideProgress.assertChainCloses` 要求「表行序 = nextStep 链顺序」，而脚本只能往表尾 append
⇒ 链表上它在第 13 位、物理上是第 28 行 ⇒ 构造 `GuideProgress` 直接抛错，整条引导起不来。

要做主链步就必须物理插行（整页行号下移），风险远大于收益。旁支步天然合这条约束：
排表尾、`nextStep = end`、不参与游标，正好对上「一次性教学」的语义（`8-x` / `9-x` 同款）。

## 触发与镜头

- 触发：`MainTerritoryMap.armPreviewGuide` 认「1-5 的承载格第一次进入 `previewCells`」这条边沿，
  调 `requestGuideEventStep('D18')`；播过一次就不再播，判据在 `GuideProgress.playedEvents`。
- 镜头：边沿那一拍 `scrollToCell` 过去（首帧不算边沿 —— 重进领地时 1-5 早就在里面了，
  再把镜头拽走会像"页面自己乱动"）。
- 引导自己也补了一层：`GuideComposition.scrollMapToFocus` 在渲染任何 `Map/*` 焦点前
  把镜头挪到可见位置，避免「光圈解析不出来、只剩一句没头没尾的话」。

## 幂等

- 步骤页已有 `10-2` / 台词页已有 `D18` ⇒ 各自跳过。
- JSON 里已有 `10-2` / `D18` ⇒ 各自跳过。
- `--json-only`：表格被 WPS 占用时先补齐 JSON，关表后再跑一次（幂等）。
"""

import html
import io
import json
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))
XLSX = os.path.join(DOC, 'X-新手引导.xlsx')
STEP_SHEET = 'xl/worksheets/sheet1.xml'
DIALOG_SHEET = 'xl/worksheets/sheet2.xml'
REMOTE_DIR = os.path.join(PROJECT, 'assets', 'remoteRef')
CLIENT_DIR = os.path.join(DOC, 'json', 'client')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_preview_backup')

ONLY_JSON = '--json-only' in sys.argv
DRY_RUN = '--dry-run' in sys.argv

STEP_KEYS = ['guideId', 'stepId', 'flowName', 'triggerType', 'maskType', 'focusNode',
             'requireAction', 'dialogId', 'completeCond', 'skipAble', 'rewardJson', 'nextStep']
DIALOG_KEYS = ['id', 'group', 'order', 'speaker', 'content', 'focusNode', 'optionKey', 'replyId']

NEW_STEP = '10-2'  # 2026-12-11 由 10-1 改号，见 rename_preview_guide_step.py
NEW_GROUP = 'D18'
PREVIEW_LEVEL_ID = 10005   # 1-5

# 步骤：guideId / stepId / 流程名 / 触发 / 遮罩 / 焦点 / 操作 / 台词组 / 完成判定 / 可跳过 / 奖励 / 下一步
#
# `triggerType = event` ⇒ 旁支步：不进 `nextStep` 链、排表尾、`nextStep = end`，只播一次。
# `maskType = none`：只是"让你看一眼 + 说一句"，不挡操作；`focusNode` 仍要填 ——
#   它决定镜头去哪一格，也是光圈与编号气泡的锚点。
NEW_STEPS = [
    [1, NEW_STEP, '关卡预告', 'event', 'none', 'Map/Level_%d' % PREVIEW_LEVEL_ID,
     'click', NEW_GROUP, 'click', 0, '', 'end'],
]

# 台词：id / 组 / 序 / 说话人 / 正文 / 焦点 / 选项键 / 回复ID
#
# 润色说明（相对用户给的原文）：
#   主句   「这个邪恶的生物真的丑陋，应该胖揍他一顿」→ 收成一句口语，去掉"真的/应该"的书面味；
#   a      「gogogo!」→ 「走，现在就上！」 —— 中文语境里更有冲劲，也不跟 b 的字数失衡；
#   b      「等我变强点再去」→ 「等我变强点再说」 —— 呼应主句的挑衅，语气软一点；
#   a 回复 「你现在太弱小了，你需要更多的帮手」→ 先接住勇气再转折，避免直接否定玩家；
#   b 回复 「也许附近的地块就有你的好帮手」→ 把"也许"改成肯定句，真正起到指路作用。
NEW_LINES = [
    [1801, NEW_GROUP, 1, '卡牌系统', '【这个生物丑得离谱，就该狠狠揍一顿。】', '', '', ''],
    [1802, NEW_GROUP, 2, '冒险家', '走，现在就上！', '', 'a', 1804],
    [1803, NEW_GROUP, 3, '冒险家', '等我变强点再说', '', 'b', 1805],
    [1804, NEW_GROUP, 4, '卡牌系统', '【有勇气。但你太弱了，先多找几个帮手。】', '', '', ''],
    [1805, NEW_GROUP, 5, '卡牌系统', '【明智。附近的地块里，就藏着你的帮手。】', '', '', ''],
]


def load_book():
    sys.path.insert(0, HERE)
    import importlib.util
    spec = importlib.util.spec_from_file_location('g', os.path.join(HERE, 'sync_guide_dialog_ids.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.Book(XLSX)


def col_letter(index):
    return chr(ord('A') + index)


def cell(ref, text, style='1'):
    """inlineStr 单元格：新字符串不往 `sharedStrings.xml` 里塞（那份还要维护 count）。"""
    if isinstance(text, int):
        return '<c r="%s" s="%s"><v>%d</v></c>' % (ref, style, text)
    if not text:
        return ''
    return '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, style, html.escape(text))


def append_rows(xml, rows):
    last = re.findall(r'<row r="(\d+)"', xml)
    start_row = max(int(value) for value in last) + 1
    chunks = []
    for offset, values in enumerate(rows):
        number = start_row + offset
        cells = ''.join(cell('%s%d' % (col_letter(index), number), value)
                        for index, value in enumerate(values))
        chunks.append('<row r="%d" spans="1:%d">%s</row>' % (number, len(values), cells))
    return xml.replace('</sheetData>', ''.join(chunks) + '</sheetData>', 1), start_row + len(rows) - 1


def set_dimension(xml, last_row, last_col):
    return re.sub(r'<dimension ref="[^"]*"/>',
                  '<dimension ref="A1:%s%d"/>' % (last_col, last_row), xml, count=1)


def write_text(path, text):
    current = io.open(path, encoding='utf-8', newline='').read() if os.path.exists(path) else None
    if current == text:
        print('[skip] %s' % os.path.relpath(path, PROJECT))
        return
    if DRY_RUN:
        print('[dry-run] 会写 %s（%d 字节）' % (os.path.relpath(path, PROJECT), len(text.encode('utf-8'))))
        return
    io.open(path, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] 已写 %s' % os.path.relpath(path, PROJECT))


def dump_remote(keys, rows):
    return json.dumps({'k': keys, 'v': rows, 'c': 1}, ensure_ascii=False, indent=0, separators=(',', ':'))


def step_json_row(step):
    row = list(step)
    row[10] = json.loads(row[10]) if row[10] else []
    return row


def dialog_json_row(line):
    row = list(line)
    row[7] = int(row[7]) if row[7] != '' else 0
    return row


def selfcheck(text, rebuild, label):
    """`解析 → 重 dump` 必须逐字节等于原文，否则说明这份 JSON 不是本脚本认识的格式。"""
    if rebuild(text) != text:
        raise SystemExit('%s 往返不逐字节相等，先人工确认格式再跑' % label)


def main():
    book = load_book()
    steps = book.cells(STEP_SHEET)       # 顺带把 XML 存进 book.sheets
    dialogs = book.cells(DIALOG_SHEET)
    sheet1 = book.sheets[STEP_SHEET]
    sheet2 = book.sheets[DIALOG_SHEET]

    have_steps = {steps.get(('B', row)) for (_, row) in steps}
    have_groups = {dialogs.get(('B', row)) for (_, row) in dialogs}
    changed = {}

    if ONLY_JSON:
        print('[skip] --json-only：本次只写 JSON（表格被占用）')
    elif NEW_STEP in have_steps:
        print('[skip] 步骤页已有 %s' % NEW_STEP)
    else:
        new_xml, last_row = append_rows(sheet1, NEW_STEPS)
        changed[STEP_SHEET] = set_dimension(new_xml, last_row, 'L')
        print('[ok] 步骤页追加 %s（第 %d 行）' % (NEW_STEP, last_row))

    if ONLY_JSON:
        pass
    elif NEW_GROUP in have_groups:
        print('[skip] 台词页已有 %s 组' % NEW_GROUP)
    else:
        new_xml, last_row = append_rows(book.sheets[DIALOG_SHEET], NEW_LINES)
        changed[DIALOG_SHEET] = set_dimension(new_xml, last_row, 'H')
        print('[ok] 台词页追加 %s 五句（第 %d~%d 行）' % (NEW_GROUP, last_row - 4, last_row))

    if changed:
        if DRY_RUN:
            print('[dry-run] 会写表格 %s（%d 页改动）' % (os.path.basename(XLSX), len(changed)))
        else:
            # `Book.flush()` 只认 `self.sheets` —— 追加出来的新 XML 必须先回灌进去。
            book.sheets.update(changed)
            os.makedirs(BACKUP, exist_ok=True)
            shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))
            book.flush()
            print('[ok] 已写 %s（备份在 %s）' % (os.path.basename(XLSX), BACKUP))

    # ---------------- JSON ----------------
    remote_step = os.path.join(REMOTE_DIR, 'guideStep.json')
    remote_dialog = os.path.join(REMOTE_DIR, 'guideDialog.json')
    client_step = os.path.join(CLIENT_DIR, 'guideStep.json')
    client_dialog = os.path.join(CLIENT_DIR, 'guideDialog.json')

    # remoteRef/guideStep.json
    raw = io.open(remote_step, encoding='utf-8', newline='').read()
    selfcheck(raw, lambda t: json.dumps(json.loads(t), ensure_ascii=False, indent=0, separators=(',', ':')),
              remote_step)
    data = json.loads(raw)
    if any(row[1] == NEW_STEP for row in data['v']):
        print('[skip] %s' % os.path.relpath(remote_step, PROJECT))
    else:
        data['v'].extend(step_json_row(step) for step in NEW_STEPS)
        write_text(remote_step, dump_remote(STEP_KEYS, data['v']))

    # remoteRef/guideDialog.json
    raw = io.open(remote_dialog, encoding='utf-8', newline='').read()
    selfcheck(raw, lambda t: json.dumps(json.loads(t), ensure_ascii=False, indent=0, separators=(',', ':')),
              remote_dialog)
    data = json.loads(raw)
    if any(row[1] == NEW_GROUP for row in data['v']):
        print('[skip] %s' % os.path.relpath(remote_dialog, PROJECT))
    else:
        data['v'].extend(dialog_json_row(line) for line in NEW_LINES)
        write_text(remote_dialog, dump_remote(DIALOG_KEYS, data['v']))

    # client/guideStep.json（indent=2 + CRLF）
    raw = io.open(client_step, encoding='utf-8', newline='').read()
    rebuild = lambda t: json.dumps(json.loads(t), ensure_ascii=False, indent=2).replace('\n', '\r\n')
    selfcheck(raw, rebuild, client_step)
    data = json.loads(raw)
    if any(row.get('stepId') == NEW_STEP for row in data):
        print('[skip] %s' % os.path.relpath(client_step, PROJECT))
    else:
        data.extend(dict(zip(STEP_KEYS, step_json_row(step))) for step in NEW_STEPS)
        write_text(client_step, rebuild(json.dumps(data, ensure_ascii=False, indent=2)))

    # client/guideDialog.json（单行紧凑，`", "` 分隔）
    raw = io.open(client_dialog, encoding='utf-8', newline='').read()
    selfcheck(raw, lambda t: json.dumps(json.loads(t), ensure_ascii=False), client_dialog)
    data = json.loads(raw)
    if any(row.get('group') == NEW_GROUP for row in data):
        print('[skip] %s' % os.path.relpath(client_dialog, PROJECT))
    else:
        data.extend(dict(zip(DIALOG_KEYS, dialog_json_row(line))) for line in NEW_LINES)
        write_text(client_dialog, json.dumps(data, ensure_ascii=False))


if __name__ == '__main__':
    main()
