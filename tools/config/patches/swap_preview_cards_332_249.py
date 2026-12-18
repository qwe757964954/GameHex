# -*- coding: utf-8 -*-
"""第 1 章卡牌奖励格 332 / 249 互换后：预告表（`PVP-关卡.xlsx / 地块预告表`）的卡牌形象跟着互换。

用户 2026-12-17：「将水手菇和分裂菇的模型对换下，换阵的引导卡牌改成分裂菇……看下关卡预告的配置要不要
同步修改」（`chapter_01` 的格子奖励用户已在 `presets/territory/chapter_01.json` 对换：
332 → rewardId 3002 分裂菇、249 → rewardId 3001 水手菇）。

做法（都是幂等）：
1. `PVP-关卡.xlsx` 的 `地块预告表`（sheet9）：
   - 第 15 行（previewId 12 / 332）E 列 `previewCardId` → 68014（分裂菇）、F 列备注同步；
   - 第 16 行（previewId 13 / 249）E 列 `previewCardId` → 68011（水手菇）、F 列备注同步。
   zip 级手术：只改 E15/E16 的数值与 `sharedStrings.xml` 里那两条备注文本（各只被这两格引用），
   不动整表排版。
2. 按源表重写 `json/client/territoryPreview.json` 与 `assets/remoteRef/territoryPreview.json`
   （口径与 `tools/config/patches/sync_patrol_preview_json.py` 一致；sever 那份只含 `previewId/type/target/
   requirePreviewId`、与 `previewCardId` 无关，不写）。

⚠️ 若 `PVP-关卡.xlsx` 正被 Excel 打开（存在 `~$PVP-关卡.xlsx` / `PermissionError`），第 1 步会
跳过并提示，第 2 步仍按「332 → 68014、249 → 68011」写两份 JSON；关闭 Excel 后重跑本脚本即补上源表。

用法：python tools/config/patches/swap_preview_cards_332_249.py [--dry-run]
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

# 格 → (previewCardId, 备注里的卡名)
WANT = {332: (68014, '分裂菇'), 249: (68011, '水手菇')}
REMARK_332_OLD = '第1章卡牌奖励格（水手菇 68011）：通关 10002 后预告，格上站卡牌'
REMARK_332_NEW = '第1章卡牌奖励格（分裂菇 68014）：通关 10002 后预告，格上站卡牌'
REMARK_249_OLD = '第1章卡牌奖励格（分裂菇 68014）：通关 10002 后预告，格上站卡牌'
REMARK_249_NEW = '第1章卡牌奖励格（水手菇 68011）：通关 10002 后预告，格上站卡牌'


def read_rows_from_xlsx():
    """读 `地块预告表` 的数据行（表头 `previewId` 之后的整数行）。"""
    import xlsx_read  # noqa: F401  (tools/config 在 sys.path 里)
    _, rows = xlsx_read.read_sheet(XLSX, 8)
    out = []
    header = False
    for _, vals in rows:
        if not vals:
            continue
        first = vals[0].strip()
        if first == 'previewId':
            header = True
            continue
        if not header:
            continue
        try:
            nums = [int(float(v or 0)) for v in vals[:len(KEYS)]]
        except ValueError:
            continue
        out.append(nums)
    return out


def patch_xlsx():
    """E15/E16 互换 + 备注共享字符串互换（已是目标值时 skip）。"""
    with zipfile.ZipFile(XLSX) as z:
        sheet = z.read(SHEET_MEMBER).decode('utf-8')
        sst = z.read(SST_MEMBER).decode('utf-8')
        infos = z.infolist()
        payload = {item.filename: z.read(item.filename) for item in infos}

    changed = False
    for ref, card in [('E15', 68014), ('E16', 68011)]:
        m = re.search(r'<c r="%s" s="\d+"><v>(\d+)</v></c>' % ref, sheet)
        if not m:
            raise SystemExit('找不到单元格 %s（表结构变了？）' % ref)
        if int(m.group(1)) != card:
            sheet = sheet[:m.start()] + '<c r="%s" s="6"><v>%d</v></c>' % (ref, card) + sheet[m.end():]
            changed = True
    # F15 / F16 备注各引一条独立 si（各只被这一格引用）：按单元格引用互换文本，
    # 不能按「sst 里有没有新文本」判断 —— 两条备注本来互相就是对方的目标文本。
    remark_refs = []
    for ref in ('F15', 'F16'):
        m = re.search(r'<c r="%s"[^>]*t="s"[^>]*><v>(\d+)</v></c>' % ref, sheet)
        if not m:
            raise SystemExit('找不到备注单元格 %s（表结构变了？）' % ref)
        remark_refs.append((ref, int(m.group(1))))
    parts = re.findall(r'<si>.*?</si>', sst, re.S)
    want = {'F15': REMARK_332_NEW, 'F16': REMARK_249_NEW}
    old = {'F15': REMARK_332_OLD, 'F16': REMARK_249_OLD}
    cur = {ref: parts[idx] for ref, idx in remark_refs}
    if any(cur[ref] != '<si><t>%s</t></si>' % want[ref] for ref in ('F15', 'F16')):
        if any(cur[ref] != '<si><t>%s</t></si>' % old[ref] for ref in ('F15', 'F16')):
            raise SystemExit('备注文本对不上：%r' % cur)
        new_sst = sst
        for ref, idx in remark_refs:
            new_sst = new_sst.replace(parts[idx], '\x00SI%d\x00' % idx, 1)
        for ref, idx in remark_refs:
            new_sst = new_sst.replace('\x00SI%d\x00' % idx, '<si><t>%s</t></si>' % want[ref], 1)
        sst = new_sst
        changed = True

    if not changed:
        print('[skip] PVP-关卡.xlsx 地块预告表已是目标值')
        return True
    payload[SHEET_MEMBER] = sheet.encode('utf-8')
    payload[SST_MEMBER] = sst.encode('utf-8')
    tmp = XLSX + '.tmp_swap'
    try:
        with zipfile.ZipFile(tmp, 'w') as zout:
            for item in infos:
                zout.writestr(item, payload[item.filename])
        os.replace(tmp, XLSX)
    except PermissionError:
        if os.path.exists(tmp):
            os.remove(tmp)
        print('[warn] PVP-关卡.xlsx 被占用（Excel 打开中），先跳过源表；关掉 Excel 后重跑本脚本')
        return False
    print('[ok] PVP-关卡.xlsx 地块预告表：332 → 68014（分裂菇）、249 → 68011（水手菇）')
    return True


def write_json(rows):
    payload = [dict(zip(KEYS, row)) for row in rows]
    client = '[' + ',\n'.join(json.dumps(item, ensure_ascii=False, separators=(',', ':')) for item in payload) + ']\n'
    with io.open(CLIENT, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(client)
    remote = '{\n"k":[\n' + ',\n'.join(json.dumps(k) for k in KEYS) + '\n],\n"v":[\n'
    remote += ',\n'.join('[\n' + ',\n'.join(str(v) for v in row) + '\n]' for row in rows)
    remote += '\n],\n"c":1\n}\n'
    with io.open(REMOTE, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(remote)
    print('[ok] 重写 territoryPreview JSON（332 → 68014、249 → 68011）')


def main():
    dry_run = '--dry-run' in sys.argv
    sys.path.insert(0, HERE)
    if dry_run:
        rows = read_rows_from_xlsx()
    else:
        patch_xlsx_ok = patch_xlsx()
        rows = read_rows_from_xlsx() if patch_xlsx_ok else None
        if rows is None:
            # 源表没写进去：按当前 JSON 的语义强行套上目标值，保证客户端表现与奖励一致。
            raw = json.load(open(REMOTE, encoding='utf-8'))
            rows = [list(map(int, v)) for v in raw['v']]
    for row in rows:
        if row[2] in WANT:
            row[4] = WANT[row[2]][0]
    changed = any(row[2] in WANT and row[4] == WANT[row[2]][0] for row in rows)
    if not changed:
        raise SystemExit('没找到 332 / 249 的预告行')
    if dry_run:
        for row in rows:
            if row[2] in WANT:
                print('  previewId', row[0], 'target', row[2], '→ previewCardId', row[4])
        return
    write_json(rows)


if __name__ == '__main__':
    main()
