# -*- coding: utf-8 -*-
"""给《DM-建筑配置.xlsx》新增 P 列 `baseBuildVisualScale`（建筑图标视觉缩放）。

背景（2026-12-22 用户口径）：
  主城占 3 格，但图标只按单格宽度绘制，看起来偏小。用户要「建筑大小放大 1.5 倍、
  尽量填满格子」，且明确「仅主城 1.5 倍、其余默认 1」。
  `baseBuildSize` 是占格数（足迹判定），不能拿来当显示大小；因此新增独立字段。

字段语义：只放大绘制，不改占格数 / 足迹 / 放置合法性；缺省按 1 处理。
  · 表头第 5 行 P5 = baseBuildVisualScale，第 6 行 P6 = float
  · 主城（id=71001，第 7 行）P7 = 1.5，其余数据行 = 1
  · 同步 client/sever json 与 assets/remoteRef/baseBuilding.json（{k,v,c:1}）

为什么 zip 级手术：整簿另存会按 max_column 重写、清公式缓存（见 sync_treant_excel 顶部）。
幂等：已存在 P 列时跳过 xlsx 修改；json 缺字段时补齐、已有值不动。

用法：
    python tools/config/patches/patch_base_visual_scale.py --dry-run
    python tools/config/patches/patch_base_visual_scale.py
"""
import argparse
import io
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import read_zip_rows, write_zip  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..',
                                    'doc', '塔防数据配置'))
XLSX = os.path.join(ROOT, 'DM-建筑配置.xlsx')
SHEET = 'xl/worksheets/sheet1.xml'
BACKUP = os.path.join(ROOT, '_backup')
CLIENT_JSON = os.path.join(ROOT, 'json', 'client', 'baseBuilding.json')
SEVER_JSON = os.path.join(ROOT, 'json', 'sever', 'baseBuilding.json')
REMOTE_REF = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..',
                                          'assets', 'remoteRef', 'baseBuilding.json'))

FIELD = 'baseBuildVisualScale'
HEADER_ROW = 5
TYPE_ROW = 6
FIRST_DATA_ROW = 7
COL = 'P'
MAIN_BUILDING_ID = 71001
MAIN_SCALE = 1.5
DEFAULT_SCALE = 1


def cell_number(ref, style, value):
    s = ' s="%s"' % style if style else ''
    return '<c r="%s"%s t="n"><v>%s</v></c>' % (ref, s, value)


def cell_inline_str(ref, style, value):
    s = ' s="%s"' % style if style else ''
    return '<c r="%s"%s t="inlineStr"><is><t>%s</t></is></c>' % (ref, s, value)


def has_col_p(xml):
    return bool(re.search(r'<c r="P%d"' % HEADER_ROW, xml))


def patch_xlsx(dry_run):
    xml = read_zip_rows(XLSX, SHEET)
    if has_col_p(xml):
        print('[xlsx] P 列已存在，跳过')
        return
    # 取数据行样式（沿用 O 列样式，保证字体/边框一致）
    style = None
    m = re.search(r'<c r="O%d"(?: s="(\d+)")?' % FIRST_DATA_ROW, xml)
    if m:
        style = m.group(1)
    # 表头 / 类型行
    xml = re.sub(r'(<row r="%d"[^>]*>)(.*?)(</row>)' % HEADER_ROW,
                 lambda mm: mm.group(1) + mm.group(2)
                 + cell_inline_str('%s%d' % (COL, HEADER_ROW), style, FIELD) + mm.group(3),
                 xml, count=1, flags=re.S)
    xml = re.sub(r'(<row r="%d"[^>]*>)(.*?)(</row>)' % TYPE_ROW,
                 lambda mm: mm.group(1) + mm.group(2)
                 + cell_inline_str('%s%d' % (COL, TYPE_ROW), style, 'float') + mm.group(3),
                 xml, count=1, flags=re.S)
    # 数据行：解析 A 列 id，主城 1.5 其余 1
    count = 0

    def add_data(mm):
        nonlocal count
        whole = mm.group(0)
        row_no = int(mm.group(1))
        id_m = re.search(r'<c r="A%d"[^>]*>.*?<v>([^<]*)</v>' % row_no, whole, re.S)
        bid = int(id_m.group(1)) if id_m else 0
        scale = MAIN_SCALE if bid == MAIN_BUILDING_ID else DEFAULT_SCALE
        count += 1
        return whole[:-len('</row>')] + cell_number('%s%d' % (COL, row_no), style, scale) + '</row>'

    xml = re.sub(r'<row r="(\d+)"[^>]*>.*?</row>',
                 lambda mm: add_data(mm) if int(mm.group(1)) >= FIRST_DATA_ROW else mm.group(0),
                 xml, flags=re.S)
    # dimension A1:O29 -> A1:P29
    xml = re.sub(r'(<dimension ref="A1:)O(\d+)(")', r'\1P\2\3', xml, count=1)
    print('[xlsx] 新增 P 列，数据行 %d 行（主城 %s）' % (count, MAIN_SCALE))
    if dry_run:
        return
    write_zip(XLSX, SHEET, xml, BACKUP)


def patch_json(path, remote=False):
    with io.open(path, encoding='utf-8') as fh:
        data = json.load(fh)
    if remote:
        keys = data['k']
        if FIELD not in keys:
            keys.append(FIELD)
            for row in data['v']:
                row.append(MAIN_SCALE if row[0] == MAIN_BUILDING_ID else DEFAULT_SCALE)
            print('[remoteRef] 追加 %s 列' % FIELD)
        else:
            print('[remoteRef] %s 已存在，跳过' % FIELD)
    else:
        changed = False
        for row in data:
            if FIELD not in row:
                row[FIELD] = MAIN_SCALE if row.get('id') == MAIN_BUILDING_ID else DEFAULT_SCALE
                changed = True
        print('[%s] %s' % (os.path.basename(path), '补齐 %s' % FIELD if changed else '已存在，跳过'))
    with io.open(path, 'w', encoding='utf-8') as fh:
        fh.write(json.dumps(data, ensure_ascii=False, separators=(',', ':')))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    try:
        patch_xlsx(args.dry_run)
    except PermissionError as exc:
        print('[xlsx] 被占用（WPS 打开中），跳过；关闭后重跑本脚本续写：%s' % exc)
    if args.dry_run:
        print('[dry-run] 不写盘')
        return
    patch_json(CLIENT_JSON)
    patch_json(SEVER_JSON)
    patch_json(REMOTE_REF, remote=True)


if __name__ == '__main__':
    main()
