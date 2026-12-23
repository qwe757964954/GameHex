# -*- coding: utf-8 -*-
"""精英/领主怪物批量落地：怪物行克隆 + 强化普攻技能行。

需求（2026-12-22 讨论定案）：
  1. 品级 3/4 的怪物（精英/领主）不改名（同名 pvpCard 映射是活依赖，改名会断
     守护怪小卡说明与本地 PVE 敌方卡组构建），改为**新增克隆行**：
     25 只怪 → 50040~50064，名字后缀「精英」(rarity 3) /「领主」(rarity 4)，
     本体数值原样克隆，unitId = 自身新 id，unitSkillId 指向新普控行。
  2. 每条被精英/领主引用的源普控行克隆一行（不改共享行，玩家卡零影响）：
     31001~31015，强化次数 H=5，强化技能 I 指向强化行。
  3. 两行强化行（全怪通用）：
     · 31051 近战/范围强化 = 克隆 30667（怪物范围攻击，普攻爆炸）+ damageRate 3；
     · 31052 远程强化 = 克隆 30671（幽魂怪物远程物理攻击）+ damageRate 3
       + effectPrefabPath 换 `units/projectiles/子弹_新怪物_强化/子弹_新怪物_强化`
       （该 prefab 由资源步骤复制，内容放大 2 倍；原 子弹_新怪物 prefab 被
       30671/急冻瓜共用，不能直接改）。
  4. 强化行归属按**源技能 mode** 而不是怪物 attackStyle：mode=1/3 → 31051，
     mode=2 → 31052（强化击替换普攻档案，与单位实际攻击形态保持一致）。

写盘三写（与 add_pvp_skill_desc_column.py 同套路）：
  · 源表 zip 级手术：`PVP-怪物卡牌.xlsx` / `PVP-技能.xlsx`（t="inlineStr" + 沿用
    末行样式，None = 空 numeric 单元格、'' = 空 inlineStr，与导出器口径一致）；
  · `json/client/monsterCard.json`、`json/client/pvpSkill.json`（稀疏键 dict，
    每行一行文本）；
  · `assets/remoteRef/monsterCard.json`、`assets/remoteRef/pvpSkill.json`
    （{k,v,c:1} 列存，缺键 → null）。

幂等：按 A 列 id upsert，client/remote 按 id 查重跳过。xlsx 被 WPS 占用时拒绝写盘。
"""

import io
import json
import os
import re
import shutil
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import (  # noqa: E402
    bump_dimension, build_row, cell_xml, find_row_by, last_data_row,
    read_zip_rows, row_of, styles_of_row, write_zip,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
POW_ROOT = os.path.dirname(PROJECT_ROOT)
DOC = os.path.join(POW_ROOT, 'doc', '塔防数据配置')
CLIENT_JSON = os.path.join(DOC, 'json', 'client')
REMOTE_REF = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef')
BACKUP_DIR = os.path.join(PROJECT_ROOT, 'tmp', 'backup_monster_elite_lord_20261222')

MONSTER_XLSX = os.path.join(DOC, 'PVP-怪物卡牌.xlsx')
SKILL_XLSX = os.path.join(DOC, 'PVP-技能.xlsx')
MONSTER_SHEET = 'xl/worksheets/sheet1.xml'
SKILL_SHEET = 'xl/worksheets/sheet1.xml'

# ---------------------------------------------------------------- 列顺序（与表头第 5 行一致）

MONSTER_COLS = ['id', 'name', 'type', 'rarity', 'unitId', 'traits', 'enabled', 'description',
                'buildSeconds', 'buildAttackTime', 'buildAttackRange', 'buildDamge',
                'goldDigTime', 'soilderAddTime', 'cycleBaseValue', 'buildDigGoldNum',
                'baseHp', 'buildNumLimit', 'cyclePerTierValue', 'unitMaxHp', 'unitAttack',
                'unitMoveSpeed', 'unitAttackRange', 'unitAttackInterval', 'unitAttackDuration',
                'unitAttackHitTime', 'unitBodyRadius', 'unitFlying', 'unitCanAttackAir',
                'unitHero', 'unitStatus', 'unitPrefabPath', 'unitSkillId', 'attackStyle',
                'headIcon', 'buildIcon', 'prefabSize']

SKILL_COLS = ['skillId', 'name', 'mode', 'effectKey', 'projectileKey', 'projectileSpeed',
              'areaRadius', 'empoweredEvery', 'empoweredSkillId', 'effectPrefabPath',
              'trigger', 'cooldown', 'damageRate', 'durationSeconds', 'waves', 'slowRatio',
              'onHitStatusId', 'secondarySkillId', 'chargeDistance', 'chargeSpeedScale',
              'impactEffectPrefabPath', 'impactEffectAnchor', 'desc']

# ---------------------------------------------------------------- 配置（唯一真源：本表）

EMPOWERED_EVERY = 5
MELEE_EMPOWERED_ID = 31051
RANGED_EMPOWERED_ID = 31052
EMPOWERED_PREFAB = 'units/projectiles/子弹_新怪物_强化/子弹_新怪物_强化'
DAMAGE_RATE = 3

# 基础怪 id → (新 id, 后缀)。品级 3=精英、品级 4=领主；顺序按基础 id 升序。
MONSTER_CLONES = [
    (50007, 50040, '精英'), (50008, 50041, '精英'), (50015, 50042, '精英'),
    (50016, 50043, '精英'), (50024, 50044, '精英'), (50025, 50045, '精英'),
    (50033, 50046, '精英'),
    (50009, 50047, '领主'), (50010, 50048, '领主'), (50011, 50049, '领主'),
    (50012, 50050, '领主'), (50017, 50051, '领主'), (50018, 50052, '领主'),
    (50019, 50053, '领主'), (50020, 50054, '领主'), (50026, 50055, '领主'),
    (50027, 50056, '领主'), (50028, 50057, '领主'), (50029, 50058, '领主'),
    (50034, 50059, '领主'), (50035, 50060, '领主'), (50036, 50061, '领主'),
    (50037, 50062, '领主'), (50038, 50063, '领主'), (50039, 50064, '领主'),
]

# 源普控行 id → 新普控行 id（按源 id 升序分配 31001 起）。
SKILL_CLONES = [
    (30151, 31001), (30171, 31002), (30181, 31003), (30201, 31004), (30211, 31005),
    (30216, 31006), (30221, 31007), (30231, 31008), (30241, 31009), (30251, 31010),
    (30261, 31011), (30271, 31012), (30401, 31013), (30667, 31014), (30671, 31015),
]

# 新增技能行 id（断言不与现有冲突）。
NEW_SKILL_IDS = {31051, 31052} | {new for _, new in SKILL_CLONES}
NEW_MONSTER_IDS = {new for _, new, _ in MONSTER_CLONES}

# ---------------------------------------------------------------- 小工具


def load_json(path):
    with io.open(path, encoding='utf-8') as handle:
        return json.load(handle)


def text_mode_of(xml, row_num, col):
    """读某单元格的现有类型：'n'（numeric/空）、'inlineStr'、None（单元格不存在）。"""
    row = row_of(xml, row_num)
    if not row:
        return None
    cell = re.search(r'<c r="%s%d"[^>]*?(?:/>|>.*?</c>)' % (col, row_num), row.group(1), re.S)
    if not cell:
        return None
    if 't="inlineStr"' in cell.group(0):
        return 'inlineStr'
    return 'n'


def cell_value_for_xlsx(value):
    """client dict 值 → 单元格值：缺键 None、空串 ''、数字按原类型、traits 对象转紧凑 json。"""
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


def assert_writable(path):
    """WPS 打开时 ~$ 锁文件存在；真锁着时追加打开也会失败。"""
    lock = os.path.join(os.path.dirname(path), '~$' + os.path.basename(path))
    if os.path.exists(lock):
        raise SystemExit('源表正被 WPS 打开（发现锁文件 %s），请先关闭再 --apply' % os.path.basename(lock))
    try:
        with open(path, 'ab'):
            pass
    except OSError as error:
        raise SystemExit('源表不可写（%s）：%s' % (os.path.basename(path), error))


def upsert_rows(xml, rows, key_of):
    """按 A 列 id upsert（复用 sync_treant_excel.upsert 语义，这里内联以控制 key 列）。"""
    styles = styles_of_row(xml, last_data_row(xml))
    appended = rewritten = 0
    for values in rows:
        key = key_of(values)
        hit = find_row_by(xml, 'A', key)
        if hit is None:
            target = last_data_row(xml) + 1
            xml = xml.replace('</sheetData>', build_row(target, values, styles) + '</sheetData>', 1)
            xml = bump_dimension(xml, target)
            appended += 1
        else:
            style_of_hit = styles_of_row(xml, hit)
            old = row_of(xml, hit)
            xml = xml[:old.start()] + build_row(hit, values, style_of_hit) + xml[old.end():]
            rewritten += 1
    return xml, appended, rewritten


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


# ---------------------------------------------------------------- 行构造


def ordered_by_cols(row, cols):
    """按导出器列序重排 dict 键（只保留出现的键），与既有行键序口径一致。"""
    ordered = {key: row[key] for key in cols if key in row}
    for key, value in row.items():
        if key not in ordered:
            ordered[key] = value
    return ordered


def build_skill_rows(skills_by_id):
    """返回 (新普控行 dicts, 新强化行 dicts)。dict 键序与源行 client 键序一致。"""
    normal_rows = []
    for source_id, new_id in SKILL_CLONES:
        source = skills_by_id[source_id]
        empowered_id = RANGED_EMPOWERED_ID if source['mode'] == 2 else MELEE_EMPOWERED_ID
        row = dict(source)
        row['skillId'] = new_id
        row['empoweredEvery'] = EMPOWERED_EVERY
        row['empoweredSkillId'] = empowered_id
        normal_rows.append(ordered_by_cols(row, SKILL_COLS))
    #  强化行：克隆 30667（范围）/ 30671（远程），damageRate=3
    melee = dict(skills_by_id[30667])
    melee['skillId'] = MELEE_EMPOWERED_ID
    melee['name'] = '怪物强化范围攻击'
    melee['damageRate'] = DAMAGE_RATE
    melee['desc'] = '强化普攻：原地掀起范围冲击，对周围敌人造成3倍伤害。'
    melee = ordered_by_cols(melee, SKILL_COLS)
    ranged = dict(skills_by_id[30671])
    ranged['skillId'] = RANGED_EMPOWERED_ID
    ranged['name'] = '怪物强化远程攻击'
    ranged['damageRate'] = DAMAGE_RATE
    ranged['effectPrefabPath'] = EMPOWERED_PREFAB
    ranged['desc'] = '强化普攻：射出一枚放大的强化弹，造成3倍伤害。'
    ranged = ordered_by_cols(ranged, SKILL_COLS)
    return normal_rows, [melee, ranged]


def build_monster_rows(monsters_by_id, skills_by_id):
    """返回新怪物行 dicts；unitSkillId 指向该基础怪源普控行的新克隆行。"""
    skill_new_by_source = {source: new for source, new in SKILL_CLONES}
    rows = []
    for base_id, new_id, suffix in MONSTER_CLONES:
        base = monsters_by_id[base_id]
        source_skill = base['unitSkillId']
        if source_skill not in skill_new_by_source:
            raise SystemExit('基础怪 %s 的普攻 %s 不在克隆清单里' % (base_id, source_skill))
        row = dict(base)
        row['id'] = new_id
        row['name'] = '%s%s' % (base['name'], suffix)
        row['unitId'] = new_id
        row['unitSkillId'] = skill_new_by_source[source_skill]
        rows.append(ordered_by_cols(row, MONSTER_COLS))
    return rows


# ---------------------------------------------------------------- 三个写盘面


def patch_xlsx(path, sheet_member, cols, rows, apply):
    xml = read_zip_rows(path, sheet_member)
    values_list = [[cell_value_for_xlsx(row.get(key)) for key in cols] for row in rows]
    xml, appended, rewritten = upsert_rows(xml, values_list, lambda values: values[0])
    print('  xlsx %s：追加 %d / 重写 %d' % (os.path.basename(path), appended, rewritten))
    if apply and (appended or rewritten):
        assert_writable(path)
        write_zip(path, sheet_member, xml, BACKUP_DIR)
    return appended + rewritten


def patch_client(path, new_rows, apply):
    data = load_json(path)
    known = {row.get('id', row.get('skillId')) for row in data}
    key_name = 'id' if 'id' in new_rows[0] else 'skillId'
    added = [row for row in new_rows if row[key_name] not in known]
    if len(added) != len(new_rows):
        print('  client %s：%d 行已存在（幂等跳过）' % (os.path.basename(path), len(new_rows) - len(added)))
    if added and apply:
        assert_writable(path)
        write_client(path, data + added)
    print('  client %s：追加 %d 行' % (os.path.basename(path), len(added)))
    return added


def patch_remote(path, new_client_rows, apply):
    """按 remote 自身 k 顺序构造行（k 序 ≠ xlsx 列序）；已存在的新 id 行原地重建（可修复错位）。"""
    data = load_json(path)
    key_name = 'id' if 'id' in data['k'] else 'skillId'
    id_index = data['k'].index(key_name)
    new_ids = {row[key_name] for row in new_client_rows}
    before = len(data['v'])
    kept = [row for row in data['v'] if row[id_index] not in new_ids]
    repaired = before - len(kept)
    added = []
    for row in new_client_rows:
        added.append([row.get(key) for key in data['k']])
    print('  remote %s：追加 %d 行、原地重建 %d 行'
          % (os.path.basename(path), len(new_client_rows) - repaired, repaired))
    if apply and (added or repaired):
        assert_writable(path)
        data['v'] = kept + added
        write_remote(path, data)
    return len(added) + repaired


# ---------------------------------------------------------------- 主流程


def main(argv):
    apply = '--apply' in argv
    print('精英/领主怪物批量落地（%s）' % ('写盘' if apply else '预演'))

    skills_by_id = {row['skillId']: row for row in load_json(os.path.join(CLIENT_JSON, 'pvpSkill.json'))}
    monsters_by_id = {row['id']: row for row in load_json(os.path.join(CLIENT_JSON, 'monsterCard.json'))}

    for source, new in SKILL_CLONES:
        if source not in skills_by_id:
            raise SystemExit('pvpSkill 缺源行 %d' % source)
    for base, _new, _suffix in MONSTER_CLONES:
        if base not in monsters_by_id:
            raise SystemExit('monsterCard 缺基础行 %d' % base)
    # 新 id 选号时已核对无冲突；重跑时这些 id 已在表里（幂等重建），不再拦。

    skill_normal, skill_empowered = build_skill_rows(skills_by_id)
    monster_rows = build_monster_rows(monsters_by_id, skills_by_id)
    skill_rows = skill_normal + skill_empowered

    print('技能行：普攻 %d（%s）+ 强化 2（%d/%d）'
          % (len(skill_normal), ','.join(str(row['skillId']) for row in skill_normal),
             MELEE_EMPOWERED_ID, RANGED_EMPOWERED_ID))
    print('怪物行：%d（%s）'
          % (len(monster_rows), ','.join('%s%s' % (row['name'], '') for row in monster_rows[:3]) + ' …'))

    patch_xlsx(SKILL_XLSX, SKILL_SHEET, SKILL_COLS, skill_rows, apply)
    patch_xlsx(MONSTER_XLSX, MONSTER_SHEET, MONSTER_COLS, monster_rows, apply)

    skill_added = patch_client(os.path.join(CLIENT_JSON, 'pvpSkill.json'), skill_rows, apply)
    monster_added = patch_client(os.path.join(CLIENT_JSON, 'monsterCard.json'), monster_rows, apply)
    patch_remote(os.path.join(REMOTE_REF, 'pvpSkill.json'), skill_rows, apply)
    patch_remote(os.path.join(REMOTE_REF, 'monsterCard.json'), monster_rows, apply)

    if not apply:
        print('预演结束。确认无误后加 --apply；xlsx 先备份到 %s' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    else:
        print('写盘完成。备份目录：%s' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
