# -*- coding: utf-8 -*-
"""防御塔（守卫塔）与招募入口的开启条件同步为「通关第 1-7 关解锁」。

需求（2026-12-23）：*「防御塔的开启条件改到了第 7 关后，招募的开放入口也同步开放，同步相关的配置」*。

口径：
  · 源表 `G-功能开启.xlsx` 第 37 行 399「守卫塔」的 `condition` 已被策划改为
    `passCell {"chapter":1,"cellId":93}` / `通关第1-7关解锁`（cellId 93 = 第 1 章第 7 关节点代表格），
    但导出层与运行时表仍是旧的 `chapter2 / cellId 270`（第 20 关）；
  · 招募入口 refId=713（`LayerTowerRecruit`，`belond=3` 右列）的 `condition` 也同步成第 1-7 关，
    `visibleCondition`（`guardsExist 5`）与 `tipShow`（`5级解锁`）保持不变，与 399 的结构一致；
  · 713 行此前只存在于 `assets/remoteRef/open.json`（死文件），源表 / 导表 / 运行时 refSmallAll 都缺行，
    本次一并补齐（字段与 open.json 的 713 行一致），否则运行时读不到招募入口的配置。

同步五层（同 add_fund_entry_open_row.py）：
  1. 源表 `G-功能开启.xlsx`（校验 399 已是目标值；追加 713 行为最后一行）；
  2. `doc/塔防数据配置/json/client/open.json`（改 399；追加 713 整行）；
  3. `doc/塔防数据配置/json/sever/open.json`（改 399；追加 713 的 `{refId, condition}`）；
  4. `assets/remoteRef/open.json`（改 399、713 的 condition）；
  5. `assets/remoteRef/refSmallAll.json` 的 `open` 块（运行时真源：改 399；追加 713 行）。

幂等：所有层已是目标值 ⇒ 全部 `[skip]`。

用法： python tools/config/patches/sync_guards_recruit_unlock_1_7.py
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
BACKUP = os.path.join(PROJECT, 'tmp', 'backup_guards_recruit_1_7')

TARGET_CELL = 93          # 第 1 章第 7 关节点代表格（同 TabChallenge / FeatureStamina 的 1-7 格）
TARGET_TIP = '通关第1-7关解锁'
TARGET_TEXT = '{"chapter":1,"cellId":93}'

GUARDS_REF_ID = 399
RECRUIT_REF_ID = 713


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


def target_condition():
    return [{'param': {'chapter': 1, 'cellId': TARGET_CELL}, 'tip': TARGET_TIP, 'type': 'passCell'}]


def is_target_condition(cond):
    return (
        isinstance(cond, list) and len(cond) == 1
        and cond[0].get('type') == 'passCell'
        and cond[0].get('tip') == TARGET_TIP
        and int(cond[0].get('param', {}).get('chapter', -1)) == 1
        and int(cond[0].get('param', {}).get('cellId', -1)) == TARGET_CELL
    )


def recruit_client_row():
    """与 assets/remoteRef/open.json 既有 713 行同构，只把 condition 换为第 1-7 关。"""
    return {
        'refId': RECRUIT_REF_ID,
        'belond': 3,
        'order': 0,
        'resShowType': [10, 7],
        'url': 'LayerTowerRecruit',
        'type': 2,
        'icon': '图标_主界面_招募',
        'tipShow': '5级解锁',
        'isShowOpen': 0,
        'name': '招募',
        'RDExpr': '',
        'visibleCondition': [{'param': {'value': 5}, 'type': 'guardsExist'}],
        'condition': [{'param': {'chapter': 1, 'cellId': TARGET_CELL}, 'tip': TARGET_TIP, 'type': 'passCell'}],
    }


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


def xml_escape(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def inline(ref, style, value):
    esc = xml_escape(value)
    space = ' xml:space="preserve"' if value != value.strip() else ''
    return '<c r="%s"%s t="inlineStr"><is><t%s>%s</t></is></c>' % (ref, style, space, esc)


def patch_xlsx():
    raw_bytes = io.open(XLSX, 'rb').read()
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        strings = shared_strings(zf)
        sheet = zf.read('xl/worksheets/sheet1.xml').decode('utf-8')

    rows = {}
    last_row = 0
    for m in re.finditer(r'<row\b[^>]*\br="(\d+)"[^>]*>.*?</row>', sheet, re.S):
        no = int(m.group(1))
        last_row = max(last_row, no)
        cells = row_cells(m.group(0))
        ref_id = cell_text(cells.get('A'), strings).strip()
        rows[ref_id] = (no, cells)

    guards = rows.get(str(GUARDS_REF_ID))
    if not guards:
        raise SystemExit('xlsx 找不到 refId=%d（守卫塔）' % GUARDS_REF_ID)
    no, cells = guards
    if not (cell_text(cells.get('R'), strings).strip() == 'passCell'
            and cell_text(cells.get('S'), strings).strip() == TARGET_TEXT
            and cell_text(cells.get('T'), strings).strip() == TARGET_TIP):
        raise SystemExit('xlsx 第 %d 行 refId=%d 的解锁条件不是目标值，请人工核对' % (no, GUARDS_REF_ID))
    print('[skip] xlsx 第 %d 行 refId=%d 已是第 1-7 关条件' % (no, GUARDS_REF_ID))

    if str(RECRUIT_REF_ID) in rows:
        no, cells = rows[str(RECRUIT_REF_ID)]
        if not (cell_text(cells.get('R'), strings).strip() == 'passCell'
                and cell_text(cells.get('S'), strings).strip() == TARGET_TEXT
                and cell_text(cells.get('T'), strings).strip() == TARGET_TIP):
            raise SystemExit('xlsx 第 %d 行 refId=%d 已存在但条件非目标值，请人工核对' % (no, RECRUIT_REF_ID))
        print('[skip] xlsx 第 %d 行已有 refId=%d' % (no, RECRUIT_REF_ID))
        return

    row_no = last_row + 1
    row_xml = (
        '<row r="%d" ht="16.5" spans="1:24">' % row_no
        + '<c r="A%d" s="9"><v>%d</v></c>' % (row_no, RECRUIT_REF_ID)
        + '<c r="B%d" s="9"><v>3</v></c>' % row_no
        + '<c r="C%d" s="9"><v>0</v></c>' % row_no
        + inline('D%d' % row_no, ' s="9"', '[10,7]')
        + inline('E%d' % row_no, ' s="9"', '招募')
        + inline('F%d' % row_no, ' s="6"', 'LayerTowerRecruit')
        + '<c r="G%d" s="9"><v>2</v></c>' % row_no
        + inline('H%d' % row_no, ' s="6"', '图标_主界面_招募')
        + inline('I%d' % row_no, ' s="6"', 'guardsExist')
        + inline('J%d' % row_no, ' s="6"', '{"value":5}')
        + inline('K%d' % row_no, ' s="9"', '5级解锁')
        + '<c r="L%d" s="9"/>' % row_no
        + inline('R%d' % row_no, ' s="6"', 'passCell')
        + inline('S%d' % row_no, ' s="6"', TARGET_TEXT)
        + inline('T%d' % row_no, ' s="9"', TARGET_TIP)
        + '<c r="U%d" s="9"><v>0</v></c>' % row_no
        + inline('V%d' % row_no, ' s="9"', '招募')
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
    print('[ok] xlsx 追加第 %d 行 refId=%d' % (row_no, RECRUIT_REF_ID))


# ---------------- 每行一条的 open.json ----------------
def patch_line_open(path, ref_id, mutator, append_row=None):
    raw = io.open(path, encoding='utf-8', newline='').read()
    raw_lines = raw.split('\n')
    changed = False
    found = False
    for idx, line in enumerate(raw_lines):
        stripped = line.strip()
        if not stripped.startswith('{'):
            continue
        # 最后一行可能带数组收尾 `}]` 或 `},`，先剥掉后缀再解析，回写时原样拼回去。
        suffix = ''
        body = stripped
        while body.endswith(',') or body.endswith(']'):
            suffix = body[-1] + suffix
            body = body[:-1]
        try:
            obj = json.loads(body)
        except ValueError:
            continue
        if int(obj.get('refId', -1)) != ref_id:
            continue
        found = True
        before = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
        mutator(obj)
        after = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
        if before != after:
            raw_lines[idx] = after + suffix
            changed = True
    if not found and append_row is not None:
        trailing_newline = raw.endswith('\n')
        trimmed = raw.rstrip('\n')
        if not trimmed.rstrip().endswith(']'):
            raise SystemExit('%s 不是 JSON 数组文件结尾' % path)
        new_row = json.dumps(append_row, ensure_ascii=False, separators=(',', ':'))
        body = trimmed.rstrip()
        updated = body[:-1] + ',\n' + new_row + ']' + ('\n' if trailing_newline else '')
        json.loads(updated)
        backup(path)
        io.open(path, 'w', encoding='utf-8', newline='').write(updated)
        print('[ok] %s 追加 refId=%d' % (path, ref_id))
        return
    if changed:
        updated = '\n'.join(raw_lines)
        json.loads(updated)
        backup(path)
        io.open(path, 'w', encoding='utf-8', newline='').write(updated)
        print('[ok] %s 更新 refId=%d 的 condition' % (path, ref_id))
    else:
        print('[skip] %s refId=%d 已是目标值' % (path, ref_id))


def set_condition(obj):
    obj['condition'] = target_condition()


# ---------------- refSmallAll.json ----------------
def patch_small_all():
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    kind = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    if kind != raw:
        raise SystemExit('refSmallAll.json 往返与原文不一致，停止写盘')
    block = data.get('open')
    keys = block['k']
    ref_at = keys.index('refId')
    cond_at = keys.index('condition')

    by_id = {}
    for row in block['v']:
        by_id[int(row[ref_at])] = row

    guards = by_id.get(GUARDS_REF_ID)
    if guards is None:
        raise SystemExit('refSmallAll open 块没有 refId=%d' % GUARDS_REF_ID)
    if guards[cond_at] == target_condition():
        print('[skip] refSmallAll.json refId=%d 已是目标值' % GUARDS_REF_ID)
    else:
        guards[cond_at] = target_condition()
        print('[ok] refSmallAll.json 更新 refId=%d 的 condition' % GUARDS_REF_ID)

    if RECRUIT_REF_ID in by_id:
        rec = by_id[RECRUIT_REF_ID]
        if rec[cond_at] != target_condition():
            rec[cond_at] = target_condition()
            print('[ok] refSmallAll.json 更新 refId=%d 的 condition' % RECRUIT_REF_ID)
        else:
            print('[skip] refSmallAll.json 已有 refId=%d' % RECRUIT_REF_ID)
    else:
        values = {
            'refId': RECRUIT_REF_ID,
            'belond': 3,
            'order': 0,
            'resShowType': [10, 7],
            'visibleCondition': [{'param': {'value': 5}, 'type': 'guardsExist'}],
            'condition': [{'param': {'cellId': TARGET_CELL, 'chapter': 1}, 'tip': TARGET_TIP, 'type': 'passCell'}],
            'type': 2,
            'url': 'LayerTowerRecruit',
            'name': '招募',
            'RDExpr': '',
            'tipShow': '5级解锁',
            'icon': '图标_主界面_招募',
            'isShowOpen': 0,
            'preResId': None,
            'ShowPreResId': None,
            'tlRDResId': None,
        }
        unknown = [k for k in keys if k not in values]
        if unknown:
            raise SystemExit('refSmallAll open 块出现未识别列：%s' % unknown)
        block['v'].append([values[k] for k in keys])
        print('[ok] refSmallAll.json open 块追加 refId=%d' % RECRUIT_REF_ID)

    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    if text == raw:
        return
    backup(SMALL_ALL)
    io.open(SMALL_ALL, 'w', encoding='utf-8', newline='').write(text)


def main():
    patch_xlsx()
    patch_line_open(CLIENT_OPEN, GUARDS_REF_ID, set_condition)
    patch_line_open(CLIENT_OPEN, RECRUIT_REF_ID, set_condition, append_row=recruit_client_row())
    patch_line_open(SERVER_OPEN, GUARDS_REF_ID, set_condition)
    patch_line_open(SERVER_OPEN, RECRUIT_REF_ID, set_condition,
                    append_row={'refId': RECRUIT_REF_ID, 'condition': target_condition()})
    patch_line_open(REMOTE_OPEN, GUARDS_REF_ID, set_condition)
    patch_line_open(REMOTE_OPEN, RECRUIT_REF_ID, set_condition, append_row=recruit_client_row())
    patch_small_all()


if __name__ == '__main__':
    main()
