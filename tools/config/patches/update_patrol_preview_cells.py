# -*- coding: utf-8 -*-
"""巡逻宝箱 1-1 的关卡预告换格：`346/366/368/387` → `226/246/247/267/287`（2026-12-14）。

用户：*「现在角色解锁的预告绑定的 1001 从旧的 346 366 387 368 挪动到了 287 267 247 226 246
这几个格子，对应的预告也要同步更新成 287 267 247 226 246，旧的 346 这几个格子就不需要预告了，
267 的解锁条件已修改成 1-1 关卡地块了」*

## 为什么改 4 行 + 加 1 行

`chapter_01.json` 里 `battleId 1001` 的巡逻宝箱组现在是 `patrolChest_200`，占 **5 格**
（`226/246/247/267/287`，全部 `unlock.requiredCells = [327]` ＝ 1-1 关卡格，无翻格数门槛），
承载格（`patrolId 50031` + `buildingId 69021`）在 **267**；旧的 `346/366/368/387` 已改属
`battleId 1003`（`patrolChest_155`，要 `requiredOpenedCellCount = 15` 才解锁）。

预告表原来给 1001 组只配了 4 行（`previewId 8/9/10/11` → `346/366/368/387`）。新组 5 格
⇒ 保留 4 个 id 的序号、把目标换成新格，第 5 格新增 `previewId 14`（`12/13` 已被第 1 章
卡牌奖励格占用，`4/5/6` 是历史留洞不许重排）。

| 行 | previewId | 旧 target | 新 target | 备注 |
| :-- | :-- | :-- | :-- | :-- |
| 11 | 8 | 346 | 226 | 1/5 |
| 12 | 9 | 366 | 246 | 2/5 |
| 13 | 10 | 368 | 247 | 3/5 |
| 14 | 11 | 267 | 267（不动） | 4/5 承载格 |
| 17 | 14 | —（新增） | 287 | 5/5 |

`requirePreviewId` 一律保持 `1`（＝通关 10001 后披露），与新的 `requiredCells: [327]` 对齐。
旧 `346/366/368/387` 从此没有任何预告行 ⇒ 不再披露（用户：*「旧的 346 这几个格子就不需要预告了」*）。

## 源表手术方式

`PVP-关卡.xlsx` · 地块预告表（`xl/worksheets/sheet9.xml`）：

- `C11/C12/C13` 是纯数字格（`<v>`，无 `t` 属性）⇒ 只换 `<v>`，样式 `s="6"` 不动；
- 备注列 `F` 是 `t="s"` 共享串 ⇒ 新增 5 条 `<si>` 追加到 `sharedStrings.xml` 末尾（索引
  `2703..2707`），**不改原有 si 文本**（它们可能被别的单元格共用），只把 `F11..F14` 与新增
  `F17` 指向新索引；`sst count/uniqueCount` 同步 `+5`；
- 新增整行 `<row r="17">` 插在 `</sheetData>` 前，`<dimension>` 由 `A1:F16` 改 `A1:F17`。

不 `wb.save()`（会把整簿重排、丢旁支格式）。

## 产物同步（同一脚本内完成）

- `doc/塔防数据配置/json/client/territoryPreview.json`（每行一条的紧凑格式）
- `assets/remoteRef/territoryPreview.json`（`{k,v,c:1}`，每个 token 独占一行，LF）

`doc/塔防数据配置/json/sever/territoryPreview.json` **不动**：它还是第 2 章时代的 6 关链
（`10011/10015/10020`），自 12-07 起就没跟过，属于既有欠账，不在本批范围。

用法：

    python tools/config/patches/update_patrol_preview_cells.py --check
    python tools/config/patches/update_patrol_preview_cells.py --apply

⚠️ 幂等：`C11` 读到 `226` 且 `A17` 已是 `14` 即视为已迁移；读到既不是旧值也不是新值直接报错。
"""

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
XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
SHEET = 'xl/worksheets/sheet9.xml'
SST = 'xl/sharedStrings.xml'

# (行, previewId, 旧 target, 新 target, 备注)
ROWS = [
    (11, 8, 346, 226, '第1章巡逻宝箱1-1（1/5）：通关 10001 后预告，未解锁'),
    (12, 9, 366, 246, '第1章巡逻宝箱1-1（2/5）：通关 10001 后预告，未解锁'),
    (13, 10, 368, 247, '第1章巡逻宝箱1-1（3/5）：通关 10001 后预告，未解锁'),
    (14, 11, 267, 267, '第1章巡逻宝箱1-1（4/5 承载格）：通关 10001 后预告，锁 + 宝箱 + 进度'),
]

NEW_ROW = (17, 14, 287, '第1章巡逻宝箱1-1（5/5）：通关 10001 后预告，未解锁')

CLIENT_JSON = os.path.join(DOC, 'json', 'client', 'territoryPreview.json')
REMOTE_REF = os.path.join(PROJECT, 'assets', 'remoteRef', 'territoryPreview.json')


def read_row(xml, row):
    match = re.search(r'<row r="%d"[^>]*>(.*?)</row>' % row, xml, re.S)
    return match.group(1) if match else None


def read_int_cell(xml, row, column):
    body = read_row(xml, row)
    if body is None:
        return None
    match = re.search(r'<c r="%s%d"[^>]*>\s*<v>(-?\d+)</v>' % (column, row), body)
    return int(match.group(1)) if match else None


def replace_int_cell(xml, row, column, old, new):
    if old == new:
        return xml
    pattern = re.compile(r'(<c r="%s%d"[^>]*>\s*<v>)%d(</v>)' % (column, row, old))
    replaced, count = pattern.subn(r'\g<1>%d\g<2>' % new, xml, count=1)
    if count != 1:
        raise SystemExit('替换 %s%d 失败（%d → %d）' % (column, row, old, new))
    return replaced


def add_shared_strings(sst, texts):
    """在 sst 末尾追加 `texts`，返回 (新 sst 文本, 起始索引)。"""
    head = re.search(r'<sst[^>]*>', sst)
    if not head:
        raise SystemExit('sharedStrings 里找不到 <sst>')
    tag = head.group(0)
    count = int(re.search(r'count="(\d+)"', tag).group(1))
    unique = int(re.search(r'uniqueCount="(\d+)"', tag).group(1))
    start = unique
    extra = ''.join('<si><t>%s</t></si>' % text for text in texts)
    new_tag = re.sub(r'count="\d+"', 'count="%d"' % (count + len(texts)), tag, count=1)
    new_tag = re.sub(r'uniqueCount="\d+"', 'uniqueCount="%d"' % (unique + len(texts)), new_tag, count=1)
    sst = sst.replace(tag, new_tag, 1)
    if not sst.rstrip().endswith('</sst>'):
        raise SystemExit('sharedStrings 结尾不是 </sst>')
    sst = sst.replace('</sst>', extra + '</sst>', 1)
    return sst, start


def rewrite_zip(path, replacements):
    backup = os.path.join(os.environ.get('TEMP', '.'), 'patrol-preview-' + os.path.basename(path))
    shutil.copy2(path, backup)
    tmp_path = path + '.tmp'
    with zipfile.ZipFile(path, 'r') as zin, zipfile.ZipFile(tmp_path, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in replacements:
                data = replacements[item.filename].encode('utf-8')
            zout.writestr(item, data)
    os.replace(tmp_path, path)
    return backup


def patch_xlsx(apply):
    with zipfile.ZipFile(XLSX) as z:
        sheets = {name: z.read(name).decode('utf-8') for name in (SHEET, SST)}
    sheet = sheets[SHEET]
    current = read_int_cell(sheet, 11, 'C')
    has_new_row = read_int_cell(sheet, NEW_ROW[0], 'A') == NEW_ROW[1]
    if current == ROWS[0][3] and has_new_row:
        print('[skip] 源表已经是新格集')
        return False
    if current != ROWS[0][2]:
        raise SystemExit('C11 现在是 %r，既不是 %d 也不是 %d —— 先人工核对'
                         % (current, ROWS[0][2], ROWS[0][3]))
    for row, preview_id, old, new, _ in ROWS:
        got = read_int_cell(sheet, row, 'C')
        if got != old:
            raise SystemExit('C%d 现在是 %r，期望旧值 %d' % (row, got, old))
        print('[plan] C%d（previewId %d）：%d → %d' % (row, preview_id, old, new))
    if has_new_row:
        print('[skip] 新增行 A17 已存在')
    else:
        print('[plan] 新增第 %d 行：previewId %d → %d'
              % (NEW_ROW[0], NEW_ROW[1], NEW_ROW[2]))
    if not apply:
        return True

    # 1) 数值列
    for row, _preview_id, old, new, _ in ROWS:
        sheet = replace_int_cell(sheet, row, 'C', old, new)

    # 2) 备注列：新 si 追加，F11..F14 / F17 指过去
    sst, start = add_shared_strings(sheets[SST], [item[4] for item in ROWS] + [NEW_ROW[3]])
    for offset, (row, _preview_id, _old, _new, _note) in enumerate(ROWS):
        pattern = re.compile(r'(<c r="F%d"[^>]*t="s"[^>]*>\s*<v>)\d+(</v>)' % row)
        sheet, count = pattern.subn(r'\g<1>%d\g<2>' % (start + offset), sheet, count=1)
        if count != 1:
            raise SystemExit('F%d 备注指向失败' % row)

    # 3) 新增整行
    if not has_new_row:
        row, preview_id, target, note = NEW_ROW
        cell = ('<row r="%(r)d" ht="16.5" customHeight="1" spans="1:6">'
                '<c r="A%(r)d" s="6"><v>%(id)d</v></c>'
                '<c r="B%(r)d" s="6"><v>2</v></c>'
                '<c r="C%(r)d" s="6"><v>%(target)d</v></c>'
                '<c r="D%(r)d" s="6"><v>1</v></c>'
                '<c r="E%(r)d" s="6"><v>0</v></c>'
                '<c r="F%(r)d" s="6" t="s"><v>%(sst)d</v></c>'
                '</row>') % {'r': row, 'id': preview_id, 'target': target,
                             'sst': start + len(ROWS)}
        if '</sheetData>' not in sheet:
            raise SystemExit('找不到 </sheetData>')
        sheet = sheet.replace('</sheetData>', cell + '</sheetData>', 1)
        sheet, count = re.subn(r'(<dimension ref="A1:F)\d+(")', r'\g<1>%d\g<2>' % row, sheet, count=1)
        if count != 1:
            raise SystemExit('<dimension> 更新失败')

    backup = rewrite_zip(XLSX, {SHEET: sheet, SST: sst})
    print('[done] %s（备份 %s）' % (os.path.basename(XLSX), backup))
    return True


def patch_client_json(apply):
    text = io.open(CLIENT_JSON, encoding='utf-8', newline='').read()
    nl = '\r\n' if '\r\n' in text else '\n'
    if '"previewId":14' in text:
        print('[skip] client json 已有 previewId 14')
        return False
    for _row, preview_id, old, new, _note in ROWS:
        if old == new:
            continue
        pattern = r'"previewId":%d,"previewType":2,"previewTarget":%d,' % (preview_id, old)
        if pattern not in text:
            raise SystemExit('client json 找不到 previewId %d → %d' % (preview_id, old))
        print('[plan] client previewId %d：%d → %d' % (preview_id, old, new))
    if not apply:
        return True
    for _row, preview_id, old, new, _note in ROWS:
        if old == new:
            continue
        text = text.replace(
            '"previewId":%d,"previewType":2,"previewTarget":%d,' % (preview_id, old),
            '"previewId":%d,"previewType":2,"previewTarget":%d,' % (preview_id, new), 1)
    tail = '"previewCardId":68014}]'
    if tail not in text:
        raise SystemExit('client json 末行不是 previewId 13')
    text = text.replace(
        tail,
        '"previewCardId":68014},%s'
        '{"previewId":14,"previewType":2,"previewTarget":287,'
        '"requirePreviewId":1,"previewCardId":0}]' % nl, 1)
    json.loads(text)
    io.open(CLIENT_JSON, 'w', encoding='utf-8', newline='').write(text)
    print('[done] %s' % CLIENT_JSON)
    return True


def patch_remote_ref(apply):
    text = io.open(REMOTE_REF, encoding='utf-8', newline='').read()
    nl = '\r\n' if '\r\n' in text else '\n'
    if re.search(r'"v":\[.*?\n14,' + re.escape(nl), text, re.S):
        print('[skip] remoteRef 已有 previewId 14')
        return False
    for _row, preview_id, old, new, _note in ROWS:
        if old == new:
            continue
        block = '%s[%s%d,%s2,%s%d,%s1,%s0%s]' % (nl, nl, preview_id, nl, nl, old, nl, nl, nl)
        if block not in text:
            raise SystemExit('remoteRef 找不到 previewId %d 块（%d）' % (preview_id, old))
        print('[plan] remoteRef previewId %d：%d → %d' % (preview_id, old, new))
    if not apply:
        return True
    for _row, preview_id, old, new, _note in ROWS:
        if old == new:
            continue
        text = text.replace(
            '%s[%s%d,%s2,%s%d,%s1,%s0%s]' % (nl, nl, preview_id, nl, nl, old, nl, nl, nl),
            '%s[%s%d,%s2,%s%d,%s1,%s0%s]' % (nl, nl, preview_id, nl, nl, new, nl, nl, nl), 1)
    tail = '%s[%s13,%s2,%s249,%s7,%s68014%s]' % (nl, nl, nl, nl, nl, nl, nl)
    if tail not in text:
        raise SystemExit('remoteRef 末块不是 previewId 13')
    text = text.replace(
        tail,
        tail + ',%s[%s14,%s2,%s287,%s1,%s0%s]' % (nl, nl, nl, nl, nl, nl, nl), 1)
    data = json.loads(text)
    if data['v'][-1] != [14, 2, 287, 1, 0]:
        raise SystemExit('remoteRef 追加结果不对：%r' % (data['v'][-1],))
    io.open(REMOTE_REF, 'w', encoding='utf-8', newline='').write(text)
    print('[done] %s' % REMOTE_REF)
    return True


def main(argv):
    apply = '--apply' in argv
    if not apply and '--check' not in argv:
        raise SystemExit('用 --check 或 --apply')
    changed = [
        patch_xlsx(apply),
        patch_client_json(apply),
        patch_remote_ref(apply),
    ]
    if not any(changed):
        print('无需改动')


if __name__ == '__main__':
    main(sys.argv[1:])
