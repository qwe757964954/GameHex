# -*- coding: utf-8 -*-
"""战斗宝箱功能引导：给 `X-新手引导.xlsx` 追加两个旁支步与两组台词，并同步四份 JSON。

用户 2026-12-08：pvp 异步据点通关解锁「战斗掉落宝箱」后，弹一次强制对话 ——
  第一步（`9-1`）：【恭喜你获得了一个战斗宝箱，点击查看。】 宝箱 icon 挖孔；
  第二步（`9-2`）：【点击解锁，等待一定时间就可以打开宝箱了。】 宝箱栏那颗「解锁」按钮挖孔。

## 为什么是旁支步（`triggerType = event`）

解锁时机由 `open` 701（条件 `territoryLevel`）决定，不在主线上、也可能永远不触发。
塞进 `nextStep` 链会让「行前缀 = 已完成前缀」的服务端游标算歪，也会把不打据点的玩家卡住。

## 只追加、不改存量

台词页 30 句里已有 8 句与当前 `guideDialog.json` 不一致（导出时间早于表格最后保存），
那属于另一次改动，本脚本**只往末尾追加 D16/D17**，不碰任何既有行 —— 免得顺手把
别人正在改的文案冲掉。四份 JSON 同样只 append 两条。

幂等：行已存在 / JSON 里已有该 id 时全部 `[skip]`。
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
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_chest_backup')
# 表被 WPS / Excel 打开时 xlsx 写不进去（`~$` 锁），先用 `--json-only` 把四份 JSON 补齐，
# 关表后再跑一次（幂等）把两行写进表格。
ONLY_JSON = '--json-only' in sys.argv

STEP_KEYS = ['guideId', 'stepId', 'flowName', 'triggerType', 'maskType', 'focusNode',
             'requireAction', 'dialogId', 'completeCond', 'skipAble', 'rewardJson', 'nextStep']
DIALOG_KEYS = ['id', 'group', 'order', 'speaker', 'content', 'focusNode', 'optionKey', 'replyId']

# 台词：id / 组 / 序 / 说话人 / 正文（F 焦点列留空，焦点由步骤的 focusNode 决定）
NEW_LINES = [
    [1601, 'D16', 1, '卡牌系统', '【恭喜你获得了一个战斗宝箱，点击查看。】'],
    [1701, 'D17', 1, '卡牌系统', '【点击解锁，等待一定时间就可以打开宝箱了。】'],
]

# 步骤：guideId / stepId / 流程名 / 触发 / 遮罩 / 焦点 / 操作 / 台词组 / 完成判定 / 可跳过 / 奖励 / 下一步
NEW_STEPS = [
    [1, '9-1', '战斗宝箱', 'event', 'hole', 'MainChest/Entry', 'click', 'D16', 'chestPanelOpened', 0, '', 'end'],
    [1, '9-2', '战斗宝箱', 'event', 'hole', 'MainChest/Unlock', 'click', 'D17', 'chestUnlockTapped', 0, '', 'end'],
]

CELL_RE = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)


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


def append_rows(xml, start_row, rows):
    last = re.findall(r'<row r="(\d+)"', xml)
    last_row = max(int(value) for value in last)
    if start_row <= last_row:
        raise SystemExit('行号推算错误：表里已有第 %d 行' % last_row)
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


def save_xlsx(sheets):
    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(XLSX) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename in sheets:
                data = sheets[info.filename].encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, XLSX)


def write_text(path, text):
    current = io.open(path, encoding='utf-8', newline='').read() if os.path.exists(path) else None
    if current == text:
        print('[skip] %s' % os.path.relpath(path, PROJECT))
        return
    io.open(path, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] 已写 %s' % os.path.relpath(path, PROJECT))


def json_step(step):
    """JSON 里的步骤行：`rewardJson` 是**数组**（表里那一格写空串，导表产物一律 `[]`）。"""
    row = list(step)
    row[10] = json.loads(row[10]) if row[10] else []
    return row


def dump_remote(keys, rows):
    return json.dumps({'k': keys, 'v': rows, 'c': 1}, ensure_ascii=False, indent=0, separators=(',', ':'))


def main():
    book = load_book()
    # `Book.cells()` 顺带把该页 XML 存进 `book.sheets`，必须先读再做行号推算。
    steps = book.cells(STEP_SHEET)
    dialogs = book.cells(DIALOG_SHEET)
    sheet1 = book.sheets[STEP_SHEET]
    sheet2 = book.sheets[DIALOG_SHEET]

    have_steps = {steps.get(('B', row), '') for (_, row) in steps}
    have_ids = {dialogs.get(('A', row), '') for (_, row) in dialogs}

    changed = {}
    if ONLY_JSON:
        print('[skip] --json-only：本次只写 JSON（表格被占用）')
    elif all(str(step[1]) in have_steps for step in NEW_STEPS):
        print('[skip] 步骤页已有 9-1 / 9-2')
    else:
        if any(str(step[1]) in have_steps for step in NEW_STEPS):
            raise SystemExit('步骤页只存在 9-1 / 9-2 其中之一，先人工确认再跑')
        new_xml, last_row = append_rows(sheet1, 26, NEW_STEPS)
        changed[STEP_SHEET] = set_dimension(new_xml, last_row, 'L')
        print('[ok] 步骤页追加 9-1 / 9-2（第 26~27 行）')

    if ONLY_JSON:
        pass
    elif all(str(line[0]) in have_ids for line in NEW_LINES):
        print('[skip] 台词页已有 1601 / 1701')
    else:
        if any(str(line[0]) in have_ids for line in NEW_LINES):
            raise SystemExit('台词页只存在 1601 / 1701 其中之一，先人工确认再跑')
        new_xml, last_row = append_rows(sheet2, 37, NEW_LINES)
        changed[DIALOG_SHEET] = set_dimension(new_xml, last_row, 'H')
        print('[ok] 台词页追加 D16 / D17（第 37~38 行）')

    if changed:
        save_xlsx({**book.sheets, **changed})

    # ---------------- JSON：只 append，不改存量 ---------------
    remote_step = os.path.join(REMOTE_DIR, 'guideStep.json')
    remote_dialog = os.path.join(REMOTE_DIR, 'guideDialog.json')
    client_step = os.path.join(CLIENT_DIR, 'guideStep.json')
    client_dialog = os.path.join(CLIENT_DIR, 'guideDialog.json')

    data = json.load(io.open(remote_step, encoding='utf-8'))
    if not any(row[1] == '9-1' for row in data['v']):
        data['v'].extend(json_step(step) for step in NEW_STEPS)
        write_text(remote_step, dump_remote(STEP_KEYS, data['v']))
    else:
        print('[skip] %s' % os.path.relpath(remote_step, PROJECT))

    data = json.load(io.open(remote_dialog, encoding='utf-8'))
    if not any(row[0] == 1601 for row in data['v']):
        for line in NEW_LINES:
            data['v'].append([line[0], line[1], line[2], line[3], line[4], '', '', 0])
        write_text(remote_dialog, dump_remote(DIALOG_KEYS, data['v']))
    else:
        print('[skip] %s' % os.path.relpath(remote_dialog, PROJECT))

    data = json.load(io.open(client_step, encoding='utf-8'))
    if not any(row.get('stepId') == '9-1' for row in data):
        data.extend(dict(zip(STEP_KEYS, json_step(step))) for step in NEW_STEPS)
        write_text(client_step, json.dumps(data, ensure_ascii=False, indent=2).replace('\n', '\r\n'))
    else:
        print('[skip] %s' % os.path.relpath(client_step, PROJECT))

    raw = io.open(client_dialog, encoding='utf-8', newline='').read()
    if '"D16"' not in raw:
        body = raw.rstrip()
        if not body.endswith(']'):
            raise SystemExit('client/guideDialog.json 结构不符（应以 ] 结尾）')
        added = ', '.join(json.dumps(dict(zip(DIALOG_KEYS, line + ['', '', 0])), ensure_ascii=False)
                          for line in NEW_LINES)
        write_text(client_dialog, body[:-1].rstrip() + ', ' + added + ']')
    else:
        print('[skip] %s' % os.path.relpath(client_dialog, PROJECT))


if __name__ == '__main__':
    main()
