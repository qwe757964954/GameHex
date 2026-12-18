# -*- coding: utf-8 -*-
"""给 `PVP-技能.xlsx`（pvpSkill）加一列 `desc`（普攻描述），并同步两份产物。

需求（2026-12-16 第 250 批）：
  「将表格中普通攻击描述字段插入 pvp技能表中，对应卡牌的普攻效果，怪物卡用了一致的普攻名字，
    在弹窗界面 tips desc 中引用这些描述」
  文案来源：`F:/豆包生成/角色attack普攻描述.xlsx` 的「普通攻击描述」列，按该表
  「普攻技能/特效依据」列里的 skillId 落到对应 pvpSkill 行。

三写（与其余配表同一套口径）：
  ① 源表 `doc/塔防数据配置/PVP-技能.xlsx` 的 W 列（行 2=列宽提示位、3=中文名、4=说明、5=字段名、6=类型、数据行=值）
  ② 转表产物 `doc/塔防数据配置/json/client/pvpSkill.json`（行对象，没有的键不写）
  ③ 运行时 `assets/remoteRef/pvpSkill.json`（列存 `{k,v,c}`，每行补一格，缺省写 ""）

说明：
  * `desc` 只填普攻行（来源表里给出 skillId 的 32 行）；强化技 / 武将技 / 守卫塔等行留空。
  * 有 4 个 skillId 被多张卡共用（30216 / 30231 / 30241 / 30667），而 pvpSkill 一行只能存一段文案：
    按来源表顺序取首条落表（见 CONFLICTS），其余卡共用这条。守护怪小卡弹窗按「同名 pvpCard 的
    unitSkillId」取 desc，当前所有巡逻宝箱守护怪都指向各自专有行，不会撞这 4 行。

用法：
    python tools/config/patches/add_pvp_skill_desc_column.py            # 预演
    python tools/config/patches/add_pvp_skill_desc_column.py --apply     # 真写
"""

from __future__ import annotations

import io
import json
import os
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import cell_xml, write_zip  # noqa: E402

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
POW_ROOT = os.path.dirname(PROJECT_ROOT)
DOC = os.path.join(POW_ROOT, 'doc', '塔防数据配置')

XLSX = os.path.join(DOC, 'PVP-技能.xlsx')
CLIENT_JSON = os.path.join(DOC, 'json', 'client', 'pvpSkill.json')
REMOTE_REF = os.path.join(PROJECT_ROOT, 'assets', 'remoteRef', 'pvpSkill.json')
BACKUP_DIR = os.path.join(PROJECT_ROOT, 'tmp', 'backup_pvp_skill_desc_20261216')

SHEET_MEMBER = 'xl/worksheets/sheet1.xml'
COLUMN = 'W'
FIELD = 'desc'
HEADER_HINT = '3'
HEADER_CN = '普攻描述'
HEADER_NOTE = ('普通攻击说明文案（如「从嘴部射出一颗豌豆子弹。」）；空 = 未配置。'
               '同一 skillId 被多张卡共用时，一行只存一段文案（取先出现的那张卡）')
HEADER_TYPE = 'string'

# skillId -> 普通攻击描述（来源：F:/豆包生成/角色attack普攻描述.xlsx，按普攻技能依据列）
VALUES = {
    30667: '近身释放紫黑色毒液能量，命中处形成毒雾爆裂。',
    30241: '挥动带刺重锤砸向目标，触发践踏式近战冲击。',
    30703: '以带尖刺护甲的身体近身撞击、挥拳，打出近战冲击。',
    30231: '凝聚雷电射出一枚雷弹，命中时迸发电光。',
    30858: '近身挥击目标，带出金色斩击光效。',
    30261: '射出一枚毒苔针，远程命中敌人。',
    30216: '挥动菌丝武器向前劈刺，带出紫色斩击。',
    30401: '用炮筒射出风炮弹，命中后产生爆炸气浪。',
    30271: '挥锤砸击并配合盾击，命中处带出反击气刃。',
    30710: '挥动魔杖射出一枚魔法弹。',
    30719: '发射一枚镭射能量弹，命中时产生光效爆裂。',
    30711: '抛出一团火焰弹，命中后燃起火焰。',
    30705: '用近战武器或餐箱砸击目标，触发普攻打击特效。',
    30708: '拨动吉他，射出音符声波弹。',
    30671: '抛出一枚冰晶瓜弹，命中附带寒冰效果。',
    30802: '挥动双拳重重砸向目标，产生近战震击。',
    30717: '射出一枚穿透苔刺弩弹，命中附带冲击特效。',
    30704: '近身挥出重击，打出单体打击特效。',
    30709: '用实验装置射出试剂苔针弹。',
    30702: '将篮球投向目标，以球体砸击敌人。',
    30181: '挥动铁锅喷出火焰弹。',
    30714: '甩出叶片与卡牌形态的飞弹。',
    30262: '抛出冰晶孢子弹，落点触发冰系命中特效。',
    30712: '张开大嘴撕咬前方目标。',
    30701: '从嘴部射出一颗豌豆子弹。',
    30191: '蓄力挥拳并向前冲撞，带出冲锋打击特效。',
    30221: '挥刀横斩，带出撕裂斩击特效。',
    30718: '挥动长棍向前连击、劈砸。',
    30713: '持球冲撞并重击目标，命中伴随砸地冲击。',
    30707: '挥剑和叶片向前斩击，带出近战刀光。',
    30706: '配合舞步近身挥击，带出表演风格打击特效。',
    30716: '发射一枚穿透苔镖子弹。',
}

# 多卡共用同一 skillId 时的冲突说明（只记录，值取来源表首条）
CONFLICTS = {
    30216: ('分裂菇', ['分裂菇', '南瓜战神', '主角铁拳', '主角皮肤_刺客守护', '主角皮肤_重剑守护']),
    30231: ('磁电菇', ['磁电菇', '雷蕉']),
    30241: ('爆锤莲王', ['爆锤莲王', '机甲菇']),
    30667: ('诅咒菇', ['诅咒菇', '冰霜巨龙', '独眼巨人']),
}


def cell_of(xml: str, ref: str) -> str | None:
    match = re.search(r'<c r="%s"(?:[^>]*?/>|[^>]*?>.*?</c>)' % ref, xml, re.S)
    return match.group(0) if match else None


def style_of(xml: str, ref: str) -> str | None:
    cell = cell_of(xml, ref)
    if not cell:
        return None
    match = re.search(r'\ss="(\d+)"', cell[:cell.find('>') + 1])
    return match.group(1) if match else None


def find_skill_row(xml: str, skill_id: int) -> int:
    """按 A 列的 skillId 找行号（只认 A 列，避免数字撞到别列）。"""
    for match in re.finditer(r'<c r="A(\d+)"[^>]*>(.*?)</c>', xml, re.S):
        found = re.search(r'<v>([^<]*)</v>', match.group(2))
        if found and found.group(1) == str(skill_id):
            return int(match.group(1))
    raise SystemExit('表里找不到 skillId=%d 的行' % skill_id)


def upsert_cell(xml: str, ref: str, value, style: str | None) -> str:
    """有格子就原地替换；没有就插在 `</row>` 之前（W 是最后一列，插末尾正好升序）。"""
    pattern = r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref
    cell = cell_xml(ref, style, value)
    match = re.search(pattern, xml, re.S)
    if match:
        return xml[:match.start()] + cell + xml[match.end():]
    row_num = int(re.sub(r'[A-Z]', '', ref))
    row = re.search(r'<row r="%d"[^>]*>.*?</row>' % row_num, xml, re.S)
    if not row:
        raise SystemExit('行 %d 不存在，加不了 %s' % (row_num, ref))
    text = row.group(0)
    assert text.endswith('</row>')
    return xml[:row.start()] + text[:-len('</row>')] + cell + '</row>' + xml[row.end():]


def patch_xlsx(apply: bool) -> None:
    with zipfile.ZipFile(XLSX) as archive:
        xml = archive.read(SHEET_MEMBER).decode('utf-8')
    plan = [
        ('%s2' % COLUMN, HEADER_HINT, style_of(xml, 'V2')),
        ('%s3' % COLUMN, HEADER_CN, style_of(xml, 'V3')),
        ('%s4' % COLUMN, HEADER_NOTE, style_of(xml, 'V4')),
        ('%s5' % COLUMN, FIELD, style_of(xml, 'V5')),
        ('%s6' % COLUMN, HEADER_TYPE, style_of(xml, 'V6')),
    ]
    for skill_id, value in sorted(VALUES.items()):
        row = find_skill_row(xml, skill_id)
        plan.append(('%s%d' % (COLUMN, row), value, style_of(xml, 'Q%d' % row)))
    if already_done(xml, plan):
        print('  源表：%s 列已存在且取值一致（幂等，跳过写盘）' % FIELD)
        return
    for ref, value, style in plan:
        xml = upsert_cell(xml, ref, value, style)
    print('  源表：%s 列 %d 格写盘' % (COLUMN, len(plan)))
    if apply:
        write_zip(XLSX, SHEET_MEMBER, xml, BACKUP_DIR)
        print('  源表已写（备份 %s）' % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))


def already_done(xml: str, plan: list) -> bool:
    for ref, value, _style in plan:
        cell = cell_of(xml, ref)
        if not cell:
            return False
        found = re.search(r'<t[^>]*>(.*?)</t>', cell, re.S)
        if not found or found.group(1) != str(value):
            return False
    return True


def patch_client(apply: bool) -> None:
    with io.open(CLIENT_JSON, encoding='utf-8') as handle:
        raw = handle.read()
    data = json.loads(raw)
    touched = 0
    for row in data:
        if row['skillId'] not in VALUES:
            continue
        value = VALUES[row['skillId']]
        if row.get(FIELD) == value:
            continue
        row[FIELD] = value
        touched += 1
    text = '[' + ',\n'.join(
        json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in data) + ']'
    if text.count('\n') != raw.count('\n'):
        raise SystemExit('client 换行数变了，排版被改坏，中止')
    print('  client：%d 行补上 %s' % (touched, FIELD))
    if apply and touched:
        with io.open(CLIENT_JSON, 'w', encoding='utf-8', newline='\n') as handle:
            handle.write(text)


def patch_remote(apply: bool) -> None:
    with io.open(REMOTE_REF, encoding='utf-8') as handle:
        raw = handle.read()
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise SystemExit('remoteRef 不是列存格式，先核对')
    if FIELD in data['k']:
        print('  remoteRef：已有 %s（幂等）' % FIELD)
        return
    width = len(data['k'])
    if any(len(row) != width for row in data['v']):
        raise SystemExit('remoteRef 列宽不齐，先核对再插列')
    id_column = data['k'].index('skillId')
    data['k'].append(FIELD)
    filled = 0
    for row in data['v']:
        value = VALUES.get(row[id_column], '')
        row.append(value)
        if value:
            filled += 1
    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':')) + '\n'  # 与其它 remoteRef 表一致：LF
    print('  remoteRef：k 追加 1 列、v 每行补 1 格（%d 行有值）' % filled)
    if apply:
        with io.open(REMOTE_REF, 'w', encoding='utf-8', newline='') as handle:
            handle.write(text)


def main(argv: list[str]) -> int:
    apply = '--apply' in argv
    print('pvpSkill 加列 %s（%s）' % (FIELD, '写盘' if apply else '预演'))
    patch_xlsx(apply)
    patch_client(apply)
    patch_remote(apply)
    if not apply:
        print('预演结束。确认无误后加 --apply；xlsx 会先备份到 %s'
              % os.path.relpath(BACKUP_DIR, PROJECT_ROOT))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
