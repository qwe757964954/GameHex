# -*- coding: utf-8 -*-
"""水手菇预告（格子 249，previewId 13）改为「332（分裂菇）解锁后才展示」。

用户 2026-12-18：「格子id249的【水手菇】的预告在格子id 332【分裂菇】解锁后才展示，修改相关的配置源表」。

口径（见 `TerritoryPreview.ts` `territoryPreviewRuleCells`）：
- `requirePreviewId` 指向另一条预告时，要等那条预告的目标「已激活/通关」才披露；
- 地块型前置（type=2）的 ready = `isCellActivated(target)`，调用方传的是
  `progress.isCellUnlocked(cellId) || progress.isAreaPassed(cellId)`（TerritoryModel.ts:2075）
  ⇒ 249 的前置从 7（第 2 关 10002）改成 12（target=332 格，本身要等 10002 通关）：
  332 一解锁/通关，249 的预告才出现。

做法（幂等，zip 级手术不动整表排版）：
1. `PVP-关卡.xlsx` 的 `地块预告表`（sheet9.xml）：
   - 第 16 行 D 列（requirePreviewId）7 → 12；
   - 同格 F16 备注（sharedStrings 独立 si）同步改文案。
2. 按源表重写 `json/client/territoryPreview.json` 与 `assets/remoteRef/territoryPreview.json`
   （sever 那份是另一套关卡行、没有 249/332，不写）。

用法：python tools/config/patches/preview_249_after_332.py [--dry-run]
"""
import io
import json
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
POW = os.path.abspath(os.path.join(PROJECT, '..'))
DOC = os.path.join(POW, 'doc', '塔防数据配置')
XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
SHEET_MEMBER = 'xl/worksheets/sheet9.xml'
SST_MEMBER = 'xl/sharedStrings.xml'
CLIENT = os.path.join(DOC, 'json', 'client', 'territoryPreview.json')
REMOTE = os.path.join(PROJECT, 'assets', 'remoteRef', 'territoryPreview.json')
KEYS = ['previewId', 'previewType', 'previewTarget', 'requirePreviewId', 'previewCardId']

TARGET_CELL = 249
NEW_REQUIRE = 12
OLD_REQUIRE = 7
ROW = 16
CELL_REF = 'D%d' % ROW
REMARK_OLD = '第1章卡牌奖励格（水手菇 68011）：通关 10002 后预告，格上站卡牌'
REMARK_NEW = '第1章卡牌奖励格（水手菇 68011）：332（分裂菇）解锁后预告，格上站卡牌'


def read_rows_from_xlsx():
    """读 `地块预告表` 的数据行（表头 `previewId` 之后的整数行）。"""
    from openpyxl import load_workbook
    wb = load_workbook(XLSX, read_only=True, data_only=True)
    try:
        ws = wb['地块预告表']
        rows = []
        header_seen = False
        for values in ws.iter_rows(min_row=1, values_only=True):
            if not values:
                continue
            first = values[0]
            if isinstance(first, str):
                if first.strip() == KEYS[0]:
                    header_seen = True
                continue
            if not isinstance(first, int) or not header_seen:
                continue
            rows.append([int(values[i] or 0) for i in range(len(KEYS))])
        return rows
    finally:
        wb.close()


def patch_xlsx():
    """D16 → 12，F16 备注同步（已是目标值则 skip）。返回是否已成功写入源表。"""
    with zipfile.ZipFile(XLSX) as z:
        infos = z.infolist()
        payload = {item.filename: z.read(item.filename) for item in infos}
    sheet = payload[SHEET_MEMBER].decode('utf-8')
    sst = payload[SST_MEMBER].decode('utf-8')

    m = re.search(r'<c r="%s"[^>]*><v>(\d+)</v></c>' % CELL_REF, sheet)
    if not m:
        raise SystemExit('找不到单元格 %s（表结构变了？）' % CELL_REF)
    cur = int(m.group(1))

    # 同行校准：确定改的是 249 那一行（previewId 13 / target 249）。
    row_m = re.search(r'<row r="%d"[^>]*>.*?</row>' % ROW, sheet, re.S)
    assert row_m, '找不到第 %d 行' % ROW
    row_xml = row_m.group(0)
    if not re.search(r'<c r="C%d"[^>]*><v>%d</v></c>' % (ROW, TARGET_CELL), row_xml):
        raise SystemExit('第 %d 行不是格子 %d（表挪行了？）' % (ROW, TARGET_CELL))
    if cur not in (OLD_REQUIRE, NEW_REQUIRE):
        raise SystemExit('%s 当前值 %d 既不是 %d 也不是 %d（先看下表）' % (CELL_REF, cur, OLD_REQUIRE, NEW_REQUIRE))

    remark_m = re.search(r'<c r="F%d"[^>]*t="s"[^>]*><v>(\d+)</v></c>' % ROW, row_xml)
    if not remark_m:
        raise SystemExit('找不到备注单元格 F%d（表结构变了？）' % ROW)

    old_si = '<si><t>%s</t></si>' % REMARK_OLD
    new_si = '<si><t>%s</t></si>' % REMARK_NEW
    parts = re.findall(r'<si>.*?</si>', sst, re.S)
    si_xml = parts[int(remark_m.group(1))]

    changed = False
    if cur != NEW_REQUIRE:
        sheet = sheet[:m.start()] + '<c r="%s" s="8"><v>%d</v></c>' % (CELL_REF, NEW_REQUIRE) + sheet[m.end():]
        changed = True
    if si_xml != new_si:
        if si_xml != old_si:
            raise SystemExit('备注文本对不上：%r' % si_xml)
        sst = sst.replace(old_si, new_si, 1)
        changed = True

    if not changed:
        print('[skip] PVP-关卡.xlsx 地块预告表已是目标值（249 前置 = 12 / 332）')
        return True

    payload[SHEET_MEMBER] = sheet.encode('utf-8')
    payload[SST_MEMBER] = sst.encode('utf-8')
    tmp = XLSX + '.tmp_preview249'
    try:
        with zipfile.ZipFile(tmp, 'w') as zout:
            for item in infos:
                zout.writestr(item, payload[item.filename])
        os.replace(tmp, XLSX)
    except PermissionError:
        if os.path.exists(tmp):
            os.remove(tmp)
        print('[warn] PVP-关卡.xlsx 被占用（WPS/Excel 打开中），先跳过源表；关掉表格后重跑本脚本')
        return False
    print('[ok] PVP-关卡.xlsx 地块预告表：previewId 13（格子 249）requirePreviewId 7 → 12（332 解锁后）')
    return True


def write_json(rows):
    payload = [dict(zip(KEYS, row)) for row in rows]
    client = '[' + ',\n'.join(
        json.dumps(item, ensure_ascii=False, separators=(',', ':')) for item in payload) + ']'
    with io.open(CLIENT, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(client)
    remote = '{\n"k":[\n' + ',\n'.join(json.dumps(k) for k in KEYS) + '\n],\n"v":[\n'
    remote += ',\n'.join('[\n' + ',\n'.join(str(v) for v in row) + '\n]' for row in rows)
    remote += '\n],\n"c":1\n}'
    with io.open(REMOTE, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(remote)
    print('[ok] 重写 territoryPreview JSON（client + remoteRef）：249 前置 → 12')


def main():
    dry_run = '--dry-run' in sys.argv
    if dry_run:
        rows = read_rows_from_xlsx()
    else:
        ok = patch_xlsx()
        if ok:
            rows = read_rows_from_xlsx()
        else:
            raw = json.load(open(REMOTE, encoding='utf-8'))
            rows = [list(map(int, v)) for v in raw['v']]
    hit = [row for row in rows if row[2] == TARGET_CELL]
    if len(hit) != 1:
        raise SystemExit('没找到唯一的格子 %d 预告行' % TARGET_CELL)
    row = hit[0]
    if dry_run:
        print('  previewId', row[0], 'target', row[2], 'requirePreviewId', row[3], '→', NEW_REQUIRE)
        return
    row[3] = NEW_REQUIRE
    write_json(rows)


if __name__ == '__main__':
    sys.path.insert(0, HERE)
    main()
