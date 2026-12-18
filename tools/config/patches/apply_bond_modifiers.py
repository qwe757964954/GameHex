# -*- coding: utf-8 -*-
"""J-技能表.xlsx / 修改器 sheet：把 8 条羁绊 × 3 档写成修改器行（2026-12-11）。

口径变更：`pvpBond` 不再自带 `effectType / effectValue` 这套私有枚举，
改为每档填一个**修改器 id**（`modifierId` 列），效果统一在「修改器」表里表达。
`pvpBond` 只保留「什么时候生效」（标签 / 门槛）与面板文案。

号段：27000101 ~ 27000803 = `2700` + 羁绊序号两位 + 档序号两位，
整个 27xxxxxx 段在原表里是空的（26xxxxxx 已用到 26601421，28/29 段也空）。

每档一行。可映射的数值效果写标准属性词条（键取自 `pvpAttrMap.legacyKey`，
数值一律填「百分点」，战斗侧按百分点折算成倍率）；召唤 / 复活 / 护盾 / 成长类
机制档位写 `羁绊机制`，`data` 带结构化参数 + `待接入: true`，等对应系统上线
再换 type，不静默改成「无效果」。

只改 sheetData 数据行；表头 6 行与其他 15 个 sheet 原样保留。
同时把新增行同步进 `json/client/skillAttrModifier.json`（对象数组）与
`assets/remoteRef/skillAttrModifier.json`（`{k,v,c}` 列存，k 顺序固定）。
"""

import json
import os
import re
import shutil
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'J-技能表.xlsx'))
SHEET_NAME = '修改器'
BACKUP = os.path.abspath(os.path.join(PROJECT, 'tmp', 'J-技能表.bak-before-bond-modifiers.xlsx'))
CLIENT_JSON = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'json', 'client', 'skillAttrModifier.json'))
REMOTE_JSON = os.path.abspath(os.path.join(PROJECT, 'assets', 'remoteRef', 'skillAttrModifier.json'))

# 号段上下界：判断「本脚本写的行」，用于幂等重跑。
ID_MIN, ID_MAX = 27000101, 27000803

# (modifierId, 名称, 面板文案, [(type, data), ...])
ROWS = [
    # 1 花果同心（射程 / 闪避 / 攻速成长）
    (27000101, '花果同心·哨戒', '出战3个：花果单位射程+18%',
     [('修改属性', {'射程百分比': 18})]),
    (27000102, '花果同心·灵动', '出战5个：花果单位闪避+15%',
     [('羁绊机制', {'效果': '闪避', '数值': 15, '待接入': True})]),
    (27000103, '花果同心·疾风', '出战7个：花果单位每存活8秒，攻击速度+8%，最高+40%',
     [('羁绊机制', {'效果': '攻击速度成长', '每存活秒': 8, '每次加值': 8, '上限': 40, '待接入': True})]),
    # 2 蘑菇军团（召唤 / 范围减伤 / 额外金币）
    (27000201, '蘑菇军团·援军', '出战3个：蘑菇兵营被攻击时，召唤1个菇八戒防守，每座兵营12秒冷却',
     [('羁绊机制', {'效果': '召唤单位', '单位': 68012, '数量': 1, '冷却秒': 12, '待接入': True})]),
    (27000202, '蘑菇军团·堡垒', '出战5个：蘑菇兵营1格范围内，单位受到的伤害-18%',
     [('修改属性', {'受到伤害减少百分比': 18})]),
    (27000203, '蘑菇军团·丰收', '出战7个：蘑菇兵营每完成2次生产，额外获得1金币',
     [('羁绊机制', {'效果': '额外金币', '每生产次数': 2, '金币': 1, '待接入': True})]),
    # 3 盆栽堡垒（攻击 + 移速 / 生命 + 对建筑 / 暴击成长）
    (27000301, '盆栽堡垒·强攻', '出战3个：盆栽单位攻击+14%，移动速度+10%',
     [('修改属性', {'攻击力百分比': 14, '移动速度百分比': 10})]),
    (27000302, '盆栽堡垒·攻城', '出战5个：盆栽单位最大生命+12%，对建筑、城墙伤害+40%',
     [('修改属性', {'生命值百分比': 12}),
      ('羁绊机制', {'效果': '对建筑城墙增伤', '数值': 40, '待接入': True})]),
    (27000303, '盆栽堡垒·凶性', '出战7个：盆栽单位血量越低，暴击率越高，最高+12%',
     [('羁绊机制', {'效果': '暴击率成长', '上限': 12, '待接入': True})]),
    # 4 僵尸狂潮（生产速度 / 额外生产 / 复活）
    (27000401, '僵尸狂潮·速生', '出战3个：僵尸兵营生产速度+14%',
     [('修改属性', {'主城招募冷却时间缩减百分比': 14})]),
    (27000402, '僵尸狂潮·增殖', '出战5个：僵尸兵营每完成5次生产，额外生产1次',
     [('羁绊机制', {'效果': '额外生产', '每生产次数': 5, '次数': 1, '待接入': True})]),
    (27000403, '僵尸狂潮·不死', '出战7个：非召唤僵尸单位首次死亡后，以25%最大生命复活，并获得0.5秒无敌',
     [('羁绊机制', {'效果': '死亡复活', '生命比例': 25, '无敌秒': 0.5, '仅非召唤': True, '待接入': True})]),
    # 5 破阵先锋（战士：移速 / 残血增伤 / 击杀增益）
    (27000501, '破阵先锋·突进', '出战2个：战士移动速度+20%',
     [('修改属性', {'移动速度百分比': 20})]),
    (27000502, '破阵先锋·斩残', '出战4个：战士攻击生命值低于50%的目标时，伤害+35%',
     [('羁绊机制', {'效果': '残血增伤', '目标生命阈值': 50, '数值': 35, '待接入': True})]),
    (27000503, '破阵先锋·追击', '出战6个：战士击杀目标后，攻击力+30%，移动速度+50%，持续4秒',
     [('羁绊机制', {'效果': '击杀增益', '攻击': 30, '移速': 50, '持续秒': 4, '待接入': True})]),
    # 6 穿云箭雨（射手：射程 / 攻速 / 额外普攻）
    (27000601, '穿云箭雨·远射', '出战2个：射手射程+12%',
     [('修改属性', {'射程百分比': 12})]),
    (27000602, '穿云箭雨·连珠', '出战4个：射手攻击速度+20%',
     [('修改属性', {'攻速百分比': 20})]),
    (27000603, '穿云箭雨·追风', '出战6个：射手每第4次普攻触发1次额外普攻',
     [('羁绊机制', {'效果': '额外普攻', '每普攻次数': 4, '待接入': True})]),
    # 7 星辉法阵（法师：普攻伤害 / 技能伤害 / 技能范围）
    (27000701, '星辉法阵·锐意', '出战2个：法师普通攻击伤害+10%',
     [('修改属性', {'攻击力百分比': 10})]),
    (27000702, '星辉法阵·增伤', '出战4个：法师技能伤害+15%',
     [('羁绊机制', {'效果': '技能伤害', '数值': 15, '待接入': True})]),
    (27000703, '星辉法阵·扩域', '出战6个：法师伤害技能范围+20%',
     [('羁绊机制', {'效果': '技能范围', '数值': 20, '待接入': True})]),
    # 8 铜墙铁壁（坦克：生命 / 减伤 / 护盾）
    (27000801, '铜墙铁壁·坚壁', '出战2个：坦克生命+12%',
     [('修改属性', {'生命值百分比': 12})]),
    (27000802, '铜墙铁壁·刚体', '出战4个：坦克受到伤害-12%',
     [('修改属性', {'受到伤害减少百分比': 12})]),
    (27000803, '铜墙铁壁·护盾', '出战6个：坦克生成时获得最大生命20%的护盾',
     [('羁绊机制', {'效果': '生成护盾', '生命比例': 20, '待接入': True})]),
]

# 与 remoteRef 的 k 顺序保持一致（不动别人的列序）。
REMOTE_KEYS = ['id', 'modify', 'desc', 'describe', 'name', 'icon', 'descinfo', 'armyTalent']


def esc(text):
    return str(text).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def json_attr(value):
    """表里 json 单元格：双引号必须转义，中文保持原样。"""
    return esc(json.dumps(value, ensure_ascii=False))


def sheet_path(zf):
    """按 workbook.xml 的 sheet 顺序 + rels 找到「修改器」对应的 worksheet。"""
    wb = zf.read('xl/workbook.xml').decode('utf-8')
    rels = zf.read('xl/_rels/workbook.xml.rels').decode('utf-8')
    rid = None
    for m in re.finditer(r'<sheet\b[^>]*/>', wb):
        tag = m.group(0)
        if f'name="{SHEET_NAME}"' in tag:
            rid = re.search(r'r:id="([^"]+)"', tag).group(1)
            break
    if not rid:
        raise SystemExit(f'workbook.xml 里找不到 sheet「{SHEET_NAME}」')
    for m in re.finditer(r'<Relationship\b[^>]*/>', rels):
        tag = m.group(0)
        if f'Id="{rid}"' in tag:
            target = re.search(r'Target="([^"]+)"', tag).group(1)
            return 'xl/' + target.lstrip('/').replace('xl/', '')
    raise SystemExit(f'rels 里找不到 {rid}')


def row_xml(row_no, modifier_id, name, desc, operations):
    cells = [
        f'<c r="A{row_no}" t="n"><v>{modifier_id}</v></c>',
        f'<c r="B{row_no}" t="inlineStr"><is><t>羁绊</t></is></c>',
        f'<c r="C{row_no}" t="inlineStr"><is><t>{esc(name)}</t></is></c>',
        f'<c r="E{row_no}" t="inlineStr"><is><t>羁绊</t></is></c>',
        f'<c r="F{row_no}" t="inlineStr"><is><t>{esc(desc)}</t></is></c>',
    ]
    # 表内每个修改器最多两组 (type, data)：H/I 第一组，J/K 第二组。
    for index, (op_type, op_data) in enumerate(operations[:2]):
        type_col, data_col = ('H', 'I') if index == 0 else ('J', 'K')
        cells.append(f'<c r="{type_col}{row_no}" t="inlineStr"><is><t>{esc(op_type)}</t></is></c>')
        cells.append(f'<c r="{data_col}{row_no}" t="inlineStr"><is><t>{json_attr(op_data)}</t></is></c>')
    if len(operations) > 2:
        raise SystemExit(f'{modifier_id} 的操作超过两组，表里没有第三组 modify 列')
    cells.append(f'<c r="L{row_no}" t="inlineStr"><is><t>{{}}</t></is></c>')
    return f'<row r="{row_no}" spans="1:12">{"".join(cells)}</row>'


def patch_xlsx():
    with zipfile.ZipFile(XLSX) as z:
        payload = {n: z.read(n) for n in z.namelist()}
        path = sheet_path(z)

    xml = payload[path].decode('utf-8')
    head, _, rest = xml.partition('<sheetData>')
    body, _, tail = rest.partition('</sheetData>')

    rows = re.findall(r'<row r="(\d+)".*?</row>', body, flags=re.S)
    #  幂等：先移除本脚本写过的行（按 A 列的 id 判断），再统一追加。
    kept = []
    kept_last = 0
    removed = 0
    for block in re.findall(r'<row r="\d+".*?</row>', body, flags=re.S):
        match = re.search(r'<c r="A\d+"[^>]*><v>(\d+)</v></c>', block)
        if match and ID_MIN <= int(match.group(1)) <= ID_MAX:
            removed += 1
            continue
        kept.append(block)
        kept_last = max(kept_last, int(re.match(r'<row r="(\d+)"', block).group(1)))

    #  基准是**保留行**的最大行号，不是删之前的：用后者会让每次重跑把行号往后顶 24 行。
    new_rows = [row_xml(kept_last + 1 + i, *row) for i, row in enumerate(ROWS)]
    new_xml = head + '<sheetData>' + ''.join(kept) + ''.join(new_rows) + '</sheetData>' + tail
    new_xml = re.sub(
        r'<dimension ref="A1:[A-Z]+\d+"/>',
        f'<dimension ref="A1:XFD{kept_last + len(ROWS)}"/>',
        new_xml,
    )
    payload[path] = new_xml.encode('utf-8')

    os.makedirs(os.path.dirname(BACKUP), exist_ok=True)
    if not os.path.exists(BACKUP):
        shutil.copyfile(XLSX, BACKUP)
    tmp_path = XLSX + '.tmp'
    with zipfile.ZipFile(tmp_path, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, blob in payload.items():
            z.writestr(name, blob)
    os.replace(tmp_path, XLSX)
    print(f'修改器 sheet 写入 {len(ROWS)} 行（替换旧行 {removed} 条，末行 {kept_last + len(ROWS)}）')


def sync_client_json():
    with open(CLIENT_JSON, encoding='utf-8') as f:
        rows = json.load(f)
    kept = [r for r in rows if not (isinstance(r.get('id'), (int, float)) and ID_MIN <= r['id'] <= ID_MAX)]
    for modifier_id, name, desc, operations in ROWS:
        kept.append({
            'id': modifier_id,
            'name': name,
            'icon': '',
            'desc': desc,
            'describe': {},
            'modify': [{'data': data, 'type': op_type} for op_type, data in operations],
        })
    with open(CLIENT_JSON, 'w', encoding='utf-8') as f:
        json.dump(kept, f, ensure_ascii=False, separators=(',', ':'))
    print(f'client json：{len(rows)} → {len(kept)} 行')


def sync_remote_json():
    with open(REMOTE_JSON, encoding='utf-8') as f:
        packed = json.load(f)
    keys = packed['k']
    if keys != REMOTE_KEYS:
        raise SystemExit(f'remoteRef 列序变了（{keys}），先核对 REMOTE_KEYS')
    values = [row for row in packed['v']
              if not (isinstance(row[0], (int, float)) and ID_MIN <= row[0] <= ID_MAX)]
    for modifier_id, name, desc, operations in ROWS:
        values.append([
            modifier_id,
            [{'data': data, 'type': op_type} for op_type, data in operations],
            desc,
            {},
            name,
            '',
            None,
            None,
        ])
    packed['v'] = values
    with open(REMOTE_JSON, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(packed, f, ensure_ascii=False, indent=0)
        f.write('\n')
    print(f'remoteRef：共 {len(values)} 行')


def main():
    patch_xlsx()
    sync_client_json()
    sync_remote_json()


if __name__ == '__main__':
    main()
