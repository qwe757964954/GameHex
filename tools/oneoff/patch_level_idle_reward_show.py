# -*- coding: utf-8 -*-
"""只改 `PVP-关卡.xlsx` 的 **O13（levelId 10007 的挂机奖励展示）** 一个单元格。

为什么不用 openpyxl
-------------------
这张簿有 10 个页签、样式 / 合并 / 列宽一大堆，`wb.save()` 会按 16384 列重写整表，
把别人在途的格式改动一起搅进去（同目录的另一处 `levelModValue` 改动就是别人的活）。
所以只替换 `xl/worksheets/sheet1.xml` 里那一个 `<c>`，其余 zip 条目原样拷过去。

原来的值在 `sharedStrings` 里（索引 68，被多行共用），这里写 `t="inlineStr"` 不改 sharedStrings
—— Excel 与 EsonCli 都认 inlineStr，索引表则保持原样。

    python tools/oneoff/patch_level_idle_reward_show.py
"""
import re
import shutil
import sys
import zipfile

XLSX = r'D:\Alan\Project\POW\doc\塔防数据配置\PVP-关卡.xlsx'
SHEET = 'xl/worksheets/sheet1.xml'   # rId1 = 关卡信息表
CELL = 'O13'                          # levelId 10007 的 idleRewardShow
APPEND = '，解锁【挑战】【体力领取】'


def cell_re(cell):
    return re.compile(r'<c r="%s"(?P<attrs>[^>]*)>(?P<body>.*?)</c>' % cell, re.S)


def main():
    zin = zipfile.ZipFile(XLSX)
    sheet = zin.read(SHEET).decode('utf-8')
    match = cell_re(CELL).search(sheet)
    if not match:
        raise SystemExit('找不到单元格 %s' % CELL)

    attrs, body = match.group('attrs'), match.group('body')
    if 't="inlineStr"' in attrs or '<is>' in body:
        print('⚠️ %s 已经是 inlineStr（可能已改过），先人工确认' % CELL)
        return 1

    plain = re.search(r'<v>(\d+)</v>', body)
    if not plain:
        raise SystemExit('%s 不是共享字符串引用，结构不符：%r' % (CELL, body))
    strings = zipfile.ZipFile(XLSX).read('xl/sharedStrings.xml').decode('utf-8')
    items = re.findall(r'<si>(.*?)</si>', strings, re.S)
    old = re.sub(r'<[^>]+>', '', items[int(plain.group(1))])
    if APPEND in old:
        print('%s 已含「%s」，无需改动' % (CELL, APPEND))
        return 0

    new_text = old + APPEND
    # 去掉原有的 `t="s"`（共享字符串标记），否则会写出两个 `t` 属性 —— XML 非法，导表直接解析失败。
    clean_attrs = re.sub(r'\s+t="[^"]*"', '', attrs)
    new_cell = ('<c r="%s"%s t="inlineStr"><is><t>%s</t></is></c>'
                % (CELL, clean_attrs, new_text.replace('&', '&amp;').replace('<', '&lt;')))
    patched = sheet[:match.start()] + new_cell + sheet[match.end():]

    # 写回前先自检：整份 XML 必须还能解析，否则宁可不动。
    import xml.dom.minidom
    xml.dom.minidom.parseString(patched.encode('utf-8'))

    tmp = XLSX + '.patch'
    with zipfile.ZipFile(XLSX) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            data = patched.encode('utf-8') if item.filename == SHEET else src.read(item.filename)
            dst.writestr(item, data)
    shutil.move(tmp, XLSX)
    print('%s：%r → %r' % (CELL, old, new_text))
    return 0


if __name__ == '__main__':
    sys.exit(main())
