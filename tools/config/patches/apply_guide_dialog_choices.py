# -*- coding: utf-8 -*-
"""新手引导台词表：加「选项 / 回复」两列，把玩家的话接成分支（用户 2026-12-07）。

需求：引导改成「卡牌系统（NPC 立绘对话框）」与「冒险家（玩家）」对话 —— 系统说完一句，
玩家从几个选项里挑一句，系统再按选项给出反馈。台词表原本只有「一句接一句」的线性结构，
装不下分支，所以在**现有 F 列（焦点控件）之后**追加两列：

  G `optionKey` 选项键：非空 = 这句是**玩家的选项**，同组内连续多条 = 一屏并列的按钮，
                顺序就是按钮自上而下的顺序；空 = 普通台词。
  H `replyId`   回复ID：点了这个选项之后播哪一句（填反馈行的台词 ID）；
                留空 = 直接接下一条；多条选项可以填同一句，表示共用一段反馈。

⚠️ F 列**已被占用**（`focusNode`：这一句把光圈挪过去，D14 的 1406/1407 已有值），
本脚本只读不写，逐行原样带过去。

为什么整片重写 `sheetData` 而不是逐格改：D01 要从 2 行变成 5 行，插入行必须重排
`<row r=...>` 并保持行号递增，只改单元格做不到。表头 1~6 行按同一份文案重新生成
（全部 inlineStr —— 这份表本来就是全内联字符串，没有 sharedStrings.xml），
其它页签 / 列宽 / 页脚一概不碰。

幂等：内容已是目标状态时全部打印 `[skip]`。
"""

import html
import io
import json
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))
XLSX = os.path.join(DOC, 'X-新手引导.xlsx')
DIALOG_SHEET = 'xl/worksheets/sheet2.xml'
REMOTE_DIR = os.path.join(PROJECT, 'assets', 'remoteRef')
CLIENT_DIR = os.path.join(DOC, 'json', 'client')
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_dialog_choices_backup')

# 导出列顺序（与第 5 行字段名一致）。`focusNode` 是逐句焦点，本脚本只透传。
DIALOG_KEYS = ['id', 'group', 'order', 'speaker', 'content', 'focusNode', 'optionKey', 'replyId']

SYSTEM = '卡牌系统'
HERO = '冒险家'
ELIS = '埃莉斯'

# (组, 说话人, 台词, 焦点控件, 选项键, 回复ID)
# 组内顺序即 order；`optionKey` 为空的普通行照旧线性播。
LINES = [
    ('D01', SYSTEM, '【叮！卡牌系统绑定完成。冒险家，我在土里躺了五百年。】', '', '', 0),
    ('D01', HERO, '系统也能被埋进土里？', '', 'a', 104),
    ('D01', HERO, '废话少说，我要干什么。', '', 'b', 105),
    ('D01', SYSTEM, '【土里信号好，五百年没掉线。】', '', '', 0),
    ('D01', SYSTEM, '【爽快。先清一块地，我教你怎么用系统。】', '', '', 0),

    ('D02', SYSTEM, '【检测到地表异变：植物已全部失控。翻地时请小心。】', '', '', 0),

    ('D03', SYSTEM, '【地块回收完成。评价：优秀。】', '', '', 0),

    ('D04', SYSTEM, '【收获更多卡牌碎片，可解锁升级系统。】', '', '', 0),

    ('D05', SYSTEM, '【任务：清剿 1-1。点击「关卡」领取。】', '', '', 0),
    ('D05', HERO, '开干！', '', 'a', 504),
    ('D05', HERO, '你确定我打得赢吗？', '', 'b', 505),
    ('D05', SYSTEM, '【好。点地块，抽卡，开打。】', '', '', 0),
    ('D05', SYSTEM, '【不确定才要打。输了不扣命，只扣面子。】', '', '', 0),

    ('D06', SYSTEM, '双指捏合，缩放战场，观览全局', '', '', 0),

    ('D07', SYSTEM, '【点击地块抽取卡牌，占领全部地块的玩家获胜！】', '', '', 0),

    ('D08', SYSTEM, '【激活的卡牌角色自动投入战斗】', '', '', 0),

    ('D09', SYSTEM, '【碎片已达升级线。点底部「卡牌」去升级。】', '', '', 0),

    ('D10', SYSTEM, '【请选中本系统卡面，别点错。】', '', '', 0),

    ('D11', SYSTEM, '【点「升级」，让大家一起变强】', '', '', 0),

    ('D12', SYSTEM, '【感觉来了，快回地图，继续回收地块。】', '', '', 0),

    ('D13', SYSTEM, '【最后一句：左边「主线任务」，是您接下来的工单。】', '', '', 0),
    ('D13', ELIS, '.....', '', '', 0),

    # 宝箱救援（策划原稿）：NPC 说一句 → 玩家两个问法 → NPC 各答一句 → 两句补充。
    ('D14', ELIS, '救命！我被关在箱子里！', '', '', 0),
    ('D14', HERO, '你是主角？那我是谁？', '', 'a', 1404),
    ('D14', HERO, '你怎么被关进去的？', '', 'b', 1405),
    ('D14', ELIS, '你是冒险家，我才是主角。', '', '', 0),
    ('D14', ELIS, '清怪时被它们塞进来。', '', '', 0),
    ('D14', ELIS, '点升级，奖励更值钱。', 'ChestPanel/Rewards', '', 0),
    ('D14', ELIS, '但守箱的怪也更强。', 'ChestPanel/Guards', '', 0),

    ('D15', ELIS, '多谢相救，我跟你走。', '', '', 0),
]

# 表头：第 3 行中文名 / 第 4 行口径提示 / 第 5 行字段名 / 第 6 行类型。
HEADER_TITLES = ['台词ID', '台词组', '组内顺序', '说话人', '台词', '焦点控件', '选项键', '回复ID']
HEADER_HINTS = [
    '组序号×100+句序号，如 101', '与步骤表 dialogId 对齐', '1 起',
    '卡牌系统 / 冒险家 / 埃莉斯', '每句 ≤30 字，玩家选项 ≤12 字',
    '填锚点名=这一句把光圈挪过去；空=沿用步骤焦点',
    'a/b/c… 同组内连续多条 = 一屏并列的玩家选项，顺序即按钮上下序；空 = 普通台词',
    '点了这个选项后播哪一句：填反馈行的台词ID；空 = 接下一条；可多选项填同一句',
]
HEADER_TYPES = ['int', 'string', 'int', 'string', 'string', 'string', 'string', 'int']

COLUMNS = 'ABCDEFGH'
SHEET_DATA_RE = re.compile(r'<sheetData>.*?</sheetData>', re.S)
DIMENSION_RE = re.compile(r'<dimension ref="[^"]*"\s*/>')


def cell(row, column, style, value, numeric=False):
    """一格 XML：数字走 `<v>`，文本走 `inlineStr`（不动共享字符串）。"""
    if value == '' or value is None:
        return ''
    ref = '%s%d' % (column, row)
    if numeric:
        return '<c r="%s" s="%s"><v>%d</v></c>' % (ref, style, int(value))
    return '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, style, html.escape(value))


def build_lines():
    """按组重排 order 与 id：id = 组序号 × 100 + 组内序号。"""
    out, group_no, order, prev = [], 0, 0, None
    for group, speaker, content, focus, option_key, reply_id in LINES:
        if group != prev:
            group_no, order, prev = int(group[1:]), 0, group
        order += 1
        out.append({'id': group_no * 100 + order, 'group': group, 'order': order,
                    'speaker': speaker, 'content': content, 'focusNode': focus,
                    'optionKey': option_key, 'replyId': reply_id})
    return out


def build_sheet_data(lines):
    rows = []
    header = [
        ['guideDialog.json'],
        ['3'] * len(COLUMNS),
        HEADER_TITLES,
        HEADER_HINTS,
        DIALOG_KEYS,
        HEADER_TYPES,
    ]
    for index, texts in enumerate(header):
        number = index + 1
        # 第 2 行那排 `3` 是「列宽/导出」标记，原本就是数字格；其余表头一律文本。
        numeric_row = index == 1
        cells = ''.join(cell(number, COLUMNS[at], '2', text, numeric=numeric_row)
                        for at, text in enumerate(texts))
        rows.append('<row r="%d" spans="1:%d">%s</row>' % (number, len(COLUMNS), cells))
    for index, line in enumerate(lines):
        number = 7 + index
        cells = ''.join([
            cell(number, 'A', '1', line['id'], numeric=True),
            cell(number, 'B', '1', line['group']),
            cell(number, 'C', '1', line['order'], numeric=True),
            cell(number, 'D', '1', line['speaker']),
            cell(number, 'E', '1', line['content']),
            cell(number, 'F', '1', line['focusNode']),
            cell(number, 'G', '1', line['optionKey']),
            # 0 = 没填回复：留空（表头写的就是「空 = 接下一条」）。
            cell(number, 'H', '1', line['replyId'] or '', numeric=True),
        ])
        rows.append('<row r="%d" spans="1:%d">%s</row>' % (number, len(COLUMNS), cells))
    return '<sheetData>%s</sheetData>' % ''.join(rows), 6 + len(lines)


def write_xlsx(lines):
    """重写台词页签的 `sheetData`；表被 Excel / WPS 占着时只告警，不中断。"""
    with zipfile.ZipFile(XLSX) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    xml = files[DIALOG_SHEET].decode('utf-8')

    sheet_data, last_row = build_sheet_data(lines)
    new_xml = SHEET_DATA_RE.sub(lambda _: sheet_data, xml, count=1)
    new_xml = DIMENSION_RE.sub('<dimension ref="A1:H%d" />' % last_row, new_xml, count=1)
    if new_xml == xml:
        print('[skip] 台词页签已是目标结构')
        return

    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))
    tmp = XLSX + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for name, data in files.items():
            dst.writestr(name, new_xml.encode('utf-8') if name == DIALOG_SHEET else data)
    try:
        os.replace(tmp, XLSX)
    except PermissionError:
        os.remove(tmp)
        print('[warn] %s 正被 Excel / WPS 打开，源表未写入（关掉文件后重跑本脚本即可）'
              % os.path.basename(XLSX))
        return
    print('[ok] 已写 %s（备份 %s）' % (os.path.basename(XLSX), BACKUP))


def write_json(lines):
    rows = [[line[key] for key in DIALOG_KEYS] for line in lines]
    remote = json.dumps({'k': DIALOG_KEYS, 'v': rows, 'c': 1}, ensure_ascii=False,
                        indent=0, separators=(',', ':'))
    client = '[' + ',\n'.join(json.dumps(dict(zip(DIALOG_KEYS, row)), ensure_ascii=False,
                                         separators=(',', ':')) for row in rows) + ']'
    for path, text in ((os.path.join(REMOTE_DIR, 'guideDialog.json'), remote),
                       (os.path.join(CLIENT_DIR, 'guideDialog.json'), client)):
        current = io.open(path, encoding='utf-8', newline='').read() if os.path.exists(path) else None
        if current == text:
            print('[skip] %s' % os.path.relpath(path, PROJECT))
            continue
        io.open(path, 'w', encoding='utf-8', newline='').write(text)
        print('[ok] 已写 %s' % os.path.relpath(path, PROJECT))


def main():
    lines = build_lines()
    known = {line['id'] for line in lines}
    for line in lines:
        if line['replyId'] and line['replyId'] not in known:
            raise SystemExit('回复ID %d 在表里不存在' % line['replyId'])
    if len(known) != len(lines):
        raise SystemExit('重排后出现重复台词ID')

    if '--json-only' not in sys.argv:
        write_xlsx(lines)
    write_json(lines)
    print('台词：%d 句 / %d 组' % (len(lines), len({line['group'] for line in lines})))


if __name__ == '__main__':
    main()
