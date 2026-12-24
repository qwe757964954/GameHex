# -*- coding: utf-8 -*-
"""PVP 关卡奖励资源 18001 → 16014（2026-12-24）。

需求：整个 PVP 关卡里奖励资源涉及到 18001（天赋石·用于主角升级）的统一改成 16014
（天赋石·用于民兵天赋）。

写盘面（`PVP-关卡.xlsx` 四张含 18001 奖励的表 + `PVP-建筑.xlsx` 救援宝箱，
不涉及其它玩法表）：
  · 源表 `PVP-关卡.xlsx` / `PVP-建筑.xlsx`：`xl/sharedStrings.xml` 里含
    `"resId":18001` 的奖励 JSON 共享串原地改 16014（有紧凑 `"resId":18001` 与
    带空格 `"resId": 18001` 两种写法，都保留原格式，只换数字）；
  · `json/client/`：`levelInfo.idleReward`、`levelMapGrideReward.rewardGroup`、
    `monsterBoxRescue.addReward`；
  · `json/sever/`：`levelInfo.idleReward`、`openGridReward.gridRewards`、
    `defenceWaveReward.waveRewards`、`levelMapGrideReward.rewardGroup`；
  · `assets/remoteRef/`：`levelInfo.idleReward`、
    `levelMapGrideReward.rewardGroup`、`monsterBoxRescue.addReward`。

幂等：按 resId 目标值收敛；只把 18001 改成 16014，其余字段与格式原样保留。
xlsx 被 WPS 打开（~$ 锁文件）时拒绝写盘，先关 WPS。
"""

import io
import json
import os
import re
import shutil
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import read_zip_rows  # noqa: E402

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
POW_ROOT = os.path.dirname(PROJECT_ROOT)
DOC = os.path.join(POW_ROOT, 'doc', '塔防数据配置')
CLIENT_JSON = os.path.join(DOC, 'json', 'client')
SEVER_JSON = os.path.join(DOC, 'json', 'sever')
REMOTE_REF = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef')
BACKUP_DIR = os.path.join(PROJECT_ROOT, 'tmp', 'backup_pvp_level_reward_16014_20261224')

LEVEL_XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
BUILDING_XLSX = os.path.join(DOC, 'PVP-建筑.xlsx')
XLSX_TARGETS = [LEVEL_XLSX, BUILDING_XLSX]
SHARED_STRINGS = 'xl/sharedStrings.xml'

FROM_ITEM_ID = 18001
TO_ITEM_ID = 16014

# (json 文件名, 奖励字段)
CLIENT_TARGETS = [
    ('levelInfo.json', 'idleReward'),
    ('levelMapGrideReward.json', 'rewardGroup'),
    ('monsterBoxRescue.json', 'addReward'),
]
SEVER_TARGETS = [
    ('levelInfo.json', 'idleReward'),
    ('openGridReward.json', 'gridRewards'),
    ('defenceWaveReward.json', 'waveRewards'),
    ('levelMapGrideReward.json', 'rewardGroup'),
]
REMOTE_TARGETS = [
    ('levelInfo.json', 'idleReward'),
    ('levelMapGrideReward.json', 'rewardGroup'),
    ('monsterBoxRescue.json', 'addReward'),
]

SHARED_RES_PATTERN = re.compile(r'(&quot;resId&quot;:\s*)%d(?=\s*[,}])' % FROM_ITEM_ID)


# ---------------------------------------------------------------- 小工具


def load_json(path):
    with io.open(path, encoding='utf-8') as handle:
        return json.load(handle)


def assert_writable(path):
    lock = os.path.join(os.path.dirname(path), '~$' + os.path.basename(path))
    if os.path.exists(lock):
        raise SystemExit('源表正被 WPS 打开（发现锁文件 %s），请先关闭再 --apply' % os.path.basename(lock))
    try:
        with open(path, 'ab'):
            pass
    except OSError as error:
        raise SystemExit('源表不可写（%s）：%s' % (os.path.basename(path), error))


def backup_once(path, backup_dir):
    os.makedirs(backup_dir, exist_ok=True)
    target = os.path.join(backup_dir, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


def save_zip_member(path, member, xml):
    tmp = path + '.tmp'
    with zipfile.ZipFile(path) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == member:
                data = xml.encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, path)


def write_client(path, rows):
    text = '[' + ',\n'.join(
        json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in rows) + ']'
    with io.open(path, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write(text)


def write_remote(path, data):
    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    with io.open(path, encoding='utf-8') as handle:
        raw = handle.read()
    if raw.endswith('\n'):
        text += '\n'
    with io.open(path, 'w', encoding='utf-8', newline='') as handle:
        handle.write(text)


def swap_rewards(rewards):
    """就地把奖励数组里的 resId 18001 → 16014，返回 (改动数, 残留数)。"""
    changed = 0
    if not isinstance(rewards, list):
        return changed, 0
    for reward in rewards:
        if not isinstance(reward, dict):
            continue
        if reward.get('resId') == FROM_ITEM_ID:
            reward['resId'] = TO_ITEM_ID
            changed += 1
    remaining = sum(1 for reward in rewards
                    if isinstance(reward, dict) and reward.get('resId') == FROM_ITEM_ID)
    return changed, remaining


# ---------------------------------------------------------------- xlsx


def count_xlsx_cells(xlsx_path, xml):
    """统计引用含 18001 共享串的单元格数（仅用于报告/校验）。"""
    blocks = re.findall(r'<si>(.*?)</si>', xml, re.S)
    hit_indices = {index for index, block in enumerate(blocks) if SHARED_RES_PATTERN.search(block)}
    if not hit_indices:
        return 0, 0
    cells = 0
    with zipfile.ZipFile(xlsx_path) as book:
        for name in book.namelist():
            if not (name.startswith('xl/worksheets/') and name.endswith('.xml')):
                continue
            sheet = book.read(name).decode('utf-8')
            for match in re.finditer(r'<c [^>]*t="s"[^>]*>\s*<v>(\d+)</v>\s*</c>', sheet):
                if int(match.group(1)) in hit_indices:
                    cells += 1
    return len(hit_indices), cells


def patch_xlsx(apply, xlsx_path):
    name = os.path.basename(xlsx_path)
    xml = read_zip_rows(xlsx_path, SHARED_STRINGS)
    matches = SHARED_RES_PATTERN.findall(xml)
    shared_count, cell_count = count_xlsx_cells(xlsx_path, xml)
    print('  xlsx %s：共享串 %d 个（%d 个单元格）待改 resId %d → %d%s'
          % (name, shared_count, cell_count, FROM_ITEM_ID, TO_ITEM_ID, '' if matches else '（已收敛）'))
    if not matches:
        if re.search(r'&quot;resId&quot;:\s*%d(?=\s*[,}])' % FROM_ITEM_ID, xml):
            raise SystemExit('%s 仍有未匹配的 %d 奖励写法，请人工确认' % (name, FROM_ITEM_ID))
        return 0
    new_xml = SHARED_RES_PATTERN.sub(lambda m: m.group(1) + str(TO_ITEM_ID), xml)
    if apply:
        assert_writable(xlsx_path)
        backup_once(xlsx_path, BACKUP_DIR)
        save_zip_member(xlsx_path, SHARED_STRINGS, new_xml)
    return len(matches)


# ---------------------------------------------------------------- json


def patch_client(apply, name, field):
    path = os.path.join(CLIENT_JSON, name)
    rows = load_json(path)
    changed = left = 0
    for row in rows:
        hit, remaining = swap_rewards(row.get(field))
        changed += hit
        left += remaining
    if left:
        raise SystemExit('client %s.%s 仍有 %d 处 resId %d 未替换' % (name, field, left, FROM_ITEM_ID))
    print('  client %s.%s：改 %d 处%s' % (name, field, changed, '' if changed else '（已收敛）'))
    if apply and changed:
        backup_once(path, BACKUP_DIR)
        write_client(path, rows)

    return changed


def patch_sever(apply, name, field):
    path = os.path.join(SEVER_JSON, name)
    rows = load_json(path)
    changed = left = 0
    for row in rows:
        hit, remaining = swap_rewards(row.get(field))
        changed += hit
        left += remaining
    if left:
        raise SystemExit('sever %s.%s 仍有 %d 处 resId %d 未替换' % (name, field, left, FROM_ITEM_ID))
    print('  sever %s.%s：改 %d 处%s' % (name, field, changed, '' if changed else '（已收敛）'))
    if apply and changed:
        backup_once(path, BACKUP_DIR)
        write_client(path, rows)
    return changed


def patch_remote(apply, name, field):
    path = os.path.join(REMOTE_REF, name)
    data = load_json(path)
    keys = data['k']
    if field not in keys:
        raise SystemExit('remote %s 缺列 %s' % (name, field))
    index = keys.index(field)
    changed = left = 0
    for row in data['v']:
        hit, remaining = swap_rewards(row[index])
        changed += hit
        left += remaining
    if left:
        raise SystemExit('remote %s.%s 仍有 %d 处 resId %d 未替换' % (name, field, left, FROM_ITEM_ID))
    print('  remote %s.%s：改 %d 处%s' % (name, field, changed, '' if changed else '（已收敛）'))
    if apply and changed:
        backup_once(path, BACKUP_DIR)
        write_remote(path, data)
    return changed


def main(argv):
    apply = '--apply' in argv
    print('PVP 关卡奖励 18001 → 16014（%s）' % ('写盘' if apply else '预演'))
    total = 0
    for xlsx_path in XLSX_TARGETS:
        total += patch_xlsx(apply, xlsx_path)
    for name, field in CLIENT_TARGETS:
        total += patch_client(apply, name, field)
    for name, field in SEVER_TARGETS:
        total += patch_sever(apply, name, field)
    for name, field in REMOTE_TARGETS:
        total += patch_remote(apply, name, field)
    if total:
        print('%s结束：共 %d 处改动；备份目录 %s'
              % ('写盘' if apply else '预演', total, BACKUP_DIR))
    else:
        print('全部已收敛，无需写盘')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
