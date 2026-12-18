# -*- coding: utf-8 -*-
"""把 PVP技能配置里 roar 的死键 `roarAllyShieldRatio` 改成代码消费的 `roarShieldRatio`。

背景：`ZCSkillResolutionSystem.castRoar` 读的是 `roarShieldRatio`（以自身为圆心给友军上
`maxHp × ratio` 护盾，持续 `roarSeconds`）；表里写成 `roarAllyShieldRatio`，运行时取不到值，
"友军护盾"从未生效。`skill_param_schema.mjs --audit` 把它列为真死键，策划拍板改键。

规则（只改 skillParamJson 列 JSON 文本里的键名，其余字符一字不动）：
  · behaviorKey == 'roar' 且 skillParamJson 含 `roarAllyShieldRatio` → 改名为 `roarShieldRatio`
  · 同一条 JSON 已经同时含 `roarShieldRatio` → 报冲突退出（需策划定值）。

用法：
  python tools/config/patches/patch_roar_shield_key_excel.py            # dry-run：只列候选
  python tools/config/patches/patch_roar_shield_key_excel.py --apply    # 备份后写回 xlsx

手法沿用 sync_treant_excel 的 zip 级手术（整簿 openpyxl 另存会把 XFD 维度页按 16384 列重写）。
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import xlsx_read  # noqa: E402
from sync_treant_excel import ROOT, col_letter, find_row_by, read_zip_rows, set_cell, write_zip  # noqa: E402

PATH = os.path.join(ROOT, 'J-技能表.xlsx')
SHEET_INDEX = 8
MEMBER = 'xl/worksheets/sheet9.xml'   # PVP技能配置 → pvpSkillPlan.json
HEADER_ROW = 5
FIRST_DATA_ROW = 7
BACKUP_DIR = os.path.join(ROOT, '_backup')

BEHAVIOR = 'roar'
DEAD_KEY = 'roarAllyShieldRatio'
LIVE_KEY = 'roarShieldRatio'


def read_header(rows):
    for row_no, values in rows:
        if row_no == HEADER_ROW:
            return {name: index for index, name in enumerate(values)}
    raise SystemExit('找不到第 %d 行表头' % HEADER_ROW)


def cell(values, index):
    return values[index] if index < len(values) else ''


def rename_in_text(text):
    """只替换键名字面量，保留原文本顺序 / 空格 / 数值。返回 (新文本, 旧对象, 新对象)。"""
    new_text, count = re.subn(r'"%s"(\s*:)' % DEAD_KEY, '"%s"\\1' % LIVE_KEY, text)
    old = json.loads(text)
    new = json.loads(new_text)
    if count != 1 or LIVE_KEY in old or set(new) != (set(old) - {DEAD_KEY}) | {LIVE_KEY}:
        raise SystemExit('JSON 里 %s 出现 %d 次或已含 %s，需策划定值：%s' % (DEAD_KEY, count, LIVE_KEY, text))
    expected = dict(old)
    expected[LIVE_KEY] = expected.pop(DEAD_KEY)
    if new != expected:
        raise SystemExit('改名后对象与预期不一致：%r' % new_text)
    return new_text, old, new


def main():
    apply = '--apply' in sys.argv
    sheet_name, rows = xlsx_read.read_sheet(PATH, SHEET_INDEX)
    if rows[0][1][0] != 'pvpSkillPlan.json':
        raise SystemExit('sheet %d（%s）不是 pvpSkillPlan（A1=%r）' % (SHEET_INDEX, sheet_name, rows[0][1][0]))
    header = read_header(rows)
    for name in ('enabled', 'modifierId', 'unitId', 'skillChainId', 'skillName', 'skillLevel', 'behaviorKey', 'skillParamJson'):
        if name not in header:
            raise SystemExit('表头缺列：%s' % name)
    col_param = col_letter(header['skillParamJson'])

    plan = []
    for row_no, values in rows:
        if row_no < FIRST_DATA_ROW:
            continue
        text = cell(values, header['skillParamJson']).strip()
        if cell(values, header['behaviorKey']).strip() != BEHAVIOR or DEAD_KEY not in text:
            continue
        plan.append((row_no, values) + rename_in_text(text))

    print('[plan] sheet=PVP技能配置  skillParamJson 列=%s  %s → %s' % (col_param, DEAD_KEY, LIVE_KEY))
    print('[plan] 命中 %d 行' % len(plan))
    for row_no, values, new_text, old, new in plan:
        print('   行%-5d enabled=%s unit=%s chain=%s L%s %s  modifierId=%s' % (
            row_no, cell(values, header['enabled']), cell(values, header['unitId']), cell(values, header['skillChainId']),
            cell(values, header['skillLevel']), cell(values, header['skillName']), cell(values, header['modifierId'])))
        print('         %s=%s' % (LIVE_KEY, new[LIVE_KEY]))
        desc = next((v for v in values if isinstance(v, str) and '护盾' in v and not v.strip().startswith('{')), '')
        print('         设计案：%s' % desc.replace('\n', ' ')[:160])
    if not plan:
        print('[dry-run] 没有需要改的行')
        return
    if not apply:
        print('[dry-run] 未写入；加 --apply 执行')
        return

    xml = read_zip_rows(PATH, MEMBER)
    for row_no, values, new_text, old, new in plan:
        #  双保险：按 modifierId 在 B 列定位到的行号必须与读表行号一致，再写 skillParamJson 列。
        located = find_row_by(xml, 'B', cell(values, header['modifierId']))
        if located != row_no:
            raise SystemExit('行号对不上：读表 %d / xml 定位 %s（modifierId=%s）' % (
                row_no, located, cell(values, header['modifierId'])))
        xml = set_cell(xml, '%s%d' % (col_param, row_no), new_text)
    backup = write_zip(PATH, MEMBER, xml, BACKUP_DIR)

    _, verify = xlsx_read.read_sheet(PATH, SHEET_INDEX)
    for row_no, values, new_text, old, new in plan:
        got = next((cell(v, header['skillParamJson']) for n, v in verify if n == row_no), None)
        if json.loads(got) != new:
            raise SystemExit('回读不一致：行%d 表内 %r / 期望 %r' % (row_no, got, new_text))
    print('[ok] J-技能表.xlsx 改了 %d 个单元格（%s 列 / skillParamJson）' % (len(plan), col_param))
    print('备份：', backup, os.path.getsize(backup))


if __name__ == '__main__':
    main()
