import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
    CARD_FRAGMENT_FX_ARTS,
    RACE_EXP_FX_ART,
    RACE_EXP_ICON_PREFIX,
    cardFragmentColorIndex,
    rewardFxIconPathOf,
    rewardFxIconQueryOf,
    type IFxCardLevelUpRow,
    type IFxItemRow,
} from '../assets/script/app/common/RewardFxArt';

/**
 * 用户 2026-12-07（第 125 批）：
 *
 *   > 「随机格 和 固定格开出的 种族经验 和 卡牌碎片的粒子喷射动画优化」
 *   > 「1.任何种族经验都只用【种族经验球_随机】icon，动画不再细分 icon，只有奖励弹窗内细分」
 *   > 「2.任何卡牌碎片都只用 卡牌碎片 的颜色（对应自己品阶的颜色，绿蓝紫金），
 *   >   不再使用自己的头像碎片 icon，只有奖励弹窗内细分」
 *
 * 分三层验：
 *  ① 判据（种族经验 / 卡牌碎片各走哪一支、其余原样）；
 *  ② 边界（品阶脏值、非法 resId、表缺失 ⇒ 不改而不是抛错）；
 *  ③ 真表（`item` + `cardLevelUp` 当前快照：每个碎片按品阶取对色、每个经验都归一，
 *    且返回的图在本工程里真实存在）。
 */

// ============================================================
// ① 判据
// ============================================================

const items: IFxItemRow[] = [
    { resId: 7, icon: null, quality: null },
    { resId: 9, icon: null, quality: null },
    { resId: 16000, name: '通用兵种经验', icon: null, quality: null },
    { resId: 16003, name: '花果兵种经验', icon: 'icons/item/种族经验球_花果', quality: 3 },
    { resId: 16004, name: '蘑菇兵种经验', icon: 'icons/item/种族经验球_蘑菇', quality: 3 },
    { resId: 16007, name: '熊猫人武僧卷轴', icon: 'icons/item/图标_兵书双刀傀儡', quality: 3 },
    { resId: 10010, name: '随机种族经验值', icon: 'icons/item/种族经验球_随机', quality: 3 },
    { resId: 18000, name: '英雄·通用', icon: 'icons/item/图标_通用英雄升星材料橙', quality: 5 },
    { resId: 18001, name: '天赋石', icon: 'icons/common/图标_突破丹', quality: 1 },
    { resId: 18002, name: '金矿', icon: 'icons/item/请神马面碎片', quality: 1 },
    { resId: 18005, name: '火焰树妖碎片', icon: 'icons/item/火焰树妖碎片', quality: 2 },
    { resId: 18009, name: '吞噬大嘴花碎片', icon: 'icons/item/吞噬大嘴花碎片', quality: 4 },
    { resId: 18015, name: '玛法碎片', icon: 'icons/item/玛法碎片', quality: 3 },
    { resId: 13001, name: '幽光短剑碎片', icon: 'icons/item/幽光短剑碎片', quality: 5 },
    { resId: 10908, name: '银钥匙碎片', icon: 'icons/item/图标_银钥匙碎片', quality: 4 },
    { resId: 19301, name: '章节1掉落池', icon: 'icons/item/卡牌碎片_蓝色', quality: 1 },
];

const levelRows: IFxCardLevelUpRow[] = [
    { costCardID: 18005, costArmyLevelID: 16003, costGeneralLevelID: 16000 },
    { costCardID: 18009, costArmyLevelID: 16004, costGeneralLevelID: 16000 },
    { costCardID: 18015, costArmyLevelID: 16003, costGeneralLevelID: 16000 },
];

const query = rewardFxIconQueryOf(items, levelRows);

test('种族经验：升级消耗的经验 id（含通用经验）一律归一成「种族经验球_随机」', () => {
    for (const resId of [16000, 16003, 16004]) {
        assert.equal(rewardFxIconPathOf(resId, query), RACE_EXP_FX_ART, `resId ${resId}`);
    }
});

test('种族经验：表里 icon 落在「种族经验球_」这一族、但升级表没配的也归一', () => {
    // 10010 的 icon 本来就是 `种族经验球_随机`，归一后仍是同一张（不该反过来变成空）。
    assert.equal(rewardFxIconPathOf(10010, query), RACE_EXP_FX_ART);
    // 只靠 icon 族命中的情形（升级表里没有它）。
    const onlyIcon = rewardFxIconQueryOf(
        [{ resId: 16099, icon: 'icons/item/种族经验球_新种族', quality: 1 }], []);
    assert.equal(rewardFxIconPathOf(16099, onlyIcon), RACE_EXP_FX_ART);
});

test('种族经验：兵书卷轴 / 天赋石不是经验，必须原样用自己的图', () => {
    assert.equal(rewardFxIconPathOf(16007, query), '');
});

test('卡牌碎片：品阶 1/2/3/4 依次落绿 / 蓝 / 紫 / 金', () => {
    assert.equal(rewardFxIconPathOf(18001, query), CARD_FRAGMENT_FX_ARTS[0]);
    assert.equal(rewardFxIconPathOf(18005, query), CARD_FRAGMENT_FX_ARTS[1]);
    assert.equal(rewardFxIconPathOf(18015, query), CARD_FRAGMENT_FX_ARTS[2]);
    assert.equal(rewardFxIconPathOf(18009, query), CARD_FRAGMENT_FX_ARTS[3]);
});

test('卡牌碎片：四张统一图就是「绿蓝紫金」这个顺序（下标 = 品阶 - 1）', () => {
    assert.deepEqual([...CARD_FRAGMENT_FX_ARTS], [
        'icons/item/卡牌碎片_绿色',
        'icons/item/卡牌碎片_蓝色',
        'icons/item/卡牌碎片_紫色',
        'icons/item/卡牌碎片_金色',
    ]);
});

test('不是卡牌碎片的一律原样：英雄升星材料 / 装备碎片 / 钥匙碎片 / 掉落池 / 钱包', () => {
    for (const resId of [18000, 13001, 10908, 19301, 7, 9]) {
        assert.equal(rewardFxIconPathOf(resId, query), '', `resId ${resId} 不该被归一化`);
    }
});

// ============================================================
// ② 边界
// ============================================================

test('品阶脏值：0 / 负数 / 非数字取绿，5 以上取金（不越界）', () => {
    assert.equal(cardFragmentColorIndex(1), 0);
    assert.equal(cardFragmentColorIndex(4), 3);
    assert.equal(cardFragmentColorIndex(0), 0);
    assert.equal(cardFragmentColorIndex(-3), 0);
    assert.equal(cardFragmentColorIndex(Number.NaN), 0);
    assert.equal(cardFragmentColorIndex('abc'), 0);
    assert.equal(cardFragmentColorIndex(5), 3);
    assert.equal(cardFragmentColorIndex(999), 3);
    // 表里缺 quality 的碎片也不能变成空粒子。
    const noQuality = rewardFxIconQueryOf([{ resId: 18077, icon: null }], [{ costCardID: 18077 }]);
    assert.equal(rewardFxIconPathOf(18077, noQuality), CARD_FRAGMENT_FX_ARTS[0]);
});

test('非法 resId / 缺判据 ⇒ 返回空串（调用方退回原图，不抛错）', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'x', null, undefined]) {
        assert.equal(rewardFxIconPathOf(bad, query), '', String(bad));
    }
    assert.equal(rewardFxIconPathOf(18009, null), '');
    assert.equal(rewardFxIconPathOf(18009, undefined), '');
});

test('两张表都缺 ⇒ 判据是空集，什么都不归一（动画照常播原图）', () => {
    const empty = rewardFxIconQueryOf(null, null);
    assert.equal(empty.cardItemIds.size, 2); // 基础卡 18001 / 18002 是点名的常量，不依赖表
    assert.equal(empty.raceExpIds.size, 0);
    assert.equal(rewardFxIconPathOf(16003, empty), '');
    assert.equal(rewardFxIconPathOf(18003, empty), '');
});

test('经验 id 只认升级表里那两列，脏值（0 / 空）不入集合', () => {
    const dirty = rewardFxIconQueryOf([], [{ costArmyLevelID: 0, costGeneralLevelID: null }]);
    assert.equal(dirty.raceExpIds.size, 0);
});

// ============================================================
// ③ 真表快照（表改了会先在这里红）
// ============================================================

/** `assets/remoteRef/item.json` 当前是**未压缩数组**（不是 `{k,v}`）。 */
function realItemRows(): IFxItemRow[] {
    return JSON.parse(readFileSync('assets/remoteRef/item.json', 'utf8')) as IFxItemRow[];
}

/** `assets/remoteRef/cardLevelUp.json` 是 `{k,v}` 压缩形状。 */
function realLevelRows(): IFxCardLevelUpRow[] {
    const table = JSON.parse(readFileSync('assets/remoteRef/cardLevelUp.json', 'utf8')) as {
        k: string[];
        v: unknown[][];
    };
    return table.v.map((row) => {
        const at = (name: string): unknown => row[table.k.indexOf(name)];
        return { costCardID: at('costCardID'), costArmyLevelID: at('costArmyLevelID'), costGeneralLevelID: at('costGeneralLevelID') };
    });
}

const realQuery = rewardFxIconQueryOf(realItemRows(), realLevelRows());
const realItems = realItemRows();

test('真表：每个卡牌碎片（含民兵 / 金矿）都按自己品阶取到色，且路径指向真实图片', () => {
    const colored: number[] = [];
    for (const resId of realQuery.cardItemIds) {
        const row = realItems.find((one) => Number(one.resId) === Number(resId));
        const path = rewardFxIconPathOf(resId, realQuery);
        const expected = CARD_FRAGMENT_FX_ARTS[cardFragmentColorIndex(row?.quality)];
        assert.equal(path, expected, `碎片 ${resId}（quality ${String(row?.quality)}）取错颜色`);
        assert.ok(existsSync(`assets/bundles/main-pages/${path}.png`), `碎片 ${resId} 的统一图不存在：${path}`);
        colored.push(resId);
    }
    assert.ok(colored.length >= 30, `真表只扫到 ${colored.length} 个卡牌碎片，判据可能漏了整段`);
});

test('真表：升级消耗的种族经验全部归一，且统一图真实存在', () => {
    assert.ok(realQuery.raceExpIds.size >= 5, `只扫到 ${realQuery.raceExpIds.size} 个经验 id`);
    for (const resId of realQuery.raceExpIds) {
        assert.equal(rewardFxIconPathOf(resId, realQuery), RACE_EXP_FX_ART, `resId ${resId}`);
    }
    assert.ok(existsSync(`assets/bundles/main-pages/${RACE_EXP_FX_ART}.png`));
    assert.equal(RACE_EXP_FX_ART.startsWith(RACE_EXP_ICON_PREFIX), true);
});

test('真表：装备碎片 / 钥匙碎片 / 掉落池 / 钱包 / 图纸都不在归一化范围', () => {
    // 13001 幽光短剑碎片（品质 5）、10908 银钥匙碎片、19301 章节掉落池（图已是卡牌碎片_蓝色）
    // 都不是「卡牌碎片」—— 用户要的是卡牌碎片，不是所有带「碎片」二字的道具。
    for (const resId of [13001, 10908, 19301, 7, 9, 10011]) {
        assert.equal(rewardFxIconPathOf(resId, realQuery), '', `resId ${resId}`);
    }
});

// ============================================================
// 落点：归一化必须真的接在「随机格 + 固定格」两条动画通路上
// ============================================================

/**
 * 用户 2026-12-08（第 149 批）：
 *   > 「随机格和固定格的奖励 icon 合并 svn 冲突又变成各用各的（具体的卡牌碎片和种族经验），
 *   >   应该是统一 种族随机经验 icon 和 随机卡牌碎片」
 *
 * 上一批（第 125 批）把判据做对了，但**落点**被合并冲掉过一次：`collectRewardIcons` 又回去读
 * 「这个 resId 自己的图」的缓存，于是随机格喷一堆具体碎片、固定格又是另一套。
 * 这两条路都从 `MainTerritoryMap.collectRewardIcons` 出发（`playCellGains` / `runChestOpening`），
 * 所以只需守住那一个函数；再守一手「具体图那条支不许被顺手归一化」（碎片满级徽标要头像）。
 */

// 换行统一成 LF：方法体是按 `\n    }\n` 截的，文件是 CRLF 就一条都截不出来。
const MAP_SRC = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8').replace(/\r\n/g, '\n');

/** 截一个方法体：从签名起，到下一个 4 空格缩进的 `}`（同级方法结束）。 */
function methodBodyOf(source: string, signature: string): string {
    const at = source.indexOf(signature);
    assert.ok(at > 0, `找不到方法签名：${signature}`);
    const end = source.indexOf('\n    }\n', at);
    assert.ok(end > at, `方法体没闭合：${signature}`);
    return source.slice(at, end);
}

test('★★落点：随机格与固定格的动画图标同走 `collectRewardIcons`（唯一汇聚点）', () => {
    const cell = methodBodyOf(MAP_SRC, 'private async playCellGains(');
    const chest = methodBodyOf(MAP_SRC, 'private async runChestOpening(');
    assert.match(cell, /this\.collectRewardIcons\(/, '随机格喷发必须经由汇聚点取图');
    assert.match(chest, /this\.collectRewardIcons\(/, '固定格开箱必须经由汇聚点取图');
});

test('★★`collectRewardIcons` 取的是归一图，不是「各自的原图」', () => {
    const body = methodBodyOf(MAP_SRC, 'private async collectRewardIcons(');
    assert.match(body, /this\.ensureFxIcon\(/, '没有走 `ensureFxIcon` ⇒ 各用各的图');
    assert.match(body, /this\.fxIcons\.get\(/, '帧必须取自归一缓存 `fxIcons`');
    assert.doesNotMatch(body, /this\.rewardIcons\.get\(/, '`rewardIcons` 是具体图缓存，动画不许取它');
});

test('★★随机格喷发：`setGainIcon` 用同一批 entries 的帧，不许回读具体图缓存', () => {
    const body = methodBodyOf(MAP_SRC, 'private async playCellGains(');
    assert.match(body, /this\.mapView\.setGainIcon\(/, '喷发要设图');
    assert.doesNotMatch(body, /this\.rewardIcons\.get\(/, '回读 `rewardIcons` 会让粒子又显示具体碎片头像');
    assert.match(body, /entry\.frame/, '图必须来自 entries（与飞出图标同源）');
});

test('★★归一图必须补 `/spriteFrame` 再 load（否则粒子全空、只在日志里留一行 warn）', () => {
    const body = methodBodyOf(MAP_SRC, 'private async ensureFxIcon(');
    assert.match(body, /spriteFramePathOf\(fxPath\)/,
        '`rewardFxIconPathOf` 返回的是图路径，`assets.load` 要帧路径 —— 少了 `/spriteFrame` 加载全失败');
});

test('★★归一图按**路径**缓存：4 个种族的经验不该各加载一遍', () => {
    const body = methodBodyOf(MAP_SRC, 'private ensureFxArtFrame(');
    assert.match(body, /this\.fxArtFrames\.get\(path\)/, '键必须是路径');
    assert.match(body, /this\.assets\.load\(path, SpriteFrame\)/);
    assert.ok(MAP_SRC.includes('private readonly rewardIcons = new Map<number, SpriteFrame | null>();'),
        '具体图缓存要还在（碎片满级徽标靠它）');
    assert.ok(MAP_SRC.includes('private readonly fxIcons = new Map<number, SpriteFrame | null>();'),
        '要有一份独立的 `fxIcons`（动画口径）');
    assert.ok(MAP_SRC.includes('private readonly fxArtFrames = new Map<string, Promise<SpriteFrame | null>>();'),
        '要有按路径的 Promise 缓存');
});

test('★★具体图那一支保持原样：碎片满级徽标 / 弹窗细分仍要具体头像', () => {
    const badge = methodBodyOf(MAP_SRC, 'private async playHeroBadges(');
    assert.match(badge, /this\.ensureRewardIcon\(/, '满级徽标要具体碎片图');
    assert.match(badge, /this\.rewardIcons\.get\(/, '满级徽标的卡面取自具体图缓存');
    assert.doesNotMatch(badge, /rewardFxIconPathOf|ensureFxIcon/,
        '徽标一旦走归一 → 所有碎片都变成同一张品阶图，读不出「哪个英雄」');

    const concrete = methodBodyOf(MAP_SRC, 'private async ensureRewardIcon(');
    assert.doesNotMatch(concrete, /rewardFxIconPathOf|ensureFxIcon/,
        '具体图口径里不许插归一化（会连带污染徽标与弹窗）');
    assert.match(concrete, /resBarIconSpritePath\(/, '具体图仍走资源栏那条路径真源');
});

test('★★动画归一判据只读一次表（item + cardLevelUp）', () => {
    const body = methodBodyOf(MAP_SRC, 'private ensureFxIconQuery(');
    assert.match(body, /this\.refRows<IItemRefRow>\(ITEM_TABLE\)/);
    assert.match(body, /this\.refRows<IFxCardLevelUpRow>\(CARD_LEVEL_UP_TABLE\)/);
    assert.match(body, /this\.fxIconQueryPending/, '必须缓存 Promise，否则每种奖励都重读两张表');
});
