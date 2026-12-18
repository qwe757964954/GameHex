/**
 * 「获得奖励」弹窗（老端 `LayerShowReward`，FGUI `获得奖励/组件/组件_获得奖励.xml`）的单测。
 *
 * ## 盯住哪六类东西（按「错了会不会报错」排序）
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | A | `ShowRewardTable` 的纯口径（网格几何 / 排序 / 图标分流 / 帧换算 / **虚拟窗口公式**） | 静默 —— 4×2 算成 2×4、货币格只剩品质框、错峰时间算错、滚动后空白 + 数据错行 |
 * | B | 美术映射 ↔ 磁盘 ↔ `.meta` border 双向对账 | 静默留白 / 九宫图按 SIMPLE 画 ⇒ 拉伸变形 |
 * | C | prefab 结构 + 几何（奖励模板与虚拟列表接线 ↔ `slotLocalCenterOf`、5 星静置位 ↔ `SR_STAR_TRACKS.from`、加色混合、`HintLabel` 的 `overflow`） | 静默 —— 整块偏心 / 星点飞散起点错 / 闪光不发光 / 提示文案被压字号 |
 * | D | 视图脚本的**生命周期与账本**（源码文本） | 静默 —— 滑一次重播一遍动画、槽位复用后播放上一格的轨迹、音效不播 |
 * | E | 文案 + 音效 key（与 `mL.json` / `audioConfig.json` / 磁盘 mp3 对账） | 静默 —— 文案与设计稿分叉 / 音效 `null` 静默丢弃 |
 * | F | 全局入口接线 + 反向守卫（`FW` / 组合根 / 两个 Repository / `HeadGridList` 的死回调） | 静默 —— `FW.ShowReward` 空转（20+ 个调用点全不弹）/ 换头像点一格选不中 |
 *
 * ## 为什么能直接 `import` 这些源码
 *
 * `ShowRewardTable` / `ShowRewardTexts` / `ShowRewardArt` 的 import 链上**没有 `cc`**。
 * ⚠️ `ShowRewardPage` / `ShowRewardItem` / `GoodsBox` **都带 `cc`**
 * ⇒ 本文件**不** import 它们（相关约束走 D / F 组的源码文本断言）。
 *
 * ⚠️ 这也是 `windowSlotOf()` 从 `ShowRewardGrid.ts`（带 `cc`）搬到 `ShowRewardTable.ts`
 * 的原因 —— 它正是 `HeadGridList` 当年写错的那条公式，必须能被穷举守卫（规则 78）。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { SR_ART_NAMES, SR_ART_SLICED, SR_ART_TILED } from '../assets/script/app/showReward/ShowRewardArt';
import { SHOW_REWARD_SOUNDS, SHOW_REWARD_TEXTS, showRewardSoundKey } from '../assets/script/app/showReward/ShowRewardTexts';
import {
    FGUI_FPS,
    SR_ENTER_DURATION,
    SR_HINT_REVEAL_DELAY,
    SR_ITEM_APPEAR_START_SCALE,
    SR_PANEL_ENTER_START_SCALE,
    SR_STAGGER_MS,
    SR_STAR_COUNT,
    SR_STAR_TRACKS,
    SR_TITLE_ENTER_DELAY,
    SR_TITLE_ENTER_START_SCALE,
    framesToSeconds,
    staggerSecondsOf,
} from '../assets/script/app/showReward/ShowRewardTable';
import {
    parseCmdGoodsList,
    rewardEntryOf,
    rewardIconPathOf,
    sortRewardEntries,
    toCmdGoods,
} from '../assets/script/app/common/RewardEntries';
import {
    SR_COLUMNS,
    SR_COL_GAP,
    SR_ITEM_SIZE,
    SR_ROWS,
    SR_ROW_GAP,
    SR_SLOT_COUNT,
    SR_STEP_X,
    SR_STEP_Y,
    SR_VIEW_H,
    SR_VIEW_W,
    contentHeightOf,
    maxTopRowOf,
    rowsOf,
    columnsOf,
    slotLocalCenterOf,
    windowSlotOf,
} from './fixtures/showreward-grid-layout';
import type { IShowRewardEntry } from '../assets/script/app/common/RewardEntries';
import { parseGemQualityRows, parseGemRows } from '../assets/script/app/common/GemReward';
import { parseItemRows, parseRolePropertyRows } from '../assets/script/app/common/ResTypes';
import { assetPath } from './helpers/asset-paths';

// ============================================================
// 公共小工具
// ============================================================

const CANVAS_W = 720;
const CANVAS_H = 1280;
const PREFAB = assetPath('ui/ShowReward/ShowReward.prefab');

const PAGE_SRC = readFileSync('assets/script/app/showReward/ShowRewardPage.ts', 'utf8');
const ITEM_SRC = readFileSync('assets/script/app/showReward/ShowRewardItem.ts', 'utf8');
const HEAD_SRC = readFileSync('assets/script/app/playerinfo/HeadGridList.ts', 'utf8');
const FW_SRC = readFileSync('assets/script/framework/FW.ts', 'utf8');
const BOOTSTRAP_SRC = readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8');
const CELEB_SRC = readFileSync('assets/script/app/celebration/CelebrationRepository.ts', 'utf8');
const FIRST_SRC = readFileSync('assets/script/app/firstRecharge/FirstRechargeRepository.ts', 'utf8');

function loadPrefab(): any[] {
    return JSON.parse(readFileSync(PREFAB, 'utf8')) as any[];
}

/**
 * 去掉行注释与块注释。
 *
 * ⚠️ **「不许出现 X」这类反向断言必须在剥掉注释的源码上做** —— 否则注释里提到 X
 * （本项目的注释写得非常啰嗦，专门会写「别用 `Button.EventType.CLICK`」这种）就会让守卫
 * 永远红着，最后被人顺手删掉。正向断言仍用原文（注释里出现不影响）。
 */
function stripComments(src: string): string {
    return src.replace(/\r\n/g, '\n')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 剥掉注释的几份源码（供反向断言用）。 */
const ITEM_CODE = stripComments(ITEM_SRC);
const PAGE_CODE = stripComments(PAGE_SRC);
const HEAD_CODE = stripComments(HEAD_SRC);

/** 每个节点对象 → prefab 内的 `A/B/C` 路径（含根名，与生成器的 `F` 同一口径）。 */
function pathIndex(o: any[]): Map<string, number> {
    const byPath = new Map<string, number>();
    const walk = (index: number, prefix: string) => {
        const node = o[index];
        if (!node || node.__type__ !== 'cc.Node') return;
        const path = prefix ? `${prefix}/${node._name}` : node._name;
        byPath.set(path, index);
        for (const child of node._children ?? []) walk(child.__id__, path);
    };
    o.forEach((node, index) => {
        if (node && node.__type__ === 'cc.Node' && node._parent === null) walk(index, '');
    });
    return byPath;
}

function uitOf(o: any[], nodeIndex: number): any {
    const id = nodeIndex;
    const ref = (o[id]._components as any[]).find((c) => o[c.__id__].__type__ === 'cc.UITransform');
    return o[ref.__id__];
}

function compOf(o: any[], nodeIndex: number, type: string): any {
    const ref = (o[nodeIndex]._components as any[]).find((c) => o[c.__id__].__type__ === type);
    return ref ? o[ref.__id__] : null;
}

function spriteUuidOf(o: any[], nodeIndex: number): string {
    const sprite = compOf(o, nodeIndex, 'cc.Sprite');
    return String(sprite?._spriteFrame?.__uuid__ ?? '').replace('@f9941', '');
}

function prefabUuid(path: string): string {
    return (JSON.parse(readFileSync(`${path}.meta`, 'utf8')) as { uuid: string }).uuid;
}

function metaOf(rel: string): { uuid: string; rawW: number; rawH: number; border: number[] } {
    const head = assetPath(`image/${rel}.png.meta`);
    const j = JSON.parse(readFileSync(head, 'utf8')) as any;
    const u = j.subMetas.f9941.userData;
    return {
        uuid: j.uuid,
        rawW: u.rawWidth ?? u.width,
        rawH: u.rawHeight ?? u.height,
        border: [u.borderLeft || 0, u.borderTop || 0, u.borderRight || 0, u.borderBottom || 0],
    };
}

/** 从生成器源码读一个 `const X = <number>;`。 */
function genConst(name: string): number {
    const m = GEN_SRC.match(new RegExp(`const ${name} = (-?[\\d.]+);`));
    assert.ok(m, `生成器里读不到 const ${name}`);
    return Number(m![1]);
}

// ============================================================
// A. 纯口径
// ============================================================

test('A1｜网格几何：5 列 × 2 行可视 = 10 格，视口两排半，间距与结算奖励区同口径', () => {
    // 720 宽按「放得下就放」能放 6 个，但显式钉 5 列（`gridCount = 5`，与 `ZCSettlement` 的奖励区同列数）。
    assert.equal(columnsOf(SR_VIEW_W), 6);
    assert.equal(SR_COLUMNS, 5);
    // 视口 286 只放得下 2 排整（100 + 18 + 100 = 218），第 3 排露 50（半排）
    assert.equal(rowsOf(SR_VIEW_H), 2);
    assert.equal(SR_ROWS, 2);
    assert.equal(SR_SLOT_COUNT, 10);
    assert.equal(SR_STEP_X, 115);
    assert.equal(SR_STEP_Y, 118);
    assert.equal(SR_ITEM_SIZE + SR_COL_GAP, SR_STEP_X);
    assert.equal(SR_ITEM_SIZE + SR_ROW_GAP, SR_STEP_Y);
    // 「两排半」= 2 排 + 两次行距 + 半排（第 3 排露出的那 50 就是「还有更多」的暗示）
    assert.equal(SR_VIEW_H, 2 * SR_ITEM_SIZE + 2 * SR_ROW_GAP + SR_ITEM_SIZE / 2);
    // 间距必须与结算奖励区一致（`ZCSettlement.prefab` 的 gridSpacing=15 / spacing=18），改单边就是「两个地方不一样」
    assert.equal(SR_COL_GAP, 15);
    assert.equal(SR_ROW_GAP, 18);

    // ⚠️ 口径是 `⌊(视口 + gap) / (格 + gap)⌋`，**不是** `⌊(视口 − gap) / step⌋ + 1`：
    //    后者在整除时（例如 440 宽 / 100+10）会少算一个。
    assert.equal(columnsOf(440, 100, 10), 4);
    assert.equal(columnsOf(439.9, 100, 10), 4);
    assert.equal(columnsOf(460, 100, 20), 4);
});

test('A2｜槽位中心：每行各自水平居中 + 整块垂直居中（不是整块左上对齐）', () => {
    // 10 格（满 2 行）：行内块宽 560 ⇒ 左边距 (720−560)/2 = 80；块高 218 ⇒ 上边距 (286−218)/2 = 34
    assert.deepEqual(slotLocalCenterOf(0), { x: 130, y: 84 });
    assert.deepEqual(slotLocalCenterOf(1), { x: 245, y: 84 });
    assert.deepEqual(slotLocalCenterOf(4), { x: 590, y: 84 });
    assert.deepEqual(slotLocalCenterOf(5), { x: 130, y: 202 });
    assert.deepEqual(slotLocalCenterOf(9), { x: 590, y: 202 });

    // 末行不满时**那一行也要居中**：7 格 ⇒ 第 2 行只有 2 格，
    // x = (720 − (2×100+15))/2 + 50 = 252.5 + 50 = 302.5；整块高 218 ⇒ 上边距 34 ⇒ y = 34 + 118 + 50 = 202
    assert.deepEqual(slotLocalCenterOf(5, 7), { x: 302.5, y: 202 });
    // 总数为 0 / 负数时不许炸（`Math.max(1, …)` 兜底）
    assert.ok(Number.isFinite(slotLocalCenterOf(0, 0).x));
});

test('A3｜虚拟窗口公式 windowSlotOf：槽位位置固定、只换数据窗口', () => {
    // topRow = 0 时槽位 i ↔ 数据 i
    for (let slot = 0; slot < SR_SLOT_COUNT; slot += 1) {
        assert.equal(windowSlotOf(slot, 0), slot, `topRow=0 槽位 ${slot}`);
    }
    // topRow = 1 时整块下移一行：槽位 0..4 → 5..9（槽位 0 **仍然可见**，这正是旧模型的病灶）
    assert.deepEqual(
        Array.from({ length: SR_SLOT_COUNT }, (_u, i) => windowSlotOf(i, 1)),
        [5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    );
    assert.deepEqual(
        Array.from({ length: SR_SLOT_COUNT }, (_u, i) => windowSlotOf(i, 2)),
        [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
    );
    // 行内列号在换窗口时**不变**（槽位 0 永远是最左列）
    for (let slot = 0; slot < SR_SLOT_COUNT; slot += 1) {
        assert.equal(windowSlotOf(slot, 3) % SR_COLUMNS, slot % SR_COLUMNS);
    }
});

test('A4｜内容高 / 最大顶行：内容不够高就不可滚（maxTopRow = 0）', () => {
    assert.equal(contentHeightOf(0), SR_ITEM_SIZE);
    assert.equal(contentHeightOf(4), 100);
    assert.equal(contentHeightOf(5), 100);
    assert.equal(contentHeightOf(6), 100 + SR_ROW_GAP + 100);
    assert.equal(contentHeightOf(8), 2 * SR_STEP_Y - SR_ROW_GAP);
    // 10 格（2 行）= 218 < 视口 286 ⇒ 不可滚（此时两排在视口里垂直居中）
    assert.equal(contentHeightOf(10), 218);
    assert.equal(maxTopRowOf(10), 0);
    // 11 格（3 行）= 336 > 286 ⇒ 可滚 1 行
    assert.equal(contentHeightOf(11), 336);
    assert.equal(maxTopRowOf(11), 1);
    // 20 格（4 行）= 454 ⇒ 可滚 2 行
    assert.equal(contentHeightOf(20), 454);
    assert.equal(maxTopRowOf(20), 2);
    assert.equal(maxTopRowOf(20), Math.ceil((contentHeightOf(20) - SR_VIEW_H) / SR_STEP_Y));
});

test('A5｜数量归一化：uint64 是 Long，`toCount` 必须吃 number / string / Long，且丢掉 resId<=0', () => {
    assert.deepEqual(toCmdGoods({ resId: 10, number: 3 }), { resId: 10, number: 3 });
    assert.deepEqual(toCmdGoods({ resId: '10', number: '3' }), { resId: 10, number: 3 });
    // protobufjs 的 Long（有 low/high）—— 直接当 number 用会得到 `[object Object]`
    assert.deepEqual(toCmdGoods({ resId: { low: 10, high: 0 }, number: { low: 5, high: 0 } }), { resId: 10, number: 5 });
    assert.equal(toCmdGoods({ resId: 0, number: 1 }), null);
    assert.equal(toCmdGoods({ resId: -3, number: 1 }), null);
    assert.equal(toCmdGoods(null), null);
    assert.equal(toCmdGoods('10'), null);
    assert.equal(toCmdGoods(undefined), null);

    assert.deepEqual(parseCmdGoodsList([{ resId: 1 }, { resId: 0 }, null, { resId: 2, number: 4 }]),
        [{ resId: 1, number: 0 }, { resId: 2, number: 4 }]);
    // 非数组一律空（老端 `UpdateList()` 里 `length <= 0` ⇒ 关窗）
    assert.deepEqual(parseCmdGoodsList(undefined), []);
    assert.deepEqual(parseCmdGoodsList({ resId: 1 }), []);
    assert.deepEqual(parseCmdGoodsList([]), []);
});

test('A6｜奖励排序：品质降序，品质相同时按 resId 升序（不是数量）', () => {
    const of = (resId: number, quality: number, number = 1): IShowRewardEntry =>
        ({ resId, quality, number, iconPath: '' });
    const sorted = sortRewardEntries([of(7, 1), of(9, 5), of(3, 5), of(4, 2), of(1, 5, 999)]);
    assert.deepEqual(sorted.map((e) => [e.resId, e.quality]), [[1, 5], [3, 5], [9, 5], [4, 2], [7, 1]]);
    // 不改原数组
    const src = [of(7, 1), of(9, 5)];
    sortRewardEntries(src);
    assert.deepEqual(src.map((e) => e.resId), [7, 9]);
});

test('A7｜图标分流：`item` 表直通、`roleProperty` 表落 icons/resource（只走一支就整格没图）', () => {
    // item：`icon` 是相对 resources 的路径
    assert.ok(rewardIconPathOf({ name: '图纸', quality: 3, icon: 'icons/item/icon_zhitu', iconIsPath: true })
        .startsWith('icons/'));
    // roleProperty：`icon` 是 FGUI 组件名 ⇒ 必须落到 icons/resource/<name>
    assert.equal(rewardIconPathOf({ name: '金币', quality: 3, icon: '图标_幻灵玉', iconIsPath: false }),
        'icons/resource/图标_幻灵玉');
    assert.equal(rewardIconPathOf(null), '');

    // 两张表的真源解析（`parseItemRows` / `parseRolePropertyRows` 的 `iconIsPath` 分流）
    const items = parseItemRows([{ resId: 101, name: '图纸', quality: 3, icon: 'icons/item/icon_zhitu' }]);
    const resources = parseRolePropertyRows([{ resId: 10, name: '金币', quality: 4, icon: '图标_幻灵玉' }]);
    assert.equal(items.get(101)?.iconIsPath, true);
    assert.equal(resources.get(10)?.iconIsPath, false);

    const fromItem = rewardEntryOf({ resId: 101, number: 2 }, items, resources);
    assert.equal(fromItem.quality, 3);
    assert.ok(fromItem.iconPath.startsWith('icons/'));
    const fromResource = rewardEntryOf({ resId: 10, number: 0 }, items, resources);
    assert.equal(fromResource.quality, 4);
    assert.equal(fromResource.iconPath, 'icons/resource/图标_幻灵玉');
    // 两张表都查不到 ⇒ 安全降级（品质 1 + 无图标），不是抛错
    const miss = rewardEntryOf({ resId: 999999, number: 1 }, items, resources);
    assert.deepEqual([miss.quality, miss.iconPath], [1, '']);
});

/**
 * 宝石奖池 / 宝石合成返回的 `CmdGoods` 是**宝石实例**：`resId` 是 gemId，
 * `item` / `roleProperty` 两张表都查不到。不接 `gem` + `gemQuality` ⇒
 * 弹窗里就是一格「品质 1 灰框 + 没有图标」（2026-11-25 用户截图：10 连全是空格子）。
 */
test('A7b｜宝石奖励：gemId 走 gem 部位 + gemQuality 图标/品质，payload quality 优先', () => {
    const tables = {
        gems: parseGemRows([{ resId: 1000000, desc: '头盔宝石' }, { resId: 1010000, desc: '衣服宝石' }]),
        qualities: parseGemQualityRows([
            { quality: 1, desc: '白色', icon: '图标_宝石_白色' },
            { quality: 2, desc: '绿色', icon: '图标_宝石_绿色' },
            { quality: 5, desc: '橙色', icon: '图标_宝石_橙色' },
            { quality: 7, desc: '粉色', icon: '图标_宝石_粉色' },
        ]),
    };
    const emptyItems = new Map<number, never>();
    const emptyResources = new Map<number, never>();

    // gemId = 部位 1000000 前段 × 10000 + attrId 6001 ⇒ 品质 7（粉色），与老端 `RoleRepository.readGemBag` 同口径
    const derived = rewardEntryOf({ resId: 1006001, number: 1 }, emptyItems, emptyResources, tables);
    assert.deepEqual([derived.quality, derived.iconPath], [7, 'icons/gem/图标_宝石_粉色']);

    // 服务端直接下发 quality 时优先用它（宝石品质不在表里，不能只靠末四位）
    const payload = rewardEntryOf({ resId: 1010000, number: 1, quality: 2 }, emptyItems, emptyResources, tables);
    assert.deepEqual([payload.quality, payload.iconPath], [2, 'icons/gem/图标_宝石_绿色']);

    // `toCmdGoods` 必须把 CmdGoods.quality 带下来；缺省不落键（既有口径不变）
    assert.deepEqual(toCmdGoods({ resId: 1006001, number: '1', quality: 7 }), { resId: 1006001, number: 1, quality: 7 });
    assert.deepEqual(toCmdGoods({ resId: 7, number: 2 }), { resId: 7, number: 2 });

    // 非宝石 resId 不受影响，仍按两张道具表解析
    const normal = rewardEntryOf({ resId: 999999, number: 1 }, emptyItems, emptyResources, tables);
    assert.deepEqual([normal.quality, normal.iconPath], [1, '']);

    // gemQuality 缺目标品质行时只降级图标，底框品质仍按 gemId / payload，不能压回 1
    const missingRow = rewardEntryOf({ resId: 1006001, number: 1 }, emptyItems, emptyResources, {
        gems: tables.gems,
        qualities: parseGemQualityRows([{ quality: 1, desc: '白色', icon: '图标_宝石_白色' }]),
    });
    assert.deepEqual([missingRow.quality, missingRow.iconPath], [7, 'icons/gem/图标_宝石_白色']);
});

test('A8｜动画时间轴：FGUI 帧率 60，错峰是 100×(index+1) ms', () => {
    assert.equal(FGUI_FPS, 60);
    assert.equal(framesToSeconds(5), 5 / 60);
    assert.equal(framesToSeconds(0), 0);
    assert.equal(framesToSeconds(13), 13 / 60);
    assert.equal(SR_PANEL_ENTER_START_SCALE, 0.3);
    assert.equal(SR_TITLE_ENTER_START_SCALE, 0.46);
    assert.equal(SR_ITEM_APPEAR_START_SCALE, 0.2);
    assert.equal(SR_ENTER_DURATION, 5 / 60);
    assert.equal(SR_TITLE_ENTER_DELAY, 3 / 60);
    assert.equal(SR_HINT_REVEAL_DELAY, 4 / 60);
    assert.equal(SR_STAGGER_MS, 100);
    assert.equal(staggerSecondsOf(0), 0.1);
    assert.equal(staggerSecondsOf(1), 0.2);
    assert.equal(staggerSecondsOf(11), 1.2);
    // 负数 / 小数下标不许算出负延迟
    assert.equal(staggerSecondsOf(-5), 0.1);
    assert.equal(staggerSecondsOf(2.7), 0.3);
});

test('A9｜5 星轨迹：个数、顺序、与 prefab 用的静置位三处一致', () => {
    assert.equal(SR_STAR_COUNT, 5);
    assert.equal(SR_STAR_TRACKS.length, SR_STAR_COUNT);
    // `from` 出自原稿 `xy`（设计位），`mid`/`to` 出自 transition 的 `t=5` 帧
    assert.deepEqual(SR_STAR_TRACKS.map((t) => t.from), [
        [27.5, 23.5], [-30, -23], [-13, 12], [23, -26], [-26.5, 32.5],
    ]);
    assert.deepEqual(SR_STAR_TRACKS.map((t) => t.mid), [
        [11.5, 8.5], [-25, -28], [-13, 12], [6.5, -12.5], [-8, 15],
    ]);
    assert.deepEqual(SR_STAR_TRACKS.map((t) => t.to), [
        [58.5, 41.5], [-49, -40], [-68, 25], [35.5, -34.5], [-27, 56],
    ]);
    // 每个轨迹的三帧都必须是有限数（NaN 会让 tween 静默不动）
    for (const track of SR_STAR_TRACKS) {
        for (const p of [track.from, track.mid, track.to]) {
            assert.ok(Number.isFinite(p[0]) && Number.isFinite(p[1]), `轨迹出现非有限数 ${p}`);
        }
    }
});

// ============================================================
// B. 美术 ↔ 磁盘 ↔ `.meta`
// ============================================================

test('B1｜4 张图全在磁盘上，且尺寸与 `ShowRewardArt` 注释一致', () => {
    assert.deepEqual(Object.keys(SR_ART_NAMES).sort(), ['glow', 'panelBg', 'star', 'title']);
    for (const [key, rel] of Object.entries(SR_ART_NAMES)) {
        const png = assetPath(`image/${rel}.png`);
        assert.ok(existsSync(png), `${key} → ${png} 不存在`);
        assert.ok(existsSync(`${png}.meta`), `${key} 缺 .png.meta（编辑器没导入）`);
    }
    const expectSize: Record<string, [number, number]> = {
        panelBg: [720, 374],
        title: [403, 94],
        glow: [200, 200],
        star: [100, 100],
    };
    for (const [key, [w, h]] of Object.entries(expectSize)) {
        const m = metaOf(SR_ART_NAMES[key]);
        assert.deepEqual([m.rawW, m.rawH], [w, h], `${key} 的原尺寸`);
    }
});

test('B2｜九宫名单 ↔ `.meta` border 双向对账（本弹窗全部无九宫）', () => {
    for (const key of SR_ART_SLICED) {
        assert.ok(key in SR_ART_NAMES, `SLICED 名单里的 ${key} 不在 NAMES 里`);
    }
    assert.deepEqual([...SR_ART_SLICED], []);
    assert.equal(SR_ART_TILED.size, 0, '本模块没有平铺图（但常量必须存在：内核要 readArtSet）');

    // 新弹窗底是柔边暗角图，标题只剩红绶带，全部无九宫
    assert.deepEqual(metaOf(SR_ART_NAMES.panelBg).border, [0, 0, 0, 0]);
    // 其余图 border 必须全 0 —— 有一张非 0 却没进名单 = 内核自检③ 会 fail
    for (const [key, rel] of Object.entries(SR_ART_NAMES)) {
        const hasBorder = metaOf(rel).border.some((v) => v > 0);
        assert.equal(hasBorder, SR_ART_SLICED.has(key),
            `${key}（${rel}）border ${hasBorder ? '非 0' : '全 0'}，而名单里${SR_ART_SLICED.has(key) ? '有' : '没有'}它`);
    }
});

// ============================================================
// C. prefab 结构 + 几何
// ============================================================

test('C1｜根节点与直接子序：Dim → PanelBg → TitleRibbon → RewardGrid → HintLabel', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const root = byPath.get('ShowReward');
    assert.ok(root !== undefined, '找不到根节点 ShowReward');
    assert.equal(o[root!]._parent, null);
    // `cc.Prefab.data` 指向真根
    assert.equal(o[0].__type__, 'cc.Prefab');
    assert.equal(o[0].data.__id__, root);

    const rootUi = uitOf(o, root!);
    assert.deepEqual([rootUi._contentSize.width, rootUi._contentSize.height], [CANVAS_W, CANVAS_H]);
    assert.equal(rootUi._anchorPoint.x, 0.5);
    assert.equal(rootUi._anchorPoint.y, 0.5);

    // `Dim` 必须在**最底层（index 0）**：用户 2026-11-19 第 28 条 —— 奖励弹窗背后原本
    // 一点没压暗，任务面板/主界面整块露着（截图里面板外面还能看到任务详情页和底栏挂件）。
    const childNames = (o[root!]._children as any[]).map((c) => o[c.__id__]._name);
    assert.deepEqual(childNames, ['Dim', 'PanelBg', 'TitleRibbon', 'RewardGrid', 'HintLabel']);
    // `com_float`（组件_通用_浮动界面标识，跨包）/ `n13`（group）/ 15 个 `<item/>` 都不该出现
    for (const bad of ['com_float', 'n13', 'item', 'item#1']) {
        assert.equal(byPath.has(`ShowReward/${bad}`), false, `不该迁进来的节点 ${bad}`);
    }
});

test('C1b｜遮罩层：全屏 720×1280 + 黑 150 + 四边 Widget（与 GuideDialog 的 Dim 同一套口径）', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const dim = byPath.get('ShowReward/Dim');
    assert.ok(dim !== undefined, '缺少 ShowReward/Dim');
    const ui = uitOf(o, dim!);
    assert.deepEqual([ui._contentSize.width, ui._contentSize.height], [CANVAS_W, CANVAS_H]);
    const sprite = (o[dim!]._components as any[])
        .map((c) => o[c.__id__]).find((c) => c.__type__ === 'cc.Sprite');
    assert.ok(sprite, 'Dim 上要挂 cc.Sprite（无渲染组件 = 什么都没压暗）');
    assert.deepEqual([sprite._color.r, sprite._color.g, sprite._color.b, sprite._color.a], [0, 0, 0, 150],
        '颜色与引导层 Dim 一致：纯黑 alpha 150');
    // `_sizeMode` 必须是 CUSTOM(0)：TRIMMED 会把 720×1280 洗成贴图原始尺寸（遮罩缩成一小块）。
    assert.equal(sprite._sizeMode, 0, 'Dim 的 Sprite 必须 CUSTOM 尺寸');
    const widget = (o[dim!]._components as any[])
        .map((c) => o[c.__id__]).find((c) => c.__type__ === 'cc.Widget');
    assert.ok(widget, '要挂四边对齐的 Widget，长屏机型才铺满');
    // 45 = TOP(1) | BOT(4) | LEFT(8) | RIGHT(32)
    assert.equal(widget._alignFlags, 45);
});

test('C2｜全部节点的 layer 恒 33554432、`_lscale` 只允许 ±1（规则 80① / 生成器自检①）', () => {
    const o = loadPrefab();
    const nodes = o.filter((v) => v?.__type__ === 'cc.Node' && v._name);
    assert.equal(nodes.length, 14, '公共 RewardItem 的子节点由嵌套预制体提供；标题只剩红绶带；旧提示条已删除');
    for (const n of nodes) {
        assert.equal(n._layer, 33554432, `${n._name} 的 layer`);
        assert.ok((n._lscale.x === 1 || n._lscale.x === -1) && (n._lscale.y === 1 || n._lscale.y === -1),
            `${n._name} 的 _lscale=(${n._lscale.x},${n._lscale.y}) —— scale 必须吸进尺寸`);
        assert.ok(Number.isFinite(n._lpos.x) && Number.isFinite(n._lpos.y), `${n._name} 的 _lpos`);
    }
});

test('C3｜主元素的盒 + 锚点（锚点 = 缩放/生长原点）', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const at = (path: string) => {
        const i = byPath.get(`ShowReward/${path}`);
        assert.ok(i !== undefined, `找不到 ${path}`);
        const ui = uitOf(o, i!);
        return {
            lpos: [o[i!]._lpos.x, o[i!]._lpos.y] as [number, number],
            anchor: [ui._anchorPoint.x, ui._anchorPoint.y] as [number, number],
            size: [ui._contentSize.width, ui._contentSize.height] as [number, number],
        };
    };

    // 蓝湖画板 720×1610：面板 y 525..899 ⇒ 中心 (0, 93)，高 374（原尺寸柔边图，不再九宫拉伸）
    assert.deepEqual(at('PanelBg').size, [720, 374]);
    assert.deepEqual(at('PanelBg').lpos, [0, 93]);
    // 标题只保留红绶带 403×94，中心 (0,282)，不再有木板底
    assert.deepEqual(at('TitleRibbon').size, [403, 94]);
    assert.deepEqual(at('TitleRibbon').lpos, [0, 282]);
    // 网格视口 720×286（两排半），顶边 204 = 面板顶(280) − 76；底边 −82 距面板底 −94 留 12
    // ⇒ 第 3 排的「半截」正好落在面板内的深色底上，不会压到面板外
    assert.deepEqual(at('RewardGrid').size, [SR_VIEW_W, SR_VIEW_H]);
    assert.deepEqual(at('RewardGrid').anchor, [0, 1]);
    assert.deepEqual(at('RewardGrid').lpos, [-360, 204]);
    // 提示文案移到屏幕底部：蓝湖 y=1388..1413，中心 (0, -595)
    assert.deepEqual(at('HintLabel').lpos, [0, -595]);

    // 🔴 `PanelBg` / `TitleRibbon` / `HintLabel` 的锚点必须是 (0.5,0.5)：
    //    新稿以中心为缩放/生长原点；留生成器默认的 (0,1) 会让 `setScale(1,0.3)` 朝上边缘塌陷（应绕中心），不报错只看图。
    for (const name of ['PanelBg', 'TitleRibbon', 'HintLabel']) {
        assert.deepEqual(at(name).anchor, [0.5, 0.5], `${name} 的锚点应为 (0.5,0.5)`);
    }
});

test('C4｜Content 顶部居中，对齐虚拟列表坐标系，只有一个模板', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const grid = byPath.get('ShowReward/RewardGrid')!;
    const content = byPath.get('ShowReward/RewardGrid/Content');
    assert.ok(content !== undefined, '缺少 Content 层');
    assert.equal(o[content!]._parent.__id__, grid);
    assert.deepEqual([o[content!]._lpos.x, o[content!]._lpos.y], [SR_VIEW_W / 2, 0]);
    const ui = uitOf(o, content!);
    assert.deepEqual([ui._contentSize.width, ui._contentSize.height], [SR_VIEW_W, SR_VIEW_H]);
    assert.deepEqual([ui._anchorPoint.x, ui._anchorPoint.y], [0.5, 1]);
    // Content 仅保留一个奖励模板，运行时由虚拟列表生成并复用槽位。
    assert.equal((o[content!]._children as any[]).length, 1);
});

test('C5｜奖励模板保留尺寸、锚点与美术子节点', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    for (let i = 0; i < 1; i += 1) {
        const path = `ShowReward/RewardGrid/Content/Slot${i + 1}`;
        const idx = byPath.get(path);
        assert.ok(idx !== undefined, `缺槽位 ${path}`);
        const c = slotLocalCenterOf(i);
        // Content 宽 720、锚点 (0.5,1) 且居中于视口 ⇒ 槽位 `_lpos` = (视口内 x − 360, −视口内 y)
        assert.deepEqual(
            [o[idx!]._lpos.x, o[idx!]._lpos.y],
            [c.x - SR_VIEW_W / 2, -c.y],
            `Slot${i + 1} 的坐标`,
        );
        const ui = uitOf(o, idx!);
        assert.deepEqual([ui._contentSize.width, ui._contentSize.height], [SR_ITEM_SIZE, SR_ITEM_SIZE]);
        assert.deepEqual([ui._anchorPoint.x, ui._anchorPoint.y], [0.5, 0.5]);
        assert.equal(o[idx!]._active, true, `Slot${i + 1} 必须烘 _active=true（规则 86）`);
    }
    // 槽位兄弟序必须与 `slots[slot]` 一致（`windowSlotOf` 的 slot 参数就是它）
    const content = byPath.get('ShowReward/RewardGrid/Content')!;
    const names = (o[content]._children as any[]).map((c) => o[c.__id__]._name);
    assert.deepEqual(names, Array.from({ length: 1 }, (_u, i) => `Slot${i + 1}`));
});

test('C6｜每格复用公共 RewardItem，闪光与星点叠在物品之上', () => {
    const o = loadPrefab();
    const slot = pathIndex(o).get('ShowReward/RewardGrid/Content/Slot1')!;
    const [reward, ...effects] = o[slot]._children;
    assert.deepEqual(effects.map((c: any) => o[c.__id__]._name), ['Glow', 'Star1', 'Star2', 'Star3', 'Star4', 'Star5']);
    const info = o[o[reward.__id__]._prefab.__id__];
    assert.equal(info.asset.__uuid__, prefabUuid(assetPath('ui/common/RewardItem.prefab')));
    assert.equal(o[info.instance.__id__].__type__, 'cc.PrefabInstance');
    assert.deepEqual(o[o[1]._prefab.__id__].nestedPrefabInstanceRoots, [reward]);
});

test('C8｜闪光 + 5 星：尺寸 / 加色混合 / 颜色 / 静置位 = `SR_STAR_TRACKS.from`', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    let additive = 0;
    for (let i = 0; i < 1; i += 1) {
        const slot = `ShowReward/RewardGrid/Content/Slot${i + 1}`;
        const glow = byPath.get(`${slot}/Glow`)!;
        const glowUi = uitOf(o, glow);
        assert.deepEqual([glowUi._contentSize.width, glowUi._contentSize.height], [200, 200]);
        assert.deepEqual([o[glow]._lpos.x, o[glow]._lpos.y], [0, 0], 'Glow 居中于槽位');
        assert.deepEqual([glowUi._anchorPoint.x, glowUi._anchorPoint.y], [0.5, 0.5]);
        assert.equal(o[glow]._active, false, 'Glow 原稿 visible="false"（忠实用 false；它身上没脚本，不会死锁）');

        for (let s = 0; s < SR_STAR_COUNT; s += 1) {
            const star = byPath.get(`${slot}/Star${s + 1}`)!;
            const track = SR_STAR_TRACKS[s];
            assert.deepEqual([o[star]._lpos.x, o[star]._lpos.y], [track.from[0], track.from[1]],
                `Slot${i + 1}/Star${s + 1} 静置位应等于 SR_STAR_TRACKS[${s}].from`);
            assert.deepEqual([uitOf(o, star)._anchorPoint.x, uitOf(o, star)._anchorPoint.y], [0.5, 0.5],
                '星点锚点必须 (0.5,0.5)（`_lpos` 口径 = 相对槽位中心）');
            assert.equal(o[star]._active, false);
        }

        // 5 张星图尺寸各不相同（原稿 37/46/28/56/27），共用同一张 `common/cu_star_01`
        const sizes = SR_STAR_TRACKS.map((_t, s) => uitOf(o, byPath.get(`${slot}/Star${s + 1}`)!)._contentSize.width);
        assert.deepEqual(sizes, [37, 46, 28, 56, 27]);

        // 加色混合：`blend="add"` ⇒ src=SRC_ALPHA(2) + dst=ONE(1)
        for (const node of [glow, ...SR_STAR_TRACKS.map((_t, s) => byPath.get(`${slot}/Star${s + 1}`)! )]) {
            const sprite = compOf(o, node, 'cc.Sprite');
            assert.equal(sprite._dstBlendFactor, 1, `${o[node]._name} 的 dstBlendFactor 应为 1(ONE)`);
            assert.equal(sprite._srcBlendFactor, 2, 'SRC_ALPHA 不能被改');
            additive += 1;
        }
    }
    assert.equal(additive, 1 + SR_STAR_COUNT);

    // 颜色：闪光 #ffd077、星点 #ffdf95
    const glowColor = compOf(o, byPath.get('ShowReward/RewardGrid/Content/Slot1/Glow')!, 'cc.Sprite')._color;
    assert.deepEqual([glowColor.r, glowColor.g, glowColor.b], [255, 208, 119]);
    const starColor = compOf(o, byPath.get('ShowReward/RewardGrid/Content/Slot1/Star1')!, 'cc.Sprite')._color;
    assert.deepEqual([starColor.r, starColor.g, starColor.b], [255, 223, 149]);
});

test('C9｜主元素贴图：弹窗底与红绶带全部 SIMPLE(0)，uuid 指向已迁的图', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const cases: Array<[string, string, number]> = [
        ['PanelBg', 'panelBg', 0],
        ['TitleRibbon', 'title', 0],
    ];
    for (const [node, key, type] of cases) {
        const idx = byPath.get(`ShowReward/${node}`)!;
        assert.equal(spriteUuidOf(o, idx), metaOf(SR_ART_NAMES[key]).uuid, `${node} 的图`);
        assert.equal(compOf(o, idx, 'cc.Sprite')._type, type, `${node} 的 _type`);
        assert.equal(compOf(o, idx, 'cc.Sprite')._sizeMode, 0, 'sizeMode 必须 CUSTOM（TRIMMED 会回写尺寸，规则 87）');
    }
    // 槽位里的星图共用同一张
    const starIdx = byPath.get('ShowReward/RewardGrid/Content/Slot1/Star1')!;
    assert.equal(spriteUuidOf(o, starIdx), metaOf(SR_ART_NAMES.star).uuid);
    const glowIdx = byPath.get('ShowReward/RewardGrid/Content/Slot1/Glow')!;
    assert.equal(spriteUuidOf(o, glowIdx), metaOf(SR_ART_NAMES.glow).uuid);
});

test('C10｜`HintLabel`：文案照原稿、`overflow=NONE`（SHRINK 会把 24 号静默压到 ~21.8）', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const idx = byPath.get('ShowReward/HintLabel')!;
    const label = compOf(o, idx, 'cc.Label');
    assert.equal(label._string, SHOW_REWARD_TEXTS.hint);
    assert.equal(label._string, '点击空白处关闭');
    // 🔴 FGUI `<text>` 没写 `autoSize` ⇒ 默认 Both（按文本重算尺寸）；引擎一律给 SHRINK(2)：
    //    当前文案「点击空白处关闭」7 个中日韩字 × 24 号 = 168px，塞进 196 宽的框还有余量；
    //    但文案长一个字（或换语言包）就超框，SHRINK 会静默压字号（规则 76）。
    //    下面的 [196, 34] 守的是「提示框留足一行高度」：编辑器在 overflow=NONE 下保存会按文本回写
    //    contentSize（变成 168×30.24），那是编辑器行为，要改回 196×34 而不是改这条断言。
    assert.equal(label._overflow, 0, '必须 NONE(0)');
    assert.equal(label._fontSize, 24);
    assert.equal(label._enableWrapText, false);
    assert.deepEqual([label._color.r, label._color.g, label._color.b], [255, 255, 255]);
    assert.deepEqual([uitOf(o, idx)._contentSize.width, uitOf(o, idx)._contentSize.height], [196, 34]);
});

test('C11｜脚本挂载：Page×1 / VirtualScrollView×1 / Item×1 / PanelBg×1，且无 MissingScript', () => {
    const o = loadPrefab();
    const cids = new Map<string, number>();
    for (const obj of o) {
        if (!obj || typeof obj.__type__ !== 'string') continue;
        if (obj.__type__ === 'cc.MissingScript') assert.fail('prefab 里出现 cc.MissingScript');
        if (/^[0-9A-Za-z+/]{23}$/.test(obj.__type__)) cids.set(obj.__type__, (cids.get(obj.__type__) ?? 0) + 1);
    }
    assert.equal(cids.size, 4, `脚本类应有 4 种，实际 ${[...cids.keys()].join(',')}`);
    const counts = [...cids.values()].sort((a, b) => a - b);
    assert.deepEqual(counts, [1, 1, 1, 1]);
});

test('C12｜`@property` 绑定：Page 的 4 个 + Grid 的 content + 每格的 glow/stars(5)', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const scriptOf = (rel: string) => {
        const path = rel === '.' ? 'ShowReward' : `ShowReward/${rel}`;
        const node = byPath.get(path);
        assert.ok(node !== undefined, `找不到 ${path}`);
        const ref = (o[node!]._components as any[]).find((c) => /^[0-9A-Za-z+/]{23}$/.test(o[c.__id__].__type__));
        assert.ok(ref, `${path} 上没有脚本组件`);
        return o[ref.__id__];
    };
    const nameOfRef = (ref: any) => {
        const target = o[ref.__id__];
        // Page 的 4 个 @property 有 **两种** 引用：`Node`（panelBg/titleRibbon）和
        // 组件（`VirtualScrollView` / `cc.Label`）—— 后者要顺着 `.node` 拿节点名。
        return target.__type__ === 'cc.Node' ? target._name : o[target.node.__id__]._name;
    };

    const page = scriptOf('.');
    // 序列化顺序：`@property` 必须排在 `_id` 之前。Cocos 3.8 打开预制体时按这个顺序读组件字段，
    // 把 `titleRibbon` 放到 `_id` 后面会让 Inspector 显示空槽（运行时为 null），JSON 本身仍是合法对象。
    const pageKeys = Object.keys(page);
    const idIndex = pageKeys.indexOf('_id');
    for (const key of ['panelBg', 'titleRibbon', 'grid', 'hintLabel']) {
        const keyIndex = pageKeys.indexOf(key);
        assert.ok(keyIndex >= 0 && keyIndex < idIndex, `${key} 必须序列化在 _id 之前`);
    }
    assert.deepEqual(
        ['panelBg', 'titleRibbon', 'grid', 'hintLabel'].map((k) => nameOfRef(page[k])),
        ['PanelBg', 'TitleRibbon', 'RewardGrid', 'HintLabel'],
    );
    // 引用类型也要对：`grid` 必须指到组件（Page 直接调 `grid.renderItem = …`），
    // `hintLabel` 必须指到 `cc.Label`（不是节点）—— 指错类型在编辑器里表现为属性框空着。
    assert.equal(o[page.grid.__id__].__type__, '544earF5qRLB4JTuTnSr11+', 'grid 应指 VirtualScrollView 组件');
    assert.equal(o[page.hintLabel.__id__].__type__, 'cc.Label', 'hintLabel 应指 cc.Label 组件');
    // 老端 `LayerOrder.TipsUI` ⇒ 烘 `PopupLayer.System(1)`（`PopupManager.openAsync` 读 prefab 上的这个值）
    assert.equal(page.popupLayer, 1);
    // `closeOnBlank` / `contentNodes` 取默认（留空 = 取全部激活直接子节点）。
    // 🔴 不能断「等于 undefined」：`PopupBase.closeOnBlank` 的基类默认就是 `true`、`contentNodes` 是 `[]`，
    //    编辑器保存 prefab 时会把默认值显式落盘（`save_current_scene` 会补这两个键）——
    //    「省略」与「写成默认值」行为完全一致，只有真改了行为才算错：
    //    `closeOnBlank = false` ⇒ 奖励弹窗点空白不关，玩家卡在弹窗里；`contentNodes` 非空 ⇒ 整屏都成了内容区。
    assert.ok(page.closeOnBlank === undefined || page.closeOnBlank === true,
        `closeOnBlank 必须取默认 true（可省略可显式写），实际 ${String(page.closeOnBlank)}`);
    assert.ok((page.contentNodes ?? []).length === 0,
        `contentNodes 必须留空（取全部激活直接子节点），实际 ${JSON.stringify(page.contentNodes)}`);

    const grid = scriptOf('RewardGrid');
    assert.equal(nameOfRef(grid.content), 'Content');

    for (let i = 1; i <= 1; i += 1) {
        const item = scriptOf(`RewardGrid/Content/Slot${i}`);
        assert.equal(o[item.opacity.__id__].__type__, 'cc.UIOpacity');
        assert.equal(nameOfRef(item.opacity), `Slot${i}`);
        assert.equal(nameOfRef(item.glow), 'Glow');
        assert.ok(Array.isArray(item.stars), 'stars 必须是数组引用');
        assert.equal(item.stars.length, SR_STAR_COUNT);
        // 顺序必须与 `SR_STAR_TRACKS` 一一对应（`stars[i]` 配 `track[i]`）
        assert.deepEqual(item.stars.map(nameOfRef), ['Star1', 'Star2', 'Star3', 'Star4', 'Star5']);
    }

    // 每格的公共奖励格是嵌套实例 ⇒ 字段本体恒为 `null`，真正的绑定在根 `PrefabInfo.targetOverrides`
    // （技能 §8.2 的正确判据）。`localID` 必须等于 `RewardItemView` 在 RewardItem.prefab 里的
    // `CompPrefabInfo.fileId` —— 写错不会报错，运行时就是 null。
    const rootInfo = o[o[o[0].data.__id__]._prefab.__id__];
    const overrides = (rootInfo.targetOverrides ?? []).map((t: any) => o[t.__id__]);
    const bound = overrides.find((x: any) => x.propertyPath?.length === 1 && x.propertyPath[0] === 'rewardItem');
    assert.ok(bound, 'rewardItem 必须有一条 targetOverrides（嵌套实例引用）');
    assert.equal(o[bound.source.__id__], scriptOf('RewardGrid/Content/Slot1'), 'source 必须是 Slot1 的 ShowRewardItem');
    const rewardPrefab = JSON.parse(readFileSync(assetPath('ui/common/RewardItem.prefab'), 'utf8')) as any[];
    const rewardComp = rewardPrefab.find((x: any) => x.__type__ === '1cf9efGyXZBA61uKwFzx5LJ');
    assert.ok(rewardComp, 'RewardItem.prefab 里找不到 RewardItemView');
    assert.equal(o[bound.targetInfo.__id__].localID[0], rewardPrefab[rewardComp.__prefab.__id__].fileId,
        'targetInfo.localID 必须等于 RewardItemView 在源 prefab 里的 fileId');
});

test('C14｜`_active` 烘焙口径：带脚本的节点恒 true（规则 86），无脚本的效果节点忠于原稿 false', () => {
    const o = loadPrefab();
    const nodes = o.filter((v) => v && v.__type__ === 'cc.Node');
    for (const n of nodes) {
        const hasScript = (n._components as any[] | undefined)?.some((c) => /^[0-9A-Za-z+/]{23}$/.test(o[c.__id__].__type__));
        if (/^Slot\d+$/.test(n._name)) {
            assert.equal(n._active, true, `${n._name} 带脚本 ⇒ 必须 _active=true（规则 86：烘 false = 死锁）`);
            assert.ok(hasScript);
        }
        // 主元素一律 true（原稿没有 `visible="false"`）
        if (['ShowReward', 'Dim', 'PanelBg', 'TitleRibbon', 'RewardGrid', 'Content', 'HintLabel'].includes(n._name)) {
            assert.equal(n._active, true, `${n._name} 应 _active=true`);
        }
    }
});

// ============================================================
// D. 视图脚本的生命周期与账本（源码文本）
// ============================================================

test('D1｜出现动画账本：`playedAni` 只加一次、错峰用 `scheduleOnce` + 核身份', () => {
    assert.ok(/private readonly playedAni = new Set<number>\(\)/.test(PAGE_SRC), '缺 playedAni 账本');
    assert.ok(/this\.playedAni\.clear\(\)/.test(PAGE_SRC), '每次打开必须清账本');
    // ⚠️ 不能写成 `tween(...).delay(...)`：tween 是**节点级**的，槽位被复用/关窗后照样回调
    assert.ok(/this\.scheduleOnce\(/.test(PAGE_SRC), '错峰必须用 scheduleOnce');
    assert.ok(/staggerSecondsOf\(dataIndex\)/.test(PAGE_SRC), '错峰时间必须来自 staggerSecondsOf');
    // 错峰回调里必须核「槽位现在还是不是这个 dataIndex」+ 账本
    assert.ok(/item\.dataIndex !== dataIndex/.test(PAGE_SRC), '错峰回调要核身份');
    assert.ok(/playedAni\.has\(dataIndex\)/.test(PAGE_SRC), '账本判重');
    // 播放前必须无条件铺数据（规则 82）
    assert.ok(/item\.render\(/.test(PAGE_SRC));
    // 真源迁移：铺数据后走 prepareAppear（先隐藏 + 复用起手态），Page 不许裸调 resetAppear ——
    // 裸调会把 0.2 倍的发光小方块直接露在错峰等待期（玩家看到的「小点」）。
    assert.ok(/item\.prepareAppear\(\)/.test(PAGE_SRC), '铺数据后必须先隐藏，等需要显示再显示');
    assert.ok(!/item\.resetAppear\(\)/.test(PAGE_CODE), 'Page 不该裸调 resetAppear');
    assert.ok(/prepareAppear\(\): void \{[\s\S]{0,120}?this\.resetAppear\(\)/.test(ITEM_CODE),
        '待播态必须复用 resetAppear 的起手态');
    assert.ok(/item\.appear\(\)/.test(PAGE_SRC));
});

test('D2｜空奖励直接关窗，异步结果只用 alive 判定', () => {
    assert.ok(/goods\.length === 0/.test(PAGE_SRC), '空奖励要早退');
    assert.ok(/this\.close\(PopupCloseReason\.Manual\)/.test(PAGE_SRC), '空奖励应关窗而不是白屏');
    assert.ok(/if \(!this\.alive\) return/.test(PAGE_SRC), '异步回来必须检查存活');
    assert.ok(!/loadRevision/.test(PAGE_SRC), '单次打开没有并发刷新，不再维护 revision');
    assert.match(PAGE_CODE, /entries = await this\.resolveEntries\(goods\)/);
    assert.match(PAGE_CODE, /this\.entries = entries/);
});

test('D3｜入场动效：PanelBg / TitleRibbon 缩放 + Hint 延迟显示，统一消费时间轴常量', () => {
    assert.ok(/private playEnterAnimation\(\)/.test(PAGE_SRC));
    assert.ok(/this\.panelBg\.setScale\(1, SR_PANEL_ENTER_START_SCALE, 1\)/.test(PAGE_SRC), 'PanelBg 起手 scale 来自时间轴常量');
    assert.ok(/this\.titleRibbon\.setScale\(1, SR_TITLE_ENTER_START_SCALE, 1\)/.test(PAGE_SRC), 'TitleRibbon 起手 scale 来自时间轴常量');
    assert.ok(/SR_TITLE_ENTER_DELAY/.test(PAGE_SRC), '标题延迟消费常量');
    assert.ok(/SR_HINT_REVEAL_DELAY/.test(PAGE_SRC), '提示条延迟消费常量');
    assert.ok(/SR_ENTER_DURATION/.test(PAGE_SRC), '缩放时长消费常量');
    assert.ok(!/to\(0\.0\d+,/.test(PAGE_SRC), '不要手写秒数，请用时间轴常量');
});

test('D3b｜首帧不许闪全尺寸：入场起手态必须在 onOpen 的第一个 await 之前写好', () => {
    const src = stripComments(PAGE_SRC);
    const prepCall = src.indexOf('this.prepareEnterAnimation()');
    const openStart = src.indexOf('protected async onOpen');
    const firstAwait = src.indexOf('await', openStart);
    assert.ok(prepCall > 0, '缺 prepareEnterAnimation() 调用');
    assert.ok(openStart > 0 && firstAwait > openStart, 'onOpen 里应有 await');
    assert.ok(prepCall > openStart && prepCall < firstAwait,
        '起手态必须早于任何 await —— 否则加载期间弹窗先露一帧全尺寸，再缩回去重播 ⇒ 闪/跳');
});

test('D4｜奖励展示时播放指定音效，缺省按 isGold 选音效', () => {
    assert.ok(/this\.present\(userData\?\.soundKey\)/.test(PAGE_SRC));
    assert.ok(/FW\.playSound\(soundKey \?\? showRewardSoundKey\(this\.isGold\)\)/.test(PAGE_SRC));
    assert.ok(/import \{ FW \}/.test(PAGE_SRC));
});

test('D5｜将物品 ID 和数量（+ 已解析的品质/图标）交给公共奖励格，点击由公共按钮处理', () => {
    assert.match(PAGE_CODE, /item\.render\(\{ resId: entry\.resId, amount: entry\.number, quality: entry\.quality, iconPath: entry\.iconPath \}\)/);
    assert.match(ITEM_CODE, /this\.rewardItem\.render\(data\)/);
    // 公共奖励格是 `ui/common/RewardItem.prefab` 的嵌套实例：绑定走 `@property` + prefab 的
    // `targetOverrides`（技能 §8.2），运行时**不许**用 `getComponentInChildren` 兜底 ——
    // 那样每次访问都遍历一遍子树，而且绑定丢了也不报错（静默 null）。
    assert.match(ITEM_CODE, /@property\(\{ type: RewardItemView[^}]*\}\)\s*(?:private )?rewardItem: RewardItemView = null!/,
        'rewardItem 必须是 @property 绑定');
    assert.doesNotMatch(stripComments(ITEM_CODE), /getComponentInChildren/,
        '不许用 getComponentInChildren 兜底');
    assert.doesNotMatch(PAGE_CODE, /ItemInfoPage|onItemClickFn/);
});

test('D8｜网格口径与对局结算的「通关奖励」区一致（同列数、同列距、同行距）', () => {
    // 用户在两边看到的是同一套排布；任一边单独调间距，另一处立刻变得「样式不一样」。
    const o = JSON.parse(readFileSync(assetPath('ui/ZCSettlement.prefab'), 'utf8')) as Record<string, any>[];
    const grid = o.find((it) => it.__type__ === '544earF5qRLB4JTuTnSr11+');
    assert.ok(grid, 'ZCSettlement.prefab 里应有 VirtualScrollView');
    assert.equal(grid.gridCount, SR_COLUMNS, '列数要与结算奖励区一致');
    assert.equal(grid.gridSpacing, SR_COL_GAP, '列距要与结算奖励区一致');
    assert.equal(grid.spacing, SR_ROW_GAP, '行距要与结算奖励区一致');
});

test('D6｜RewardGrid 使用五列虚拟列表，复用单个模板', () => {
    const o = loadPrefab();
    const paths = pathIndex(o);
    const grid = compOf(o, paths.get('ShowReward/RewardGrid')!, '544earF5qRLB4JTuTnSr11+');
    assert.ok(compOf(o, paths.get('ShowReward/RewardGrid')!, 'cc.Mask'));
    assert.equal(grid.useVirtualList, true);
    assert.equal(grid.direction, 0);
    assert.equal(grid.itemCreationMode, 0);
    assert.equal(grid.itemNode.__id__, paths.get('ShowReward/RewardGrid/Content/Slot1'));
    assert.equal(grid.gridCount, SR_COLUMNS);
    assert.equal(grid.gridSpacing, SR_COL_GAP);
    assert.equal(grid.spacing, SR_ROW_GAP);
    // 内容不足一屏（≤10 格）时整块在视口里垂直居中：两排贴着视口顶、下面空 68 会显得「没铺满」
    assert.equal(grid.autoCenter, true, '内容不够高时要整块居中（末行也随之居中）');
    assert.equal(grid.enableItemClickEffect, false);
    assert.equal(grid.enableMouseWheel, true);
    assert.match(PAGE_CODE, /this\.grid\.renderItemFn =/);
    const scroll = o[grid.nativeScrollView.__id__];
    assert.equal(scroll.__type__, 'cc.ScrollView');
    assert.deepEqual(scroll._content, grid.content);
    assert.equal(scroll.cancelInnerEvents, true);
    assert.doesNotMatch(PAGE_CODE, /ShowRewardGrid|TOUCH_END/);
});

test('D7｜首次铺列表等到 start 后，打开时回到顶部', () => {
    const hasViewReady = PAGE_CODE.includes('onViewReady');
    const waitAt = PAGE_CODE.indexOf('await this.nextPopupFrame()');
    assert.ok(hasViewReady || waitAt >= 0, '需通过 onViewReady 或 nextPopupFrame 确保列表安全铺设');
    assert.match(PAGE_CODE, /this\.grid\.scrollToTop\(\)/);
});

test('D10｜只有一行奖励时网格视口抬到框体中心（上下居中），多行回原位', () => {
    const o = loadPrefab();
    const byPath = pathIndex(o);
    const panelIdx = byPath.get('ShowReward/PanelBg')!;
    const gridIdx = byPath.get('ShowReward/RewardGrid')!;
    const panelY = o[panelIdx]._lpos.y;
    const gridY = o[gridIdx]._lpos.y;
    const viewH = uitOf(o, gridIdx)._contentSize.height;
    const grid = compOf(o, gridIdx, '544earF5qRLB4JTuTnSr11+');
    // 视口顶边 204 给标题绶带让了 76 ⇒ 视口中心 204 − 286/2 = 61，比 PanelBg 中心 93 低 32；
    // autoCenter 只在视口内居中 ⇒ 单行会落在框体下半。单行把视口中心挪到 PanelBg 中心：顶边 = 93 + 143 = 236。
    assert.equal(gridY - viewH / 2, 61);
    assert.equal(panelY - (gridY - viewH / 2), 32);
    const liftedY = panelY + viewH / 2;
    assert.equal(liftedY, 236);

    const source = ts.transpileModule(PAGE_SRC, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(source + `
        const page = new exports.ShowRewardPage();
        const pos = { x: -360, y: ${gridY}, z: 0 };
        const node = {
            get position() { return pos; },
            setPosition(x, y, z) { pos.x = x; pos.y = y; pos.z = z; },
            getComponent: () => ({ height: ${viewH} }),
        };
        page.grid = { node, gridCount: ${grid.gridCount} };
        page.panelBg = { position: { y: ${panelY} } };
        page.gridBaseY = ${gridY};
        page.entries = [{}, {}];
        page.centerSingleRowInPanel();
        assert.equal(pos.y, ${liftedY}, '单行：视口中心必须对齐 PanelBg 中心');
        assert.equal(pos.x, -360, '横向位置不动');
        page.entries = Array.from({ length: ${grid.gridCount} }, () => ({}));
        page.centerSingleRowInPanel();
        assert.equal(pos.y, ${liftedY}, '刚好一行满 5 格仍算单行');
        page.entries = Array.from({ length: ${grid.gridCount + 1} }, () => ({}));
        page.centerSingleRowInPanel();
        assert.equal(pos.y, ${gridY}, '两行起回 prefab 视口原位');
        page.entries = [];
        page.centerSingleRowInPanel();
        assert.equal(pos.y, ${gridY}, '空数据不抬');
    `, { exports: {}, assert, require(name: string) {
        if (name === 'cc') return { _decorator: { ccclass: () => (t: unknown) => t, property: () => () => {} } };
        if (name === '../../framework/ui/PopupBase') return { PopupBase: class {} };
        if (name === '../../framework/ui/PopupDef') return { PopupCloseReason: {} };
        if (name === '../../framework/FW') return { FW: {} };
        if (name === '../../vscrollview/VScrollView') return { VirtualScrollView: class {} };
        if (name === './ShowRewardItem') return { ShowRewardItem: class {} };
        if (name === './ShowRewardTexts') return { SHOW_REWARD_TEXTS: {}, showRewardSoundKey: () => '' };
        if (name === './RewardFrames') return { loadRewardGoodsTables: () => ({}) };
        if (name === '../common/RewardEntries') return {};
        if (name === './ShowRewardTable') return {
            SR_PANEL_ENTER_START_SCALE,
            SR_TITLE_ENTER_START_SCALE,
            SR_ENTER_DURATION,
            SR_TITLE_ENTER_DELAY,
            SR_HINT_REVEAL_DELAY,
            showRewardEnterScale: (elapsed: number, duration: number, from: number) => (elapsed >= duration ? 1 : from),
            staggerSecondsOf: () => 0,
        };
        throw new Error('Unexpected dependency: ' + name);
    } });

    // present() 必须先摆好视口再铺列表（refreshList 触发虚拟列表按新视口居中）
    const present = PAGE_CODE.match(/private present\([\s\S]*?\n    \}/);
    assert.ok(present, '读不到 present 方法体');
    const centerAt = present![0].indexOf('this.centerSingleRowInPanel()');
    const refreshAt = present![0].indexOf('this.grid.refreshList(');
    assert.ok(centerAt >= 0 && centerAt < refreshAt, 'present 里要先居中视口，再 refreshList 铺格子');
});

test('同一奖励重复渲染不打断闪光与星点，换槽位才恢复已播终态', () => {
    const dependencies: Record<string, unknown> = {
        cc: { _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} } },
        '../../framework/ui/PopupBase': { PopupBase: class {} },
        '../../framework/ui/PopupDef': { PopupCloseReason: { Close: 0, ClickBlank: 1 } },
        '../../framework/FW': {},
        '../../framework/event/EventMgr': { EventMgr: { instance: { emit() {} } } },
        '../../vscrollview/VScrollView': {}, './ShowRewardItem': {},
        './ShowRewardTexts': {}, './RewardFrames': {},
        '../common/RewardEntries': {
            parseCmdGoodsList: () => [], rewardEntryOf: () => null, sortRewardEntries: (x: unknown[]) => x,
        },
        './ShowRewardTable': { staggerSecondsOf },
        '../common/RewardEntries': {
            parseCmdGoodsList: (raw: unknown) => raw,
            rewardEntryOf: (entry: unknown) => entry,
            sortRewardEntries: (entries: unknown) => entries,
        },
    };
    const source = ts.transpileModule(PAGE_SRC, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(source + `
        const page = new exports.ShowRewardPage();
        page.isPopupOpen = true;
        page.node = { isValid: true };
        page.entries = [{ resId: 1, number: 1 }];
        const pending = [];
        page.scheduleOnce = fn => pending.push(fn);
        let appeared = 0;
        let settled = 0;
        const createItem = () => ({
            dataIndex: -1, render() {}, prepareAppear() {},
            appear() { appeared++; }, settle() { settled++; },
        });
        const item = createItem();
        const node = { getComponent: () => item };
        page.renderItem(node, 0);
        page.renderItem(node, 0);
        for (const fn of pending.splice(0)) fn();
        assert.equal(appeared, 1, '同一奖励只开始一次动画');
        assert.equal(settled, 0, '重复回调不能收掉正在播放的特效');
        page.renderItem(node, 0);
        assert.equal(settled, 0, '同槽重复铺数据不能停掉特效');
        const reused = createItem();
        page.renderItem({ getComponent: () => reused }, 0);
        assert.equal(settled, 1, '换槽位展示已播奖励时直接恢复终态');
        const stale = createItem();
        page.playedAni.clear();
        page.renderItem({ getComponent: () => stale }, 0);
        stale.dataIndex = 1;
        for (const fn of pending.splice(0)) fn();
        assert.equal(appeared, 1, '回收后的旧回调不能播放到新奖励上');
    `, { exports: {}, assert, require(name: string) {
        if (name in dependencies) return dependencies[name];
        throw new Error('Unexpected dependency: ' + name);
    } });
});

test('虚拟槽位回收后，延迟动画不能改变列表管理的 active', () => {
    const exports = {} as typeof import('../assets/script/app/showReward/ShowRewardItem');
    const chain = { delay() { return this; }, to() { return this; }, start() { return this; } };
    class Component {}
    class UIOpacity {}
    const cc = {
        _decorator: {
            ccclass: () => (type: unknown) => type,
            property: () => () => {},
        },
        Component, UIOpacity,
        Color: class {
            r = 0; g = 0; b = 0; a = 0;
            constructor(..._args: unknown[]) {}
            set(r: number, g: number, b: number, a: number) { this.r = r; this.g = g; this.b = b; this.a = a; }
        },
        Tween: { stopAllByTarget() {} },
        tween: () => chain,
        Vec3: class { constructor(public x: number, public y: number, public z: number) {} },
    };
    runInNewContext(ts.transpileModule(ITEM_SRC, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText, { exports, require(name: string) {
        if (name === 'cc') return cc;
        if (name === '../common/RewardItemView') return { RewardItemView: class {} };
        if (name === './ShowRewardTable') return {
            FGUI_FPS, SR_STAR_TRACKS,
            SR_ITEM_APPEAR_START_SCALE,
            SR_ITEM_APPEAR_TOTAL_SECONDS: 0.3,
            showRewardGlowAlpha: () => 1,
            showRewardItemScale: () => 0.2,
            showRewardStarActive: () => true,
            showRewardStarScale: () => 0,
            showRewardStarTravelRatio: () => 0,
        };
        throw new Error(`Unexpected dependency: ${name}`);
    } });
    const item = new exports.ShowRewardItem();
    const node = { active: true, setScale() {} };
    const rewardNode = { active: true };
    Object.assign(item, {
        node, opacity: { opacity: 255 }, glow: { node: { active: false }, color: {} },
        rewardItem: { node: rewardNode },
    });
    item.prepareAppear();
    assert.equal(item.opacity.opacity, 0);
    assert.equal(rewardNode.active, false, '待播时奖励按钮不可点击');
    assert.equal(node.active, true, '等待动画时仍由列表控制激活状态');
    node.active = false;
    item.appear();
    assert.equal(item.opacity.opacity, 255);
    assert.equal(rewardNode.active, true, '开始显示时恢复奖励按钮');
    assert.equal(node.active, false, '旧动画不能重新激活已回收槽位');
    item.settle();
    assert.equal(node.active, false);
    assert.equal(item.opacity.opacity, 255);
});

test('D8｜Item：动画由 update(dt) 状态机推进（复用槽位不会画上一格轨迹）', () => {
    assert.ok(/this\.appearing = false/.test(ITEM_SRC), 'stopAnim 要停止 update 推进');
    assert.ok(/applyAppearFrame\(this\.appearElapsed\)/.test(ITEM_SRC), 'update 应按 elapsed 写帧');
    assert.equal(/\btween\s*\(/.test(ITEM_SRC), false, '出现动画不再走 tween');
    assert.ok(/SR_STAR_TRACKS\[i\]/.test(ITEM_SRC), '轨迹必须按序取表');
    assert.ok(/resetAppear\(\): void \{\n\s+this\.stopAnim\(\);/.test(ITEM_CODE), 'resetAppear 先停动画');
    assert.equal(/new Color\(current/.test(ITEM_CODE), false, '逐帧改色必须复用 scratch Color，避免每帧分配');
    // `resetAppear` 必须把 5 星摆回 `track.from`（与 C8 的 prefab 静置位是同一组数字）
    assert.ok(/star\.node\.setPosition\(track\.from\[0\], track\.from\[1\], 0\)/.test(ITEM_SRC));
    // 不许写 `off(...)`（规则 71：会中断销毁链）
    assert.ok(!/\.off\s*\(/.test(ITEM_CODE));
    assert.ok(!/\.off\s*\(/.test(PAGE_CODE));
});

test('D9｜错峰等待期先隐藏，虚拟列表持有槽位显隐', () => {
    // ① 待播态：起手态就位但整格隐藏，不许露出 0.2 倍的发光小方块
    const prepare = ITEM_CODE.match(/prepareAppear\(\): void \{([\s\S]*?)\n    \}/);
    assert.ok(prepare, '读不到 prepareAppear 方法体');
    assert.ok(/this\.resetAppear\(\)/.test(prepare![1]), '待播态必须复用起手态');
    assert.ok(/this\.opacity\.opacity = 0/.test(prepare![1]), '待播态必须整格隐藏');

    // ② appear 先恢复透明度，active 由列表管理。
    const appear = ITEM_CODE.match(/appear\(\): void \{([\s\S]*?)\n    \}/);
    assert.ok(appear, '读不到 appear 方法体');
    const activateAt = appear![1].indexOf('this.opacity.opacity = 255');
    const startAt = appear![1].indexOf('this.resetAppear()');
    assert.ok(activateAt >= 0 && startAt > activateAt, '必须先恢复透明度再起动画');

    // ③ settle：停动画 + 整格还原 + 闪光/5 星收掉 + 恢复可见
    const settle = ITEM_CODE.match(/settle\(\): void \{([\s\S]*?)\n    \}/);
    assert.ok(settle, '读不到 settle 方法体');
    assert.ok(/this\.stopAnim\(\)/.test(settle![1]));
    assert.ok(/this\.node\.setScale\(1, 1, 1\)/.test(settle![1]));
    assert.ok(/this\.glow\.node\.active = false/.test(settle![1]), '终态必须收掉闪光');
    assert.ok(/star\.node\.active = false/.test(settle![1]), '终态必须收掉 5 星');
    assert.ok(/this\.opacity\.opacity = 255/.test(settle![1]), '终态必须恢复可见');

    // ④ Page：复用到不同奖励时恢复终态，同槽刷新保留特效。
    const render = PAGE_CODE.match(/private renderItem\(node: Node, dataIndex: number\): void \{([\s\S]*?)\n    \}/);
    assert.ok(render, '读不到 renderItem 方法体');
    const body = render![1];
    assert.ok(/item\.prepareAppear\(\)/.test(body), '铺数据后必须先隐藏');
    assert.ok(/item\.appear\(\)/.test(body));
    assert.match(body, /if \(!sameEntry\) item\.settle\(\);/);

    assert.doesNotMatch(ITEM_CODE, /this\.node\.active\s*=/, '槽位 active 由列表管理');

    // ⑤ 关窗取消排队回调并清空槽位（缓存复用不留隐藏态 / 半截动画）
    assert.ok(/this\.unscheduleAllCallbacks\(\)/.test(PAGE_CODE), '关窗要取消错峰回调');
    assert.ok(/this\.grid\.refreshList\(0\)/.test(PAGE_CODE), '关窗要清空槽位');
});

// ============================================================
// E. 文案 + 音效
// ============================================================

test('E1｜提示文案 = 蓝湖设计稿 `<text n11>` 字面量（`mL.json` 里没有这条 ⇒ 不许去表里找）', () => {
    assert.equal(SHOW_REWARD_TEXTS.hint, '点击空白处关闭');
    const ml = JSON.parse(readFileSync('assets/remoteRef/mL.json', 'utf8')) as { k: string[]; v: unknown[][] };
    assert.ok(Array.isArray(ml.v), 'mL.json 应是列式表');
    const hit = JSON.stringify(ml).includes(SHOW_REWARD_TEXTS.hint);
    assert.equal(hit, false, 'FGUI 原稿这句**不在** mL.json 里；哪天进了表，这条守卫就该改成查表');
});

test('E2｜音效 key 必须在 `audioConfig.json` 里，且 mp3 真在磁盘上', () => {
    const cfg = JSON.parse(readFileSync('assets/remoteRef/audioConfig.json', 'utf8')) as Array<{ key: string; value: string }>;
    assert.ok(Array.isArray(cfg), 'audioConfig.json 是 `[{key,value}]` 数组');
    const byKey = new Map(cfg.map((r) => [r.key, r.value]));
    for (const key of Object.values(SHOW_REWARD_SOUNDS)) {
        const value = byKey.get(key);
        assert.ok(value, `audioConfig 里没有音效「${key}」（AudioMgr 会静默 return null）`);
        const rel = value!.replace('resources://', '');
        assert.ok(existsSync(assetPath(`${rel}.mp3`)), `${rel}.mp3 不在磁盘上`);
    }
    assert.equal(showRewardSoundKey(true), SHOW_REWARD_SOUNDS.coin);
    assert.equal(showRewardSoundKey(false), SHOW_REWARD_SOUNDS.reward);
    // 非布尔（服务端可能给 0/1）也要走奖励音效而不是铜钱
    assert.equal(showRewardSoundKey(undefined), SHOW_REWARD_SOUNDS.reward);
    assert.equal(showRewardSoundKey(null), SHOW_REWARD_SOUNDS.reward);
    assert.equal(showRewardSoundKey(0), SHOW_REWARD_SOUNDS.reward);
});

// ============================================================
// F. 全局入口接线 + 反向守卫
// ============================================================

test('F1｜`FW.showReward` 是可注入出口，`FW.ShowReward` 只做转交（框架层不反向依赖 app）', () => {
    assert.ok(/static showReward: \(goods: CmdGoods\[\], isGold: boolean, soundKey\?: string\) => void = \(\) => \{ \};/.test(FW_SRC),
        '缺可注入的 FW.showReward 空实现');
    const body = FW_SRC.slice(FW_SRC.indexOf('static ShowReward('));
    assert.ok(/FW\.showReward\(tlCmdGoods \?\? \[\], !!param\?\.isGold, param\?\.soundKey\)/.test(body), 'ShowReward 应转交并归一化参数');
    assert.ok(/param\?: \{ isGold\?: boolean; soundKey\?: string \}/.test(body), '音效参数应保持可选');
    // 框架层不许 import app 层
    assert.ok(!/from '\.\.\/app\//.test(FW_SRC), 'framework 层不得反向 import app');
});

test('F2｜组合根把出口接到奖励弹窗队列入口（串行展示且允许多开）', () => {
    assert.ok(/import \{ showRewardQueued \} from '\.\.\/showReward\/ShowRewardLauncher';/.test(BOOTSTRAP_SRC));
    assert.ok(/FW\.showReward = \(goods, isGold, soundKey\) =>/.test(BOOTSTRAP_SRC), '组合根要注入实现');
    assert.ok(/showRewardQueued\(goods, \{ isGold, soundKey \}\)/.test(BOOTSTRAP_SRC), '出口要经奖励队列排队');
    const launcher = readFileSync('assets/script/app/showReward/ShowRewardLauncher.ts', 'utf8');
    assert.ok(/new ShowRewardQueue\(/.test(launcher), '队列宿主统一由 launcher 持有');
    assert.ok(/export async function openShowRewardWindow/.test(launcher), 'launcher 统一承载奖励窗打开策略');
    assert.ok(/ShowRewardPage\.open\(\{[\s\S]*?allowMultiple: true/.test(launcher), '队列弹窗不与其他奖励窗争单实例');
    assert.ok(/openShowRewardWindow\(\{[\s\S]*?onClose: finish/.test(launcher), 'launcher 负责在关闭后继续排空队列');
    // 注入点必须与 showTip / playSound 同处（都在 onLoad 里、且早于导航）
    const onLoadAt = BOOTSTRAP_SRC.indexOf('onLoad(): void {');
    const bindAt = BOOTSTRAP_SRC.indexOf('this.configurePresentation();');
    const navAt = BOOTSTRAP_SRC.indexOf('manager.navigate(');
    assert.ok(onLoadAt > 0 && bindAt > onLoadAt && bindAt < navAt, '注入必须在 navigate 之前');
});

test('F3｜两处历史缺口已换成真调用（庆典 `cmdCelebrationGetTargetReward` / 首充领取）', () => {
    assert.ok(/FW\.ShowReward\(rsp\?\.tlCmdGoods \?\? \[\]\)/.test(CELEB_SRC), '庆典领取应弹奖励');
    assert.ok(/import \{ FW \} from '\.\.\/\.\.\/framework\/FW';/.test(CELEB_SRC));
    assert.ok(/FW\.ShowReward\(goods\)/.test(FIRST_SRC), '首充领取应弹奖励');
    assert.ok(/import \{ FW \} from '\.\.\/\.\.\/framework\/FW';/.test(FIRST_SRC));
    // 首充的老端口径是 `if (rsp.tlCmdGoods)`，且只在成功时弹
    assert.ok(/if \(ret && goods\) FW\.ShowReward\(goods\);/.test(FIRST_SRC), '首充应判空 + 判 ret');
    // 两个 Repository 都不许 import 视图类（只走可注入出口）
    for (const [name, src] of [['CelebrationRepository', CELEB_SRC], ['FirstRechargeRepository', FIRST_SRC]] as const) {
        assert.ok(!/from '\.\.\/showReward\//.test(src), `${name} 不该直接 import 视图`);
        assert.ok(!/PopupManager|PopupBase/.test(src), `${name} 不该直接碰弹窗栈`);
    }
    // 「本工程还没做奖励飘字」这类占位注释必须已经消失
    assert.ok(!/本工程还没做奖励飘字/.test(CELEB_SRC));
    assert.ok(!/奖励弹窗后续补/.test(FIRST_SRC));
});

test('F4｜反向守卫：`HeadGridList` 的死回调 + 错误滚动模型都不许回归', () => {
    // ① 死回调：`onItemClick` 必须**真的被调用**（此前只声明不调用 ⇒ 换头像点一格选不中）
    assert.ok(/this\.onItemClick\?\.\(dataIndex\)/.test(HEAD_SRC), 'onItemClick 必须被调用（死回调回归）');
    assert.ok(/private onSlotTap\(slot: number\): void/.test(HEAD_SRC), '缺 onSlotTap');
    assert.ok(/slots\[i\]\.on\(Button\.EventType\.CLICK, this\.onSlotButtonClick, this\)/.test(HEAD_SRC),
        '槽位要绑 Button CLICK 并用命名处理器');
    assert.ok(!/slots\[i\]\.on\(Node\.EventType\.TOUCH_END/.test(HEAD_CODE), '槽位已挂 cc.Button，不再退回 TOUCH_END');
    // ② 滚动模型：禁 Content 位移
    assert.ok(!/applyScroll/.test(HEAD_CODE), '不该有 applyScroll（旧模型的病灶）');
    assert.ok(!/this\.content\.setPosition\(/.test(HEAD_CODE), '禁让 Content 位移');
    assert.ok(/Math\.floor\(i \/ this\.columns\)/.test(HEAD_SRC), '必须用窗口式公式（列数从 Grid Layout 读）');
    assert.ok(/_slotDataIndex\[i\] = has \? dataIndex : -1;/.test(HEAD_SRC), '无条件写数据下标');
    const cleanup = HEAD_CODE.match(/protected onDestroy\(\): void \{[\s\S]*?\n    \}/)?.[0] ?? '';
    assert.doesNotMatch(HEAD_CODE.replace(cleanup, ''), /\.off\s*\(/, '禁在复用、渲染期间摘监听');
    assert.equal(cleanup.match(/\.off\(/g)?.length, 5);
    for (const event of ['TOUCH_START', 'TOUCH_MOVE', 'TOUCH_END', 'TOUCH_CANCEL']) {
        const bind = HEAD_CODE.split('\n').find(line => line.includes('this.node.on(Node.EventType.' + event + ','));
        assert.ok(bind && cleanup.includes(bind.trim().replace('.on(', '.off(')), event);
    }
    assert.match(cleanup, /if \(!node\.isValid\) continue;\s*node\.off\(Button\.EventType\.CLICK, this\.onSlotButtonClick, this\)/);
});

test('F5｜反向守卫：`ShowRewardPage.prefabPath` 与磁盘目录大小写一致（真机 resources.load 大小写敏感）', () => {
    const m = PAGE_SRC.match(/static prefabPath = '([^']+)'/);
    assert.ok(m, '缺 static prefabPath');
    assert.equal(m![1], 'ui/ShowReward/ShowReward');
    assert.ok(existsSync(assetPath(`${m![1]}.prefab`)), `磁盘上没有 assets/resources/${m![1]}.prefab`);
    // `.prefab.meta` 的 uuid 也要在（生成器会写，改名后重建不会静默失配）
    assert.ok(prefabUuid(PREFAB).length > 0);
});
