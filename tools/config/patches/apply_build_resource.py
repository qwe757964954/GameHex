# -*- coding: utf-8 -*-
"""改 `build` 表的 `buildresource`（建筑模型图，C 列）。

源表：`doc/塔防数据配置/PVP-建筑.xlsx` 的「装饰建筑」页签（sheet1）。
页签布局：第 7 行起是数据，A=buildId / B=buildType / C=buildresource / D=buildSize。

2026-12-14 第 205 批：初始基地 `69001`（页签备注「初始基地」）的图标从
`image/territory/buildings/territory_home_v1`（蓝白补给箱）换成主城美术
`image/buildings/base_main`（用户附图 #2 的六边形堡垒）。

⚠️ 这是**视觉换图**，改完必须重导（否则运行时仍读旧 `assets/remoteRef/build.json`）：

    TMP=$(mktemp -d)
    cd doc/eson
    javac --release 8 -encoding UTF-8 -cp "lib/*;lib64/*" -d "$TMP/classes" \\
        ../Demo3.8/tools/config/EsonCli.java
    java -Dfile.encoding=UTF-8 -cp "$TMP/classes;lib/*;lib64/*" EsonCli \\
        "../doc/塔防数据配置/PVP-建筑.xlsx" "$TMP/json"
    python tools/ref/ref_compress_json.py "$TMP/json/client" --table build

🔴 不许用 openpyxl `wb.save()` 回存（会丢合并/样式，且本机版本会把共享串拆坏）；
本脚本走 zip 级替换，只动 C 列那一格，其余条目按原字节写回。

用法：
    python tools/config/patches/apply_build_resource.py --build-id 69001 --icon image/buildings/base_main --dry-run
    python tools/config/patches/apply_build_resource.py --build-id 69001 --icon image/buildings/base_main
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import read_zip_rows, set_cell, write_zip  # noqa: E402

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, '..', '..', '..'))
CITY_ROOT = os.path.dirname(PROJECT_ROOT)

DEFAULT_XLSX = os.path.join(CITY_ROOT, 'doc', '塔防数据配置', 'PVP-建筑.xlsx')
DEFAULT_SHEET = 'xl/worksheets/sheet1.xml'
BACKUP = os.path.join(PROJECT_ROOT, 'tmp', '_bak_xlsx')

COL_ID = 'A'
COL_RESOURCE = 'C'


def find_row_by_id(xml, build_id):
    """按 A 列的 buildId 找行号；找不到返回 None。"""
    import re
    for m in re.finditer(r'<c r="A(\d+)"[^>]*?(?:/>|>.*?</c>)', xml, re.S):
        texts = re.findall(r'<t[^>]*>(.*?)</t>', m.group(0), re.S)
        texts += re.findall(r'<v>(.*?)</v>', m.group(0), re.S)
        if texts and texts[0].strip() == str(build_id):
            return int(m.group(1))
    return None


def current_value(xml, ref):
    """读格子当前的文本（共享串位置给 `<v>idx</v>`，只用于打印对照）。"""
    import re
    m = re.search(r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref, xml, re.S)
    if not m:
        return None
    texts = re.findall(r'<t[^>]*>(.*?)</t>', m.group(0), re.S)
    if texts:
        return texts[0]
    shared = re.search(r'<v>(\d+)</v>', m.group(0), re.S)
    if shared and 't="s"' in m.group(0):
        return 'shared[%s]' % shared.group(1)
    values = re.findall(r'<v>(.*?)</v>', m.group(0), re.S)
    return values[0] if values else ''


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--xlsx', default=DEFAULT_XLSX)
    parser.add_argument('--sheet', default=DEFAULT_SHEET)
    parser.add_argument('--build-id', type=int, required=True)
    parser.add_argument('--icon', required=True, help='新图名（不带目录后缀，如 image/buildings/base_main）')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    if not os.path.isfile(args.xlsx):
        raise SystemExit('找不到源表：%s' % args.xlsx)

    xml = read_zip_rows(args.xlsx, args.sheet)
    row = find_row_by_id(xml, args.build_id)
    if row is None:
        raise SystemExit('表里没有 buildId=%d 这一行' % args.build_id)

    ref = '%s%d' % (COL_RESOURCE, row)
    old = current_value(xml, ref)
    print('%-4s %-14s %s' % (ref, '旧值', old))
    print('%-4s %-14s %s' % (ref, '新值', args.icon))

    if old == args.icon:
        print('已是目标值，无需改动')
        return

    if args.dry_run:
        print('\n(dry-run，未写入)')
        return

    xml = set_cell(xml, ref, args.icon)
    backup = write_zip(args.xlsx, args.sheet, xml, BACKUP)
    print('\n已写入；原文件备份 → %s' % backup)


if __name__ == '__main__':
    main()
