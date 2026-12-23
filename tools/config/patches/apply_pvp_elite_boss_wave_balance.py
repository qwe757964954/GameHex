# -*- coding: utf-8 -*-
"""PVP 精英/领主怪接线与数值调整（2026-12-22）。

需求：
  1. `defenceModWave`（PVP-关卡.xlsx / 塔防出怪表）：怪物类型=3（BOSS）的行，
     按名字映射到同名精英/领主克隆行（monsterType=3 且 monsterId=50009 → 50047）。
     只替换存在克隆行（MONSTER_CLONES 新 id）的 BOSS 行；普通怪（type=1）与
     无克隆行的巡逻精英/BOSS 行保持原 id。
  2. 25 只精英/领主克隆怪（monsterCard 50040~50064）：
     unitMaxHp ×2、unitAttack ×2、unitMoveSpeed ×0.8（降移速）；
     baseHp（建筑基础生命）不动。
  3. 补充 5 条空 desc 的克隆普攻行（31001/31002/31004/31005/31010）。

写盘面（三写 + server 精简列）：
  · 源表 zip 级手术：`PVP-关卡.xlsx`（sheet3）/ `PVP-怪物卡牌.xlsx`（sheet1）/
    `PVP-技能.xlsx`（sheet1），只替换目标单元格，沿用原样式；
  · `json/client/{defenceModWave,monsterCard,pvpSkill}.json`；
  · `json/sever/defenceModWave.json`（服务端精简 4 列，monsterId 同步）；
  · `assets/remoteRef/{defenceModWave,monsterCard,pvpSkill}.json`（{k,v,c:1}，
    行按 remote 自身 k 列序取键，不按 xlsx 列序）。

幂等：按目标值收敛；现值既非原值也非目标值时拒绝写盘并报错（防手改漂移）。
xlsx 被 WPS 打开（~$ 锁文件）时拒绝写盘，先关 WPS。
"""

import io
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import (  # noqa: E402
    find_row_by, read_zip_rows, row_of, set_cell, write_zip,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
POW_ROOT = os.path.dirname(PROJECT_ROOT)
DOC = os.path.join(POW_ROOT, 'doc', '塔防数据配置')
CLIENT_JSON = os.path.join(DOC, 'json', 'client')
SEVER_JSON = os.path.join(DOC, 'json', 'sever')
REMOTE_REF = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef')
BACKUP_DIR = os.path.join(PROJECT_ROOT, 'tmp', 'backup_pvp_elite_boss_balance_20261222')

WAVE_XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
WAVE_SHEET = 'xl/worksheets/sheet3.xml'      # 塔防出怪表
MONSTER_XLSX = os.path.join(DOC, 'PVP-怪物卡牌.xlsx')
MONSTER_SHEET = 'xl/worksheets/sheet1.xml'
SKILL_XLSX = os.path.join(DOC, 'PVP-技能.xlsx')
SKILL_SHEET = 'xl/worksheets/sheet1.xml'

# ---------------------------------------------------------------- 配置（唯一真源：本表）

# 基础怪 id → 克隆 id（与 apply_monster_elite_lord_empowered.py 的 MONSTER_CLONES 对齐）
MONSTER_CLONES = {
    50007: 50040, 50008: 50041, 50015: 50042, 50016: 50043, 50024: 50044,
    50025: 50045, 50033: 50046, 50009: 50047, 50010: 50048, 50011: 50049,
    50012: 50050, 50017: 50051, 50018: 50052, 50019: 50053, 50020: 50054,
    50026: 50055, 50027: 50056, 50028: 50057, 50029: 50058, 50034: 50059,
    50035: 50060, 50036: 50061, 50037: 50062, 50038: 50063, 50039: 50064,
}

# 25 只克隆行原值（unitMaxHp, unitAttack, unitMoveSpeed），用于幂等与漂移校验
ORIGINAL_MONSTER_STATS = {
    50040: (400, 52, 32), 50041: (700, 24, 32), 50042: (120, 24, 32),
    50043: (240, 48, 32), 50044: (240, 48, 32), 50045: (800, 18, 32),
    50046: (800, 30, 20), 50047: (1000, 130, 32), 50048: (600, 120, 28),
    50049: (1000, 130, 32), 50050: (1200, 120, 32), 50051: (600, 130, 32),
    50052: (700, 140, 32), 50053: (600, 120, 32), 50054: (1000, 130, 32),
    50055: (600, 120, 32), 50056: (700, 140, 32), 50057: (600, 120, 32),
    50058: (1000, 130, 32), 50059: (600, 120, 25), 50060: (700, 150, 25),
    50061: (600, 120, 25), 50062: (600, 120, 25), 50063: (4000, 520, 32),
    50064: (4000, 520, 32),
}

HP_MULTIPLIER = 2
ATTACK_MULTIPLIER = 2
MOVE_SPEED_MULTIPLIER = 0.8

# 5 条空 desc 普攻行文案（与已有普攻描述同风格）
SKILL_DESCS = {
    31001: '拉弓射出一支箭矢，远程命中敌人。',
    31002: '挺枪向前突刺，命中后使目标进入重伤状态，承受伤害提高。',
    31004: '凝聚冰锥射出，命中后使目标冻伤，移动速度降低。',
    31005: '挥刀劈砍并配合盾牌冲撞，近身打击目标。',
    31010: '汇聚气流射出一枚风弹，远程命中敌人。',
}

# ---------------------------------------------------------------- 小工具


def load_json(path):
    with io.open(path, encoding='utf-8') as handle:
        return json.load(handle)


def dump_number(value):
    """数值文本：整数不带小数点，小数用最短十进制（25.6 / 22.4 / 16）。"""
    if isinstance(value, int):
        return str(value)
    if float(value).is_integer():
        return str(int(value))
    return ('%.6f' % value).rstrip('0').rstrip('.')


def round_speed(value):
    result = round(value * MOVE_SPEED_MULTIPLIER, 1)
    return int(result) if float(result).is_integer() else result


def assert_writable(path):
    lock = os.path.join(os.path.dirname(path), '~$' + os.path.basename(path))
    if os.path.exists(lock):
        raise SystemExit('源表正被 WPS 打开（发现锁文件 %s），请先关闭再 --apply' % os.path.basename(lock))
    try:
        with open(path, 'ab'):
            pass
    except OSError as error:
        raise SystemExit('源表不可写（%s）：%s' % (os.path.basename(path), error))


def backup_file(path, backup_dir):
    os.makedirs(backup_dir, exist_ok=True)
    target = os.path.join(backup_dir, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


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


def cell_text(row_body, col):
    match = re.search(r'<c r="%s\d+"[^>]*?(?:/>|>(.*?)</c>)' % col, row_body, re.S)
    if not match:
        return ''
    inner = match.group(1) or ''
    texts = re.findall(r'<t[^>]*>(.*?)</t>', inner, re.S)
    if texts:
        return ''.join(texts)
    values = re.findall(r'<v>(.*?)</v>', inner, re.S)
    return values[0] if values else ''


def same_number(text, expected):
    if text == '':
        return False
    try:
        return abs(float(text) - float(expected)) < 1e-9
    except ValueError:
        return False


def wave_key_of_row(row_body):
    return (int(float(cell_text(row_body, 'A'))), int(float(cell_text(row_body, 'B'))))


def find_wave_rows(xml):
    """返回 {(startId, waveId): (row_num, row_body)}。"""
    result = {}
    for match in re.finditer(r'<row r="(\d+)"[^>]*>(.*?)</row>', xml, re.S):
        row_num = int(match.group(1))
        body = match.group(2)
        if not re.search(r'<c r="A%d"' % row_num, body):
            continue
        try:
            result[wave_key_of_row(body)] = (row_num, body)
        except ValueError:
            continue
    return result


# ---------------------------------------------------------------- 计算目标改动


def build_wave_edits(client_rows):
    """返回 [(index, startId, waveId, base_id, clone_id)]；只改 monsterType=3 且有克隆行的行。

    已是克隆 id 的行也保留在清单里（base_id 反查回来），这样半写盘后可安全重跑续写。
    """
    clone_to_base = {clone: base for base, clone in MONSTER_CLONES.items()}
    edits = []
    for index, row in enumerate(client_rows):
        if row.get('monsterType') != 3:
            continue
        current_id = row.get('monsterId')
        if current_id in MONSTER_CLONES:
            base_id = current_id
        elif current_id in clone_to_base:
            base_id = clone_to_base[current_id]
        else:
            continue
        edits.append((index, row['startId'], row['waveId'], base_id, MONSTER_CLONES[base_id]))
    return edits


def build_monster_edits(client_rows):
    """返回 {id: (old_hp, old_atk, old_spd, new_hp, new_atk, new_spd)}（25 只全量，含已收敛行）。"""
    by_id = {row['id']: row for row in client_rows}
    edits = {}
    for monster_id, original in ORIGINAL_MONSTER_STATS.items():
        row = by_id.get(monster_id)
        if row is None:
            raise SystemExit('monsterCard 缺克隆行 %d' % monster_id)
        old_hp, old_atk, old_spd = original
        new_hp, new_atk, new_spd = old_hp * HP_MULTIPLIER, old_atk * ATTACK_MULTIPLIER, round_speed(old_spd)
        current = (row.get('unitMaxHp'), row.get('unitAttack'), row.get('unitMoveSpeed'))
        if current not in ((old_hp, old_atk, old_spd), (new_hp, new_atk, new_spd)):
            raise SystemExit('monsterCard %d 现值 %r 既不是原值 %r 也不是目标值 %r，拒绝覆盖'
                             % (monster_id, current, (old_hp, old_atk, old_spd), (new_hp, new_atk, new_spd)))
        edits[monster_id] = (old_hp, old_atk, old_spd, new_hp, new_atk, new_spd)
    return edits


def build_skill_edits(client_rows):
    by_id = {row['skillId']: row for row in client_rows}
    edits = {}
    for skill_id, desc in SKILL_DESCS.items():
        row = by_id.get(skill_id)
        if row is None:
            raise SystemExit('pvpSkill 缺行 %d' % skill_id)
        current = row.get('desc')
        if current not in (None, '', desc):
            raise SystemExit('pvpSkill %d 已有非空 desc %r，拒绝覆盖' % (skill_id, current))
        edits[skill_id] = desc
    return edits


# ---------------------------------------------------------------- 写盘步骤


def patch_wave_xlsx(path, edits, apply):
    xml = read_zip_rows(path, WAVE_SHEET)
    rows = find_wave_rows(xml)
    changed = 0
    for _index, start_id, wave_id, base_id, clone_id in edits:
        hit = rows.get((start_id, wave_id))
        if hit is None:
            raise SystemExit('PVP-关卡.xlsx 塔防出怪表找不到 (startId=%d, waveId=%d)' % (start_id, wave_id))
        row_num, body = hit
        current = cell_text(body, 'D')
        if same_number(current, clone_id):
            continue
        if not same_number(current, base_id):
            raise SystemExit('塔防出怪表 (startId=%d, waveId=%d) D 列现值 %s 既非 %d 也非 %d'
                             % (start_id, wave_id, current, base_id, clone_id))
        xml = set_cell(xml, 'D%d' % row_num, clone_id)
        changed += 1
    print('  xlsx %s：替换怪物 id %d 处（待处理 %d 条，已收敛 %d 条）'
          % (os.path.basename(path), changed, len(edits), len(edits) - changed))
    if apply and changed:
        assert_writable(path)
        backup_file(path, BACKUP_DIR)
        write_zip(path, WAVE_SHEET, xml, BACKUP_DIR)
    return changed


def patch_monster_xlsx(path, edits, apply):
    xml = read_zip_rows(path, MONSTER_SHEET)
    changed = 0
    for monster_id, (old_hp, old_atk, old_spd, hp, atk, spd) in sorted(edits.items()):
        row_num = find_row_by(xml, 'A', monster_id)
        if row_num is None:
            raise SystemExit('PVP-怪物卡牌.xlsx 找不到怪物行 %d' % monster_id)
        touched = False
        for col, old_value, target in (('T', old_hp, hp), ('U', old_atk, atk), ('V', old_spd, spd)):
            body = row_of(xml, row_num).group(1)
            current = cell_text(body, col)
            if same_number(current, target):
                continue
            if not same_number(current, old_value):
                raise SystemExit('PVP-怪物卡牌.xlsx %d.%s 现值 %s 既非 %s 也非 %s'
                                 % (monster_id, col, current, dump_number(old_value), dump_number(target)))
            xml = set_cell(xml, '%s%d' % (col, row_num), target)
            touched = True
        if touched:
            changed += 1
    print('  xlsx %s：调整精英/领主 %d 只（已收敛 %d 只）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        assert_writable(path)
        backup_file(path, BACKUP_DIR)
        write_zip(path, MONSTER_SHEET, xml, BACKUP_DIR)
    return changed


def patch_skill_xlsx(path, edits, apply):
    xml = read_zip_rows(path, SKILL_SHEET)
    changed = 0
    for skill_id, desc in sorted(edits.items()):
        row_num = find_row_by(xml, 'A', skill_id)
        if row_num is None:
            raise SystemExit('PVP-技能.xlsx 找不到技能行 %d' % skill_id)
        body = row_of(xml, row_num).group(1)
        current = cell_text(body, 'W')
        if current == desc:
            continue
        if current not in ('',):
            raise SystemExit('PVP-技能.xlsx %d.W 已有文案 %r，拒绝覆盖' % (skill_id, current))
        xml = set_cell(xml, 'W%d' % row_num, desc)
        changed += 1
    print('  xlsx %s：补充普攻 desc %d 条（已收敛 %d 条）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        assert_writable(path)
        backup_file(path, BACKUP_DIR)
        write_zip(path, SKILL_SHEET, xml, BACKUP_DIR)
    return changed


def patch_wave_client(path, edits, apply):
    rows = load_json(path)
    changed = 0
    for index, _start_id, _wave_id, base_id, clone_id in edits:
        current = rows[index].get('monsterId')
        if current == clone_id:
            continue
        if current != base_id:
            raise SystemExit('client defenceModWave 行 %d monsterId=%r 既非 %d 也非 %d'
                             % (index, current, base_id, clone_id))
        rows[index]['monsterId'] = clone_id
        changed += 1
    print('  client %s：替换 monsterId %d 处（已收敛 %d 处）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_client(path, rows)
    return changed


def patch_wave_sever(path, edits, apply):
    rows = load_json(path)
    by_key = {(row['startId'], row['waveId']): row for row in rows}
    changed = 0
    for _index, start_id, wave_id, base_id, clone_id in edits:
        row = by_key.get((start_id, wave_id))
        if row is None:
            raise SystemExit('sever defenceModWave 缺 (startId=%d, waveId=%d)' % (start_id, wave_id))
        current = row.get('monsterId')
        if current == clone_id:
            continue
        if current != base_id:
            raise SystemExit('sever defenceModWave (%d,%d) monsterId=%r 既非 %d 也非 %d'
                             % (start_id, wave_id, current, base_id, clone_id))
        row['monsterId'] = clone_id
        changed += 1
    print('  sever %s：替换 monsterId %d 处（已收敛 %d 处）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_client(path, rows)
    return changed


def patch_wave_remote(path, edits, apply):
    data = load_json(path)
    keys = data['k']
    start_in, wave_in = keys.index('startId'), keys.index('waveId')
    monster_in = keys.index('monsterId')
    by_key = {(row[start_in], row[wave_in]): row for row in data['v']}
    changed = 0
    for _index, start_id, wave_id, base_id, clone_id in edits:
        row = by_key.get((start_id, wave_id))
        if row is None:
            raise SystemExit('remote defenceModWave 缺 (startId=%d, waveId=%d)' % (start_id, wave_id))
        current = row[monster_in]
        if current == clone_id:
            continue
        if current != base_id:
            raise SystemExit('remote defenceModWave (%d,%d) monsterId=%r 既非 %d 也非 %d'
                             % (start_id, wave_id, current, base_id, clone_id))
        row[monster_in] = clone_id
        changed += 1
    print('  remote %s：替换 monsterId %d 处（已收敛 %d 处）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_remote(path, data)
    return changed


def patch_monster_client(path, edits, apply):
    rows = load_json(path)
    by_id = {row['id']: row for row in rows}
    changed = 0
    for monster_id, (old_hp, old_atk, old_spd, hp, atk, spd) in sorted(edits.items()):
        row = by_id[monster_id]
        current = (row.get('unitMaxHp'), row.get('unitAttack'), row.get('unitMoveSpeed'))
        if current == (hp, atk, spd):
            continue
        if current != (old_hp, old_atk, old_spd):
            raise SystemExit('client monsterCard %d 现值 %r 漂移' % (monster_id, current))
        row['unitMaxHp'], row['unitAttack'], row['unitMoveSpeed'] = hp, atk, spd
        changed += 1
    print('  client %s：调整数值 %d 行（已收敛 %d 行）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_client(path, rows)
    return changed


def patch_monster_remote(path, edits, apply):
    data = load_json(path)
    keys = data['k']
    id_in = keys.index('id')
    hp_in, atk_in, spd_in = keys.index('unitMaxHp'), keys.index('unitAttack'), keys.index('unitMoveSpeed')
    by_id = {row[id_in]: row for row in data['v']}
    changed = 0
    for monster_id, (old_hp, old_atk, old_spd, hp, atk, spd) in sorted(edits.items()):
        row = by_id.get(monster_id)
        if row is None:
            raise SystemExit('remote monsterCard 缺行 %d' % monster_id)
        current = (row[hp_in], row[atk_in], row[spd_in])
        if current == (hp, atk, spd):
            continue
        if current != (old_hp, old_atk, old_spd):
            raise SystemExit('remote monsterCard %d 现值 %r 漂移' % (monster_id, current))
        row[hp_in], row[atk_in], row[spd_in] = hp, atk, spd
        changed += 1
    print('  remote %s：调整数值 %d 行（已收敛 %d 行）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_remote(path, data)
    return changed


def patch_skill_client(path, edits, apply):
    rows = load_json(path)
    by_id = {row['skillId']: row for row in rows}
    changed = 0
    for skill_id, desc in sorted(edits.items()):
        current = by_id[skill_id].get('desc')
        if current == desc:
            continue
        if current not in (None, ''):
            raise SystemExit('client pvpSkill %d 已有非空 desc %r' % (skill_id, current))
        by_id[skill_id]['desc'] = desc
        changed += 1
    print('  client %s：补充 desc %d 条（已收敛 %d 条）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_client(path, rows)
    return changed


def patch_skill_remote(path, edits, apply):
    data = load_json(path)
    keys = data['k']
    id_in = keys.index('skillId')
    desc_in = keys.index('desc')
    by_id = {row[id_in]: row for row in data['v']}
    changed = 0
    for skill_id, desc in sorted(edits.items()):
        row = by_id.get(skill_id)
        if row is None:
            raise SystemExit('remote pvpSkill 缺行 %d' % skill_id)
        current = row[desc_in]
        if current == desc:
            continue
        if current not in (None, ''):
            raise SystemExit('remote pvpSkill %d 已有非空 desc %r' % (skill_id, current))
        row[desc_in] = desc
        changed += 1
    print('  remote %s：补充 desc %d 条（已收敛 %d 条）'
          % (os.path.basename(path), changed, len(edits) - changed))
    if apply and changed:
        backup_file(path, BACKUP_DIR)
        write_remote(path, data)
    return changed


# ---------------------------------------------------------------- 主流程


def main(argv):
    apply = '--apply' in argv
    skip_xlsx = '--skip-xlsx' in argv
    print('PVP 精英/领主接线与数值调整（%s）' % ('写盘' if apply else '预演'))

    wave_client_path = os.path.join(CLIENT_JSON, 'defenceModWave.json')
    monster_client_path = os.path.join(CLIENT_JSON, 'monsterCard.json')
    skill_client_path = os.path.join(CLIENT_JSON, 'pvpSkill.json')

    wave_edits = build_wave_edits(load_json(wave_client_path))
    monster_edits = build_monster_edits(load_json(monster_client_path))
    skill_edits = build_skill_edits(load_json(skill_client_path))

    print('波次表：BOSS 行 id 替换 %d 处（%d 个目标怪）'
          % (len(wave_edits), len({edit[4] for edit in wave_edits})))
    print('怪物卡：%d 只精英/领主待调整数值（%s）'
          % (len(monster_edits), ','.join(str(k) for k in sorted(monster_edits))))
    print('技能表：%d 条普攻 desc 待补充（%s）'
          % (len(skill_edits), ','.join(str(k) for k in sorted(skill_edits))))

    if skip_xlsx:
        print('  [跳过 xlsx] 按 --skip-xlsx 只写 json/remoteRef；源表请关闭 WPS 后重跑 --apply 续写')
    else:
        patch_wave_xlsx(WAVE_XLSX, wave_edits, apply)
        patch_monster_xlsx(MONSTER_XLSX, monster_edits, apply)
        patch_skill_xlsx(SKILL_XLSX, skill_edits, apply)

    patch_wave_client(wave_client_path, wave_edits, apply)
    patch_monster_client(monster_client_path, monster_edits, apply)
    patch_skill_client(skill_client_path, skill_edits, apply)
    patch_wave_sever(os.path.join(SEVER_JSON, 'defenceModWave.json'), wave_edits, apply)

    patch_wave_remote(os.path.join(REMOTE_REF, 'defenceModWave.json'), wave_edits, apply)
    patch_monster_remote(os.path.join(REMOTE_REF, 'monsterCard.json'), monster_edits, apply)
    patch_skill_remote(os.path.join(REMOTE_REF, 'pvpSkill.json'), skill_edits, apply)

    if not apply:
        print('预演结束。确认无误后加 --apply；备份目录 %s' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    else:
        print('写盘完成。备份目录：%s' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
