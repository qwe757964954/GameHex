# -*- coding: utf-8 -*-
"""把「猎杀协议」同步成「对应职业 + 协议」（2026-12-04 那轮改名）。

用户口径：
    「技能设计中 猎杀协议的名字修改成了对应职业的名字，请检查适配相关的配置源表」

## 命名规则（取自设计案已改的 4 行 + 配置现存行）

`猎杀协议` 是「职业克制增伤」那条被动。设计案主表已把其中 4 行改成
`射手协议 / 法师协议`（68003 法师、68004 射手、68011 法师、68030 法师），
配置里 68003/68004/68030 也已跟上。剩下的 6 条链仍是旧名。

据此规则：**按卡牌自己的职业取名**（不是按被克制的职业），
`traits.attack` 1=射手 / 2=战士 / 3=法师 / 4=坦克 ⇒ `<职业>协议`。

    101103 68011 水手菇   法师 ⇒ 法师协议
    101302 68013 风炮菇   射手 ⇒ 射手协议
    101903 68019 窝瓜人   战士 ⇒ 战士协议   ← 新名，配置里此前没有
    102002 68020 三叶小丑 射手 ⇒ 射手协议
    102102 68021 仙人侍卫 战士 ⇒ 战士协议   ← 新名
    102202 雷蕉 68022     法师 ⇒ 法师协议

## 改了哪些字段

| 表 | 列 |
| :--- | :--- |
| `J-技能表.xlsx / PVP技能配置` | E 列（skillName，转表真源） |
| `K-卡牌升级.xlsx / 卡牌技能升级表` | B 列（name，卡面/技能面板真源） |
| `pvpSkillPlan` | `skillName`（remoteRef 压缩版 + json/client + json/sever） |
| `armySkillLevelUp` | `name`（remoteRef 压缩版 + json/client；sever 不导出 name） |

`pvpCard.description` 里 68020/68021 写的是「异种/职业猎杀」（机制通称，不是技能名），
`pvpSkill.name` 是「XX普攻」，两者都不含完整旧名「猎杀协议」⇒ 不动。

幂等：只把「当前值 == 猎杀协议」的格子改成目标名，跑第二遍全部跳过。
用法：python tools/config/patches/patch_skill_rename_class_protocol.py [--dry-run]
"""
import io
import json
import os
import re
import shutil
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import xlsx_read  # noqa: E402
from sync_treant_excel import cell_xml, read_zip_rows  # noqa: E402
from patch_splash_shot_k import render  # noqa: E402

ROOT = 'D:/Alan/Project/POW'
CLIENT = os.path.join(ROOT, 'doc', '塔防数据配置', 'json', 'client')
SEVER = os.path.join(ROOT, 'doc', '塔防数据配置', 'json', 'sever')
REMOTE = os.path.join(ROOT, 'Demo3.8', 'assets', 'remoteRef')
BACKUP_DIR = os.path.join(ROOT, 'doc', '塔防数据配置_历史备份')
DESIGN = 'D:/Alan/占城玩法/策划文档/战斗系统/技能设计案2.xlsx'

XLSX_PLAN = os.path.join(ROOT, 'doc', '塔防数据配置', 'J-技能表.xlsx')
XLSX_K = os.path.join(ROOT, 'doc', '塔防数据配置', 'K-卡牌升级.xlsx')

OLD_NAME = '猎杀协议'
CLASS_BY_ATTACK = {1: '射手', 2: '战士', 3: '法师', 4: '坦克'}

#  本轮要改的链 → 持卡（职业只从 pvpCard.traits.attack 取，不抄设计案那列文本）
CHAIN_CARD = {
    101103: '68011',
    101302: '68013',
    101903: '68019',
    102002: '68020',
    102102: '68021',
    102202: '68022',
}

DRY_RUN = '--dry-run' in sys.argv


# ────────────────────────────────────────── 目标名

def load_json(folder, name):
    path = os.path.join(folder, name + '.json')
    with io.open(path, encoding='utf-8') as handle:
        return path, json.load(handle)


def rows_of(data):
    """remoteRef 是列存（`v` 里每行是数组，字段位置由 `k` 决定）；策划 JSON 是对象数组。

    🔴 必须拿数组行本身按下标读写：`dict(zip(k, row))` 改的是副本，写回去会把「数组行」
    整份换成「对象行」，转表器和用例全部读不动。
    """
    if isinstance(data, list):
        return data, None
    if 'data' in data:
        return data['data'], None
    return data['v'], data['k']


def get_field(row, keys, name):
    return row[keys.index(name)] if keys else row.get(name)


def set_field(row, keys, name, value):
    if keys:
        row[keys.index(name)] = value
    else:
        row[name] = value


def target_names():
    """chainId → (卡牌, 职业, 新名)。"""
    _, data = load_json(REMOTE, 'pvpCard')
    rows, keys = rows_of(data)
    attack_of = {}
    for row in rows:
        attack = get_field(row, keys, 'traits') or {}
        if isinstance(attack, dict):
            attack_of[str(get_field(row, keys, 'id')).strip()] = attack.get('attack')
    out = {}
    for chain, card in CHAIN_CARD.items():
        attack = attack_of.get(card)
        if attack not in CLASS_BY_ATTACK:
            raise SystemExit('[fail] %s 的 traits.attack 不可用：%r' % (card, attack))
        out[chain] = (card, CLASS_BY_ATTACK[attack], CLASS_BY_ATTACK[attack] + '协议')
    return out


# ────────────────────────────────────────── JSON

def save(path, data, rows, packed):
    if packed:
        with io.open(path, 'w', encoding='utf-8', newline='') as handle:
            handle.write('{\r\n"k":%s,\r\n"v":%s,\r\n"c":%s\r\n}'
                         % (render(data['k']), render(rows), render(data['c'])))
    else:
        with io.open(path, 'w', encoding='utf-8', newline='') as handle:
            json.dump(rows, handle, ensure_ascii=False, separators=(',', ':'))


def patch_plan(folder, targets, missing_ok=False):
    path = os.path.join(folder, 'pvpSkillPlan.json')
    if not os.path.exists(path):
        if missing_ok:
            return
        raise SystemExit('[fail] 缺文件 %s' % path)
    with io.open(path, encoding='utf-8') as handle:
        data = json.load(handle)
    packed = not isinstance(data, list)
    rows, keys = rows_of(data)
    changed = 0
    for row in rows:
        target = targets.get(int(get_field(row, keys, 'skillChainId')))
        if target and str(get_field(row, keys, 'skillName')).strip() == OLD_NAME:
            set_field(row, keys, 'skillName', target[2])
            changed += 1
    if changed and not DRY_RUN:
        save(path, data, rows, packed)
    print('[%s] %s/pvpSkillPlan：%d 格' % ('dry' if DRY_RUN else 'ok', os.path.basename(folder), changed))


def patch_level(folder, targets, missing_ok=False):
    path = os.path.join(folder, 'armySkillLevelUp.json')
    if not os.path.exists(path):
        if missing_ok:
            return
        raise SystemExit('[fail] 缺文件 %s' % path)
    with io.open(path, encoding='utf-8') as handle:
        data = json.load(handle)
    packed = not isinstance(data, list)
    rows, keys = rows_of(data)
    changed = 0
    for row in rows:
        target = targets.get(int(get_field(row, keys, 'id')))
        if target and str(get_field(row, keys, 'name')).strip() == OLD_NAME:
            set_field(row, keys, 'name', target[2])
            changed += 1
    if changed and not DRY_RUN:
        save(path, data, rows, packed)
    print('[%s] %s/armySkillLevelUp：%d 格' % ('dry' if DRY_RUN else 'ok', os.path.basename(folder), changed))


# ────────────────────────────────────────── xlsx

def value_of(xml, ref):
    match = re.search(r'<c r="%s"[^>]*?(?:/>|>(.*?)</c>)' % ref, xml, re.S)
    if not match:
        return None
    texts = re.findall(r'<t[^>]*>(.*?)</t>', match.group(1) or '', re.S)
    texts += re.findall(r'<v>(.*?)</v>', match.group(1) or '', re.S)
    return texts[0] if texts else ''


def write_cell(xml, ref, value):
    match = re.search(r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref, xml, re.S)
    if not match:
        raise SystemExit('[fail] 单元格 %s 不存在' % ref)
    style = re.search(r's="(\d+)"', match.group(0))
    return xml[:match.start()] + cell_xml(ref, style.group(1) if style else None, value) + xml[match.end():]


def apply_cells(path, member, wanted, label):
    xml = read_zip_rows(path, member)
    changed = 0
    for ref in sorted(wanted, key=lambda r: (int(re.sub(r'\D', '', r)), r)):
        value = wanted[ref]
        if value_of(xml, ref) == str(value):
            continue
        xml = write_cell(xml, ref, value)
        changed += 1
    if not changed:
        print('[skip] %s：已是目标值' % label)
        return
    if DRY_RUN:
        print('[dry] %s：将改 %d 格' % (label, changed))
        return
    os.makedirs(BACKUP_DIR, exist_ok=True)
    shutil.copy2(path, os.path.join(BACKUP_DIR, os.path.basename(path) + '.bak-classprotocol'))
    tmp = path + '.tmp'
    with zipfile.ZipFile(path) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            blob = src.read(info.filename)
            if info.filename == member:
                blob = xml.encode('utf-8')
            dst.writestr(info, blob)
    os.replace(tmp, path)
    print('[ok] %s：改 %d 格' % (label, changed))


def xlsx_plan_cells(targets):
    """`J-技能表.xlsx / PVP技能配置`：B 列 modifierId → **E 列** skillName。

    🔴 列别数错：<c>enabled(A) / modifierId(B) / unitId(C) / skillChainId(D) / skillName(E)</c>。
    写成 D 会把名字灌进「成长技能ID」列，而且所有用例只读 `pvpSkillPlan`，一条都不会红。
    """
    _, rows = xlsx_read.read_sheet(XLSX_PLAN, 8)
    _, data = load_json(REMOTE, 'pvpSkillPlan')
    rows_, keys_ = rows_of(data)
    chain_of = {}
    for row in rows_:
        chain_of[int(get_field(row, keys_, 'modifierId'))] = int(get_field(row, keys_, 'skillChainId'))
    out = {}
    for rn, cells in rows:
        if len(cells) < 5:
            continue
        try:
            modifier_id = int(float(str(cells[1]).strip()))
        except ValueError:
            continue
        target = targets.get(chain_of.get(modifier_id))
        if target:
            out['E%d' % rn] = target[2]
    return out


def xlsx_k_cells(targets):
    """`K-卡牌升级.xlsx / 卡牌技能升级表`：A 列 id → B 列 name。"""
    _, rows = xlsx_read.read_sheet(XLSX_K, 1)
    out = {}
    for rn, cells in rows:
        if len(cells) < 5:
            continue
        try:
            chain = int(float(str(cells[0]).strip()))
        except ValueError:
            continue
        target = targets.get(chain)
        if target:
            out['B%d' % rn] = target[2]
    return out


# ────────────────────────────────────────── 校验

def design_names():
    _, rows = xlsx_read.read_sheet(DESIGN, 0)
    out = {}
    for _, cells in rows:
        if len(cells) < 8:
            continue
        try:
            skill_id = int(float(str(cells[6]).strip()))
        except ValueError:
            continue
        name = str(cells[7]).strip()
        if name:
            out[skill_id] = name
    return out


def verify(targets):
    if DRY_RUN:
        print('[dry] 跳过回读校验')
        return
    for folder in (REMOTE, CLIENT, SEVER):
        tag = os.path.basename(folder)
        path = os.path.join(folder, 'pvpSkillPlan.json')
        if os.path.exists(path):
            with io.open(path, encoding='utf-8') as handle:
                data = json.load(handle)
            rows, keys = rows_of(data)
            for row in rows:
                chain = int(get_field(row, keys, 'skillChainId'))
                if chain in targets and str(get_field(row, keys, 'skillName')).strip() != targets[chain][2]:
                    raise SystemExit('[fail] %s pvpSkillPlan %s 是「%s」'
                                     % (tag, chain, get_field(row, keys, 'skillName')))
        path = os.path.join(folder, 'armySkillLevelUp.json')
        if os.path.exists(path):
            with io.open(path, encoding='utf-8') as handle:
                data = json.load(handle)
            rows, keys = rows_of(data)
            #  服务端 armySkillLevelUp 不导 name（只有 client / remoteRef 有）
            if not rows:
                continue
            if not (('name' in keys) if keys else ('name' in rows[0])):
                continue
            for row in rows:
                chain = int(get_field(row, keys, 'id'))
                if chain in targets and str(get_field(row, keys, 'name')).strip() != targets[chain][2]:
                    raise SystemExit('[fail] %s armySkillLevelUp %s 是「%s」'
                                     % (tag, chain, get_field(row, keys, 'name')))
    print('[ok] JSON 回读通过：%d 条链 × (pvpSkillPlan + armySkillLevelUp)' % len(targets))

    for label, path, member, cells in (
        ('J-技能表/PVP技能配置', XLSX_PLAN, 'xl/worksheets/sheet9.xml', xlsx_plan_cells(targets)),
        ('K-卡牌升级/卡牌技能升级表', XLSX_K, 'xl/worksheets/sheet2.xml', xlsx_k_cells(targets)),
    ):
        xml = read_zip_rows(path, member)
        bad = [ref for ref, value in cells.items() if value_of(xml, ref) != str(value)]
        if bad:
            raise SystemExit('[fail] %s 未同步：%s' % (label, bad[:8]))
        print('[ok] %s：%d 格回读一致' % (label, len(cells)))

    design = design_names()
    stale = [chain for chain in targets if design.get(chain) != targets[chain][2]]
    if stale:
        print('[warn] 设计案主表这 %d 条仍是旧名（本脚本只改配置源表）：%s'
              % (len(stale), ', '.join('%s→%s' % (c, targets[c][2]) for c in sorted(stale))))
    else:
        print('[ok] 设计案主表已同步')


def main():
    targets = target_names()
    print('目标：%s' % '；'.join('%s %s %s ⇒ %s' % (c, v[0], v[1], v[2]) for c, v in sorted(targets.items())))
    patch_plan(REMOTE, targets)
    patch_plan(CLIENT, targets)
    patch_plan(SEVER, targets, missing_ok=True)
    patch_level(REMOTE, targets)
    patch_level(CLIENT, targets)
    apply_cells(XLSX_PLAN, 'xl/worksheets/sheet9.xml', xlsx_plan_cells(targets), 'J-技能表/PVP技能配置')
    apply_cells(XLSX_K, 'xl/worksheets/sheet2.xml', xlsx_k_cells(targets), 'K-卡牌升级/卡牌技能升级表')
    verify(targets)


if __name__ == '__main__':
    main()
