# -*- coding: utf-8 -*-
"""隐藏 247 巡逻野怪宝箱（1001）头顶的「救救我！」气泡（2026-12-21）。

用户原文：「巡逻野怪宝箱1001上的救救我可以隐藏了，只保留女主角的即可」

背景：同日 `apply_newbie_preview_presentation.py` 已把宝箱挪到 247、267 摆女主并挂纯气泡行；
`monsterBoxRescue` 第 1 行（247）仍带 `bubbleText=救救我！`，地图上 247 与 267 两处气泡重叠。
本脚本把 247 行的 `bubbleText` 清空，只保留 267 纯气泡行；开箱 / 对话 / 奖励等字段不动。

| 表 / 文件 | 页签 / 位置 | 旧 → 新 |
| :-- | :-- | :-- |
| `PVP-建筑.xlsx` | `救援宝箱` `D7`（247 行的 bubbleText） | `救救我！`（sharedString 107）→ 空 inlineStr |
| `PVP-建筑.xlsx` | `救援宝箱` `J7` 备注 | 补「头顶气泡已隐藏（只留 267 女主气泡）」 |
| `json/client` + `assets/remoteRef` | `monsterBoxRescue.json` 第 1 行 | `bubbleText:""`；267 行保持 `救救我！` |

幂等：已是目标状态则全部 `[skip]`。

用法：
    python tools/config/patches/apply_hide_chest_rescue_bubble.py --check
    python tools/config/patches/apply_hide_chest_rescue_bubble.py --apply
"""

from __future__ import annotations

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
SST = 'xl/sharedStrings.xml'

CLIENT_DIR = os.path.join(DOC, 'json', 'client')
REMOTE_DIR = os.path.join(PROJECT, 'assets', 'remoteRef')
BOX_CLIENT = os.path.join(CLIENT_DIR, 'monsterBoxRescue.json')
BOX_REMOTE = os.path.join(REMOTE_DIR, 'monsterBoxRescue.json')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'hide_chest_rescue_bubble')

BOX_CELL = 247
HERO_CELL = 267
BUBBLE_TEXT = '救救我！'

BOX_KEYS = [
    'id', 'cellId', 'monsterBoxId', 'bubbleText', 'dialogId', 'afterDialogId',
    'heroCardId', 'addReward', 'unlockFeature', 'bubbleSeconds', 'conditionSeconds',
]

REMARK_OLD = '第1章救援宝箱（宝箱在 247）：埃莉斯救援'
REMARK_NEW = '第1章救援宝箱（宝箱在 247）：埃莉斯救援，头顶气泡已隐藏（只留 267 女主气泡）'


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
    tmp = path + '.tmp_hide_rescue_bubble'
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


def patch_build_xlsx(apply: bool) -> bool:
    with zipfile.ZipFile(BUILD_XLSX) as z:
        sheet = z.read(BUILD_SHEET).decode('utf-8')
        sst = z.read(SST).decode('utf-8')

    row7 = re.search(r'<row r="7"[^>]*>.*?</row>', sheet, re.S)
    if not row7:
        raise SystemExit('PVP-建筑.xlsx 找不到第 7 行（救援宝箱行）')
    row7_xml = row7.group(0)
    if not re.search(r'<c r="A7"[^>]*><v>1</v></c>', row7_xml):
        raise SystemExit('第 7 行不是救援宝箱 id=1 那一行')
    if not re.search(r'<c r="B7"[^>]*><v>%d</v></c>' % BOX_CELL, row7_xml):
        raise SystemExit('B7 不是 %d（先跑 apply_newbie_preview_presentation.py）' % BOX_CELL)

    d7 = re.search(r'<c r="D7"([^>]*)>(.*?)</c>', row7_xml, re.S)
    if not d7:
        raise SystemExit('找不到 D7（bubbleText 列）')
    attrs, inner = d7.group(1), d7.group(2)
    text = ''
    if 't="s"' in attrs:
        idx = re.search(r'<v>(\d+)</v>', inner)
        if not idx:
            raise SystemExit('D7 sharedString 索引解析失败')
        text = re.sub(r'<[^>]+>', '', read_si(sst, int(idx.group(1)))).strip()
    elif 't="inlineStr"' in attrs:
        holder = re.search(r'<t[^>]*>(.*?)</t>', inner, re.S)
        text = (holder.group(1) if holder else '').strip()
    else:
        raise SystemExit('D7 单元格类型不认识：%r' % attrs)

    sheet_changed = False
    sst_changed = False
    if text == '':
        print('[skip] PVP-建筑.xlsx D7 已是空（247 不再冒气泡）')
    elif text == BUBBLE_TEXT:
        new_cell = '<c r="D7" s="2" t="inlineStr"><is><t></t></is></c>'
        new_row7 = row7_xml[:d7.start()] + new_cell + row7_xml[d7.end():]
        sheet = sheet[:row7.start()] + new_row7 + sheet[row7.end():]
        sheet_changed = True
        print('  PVP-建筑.xlsx D7：「%s」→ 空（inlineStr）' % text)
    else:
        raise SystemExit('D7 当前是 %r，既不是空也不是「%s」—— 先人工核对' % (text, BUBBLE_TEXT))

    j7 = re.search(r'<c r="J7"[^>]*t="s"[^>]*><v>(\d+)</v></c>', sheet)
    if not j7:
        raise SystemExit('找不到 J7 备注')
    si_xml = read_si(sst, int(j7.group(1)))
    old_si = '<si><t>%s</t></si>' % REMARK_OLD
    new_si = '<si><t>%s</t></si>' % REMARK_NEW
    if si_xml == old_si:
        sst = sst.replace(old_si, new_si, 1)
        sst_changed = True
        print('  PVP-建筑.xlsx J7 备注补充「气泡已隐藏」')
    elif si_xml == new_si:
        print('[skip] PVP-建筑.xlsx J7 备注已是目标值')
    else:
        raise SystemExit('J7 备注对不上：%r' % si_xml)

    if not sheet_changed and not sst_changed:
        return True
    if not apply:
        print('[check] 需要修改 PVP-建筑.xlsx（--apply 写入）')
        return False
    overrides = {}
    if sheet_changed:
        overrides[BUILD_SHEET] = sheet
    if sst_changed:
        overrides[SST] = sst
    return rewrite_xlsx(BUILD_XLSX, overrides)


def write_table_json(client_path: str, remote_path: str, keys: list[str], rows: list[dict],
                     apply: bool) -> bool:
    client = '[' + ',\n'.join(
        json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in rows) + ']'
    remote_payload = {'k': keys, 'v': [[row[key] for key in keys] for row in rows], 'c': 1}
    remote = json.dumps(remote_payload, ensure_ascii=False, indent=0, separators=(',', ':'))
    ok = True
    for path, text in ((client_path, client), (remote_path, remote)):
        label = 'client' if path == client_path else 'remoteRef'
        if read_file(path) == text:
            print('[skip] monsterBoxRescue.json（%s）已是目标值' % label)
            continue
        if not apply:
            print('[check] monsterBoxRescue.json（%s）需要修改（--apply 写入）' % label)
            ok = False
            continue
        json.loads(text)
        if write_file(path, text):
            print('[ok] 重写 monsterBoxRescue.json（%s）' % label)
        else:
            ok = False
    return ok


def patch_box_json(apply: bool) -> bool:
    rows = json.loads(read_file(BOX_CLIENT))
    if not isinstance(rows, list) or len(rows) != 2:
        raise SystemExit('monsterBoxRescue.json 行数不是 2（先跑 apply_newbie_preview_presentation.py）')
    by_cell = {row.get('cellId'): row for row in rows if isinstance(row, dict)}
    if BOX_CELL not in by_cell or HERO_CELL not in by_cell:
        raise SystemExit('monsterBoxRescue.json 缺少 247 或 267 行')
    box = by_cell[BOX_CELL]
    hero = by_cell[HERO_CELL]
    if box.get('bubbleText') == '':
        print('[skip] monsterBoxRescue 247 行 bubbleText 已是空')
    elif box.get('bubbleText') in (BUBBLE_TEXT, BUBBLE_TEXT.strip()):
        box['bubbleText'] = ''
        print('  monsterBoxRescue 247 行 bubbleText：「%s」→ 空' % BUBBLE_TEXT)
    else:
        raise SystemExit('247 行 bubbleText 当前是 %r —— 先人工核对' % box.get('bubbleText'))
    if hero.get('bubbleText') != BUBBLE_TEXT or hero.get('dialogId') != '' or hero.get('unlockFeature') != '':
        raise SystemExit('267 行不是纯气泡行（女主气泡被改了？）')
    return write_table_json(BOX_CLIENT, BOX_REMOTE, BOX_KEYS, rows, apply)


def main(argv: list[str]) -> int:
    apply = '--apply' in argv
    if not apply and '--check' not in argv:
        print(__doc__)
        return 0
    print('== PVP-建筑.xlsx（救援宝箱）')
    xlsx_ok = patch_build_xlsx(apply)
    print('== monsterBoxRescue.json（client + remoteRef）')
    json_ok = patch_box_json(apply)
    return 0 if (xlsx_ok and json_ok) else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
