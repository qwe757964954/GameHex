# -*- coding: utf-8 -*-
"""关卡预告旁支步改号：`10-1` → `10-2`（2026-12-11 第 190 批）。

## 为什么必须换号

`10-1`（旁支步，`triggerType=event`，台词组 `D18`）2026-12-08 加进来时，1-5 的披露前置是
**1-1 通关**（`territoryPreview.previewId=2.requirePreviewId=1`）。12-10 把前置改成 `previewId 7`
（= 1-2 通关，§173）之后，**触发时机变成了「打完 1-2」**，但「只播一次」的判据 `GuideProgress.playedEvents`
里存的仍是 `10-1` —— 凡是 12-10 之前在 1-1 之后看过这句预告的存档（含测试档、正式服老玩家），
都会在 1-2 之后被 `armPreviewGuide` 的早退挡回来：**镜头不推、台词不播**，玩家看到的现象就是
「通过 1-2 后 BOSS 关的预告对话丢了」。

「只播一次」本身是对的（12-09 用户明确要求别每次登录都播），所以修法不是放宽判据，而是：
**这次需求的语义变了（从"1-1 后看到 1-5"变成"1-2 后看到 1-5"），换一个新步号** ⇒ 老存档里没有
`10-2` ⇒ 补播一次；播完照旧记 `10-2`，之后永久只播一次。

## 改哪一格

源表 `X-新手引导.xlsx` 步骤页 `B28`（`10-1` 那一行的 `stepId`）。它走的是共享字符串
`sharedStrings.xml` 的第 129 项，且**只被 `B28` 引用一次** ⇒ 直接改那一项文本即可：
不新增 `<si>`、不动 `count` / `uniqueCount`、不碰 sheet XML（`t="s"` 保持不变）。

## 幂等 / 安全

- `sharedStrings` 已有 `10-2` ⇒ `[skip]`；
- 找不到 `>10-1<` 或命中多处 ⇒ 直接退出，不动表（先人工确认源表没被别人改过）；
- `--dry-run` 只打印；
- 改表前把 xlsx 备份到 `%TEMP%/guide_step_rename_backup`。

改完**必须**跑一次 `tools/config/patches/export_guide_step.py` 重出两份 JSON（源表是唯一真源）。
"""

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
SHARED = 'xl/sharedStrings.xml'

OLD = '10-1'
NEW = '10-2'

BACKUP = os.path.join(os.environ.get('TEMP', '.'), 'guide_step_rename_backup')
DRY_RUN = '--dry-run' in sys.argv


def main():
    if not os.path.exists(XLSX):
        raise SystemExit('找不到源表 %s' % XLSX)

    with zipfile.ZipFile(XLSX) as zin:
        shared = zin.read(SHARED).decode('utf-8')
        if ('>%s<' % NEW) in shared:
            print('[skip] sharedStrings 已有 %s，无需改号' % NEW)
            return
        hits = shared.count('>%s<' % OLD)
        if hits == 0:
            raise SystemExit('sharedStrings 里找不到 %s，先确认源表没被别人改过' % OLD)
        if hits != 1:
            raise SystemExit('sharedStrings 里 %s 命中 %d 处，不敢批量改（先人工确认）' % (OLD, hits))

        # 只引用一处才敢改：多引用说明还有别的单元格用同一串，改文本会连带改掉它们。
        sheet = zin.read('xl/worksheets/sheet1.xml').decode('utf-8')
        index = _shared_index(shared, OLD)
        cells = re.findall(r'<c r="([A-Z]+\d+)"[^>]*t="s"[^>]*><v>%d</v></c>' % index, sheet)
        print('[info] %s 在 sharedStrings 第 %d 项，被 %s 引用 %d 次'
              % (OLD, index, ','.join(cells) or '(无)', len(cells)))
        if len(cells) != 1:
            raise SystemExit('引用数不是 1，先人工确认再改')

        new_shared = shared.replace('>%s<' % OLD, '>%s<' % NEW, 1)
        if new_shared == shared:
            raise SystemExit('替换没生效（文本形态与预期不同），先人工确认')

        if DRY_RUN:
            print('[dry-run] 会把 %s 改成 %s（单元格 %s）' % (OLD, NEW, cells[0]))
            return

        os.makedirs(BACKUP, exist_ok=True)
        shutil.copy2(XLSX, os.path.join(BACKUP, os.path.basename(XLSX)))
        tmp = XLSX + '.tmp'
        with zipfile.ZipFile(tmp, 'w') as zout:
            for info in zin.infolist():
                data = zin.read(info.filename)
                if info.filename == SHARED:
                    data = new_shared.encode('utf-8')
                # 逐条原样回写（`ZipInfo` 带压缩方式与时间戳，不能只写裸数据）。
                zout.writestr(info, data)
            # `with` 结束前源 zip 仍开着，临时文件已落盘。
        # 关掉源 zip 再替换
    os.replace(tmp, XLSX)
    print('[ok] %s 步骤页 %s → %s' % (os.path.basename(XLSX), OLD, NEW))
    print('[next] 跑 tools/config/patches/export_guide_step.py 重出两份 JSON')


def _shared_index(shared, text):
    """`<si>` 项在 sharedStrings 里的下标（`t="s"` 的 `<v>` 就是它）。"""
    for index, item in enumerate(re.findall(r'<si>(.*?)</si>', shared, re.S)):
        if ('>%s<' % text) in item:
            return index
    return -1


if __name__ == '__main__':
    main()
