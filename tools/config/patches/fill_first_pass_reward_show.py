# -*- coding: utf-8 -*-
"""「章节关卡首通奖励表」：按每关领地空格数抽取 `firstPassRewardShow`（图标名 JSON 数组）。

需求（2026-12-18）：
- 关卡在领地上的空格子数（该关站点中没有 `buildingId` 的格，按 `tools/map-editor/presets/territory/chapter_*.json` 统计）；
- E 列 `firstPassBuildingShow` 填了展示建筑 id 时，按格号升序先占用前面这些空格（一个格子一个建筑，
  见 `TerritoryStageReward.territoryStageDisplayCells`）；**剩余空格数**才抽首通奖励展示图标：
  1-1 不展示，10004 只展示 1 个（特例保留），其余空格每格放 1 个奖励：从该关 `firstPassReward` 中按权重随机抽取（`resId > 10000` 权重 50，`< 10000` 权重 10）；
  共抽「空格子数」次（有放回，格子多于奖励种类时允许重复）；
- 档位按 `number`：≤100 用 1 档、101~250 用 2 档、>250 用 3 档；
- 图标名按游戏内实际道具：
  · 银币(7) → `奖励_铜币_x档`（图标 `图标_铜币`）
  · 金币/幻灵玉(10) → `奖励_钻石_x档`（幻灵玉图标对应游戏内钻石）
  · 随机种族经验值(10012/10010) → `奖励_种族经验球_随机_x档`
  · 体力(9) → `奖励_体力_x档`
  · 经验值(3)/洗炼石(8)/天赋石(16014) → `奖励_经验值_x档`（无专属资源图标，走经验值兜底）
  · 装备/装备图纸/宝石(10011、140xx、10084、10085) → `公用_图标_紫宝箱01`（紫色宝箱＝随机装备池奖励）
  · 英雄碎片(18xxx) → `奖励_卡牌碎片_金色_x档`

写回方式：zip 级手术只替换 `章节关卡首通奖励表` 的 C 列数据格（inlineStr，不改 sharedStrings / 其余 sheet）。
默认 dry-run，`--apply` 才写回；幂等（同一种子重跑结果一致）。
"""
import json
import os
import random
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import xlsx_read

PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-关卡.xlsx'))
PRESET_DIR = os.path.join(PROJECT, 'tools', 'map-editor', 'presets', 'territory')
SHEET_NAME = '章节关卡首通奖励表'
DATA_FIRST, DATA_LAST = 7, 78  # 7~76=10001~10070 关卡，77~78=20001/20003 异步据点
# 异步据点不做首通奖励展示（`firstPassRewardShow` 固定 `[]`）。
NO_REWARD_SHOW_LEVELS = frozenset((20001, 20003))

CHEST_ICON = '公用_图标_紫宝箱01'
FAMILY_BY_RES = {
    7: '奖励_铜币',
    9: '奖励_体力',
    10: '奖励_钻石',
    3: '奖励_经验值',
    8: '奖励_经验值',
    16014: '奖励_经验值',
    10012: '奖励_种族经验球_随机',
    10010: '奖励_种族经验球_随机',
}


def tier_of(number):
    if number <= 100:
        return 1
    if number <= 250:
        return 2
    return 3


def icon_name_for(res_id, number):
    tier = tier_of(number)
    family = FAMILY_BY_RES.get(res_id)
    if family:
        return '%s_%d档' % (family, tier)
    if 18000 <= res_id < 19000:
        return '奖励_卡牌碎片_金色_%d档' % tier
    if res_id == 10011 or 14000 <= res_id < 15000 or res_id in (10084, 10085):
        return CHEST_ICON
    return '奖励_经验值_%d档' % tier


def weight_of(res_id):
    return 50 if res_id > 10000 else 10


def empty_cells_by_level():
    """从七章预设统计各关卡空格数（type ∈ stage/boss/asyncPvp 且 buildingId 为空）。"""
    counts = {}
    for chapter in range(1, 8):
        path = os.path.join(PRESET_DIR, 'chapter_%02d.json' % chapter)
        if not os.path.isfile(path):
            continue
        with open(path, 'r', encoding='utf-8') as handle:
            data = json.load(handle)
        for site in data.get('sites', []):
            if site.get('type') not in ('stage', 'boss', 'asyncPvp'):
                continue
            try:
                level_id = int(site.get('configId'))
            except (TypeError, ValueError):
                continue
            empty = not str(site.get('buildingId') or '').strip()
            counts.setdefault(level_id, 0)
            if empty:
                counts[level_id] += 1
    return counts


def pick_icons(level_id, rewards, slots):
    rng = random.Random(20261218 + level_id)
    pool = [(entry['resId'], entry['number'], weight_of(entry['resId'])) for entry in rewards]
    if not pool:
        return []
    weights = [item[2] for item in pool]
    icons = []
    for _ in range(slots):
        res_id, number, _weight = rng.choices(pool, weights=weights, k=1)[0]
        icons.append(icon_name_for(res_id, number))
    return icons


def sheet_member(path):
    with zipfile.ZipFile(path) as handle:
        wb = handle.read('xl/workbook.xml').decode('utf-8')
        rels = handle.read('xl/_rels/workbook.xml.rels').decode('utf-8')
        rid_to_target = {}
        for match in re.finditer(r'<Relationship\b([^>]*)/>', rels):
            attrs = match.group(1)
            rid = re.search(r'Id="([^"]+)"', attrs)
            target = re.search(r'Target="([^"]+)"', attrs)
            if rid and target:
                rid_to_target[rid.group(1)] = target.group(1).lstrip('/')
        for match in re.finditer(r'<sheet\b([^>]*)/>', wb):
            attrs = match.group(1)
            name = re.search(r'name="([^"]*)"', attrs)
            rid = re.search(r'r:id="([^"]+)"', attrs)
            if name and rid and name.group(1) == SHEET_NAME:
                target = rid_to_target[rid.group(1)]
                return target if target.startswith('xl/') else 'xl/' + target
    raise RuntimeError('找不到 sheet：%s' % SHEET_NAME)


def parse_building_show(raw):
    """E 列 `firstPassBuildingShow`：JSON 数组（或数组），只留正整数建筑 id（顺序与重复保留）。"""
    value = raw
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return []
        try:
            value = json.loads(text)
        except ValueError:
            return []
    if not isinstance(value, list):
        return []
    ids = []
    for entry in value:
        if isinstance(entry, bool):
            continue
        try:
            number = int(entry)
        except (TypeError, ValueError):
            continue
        if number > 0:
            ids.append(number)
    return ids


def sheet_index_by_name(path, name):
    for index, (sheet_name, _member) in enumerate(xlsx_read.list_sheets(path)):
        if sheet_name == name:
            return index
    raise RuntimeError('找不到 sheet：%s' % name)


def read_rows(path):
    """返回 {levelId: (rewards, buildings, row)}；按第 5 行表头寻找列（策划可能调整列序）。"""
    index = sheet_index_by_name(path, SHEET_NAME)
    _name, rows = xlsx_read.read_sheet(path, index)
    header = None
    out = {}

    def cell(values, name):
        if header is None:
            raise RuntimeError('缺少第 5 行表头')
        col = header.get(name)
        if col is None or col >= len(values):
            return ''
        return values[col]

    for row_no, values in rows:
        if row_no == 5:
            header = {name: col for col, name in enumerate(values) if name}
            continue
        if row_no < DATA_FIRST or row_no > DATA_LAST:
            continue
        level_id = int(cell(values, 'levelId'))
        raw_rewards = cell(values, 'firstPassReward')
        if isinstance(raw_rewards, str):
            rewards = json.loads(raw_rewards) if raw_rewards.strip() else []
        else:
            rewards = raw_rewards or []
        raw_buildings = cell(values, 'firstPassBuildingShow')
        out[level_id] = (rewards or [], parse_building_show(raw_buildings), row_no)
    return out


def esc(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def main():
    apply = '--apply' in sys.argv
    if not os.path.isfile(XLSX):
        sys.exit('找不到源表：%s' % XLSX)
    empty = empty_cells_by_level()
    rows = read_rows(XLSX)
    planned = {}
    for level_id, (rewards, buildings, row_no) in sorted(rows.items()):
        # 展示建筑按格号升序先占空格，一个格子一个；剩余格子才抽首通奖励展示图标。
        slots = max(0, empty.get(level_id, 0) - len(buildings))
        if level_id == 10001:
            slots = 0
        elif level_id == 10004:
            slots = min(1, slots)
        elif level_id in NO_REWARD_SHOW_LEVELS:
            # 异步据点（20001 / 20003）：策划定稿不做奖励展示，空格只留给展示建筑 / 留空。
            slots = 0
        icons = pick_icons(level_id, rewards, slots)
        planned[level_id] = (row_no, icons)
        print('%d row=%d slots=%d buildings=%s %s' % (
            level_id, row_no, slots, json.dumps(buildings), json.dumps(icons, ensure_ascii=False)))
    if not apply:
        print('dry-run：加 --apply 写回 %s' % XLSX)
        return

    member = sheet_member(XLSX)
    with zipfile.ZipFile(XLSX) as handle:
        items = [(info, handle.read(info.filename)) for info in handle.infolist()]
    sheet = None
    for info, data in items:
        if info.filename == member:
            sheet = data.decode('utf-8')
            break
    if sheet is None:
        sys.exit('sheet xml 缺失：%s' % member)

    backup = os.path.join(os.environ.get('TEMP', HERE), 'PVP-kaqia.bak-before-first-pass-show.xlsx')
    shutil.copy2(XLSX, backup)
    print('备份 → %s' % backup)

    for level_id, (row_no, icons) in planned.items():
        payload = esc(json.dumps(icons, ensure_ascii=False, separators=(',', ':')))
        row_match = re.search(r'<row r="%d"[^>]*>.*?</row>' % row_no, sheet, re.S)
        if not row_match:
            raise RuntimeError('第 %d 行不存在' % row_no)
        row_xml = row_match.group(0)
        # 取本行既有 C 格的样式（没有则沿用数据格样式 8）；整行可能已有重复 C 格（历史 append 写入），
        # 必须先清掉全部旧 C 格，只在 D 列前插回唯一的新格，否则 Excel/WPS 只认第一格（旧的空/示例值）。
        existing = re.search(r'<c r="C%d"(?:\s[^>]*)?(?:/>|>.*?</c>)' % row_no, row_xml, re.S)
        style = '8'
        if existing:
            style_match = re.search(r'\bs="(\d+)"', existing.group(0)[:existing.group(0).find('>') + 1])
            if style_match:
                style = style_match.group(1)
        cell = '<c r="C%d" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (row_no, style, payload)
        stripped = re.sub(r'<c r="C%d"(?:\s[^>]*)?(?:/>|>.*?</c>)' % row_no, '', row_xml, flags=re.S)
        anchor = re.search(r'<c r="[DE]%d"(?:\s[^>]*)?(?:/>|>.*?</c>)|</row>' % row_no, stripped, re.S)
        if not anchor:
            raise RuntimeError('第 %d 行缺少 D 列/结束标签' % row_no)
        new_row = stripped[:anchor.start()] + cell + stripped[anchor.start():]
        if len(re.findall(r'<c r="C%d"(?:\s|/|>)' % row_no, new_row)) != 1:
            raise RuntimeError('第 %d 行 C 列写回后不是唯一格' % row_no)
        sheet = sheet.replace(row_xml, new_row, 1)

    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            out.writestr(info, sheet.encode('utf-8') if info.filename == member else data)
    os.replace(tmp, XLSX)
    print('已写回 firstPassRewardShow（%d 行）' % len(planned))


if __name__ == '__main__':
    main()
