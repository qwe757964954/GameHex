# -*- coding: utf-8 -*-
"""PVP-克制羁绊.xlsx / 羁绊 sheet：8 条羁绊 × 3 档（2026-12-11）。

需求：按参考游戏「冒险法则」的 8 个羁绊（人类/刺客/法师/射手/精灵/兽人/亡灵/战士）
搬属性，映射到本作 4 职业 + 4 阵营，每条 3 档。

  人类 → 蘑菇(camp 2)      刺客 → 战士(attack 2)   精灵 → 花果(camp 1)
  兽人 → 盆栽(camp 3)      战士 → 坦克(attack 4)   亡灵 → 僵尸(camp 4)
  射手 → 射手(attack 1)    法师 → 法师(attack 3)

本表只配「什么时候生效」：标签、门槛、面板文案，以及一个 **修改器 id**
（`modifierId` 列）。效果本体写在「J-技能表 / 修改器」sheet，
由 `apply_bond_modifiers.py` 落表（号段 27000101~27000803）。

一行一档：同 `id` 多行 = 同一羁绊的多档，门槛递增、逐档累加生效。
同档的多条效果压在**同一个修改器**的 `modify` 数组里，不再拆行
（旧版拆行会让面板只剩首行文案）。

只改 sheet2.xml 的数据行，保留前 6 行表头与列宽；文本走 inlineStr。
"""

import os
import re
import shutil
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-克制羁绊.xlsx'))
SHEET = 'xl/worksheets/sheet2.xml'
BACKUP = os.path.abspath(os.path.join(PROJECT, 'tmp', 'PVP-克制羁绊.bak-before-bond-tiers.xlsx'))

# 表头 6 行依次是：标题 / 列标记 / 中文列名 / 说明 / 字段名 / 类型。
# H 列换口径（效果不再自建枚举，改为引用修改器 id），原 I 列（效果数值）整列删除。
HEADER_CELLS = {
    'H3': '修改器ID',
    'H4': '修改器 id：效果写在「J-技能表 / 修改器」sheet，本表只配什么时候生效',
    'H5': 'modifierId',
    'H6': 'int',
}

# (id, name, condition, threshold, effect, trait, target, modifierId)
ROWS = [
    (1, '花果同心', '阵营标签=花果', 3, '出战3个：花果单位射程+18%', 'camp', 1, 27000101),
    (1, '花果同心', '阵营标签=花果', 5, '出战5个：花果单位闪避+15%', 'camp', 1, 27000102),
    (1, '花果同心', '阵营标签=花果', 7, '出战7个：花果单位每存活8秒，攻击速度+8%，最高+40%', 'camp', 1, 27000103),
    (2, '蘑菇军团', '阵营标签=蘑菇', 3, '出战3个：蘑菇兵营被攻击时，召唤1个菇八戒防守，每座兵营12秒冷却', 'camp', 2, 27000201),
    (2, '蘑菇军团', '阵营标签=蘑菇', 5, '出战5个：蘑菇兵营1格范围内，单位受到的伤害-18%', 'camp', 2, 27000202),
    (2, '蘑菇军团', '阵营标签=蘑菇', 7, '出战7个：蘑菇兵营每完成2次生产，额外获得1金币', 'camp', 2, 27000203),
    (3, '盆栽堡垒', '阵营标签=盆栽', 3, '出战3个：盆栽单位攻击+14%，移动速度+10%', 'camp', 3, 27000301),
    (3, '盆栽堡垒', '阵营标签=盆栽', 5, '出战5个：盆栽单位最大生命+12%，对建筑、城墙伤害+40%', 'camp', 3, 27000302),
    (3, '盆栽堡垒', '阵营标签=盆栽', 7, '出战7个：盆栽单位血量越低，暴击率越高，最高+12%', 'camp', 3, 27000303),
    (4, '僵尸狂潮', '阵营标签=僵尸', 3, '出战3个：僵尸兵营生产速度+14%', 'camp', 4, 27000401),
    (4, '僵尸狂潮', '阵营标签=僵尸', 5, '出战5个：僵尸兵营每完成5次生产，额外生产1次', 'camp', 4, 27000402),
    (4, '僵尸狂潮', '阵营标签=僵尸', 7, '出战7个：非召唤僵尸单位首次死亡后，以25%最大生命复活，并获得0.5秒无敌', 'camp', 4, 27000403),
    (5, '破阵先锋', '攻击标签=战士', 2, '出战2个：战士移动速度+20%', 'attack', 2, 27000501),
    (5, '破阵先锋', '攻击标签=战士', 4, '出战4个：战士攻击生命值低于50%的目标时，伤害+35%', 'attack', 2, 27000502),
    (5, '破阵先锋', '攻击标签=战士', 6, '出战6个：战士击杀目标后，攻击力+30%，移动速度+50%，持续4秒', 'attack', 2, 27000503),
    (6, '穿云箭雨', '攻击标签=射手', 2, '出战2个：射手射程+12%', 'attack', 1, 27000601),
    (6, '穿云箭雨', '攻击标签=射手', 4, '出战4个：射手攻击速度+20%', 'attack', 1, 27000602),
    (6, '穿云箭雨', '攻击标签=射手', 6, '出战6个：射手每第4次普攻触发1次额外普攻', 'attack', 1, 27000603),
    (7, '星辉法阵', '攻击标签=法师', 2, '出战2个：法师普通攻击伤害+10%', 'attack', 3, 27000701),
    (7, '星辉法阵', '攻击标签=法师', 4, '出战4个：法师技能伤害+15%', 'attack', 3, 27000702),
    (7, '星辉法阵', '攻击标签=法师', 6, '出战6个：法师伤害技能范围+20%', 'attack', 3, 27000703),
    (8, '铜墙铁壁', '攻击标签=坦克', 2, '出战2个：坦克生命+12%', 'attack', 4, 27000801),
    (8, '铜墙铁壁', '攻击标签=坦克', 4, '出战4个：坦克受到伤害-12%', 'attack', 4, 27000802),
    (8, '铜墙铁壁', '攻击标签=坦克', 6, '出战6个：坦克生成时获得最大生命20%的护盾', 'attack', 4, 27000803),
]


def esc(text):
    return str(text).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def num_row(row, values):
    """数值列（A/D/H 与 target 为数字时）与文本列混排，按原表口径：int 走 t="n"，文本走 inlineStr。"""
    cells = []
    for col, value in zip('ABCDEFGH', values):
        if isinstance(value, (int, float)):
            cells.append(f'<c r="{col}{row}" t="n"><v>{value}</v></c>')
        else:
            cells.append(f'<c r="{col}{row}" t="inlineStr"><is><t>{esc(value)}</t></is></c>')
    return f'<row r="{row}">{"".join(cells)}</row>'


def main():
    with zipfile.ZipFile(XLSX) as z:
        xml = z.read(SHEET).decode('utf-8')
        payload = {name: z.read(name) for name in z.namelist()}

    os.makedirs(os.path.dirname(BACKUP), exist_ok=True)
    if not os.path.exists(BACKUP):
        shutil.copyfile(XLSX, BACKUP)

    head, _, rest = xml.partition('<sheetData>')
    body, _, tail = rest.partition('</sheetData>')
    # 前 6 行（标题 / 列标记 / 表头 / 说明 / 字段名 / 类型）原样保留。
    keep = re.findall(r'<row r="[1-6]".*?</row>', body, flags=re.S)
    if len(keep) != 6:
        raise SystemExit(f'表头行数异常（{len(keep)}），表结构已变，先核对脚本')

    # 表头口径跟着数据列一起改：H 列换成 modifierId，原来的 I 列（效果数值）不再下发。
    header = ''.join(keep)
    for cell, text in HEADER_CELLS.items():
        header = re.sub(
            rf'<c r="{cell}"[^>]*?/>|<c r="{cell}"[^>]*>.*?</c>',
            f'<c r="{cell}" t="inlineStr"><is><t>{esc(text)}</t></is></c>',
            header,
            count=1,
            flags=re.S,
        )
    header = re.sub(r'<c r="I[2-6]"[^>]*?/>|<c r="I[2-6]"[^>]*>.*?</c>', '', header, flags=re.S)

    header_part = head + '<sheetData>' + header
    data = ''.join(num_row(7 + index, row) for index, row in enumerate(ROWS))
    last = 6 + len(ROWS)
    new_xml = header_part + data + '</sheetData>' + tail
    new_xml = re.sub(r'<dimension ref="A1:I\d+"\s*/>', f'<dimension ref="A1:H{last}"/>', new_xml)

    payload[SHEET] = new_xml.encode('utf-8')
    tmp_path = XLSX + '.tmp'
    with zipfile.ZipFile(tmp_path, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, blob in payload.items():
            z.writestr(name, blob)
    os.replace(tmp_path, XLSX)
    print(f'写入 {len(ROWS)} 行；备份 {BACKUP}')


if __name__ == '__main__':
    main()
