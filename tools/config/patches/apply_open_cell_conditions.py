# -*- coding: utf-8 -*-
"""【功能开启】条件迁移：battleLevel / territoryLevel / territoryLevelActivated
→ unlockCell（解锁格子）/ passCell（通过格子），参数改为（章节 id + 格子 id）。

需求（2026-12-21）：*「现在【功能开启】的battlevel 改成 解锁格子（unlockCell）和 通过格子（passCell），
不再使用通关和激活关卡的去做；功能开启表填写的解锁类型是解锁和通过字段，对应的条件参数分别为
章节名 和 格子id，开始修改，并同步相关的配置」*。

映射口径（与服务端位图 `CmdCityChapterCellInfoRspMsg.unlockCells / passCells` 对应）：
  - 旧「通关第 N 关」（battleLevel N）= 通过第 N 关所在章节格子 ⇒ `passCell(chapter, 该关节点代表格)`
  - 旧 territoryLevel(据点/巡逻宝箱通关)        ⇒ `passCell(chapter, 该节点代表格)`
  - 旧 territoryLevelActivated(激活地块)        ⇒ `unlockCell(chapter, 该关节点代表格)`
  - 空参数 `battleLevel` 字符串（visibleCondition 里的死写法，无参恒被跳过）⇒ 清空
节点代表格与客户端领地口径一致（`TerritoryNodeUI.territoryNodeStateCellByCell`）：
  stage / boss / asyncPvp 同 `configId` 组内取「唯一带 buildingId 的格」，没有则取组内首格；
  patrolChest 取组内带 `patrolId` 的锚点格。

同步四层：源表 xlsx（sheet1 功能开启 + sheet2 类型参考）、
`doc/塔防数据配置/json/client/open.json`、`assets/remoteRef/open.json`（死文件，排障口径）、
`assets/remoteRef/refSmallAll.json` 的 `open` 块（运行时真源）。

幂等：全部已是目标值 ⇒ 全部 `[skip]`。

用法： python tools/config/patches/apply_open_cell_conditions.py
"""
import io
import json
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
POW = os.path.abspath(os.path.join(PROJECT, '..'))
XLSX = os.path.join(POW, 'doc', '塔防数据配置', 'G-功能开启.xlsx')
CLIENT_OPEN = os.path.join(POW, 'doc', '塔防数据配置', 'json', 'client', 'open.json')
REMOTE_OPEN = os.path.join(PROJECT, 'assets', 'remoteRef', 'open.json')
SMALL_ALL = os.path.join(PROJECT, 'assets', 'remoteRef', 'refSmallAll.json')
LEVEL_INFO = os.path.join(PROJECT, 'assets', 'remoteRef', 'levelInfo.json')
MONSTER_BOX = os.path.join(PROJECT, 'assets', 'remoteRef', 'monsterBox.json')
MAPS_DIR = os.path.join(PROJECT, 'assets', 'resources', 'config', 'territory-maps')
BACKUP = os.path.join(PROJECT, 'tmp', 'backup_open_cell_conditions')

OLD_TYPES = ('battleLevel', 'territoryLevel', 'territoryLevelActivated')
LEVEL_ID_BASE = 10000


def backup(path):
    os.makedirs(BACKUP, exist_ok=True)
    target = os.path.join(BACKUP, os.path.basename(path))
    if not os.path.exists(target):
        shutil.copy2(path, target)


# ---------------- 关卡 / 格子映射 ----------------
class CellMapping:
    def __init__(self):
        raw = json.load(io.open(LEVEL_INFO, encoding='utf-8'))
        self.stage_of = {}
        keys = raw['k']
        i_id, i_ch, i_st = keys.index('levelId'), keys.index('levelChapter'), keys.index('chapterStage')
        for row in raw['v']:
            self.stage_of[int(row[i_id])] = (int(row[i_ch]), int(row[i_st]))
        self.anchor_by_node = {}
        self.node_chapter = {}
        for chapter in range(1, 8):
            path = os.path.join(MAPS_DIR, 'chapter_%02d.json' % chapter)
            data = json.load(io.open(path, encoding='utf-8'))
            groups = {}
            for site in data['sites']:
                if site.get('type') not in ('stage', 'boss', 'asyncPvp'):
                    continue
                cfg = str(site.get('configId', '')).strip()
                if not cfg:
                    continue
                groups.setdefault(cfg, []).append(site)
            for cfg, members in groups.items():
                carriers = [m['cellId'] for m in members if str(m.get('buildingId') or '').strip()]
                anchor = carriers[0] if len(carriers) == 1 else (min(carriers) if carriers else members[0]['cellId'])
                self.anchor_by_node[cfg] = anchor
                self.node_chapter.setdefault(cfg, set()).add(chapter)

        box = json.load(io.open(MONSTER_BOX, encoding='utf-8'))
        bk = box['k']
        i_bid, i_lv = bk.index('monsterBoxId'), bk.index('monsterBoxLevel')
        self.box_battle_by_level = {}
        for row in box['v']:
            lv = int(row[i_lv])
            if lv >= 60000:
                self.box_battle_by_level.setdefault(lv, int(row[i_bid]))
        self.patrol_anchors = {}
        for chapter in range(1, 8):
            path = os.path.join(MAPS_DIR, 'chapter_%02d.json' % chapter)
            data = json.load(io.open(path, encoding='utf-8'))
            by_battle = {}
            for site in data['sites']:
                if site.get('type') != 'patrolChest' or site.get('battleId') is None:
                    continue
                by_battle.setdefault(int(site['battleId']), []).append(site)
            for battle_id, members in by_battle.items():
                anchored = [m['cellId'] for m in members if m.get('patrolId')]
                self.patrol_anchors[(chapter, battle_id)] = min(anchored) if anchored else min(
                    m['cellId'] for m in members)

    def cell_of_level_id(self, level_id):
        pos = self.stage_of.get(int(level_id))
        if pos:
            chapter = pos[0]
            cfg = str(int(level_id))
            if cfg in self.anchor_by_node:
                return chapter, self.anchor_by_node[cfg]
        chapters = self.node_chapter.get(str(int(level_id)))
        if chapters and len(chapters) == 1:
            return next(iter(chapters)), self.anchor_by_node[str(int(level_id))]
        raise SystemExit('无法把关卡 id %s 映射到章节格子' % level_id)

    def cell_of_battle_level(self, level):
        return self.cell_of_level_id(LEVEL_ID_BASE + int(level))

    def cell_of_territory(self, res_id):
        res_id = int(res_id)
        if res_id >= 60000:
            battle_id = self.box_battle_by_level.get(res_id)
            if battle_id is None:
                raise SystemExit('monsterBox 里找不到巡逻关 %s 对应的宝箱组' % res_id)
            for chapter in range(1, 8):
                key = (chapter, battle_id)
                if key in self.patrol_anchors:
                    return chapter, self.patrol_anchors[key]
            raise SystemExit('地图里找不到宝箱组 %s 的巡逻宝箱格' % res_id)
        return self.cell_of_level_id(res_id)

    def convert(self, condition):
        if not isinstance(condition, dict):
            return condition, False
        old_type = condition.get('type')
        if old_type not in OLD_TYPES:
            return condition, False
        param = condition.get('param') or {}
        res_id = param.get('resId')
        if res_id is None:
            raise SystemExit('旧条件 %s 缺 resId，无法迁移：%s' % (old_type, condition))
        if old_type == 'battleLevel':
            chapter, cell_id = self.cell_of_battle_level(res_id)
            new_type = 'passCell'
        else:
            chapter, cell_id = self.cell_of_territory(res_id)
            new_type = 'unlockCell' if old_type == 'territoryLevelActivated' else 'passCell'
        converted = dict(condition)
        converted['type'] = new_type
        converted['param'] = {'chapter': chapter, 'cellId': cell_id}
        return converted, True


# ---------------- xlsx ----------------
ROW_RE = re.compile(r'<row\b[^>]*\br="(\d+)"[^>]*>.*?</row>', re.S)
CELL_RE = re.compile(r'<c\b[^>]*\br="([A-Z]+)(\d+)"[^>]*(?:/>|>.*?</c>)', re.S)


def xml_escape(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def cell_value(cell_xml):
    texts = re.findall(r'<t[^>]*>(.*?)</t>', cell_xml, re.S)
    if texts:
        return ''.join(texts).replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&')
    vm = re.search(r'<v>(.*?)</v>', cell_xml, re.S)
    return vm.group(1) if vm else ''


def parse_row_cells(row_xml):
    cells = {}
    for m in re.finditer(r'<c\b[^>]*\br="([A-Z]+)(\d+)"[^>]*?(?:/>|>.*?</c>)', row_xml, re.S):
        cells[m.group(1)] = m.group(0)
    return cells


def find_rows_by_ref(sheet_xml):
    out = {}
    for m in ROW_RE.finditer(sheet_xml):
        row_no = int(m.group(1))
        row_xml = m.group(0)
        cells = parse_row_cells(row_xml)
        a = cells.get('A')
        if a is None:
            continue
        val = cell_value(a)
        try:
            ref_id = int(float(val))
        except ValueError:
            continue
        out[ref_id] = (row_no, m.span(), cells)
    return out


def make_inline_cell(ref, style_attr, value):
    space = ' xml:space="preserve"' if value != value.strip() else ''
    return '<c r="%s"%s t="inlineStr"><is><t%s>%s</t></is></c>' % (
        ref, style_attr, space, xml_escape(value))


def make_empty_cell(ref, style_attr):
    return '<c r="%s"%s t="n" />' % (ref, style_attr)


def set_cell(sheet_xml, row_no, row_cells, col, value):
    ref = '%s%d' % (col, row_no)
    old = row_cells.get(col)
    attrs = ''
    if old is not None:
        m = re.search(r'\bs="(\d+)"', old)
        if m:
            attrs = ' s="%s"' % m.group(1)
        new = make_empty_cell(ref, attrs) if value is None else make_inline_cell(ref, attrs, value)
        if old == new:
            return sheet_xml, False
        sheet_xml = sheet_xml.replace(old, new, 1)
        row_cells[col] = new
        return sheet_xml, True
    if value is None:
        return sheet_xml, False
    new = make_inline_cell(ref, attrs, value)
    # 缺格时插到该行末尾（不破坏已有属性）
    row_match = ROW_RE.search(sheet_xml)
    raise SystemExit('xlsx 里 %s 格不存在，拒绝盲插' % ref)


def patch_xlsx(mapping):
    raw_bytes = io.open(XLSX, 'rb').read()
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        sheet1 = zf.read('xl/worksheets/sheet1.xml').decode('utf-8')
        sheet2 = zf.read('xl/worksheets/sheet2.xml').decode('utf-8')

    rows = find_rows_by_ref(sheet1)
    changed = False
    for ref_id in sorted(rows):
        rows = find_rows_by_ref(sheet1)
        row_no, span, cells = rows[ref_id]

        def text(col):
            cell = cells.get(col)
            return cell_value(cell) if cell else ''

        updates = {}
        for tcol, pcol in (('I', 'J'), ('N', 'O'), ('P', 'Q')):
            old_type = text(tcol).strip()
            if old_type not in OLD_TYPES:
                continue
            param_text = text(pcol).strip()
            if not param_text:
                if old_type != 'battleLevel':
                    raise SystemExit('refId=%s 的 %s/%s 条件缺参数' % (ref_id, tcol, pcol))
                updates[tcol] = None
                continue
            param = json.loads(param_text)
            converted, ok = mapping.convert({'type': old_type, 'param': param})
            if not ok:
                continue
            updates[tcol] = converted['type']
            updates[pcol] = json.dumps(converted['param'], ensure_ascii=False, separators=(',', ':'))

        old_type = text('R').strip()
        if old_type in OLD_TYPES:
            param_text = text('S').strip()
            if not param_text:
                raise SystemExit('refId=%s 的 condition 缺参数' % ref_id)
            converted, ok = mapping.convert({'type': old_type, 'param': json.loads(param_text)})
            if ok:
                updates['R'] = converted['type']
                updates['S'] = json.dumps(converted['param'], ensure_ascii=False, separators=(',', ':'))

        if not updates:
            continue
        # 行内单元格文本会变化：每次重算 span 后替换行
        row_match = ROW_RE.search(sheet1, span[0])
        row_xml = row_match.group(0)
        row_cells = parse_row_cells(row_xml)
        for col, value in updates.items():
            row_xml, did = set_cell(row_xml, row_no, row_cells, col, value)
            changed = changed or did
        if row_xml != row_match.group(0):
            sheet1 = sheet1[:row_match.start()] + row_xml + sheet1[row_match.end():]
            # 后续 span 偏移：重新解析即可
            rows = find_rows_by_ref(sheet1)

    # sheet2 类型参考：补 unlockCell / passCell 两行
    if '<t>unlockCell</t>' not in sheet2:
        extra = (
            '<row r="5"><c r="A5" s="0" t="inlineStr"><is><t>unlockCell</t></is></c>'
            '<c r="B5" s="0" t="inlineStr"><is><t>{"chapter":1,"cellId":93}</t></is></c>'
            '<c r="C5" s="0" t="inlineStr"><is><t>解锁章节格子：chapter=章节id，cellId=格子id（对应 unlockCells 位图，'
            '解锁后即可用）</t></is></c></row>'
            '<row r="6"><c r="A6" s="0" t="inlineStr"><is><t>passCell</t></is></c>'
            '<c r="B6" s="0" t="inlineStr"><is><t>{"chapter":1,"cellId":270}</t></is></c>'
            '<c r="C6" s="0" t="inlineStr"><is><t>通过章节格子：chapter=章节id，cellId=格子id（对应 passCells 位图，'
            '通关后可用）</t></is></c></row>'
        )
        sheet2 = sheet2.replace('</sheetData>', extra + '</sheetData>', 1)
        sheet2 = sheet2.replace('<dimension ref="A1:C4" />', '<dimension ref="A1:C6" />', 1)
        changed = True

    # 校验：sheet1 不再残留旧类型
    for ref_id, (row_no, _span, cells) in find_rows_by_ref(sheet1).items():
        for col in ('I', 'N', 'P', 'R'):
            cell = cells.get(col)
            val = cell_value(cell).strip() if cell else ''
            if val in OLD_TYPES:
                raise SystemExit('xlsx 校验失败：refId=%s 的 %s 列仍是 %s' % (ref_id, col, val))

    if not changed:
        print('[skip] xlsx 已是目标值')
        return

    backup(XLSX)
    tmp_path = XLSX + '.tmp'
    with zipfile.ZipFile(tmp_path, 'w') as out:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zin:
            for info in zin.infolist():
                if info.filename == 'xl/worksheets/sheet1.xml':
                    out.writestr(info, sheet1.encode('utf-8'))
                elif info.filename == 'xl/worksheets/sheet2.xml':
                    out.writestr(info, sheet2.encode('utf-8'))
                else:
                    out.writestr(info, zin.read(info.filename))
    shutil.move(tmp_path, XLSX)
    print('[ok] G-功能开启.xlsx（功能开启 + 类型参考）已同步')


# ---------------- open.json（doc 中间产物 / 仓库死文件） ----------------
def transform_visible(conditions, mapping):
    if not isinstance(conditions, list):
        return conditions, False
    out = []
    changed = False
    for cond in conditions:
        if isinstance(cond, str) and cond.strip() in OLD_TYPES:
            changed = True
            continue
        converted, did = mapping.convert(cond)
        changed = changed or did
        out.append(converted)
    return out, changed


def transform_conditions(conditions, mapping):
    if not isinstance(conditions, list):
        return conditions, False
    out = []
    changed = False
    for cond in conditions:
        converted, did = mapping.convert(cond)
        changed = changed or did
        out.append(converted)
    return out, changed


NUMBERED_LINE_RE = re.compile(r'^(\[?)(.*?)(,?\]?)$')


def patch_open_lines(path, mapping, label):
    raw = io.open(path, encoding='utf-8', newline='').read()
    lines = raw.split('\n')
    changed = False
    out_lines = []
    for line in lines:
        if not line.strip():
            out_lines.append(line)
            continue
        prefix = '[' if line.startswith('[') else ''
        suffix = ''
        body = line
        if prefix:
            body = body[1:]
        if body.endswith(']'):
            suffix = ']'
            body = body[:-1]
        elif body.endswith(','):
            suffix = ','
            body = body[:-1]
        if not body.startswith('{'):
            out_lines.append(line)
            continue
        try:
            row = json.loads(body)
        except ValueError:
            out_lines.append(line)
            continue
        row_changed = False
        if 'visibleCondition' in row:
            new_vis, did = transform_visible(row['visibleCondition'], mapping)
            row_changed = row_changed or did
            row['visibleCondition'] = new_vis
        if 'condition' in row:
            new_cond, did = transform_conditions(row['condition'], mapping)
            row_changed = row_changed or did
            row['condition'] = new_cond
        if row_changed:
            changed = True
            body = json.dumps(row, ensure_ascii=False, separators=(',', ':'))
        out_lines.append(prefix + body + suffix)
    text = '\n'.join(out_lines)
    if not changed:
        print('[skip] %s 已是目标值' % label)
        return
    backup(path)
    io.open(path, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] %s 条件已同步' % label)


# ---------------- refSmallAll.json ----------------
def transform_small_row(row, keys, mapping):
    changed = False
    for key in ('visibleCondition', 'condition'):
        if key not in keys:
            continue
        idx = keys.index(key)
        val = row[idx]
        new_val, did = (transform_visible(val, mapping) if key == 'visibleCondition'
                        else transform_conditions(val, mapping))
        if did:
            row[idx] = new_val
            changed = True
    return changed


def patch_small_all(mapping):
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    data = json.loads(raw)
    block = data.get('open')
    if not block or 'k' not in block or 'v' not in block:
        raise SystemExit('refSmallAll.json 里没有 open 块')
    keys = block['k']
    changed = False
    for row in block['v']:
        if transform_small_row(row, keys, mapping):
            changed = True
    if not changed:
        print('[skip] refSmallAll.json open 块已是目标值')
        return
    text = json.dumps(data, ensure_ascii=False, indent=0, separators=(',', ':'))
    if json.dumps(json.loads(text), ensure_ascii=False, indent=0, separators=(',', ':')) != text:
        raise SystemExit('refSmallAll.json 往返不自洽，停止写盘')
    backup(SMALL_ALL)
    io.open(SMALL_ALL, 'w', encoding='utf-8', newline='').write(text)
    print('[ok] refSmallAll.json open 块（%d 字符 → %d 字符）' % (len(raw), len(text)))


def verify(mapping):
    raw = io.open(SMALL_ALL, encoding='utf-8', newline='').read()
    block = json.loads(raw)['open']
    keys = block['k']
    i_vis, i_cond = keys.index('visibleCondition'), keys.index('condition')
    for row in block['v']:
        for cond in (row[i_vis] or []) + (row[i_cond] or []):
            if isinstance(cond, dict) and cond.get('type') in OLD_TYPES:
                raise SystemExit('refSmallAll 校验失败：仍有旧条件 %s' % cond)
    for path in (CLIENT_OPEN, REMOTE_OPEN):
        for line in io.open(path, encoding='utf-8').read().split('\n'):
            if not line.strip():
                continue
            body = line.lstrip('[').rstrip(']').rstrip(',')
            row = json.loads(body)
            for key in ('visibleCondition', 'condition'):
                for cond in row.get(key) or []:
                    if isinstance(cond, str) and cond.strip() in OLD_TYPES:
                        raise SystemExit('%s 校验失败：refId=%s 仍有裸字符串 %s' % (path, row.get('refId'), cond))
                    if isinstance(cond, dict) and cond.get('type') in OLD_TYPES:
                        raise SystemExit('%s 校验失败：refId=%s 仍有旧条件 %s' % (path, row.get('refId'), cond))
    print('[verify] 运行时/仓库 open 数据均无旧条件残留')


def main():
    mapping = CellMapping()
    patch_xlsx(mapping)
    patch_open_lines(CLIENT_OPEN, mapping, 'doc json/client/open.json')
    patch_open_lines(REMOTE_OPEN, mapping, 'assets/remoteRef/open.json')
    patch_small_all(mapping)
    verify(mapping)


if __name__ == '__main__':
    main()
