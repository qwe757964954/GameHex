# -*- coding: utf-8 -*-
"""新手预告表现改造（2026-12-21）：宝箱 267 → 247，267 站女主 + 气泡，367 起始格站豌豆游侠。

用户原文：
「原267 的野怪宝箱挪到247上，267 上摆上女角色，女角色的头上冒出【救救我】的气泡；
367 上的装饰建筑改成【豌豆游侠】的模型（仅在chapter01修改，其他章节的不变），持续呼吸动画，同步相关的配置」

## 改哪里

| 表 / 文件 | 页签 / 位置 | 旧 → 新 | 产物 |
| :-- | :-- | :-- | :-- |
| `PVP-建筑.xlsx` | `救援宝箱` `B7` | 267 → 247（开箱 / 救援 / 奖励都在 247） | `monsterBoxRescue.json` |
| `PVP-建筑.xlsx` | `救援宝箱` 新增第 8 行 | 267 纯气泡行（只有 `bubbleText=救救我！`，其余开箱字段空/0） | `monsterBoxRescue.json` |
| `PVP-关卡.xlsx` | `地块预告表` `E14` | previewId 11（267）`previewCardId` 0 → 1001（女主） | `territoryPreview.json` |
| `G-功能开启.xlsx` | `功能开启` `S8` | `{"chapter":1,"cellId":267}` → 247 | `open.json` |
| `json/client` + `assets/remoteRef` | `open.json` | refId 2 `condition` 的 `passCell` 格号 267 → 247 | 本文件直接改两处 |
| `assets/remoteRef/refSmallAll.json` | `open` 块 refId 2 | 同上 | 本文件直接改 |
| `monsterBoxRescue.json` / `territoryPreview.json` | client + remoteRef 两份 | 按源表重写（保持各自行格式） | — |

地图侧（`chapter_01.json` 的 `patrolId` / `buildingId` 挪 247→ 还是 267→247 与 `decorations: [{cellId:367, artId:"68001"}]`）
由 `tools/map-editor/presets/territory/chapter_01.json` + `copy_territory_maps.py --id chapter_01` 负责，本脚本不碰地图。

幂等：已是目标状态则全部 `[skip]`。

用法：
    python tools/config/patches/apply_newbie_preview_presentation.py --check
    python tools/config/patches/apply_newbie_preview_presentation.py --apply
"""

from __future__ import annotations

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
POW = os.path.abspath(os.path.join(PROJECT, '..'))
DOC = os.path.join(POW, 'doc', '塔防数据配置')

BUILD_XLSX = os.path.join(DOC, 'PVP-建筑.xlsx')
BUILD_SHEET = 'xl/worksheets/sheet2.xml'
LEVEL_XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
PREVIEW_SHEET = 'xl/worksheets/sheet9.xml'
OPEN_XLSX = os.path.join(DOC, 'G-功能开启.xlsx')
OPEN_SHEET = 'xl/worksheets/sheet1.xml'
SST = 'xl/sharedStrings.xml'

CLIENT_DIR = os.path.join(DOC, 'json', 'client')
REMOTE_DIR = os.path.join(PROJECT, 'assets', 'remoteRef')
BOX_CLIENT = os.path.join(CLIENT_DIR, 'monsterBoxRescue.json')
BOX_REMOTE = os.path.join(REMOTE_DIR, 'monsterBoxRescue.json')
PREVIEW_CLIENT = os.path.join(CLIENT_DIR, 'territoryPreview.json')
PREVIEW_REMOTE = os.path.join(REMOTE_DIR, 'territoryPreview.json')
OPEN_CLIENT = os.path.join(CLIENT_DIR, 'open.json')
OPEN_REMOTE = os.path.join(REMOTE_DIR, 'open.json')
REF_SMALL = os.path.join(REMOTE_DIR, 'refSmallAll.json')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'newbie_preview_presentation')

OLD_CELL = 267
NEW_CELL = 247
HERO_CARD = 1001
BUBBLE_TEXT = '救救我！'

BOX_KEYS = [
    'id', 'cellId', 'monsterBoxId', 'bubbleText', 'dialogId', 'afterDialogId',
    'heroCardId', 'addReward', 'unlockFeature', 'bubbleSeconds', 'conditionSeconds',
]
PREVIEW_KEYS = ['previewId', 'previewType', 'previewTarget', 'requirePreviewId', 'previewCardId']

BUILD_REMARK_OLD = '第1章带模型那只巡逻宝箱：埃莉斯救援'
BUILD_REMARK_NEW = '第1章救援宝箱（宝箱在 247）：埃莉斯救援'
BUILD_ROW8_REMARK = '第1章女主格（267）：只冒「救救我！」气泡，不参与开箱'
PREVIEW_REMARK_OLD = '第1章巡逻宝箱1-1（4/5 承载格）：进入游戏即预告（与 1-1 同时），锁 + 宝箱 + 进度'
PREVIEW_REMARK_NEW = '第1章巡逻宝箱1-1（4/5）：进入游戏即预告；格上站女主（1001）呼救'


def read_file(path: str) -> str:
    with io.open(path, encoding='utf-8', newline='') as fp:
        return fp.read()


def write_file(path: str, text: str) -> bool:
    try:
        with io.open(path, 'w', encoding='utf-8', newline='') as fp:
            fp.write(text)
        return True
    except PermissionError:
        print('[warn] %s 被占用（WPS/Excel 打开中），先跳过；关掉后重跑本脚本' % os.path.basename(path))
        return False


def rewrite_xlsx(path: str, overrides: dict[str, str]) -> bool:
    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(path, os.path.join(BACKUP, os.path.basename(path)))
    tmp = path + '.tmp_preview_presentation'
    try:
        with zipfile.ZipFile(path, 'r') as zin, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)
                if item.filename in overrides:
                    data = overrides[item.filename].encode('utf-8')
                zout.writestr(item, data)
        os.replace(tmp, path)
        return True
    except PermissionError:
        if os.path.exists(tmp):
            os.remove(tmp)
        print('[warn] %s 被占用（WPS/Excel 打开中），先跳过；关掉后重跑本脚本' % os.path.basename(path))
        return False


def read_si(sst: str, index: int) -> str:
    parts = re.findall(r'<si>.*?</si>', sst, re.S)
    return parts[index] if 0 <= index < len(parts) else ''


# ---------------------------------------------------------------- 救援宝箱表


def patch_build_xlsx() -> tuple[bool, bool]:
    """返回 (是否改了源表/是否已写入)."""
    with zipfile.ZipFile(BUILD_XLSX) as z:
        sheet = z.read(BUILD_SHEET).decode('utf-8')
        sst = z.read(SST).decode('utf-8')
    changed = False
    sheet_changed = False
    sst_changed = False

    row7 = re.search(r'<row r="7"[^>]*>.*?</row>', sheet, re.S)
    if not row7:
        raise SystemExit('PVP-建筑.xlsx 找不到第 7 行（救援宝箱行）')
    row7_xml = row7.group(0)
    if not re.search(r'<c r="A7"[^>]*><v>1</v></c>', row7_xml):
        raise SystemExit('第 7 行不是救援宝箱 id=1 那一行（表挪行了？）')
    if not re.search(r'<c r="C7"[^>]*><v>1001</v></c>', row7_xml):
        raise SystemExit('第 7 行 C7 不是 1001（宝箱组 id 变了？）')

    b7 = re.search(r'(<c r="B7"[^>]*>\s*<v>)(\d+)(</v>)', row7_xml)
    if not b7:
        raise SystemExit('找不到 B7')
    b7_val = int(b7.group(2))
    if b7_val not in (OLD_CELL, NEW_CELL):
        raise SystemExit('B7 现在是 %d，既不是 %d 也不是 %d —— 先人工核对' % (b7_val, OLD_CELL, NEW_CELL))
    if b7_val == OLD_CELL:
        new_row7 = row7_xml[:b7.start()] + b7.group(1) + str(NEW_CELL) + b7.group(3) + row7_xml[b7.end():]
        sheet = sheet[:row7.start()] + new_row7 + sheet[row7.end():]
        sheet_changed = True
        print('  PVP-建筑.xlsx B7：%d → %d' % (OLD_CELL, NEW_CELL))

    # J7 备注（sharedStrings 独立 si，只被这一格引用）
    j7 = re.search(r'<c r="J7"[^>]*t="s"[^>]*><v>(\d+)</v></c>', sheet)
    if not j7:
        raise SystemExit('找不到 J7 备注（表结构变了？）')
    si_xml = read_si(sst, int(j7.group(1)))
    old_si = '<si><t>%s</t></si>' % BUILD_REMARK_OLD
    new_si = '<si><t>%s</t></si>' % BUILD_REMARK_NEW
    if si_xml != new_si:
        if si_xml != old_si:
            raise SystemExit('J7 备注对不上：%r' % si_xml)
        sst = sst.replace(old_si, new_si, 1)
        sst_changed = True
        print('  PVP-建筑.xlsx J7 备注更新')

    # 新增第 8 行：267 纯气泡行
    row8 = re.search(r'<row r="8"[^>]*>.*?</row>', sheet, re.S)
    if row8:
        if not re.search(r'<c r="B8"[^>]*><v>267</v></c>', row8.group(0)):
            raise SystemExit('PVP-建筑.xlsx 第 8 行已存在但不是格子 267 —— 先人工核对')
        already = True
    else:
        already = False
    if not already:
        row8_xml = (
            '<row r="8" ht="16.5" spans="1:12">'
            '<c r="A8" s="2"><v>2</v></c>'
            '<c r="B8" s="2"><v>%d</v></c>'
            '<c r="C8" s="2"><v>0</v></c>'
            '<c r="D8" s="2" t="inlineStr"><is><t>%s</t></is></c>'
            '<c r="E8" s="2" t="inlineStr"><is><t></t></is></c>'
            '<c r="F8" s="2" t="inlineStr"><is><t></t></is></c>'
            '<c r="G8" s="2"><v>0</v></c>'
            '<c r="H8" s="2" t="inlineStr"><is><t>[]</t></is></c>'
            '<c r="I8" s="2" t="inlineStr"><is><t></t></is></c>'
            '<c r="J8" s="2" t="inlineStr"><is><t>%s</t></is></c>'
            '<c r="K8" s="2"><v>3</v></c>'
            '<c r="L8" s="2"><v>12</v></c>'
            '</row>'
        ) % (OLD_CELL, html.escape(BUBBLE_TEXT), html.escape(BUILD_ROW8_REMARK))
        anchor = re.search(r'<row r="7"[^>]*>.*?</row>', sheet, re.S)
        if not anchor:
            raise SystemExit('找不到第 7 行插入点')
        sheet = sheet[:anchor.end()] + row8_xml + sheet[anchor.end():]
        changed = True
    if 'ref="A1:L7"' in sheet:
        sheet = sheet.replace('ref="A1:L7"', 'ref="A1:L8"', 1)
        changed = True
    if sheet_changed or changed:
        print('  PVP-建筑.xlsx 新增第 8 行（267 纯气泡行），dimension → A1:L8')
    changed = changed or sheet_changed or sst_changed
    if not changed:
        print('[skip] PVP-建筑.xlsx 救援宝箱已是目标值（B7=247 + 第 8 行 267 纯气泡行）')
        return False, True
    overrides = {}
    if sheet_changed or changed:
        overrides[BUILD_SHEET] = sheet
    if sst_changed:
        overrides[SST] = sst
    ok = rewrite_xlsx(BUILD_XLSX, overrides)
    return True, ok


# ---------------------------------------------------------------- 地块预告表


def patch_level_xlsx() -> tuple[bool, bool]:
    with zipfile.ZipFile(LEVEL_XLSX) as z:
        sheet = z.read(PREVIEW_SHEET).decode('utf-8')
        sst = z.read(SST).decode('utf-8')
    row14 = re.search(r'<row r="14"[^>]*>.*?</row>', sheet, re.S)
    if not row14:
        raise SystemExit('PVP-关卡.xlsx 地块预告表找不到第 14 行')
    row_xml = row14.group(0)
    if not re.search(r'<c r="C14"[^>]*><v>267</v></c>', row_xml):
        raise SystemExit('第 14 行不是格子 267（表挪行了？）')

    e14 = re.search(r'(<c r="E14"[^>]*>\s*<v>)(\d+)(</v>)', row_xml)
    if not e14:
        raise SystemExit('找不到 E14')
    e14_val = int(e14.group(2))
    if e14_val not in (0, HERO_CARD):
        raise SystemExit('E14 现在是 %d，既不是 0 也不是 %d —— 先人工核对' % (e14_val, HERO_CARD))
    changed = False
    if e14_val == 0:
        new_row = row_xml[:e14.start()] + e14.group(1) + str(HERO_CARD) + e14.group(3) + row_xml[e14.end():]
        sheet = sheet[:row14.start()] + new_row + sheet[row14.end():]
        changed = True
        print('  PVP-关卡.xlsx E14（previewCardId）：0 → %d' % HERO_CARD)

    f14 = re.search(r'<c r="F14"[^>]*t="s"[^>]*><v>(\d+)</v></c>', sheet)
    if not f14:
        raise SystemExit('找不到 F14 备注（表结构变了？）')
    si_xml = read_si(sst, int(f14.group(1)))
    old_si = '<si><t>%s</t></si>' % html.escape(PREVIEW_REMARK_OLD)
    new_si = '<si><t>%s</t></si>' % html.escape(PREVIEW_REMARK_NEW)
    if si_xml != new_si:
        if si_xml != old_si:
            raise SystemExit('F14 备注对不上：%r' % si_xml)
        sst = sst.replace(old_si, new_si, 1)
        changed = True
        print('  PVP-关卡.xlsx F14 备注更新')
    if not changed:
        print('[skip] PVP-关卡.xlsx 地块预告表已是目标值（267 previewCardId=1001）')
        return False, True
    ok = rewrite_xlsx(LEVEL_XLSX, {PREVIEW_SHEET: sheet, SST: sst})
    return True, ok


# ---------------------------------------------------------------- 功能开启表


def patch_open_xlsx() -> tuple[bool, bool]:
    with zipfile.ZipFile(OPEN_XLSX) as z:
        sheet = z.read(OPEN_SHEET).decode('utf-8')
    old = '{"chapter":1,"cellId":%d}' % OLD_CELL
    new = '{"chapter":1,"cellId":%d}' % NEW_CELL
    cell = re.search(r'<c r="S8"[^>]*>.*?</c>', sheet, re.S)
    if not cell:
        raise SystemExit('G-功能开启.xlsx 找不到 S8')
    cell_xml = cell.group(0)
    if old in cell_xml:
        sheet = sheet[:cell.start()] + cell_xml.replace(old, new) + sheet[cell.end():]
        ok = rewrite_xlsx(OPEN_XLSX, {OPEN_SHEET: sheet})
        if ok:
            print('  G-功能开启.xlsx S8：cellId %d → %d' % (OLD_CELL, NEW_CELL))
        return True, ok
    if new in cell_xml:
        print('[skip] G-功能开启.xlsx S8 已是 cellId %d' % NEW_CELL)
        return False, True
    raise SystemExit('G-功能开启.xlsx S8 既不是 %d 也不是 %d' % (OLD_CELL, NEW_CELL))


# ---------------------------------------------------------------- JSON


def patch_open_json() -> bool:
    old = '"param":{"chapter":1,"cellId":%d},"tip":"打赢巡逻宝箱解锁"' % OLD_CELL
    new = '"param":{"chapter":1,"cellId":%d},"tip":"打赢巡逻宝箱解锁"' % NEW_CELL
    all_ok = True
    for path in (OPEN_CLIENT, OPEN_REMOTE):
        text = read_file(path)
        if new in text:
            print('[skip] %s 已是 cellId %d' % (os.path.basename(os.path.dirname(path)) + '/' + os.path.basename(path), NEW_CELL))
            continue
        if text.count(old) != 1:
            raise SystemExit('%s 里旧 passCell 条件出现 %d 次（期望 1）' % (path, text.count(old)))
        if not write_file(path, text.replace(old, new, 1)):
            all_ok = False
            continue
        print('[ok] open.json（%s）：passCell %d → %d' % (os.path.basename(os.path.dirname(path)), OLD_CELL, NEW_CELL))
    return all_ok


def patch_ref_small() -> bool:
    payload = json.loads(read_file(REF_SMALL))
    block = payload.get('open')
    if not isinstance(block, dict) or 'k' not in block or 'v' not in block:
        raise SystemExit('refSmallAll.json 缺 open 块')
    keys = block['k']
    col_ref = keys.index('refId')
    col_cond = keys.index('condition')
    changed = False
    for row in block['v']:
        if row[col_ref] != 2:
            continue
        for cond in row[col_cond] or []:
            if not isinstance(cond, dict) or cond.get('type') != 'passCell':
                continue
            param = cond.get('param') or {}
            if param.get('chapter') != 1:
                continue
            if param.get('cellId') == OLD_CELL:
                param['cellId'] = NEW_CELL
                changed = True
    if not changed:
        print('[skip] refSmallAll.json open 块 passCell 已是 %d' % NEW_CELL)
        return True
    text = json.dumps(payload, ensure_ascii=False, indent=0, separators=(',', ':'))
    if not write_file(REF_SMALL, text):
        return False
    print('[ok] refSmallAll.json open 块 passCell：%d → %d' % (OLD_CELL, NEW_CELL))
    return True


def build_box_rows() -> list[dict]:
    rows = json.loads(read_file(BOX_CLIENT))
    if not isinstance(rows, list) or not rows:
        raise SystemExit('monsterBoxRescue.json 为空或不是数组')
    if len(rows) > 2:
        raise SystemExit('monsterBoxRescue.json 有 %d 行，超出预期（最多 2 行）' % len(rows))
    base = rows[0]
    if not isinstance(base, dict) or base.get('cellId') not in (OLD_CELL, NEW_CELL):
        raise SystemExit('monsterBoxRescue 第 1 行 cellId=%r，既不是 %d 也不是 %d'
                         % (base.get('cellId') if isinstance(base, dict) else None, OLD_CELL, NEW_CELL))
    first = {key: base.get(key) for key in BOX_KEYS}
    first['cellId'] = NEW_CELL
    first.setdefault('id', 1)
    first['id'] = 1
    bubble_only = {
        'id': 2,
        'cellId': OLD_CELL,
        'monsterBoxId': 0,
        'bubbleText': base.get('bubbleText') or BUBBLE_TEXT,
        'dialogId': '',
        'afterDialogId': '',
        'heroCardId': 0,
        'addReward': [],
        'unlockFeature': '',
        'bubbleSeconds': base.get('bubbleSeconds') or 3,
        'conditionSeconds': base.get('conditionSeconds') or 12,
    }
    return [first, bubble_only]


def write_table_json(client_path: str, remote_path: str, keys: list[str],
                     rows: list[dict], label: str) -> bool:
    """client：每行一条对象（`,` + 换行）；remoteRef：`json.dumps(indent=0)` 列存。"""
    client = '[' + ',\n'.join(
        json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in rows) + ']'
    remote_payload = {'k': keys, 'v': [[row[key] for key in keys] for row in rows], 'c': 1}
    remote = json.dumps(remote_payload, ensure_ascii=False, indent=0, separators=(',', ':'))
    ok = True
    for path, text in ((client_path, client), (remote_path, remote)):
        if read_file(path) == text:
            print('[skip] %s（%s）已是目标值' % (label, 'client' if path == client_path else 'remoteRef'))
            continue
        # 写前先确认是合法 JSON
        json.loads(text)
        if write_file(path, text):
            print('[ok] 重写 %s（%s）' % (label, 'client' if path == client_path else 'remoteRef'))
        else:
            ok = False
    return ok


def patch_box_json() -> bool:
    rows = build_box_rows()
    return write_table_json(BOX_CLIENT, BOX_REMOTE, BOX_KEYS, rows, 'monsterBoxRescue.json')


def patch_preview_json() -> bool:
    rows = json.loads(read_file(PREVIEW_CLIENT))
    hit = [row for row in rows if row.get('previewTarget') == OLD_CELL and row.get('previewType') == 2]
    if len(hit) != 1:
        raise SystemExit('territoryPreview 里找不到唯一的 267 地块预告行')
    hit[0]['previewCardId'] = HERO_CARD
    if rows and not all(key in rows[0] for key in PREVIEW_KEYS):
        raise SystemExit('territoryPreview 字段与预期不符')
    return write_table_json(PREVIEW_CLIENT, PREVIEW_REMOTE, PREVIEW_KEYS, rows, 'territoryPreview.json')


def main(argv: list[str]) -> int:
    apply = '--apply' in argv
    if not apply and '--check' not in argv:
        raise SystemExit('用 --check 或 --apply')

    print('== PVP-建筑.xlsx（救援宝箱）')
    build_changed, build_ok = patch_build_xlsx() if apply else (None, None)
    if not apply:
        with zipfile.ZipFile(BUILD_XLSX) as z:
            sheet = z.read(BUILD_SHEET).decode('utf-8')
        print('  B7=%s，第 8 行存在=%s' % (
            re.search(r'<c r="B7"[^>]*><v>(\d+)</v></c>', sheet).group(1),
            bool(re.search(r'<row r="8"', sheet))))

    print('== PVP-关卡.xlsx（地块预告表）')
    if apply:
        level_changed, level_ok = patch_level_xlsx()
    else:
        with zipfile.ZipFile(LEVEL_XLSX) as z:
            sheet = z.read(PREVIEW_SHEET).decode('utf-8')
        print('  E14=%s' % re.search(r'<c r="E14"[^>]*><v>(\d+)</v></c>', sheet).group(1))

    print('== G-功能开启.xlsx（功能开启）')
    if apply:
        open_changed, open_ok = patch_open_xlsx()
    else:
        with zipfile.ZipFile(OPEN_XLSX) as z:
            sheet = z.read(OPEN_SHEET).decode('utf-8')
        print('  S8=%s' % re.search(r'<c r="S8"[^>]*><is><t>(.*?)</t></is></c>', sheet).group(1))

    print('== open.json / refSmallAll.json')
    if apply:
        open_json_ok = patch_open_json()
        ref_ok = patch_ref_small()
    else:
        print('  open.json 含旧格号=%s' % (('"cellId":%d' % OLD_CELL) in read_file(OPEN_REMOTE)))
        ref_ok = True
        open_json_ok = True

    print('== monsterBoxRescue.json / territoryPreview.json')
    if apply:
        box_ok = patch_box_json()
        preview_ok = patch_preview_json()
    else:
        box_rows = json.loads(read_file(BOX_CLIENT))
        preview_rows = json.loads(read_file(PREVIEW_CLIENT))
        print('  monsterBoxRescue 行数=%d cellId=%s' % (len(box_rows), [r.get('cellId') for r in box_rows]))
        print('  territoryPreview 267 previewCardId=%s' % [
            r.get('previewCardId') for r in preview_rows if r.get('previewTarget') == OLD_CELL])

    if not apply:
        print('[check] 以上为当前值；确认后用 --apply 写入（源表被 WPS 占用时会提示先关表）')
        return 0

    all_ok = all((build_ok, level_ok, open_ok, open_json_ok, ref_ok, box_ok, preview_ok))
    if not all_ok:
        print('⚠️ 有文件被占用未写入，关闭 WPS/Excel 后重跑 --apply')
        return 1
    print('✅ 全部配置已同步（247 开箱行 + 267 纯气泡行 / 267 女主 1001 / open passCell 247）')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
