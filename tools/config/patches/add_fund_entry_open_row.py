# -*- coding: utf-8 -*-
"""成长基金入口（`open` 表新增 refId=714）：通过第 1 章格子 252 后才解锁。

需求（2026-12-23）：*「功能开启调整：成长基金通过格子 252 后再解锁」*。

口径（与章节入口 712 同型，入口没有「压暗挂锁」形态 ⇒ 走 visibleCondition 显示闸）：
  · `belond=0`（不是左右入口列的一格，也不长图标），`type=2`（纯条件载体）；
  · `visibleCondition = [{type: "passCell", param: {chapter: 1, cellId: 252}}]`
    —— cellId 252 是 `chapter_01.json` 第 1 章第 4 关（configId=10004）唯一带 buildingId 的节点代表格；
  · `condition=[]`（没有压暗挂锁形态），`tipShow`「通关第4关解锁」；
  · `name` =「成长基金」，客户端 `FundEntryGate` 按 refId=714 取行。

同步四层（同 apply_chapter_entry_unlock_1_1.py）：
  1. 源表 `G-功能开启.xlsx`（sheet1 追加第 83 行）；
  2. `doc/塔防数据配置/json/client/open.json`；
  3. `doc/塔防数据配置/json/sever/open.json`（服务端只留 refId + condition）；
  4. `assets/remoteRef/open.json`（死文件，排障口径）；
  5. `assets/remoteRef/refSmallAll.json` 的 `open` 块（运行时真源）。

幂等：所有层已是目标值 ⇒ 全部 `[skip]`。

用法： python tools/config/patches/add_fund_entry_open_row.py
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
SERVER_OPEN = os.path.join(POW, 'doc', '塔防数据配置', 'json', 'sever', 'open.json')
REMOTE_OPEN = os.path.join(PROJECT, 'assets', 'remoteRef', 'open.json')
SMALL_ALL = os.path.join(PROJECT, 'assets', 'remoteRef', 'refSmallAll.json')
BACKUP = os.path.join(PROJECT, 'tmp', 'backup_fund_entry_714')

REF_ID = 714
NAME = '成长基金'
TIP = '通关第4关解锁'
CONDITION_TEXT = '{"chapter":1,"cellId":252}'
VISIBLE_CONDITION = [{"param": {"cellId": 252, "chapter": 1}, "type": "passCell"}]


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


def client_row():
    return {
        'refId': REF_ID,
        'belond': 0,
        'order': 0,
        'resShowType': [10, 7],
        'type': 2,
        'tipShow': TIP,
        'name': NAME,
        'visibleCondition': [{'param': {'cellId': 252, 'chapter': 1}, 'type': 'passCell'}],
        'condition': [],
    }


def xml_escape(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


# ---------------- xlsx ----------------
def row_cells(row_xml):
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


def inline(ref, style, value):
    esc = xml_escape(value)
    space = ' xml:space="preserve"' if value != value.strip() else ''
    return '<c r="%s"%s t="inlineStr"><is><t%s>%s</t></is></c>' % (ref, style, space, esc)


def patch_xlsx():
    raw_bytes = io.open(XLSX, 'rb').read()
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        strings = shared_strings(zf)
        sheet = zf.read('xl/worksheets/sheet1.xml').decode('utf-8')

    existing = None
    last_row = 0
    for m in re.finditer(r'<row\b[^>]*\br="(\d+)"[^>]*>.*?</row>', sheet, re.S):
        no = int(m.group(1))
        last_row = max(last_row, no)
        cells = row_cells(m.group(0))
        if cell_text(cells.get('A'), strings).strip() == str(REF_ID):
            existing = (no, m.group(0), cells)
            break

    if existing:
        no, row_xml, cells = existing
        checks = (
            cell_text(cells.get('B'), strings).strip() == '0'
            and cell_text(cells.get('G'), strings).strip() == '2'
            and cell_text(cells.get('I'), strings).strip() == 'passCell'
            and cell_text(cells.get('J'), strings).strip() == CONDITION_TEXT
            and cell_text(cells.get('K'), strings).strip() == TIP
            and cell_text(cells.get('V'), strings).strip() == NAME
        )
        if not checks:
            raise SystemExit('xlsx 第 %d 行 refId=%d 已存在但字段非目标值，请人工核对' % (no, REF_ID))
        print('[skip] xlsx 第 %d 行已是 refId=%d' % (no, REF_ID))
        return

    row_no = last_row + 1
    row_xml = (
        '<row r="%d" ht="16.5" spans="1:24">' % row_no
        + '<c r="A%d" s="9"><v>%d</v></c>' % (row_no, REF_ID)
        + '<c r="B%d" s="9"><v>0</v></c>' % row_no
        + '<c r="C%d" s="9"><v>0</v></c>' % row_no
        + inline('D%d' % row_no, ' s="9"', '[10,7]')
        + inline('E%d' % row_no, ' s="9"', NAME)
        + '<c r="F%d" s="9"/>' % row_no
        + '<c r="G%d" s="9"><v>2</v></c>' % row_no
        + '<c r="H%d" s="9"/>' % row_no
        + inline('I%d' % row_no, ' s="6"', 'passCell')
        + inline('J%d' % row_no, ' s="6"', CONDITION_TEXT)
        + inline('K%d' % row_no, ' s="9"', TIP)
        + '<c r="L%d" s="9"/>' % row_no
        + '<c r="R%d" s="9"/>' % row_no
        + '<c r="T%d" s="9"/>' % row_no
        + inline('V%d' % row_no, ' s="9"', NAME)
        + '<c r="W%d" s="9"/>' % row_no
        + '<c r="X%d" s="9"/>' % row_no
        + '</row>'
    )

    if '</sheetData>' not in sheet:
        raise SystemExit('xlsx sheet1 没有 </sheetData>')
    sheet = sheet.replace('</sheetData>', row_xml + '</sheetData>', 1)
    sheet = re.sub(r'<dimension ref="A1:([A-Z]+)(\d+)"/>',
                   lambda m: '<dimension ref="A1:%s%d"/>' % (m.group(1), row_no),
                   sheet, count=1)

    backup(XLSX)
    tmp_path = XLSX + '.tmp'
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    with zipfile.ZipFile(tmp_path, 'w') as out:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zin:
            for info in zin.infolist():
                if info.filename == 'xl/worksheets/sheet1.xml':
                    out.writestr(info, sheet.encode('utf-8'))
                else:
                    out.writestr(info, zin.read(info.filename))
    shutil.move(tmp_path, XLSX)
    print('[ok] xlsx 追加第 %d 行 refId=%d' % (row_no, REF_ID))


# ---------------- 单行一条的 open.json ----------------
def patch_open_json(path, row):
    raw = io.open(path, encoding='utf-8', newline='').read()
    rows = json.loads(raw)
    for item in rows:
        if int(item.get('refId', -1)) == REF_ID:
            if path.endswith('client\\open.json') or path.endswith('client/open.json'):
                if item != row:
                    raise SystemExit('%s refId=%d 已存在但内容不一致：%s' % (path, REF_ID, item))
            elif item.get('condition') != []:
                raise SystemExit('%s refId=%d 已存在但 condition 非空' % (path, REF_ID))
            print('[skip] %s 已有 refId=%d' % (path, REF_ID))
            return

    trimmed = raw.rstrip('\r\n')
    trailing = raw[len(trimmed):]
    if not trimmed.endswith(']'):
        raise SystemExit('%s 不是 JSON 数组文件结尾' % path)
    new_row = json.dumps(row, ensure_ascii=False, separators=(',', ':'))
    updated = trimmed[:-1] + ',\n' + new_row + ']' + trailing
    json.loads(updated)
    backup(path)
    io.open(path, 'w', encoding='utf-8', newline='').write(updated)
    print('[ok] %s 追加 refId=%d' % (path, REF_ID))


# ---------------- refSmallAll.json ----------------
def patch_small_all():
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    block = data.get('open')
    if not block or 'k' not in block or 'v' not in block:
        raise SystemExit('refSmallAll.json 里没有 open 块')
    keys = block['k']
    for row in block['v']:
        if int(row[keys.index('refId')]) == REF_ID:
            print('[skip] refSmallAll.json open 块已有 refId=%d' % REF_ID)
            return
    values = {
        'refId': REF_ID,
        'belond': 0,
        'order': 0,
        'resShowType': [10, 7],
        'visibleCondition': [{'param': {'cellId': 252, 'chapter': 1}, 'type': 'passCell'}],
        'condition': [],
        'type': 2,
        'url': None,
        'name': NAME,
        'RDExpr': None,
        'tipShow': TIP,
        'icon': None,
        'isShowOpen': None,
        'preResId': None,
        'ShowPreResId': None,
        'tlRDResId': None,
    }
    unknown = [k for k in keys if k not in values]
    if unknown:
        raise SystemExit('refSmallAll open 块出现未识别列：%s' % unknown)
    block['v'].append([values[k] for k in keys])
    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    if json.dumps(json.loads(text), ensure_ascii=False, indent=0, separators=(',', ':')) != text:
        raise SystemExit('refSmallAll.json 往返不自洽，停止写盘')
    backup(SMALL_ALL)
    io.open(SMALL_ALL, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] refSmallAll.json open 块追加 refId=%d' % REF_ID)


def main():
    patch_xlsx()
    row = client_row()
    patch_open_json(CLIENT_OPEN, row)
    patch_open_json(REMOTE_OPEN, row)
    patch_open_json(SERVER_OPEN, {'refId': REF_ID, 'condition': []})
    patch_small_all()


if __name__ == '__main__':
    main()
