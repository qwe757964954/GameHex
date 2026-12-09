# -*- coding: utf-8 -*-
"""以 `X-新手引导.xlsx`「新手引导台词」为准，重导 `guideDialog` 的两份 JSON。

用户 2026-12-08：「以新手引导表格为准」—— 台词正文由策划在表里改过（D01/D02/D05/D12/D14/D15
共 9 句），而 `assets/remoteRef/guideDialog.json` 还是 11:10 那版导出，两边不一致。

## 为什么直接读表写 JSON，而不是跑 EsonCli

`EsonCli` 没有 `--table`，只能整目录重导 —— 会把 `json/client/` 下**所有**表一起刷成新时间戳，
很容易把别人手上在途的表改动一起卷进来。这里只重导 `guideDialog` 一张，格式按现有文件对齐：

| 产物 | 格式 |
|---|---|
| `doc/塔防数据配置/json/client/guideDialog.json` | 单行数组，`ensure_ascii=False`，默认分隔符 |
| `assets/remoteRef/guideDialog.json` | `{"k":[...],"v":[[...]],"c":1}`，`indent=0` + `separators=(',', ':')` |

写之前先做一次「解析→重 dump = 原字节」自检：格式对不上就拒绝写入，避免把运行时读的表改坏。

## 字段口径（与 `GuideDialogConfig.parseDialogLine` 对齐）

- 数据从「表头行 +2」开始（表头 `id`，下一行是类型行 `int/string/...`）；
- 空 `replyId` ⇒ `0`（运行时 `Number.isSafeInteger && >0` 才算有效）；
- 空 `focusNode` / `optionKey` ⇒ `''`（运行时按 string 读，`null` 会被丢掉）。

幂等：两份都已是最新 ⇒ 全 `[skip]`。

用法：
    python tools/config/apply_guide_dialog_from_xlsx.py [--dry-run]
"""

import io
import json
import os
import shutil
import sys

import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..'))
POW = os.path.abspath(os.path.join(PROJECT, '..'))
XLSX = os.path.join(POW, 'doc', '塔防数据配置', 'X-新手引导.xlsx')
CLIENT_JSON = os.path.join(POW, 'doc', '塔防数据配置', 'json', 'client', 'guideDialog.json')
REMOTE_JSON = os.path.join(PROJECT, 'assets', 'remoteRef', 'guideDialog.json')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_dialog_backup')

SHEET = '新手引导台词'
# 表头顺序（也是 JSON 里每行的键顺序）；新增列只需在这里和表头同步。
FIELDS = ('id', 'group', 'order', 'speaker', 'content', 'focusNode', 'optionKey', 'replyId')
INT_FIELDS = ('id', 'order', 'replyId')


def read_rows():
    """读台词页 ⇒ `[{field: value}]`，按表序（= 组内顺序）。"""
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    if SHEET not in wb.sheetnames:
        raise SystemExit('找不到页签：%s' % SHEET)
    ws = wb[SHEET]
    header_row = None
    for r in range(1, min(ws.max_row, 12) + 1):
        if str(ws.cell(r, 1).value or '').strip().lower() == 'id':
            header_row = r
            break
    if header_row is None:
        raise SystemExit('找不到表头行（A 列 = id）')
    start = header_row + 2          # 表头下一行是类型行（int / string ...）
    rows = []
    for r in range(start, ws.max_row + 1):
        raw = [ws.cell(r, c).value for c in range(1, len(FIELDS) + 1)]
        if all(v is None or str(v).strip() == '' for v in raw):
            continue
        row = {}
        for name, value in zip(FIELDS, raw):
            if name in INT_FIELDS:
                try:
                    row[name] = int(value or 0)
                except (TypeError, ValueError):
                    raise SystemExit('第 %d 行 %s 不是整数：%r' % (r, name, value))
            else:
                row[name] = str(value or '').strip()
        rows.append(row)
    return rows


def dump_client(rows):
    return json.dumps(rows, ensure_ascii=False)


def dump_remote(rows):
    payload = {'k': list(FIELDS), 'v': [[row[f] for f in FIELDS] for row in rows], 'c': 1}
    return json.dumps(payload, ensure_ascii=False, indent=0, separators=(',', ':'))


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if os.path.exists(path):
        shutil.copy2(path, target)
    return target


def with_line_ending(text, raw):
    """按目标文件既有的换行符写：`remoteRef/*.json` 是 CRLF（SVN 上全仓一致），client 是 LF。

    `json.dumps` 只产 `\n`；不给 CRLF 文件补回来，自检会判「格式不一致」拒绝写入
    （2026-12-09 现场：外部导出把 remoteRef 写成 CRLF 后，这支脚本再也导不动）。
    """
    if raw is not None and '\r\n' in raw and '\r\n' not in text:
        return text.replace('\n', '\r\n')
    return text


def write_if_changed(path, text, dry_run):
    old = io.open(path, encoding='utf-8', newline='').read() if os.path.exists(path) else None
    text = with_line_ending(text, old)
    if old == text:
        print('[skip] %s' % os.path.basename(path))
        return False
    if dry_run:
        print('[dry-run] 将写入 %s（%d 字节）' % (path, len(text.encode('utf-8'))))
        return True
    backup(path)
    with io.open(path, 'w', encoding='utf-8', newline='') as fp:
        fp.write(text)
    print('[write] %s（%d 字节）' % (path, len(text.encode('utf-8'))))
    return True


def check_format(path, dumper):
    """「解析 → 重 dump = 原字节」自检：格式（缩进 / 分隔符 / 键序）对不上就别写。"""
    if not os.path.exists(path):
        return
    raw = io.open(path, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    if with_line_ending(dumper(data), raw) != raw:
        raise SystemExit('格式自检失败：%s 的序列化格式与本脚本不一致，拒绝写入' % path)


def main():
    dry_run = '--dry-run' in sys.argv
    rows = read_rows()
    print('表里 %d 行台词：%s' % (len(rows), ', '.join(sorted({r['group'] for r in rows}))))

    # 自检：两份现有文件必须能用本脚本的格式原样重现。
    check_format(CLIENT_JSON, lambda data: json.dumps(data, ensure_ascii=False))
    check_format(REMOTE_JSON, lambda data: json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':')))

    changed = write_if_changed(CLIENT_JSON, dump_client(rows), dry_run)
    changed = write_if_changed(REMOTE_JSON, dump_remote(rows), dry_run) or changed
    print('完成：%s' % ('有写入' if changed else '全部已是最新'))


if __name__ == '__main__':
    main()
