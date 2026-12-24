# -*- coding: utf-8 -*-
"""新增材料副本（装备 / 城墙 / 金矿 / 宝物藏品）配表（2026-12-23）。

覆盖范围：
  · PVP-关卡.xlsx / 关卡信息表：70001~70100（装备）、80001~80100（城墙）、
    90001~90100（金矿）、110001~110100（宝物藏品），均为塔防模式（levelMod=2）。
    levelAttribute 以关卡属性系数逐关乘成长系数：装备 / 宝物藏品分别参考
    SY_TD G-怪物.xlsx 类型 2（20001）与类型 10（100001）的 hpRate / atkRate 作为首级基准，
    城墙 / 金矿沿用 10020 / 10030 基准；成长系数每过 5 关衰减 0.01，下限 1.02
    （装备 / 宝物起 1.15，城墙 / 金矿起 1.3，逐关结果保留两位小数）。
  · PVP-关卡.xlsx / NPC队伍配置：9001~9100、10001~10100、11001~11100、12001~12100，
    npcTeamType=2（塔防），4 张蓝绿卡、等级 1。
  · PVP-关卡.xlsx / 塔防出怪表：同 NPC 的 startId 号段，每组 10 波，第 10 波为 BOSS
    （品质 4 怪物随机抽取，monsterType=3、monsterSize=3）。
  · PVP-关卡.xlsx / 波次奖励：新增 400 组 × 10 波。装备 / 城墙按 G-怪物 装备副本
    （类型 3，30001~30020）的 20 波奖励合并压缩为 10 波，按序号等比例对应 100 关；
    宝物藏品按 G-怪物 类型 10（100001~100400）等比例对应 100 关后同样压缩；
    金矿按金矿升级总消耗（mineLevelUp：金币 + 金矿卡）的 65% 作为 100 关合计掉落，
    按前少中多后少的波次权重分配到 100 关 × 10 波。
  · PVP-材料副本配置.xlsx / 材料副本配置：按 battleId 写入副本类型与 1~100 的顺序：
    1=城墙、2=装备、3=金矿、4=宝物藏品。

写盘方式：zip 级只替换目标 sheet XML，沿用原有样式；另备份原表到 tmp/。
"""
import json
import os
import random
import re
import sys
import zipfile
from decimal import Decimal, ROUND_HALF_UP

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

import xlsx_read  # noqa: E402
from sync_treant_excel import (  # noqa: E402
    bump_dimension, cell_xml, col_letter, last_data_row, read_zip_rows, styles_of_row,
    write_zip,
)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, '..', '..', '..'))
POW_ROOT = os.path.dirname(PROJECT_ROOT)
DOC = os.path.join(POW_ROOT, 'doc', '塔防数据配置')
LEVEL_XLSX = os.path.join(DOC, 'PVP-关卡.xlsx')
MATERIAL_XLSX = os.path.join(DOC, 'PVP-材料副本配置.xlsx')
MINE_JSON = os.path.join(DOC, 'json', 'client', 'mineLevelUp.json')
SY_MONSTER_XLSX = os.path.join(os.path.dirname(POW_ROOT), 'SY_TD', 'doc', '塔防数据配置',
                               'G-怪物.xlsx')
BACKUP_DIR = os.path.join(PROJECT_ROOT, 'tmp', 'backup_material_dungeon_20261223')

# type: (名称, 关卡起始, 属性基准关卡, 成长系数, NPC/出怪起始, 备注)
DUNGEONS = [
    ('装备', 70001, 10025, Decimal('1.15'), 9001, '装备副本-爬塔'),
    ('城墙', 80001, 10020, Decimal('1.3'), 10001, '城墙副本'),
    ('金矿', 90001, 10030, Decimal('1.3'), 11001, '金矿副本'),
    ('宝物藏品', 110001, 10015, Decimal('1.25'), 12001, '宝物藏品副本'),
]
DUNGEON_COUNT = 100
# 材料副本配置的副本类型枚举：1=城墙、2=装备、3=金矿、4=宝物藏品
MATERIAL_TYPE = {'城墙': 1, '装备': 2, '金矿': 3, '宝物藏品': 4}

NPC_CARDS = [50014, 50021, 50022, 50023]  # 2 绿 + 2 蓝，均为怪物卡（monsterCard 500xx）

# 出怪波次插值端点，取自现有 10 波模板 1003（前期）与 6081（后期）
WAVE_TIMES_EARLY = [3, 15, 30, 45, 55, 75, 90, 110, 130, 150]
WAVE_TIMES_LATE = [3, 32, 60, 89, 117, 146, 174, 203, 231, 260]
WAVE_NUMS_EARLY = [5, 10, 17, 23, 31, 21, 26, 26, 32]
WAVE_NUMS_LATE = [8, 16, 23, 33, 40, 33, 25, 30, 33]
WAVE_HP_EARLY = [1.06, 1.12, 1.19, 1.25, 1.32, 1.39, 1.45, 1.52, 1.58]
WAVE_HP_LATE = [1.60, 1.65, 1.70, 1.75, 1.80, 1.85, 1.90, 1.95, 2.00]
WAVE_ATK_EARLY = [1.45, 1.45, 1.45, 1.45, 1.45, 1.45, 1.45, 1.47, 1.52]
WAVE_ATK_LATE = [1.50, 1.52, 1.55, 1.57, 1.60, 1.62, 1.65, 1.68, 1.70]
WAVE_REST = [3, 3, 10, 5, 5, 5, 5, 5, 10, 10]

# 1~9 波小怪：蓝绿怪池（monsterCard rarity=1/2 的战斗单位）
WAVE_UNIT_POOL = [50003, 50004, 50013, 50014, 50021, 50030,
                  50005, 50006, 50022, 50023, 50031, 50032]
# BOSS：品质 4 怪物（与现有 remoteRef monsterCard 对齐，不含 50040+ 精英/领主克隆行）
BOSS_CANDIDATES = [50009, 50010, 50011, 50012, 50017, 50018, 50019, 50020,
                   50026, 50027, 50028, 50029, 50034, 50035, 50036, 50037,
                   50038, 50039]
BOSS_HP_EARLY, BOSS_HP_LATE = Decimal('173'), Decimal('444.76')
BOSS_ATK_EARLY, BOSS_ATK_LATE = Decimal('20.25'), Decimal('24.30')

# 成长系数：每 5 关衰减 0.01，不低于 1.02
GROWTH_DECAY_STEP = Decimal('0.01')
GROWTH_DECAY_EVERY = 5
GROWTH_MIN = Decimal('1.02')
# G-怪物 参考副本：类型 2 首关（20001）hpRate/atkRate，类型 10 首关（100001）
SY_REF_ATTR = {
    '2': (Decimal('10'), Decimal('2.4')),   # (hpRate, atkRate)
    '10': (Decimal('2.4'), Decimal('1.8')),
}
# 波次奖励：本工程道具表无 10896/10897（困难徽记/噩梦徽记），合并时跳过
SKIP_REWARD_RES = {10896, 10897}
# 波次权重：前少、中多、后少
WAVE_WEIGHTS = [1, 2, 3, 4, 5, 5, 4, 3, 2, 1]


def num_text(value, places=2):
    """数字写入单元格：整数不带小数点，小数最多保留 places 位并去掉尾零。"""
    q = Decimal(str(value)).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
    s = format(q, 'f')
    if '.' in s:
        s = s.rstrip('0').rstrip('.')
    return s


def growth_value(base, ratio, step):
    """逐关乘成长系数：系数每过 5 关衰减 0.01，下限 1.02；结果保留两位小数。"""
    value = Decimal(str(base)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    for level_index in range(1, step + 1):
        block = (level_index - 1) // GROWTH_DECAY_EVERY
        coeff = Decimal(str(ratio)) - GROWTH_DECAY_STEP * block
        if coeff < GROWTH_MIN:
            coeff = GROWTH_MIN
        value = (value * coeff).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    return value


def read_level_rows():
    name, rows = xlsx_read.read_sheet(LEVEL_XLSX, 0)
    assert name == '关卡信息表', name
    header = rows[4][1]
    result = {}
    for _, values in rows[6:]:
        row = {header[i]: (values[i] if i < len(values) else '') for i in range(len(header))}
        result[str(values[0])] = row
    return result


def level_attribute_text(row):
    attr = json.loads(row['levelAttribute'])
    attack = None
    hp = None
    for entry in attr:
        if 'attack.addRate' in entry:
            attack = entry['attack.addRate']
        if 'maxHp.addRate' in entry:
            hp = entry['maxHp.addRate']
    if attack is None or hp is None:
        raise SystemExit('基准关卡 %s 的 levelAttribute 缺少 attack/maxHp' % row['levelId'])
    return attack, hp


def read_sy_reference_attrs():
    """读取 G-怪物.xlsx 关卡信息表：类型 2 首关与类型 10 首关的 (hpRate, atkRate)。"""
    if not os.path.exists(SY_MONSTER_XLSX):
        return dict(SY_REF_ATTR)
    _, rows = xlsx_read.read_sheet(SY_MONSTER_XLSX, 1)
    header = rows[4][1]
    index = {name: i for i, name in enumerate(header)}
    found = {}
    for _, values in rows[6:]:
        if len(values) <= index['atkRate']:
            continue
        instance_type = str(values[index['instanceType']])
        if instance_type in SY_REF_ATTR and instance_type not in found:
            found[instance_type] = (Decimal(str(values[index['hpRate']])),
                                    Decimal(str(values[index['atkRate']])))
        if len(found) == len(SY_REF_ATTR):
            break
    if set(found) != set(SY_REF_ATTR):
        raise SystemExit('G-怪物.xlsx 缺少类型 2/10 参考关卡: %s' % found)
    return found


def base_attr_for(kind, existing, base_id, sy_ref):
    """返回 (attack_addRate, maxHp_addRate) 的首级基准。"""
    if kind == '装备':
        hp, atk = sy_ref['2']
        return atk, hp
    if kind == '宝物藏品':
        hp, atk = sy_ref['10']
        return atk, hp
    return level_attribute_text(existing[str(base_id)])


def build_level_rows():
    existing = read_level_rows()
    sy_ref = read_sy_reference_attrs()
    rows = []
    for kind, start_id, base_id, ratio, npc_start, remark in DUNGEONS:
        base_attack, base_hp = base_attr_for(kind, existing, base_id, sy_ref)
        for step in range(DUNGEON_COUNT):
            level_id = start_id + step
            npc_id = npc_start + step
            attack = growth_value(base_attack, ratio, step)
            hp = growth_value(base_hp, ratio, step)
            attribute = '[{"attack.addRate":%s},{"maxHp.addRate":%s}]' % (
                num_text(attack), num_text(hp))
            values = [
                level_id, 2, 2, npc_id, 'river_custom_new', attribute,
                5, 0, 0, '{"1":3,"2":3}', 0, '{"enemy":%d}' % npc_id,
                '{}', '[]', '', '', '', remark,
            ]
            rows.append(values)
    rows.sort(key=lambda v: v[0])
    return rows


def build_npc_rows():
    card_text = json.dumps(
        [{'cardID': card_id, 'level': 1} for card_id in NPC_CARDS],
        ensure_ascii=False, separators=(', ', ': '),
    )
    rows = []
    for kind, start_id, base_id, ratio, npc_start, remark in DUNGEONS:
        for step in range(DUNGEON_COUNT):
            npc_id = npc_start + step
            values = [
                npc_id, 2, '[]', card_text, '[]',
                '[{"cardID": 50001, "level": 1}]',
                '[{"cardID": 69001, "level": 1}]',
                '[{"wallLevel":1,"wallType":0,"wallTypeStar":1}]',
                '[]', '[]', remark,
            ]
            rows.append(values)
    rows.sort(key=lambda v: v[0])
    return rows


def build_wave_rows():
    rows = []
    for kind, start_id, base_id, ratio, npc_start, remark in DUNGEONS:
        for step in range(DUNGEON_COUNT):
            wave_start = npc_start + step
            t = Decimal(step) / Decimal(DUNGEON_COUNT - 1)
            rng = random.Random(wave_start * 7919 + 20261223)
            units = rng.sample(WAVE_UNIT_POOL, 2)
            boss_id = rng.choice(BOSS_CANDIDATES)

            def lerp(early, late):
                return Decimal(str(early)) + (Decimal(str(late)) - Decimal(str(early))) * t

            for wave in range(1, 10):
                idx = wave - 1
                show_time = int((lerp(WAVE_TIMES_EARLY[idx], WAVE_TIMES_LATE[idx])).to_integral_value(rounding=ROUND_HALF_UP))
                monster_num = int((lerp(WAVE_NUMS_EARLY[idx], WAVE_NUMS_LATE[idx])).to_integral_value(rounding=ROUND_HALF_UP))
                hp_rate = float(num_text(lerp(WAVE_HP_EARLY[idx], WAVE_HP_LATE[idx]), 2))
                atk_rate = float(num_text(lerp(WAVE_ATK_EARLY[idx], WAVE_ATK_LATE[idx]), 2))
                monster_id = units[idx % 2]
                rows.append([
                    wave_start, wave, show_time, monster_id, 1, monster_num,
                    hp_rate, atk_rate, WAVE_REST[idx], 1,
                ])
            # 第 10 波：BOSS
            boss_hp = float(num_text(lerp(BOSS_HP_EARLY, BOSS_HP_LATE), 2))
            boss_atk = float(num_text(lerp(BOSS_ATK_EARLY, BOSS_ATK_LATE), 2))
            rows.append([
                wave_start, 10, 150 if step == 0 else int(lerp(150, 260)),
                boss_id, 3, 1, boss_hp, boss_atk, 10, 3,
            ])
    rows.sort(key=lambda v: (v[0], v[1]))
    return rows


def load_sy_wave_rewards():
    """读取 G-怪物.xlsx 波次奖励：{chapter: {order: [reward]}}。"""
    _, rows = xlsx_read.read_sheet(SY_MONSTER_XLSX, 9)
    assert rows[0][1][0] == 'waveReward.json', rows[0][1][0]
    result = {}
    for _, values in rows[6:]:
        chapter = int(values[0])
        order = int(values[1])
        result.setdefault(chapter, {})[order] = json.loads(values[2])
    return result


def aggregate_rewards(entries):
    """合并同一资源+概率的奖励，跳过本工程不存在的道具。"""
    order = []
    totals = {}
    for entry in entries:
        res_id = int(entry['resId'])
        if res_id in SKIP_REWARD_RES:
            continue
        pro = entry['pro']
        key = (res_id, pro)
        if key not in totals:
            order.append(key)
            totals[key] = 0
        totals[key] += int(entry['number'])
    return [{'resId': res_id, 'number': totals[(res_id, pro)], 'pro': pro}
            for res_id, pro in order]


def compress_20_to_10(waves20):
    """20 波两两合并为 10 波（(1,2)->1 ... (19,20)->10）。"""
    missing = [o for o in range(1, 21) if o not in waves20]
    if missing:
        raise SystemExit('波次奖励缺少波数 %s' % missing)
    return [aggregate_rewards(waves20[2 * k + 1] + waves20[2 * k + 2]) for k in range(10)]


def allocate_int(total, weights):
    """按权重把整数总额分到各槽位（最大余数法，余数相同优先中段大权重）。"""
    weight_sum = sum(weights)
    result = [total * w // weight_sum for w in weights]
    remainder = total - sum(result)
    ranked = sorted(range(len(weights)),
                    key=lambda i: (-(total * weights[i] % weight_sum), -weights[i], i))
    for i in range(remainder):
        result[ranked[i % len(ranked)]] += 1
    return result


def build_gold_wave_reward_map():
    """金矿副本：100 关合计掉落 = 金矿升级总消耗（金币+金矿卡）的 65%，按波次权重分配。"""
    with open(MINE_JSON, encoding='utf-8') as fh:
        mine_rows = json.load(fh)
    total_coin = sum(int(r['costCoinNum']) for r in mine_rows)
    total_card = sum(int(r['costCardNum']) for r in mine_rows)
    target_coin = int((Decimal(total_coin) * Decimal('0.65')).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    target_card = int((Decimal(total_card) * Decimal('0.65')).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    weights = WAVE_WEIGHTS * DUNGEON_COUNT
    coin_alloc = allocate_int(target_coin, weights)
    card_alloc = allocate_int(target_card, weights)
    npc_start = next(npc for kind, _, _, _, npc, _ in DUNGEONS if kind == '金矿')
    result = {}
    idx = 0
    for step in range(DUNGEON_COUNT):
        waves = []
        for _ in range(10):
            rewards = []
            if coin_alloc[idx] > 0:
                rewards.append({'resId': 7, 'number': coin_alloc[idx], 'pro': 10000})
            if card_alloc[idx] > 0:
                rewards.append({'resId': 18002, 'number': card_alloc[idx], 'pro': 10000})
            waves.append(rewards)
            idx += 1
        result[npc_start + step] = waves
    print('[金矿] 升级总消耗 金币=%d 金矿卡=%d；100关65%%=金币%d 金矿卡%d；首关第1波=%s' % (
        total_coin, total_card, target_coin, target_card,
        json.dumps(result[npc_start][0], ensure_ascii=False)))
    return result


def build_wave_reward_rows():
    """新增 400 组 × 10 波 波次奖励（startId 与出怪 / NPC 号段一致）。"""
    ref = load_sy_wave_rewards()
    compressed = {}
    gold_map = build_gold_wave_reward_map()
    rows = []
    for kind, start_id, base_id, ratio, npc_start, remark in DUNGEONS:
        for step in range(DUNGEON_COUNT):
            sid = npc_start + step
            if kind in ('装备', '城墙'):
                # G-怪物 类型3（装备副本）20 关等比例对应到 100 关
                src = 30001 + (step * 19) // (DUNGEON_COUNT - 1)
                if src not in compressed:
                    compressed[src] = compress_20_to_10(ref[src])
                waves = compressed[src]
            elif kind == '宝物藏品':
                # G-怪物 类型10（宝物藏品副本）400 关等比例对应到 100 关
                src = 100001 + (step * 399) // (DUNGEON_COUNT - 1)
                if src not in compressed:
                    compressed[src] = compress_20_to_10(ref[src])
                waves = compressed[src]
            else:
                waves = gold_map[sid]
            for wave in range(1, 11):
                rows.append([sid, wave, json.dumps(waves[wave - 1], ensure_ascii=False)])
    rows.sort(key=lambda v: (v[0], v[1]))
    return rows


def build_material_rows():
    rows = []
    for kind, start_id, base_id, ratio, npc_start, remark in DUNGEONS:
        dungeon_type = MATERIAL_TYPE[kind]
        for step in range(DUNGEON_COUNT):
            battle_id = start_id + step
            # 保留原表 70001 行的解锁配置，其余保持空
            con = '{"chapter":2,"cellId":270}' if battle_id == 70001 else ''
            rows.append([battle_id, dungeon_type, step + 1, con])
    rows.sort(key=lambda v: v[0])
    return rows


def build_row_xml(row_num, values, styles):
    cells = []
    for index, value in enumerate(values):
        if value is None or value == '':
            continue
        letter = col_letter(index)
        cells.append(cell_xml('%s%d' % (letter, row_num), styles.get(letter), value))
    return '<row r="%d" spans="1:%d">%s</row>' % (row_num, len(values), ''.join(cells))


def replace_rows_from(xml, start_row, rows, styles, spans_values):
    """删除 r>=start_row 的旧数据行，并从 start_row 起写入 rows。"""
    start_tag = '<row r="%d"' % start_row
    pos = xml.find(start_tag)
    if pos < 0:
        raise SystemExit('找不到起始行 %d' % start_row)
    end_marker = '</sheetData>'
    end = xml.find(end_marker, pos)
    if end < 0:
        raise SystemExit('找不到 sheetData 结束标签')
    # 保留 start_row 之前的文本，截掉 start_row..</sheetData>
    head = xml[:pos]
    out = [head]
    for offset, values in enumerate(rows):
        out.append(build_row_xml(start_row + offset, values, styles))
    out.append(xml[end:])
    xml = ''.join(out)
    xml = bump_dimension(xml, start_row + len(rows) - 1)
    old_span = re.search(r'<row r="%d" spans="1:\d+">' % start_row, xml)
    if old_span:
        xml = xml.replace(old_span.group(0), '<row r="%d" spans="1:%d">' % (start_row, spans_values), 1)
    return xml


def append_rows(xml, rows, styles, spans_values):
    first_row = last_data_row(xml) + 1
    parts = []
    for offset, values in enumerate(rows):
        parts.append(build_row_xml(first_row + offset, values, styles))
    xml = xml.replace('</sheetData>', ''.join(parts) + '</sheetData>', 1)
    xml = bump_dimension(xml, first_row + len(rows) - 1)
    return xml, first_row


def patch_level_workbook(level_rows, npc_rows, wave_rows):
    sheet1 = 'xl/worksheets/sheet1.xml'
    xml = read_zip_rows(LEVEL_XLSX, sheet1)
    styles = styles_of_row(xml, 7)
    # 原表 284~318 行是 70001~90008 的占位/残缺行，整体替换为完整 400 行
    xml = replace_rows_from(xml, 284, level_rows, styles, 18)
    write_zip(LEVEL_XLSX, sheet1, xml, BACKUP_DIR)

    sheet2 = 'xl/worksheets/sheet2.xml'
    xml = read_zip_rows(LEVEL_XLSX, sheet2)
    styles = styles_of_row(xml, 677)
    xml, npc_start_row = append_rows(xml, npc_rows, styles, 11)
    write_zip(LEVEL_XLSX, sheet2, xml, BACKUP_DIR)

    sheet3 = 'xl/worksheets/sheet3.xml'
    xml = read_zip_rows(LEVEL_XLSX, sheet3)
    styles = styles_of_row(xml, 1371)
    xml, wave_start_row = append_rows(xml, wave_rows, styles, 10)
    write_zip(LEVEL_XLSX, sheet3, xml, BACKUP_DIR)
    return npc_start_row, wave_start_row


def patch_wave_reward_workbook(wave_reward_rows):
    sheet = 'xl/worksheets/sheet5.xml'
    xml = read_zip_rows(LEVEL_XLSX, sheet)
    styles = styles_of_row(xml, last_data_row(xml))
    xml, reward_start_row = append_rows(xml, wave_reward_rows, styles, 3)
    write_zip(LEVEL_XLSX, sheet, xml, BACKUP_DIR)
    return reward_start_row


def patch_material_workbook(material_rows):
    sheet = 'xl/worksheets/sheet1.xml'
    xml = read_zip_rows(MATERIAL_XLSX, sheet)
    # 更新第 4 行说明，补充 4:宝物藏品
    if '<c r="B4"' in xml:
        m = re.search(r'<c r="B4"[^>]*?(?:/>|>.*?</c>)', xml, re.S)
        style = re.search(r's="(\d+)"', m.group(0))
        xml = xml[:m.start()] + cell_xml('B4', style.group(1) if style else None,
                                         '1:城墙  2:装备 3：金矿 4：宝物藏品') + xml[m.end():]
    styles = styles_of_row(xml, 7)
    # 第 7 行起整块重写为 400 行
    start = xml.find('<row r="7"')
    end = xml.find('</sheetData>', start)
    out = [xml[:start]]
    for offset, values in enumerate(material_rows):
        out.append(build_row_xml(7 + offset, values, styles))
    out.append(xml[end:])
    xml = ''.join(out)
    xml = bump_dimension(xml, 7 + len(material_rows) - 1)
    write_zip(MATERIAL_XLSX, sheet, xml, BACKUP_DIR)


def main():
    level_rows = build_level_rows()
    npc_rows = build_npc_rows()
    wave_rows = build_wave_rows()
    wave_reward_rows = build_wave_reward_rows()
    material_rows = build_material_rows()
    print('levels=%d npc=%d waves=%d waveRewards=%d material=%d' % (
        len(level_rows), len(npc_rows), len(wave_rows), len(wave_reward_rows), len(material_rows)))
    for kind, start_id, base_id, ratio, npc_start, remark in DUNGEONS:
        first = next(r for r in level_rows if r[0] == start_id)
        last = next(r for r in level_rows if r[0] == start_id + DUNGEON_COUNT - 1)
        print('%-4s %d: %s' % (kind, start_id, first[5]))
        print('%-4s %d: %s' % (kind, start_id + DUNGEON_COUNT - 1, last[5]))
    if '--dry-run' in sys.argv:
        return
    npc_start_row, wave_start_row = patch_level_workbook(level_rows, npc_rows, wave_rows)
    reward_start_row = patch_wave_reward_workbook(wave_reward_rows)
    patch_material_workbook(material_rows)
    print('patched: NPC rows from %d, wave rows from %d, waveReward rows from %d; backup=%s' % (
        npc_start_row, wave_start_row, reward_start_row, BACKUP_DIR))


if __name__ == '__main__':
    main()
