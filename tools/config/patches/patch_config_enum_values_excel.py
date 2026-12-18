# -*- coding: utf-8 -*-
"""把 PVP 配置里的枚举改成数字 id（含卡牌职业/阵营 traits）。

背景：`docs/design/zcds-配置枚举单一真源方案.md` §2.1 要求配置枚举用数字，
不再保留英文 id 枚举或中文枚举值。登记单 `tools/config/config_enums.json`
是同一批取值的编译期镜像，改完表后跑 `node tools/config/gen_config_enums.mjs`
重新生成。

规则：
  · 只改下列 sheet 的指定列，其余单元格一字不动；
  · 数字列同时把第 6 行类型码改成 int，并在第 4 行说明里写 `1=... 2=...`；
  · 空单元格不补写（eSon 会导出 null，解析层按未配置处理）；
  · traits 只替换 attack/camp 两个键，保留 `type: "飞行"` 等扩展键；
  · 兼容旧值：中文 `射手/花果` 与英文 `archer/huaguo` 都映射到数字 id；
  · `pvpAttrMap.scopeKey` 按 `scope` 的 class/race 分别映射职业/阵营数字 id；
  · 先 dry-run 列计划，`--apply` 才写；写前按工作簿备份到 `_backup/`，写后回读校验。

用法：
  python tools/config/patches/patch_config_enum_values_excel.py            # dry-run
  python tools/config/patches/patch_config_enum_values_excel.py --apply    # 备份后写回
"""
import json
import os
import re
import shutil
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import xlsx_read  # noqa: E402
from sync_treant_excel import cell_xml, col_letter, read_zip_rows  # noqa: E402

ROOT = r'D:\City1001\doc\塔防数据配置'
BACKUP_DIR = os.path.join(ROOT, '_backup')
HEADER_ROW = 5
TYPE_ROW = 6
DESC_ROW = 4
FIRST_DATA_ROW = 7

ATTACK_MAP = {
    '射手': 1, 'archer': 1,
    '战士': 2, 'warrior': 2,
    '法师': 3, 'mage': 3,
    '坦克': 4, 'tank': 4,
}
CAMP_MAP = {
    '花果': 1, 'huaguo': 1,
    '蘑菇': 2, 'mogu': 2,
    '盆栽': 3, 'penzai': 3,
    '僵尸': 4, 'jiangshi': 4,
}
RARITY_MAP = {
    '普通': 1, 'green': 1,
    '稀有': 2, 'blue': 2,
    '史诗': 3, 'purple': 3,
    '传说': 4, 'gold': 4,
}

DOMAIN = ({'unit': 1, 'skill': 2, 'building': 3, 'economy': 4, 'status': 5},
          '1=unit 2=skill 3=building 4=economy 5=status')
OPERATION = ({'add': 1, 'addRate': 2, 'multiply': 3, 'override': 4},
             '1=add 2=addRate 3=multiply 4=override')
SOURCE_UNIT = ({'flat': 1, 'percent': 2, 'basisPoint': 3, 'millisecond': 4,
                'second': 5, 'ratio': 6, 'count': 7, 'text': 8},
               '1=flat 2=percent 3=basisPoint 4=millisecond 5=second 6=ratio 7=count 8=text')
TRIGGER = ({'every_n_attacks': 1, 'every_seconds': 2},
           '1=every_n_attacks 2=every_seconds')
STATE_MODE = ({'none': 1, 'counter': 2, 'cast-fsm': 3},
              '1=none 2=counter 3=cast-fsm')
PROGRESSION = ({'replace': 1, 'accumulate': 2, 'branch': 3},
               '1=replace 2=accumulate 3=branch')
MODE = ({'melee': 1, 'projectile': 2, 'area': 3}, '1=melee 2=projectile 3=area')
REFRESH = ({'refresh': 1, 'extend': 2, 'keep': 3}, '1=refresh 2=extend 3=keep')
BASIS = ({'targetMaxHp': 1, 'senderAttack': 2}, '1=targetMaxHp 2=senderAttack')
CONTROL = ({'stun': 1, 'freeze': 2, 'paralysis': 3, 'blind': 4},
           '1=stun 2=freeze 3=paralysis 4=blind')

PATCHES = [
    {
        'book': 'PVP-修改器适配.xlsx',
        'sheets': [
            {
                'name': '状态映射', 'index': 4, 'member': 'xl/worksheets/sheet5.xml',
                'numberFields': {'refreshPolicy': REFRESH, 'periodicBasis': BASIS, 'control': CONTROL},
            },
            {
                'name': '属性映射', 'index': 0, 'member': 'xl/worksheets/sheet1.xml',
                'numberFields': {'domain': DOMAIN, 'operation': OPERATION, 'sourceUnit': SOURCE_UNIT},
                'scopedTraitFields': {
                    'scopeKey': {'sourceField': 'scope', 'scopeMap': {'class': 'attack', 'race': 'camp'}},
                },
                'descOverrides': {
                    'scopeKey': 'scope 含 race 时填 pvpCard/monsterCard.traits.camp 数字 id'
                               '（1=花果 2=蘑菇 3=盆栽 4=僵尸）；含 class 时填 traits.attack 数字 id'
                               '（1=射手 2=战士 3=法师 4=坦克）；只有 unit 时留空',
                },
            },
            {
                'name': '修改器覆盖', 'index': 1, 'member': 'xl/worksheets/sheet2.xml',
                'numberFields': {'domain': DOMAIN, 'operation': OPERATION},
            },
            {
                'name': '技能映射', 'index': 3, 'member': 'xl/worksheets/sheet4.xml',
                'numberFields': {'trigger': TRIGGER, 'stateMode': STATE_MODE},
            },
        ],
    },
    {
        'book': 'PVP-技能.xlsx',
        'sheets': [
            {
                'name': '技能配置', 'index': 0, 'member': 'xl/worksheets/sheet1.xml',
                'numberFields': {'mode': MODE, 'trigger': TRIGGER},
            },
        ],
    },
    {
        'book': 'PVP-卡牌.xlsx',
        'sheets': [
            {
                'name': '卡牌配置', 'index': 0, 'member': 'xl/worksheets/sheet1.xml',
                'traitField': 'traits',
            },
        ],
    },
    {
        'book': 'PVP-怪物卡牌.xlsx',
        'sheets': [
            {
                'name': '怪物卡牌', 'index': 0, 'member': 'xl/worksheets/sheet1.xml',
                'traitField': 'traits',
            },
        ],
    },
    {
        'book': 'PVP-克制羁绊.xlsx',
        'sheets': [
            {
                'name': '克制', 'index': 0, 'member': 'xl/worksheets/sheet1.xml',
                'traitFields': ['attacker', 'defender'], 'traitSourceField': 'dimension',
                'traitSourceMap': {'攻击': 'attack', '阵营': 'camp'},
            },
            {
                'name': '羁绊', 'index': 1, 'member': 'xl/worksheets/sheet2.xml',
                'traitFields': ['target'], 'traitSourceField': 'trait', 'keepValues': {'any'},
                'traitColumnType': 'string',
            },
        ],
    },
    {
        'book': 'J-技能表.xlsx',
        'sheets': [
            {
                'name': 'PVP技能配置', 'index': 8, 'member': 'xl/worksheets/sheet9.xml',
                'numberFields': {
                    'progressionMode': PROGRESSION, 'stateMode': STATE_MODE, 'operation': OPERATION,
                },
            },
        ],
    },
]


def load_rows(path, index):
    name, rows = xlsx_read.read_sheet(path, index)
    return name, dict(rows)


def cell(values, index):
    return values[index] if index < len(values) else ''


def trait_map_for(trait):
    if trait == 'attack':
        return ATTACK_MAP
    if trait == 'camp':
        return CAMP_MAP
    return None


CELL_RE = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)


def set_cells(xml, updates):
    """一次扫描替换多个单元格，避免逐格 re.search 全表。"""
    def replace(match):
        ref = match.group(1) + match.group(2)
        if ref not in updates:
            return match.group(0)
        style = re.search(r's="(\d+)"', match.group(3))
        return cell_xml(ref, style.group(1) if style else None, updates[ref])
    return CELL_RE.sub(replace, xml)


def merge_description(desc, mapping, legend):
    """说明行如果以旧枚举串开头就换成 `1=...`；带中文补充则保留后缀或追加图例。"""
    if not desc or desc == legend:
        return legend
    if desc.startswith(legend):
        return desc
    match = re.match(r'^([A-Za-z][A-Za-z0-9_\-]*(?:[/／][A-Za-z][A-Za-z0-9_\-]*)+)(.*)$', desc)
    if match:
        tokens = [token for token in re.split(r'[/／]', match.group(1)) if token]
        if all(token in mapping for token in tokens):
            return legend + match.group(2)
    return '%s；%s' % (legend, desc)


def rewrite_traits(text, path):
    raw = json.loads(text)
    if not isinstance(raw, dict):
        raise SystemExit('%s traits 不是对象：%r' % (path, text))
    changed = dict(raw)
    for key, mapping in (('attack', ATTACK_MAP), ('camp', CAMP_MAP)):
        value = raw.get(key)
        if value in mapping:
            changed[key] = mapping[value]
        elif str(value) in {str(item) for item in mapping.values()} or value in (None, ''):
            pass
        else:
            raise SystemExit('%s traits.%s 未知取值：%r' % (path, key, value))
    return json.dumps(changed, ensure_ascii=False, separators=(',', ':')), raw, changed


def plan_sheet(book, sheet, path):
    name, rows = load_rows(path, sheet['index'])
    if name != sheet['name']:
        raise SystemExit('%s sheet %d 期望 %s，实际 %s' % (book, sheet['index'], sheet['name'], name))
    header = rows[HEADER_ROW]
    header_index = {field: i for i, field in enumerate(header) if field}
    required = list(sheet.get('numberFields', {})) + list(sheet.get('traitFields', []))
    required += list(sheet.get('scopedTraitFields', {}))
    if sheet.get('traitField'):
        required.append(sheet['traitField'])
    for field in required:
        if field not in header_index:
            raise SystemExit('%s/%s 缺列：%s' % (book, name, field))
    plan = []
    for row_no, values in sorted(rows.items()):
        if row_no < FIRST_DATA_ROW:
            continue
        for field, (mapping, _legend) in sheet.get('numberFields', {}).items():
            raw = cell(values, header_index[field]).strip()
            if not raw:
                continue
            if raw not in mapping:
                if raw in {str(value) for value in mapping.values()}:
                    continue
                raise SystemExit('%s/%s 行%d %s 未知取值：%r' % (book, name, row_no, field, raw))
            plan.append({
                'sheet': name, 'row': row_no, 'col': col_letter(header_index[field]),
                'old': raw, 'new': mapping[raw], 'type': 'number', 'field': field,
            })
        if sheet.get('traitField'):
            field = sheet['traitField']
            raw = cell(values, header_index[field]).strip()
            if not raw or raw == '{}':
                continue
            new_text, _old, _new = rewrite_traits(raw, '%s/%s 行%d' % (book, name, row_no))
            if new_text != raw:
                plan.append({
                    'sheet': name, 'row': row_no, 'col': col_letter(header_index[field]),
                    'old': raw, 'new': new_text, 'type': 'json', 'field': field,
                })
        for field, spec in sheet.get('scopedTraitFields', {}).items():
            raw = cell(values, header_index[field]).strip()
            if not raw:
                continue
            source = cell(values, header_index[spec['sourceField']]).strip()
            mappings = [trait_map_for(spec['scopeMap'][token])
                        for token in re.split(r'[+＋]', source) if token in spec['scopeMap']]
            mappings = [mapping for mapping in mappings if mapping is not None]
            if not mappings:
                continue
            if len(mappings) > 1:
                raise SystemExit('%s/%s 行%d %s 同时命中多个作用域：%r' % (
                    book, name, row_no, field, source))
            mapping = mappings[0]
            if raw in mapping:
                plan.append({
                    'sheet': name, 'row': row_no, 'col': col_letter(header_index[field]),
                    'old': raw, 'new': mapping[raw], 'type': 'string', 'field': field,
                })
            elif raw not in {str(value) for value in mapping.values()}:
                raise SystemExit('%s/%s 行%d %s 未知取值：%r' % (book, name, row_no, field, raw))
        for field in sheet.get('traitFields', []):
            raw = cell(values, header_index[field]).strip()
            if not raw or raw in sheet.get('keepValues', set()):
                continue
            source = cell(values, header_index[sheet['traitSourceField']]).strip()
            trait = sheet.get('traitSourceMap', {}).get(source, source)
            mapping = trait_map_for(trait)
            if mapping is None:
                raise SystemExit('%s/%s 行%d 无法判定 %s 的维度：%r' % (book, name, row_no, field, trait))
            if raw not in mapping:
                if raw in {str(value) for value in mapping.values()}:
                    continue
                raise SystemExit('%s/%s 行%d %s 未知取值：%r' % (book, name, row_no, field, raw))
            plan.append({
                'sheet': name, 'row': row_no, 'col': col_letter(header_index[field]),
                'old': raw, 'new': mapping[raw], 'type': 'string', 'field': field,
            })
    for field, description in sheet.get('descOverrides', {}).items():
        index = header_index[field]
        desc = cell(rows[DESC_ROW], index).strip()
        if desc != description:
            plan.append({
                'sheet': name, 'row': DESC_ROW, 'col': col_letter(index), 'old': desc,
                'new': description, 'type': 'string', 'field': field, 'meta': 'desc',
            })
    for field in sheet.get('traitFields', []):
        index = header_index[field]
        col = col_letter(index)
        type_value = cell(rows[TYPE_ROW], index).strip()
        expected_type = sheet.get('traitColumnType', 'int')
        if type_value != expected_type:
            plan.append({
                'sheet': name, 'row': TYPE_ROW, 'col': col, 'old': type_value, 'new': expected_type,
                'type': 'string', 'field': field, 'meta': 'type',
            })
        desc = cell(rows[DESC_ROW], index).strip()
        legend = '数字 id：职业 1=射手 2=战士 3=法师 4=坦克；阵营 1=花果 2=蘑菇 3=盆栽 4=僵尸；羁绊 any=任一相同标签'
        if desc != legend:
            plan.append({
                'sheet': name, 'row': DESC_ROW, 'col': col, 'old': desc, 'new': legend,
                'type': 'string', 'field': field, 'meta': 'desc',
            })
    for field in sheet.get('scopedTraitFields', {}):
        index = header_index[field]
        col = col_letter(index)
        type_value = cell(rows[TYPE_ROW], index).strip()
        if type_value != 'int':
            plan.append({
                'sheet': name, 'row': TYPE_ROW, 'col': col, 'old': type_value, 'new': 'int',
                'type': 'string', 'field': field, 'meta': 'type',
            })
    # 类型行与说明行：每个数值列只改一次
    for field, (mapping, legend) in sheet.get('numberFields', {}).items():
        index = header_index[field]
        col = col_letter(index)
        type_value = cell(rows[TYPE_ROW], index).strip()
        if type_value != 'int':
            plan.append({
                'sheet': name, 'row': TYPE_ROW, 'col': col, 'old': type_value, 'new': 'int',
                'type': 'string', 'field': field, 'meta': 'type',
            })
        desc = cell(rows[DESC_ROW], index).strip()
        new_desc = merge_description(desc, mapping, legend)
        if desc != new_desc:
            plan.append({
                'sheet': name, 'row': DESC_ROW, 'col': col, 'old': desc, 'new': new_desc,
                'type': 'string', 'field': field, 'meta': 'desc',
            })
    return plan


def main():
    apply = '--apply' in sys.argv
    all_plans = []
    for patch in PATCHES:
        path = os.path.join(ROOT, patch['book'])
        plan = []
        for sheet in patch['sheets']:
            plan.extend(plan_sheet(patch['book'], sheet, path))
        all_plans.append((patch, plan))
        print('=== %s：%d 处' % (patch['book'], len(plan)))
        for item in plan[:8]:
            print('   %s 行%-5d %s  %r → %r' % (
                item['sheet'], item['row'], item['field'], item['old'], item['new']))
        if len(plan) > 8:
            print('   ... 其余 %d 处略' % (len(plan) - 8))
    if not apply:
        print('\n[dry-run] 未写入；加 --apply 执行')
        return

    for patch, plan in all_plans:
        if not plan:
            continue
        path = os.path.join(ROOT, patch['book'])
        os.makedirs(BACKUP_DIR, exist_ok=True)
        backup = os.path.join(BACKUP_DIR, patch['book'] + '.enum.bak')
        shutil.copy2(path, backup)
        members = {sheet['member']: read_zip_rows(path, sheet['member']) for sheet in patch['sheets']}
        updates = {sheet['member']: {} for sheet in patch['sheets']}
        for item in plan:
            sheet = next(s for s in patch['sheets'] if s['name'] == item['sheet'])
            updates[sheet['member']]['%s%d' % (item['col'], item['row'])] = item['new']
        for member, cells in updates.items():
            members[member] = set_cells(members[member], cells)
        tmp = path + '.tmp'
        with zipfile.ZipFile(path) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
            for info in src.infolist():
                data = src.read(info.filename)
                if info.filename in members:
                    data = members[info.filename].encode('utf-8')
                dst.writestr(info, data)
        os.replace(tmp, path)
        print('[ok] %s 写入 %d 处，备份 %s' % (patch['book'], len(plan), backup))

    # 回读校验
    for patch, plan in all_plans:
        path = os.path.join(ROOT, patch['book'])
        cache = {}
        for item in plan:
            sheet = next(s for s in patch['sheets'] if s['name'] == item['sheet'])
            if sheet['index'] not in cache:
                cache[sheet['index']] = load_rows(path, sheet['index'])[1]
            header = cache[sheet['index']][HEADER_ROW]
            index = header.index(item['field'])
            got = cell(cache[sheet['index']][item['row']], index).strip()
            expect = str(item['new'])
            if item['type'] == 'json':
                if json.loads(got) != json.loads(expect):
                    raise SystemExit('回读不一致：%s 行%d %s %r != %r' % (
                        patch['book'], item['row'], item['field'], got, expect))
            elif got != expect:
                raise SystemExit('回读不一致：%s 行%d %s %r != %r' % (
                    patch['book'], item['row'], item['field'], got, expect))
        print('[verify] %s 回读 %d 处一致' % (patch['book'], len(plan)))


if __name__ == '__main__':
    main()
