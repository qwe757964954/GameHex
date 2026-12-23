# -*- coding: utf-8 -*-
"""角色系统（`open` 表 refId=2 / `TabRoleMain`）解锁条件：通过第一个巡逻宝箱 → 完成卡牌升级引导。

用户 2026-12-22：「底部菜单栏的解锁显示的条件改为完成卡牌升级引导」。

映射口径：
  · 新增条件类型 `guideStep`（已登记 `tools/config/config_enums.json` 的 `ZCEntranceConditionType`）：
    `param.stepId` = 新手引导主链步骤号；「完成卡牌升级引导」= 主链 `5-3`（卡牌升级）已完成。
  · 只动四格：`K = tipShow`、`R = condition#type`、`S = condition#param`、`T = condition#tip`。
    `visibleCondition`（I/J = 通过 1-1 格子显示）不动：入口还是打完 1-1 就露面，只是锁着的提示
    改成「完成卡牌升级引导解锁」，且完成 5-3 后立刻解放底栏角色页签并触发解锁弹窗。

同步四层：
  1. 源表 `G-功能开启.xlsx`（sheet1 功能开启 + sheet2 类型参考补 guideStep 行）；
  2. `doc/塔防数据配置/json/client/open.json`；
  3. `assets/remoteRef/open.json`（死文件，排障口径）；
  4. `assets/remoteRef/refSmallAll.json` 的 `open` 块（运行时真源）。

幂等：四处都已是目标值 ⇒ 全部 `[skip]`。

用法： python tools/config/patches/apply_role_unlock_guide_step.py
"""
import io
import json
import os
import re
import shutil
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
POW = os.path.abspath(os.path.join(PROJECT, '..'))
XLSX = os.path.join(POW, 'doc', '塔防数据配置', 'G-功能开启.xlsx')
CLIENT_OPEN = os.path.join(POW, 'doc', '塔防数据配置', 'json', 'client', 'open.json')
REMOTE_OPEN = os.path.join(PROJECT, 'assets', 'remoteRef', 'open.json')
SMALL_ALL = os.path.join(PROJECT, 'assets', 'remoteRef', 'refSmallAll.json')
BACKUP = os.path.join(PROJECT, 'tmp', 'backup_role_unlock_guide_step')

REF_ID = 2
URL = 'TabRoleMain'
NEW_TIP = '完成卡牌升级引导解锁'
NEW_TYPE = 'guideStep'
NEW_PARAM = {'stepId': '5-3'}
NEW_PARAM_TEXT = json.dumps(NEW_PARAM, ensure_ascii=False, separators=(',', ':'))


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


# ---------------- xlsx ----------------
def xml_escape(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def shared_strings(zf):
    xml = zf.read('xl/sharedStrings.xml').decode('utf-8')
    return [''.join(re.findall(r'<t[^>]*>(.*?)</t>', si, re.S)).replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&')
            for si in re.findall(r'<si>(.*?)</si>', xml, re.S)]


def cell_text(cell_xml, strings):
    if cell_xml is None:
        return ''
    if 't="s"' in cell_xml:
        m = re.search(r'<v>(\d+)</v>', cell_xml)
        return strings[int(m.group(1))] if m else ''
    texts = re.findall(r'<t[^>]*>(.*?)</t>', cell_xml, re.S)
    if texts:
        return ''.join(texts).replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&')
    m = re.search(r'<v>(.*?)</v>', cell_xml, re.S)
    return m.group(1) if m else ''


def find_role_row(sheet_xml, strings):
    for m in re.finditer(r'<row\b[^>]*>.*?</row>', sheet_xml, re.S):
        rx = m.group(0)
        row_no = int(re.search(r'<row\b[^>]*\br="(\d+)"', rx).group(1))
        cells = parse_row_cells(rx)
        if cell_text(cells.get('A'), strings).strip() == str(REF_ID) and cell_text(cells.get('F'), strings).strip() == URL:
            return row_no, cells
    raise SystemExit('表里找不到 refId=%d / url=%s 那一行' % (REF_ID, URL))


def parse_row_cells(row_xml):
    cells = {}
    for m in re.finditer(r'<c\b[^>]*\br="([A-Z]+)\d+"[^>]*?(?:/>|>.*?</c>)', row_xml, re.S):
        cells[m.group(1)] = m.group(0)
    return cells


def make_inline_cell(ref, style_attr, value):
    space = ' xml:space="preserve"' if value != value.strip() else ''
    return '<c r="%s"%s t="inlineStr"><is><t%s>%s</t></is></c>' % (
        ref, style_attr, space, xml_escape(value))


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
        sheet2 = zf.read('xl/worksheets/sheet2.xml').decode('utf-8')

    row_no, cells = find_role_row(sheet1, strings)
    updates = {'K': NEW_TIP, 'R': NEW_TYPE, 'S': NEW_PARAM_TEXT, 'T': NEW_TIP}
    changed = False
    row_match = None
    for m in re.finditer(r'<row\b[^>]*>.*?</row>', sheet1, re.S):
        if int(re.search(r'<row\b[^>]*\br="(\d+)"', m.group(0)).group(1)) == row_no:
            row_match = m
            break
    row_xml = row_match.group(0)
    for col, value in updates.items():
        row_xml, did = set_cell(row_xml, row_no, cells, col, value)
        changed = changed or did
    if row_xml != row_match.group(0):
        sheet1 = sheet1[:row_match.start()] + row_xml + sheet1[row_match.end():]
        changed = True

    if '<t>guideStep</t>' not in sheet2:
        existing_rows = re.findall(r'<row\b[^>]*\br="(\d+)"', sheet2)
        next_row = max((int(r) for r in existing_rows), default=0) + 1
        extra = (
            '<row r="%d"><c r="A%d" t="inlineStr"><is><t>guideStep</t></is></c>'
            '<c r="B%d" t="inlineStr"><is><t>%s</t></is></c>'
            '<c r="C%d" t="inlineStr"><is><t>新手引导步骤完成：stepId=引导步骤号（如 5-3 = 完成卡牌升级引导）</t></is></c></row>'
            % (next_row, next_row, next_row, xml_escape(NEW_PARAM_TEXT), next_row)
        )
        sheet2 = sheet2.replace('</sheetData>', extra + '</sheetData>', 1)
        sheet2 = re.sub(r'<dimension ref="A1:C\d+"\s*/>', '<dimension ref="A1:C%d" />' % next_row, sheet2, count=1)
        changed = True

    if not changed:
        print('[skip] xlsx 第 %d 行已是目标值' % row_no)
        return

    backup(XLSX)
    tmp_path = XLSX + '.tmp'
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    with zipfile.ZipFile(tmp_path, 'w') as out:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zin:
            for info in zin.infolist():
                if info.filename == 'xl/worksheets/sheet1.xml':
                    out.writestr(info, sheet1.encode('utf-8'))
                elif info.filename == 'xl/worksheets/sheet2.xml':
                    out.writestr(info, sheet2.encode('utf-8'))
                else:
                    out.writestr(info, zin.read(info.filename))
    last_error = None
    for _ in range(5):
        try:
            os.replace(tmp_path, XLSX)
            last_error = None
            break
        except PermissionError as error:
            last_error = error
            time.sleep(1)
    if last_error is not None:
        raise SystemExit('G-功能开启.xlsx 被占用（请先关闭 Excel/WPS 后重跑）：%s' % last_error)
    print('[ok] G-功能开启.xlsx 第 %d 行 → %s / %s' % (row_no, NEW_TYPE, NEW_PARAM_TEXT))


# ---------------- open.json（一行一条，两副本同源） ----------------
def patch_open_json(path):
    raw = io.open(path, encoding='utf-8', newline='').read()
    lines = raw.split('\n')
    target_cond = [{'param': dict(NEW_PARAM), 'tip': NEW_TIP, 'type': NEW_TYPE}]
    changed = False
    out_lines = []
    for line in lines:
        if not line.strip() or '"refId":%d,' % REF_ID not in line or '"%s"' % URL not in line:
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
        if row.get('tipShow') == NEW_TIP and row.get('condition') == target_cond:
            out_lines.append(line)
            continue
        row['tipShow'] = NEW_TIP
        row['condition'] = target_cond
        out_lines.append(prefix + json.dumps(row, ensure_ascii=False, separators=(',', ':')) + suffix)
        changed = True
    if not changed:
        print('[skip] %s 已是目标值' % os.path.relpath(path, PROJECT))
        return
    backup(path)
    io.open(path, 'w', encoding='utf-8', newline='').write('\n'.join(out_lines))
    print('[ok] %s' % os.path.relpath(path, PROJECT))


# ---------------- refSmallAll.json ----------------
def patch_small_all():
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    block = data.get('open')
    if not block or 'k' not in block or 'v' not in block:
        raise SystemExit('refSmallAll.json 里没有 open 块')
    keys = block['k']
    i_url, i_tip, i_cond = keys.index('url'), keys.index('tipShow'), keys.index('condition')
    row = None
    for item in block['v']:
        if item[i_url] == URL:
            row = item
            break
    if row is None:
        raise SystemExit('open 块里没有 url=%s 的行' % URL)
    condition = [{'param': dict(NEW_PARAM), 'tip': NEW_TIP, 'type': NEW_TYPE}]
    if row[i_cond] == condition and row[i_tip] == NEW_TIP:
        print('[skip] refSmallAll.json open 块已是目标值')
        return
    row[i_cond] = condition
    row[i_tip] = NEW_TIP
    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    if json.dumps(json.loads(text), ensure_ascii=False, indent=0, separators=(',', ':')) != text:
        raise SystemExit('refSmallAll.json 往返不自洽，停止写盘')
    backup(SMALL_ALL)
    io.open(SMALL_ALL, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] refSmallAll.json open 块（%d 字符 → %d 字符）' % (len(raw), len(text)))


def main():
    patch_xlsx()
    patch_open_json(CLIENT_OPEN)
    patch_open_json(REMOTE_OPEN)
    patch_small_all()


if __name__ == '__main__':
    main()
