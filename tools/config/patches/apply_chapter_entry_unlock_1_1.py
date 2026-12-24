# -*- coding: utf-8 -*-
"""章节入口（`open` 表 refId=712）显示门槛：通过 1-9 格子 → 通过 1-1 格子。

用户 2026-12-23：*「章节按钮从原第1-9解锁激活，改成第1-1（passcell id 328）通过后就展示出来，同步相关的配置表」*。

口径：
  · 条件仍走 `visibleCondition[0]`（显示闸），类型 `passCell` 不变；
  · 参数 `cellId` 47 → 328（`chapter_01.json` 里 1-1 的节点代表格，`configId=10001` 唯一带 `buildingId=69004` 的格）；
  · 文案 `tipShow` 一并从「通关第1章第9关后显示」→「通关第1章第1关后显示」。

同步四层（同 apply_open_cell_conditions.py）：
  1. 源表 `G-功能开启.xlsx`（sheet1 功能开启第 82 行：J=显示条件参数、K=未解锁提示）；
  2. `doc/塔防数据配置/json/client/open.json`；
  3. `assets/remoteRef/open.json`（死文件，排障口径）；
  4. `assets/remoteRef/refSmallAll.json` 的 `open` 块（运行时真源）。

幂等：四处都已是目标值 ⇒ 全部 `[skip]`。

用法： python tools/config/patches/apply_chapter_entry_unlock_1_1.py
"""
import html
import io
import json
import os
import re
import shutil
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
POW = os.path.abspath(os.path.join(PROJECT, '..'))
XLSX = os.path.join(POW, 'doc', '塔防数据配置', 'G-功能开启.xlsx')
CLIENT_OPEN = os.path.join(POW, 'doc', '塔防数据配置', 'json', 'client', 'open.json')
REMOTE_OPEN = os.path.join(PROJECT, 'assets', 'remoteRef', 'open.json')
SMALL_ALL = os.path.join(PROJECT, 'assets', 'remoteRef', 'refSmallAll.json')
BACKUP = os.path.join(PROJECT, 'tmp', 'backup_chapter_entry_1_1')

REF_ID = 712
OLD_CELL = 47
NEW_CELL = 328
OLD_TIP = '通关第1章第9关后显示'
NEW_TIP = '通关第1章第1关后显示'
OLD_XLSX_TIP = '通关关卡 1-9 后解锁 '
NEW_XLSX_TIP = NEW_TIP
NEW_PARAM_TEXT = json.dumps({'chapter': 1, 'cellId': NEW_CELL}, ensure_ascii=False, separators=(',', ':'))
OLD_PARAM_TEXT = json.dumps({'chapter': 1, 'cellId': OLD_CELL}, ensure_ascii=False, separators=(',', ':'))


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


# ---------------- xlsx ----------------
def xml_escape(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def parse_row_cells(row_xml):
    cells = {}
    for m in re.finditer(r'<c\b[^>]*\br="([A-Z]+)\d+"[^>]*?(?:/>|>.*?</c>)', row_xml, re.S):
        cells[m.group(1)] = m.group(0)
    return cells


def cell_text(cell_xml, strings):
    if cell_xml is None:
        return ''
    if 't="s"' in cell_xml:
        m = re.search(r'<v>(\d+)</v>', cell_xml)
        return strings[int(m.group(1))] if m else ''
    texts = re.findall(r'<t[^>]*>(.*?)</t>', cell_xml, re.S)
    if texts:
        return html.unescape(''.join(texts))
    m = re.search(r'<v>(.*?)</v>', cell_xml, re.S)
    return m.group(1) if m else ''


def shared_strings(zf):
    xml = zf.read('xl/sharedStrings.xml').decode('utf-8')
    return [html.unescape(''.join(re.findall(r'<t[^>]*>(.*?)</t>', si, re.S)))
            for si in re.findall(r'<si>(.*?)</si>', xml, re.S)]


def make_inline_cell(ref, style, value):
    space = ' xml:space="preserve"' if value != value.strip() else ''
    return '<c r="%s"%s t="inlineStr"><is><t%s>%s</t></is></c>' % (ref, style, space, xml_escape(value))


def set_cell(row_xml, row_no, cells, col, value):
    ref = '%s%d' % (col, row_no)
    old = cells.get(col)
    if old is None:
        raise SystemExit('xlsx 里 %s 格不存在，拒绝盲插' % ref)
    m = re.search(r'\bs="(\d+)"', old)
    style = ' s="%s"' % m.group(1) if m else ''
    new = make_inline_cell(ref, style, value)
    if old == new:
        return row_xml, False
    return row_xml.replace(old, new, 1), True


def patch_xlsx():
    raw_bytes = io.open(XLSX, 'rb').read()
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        strings = shared_strings(zf)
        sheet1 = zf.read('xl/worksheets/sheet1.xml').decode('utf-8')

    row_match = None
    row_no = None
    for m in re.finditer(r'<row\b[^>]*>.*?</row>', sheet1, re.S):
        rx = m.group(0)
        no = int(re.search(r'<row\b[^>]*\br="(\d+)"', rx).group(1))
        cells = parse_row_cells(rx)
        if cell_text(cells.get('A'), strings).strip() == str(REF_ID):
            row_match, row_no = m, no
            break
    if row_match is None:
        raise SystemExit('xlsx 里找不到 refId=%d' % REF_ID)

    cells = parse_row_cells(row_match.group(0))
    old_param = cell_text(cells.get('J'), strings).strip()
    old_tip = cell_text(cells.get('K'), strings)
    if old_param == NEW_PARAM_TEXT and old_tip == NEW_XLSX_TIP:
        print('[skip] xlsx refId=%d 已是目标值' % REF_ID)
        return
    if old_param not in (OLD_PARAM_TEXT, NEW_PARAM_TEXT):
        raise SystemExit('xlsx refId=%d 的 J 列参数非预期：%s' % (REF_ID, old_param))
    if old_tip not in (OLD_XLSX_TIP, NEW_XLSX_TIP):
        raise SystemExit('xlsx refId=%d 的 K 列提示非预期：%r' % (REF_ID, old_tip))

    row_xml = row_match.group(0)
    changed = False
    for col, value in (('J', NEW_PARAM_TEXT), ('K', NEW_XLSX_TIP)):
        if cell_text(cells.get(col), strings).strip() == value.strip():
            continue
        row_xml, did = set_cell(row_xml, row_no, cells, col, value)
        changed = changed or did
    if not changed:
        print('[skip] xlsx refId=%d 已是目标值' % REF_ID)
        return

    sheet1 = sheet1[:row_match.start()] + row_xml + sheet1[row_match.end():]
    backup(XLSX)
    tmp_path = XLSX + '.tmp'
    with zipfile.ZipFile(tmp_path, 'w') as out:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zin:
            for info in zin.infolist():
                if info.filename == 'xl/worksheets/sheet1.xml':
                    out.writestr(info, sheet1.encode('utf-8'))
                else:
                    out.writestr(info, zin.read(info.filename))
    shutil.move(tmp_path, XLSX)
    print('[ok] xlsx 第 %d 行 → %s / %s' % (row_no, NEW_PARAM_TEXT, NEW_XLSX_TIP))


# ---------------- open.json（一行一条，两副本同源） ----------------
def patch_open_json(path):
    raw = io.open(path, encoding='utf-8', newline='').read()
    lines = raw.split('\n')
    changed = False
    out_lines = []
    for line in lines:
        if not line.strip() or '"refId":%d' % REF_ID not in line:
            out_lines.append(line)
            continue
        prefix = '[' if line.startswith('[') else ''
        body = line[len(prefix):]
        suffix = ''
        if body.endswith(']'):
            suffix = ']'
            body = body[:-1]
        elif body.endswith(','):
            suffix = ','
            body = body[:-1]
        row = json.loads(body)
        if row.get('refId') != REF_ID:
            out_lines.append(line)
            continue
        cond = (row.get('visibleCondition') or [{}])[0]
        param = cond.get('param') or {}
        if param.get('cellId') != NEW_CELL:
            if cond.get('type') != 'passCell' or param.get('chapter') != 1 or param.get('cellId') != OLD_CELL:
                raise SystemExit('%s refId=%d 条件非预期：%s' % (path, REF_ID, cond))
            param['cellId'] = NEW_CELL
            cond['param'] = param
            changed = True
        if row.get('tipShow') != NEW_TIP:
            if row.get('tipShow') != OLD_TIP:
                raise SystemExit('%s refId=%d tipShow 非预期：%s' % (path, REF_ID, row.get('tipShow')))
            row['tipShow'] = NEW_TIP
            changed = True
        body = json.dumps(row, ensure_ascii=False, separators=(',', ':'))
        out_lines.append(prefix + body + suffix)
    if not changed:
        print('[skip] %s 已是目标值' % path)
        return
    backup(path)
    io.open(path, 'w', encoding='utf-8', newline='').write('\n'.join(out_lines))
    print('[ok] %s refId=%d 已同步' % (path, REF_ID))


# ---------------- refSmallAll.json ----------------
def patch_small_all():
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    block = data.get('open')
    if not block or 'k' not in block or 'v' not in block:
        raise SystemExit('refSmallAll.json 里没有 open 块')
    keys = block['k']
    i_ref, i_vis, i_tip = keys.index('refId'), keys.index('visibleCondition'), keys.index('tipShow')
    changed = False
    for row in block['v']:
        if int(row[i_ref]) != REF_ID:
            continue
        vis = row[i_vis] or []
        cond = vis[0] if vis else {}
        param = cond.get('param') or {}
        if param.get('cellId') != NEW_CELL:
            if cond.get('type') != 'passCell' or param.get('chapter') != 1 or param.get('cellId') != OLD_CELL:
                raise SystemExit('refSmallAll open refId=%d 条件非预期：%s' % (REF_ID, cond))
            param['cellId'] = NEW_CELL
            cond['param'] = param
            changed = True
        if row[i_tip] != NEW_TIP:
            if row[i_tip] != OLD_TIP:
                raise SystemExit('refSmallAll open refId=%d tipShow 非预期：%s' % (REF_ID, row[i_tip]))
            row[i_tip] = NEW_TIP
            changed = True
    if not changed:
        print('[skip] refSmallAll.json open 块已是目标值')
        return
    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    if json.dumps(json.loads(text), ensure_ascii=False, indent=0, separators=(',', ':')) != text:
        raise SystemExit('refSmallAll.json 往返不自洽，停止写盘')
    backup(SMALL_ALL)
    io.open(SMALL_ALL, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] refSmallAll.json open 块 refId=%d 已同步' % REF_ID)


def main():
    patch_xlsx()
    patch_open_json(CLIENT_OPEN)
    patch_open_json(REMOTE_OPEN)
    patch_small_all()


if __name__ == '__main__':
    main()
