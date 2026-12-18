# -*- coding: utf-8 -*-
"""救援宝箱的台词组改挂 v02 的 `D19`/`D20`（12-14 引导重排的配套）。

`monsterBoxRescue`（`PVP-建筑.xlsx` · 救援宝箱）是这一格演出台词的**唯一真源**：
`MainTerritoryMap` 点开宝箱时按 `dialogId` 点名播旁支步，主角跳出箱之后按 `afterDialogId` 再播一句
（见 `rescueGuideDialogOf` / `rescueAfterDialogOf`）。所以引导表把 `D14`/`D15` 换成 `D19`/`D20`
时，必须同步这两格，否则业务侧仍会点名一个已经删掉的台词组 —— 表现是「点箱子什么都不播」。

这张表只有两处字符串，本脚本自己写 `json/client` 与 `assets/remoteRef` 两份产物（sever 没有这张表）。

幂等：两格已是 `D19`/`D20` 且两份 JSON 一致 ⇒ 全部 `[skip]`。

用法：
    python tools/config/patches/retarget_rescue_dialog.py --check
    python tools/config/patches/retarget_rescue_dialog.py --apply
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
XLSX = os.path.join(DOC, 'PVP-建筑.xlsx')
SHEET = 'xl/worksheets/sheet2.xml'  # `救援宝箱` 页
REMOTE = os.path.join(PROJECT, 'assets', 'remoteRef', 'monsterBoxRescue.json')
CLIENT = os.path.join(DOC, 'json', 'client', 'monsterBoxRescue.json')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'rescue_dialog_retarget')

APPLY = '--apply' in sys.argv
# 单元格 → (旧值, 新值)
TARGETS = {'E7': ('D14', 'D19'), 'F7': ('D15', 'D20')}
JSON_TARGETS = {'dialogId': ('D14', 'D19'), 'afterDialogId': ('D15', 'D20')}


def read_strings(sst_xml):
    return [html.unescape(''.join(re.findall(r'<t[^>]*>(.*?)</t>', body, re.S)))
            for body in re.findall(r'<si>(.*?)</si>', sst_xml, re.S)]


def cell_text(cell, strings):
    inline = re.search(r'<t[^>]*>(.*?)</t>', cell, re.S)
    if inline:
        return html.unescape(inline.group(1))
    value = re.search(r'<v>(\d+)</v>', cell)
    if not value:
        return ''
    return strings[int(value.group(1))] if 't="s"' in cell else value.group(1)


def patch_sheet(xml, strings):
    for ref, (old, new) in TARGETS.items():
        match = re.search(r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref, xml, re.S)
        if not match:
            raise SystemExit('单元格 %s 不存在' % ref)
        cell = match.group(0)
        text = cell_text(cell, strings)
        if text == new:
            print('  %s 已是 %s' % (ref, new))
            continue
        if text != old:
            raise SystemExit('单元格 %s 是 %r，既不是 %s 也不是 %s —— 先人工确认' % (ref, text, old, new))
        style = re.search(r's="(\d+)"', cell)
        attr = ' s="%s"' % style.group(1) if style else ''
        built = '<c r="%s"%s t="inlineStr"><is><t>%s</t></is></c>' % (ref, attr, html.escape(new))
        print('  %s  %s → %s' % (ref, old, new))
        xml = xml[:match.start()] + built + xml[match.end():]
    return xml


def patch_remote(text):
    """remoteRef 是「一行一个值」的列存：`"D14"` 独占一行，按行替换最稳。"""
    for old, new in JSON_TARGETS.values():
        if not re.search(r'(?m)^"%s"(,?)\r?$' % old, text):
            if re.search(r'(?m)^"%s"(,?)\r?$' % new, text):
                continue  # 已经是新值（幂等复检）
            raise SystemExit('remoteRef 里没找到独占一行的 "%s"' % old)
        text = re.sub(r'(?m)^"%s"(,?)(\r?)$' % old, '"%s"\\1\\2' % new, text, count=1)
    return text


def main():
    with zipfile.ZipFile(XLSX) as archive:
        sheet = archive.read(SHEET).decode('utf-8')
        sst = archive.read('xl/sharedStrings.xml').decode('utf-8')
    new_sheet = patch_sheet(sheet, read_strings(sst))
    new_remote = patch_remote(io.open(REMOTE, encoding='utf-8', newline='').read())

    client = io.open(CLIENT, encoding='utf-8', newline='').read()
    new_client = client
    for key, (old, new) in JSON_TARGETS.items():
        new_client = new_client.replace('"%s":"%s"' % (key, old), '"%s":"%s"' % (key, new))

    if new_sheet == sheet and new_remote == io.open(REMOTE, encoding='utf-8', newline='').read() \
            and new_client == client:
        print('[skip] 已经是 D19 / D20')
        return
    if not APPLY:
        print('[check] 需要改：%s' % XLSX)
        return

    total = len(re.findall(r't="s"', new_sheet))
    fixed_sst, hits = re.subn(r'(<sst\b[^>]*\bcount=")\d+(")', r'\g<1>%d\2' % total, sst, count=1)
    if not hits:
        raise SystemExit('sharedStrings.xml 里找不到 count 属性')

    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))
    tmp = XLSX + '.tmp'
    overrides = {SHEET: new_sheet, 'xl/sharedStrings.xml': fixed_sst}
    with zipfile.ZipFile(XLSX) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename in overrides:
                data = overrides[info.filename].encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, XLSX)

    for path, text in ((REMOTE, new_remote), (CLIENT, new_client)):
        current = io.open(path, encoding='utf-8', newline='').read()
        if text == current:
            print('[skip] %s' % os.path.relpath(path, PROJECT))
            continue
        json.loads(text)  # 写之前先确认还是合法 JSON
        io.open(path, 'w', encoding='utf-8', newline='').write(text)
        print('[ok] 已写 %s' % os.path.relpath(path, PROJECT))
    print('[ok] 已写 %s（备份 %s）' % (os.path.basename(XLSX), BACKUP))


if __name__ == '__main__':
    main()
