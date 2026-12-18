# -*- coding: utf-8 -*-
"""给副轨扇形 / 低血护体登记独立 behaviorKey（`secondary_fan` / `low_hp_guard`）。

背景：这两类技能此前在 `J-技能表.xlsx` / `PVP技能配置`（pvpSkillPlan）里挂在 `skill_params`
行上，触发系统只能靠参数键前缀（`secondary*` / `lowHp*`）反推车道。本轮把它们改成独立
behaviorKey，触发系统按 behaviorKey 分发（见 ZCSkillBehaviors / ZCSkillTriggerSystem.BEHAVIOR_LANES）。

规则（只改第 13 列 behaviorKey，其余列一字不动）：
  · behaviorKey == 'skill_params' 且 skillParamJson 含 `secondary*` 键  → `secondary_fan`
  · behaviorKey == 'skill_params' 且 skillParamJson 含 `lowHp*` 键       → `low_hp_guard`
  · 同一行两类键都有 → 报冲突并退出（一行只能登记一个 behaviorKey，需策划拆行）。

用法：
  python tools/config/patches/patch_secondary_fan_low_hp_guard_excel.py            # dry-run：只列候选
  python tools/config/patches/patch_secondary_fan_low_hp_guard_excel.py --apply    # 备份后写回 xlsx

手法沿用 sync_treant_excel 的 zip 级手术（整簿 openpyxl 另存会把 XFD 维度页按 16384 列重写）。
"""
import json
import os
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

SOURCE_KEY = 'skill_params'
TARGETS = {
    'secondary': 'secondary_fan',
    'lowHp': 'low_hp_guard',
}


def read_header(rows):
    for row_no, values in rows:
        if row_no == HEADER_ROW:
            return {name: index for index, name in enumerate(values)}
    raise SystemExit('找不到第 %d 行表头' % HEADER_ROW)


def cell(values, index):
    return values[index] if index < len(values) else ''


def classify(param_json):
    """返回 (命中前缀列表)。空 JSON / 非 JSON 当作没有命中。"""
    text = (param_json or '').strip()
    if not text:
        return []
    try:
        keys = json.loads(text).keys()
    except ValueError:
        return []
    return [prefix for prefix in TARGETS if any(key.startswith(prefix) for key in keys)]


def main():
    apply = '--apply' in sys.argv
    sheet_name, rows = xlsx_read.read_sheet(PATH, SHEET_INDEX)
    if rows[0][1][0] != 'pvpSkillPlan.json':
        raise SystemExit('sheet %d（%s）不是 pvpSkillPlan（A1=%r）' % (SHEET_INDEX, sheet_name, rows[0][1][0]))
    header = read_header(rows)
    for name in ('enabled', 'modifierId', 'unitId', 'skillChainId', 'skillName', 'skillLevel', 'behaviorKey', 'skillParamJson'):
        if name not in header:
            raise SystemExit('表头缺列：%s' % name)
    col_behavior = col_letter(header['behaviorKey'])
    col_param = header['skillParamJson']

    plan = []
    conflicts = []
    for row_no, values in rows:
        if row_no < FIRST_DATA_ROW:
            continue
        if cell(values, header['behaviorKey']).strip() != SOURCE_KEY:
            continue
        hits = classify(cell(values, col_param))
        if not hits:
            continue
        if len(hits) > 1:
            conflicts.append((row_no, values))
            continue
        plan.append((row_no, TARGETS[hits[0]], values))

    print('[plan] sheet=PVP技能配置  behaviorKey 列=%s  skillParamJson 列=%s' % (col_behavior, col_letter(col_param)))
    print('[plan] 将把 %d 行 behaviorKey: %s → 独立键' % (len(plan), SOURCE_KEY))
    for row_no, key, values in plan:
        print('   行%-5d %-10s unit=%s chain=%s L%s %s  modifierId=%s' % (
            row_no, key, cell(values, header['unitId']), cell(values, header['skillChainId']),
            cell(values, header['skillLevel']), cell(values, header['skillName']), cell(values, header['modifierId'])))
    if conflicts:
        print('[conflict] 以下行同时含两类键，需策划拆行后再登记：')
        for row_no, values in conflicts:
            print('   行%-5d unit=%s chain=%s L%s  %s' % (
                row_no, cell(values, header['unitId']), cell(values, header['skillChainId']),
                cell(values, header['skillLevel']), cell(values, col_param)[:120]))
        raise SystemExit('存在冲突行，未写入')
    if not apply:
        print('[dry-run] 未写入；加 --apply 执行')
        return

    xml = read_zip_rows(PATH, MEMBER)
    changed = 0
    for row_no, key, values in plan:
        #  双保险：按 modifierId 在 B 列定位到的行号必须与读表行号一致，再写 M 列。
        located = find_row_by(xml, 'B', cell(values, header['modifierId']))
        if located != row_no:
            raise SystemExit('行号对不上：读表 %d / xml 定位 %s（modifierId=%s）' % (
                row_no, located, cell(values, header['modifierId'])))
        xml = set_cell(xml, '%s%d' % (col_behavior, row_no), key)
        changed += 1
    backup = write_zip(PATH, MEMBER, xml, BACKUP_DIR)

    _, verify = xlsx_read.read_sheet(PATH, SHEET_INDEX)
    header2 = read_header(verify)
    for row_no, key, values in plan:
        got = next((cell(v, header2['behaviorKey']) for n, v in verify if n == row_no), None)
        if got != key:
            raise SystemExit('回读不一致：行%d 表内 %r / 期望 %r' % (row_no, got, key))
    print('[ok] J-技能表.xlsx 改了 %d 个单元格（%s 列 / behaviorKey）' % (changed, col_behavior))
    print('备份：', backup, os.path.getsize(backup))


if __name__ == '__main__':
    main()
