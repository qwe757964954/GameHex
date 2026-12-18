# -*- coding: utf-8 -*-
"""按「核心流程」重排新手引导：步骤页整段重写 + 台词页换成 v02 版本。

用户 2026-12-14：

  > 「1.根据核心的流程 重新调整下新手引导步骤以及台词顺序
  >   核心流程：世界观背景介绍 --引导点击地块1个---引导打关卡1-1---引导升级
  >   ---引导去拯救女主角【艾莉丝】，在完成拯救女主角就派发 新手引导奖励
  >   2.删除任务引导
  >   3.台词优化使用 新手引导 v02的台词」

## 目标态（两张表都写**绝对值**，不靠旧表反推）

步骤链（`guideId` 全是 1）：

```
1-1 D01 苏醒（世界观）→ 1-2 D02（呼救 + 选项）→ 2-1 D03 翻第 1 块地
→ 2-2/2-3 开宝箱领奖（无台词）→ 4-1..4-6 打 1-1（D05~D08，4-6 发首战奖励）
→ 5-1..5-3 升级卡牌（D09~D11）→ 6-1 D12 前往救援（点 267 宝箱）
→ 6-2 拯救完成（**新手引导奖励落在这**）→ end
```

旁支步不动链、只换台词组：`8-1` 播 `D19`（救救我）、`8-2` 播 `D20`（入队）；
`9-1/9-2/10-2`（D16/D17/D18）原样。

## 为什么删 7-1 而不是改它

7-1 是「点主线任务入口」的收尾步：它既是主链最后一步，也是 `GuideComposition` 里
`TASK_ENTRY_UNLOCK_STEP` / `REWARD_HOLD_STEP` 两个常量的锚点。用户要求「删除任务引导」⇒
这一步整行删掉，那两个常量跟着改到 6-2 / 4-6（见 GuideComposition 的注释），
不能只清空字段（`export_guide_step.py` 读到空 `stepId` 就 `break`，后面全丢）。

## 台词组的取舍

| 组 | 去向 |
| --- | --- |
| `D01`/`D02`/`D05`~`D12`/`D16`~`D18` | 换成 v02 文案（含 D02 的 a/b 选项与分支回复） |
| `D03` | v02 漏了这组（2-1 还挂着 `dialogId=D03`）⇒ 用旧表 201 那句「点击地块会获得卡牌碎片…」补回 |
| `D13` | 7-1 任务引导的台词，随步骤一起删 |
| `D14`/`D15` | 被 `D19`/`D20` 取代（同一段救援剧情的重写），删掉免得留两份同义台词 |
| `D19` | 用户截图那 7 句（xlsx 里只填了 1905~1907，按截图补全） |
| `D20` | 入队 3 句（含「点底部角色」） |

🔴 说话人统一写 **艾莉丝**（用户口径）；旧表是「埃莉斯」、v02 正文里还混着「埃莉丝」，
`GuideDialogConfig` 的立绘表按名字精确查 ⇒ 名字不一致就**没有立绘**，所以别名补在代码里。

## 落盘方式

zip 级手术（`wb.save()` 会把整表按 16384 列重写，见 `sync_treant_excel.py` 顶部说明）：
两张表的数据行（第 7 行起）整段重建，单元格写 `t="inlineStr"`（不新增共享串），
最后把 `<dimension>` 与 `sst count` 对齐到实际值。幂等：算出来的 XML 与现状一致就 `[skip]`。

用法：
    python tools/config/patches/reorg_guide_v02.py --check   # 只打印差异摘要
    python tools/config/patches/reorg_guide_v02.py --apply   # 写盘（自动备份到 %TEMP%）
"""

import html
import io
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DOC = os.path.abspath(os.path.join(PROJECT, '..', 'doc', '塔防数据配置'))
XLSX = os.path.join(DOC, 'X-新手引导.xlsx')
STEP_SHEET = 'xl/worksheets/sheet1.xml'
DIALOG_SHEET = 'xl/worksheets/sheet2.xml'
BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_reorg_v02')
FIRST_DATA_ROW = 7

APPLY = '--apply' in sys.argv

# ---------------------------------------------------------------- 目标态（绝对值）

# guideId / stepId / flowName / triggerType / maskType / focusNode / requireAction /
# dialogId / completeCond / skipAble / rewardJson / nextStep
STEPS = [
    [1, '1-1', '苏醒', 'firstLogin', 'full', '', 'click', 'D01', 'click', 0, '', '1-2'],
    [1, '1-2', '苏醒', 'prevDone', 'full', '', 'click', 'D02', 'click', 0, '', '2-1'],
    [1, '2-1', '翻第1块地', 'prevDone', 'hole', 'Map/Tile_1', 'click', 'D03', 'tileFlipped', 0, '', '2-2'],
    [1, '2-2', '打开宝箱', 'prevDone', 'none', 'Map/Chest_1', 'click', '', 'tileFlipped', 0, '', '2-3'],
    [1, '2-3', '开宝箱奖励', 'prevDone', 'full', '', 'click', '', 'click', 0, '', '4-1'],
    [1, '4-1', '攻打第一关', 'prevDone', 'full', 'Map/Level_10001', 'click', 'D05', 'siteTap', 0, '', '4-2'],
    [1, '4-2', '攻打第一关', 'prevDone', 'hole', 'LevelList/Item_10001', 'click', '', 'battleEntered', 0, '', '4-3'],
    [1, '4-3', '战场教学', 'prevDone', 'full', '', 'pinch', 'D06', 'battleZoomed', 0, '', '4-4'],
    [1, '4-4', '战场教学', 'prevDone', 'none', '', 'click', 'D07', 'click', 0, '', '4-5'],
    [1, '4-5', '攻打第一关', 'prevDone', 'hole', 'Battle/DrawnCard', '', 'D08', 'cardRevealFinished', 0, '', '4-6'],
    [1, '4-6', '攻打第一关', 'prevDone', 'full', 'BattleResult/BtnOk', 'click', '', 'backToMap', 0,
     '[{"resId":18003,"number":55,"pro":10000},{"resId":16003,"number":160,"pro":10000}]', '5-1'],
    [1, '5-1', '卡牌升级', 'prevDone', 'full', 'Main/CardEntry', 'click', 'D09', 'pageOpened:card', 0, '', '5-2'],
    [1, '5-2', '卡牌升级', 'prevDone', 'holeLock', 'CardList/Card_68001', 'click', 'D10', 'cardSelected:68001', 0, '', '5-3'],
    [1, '5-3', '卡牌升级', 'prevDone', 'holeLock', 'CardDetail/BtnUpgrade', 'click', 'D11', 'cardLevelUp:68001', 0, '', '6-1'],
    # 救援段（2026-12-14）：点 267 巡逻宝箱 → 开战 → 打完回图。奖励落在 6-2。
    [1, '6-1', '前往救援', 'prevDone', 'hole', 'Map/Chest_Rescue', 'click', 'D12', 'battleStarted', 0, '', '6-2'],
    [1, '6-2', '拯救完成', 'prevDone', 'none', '', '', '', 'backToMap', 0,
     '[{"resId":10010,"number":30,"pro":10000}]', 'end'],
    # 旁支步：触发方式都是 event，`nextStep` 一律 end，不接主链。
    [1, '8-1', '巡逻宝箱救援', 'event', 'hole', '', 'click', 'D19', 'click', 0, '', 'end'],
    [1, '8-2', '解救完成', 'event', 'full', '', 'click', 'D20', 'click', 0, '', 'end'],
    [1, '9-1', '战斗宝箱', 'event', 'hole', 'MainChest/Entry', 'click', 'D16', 'chestPanelOpened', 0, '', 'end'],
    [1, '9-2', '战斗宝箱', 'event', 'hole', 'MainChest/Unlock', 'click', 'D17', 'chestUnlockTapped', 0, '', 'end'],
    [1, '10-2', '关卡预告', 'event', 'none', 'Map/Level_10005', 'click', 'D18', 'click', 0, '', 'end'],
]

# id / group / order / speaker / content / focusNode / optionKey / replyId
PEASANT = '豌豆游侠'
HERO = '冒险家'
ELISE = '艾莉丝'

DIALOGS = [
    [101, 'D01', 1, HERO, '真是个奇怪的梦……嗯...这是哪', '', '', 0],
    [102, 'D01', 2, PEASANT, '欢迎你来到沉睡的世界，我是豌豆游侠。', '', '', 0],
    [103, 'D01', 3, PEASANT, '卡牌系统已绑定，跟着我点就行。', '', '', 0],

    # D02 是「两选 + 两句反馈」：v02 把原来开场那句系统播报删了，剩下的行**顺位重排到 1 起** ——
    # 台词 id 只在本表内自洽（`id % 100 === order`、`replyId` 指句号），没有跨表引用，
    # 没有理由让它从 2 起（组内首句 order 恒为 1 是台词表的基本不变量）。
    [201, 'D02', 1, HERO, '我该怎么做，点击这些地块吗', '', 'a', 203],
    [202, 'D02', 2, HERO, '我好像听到了求救的声音', '', 'b', 204],
    [203, 'D02', 3, PEASANT, '没错，点击地块能找到你的帮手', '', '', 0],
    [204, 'D02', 4, PEASANT, '是我们可怜的【艾莉丝】，想帮忙得先在地块上找些帮手', '', '', 0],

    [301, 'D03', 1, PEASANT, '点击地块会获得【卡牌碎片】和【卡牌经验】。', '', '', 0],

    [501, 'D05', 1, PEASANT, '任务：清剿 1-1。点击「关卡」开战。', '', '', 0],
    [502, 'D05', 2, HERO, '开干！', '', 'a', 504],
    [503, 'D05', 3, HERO, '你确定我打得赢吗？', '', 'b', 505],
    [504, 'D05', 4, PEASANT, '好。点地块，直接开打。', '', '', 0],
    [505, 'D05', 5, PEASANT, '不确定才要打。输了还能重开，问题不大', '', '', 0],

    [601, 'D06', 1, PEASANT, '双指捏合，缩放战场，观览全局', '', '', 0],
    [701, 'D07', 1, PEASANT, '点击地块抽取卡牌，占领全部地块的玩家获胜！', '', '', 0],
    [801, 'D08', 1, PEASANT, '激活的卡牌角色自动投入战斗', '', '', 0],
    [901, 'D09', 1, PEASANT, '首战告捷！资源够了，点「卡牌」升级。', '', '', 0],
    [1001, 'D10', 1, PEASANT, '选中【豌豆游侠】射手卡。', '', '', 0],
    [1101, 'D11', 1, PEASANT, '点「升级」，让帮手们一起变强。', '', '', 0],

    [1201, 'D12', 1, PEASANT, '攻击力提升了，先返回主页。', '', '', 0],
    [1202, 'D12', 2, PEASANT, '【艾莉丝】还在等我们，快出发吧。', '', '', 0],

    [1601, 'D16', 1, PEASANT, '恭喜你获得了一个战斗宝箱，点击查看。', '', '', 0],
    [1701, 'D17', 1, PEASANT, '点击解锁，等待一定时间就可以打开宝箱了。', '', '', 0],

    [1801, 'D18', 1, PEASANT, '这个生物看起来就是个反派，应该狠狠揍一顿。', '', '', 0],
    [1802, 'D18', 2, HERO, '走，现在就上！', '', 'a', 1804],
    [1803, 'D18', 3, HERO, '我们是不是该找几个帮手', '', 'b', 1805],
    [1804, 'D18', 4, PEASANT, '有勇气。但你太弱了，先升级下系统。', '', '', 0],
    [1805, 'D18', 5, PEASANT, '明智。附近的地块里，就藏着你的帮手。', '', '', 0],

    # D19 = 巡逻宝箱救援（用户截图那 7 句）：点开箱子的强制引导
    [1901, 'D19', 1, ELISE, '救救我，我被锁在怪物的箱子里！', '', '', 0],
    [1902, 'D19', 2, HERO, '你是主角？那我是谁？', '', 'a', 1904],
    [1903, 'D19', 3, HERO, '你怎么被关进去的？', '', 'b', 1905],
    [1904, 'D19', 4, ELISE, '我是主角，你是英勇的冒险家。', '', '', 0],
    [1905, 'D19', 5, ELISE, '被他们偷袭了……先打赢Boss！', '', '', 0],
    # 旧 `D14` 末两句在宝箱面板里挖孔（奖励栏 / 守护怪三格）。v02 重写后只剩「守箱怪物」这句
    # 还指着面板里的东西 ⇒ 保留 `ChestPanel/Guards`；「帮手都练强了」是纯号召，不挖孔。
    [1906, 'D19', 6, PEASANT, '击败守箱怪物，箱子才会打开。', 'ChestPanel/Guards', '', 0],
    [1907, 'D19', 7, HERO, '帮手都练强了，这一仗必胜！', '', '', 0],

    # D20 = 救出来之后的入队
    [2001, 'D20', 1, ELISE, '谢谢你救了我，请让我加入队伍吧。', '', '', 0],
    [2002, 'D20', 2, PEASANT, '新角色【艾莉丝】正式入队！', '', '', 0],
    [2003, 'D20', 3, PEASANT, '点底部「角色」，查看你的伙伴。', '', '', 0],
]

# 表头提示（`s` 样式沿用原格）
HINTS = {
    (STEP_SHEET, 'H4'): '台词组 D01~D20（D04/D13/D14/D15 已删，编号留洞不重排）',
    (DIALOG_SHEET, 'D4'): '卡牌系统 / 冒险家 / 艾莉丝',
}

CELL_RE = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)
ROW_RE = re.compile(r'<row r="(\d+)"[^>]*(?:/>|>.*?</row>)', re.S)


def col_letter(index):
    return chr(ord('A') + index)


def cell_xml(ref, value, style):
    """一格：数字写 `<v>`，字符串写 inlineStr（不往共享串里塞，省掉 count 维护）。"""
    if isinstance(value, int):
        return '<c r="%s" s="%s"><v>%d</v></c>' % (ref, style, value)
    text = '' if value is None else str(value)
    if not text:
        return ''
    return '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, style, html.escape(text))


def build_rows(rows, first_col_style, rest_style):
    chunks = []
    for offset, values in enumerate(rows):
        number = FIRST_DATA_ROW + offset
        cells = []
        for index, value in enumerate(values):
            style = first_col_style if index == 0 else rest_style
            cells.append(cell_xml('%s%d' % (col_letter(index), number), value, style))
        chunks.append('<row r="%d" spans="1:%d">%s</row>' % (number, len(values), ''.join(cells)))
    return ''.join(chunks)


def strip_data_rows(xml):
    """删掉第 7 行起的所有 `<row>`（表头 1~6 行原样保留）。"""
    def keep(match):
        return '' if int(match.group(1)) >= FIRST_DATA_ROW else match.group(0)
    return ROW_RE.sub(keep, xml)


def rebuild_sheet(xml, rows, first_col_style, rest_style, last_col):
    xml = strip_data_rows(xml)
    last_row = FIRST_DATA_ROW + len(rows) - 1
    body = build_rows(rows, first_col_style, rest_style)
    xml = xml.replace('</sheetData>', body + '</sheetData>', 1)
    xml = re.sub(r'<dimension ref="[^"]*"/>',
                 '<dimension ref="A1:%s%d"/>' % (last_col, last_row), xml, count=1)
    return xml, last_row


def set_cell(xml, ref, text, style):
    pattern = r'<c r="%s"[^>]*?(?:/>|>.*?</c>)' % ref
    match = re.search(pattern, xml, re.S)
    if not match:
        raise SystemExit('单元格 %s 不存在' % ref)
    new = '<c r="%s" s="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, style, html.escape(text))
    return xml[:match.start()] + new + xml[match.end():]


def read_sheets():
    with zipfile.ZipFile(XLSX) as archive:
        return (archive.read(STEP_SHEET).decode('utf-8'),
                archive.read(DIALOG_SHEET).decode('utf-8'),
                archive.read('xl/sharedStrings.xml').decode('utf-8'))


def main():
    step_xml, dialog_xml, sst_xml = read_sheets()
    new_step, last_step_row = rebuild_sheet(step_xml, STEPS, '2', '3', 'L')
    new_dialog, last_dialog_row = rebuild_sheet(dialog_xml, DIALOGS, '2', '2', 'H')
    new_step = set_cell(new_step, 'H4', HINTS[(STEP_SHEET, 'H4')], '6')
    new_dialog = set_cell(new_dialog, 'D4', HINTS[(DIALOG_SHEET, 'D4')], '5')

    print('步骤页：%d 步（%s ~ %s），末行 %d' % (len(STEPS), STEPS[0][1], STEPS[-1][1], last_step_row))
    print('台词页：%d 句 / %d 组，末行 %d' % (
        len(DIALOGS), len({row[1] for row in DIALOGS}), last_dialog_row))

    if new_step == step_xml and new_dialog == dialog_xml:
        print('[skip] 两张表已经是目标状态')
        return

    if not APPLY:
        print('[check] 需要重写：步骤页 %s，台词页 %s' % (
            '变' if new_step != step_xml else '同', '变' if new_dialog != dialog_xml else '同'))
        return

    # sst 的 count = 全表 `t="s"` 引用总数：数据行改成 inlineStr 之后要跟着对齐。
    total = len(re.findall(r't="s"', new_step)) + len(re.findall(r't="s"', new_dialog))
    fixed_sst, hits = re.subn(r'(<sst\b[^>]*\bcount=")\d+(")', r'\g<1>%d\2' % total, sst_xml, count=1)
    if not hits:
        raise SystemExit('sharedStrings.xml 里找不到 count 属性')

    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))
    tmp = XLSX + '.tmp'
    overrides = {STEP_SHEET: new_step, DIALOG_SHEET: new_dialog, 'xl/sharedStrings.xml': fixed_sst}
    with zipfile.ZipFile(XLSX) as src, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename in overrides:
                data = overrides[info.filename].encode('utf-8')
            dst.writestr(info, data)
    os.replace(tmp, XLSX)
    print('[ok] 已写 %s（sst count=%d，备份 %s）' % (os.path.basename(XLSX), total, BACKUP))


if __name__ == '__main__':
    main()
