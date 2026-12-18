# -*- coding: utf-8 -*-
"""角色系统（`open` 表 refId=2 / `TabRoleMain`）解锁条件：通关 1-2 → 打赢第一个巡逻宝箱。

用户 2026-12-08：「角色系统的解锁条件修改，不是通过第 1-2 关，是打赢第一个野怪巡逻宝箱的
任意难度解锁，同步相关的配置源表」。

## 为什么 resId 是 60001

第一个巡逻宝箱是第 1 章 `battleId = 1001` 那一组（4 格 346 / 366 / 368 / 387，锚点 387
带 `patrolId 50022`，也是「救救我」那句救援格）。巡逻宝箱的等级/难度是 `monsterBox` 表的
品级行，映射到 `levelInfo` 的 **60001…** 那批巡逻关（`levelType = 4`、`chapterStage = 0`）：

    1001 组：品级 1~3 ⇒ 60001    品级 4 ⇒ 60002

领地侧绑定关卡时取该组**最低品级**那一行（`patrolLevelIdByBattleId`）⇒ 这四格永远绑 60001；
而「打赢了」的落盘是按**格子**判的（`passedTerritoryLevelIds` 收 `isAreaPassed(cellId)` 的
`stage.levelId`）⇒ 不管玩家打的哪一档难度，归档的都是 60001。
所以 `territoryLevel / 60001` 天然等于「打赢这个宝箱的任意难度」，不需要新条件类型。

## 只动四格

`K = tipShow`、`R = condition#type`、`S = condition#param`、`T = condition#tip`。
`visibleCondition`（I/J = 通关第 1 关显示）**不动**：入口还是打完 1-1 就露面，
只是锁着的提示从「通关第2关解锁」换成「打赢巡逻宝箱解锁」。

幂等：四处都已是目标值 ⇒ 全部 `[skip]`。

用法：
    python tools/config/patches/apply_role_unlock_patrol.py
"""

import io
import json
import os
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
POW = os.path.abspath(os.path.join(PROJECT, '..'))
XLSX = os.path.join(POW, 'doc', '塔防数据配置', 'G-功能开启.xlsx')
CLIENT_OPEN = os.path.join(POW, 'doc', '塔防数据配置', 'json', 'client', 'open.json')
REMOTE_OPEN = os.path.join(PROJECT, 'assets', 'remoteRef', 'open.json')
SMALL_ALL = os.path.join(PROJECT, 'assets', 'remoteRef', 'refSmallAll.json')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'role_unlock_backup')

REF_ID = 2
URL = 'TabRoleMain'
COL_TIP_SHOW, COL_COND_TYPE, COL_COND_PARAM, COL_COND_TIP = 11, 18, 19, 20   # K / R / S / T
OLD_TIP = '通关第2关解锁'
NEW_TIP = '打赢巡逻宝箱解锁'
NEW_TYPE = 'territoryLevel'
NEW_PARAM = {'resId': 60001}
NEW_PARAM_TEXT = '{"resId":60001}'


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


# ---------------- xlsx ----------------
def patch_xlsx():
    import openpyxl
    wb = openpyxl.load_workbook(XLSX)
    ws = wb[wb.sheetnames[0]]
    row = None
    for r in range(1, ws.max_row + 1):
        if ws.cell(r, 1).value == REF_ID and ws.cell(r, 6).value == URL:
            row = r
            break
    if row is None:
        raise SystemExit('表里找不到 refId=%d / url=%s 那一行' % (REF_ID, URL))

    current = (ws.cell(row, COL_TIP_SHOW).value, ws.cell(row, COL_COND_TYPE).value,
               ws.cell(row, COL_COND_PARAM).value, ws.cell(row, COL_COND_TIP).value)
    target = (NEW_TIP, NEW_TYPE, NEW_PARAM_TEXT, NEW_TIP)
    if current == target:
        print('[skip] xlsx 第 %d 行已是目标值' % row)
        return
    backup(XLSX)
    ws.cell(row, COL_TIP_SHOW).value = NEW_TIP
    ws.cell(row, COL_COND_TYPE).value = NEW_TYPE
    ws.cell(row, COL_COND_PARAM).value = NEW_PARAM_TEXT
    ws.cell(row, COL_COND_TIP).value = NEW_TIP
    wb.save(XLSX)
    print('[ok] xlsx 第 %d 行：%r → %r / %s' % (row, current, target, NEW_PARAM_TEXT))


# ---------------- open.json（一行一条，两副本同源） ----------------
OLD_ROW_COND = '"condition":[{"param":{"resId":2},"tip":"%s","type":"battleLevel"}]' % OLD_TIP
NEW_ROW_COND = '"condition":[{"param":{"resId":60001},"tip":"%s","type":"%s"}]' % (NEW_TIP, NEW_TYPE)


def patch_open_json(path):
    raw = io.open(path, encoding='utf-8', newline='').read()
    lines = raw.split('\n')
    hit = None
    for index, line in enumerate(lines):
        if '"refId":%d,' % REF_ID in line and '"%s"' % URL in line:
            hit = index
            break
    if hit is None:
        raise SystemExit('%s 里找不到 refId=%d 那一行' % (path, REF_ID))
    line = lines[hit]
    if OLD_ROW_COND not in line and NEW_ROW_COND in line:
        print('[skip] %s' % os.path.relpath(path, PROJECT))
        return
    if OLD_ROW_COND not in line:
        raise SystemExit('%s 的 condition 与预期不符：%s' % (path, line[:160]))
    lines[hit] = line.replace(OLD_ROW_COND, NEW_ROW_COND).replace(
        '"tipShow":"%s"' % OLD_TIP, '"tipShow":"%s"' % NEW_TIP)
    backup(path)
    io.open(path, 'w', encoding='utf-8', newline='').write('\n'.join(lines))
    print('[ok] %s' % os.path.relpath(path, PROJECT))


# ---------------- refSmallAll.json（运行时真源，indent=0 可字节级往返） ----------------
def patch_small_all():
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    open_block = data.get('open')
    if not open_block or 'k' not in open_block or 'v' not in open_block:
        raise SystemExit('refSmallAll.json 里没有 open 块')
    keys = open_block['k']
    i_url, i_tip, i_cond = keys.index('url'), keys.index('tipShow'), keys.index('condition')
    row = None
    for item in open_block['v']:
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
    print('[ok] refSmallAll.json open 块（%d 字节 → %d 字节）' % (len(raw), len(text)))


def main():
    patch_xlsx()
    patch_open_json(CLIENT_OPEN)
    patch_open_json(REMOTE_OPEN)
    patch_small_all()


if __name__ == '__main__':
    main()
