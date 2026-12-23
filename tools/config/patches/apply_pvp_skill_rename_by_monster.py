# -*- coding: utf-8 -*-
"""克隆怪普攻/强化普攻技能行：按怪物拆分 + 改名（2026-12-22）。

需求：
  塔防出怪表已切到 50040~50064 的 25 只精英/领主克隆怪，但怪物卡 `unitSkillId`
  仍指向 15 条共享普控行（31001~31015）+ 2 条共享强化行（31051/31052），
  技能名也还是「弓兵普攻」「怪物强化范围攻击」这类通用名。
  现要求：技能名改成与怪物对应；多个怪共用同一行时拆成每怪独立一行、独立 id。

落地方案（确定性分配，写死在本表，重跑幂等）：
  1. 25 只怪各 1 条专属普攻行（名字 `<怪名>普攻`）+ 1 条专属强化行（`<怪名>强化普攻`）；
  2. 原 15 条共享普控行 31001~31015 各由「使用它的怪里 monsterId 最小的一只」继承
     （只改名 + 改 `empoweredSkillId`），其余 10 只新建 31016~31025；
  3. 原 2 条共享强化行 31051/31052 分别由 50041（近战/范围）/ 50040（远程）继承，
     其余 23 只新建 31026~31048（模板仍按源技能 mode：mode=2 克隆 31052，mode=1/3 克隆 31051）；
  4. `monsterCard` 50040~50064 的 `unitSkillId` 指向各自普攻行；
  5. 新普攻行的 `empoweredSkillId` 指向自己的专属强化行（不再指向共享强化行）。

写盘面：
  · `PVP-技能.xlsx`（sheet1）：改 17 行 B（name）/ I（empoweredSkillId），末尾追加 33 行；
  · `PVP-怪物卡牌.xlsx`（sheet1）：改 25 行 AG（unitSkillId）；
  · `json/client/{pvpSkill,monsterCard}.json`；
  · `assets/remoteRef/{pvpSkill,monsterCard}.json`（按 remote 自身 k 列序构造行）；
  · 无 sever/pvpSkill.json；sever/monsterCard.json 只含 5 列且无克隆行，不动。

幂等：按目标值收敛；现值既非原值也非目标值时拒绝写盘并报错（防手改漂移）。
xlsx 被 WPS 打开（~$ 锁文件）时拒绝写盘，先关 WPS；可先 `--skip-xlsx` 写 json/remoteRef。
"""

import io
import json
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from apply_monster_elite_lord_empowered import (  # noqa: E402
    SKILL_COLS, ordered_by_cols,
)
from apply_pvp_elite_boss_wave_balance import (  # noqa: E402
    assert_writable, backup_file, cell_text, load_json, same_number,
    write_client, write_remote,
)
from sync_treant_excel import (  # noqa: E402
    bump_dimension, build_row, find_row_by, last_data_row, read_zip_rows,
    row_of, set_cell, styles_of_row,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
POW_ROOT = os.path.dirname(PROJECT_ROOT)
DOC = os.path.join(POW_ROOT, 'doc', '塔防数据配置')
CLIENT_JSON = os.path.join(DOC, 'json', 'client')
REMOTE_REF = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef')
BACKUP_DIR = os.path.join(PROJECT_ROOT, 'tmp', 'backup_pvp_skill_rename_20261222')

SKILL_XLSX = os.path.join(DOC, 'PVP-技能.xlsx')
MONSTER_XLSX = os.path.join(DOC, 'PVP-怪物卡牌.xlsx')
SKILL_SHEET = 'xl/worksheets/sheet1.xml'
MONSTER_SHEET = 'xl/worksheets/sheet1.xml'

# ---------------------------------------------------------------- 配置（唯一真源：本表）

# 拆分前（共享行）每只克隆怪引用的普攻 id —— 用来反查模板与漂移校验
ORIGINAL_SKILL_OF_MONSTER = {
    50040: 31004, 50041: 31005, 50042: 31013, 50043: 31006, 50044: 31008,
    50045: 31006, 50046: 31012, 50047: 31007, 50048: 31008, 50049: 31009,
    50050: 31010, 50051: 31009, 50052: 31008, 50053: 31011, 50054: 31014,
    50055: 31015, 50056: 31002, 50057: 31003, 50058: 31009, 50059: 31004,
    50060: 31014, 50061: 31013, 50062: 31001, 50063: 31014, 50064: 31014,
}

# 拆分后每只怪的专属普攻行 id：
#   · 31001~31015 由原共享行原地改名继承（每个源 skill 取 monsterId 最小的怪）；
#   · 31016~31025 为其余 10 只新建。
NORMAL_SKILL_OF_MONSTER = {
    50040: 31004, 50041: 31005, 50042: 31013, 50043: 31006, 50044: 31008,
    50045: 31016, 50046: 31012, 50047: 31007, 50048: 31017, 50049: 31009,
    50050: 31010, 50051: 31018, 50052: 31019, 50053: 31011, 50054: 31014,
    50055: 31015, 50056: 31002, 50057: 31003, 50058: 31020, 50059: 31021,
    50060: 31022, 50061: 31023, 50062: 31001, 50063: 31024, 50064: 31025,
}

# 拆分后每只怪的专属强化行 id：
#   · 31052 由 50040（远程，源 31004 mode=2）继承；31051 由 50041（近战，源 31005 mode=1）继承；
#   · 31026~31048 为其余 23 只新建（模板按源技能 mode：2 → 31052，1/3 → 31051）。
EMPOWERED_SKILL_OF_MONSTER = {
    50040: 31052, 50041: 31051,
    50042: 31026, 50043: 31027, 50044: 31028, 50045: 31029, 50046: 31030,
    50047: 31031, 50048: 31032, 50049: 31033, 50050: 31034, 50051: 31035,
    50052: 31036, 50053: 31037, 50054: 31038, 50055: 31039, 50056: 31040,
    50057: 31041, 50058: 31042, 50059: 31043, 50060: 31044, 50061: 31045,
    50062: 31046, 50063: 31047, 50064: 31048,
}

# 共享行原名（漂移校验：现值只能是原名或目标名）
ORIGINAL_SKILL_NAMES = {
    31001: '弓兵普攻', 31002: '长枪兵普攻', 31003: '火法师普攻', 31004: '冰法师普攻',
    31005: '刀盾兵普攻', 31006: '民兵普攻', 31007: '长戟兵普攻', 31008: '雷法师普攻',
    31009: '重骑兵普攻', 31010: '风法师普攻', 31011: '弩兵普攻', 31012: '斧盾兵普攻',
    31013: '驭兽师普攻', 31014: '怪物范围攻击', 31015: '幽魂怪物远程物理攻击',
    31051: '怪物强化范围攻击', 31052: '怪物强化远程攻击',
}

SHARED_NORMAL_IDS = sorted(range(31001, 31016))
SHARED_EMPOWERED_IDS = [31051, 31052]
MANAGED_ORIGINAL_IDS = set(SHARED_NORMAL_IDS) | set(SHARED_EMPOWERED_IDS)

# ---------------------------------------------------------------- 小工具


def save_zip(path, member, xml):
    """只替换目标 sheet 的 xml，其余条目原样复制（备份由 backup_file 负责）。"""
    tmp = path + '.tmp'
    with zipfile.ZipFile(path) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == member:
                data = xml.encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, path)


def cell_value_for_xlsx(value):
    """client dict 值 → 单元格值：缺键 None、空串 ''、数字按原类型、对象转紧凑 json。"""
    if value is None:
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return 1 if value else 0
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    raise SystemExit('未支持的单元格值类型：%r' % (value,))


def ordered(row):
    return ordered_by_cols(row, SKILL_COLS)


# ---------------------------------------------------------------- 计算目标


def build_targets(skills_by_id, monsters_by_id):
    """返回 (targets, orig_empowered)：
    targets: {skillId: 目标行 dict（client 键序）}，共 50 行（25 普攻 + 25 强化）；
    orig_empowered: {skillId: 拆分前共享行的 empoweredSkillId}，用于 xlsx 漂移校验。
    """
    targets = {}
    orig_empowered = {}
    for monster_id in sorted(ORIGINAL_SKILL_OF_MONSTER):
        monster = monsters_by_id.get(monster_id)
        if monster is None:
            raise SystemExit('monsterCard 缺克隆行 %d' % monster_id)
        name = str(monster.get('name', '')).strip()
        if not name:
            raise SystemExit('monsterCard %d 缺 name' % monster_id)
        if not name.endswith(('精英', '领主')):
            raise SystemExit('monsterCard %d 名字 %r 不是精英/领主，拒绝改名' % (monster_id, name))
        normal_id = NORMAL_SKILL_OF_MONSTER[monster_id]
        emp_id = EMPOWERED_SKILL_OF_MONSTER[monster_id]

        template_normal = skills_by_id.get(ORIGINAL_SKILL_OF_MONSTER[monster_id])
        if template_normal is None:
            raise SystemExit('pvpSkill 缺模板行 %d' % ORIGINAL_SKILL_OF_MONSTER[monster_id])
        mode = template_normal['mode']
        emp_template_id = 31052 if mode == 2 else 31051
        if emp_id in SHARED_EMPOWERED_IDS and emp_id != emp_template_id:
            raise SystemExit('怪物 %d 的强化行 %d 与模板 %d 不符（mode=%s）'
                             % (monster_id, emp_id, emp_template_id, mode))
        emp_template = skills_by_id.get(emp_template_id)
        if emp_template is None:
            raise SystemExit('pvpSkill 缺强化模板行 %d' % emp_template_id)

        normal_row = dict(template_normal)
        normal_row['skillId'] = normal_id
        normal_row['name'] = name + '普攻'
        normal_row['empoweredSkillId'] = emp_id
        emp_row = dict(emp_template)
        emp_row['skillId'] = emp_id
        emp_row['name'] = name + '强化普攻'

        for sid, row, orig_emp in ((normal_id, normal_row, emp_template_id),
                                   (emp_id, emp_row, 0)):
            if sid in targets:
                raise SystemExit('目标技能 id %d 重复分配（%s / %s）'
                                 % (sid, targets[sid]['name'], row['name']))
            targets[sid] = ordered(row)
            orig_empowered[sid] = orig_emp

    if len(targets) != 50:
        raise SystemExit('目标技能行应为 50 行，实际 %d' % len(targets))
    for sid, target in targets.items():
        if sid in MANAGED_ORIGINAL_IDS or sid not in skills_by_id:
            continue
        # 新 id 已在表里（幂等续写）：必须是上一轮写入的同名同行，否则说明 id 冲突
        existing = skills_by_id[sid]
        if (existing.get('name') != target['name']
                or existing.get('empoweredSkillId', 0) != target.get('empoweredSkillId', 0)):
            raise SystemExit('目标 id %d 已被现有其他技能行占用（%r）'
                             % (sid, existing.get('name')))
    return targets, orig_empowered


# ---------------------------------------------------------------- 写盘步骤


def patch_skill_xlsx(path, targets, orig_empowered, apply):
    xml = read_zip_rows(path, SKILL_SHEET)
    styles = styles_of_row(xml, last_data_row(xml))
    touched_cells = touched_rows = appended = 0
    for sid in sorted(targets):
        target = targets[sid]
        rn = find_row_by(xml, 'A', sid)
        if rn is None:
            if sid in MANAGED_ORIGINAL_IDS:
                raise SystemExit('PVP-技能.xlsx 缺原共享行 %d' % sid)
            values = [cell_value_for_xlsx(target.get(key)) for key in SKILL_COLS]
            row_num = last_data_row(xml) + 1
            xml = xml.replace('</sheetData>', build_row(row_num, values, styles) + '</sheetData>', 1)
            xml = bump_dimension(xml, row_num)
            appended += 1
            continue
        body = row_of(xml, rn).group(1)
        changed = 0
        cur_name = cell_text(body, 'B')
        if cur_name != target['name']:
            if cur_name not in (ORIGINAL_SKILL_NAMES.get(sid), target['name']):
                raise SystemExit('PVP-技能.xlsx %d 名称现值 %r 既非原名也非目标名 %r'
                                 % (sid, cur_name, target['name']))
            xml = set_cell(xml, 'B%d' % rn, target['name'])
            changed += 1
        body = row_of(xml, rn).group(1)
        cur_emp = cell_text(body, 'I')
        want_emp = target.get('empoweredSkillId') or 0
        if not same_number(cur_emp, want_emp):
            if not same_number(cur_emp, orig_empowered[sid]):
                raise SystemExit('PVP-技能.xlsx %d.I 现值 %s 既非原值 %s 也非目标值 %s'
                                 % (sid, cur_emp, orig_empowered[sid], want_emp))
            xml = set_cell(xml, 'I%d' % rn, want_emp)
            changed += 1
        if changed:
            touched_cells += changed
            touched_rows += 1
    print('  xlsx %s：改 %d 行 / %d 个单元格、追加新行 %d 行（已收敛 %d 行）'
          % (os.path.basename(path), touched_rows, touched_cells, appended,
             len(targets) - appended - touched_rows))
    if apply and (touched_cells or appended):
        assert_writable(path)
        backup_file(path, BACKUP_DIR)
        save_zip(path, SKILL_SHEET, xml)
    return touched_cells + appended


def patch_monster_xlsx(path, apply):
    xml = read_zip_rows(path, MONSTER_SHEET)
    touched = 0
    for monster_id in sorted(NORMAL_SKILL_OF_MONSTER):
        target = NORMAL_SKILL_OF_MONSTER[monster_id]
        original = ORIGINAL_SKILL_OF_MONSTER[monster_id]
        rn = find_row_by(xml, 'A', monster_id)
        if rn is None:
            raise SystemExit('PVP-怪物卡牌.xlsx 找不到怪物行 %d' % monster_id)
        body = row_of(xml, rn).group(1)
        cur = cell_text(body, 'AG')
        if same_number(cur, target):
            continue
        if not same_number(cur, original):
            raise SystemExit('PVP-怪物卡牌.xlsx %d.AG 现值 %s 既非原值 %d 也非目标值 %d'
                             % (monster_id, cur, original, target))
        xml = set_cell(xml, 'AG%d' % rn, target)
        touched += 1
    print('  xlsx %s：改 unitSkillId %d 只（已收敛 %d 只）'
          % (os.path.basename(path), touched, 25 - touched))
    if apply and touched:
        assert_writable(path)
        backup_file(path, BACKUP_DIR)
        save_zip(path, MONSTER_SHEET, xml)
    return touched


def patch_skill_client(path, targets, orig_empowered, apply):
    rows = load_json(path)
    by_id = {row['skillId']: row for row in rows}
    touched_rows = appended = 0
    for sid in sorted(targets):
        target = targets[sid]
        row = by_id.get(sid)
        if row is None:
            rows.append(target)
            by_id[sid] = target
            appended += 1
            continue
        changed = 0
        cur_name = row.get('name')
        if cur_name != target['name']:
            if cur_name not in (ORIGINAL_SKILL_NAMES.get(sid), target['name']):
                raise SystemExit('client pvpSkill %d 名称现值 %r 既非原名也非目标名 %r'
                                 % (sid, cur_name, target['name']))
            row['name'] = target['name']
            changed += 1
        want_emp = target.get('empoweredSkillId', 0)
        cur_emp = row.get('empoweredSkillId')
        if cur_emp != want_emp:
            if cur_emp != orig_empowered[sid]:
                raise SystemExit('client pvpSkill %d.empoweredSkillId=%r 既非原值 %s 也非目标值 %s'
                                 % (sid, cur_emp, orig_empowered[sid], want_emp))
            row['empoweredSkillId'] = want_emp
            changed += 1
        if changed:
            touched_rows += 1
    print('  client %s：改 %d 行、追加 %d 行（已收敛 %d 行）'
          % (os.path.basename(path), touched_rows, appended,
             len(targets) - touched_rows - appended))
    if apply and (touched_rows or appended):
        backup_file(path, BACKUP_DIR)
        write_client(path, rows)
    return touched_rows + appended


def patch_skill_remote(path, targets, orig_empowered, apply):
    data = load_json(path)
    keys = data['k']
    idx = {key: i for i, key in enumerate(keys)}
    by_id = {row[idx['skillId']]: row for row in data['v']}
    touched_rows = appended = 0
    for sid in sorted(targets):
        target = targets[sid]
        row = by_id.get(sid)
        if row is None:
            data['v'].append([target.get(key) for key in keys])
            appended += 1
            continue
        changed = 0
        if row[idx['name']] != target['name']:
            if row[idx['name']] not in (ORIGINAL_SKILL_NAMES.get(sid), target['name']):
                raise SystemExit('remote pvpSkill %d 名称现值 %r 漂移' % (sid, row[idx['name']]))
            row[idx['name']] = target['name']
            changed += 1
        want_emp = target.get('empoweredSkillId', 0)
        if row[idx['empoweredSkillId']] != want_emp:
            if row[idx['empoweredSkillId']] != orig_empowered[sid]:
                raise SystemExit('remote pvpSkill %d.empoweredSkillId=%r 漂移'
                                 % (sid, row[idx['empoweredSkillId']]))
            row[idx['empoweredSkillId']] = want_emp
            changed += 1
        if changed:
            touched_rows += 1
    print('  remote %s：改 %d 行、追加 %d 行（已收敛 %d 行）'
          % (os.path.basename(path), touched_rows, appended,
             len(targets) - touched_rows - appended))
    if apply and (touched_rows or appended):
        backup_file(path, BACKUP_DIR)
        write_remote(path, data)
    return touched_rows + appended


def patch_monster_client(path, apply):
    rows = load_json(path)
    by_id = {row['id']: row for row in rows}
    touched = 0
    for monster_id in sorted(NORMAL_SKILL_OF_MONSTER):
        row = by_id.get(monster_id)
        if row is None:
            raise SystemExit('client monsterCard 缺行 %d' % monster_id)
        target = NORMAL_SKILL_OF_MONSTER[monster_id]
        current = row.get('unitSkillId')
        if current == target:
            continue
        if current != ORIGINAL_SKILL_OF_MONSTER[monster_id]:
            raise SystemExit('client monsterCard %d.unitSkillId=%r 既非原值 %d 也非目标值 %d'
                             % (monster_id, current, ORIGINAL_SKILL_OF_MONSTER[monster_id], target))
        row['unitSkillId'] = target
        touched += 1
    print('  client %s：改 unitSkillId %d 只（已收敛 %d 只）'
          % (os.path.basename(path), touched, 25 - touched))
    if apply and touched:
        backup_file(path, BACKUP_DIR)
        write_client(path, rows)
    return touched


def patch_monster_remote(path, apply):
    data = load_json(path)
    keys = data['k']
    id_in, skill_in = keys.index('id'), keys.index('unitSkillId')
    by_id = {row[id_in]: row for row in data['v']}
    touched = 0
    for monster_id in sorted(NORMAL_SKILL_OF_MONSTER):
        row = by_id.get(monster_id)
        if row is None:
            raise SystemExit('remote monsterCard 缺行 %d' % monster_id)
        target = NORMAL_SKILL_OF_MONSTER[monster_id]
        current = row[skill_in]
        if current == target:
            continue
        if current != ORIGINAL_SKILL_OF_MONSTER[monster_id]:
            raise SystemExit('remote monsterCard %d.unitSkillId=%r 漂移' % (monster_id, current))
        row[skill_in] = target
        touched += 1
    print('  remote %s：改 unitSkillId %d 只（已收敛 %d 只）'
          % (os.path.basename(path), touched, 25 - touched))
    if apply and touched:
        backup_file(path, BACKUP_DIR)
        write_remote(path, data)
    return touched


# ---------------------------------------------------------------- 主流程


def main(argv):
    apply = '--apply' in argv
    skip_xlsx = '--skip-xlsx' in argv
    print('克隆怪普攻技能改名与拆分（%s）' % ('写盘' if apply else '预演'))

    skill_client_path = os.path.join(CLIENT_JSON, 'pvpSkill.json')
    monster_client_path = os.path.join(CLIENT_JSON, 'monsterCard.json')
    skill_remote_path = os.path.join(REMOTE_REF, 'pvpSkill.json')
    monster_remote_path = os.path.join(REMOTE_REF, 'monsterCard.json')

    skills = load_json(skill_client_path)
    monsters = load_json(monster_client_path)
    targets, orig_empowered = build_targets(
        {row['skillId']: row for row in skills},
        {row['id']: row for row in monsters},
    )

    def by_id(rows, key):
        return {row[key]: row for row in rows}

    monsters_by_id = by_id(monsters, 'id')
    for monster_id in sorted(NORMAL_SKILL_OF_MONSTER):
        target = NORMAL_SKILL_OF_MONSTER[monster_id]
        original = ORIGINAL_SKILL_OF_MONSTER[monster_id]
        current = monsters_by_id[monster_id].get('unitSkillId')
        if current not in (original, target):
            raise SystemExit('client monsterCard %d.unitSkillId=%r 既非原值 %d 也非目标值 %d'
                             % (monster_id, current, original, target))

    print('目标技能行：%d（普攻 31001~31025 + 强化 31026~31048 / 31051 / 31052）'
          % len(targets))
    print('  改名的原共享行 17：%s' % ','.join(str(sid) for sid in sorted(MANAGED_ORIGINAL_IDS)))
    print('  新增行 33：%s' % ','.join(str(sid) for sid in sorted(targets) if sid not in MANAGED_ORIGINAL_IDS))
    print('怪物卡：25 只 unitSkillId 指向各自专属普攻行')

    if skip_xlsx:
        print('  [跳过 xlsx] 按 --skip-xlsx 只写 json/remoteRef；源表请关闭 WPS 后重跑 --apply 续写')
    else:
        patch_skill_xlsx(SKILL_XLSX, targets, orig_empowered, apply)
        patch_monster_xlsx(MONSTER_XLSX, apply)

    patch_skill_client(skill_client_path, targets, orig_empowered, apply)
    patch_monster_client(monster_client_path, apply)
    patch_skill_remote(skill_remote_path, targets, orig_empowered, apply)
    patch_monster_remote(monster_remote_path, apply)

    if not apply:
        print('预演结束。确认无误后加 --apply；备份目录 %s' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    else:
        print('写盘完成。备份目录：%s' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
