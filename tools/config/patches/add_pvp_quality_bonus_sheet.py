# -*- coding: utf-8 -*-
"""PVP-地块.xlsx：新增「品质加成」分页（2026-12-21）。

用户口径（布阵上阵品质影响地块抽卡概率）：
  - 上阵兵营卡达到 3 / 5 张史诗（紫）：紫色出现概率 +50% / 累计 +100%；
  - 上阵兵营卡达到 2 / 4 张传说（金）：金色出现概率 +100% / 累计 +200%；
  - 新概率 = 该品质基础概率（权重/总权重）× (1 + bonusRate)，增量从空档→绿档扣
    （无空无绿时紫金互扣，见 `ZCPvpTileRules.applyPvpQualityBonus`）。

分页 A1 写 `pvpQualityBonus.json`，沿用同簿「地块抽取/保底规则」的 A1 决定导出名约定。
列：rarity（3=史诗紫 / 4=传说金）、requireCount、bonusRate、sort。
只加/更新本分页，其他 sheet 原样保留；默认 dry-run，--apply 才写回（先备份到 tmp/）。
"""

import os
import re
import shutil
import sys
import zipfile
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
XLSX = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置', 'PVP-地块.xlsx'))
BACKUP = os.path.abspath(os.path.join(PROJECT, 'tmp', 'backup_pvp_quality_bonus', 'PVP-地块.before_quality_bonus.xlsx'))
SHEET_XML = 'xl/worksheets/sheet5.xml'
SHEET_NAME = '品质加成'

HEADER = [
    ('pvpQualityBonus.json', '3', '品质ID', '3=史诗（紫） 4=传说（金）', 'rarity', 'int'),
    ('', '3', '上阵数量', '同品质上阵兵营卡达到该数量即启用该档（取最高已达档）', 'requireCount', 'int'),
    ('', '3', '概率加成率', '0.5=提升50%，1=提升100%，2=提升200%；新概率=基础概率×(1+bonusRate)', 'bonusRate', 'any'),
    ('', '3', '排序', '同品质内升序（值小在前）；弹窗按此顺序展示档位', 'sort', 'int'),
]
ROWS = [
    (3, 3, 0.5, 1),
    (3, 5, 1, 2),
    (4, 2, 1, 3),
    (4, 4, 2, 4),
]


def esc(value):
    return escape(str(value))


def text_cell(ref, value, style=0):
    s = f' s="{style}"' if style else ''
    return f'<c r="{ref}"{s} t="inlineStr"><is><t>{esc(value)}</t></is></c>'


def num_cell(ref, value):
    n = int(value) if float(value).is_integer() else float(value)
    return f'<c r="{ref}" t="n"><v>{n}</v></c>'


def build_sheet_xml():
    rows = []
    row1 = [text_cell('A1', 'pvpQualityBonus.json', 1)] + [
        f'<c r="{col}1" s="1" t="n" />' for col in 'BCD'
    ]
    rows.append(f'<row r="1">{"".join(row1)}</row>')
    for index in range(2, 7):
        cells = [text_cell(f'{col}{index}', HEADER[col_idx][index - 1], 2) for col_idx, col in enumerate('ABCD')]
        rows.append(f'<row r="{index}">{"".join(cells)}</row>')
    for row_idx, values in enumerate(ROWS, start=7):
        cells = [num_cell(f'{col}{row_idx}', value) for col, value in zip('ABCD', values)]
        rows.append(f'<row r="{row_idx}">{"".join(cells)}</row>')
    dim = f'A1:D{6 + len(ROWS)}'
    cols = (
        '<cols><col width="19" customWidth="1" style="3" min="1" max="1" />'
        '<col width="14" customWidth="1" style="3" min="2" max="2" />'
        '<col width="21" customWidth="1" style="3" min="3" max="3" />'
        '<col width="12" customWidth="1" style="3" min="4" max="4" /></cols>'
    )
    return (
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetPr><outlinePr summaryBelow="1" summaryRight="1" /><pageSetUpPr /></sheetPr>'
        f'<dimension ref="{dim}" />'
        '<sheetViews><sheetView workbookViewId="0"><selection activeCell="A1" sqref="A1" /></sheetView></sheetViews>'
        '<sheetFormatPr baseColWidth="8" defaultColWidth="9" defaultRowHeight="13.5" outlineLevelRow="6" />'
        f'{cols}<sheetData>{"".join(rows)}</sheetData>'
        '<pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.5" footer="0.5" /></worksheet>'
    )


def register_sheet(payload):
    wb = payload['xl/workbook.xml'].decode('utf-8')
    rels = payload['xl/_rels/workbook.xml.rels'].decode('utf-8')
    types = payload['[Content_Types].xml'].decode('utf-8')
    if f'name="{SHEET_NAME}"' not in wb:
        wb = wb.replace(
            '</sheets>',
            f'<sheet name="{SHEET_NAME}" sheetId="5" state="visible" r:id="rId7" /></sheets>',
        )
        payload['xl/workbook.xml'] = wb.encode('utf-8')
    if 'Id="rId7"' not in rels:
        rels = rels.replace(
            '</Relationships>',
            '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            'Target="/xl/worksheets/sheet5.xml" Id="rId7" /></Relationships>',
        )
        payload['xl/_rels/workbook.xml.rels'] = rels.encode('utf-8')
    if '/xl/worksheets/sheet5.xml' not in types:
        types = types.replace(
            '</Types>',
            '<Override PartName="/xl/worksheets/sheet5.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml" /></Types>',
        )
        payload['[Content_Types].xml'] = types.encode('utf-8')


def main():
    apply = '--apply' in sys.argv
    sheet_xml = build_sheet_xml()
    with zipfile.ZipFile(XLSX) as z:
        payload = {name: z.read(name) for name in z.namelist()}
    register_sheet(payload)
    payload[SHEET_XML] = sheet_xml.encode('utf-8')
    print(f'目标：{XLSX}')
    print(f'分页「{SHEET_NAME}」{len(ROWS)} 行数据；字段：rarity / requireCount / bonusRate / sort')
    if not apply:
        print('dry-run：未写回（加 --apply 才落盘）')
        return
    os.makedirs(os.path.dirname(BACKUP), exist_ok=True)
    if not os.path.exists(BACKUP):
        shutil.copyfile(XLSX, BACKUP)
        print(f'已备份：{BACKUP}')
    tmp_path = XLSX + '.tmp'
    with zipfile.ZipFile(tmp_path, 'w', zipfile.ZIP_DEFLATED) as out:
        for name, blob in payload.items():
            out.writestr(name, blob)
    os.replace(tmp_path, XLSX)
    print('已写回')


if __name__ == '__main__':
    main()
