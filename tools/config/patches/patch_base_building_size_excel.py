# -*- coding: utf-8 -*-
"""把主城（71001）的 `baseBuildSize` 从 1 改成 3（`DM-建筑配置.xlsx` E 列）。

背景（2026-12-08 大地图优化）：主城模型放大 3 倍、占 3 格。占格数由
`baseBuildSize` 决定，客户端 `IBigMapBuildingConfig.occupyHex` 直接读它；
不改表就只能靠代码里硬写主城特例，配表和判定会分家。

为什么不用 openpyxl 直接另存：见 `sync_treant_excel.py` 顶部说明 ——
整簿另存会按 `max_column` 重写、清公式缓存，所以这里做 zip 级手术，
只替换 E7 一个格子的 xml，其余条目原样复制。

用法：
    python tools/config/patches/patch_base_building_size_excel.py --dry-run
    python tools/config/patches/patch_base_building_size_excel.py

改完必须重新导表（本仓库只同步 `assets/remoteRef/baseBuilding.json` 与
`doc/塔防数据配置/json/client/baseBuilding.json` 的这一处值）。
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sync_treant_excel import read_zip_rows, set_cell, write_zip  # noqa: E402

XLSX = 'D:/Alan/Project/POW/doc/塔防数据配置/DM-建筑配置.xlsx'
SHEET = 'xl/worksheets/sheet1.xml'
BACKUP = 'D:/Alan/Project/POW/doc/塔防数据配置/_backup'

# 表头在第 5 行，数据从第 7 行起；E 列 = baseBuildSize，A 列 = id。
FIRST_DATA_ROW = 7
COL_SIZE = 'E'
COL_ID = 'A'
MAIN_BUILDING_ID = 71001
NEW_SIZE = 3


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    xml = read_zip_rows(XLSX, SHEET)
    rows = re_rows(xml)
    target = None
    for row_no, body in rows:
        if row_no < FIRST_DATA_ROW:
            continue
        id_cell = re_first(body, r'<c r="%s%d"[^>]*>.*?<v>([^<]*)</v>' % (COL_ID, row_no))
        if id_cell is None:
            continue
        if id_cell.strip() != str(MAIN_BUILDING_ID):
            continue
        target = (row_no, id_cell)
        break

    if target is None:
        raise SystemExit('找不到 id=%d 的行' % MAIN_BUILDING_ID)

    row_no, _ = target
    ref = '%s%d' % (COL_SIZE, row_no)
    current = re_first(xml, r'<c r="%s"[^>]*><v>([^<]*)</v></c>' % ref)
    print('%s 当前值 = %s，目标 = %d，行号 %d' % (ref, current, NEW_SIZE, row_no))
    if current is not None and current.strip() == str(NEW_SIZE):
        print('已经是目标值，无需修改')
        return 0
    if args.dry_run:
        print('dry-run：不写入')
        return 0

    # 必须传 int：`cell_xml` 只有收到数字才写 `<v>`，字符串会落成 `t="inlineStr"`，
    # 导出来就成了 `"3"` 而不是 `3`。
    patched = set_cell(xml, ref, NEW_SIZE)
    backup = write_zip(XLSX, SHEET, patched, BACKUP)
    print('已写入，备份：%s' % backup)
    print('记得同步 json：assets/remoteRef/baseBuilding.json、doc/塔防数据配置/json/client/baseBuilding.json')
    return 0


def re_rows(xml):
    import re
    return [(int(m.group(1)), m.group(2)) for m in re.finditer(r'<row r="(\d+)"[^>]*>(.*?)</row>', xml, re.S)]


def re_first(text, pattern):
    import re
    m = re.search(pattern, text, re.S)
    return m.group(1) if m else None


if __name__ == '__main__':
    raise SystemExit(main())
