import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    applyPvpQualityBonus,
    drawPvpTile,
    getPvpQualityBonuses,
    ZCPvpTileType,
    type ZCPvpDrawRarity,
    type ZCPvpTileConfig,
} from '../assets/script/app/zcds/model/ZCPvpTileRules';
import {
    countBarracksRarities,
    resolvePvpQualityBonusRateFor,
    resolvePvpQualityBonusRates,
    type ZCPvpQualityBonusRule,
} from '../assets/script/app/zcds/model/ZCPvpQualityBonus';
import {
    getPlayerDeck,
    ZCCardRarity,
    ZCCardType,
    type ZCDeckCard,
} from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { parsePvpQualityBonuses } from '../assets/script/app/zcds/model/ZCPvpTableParser';
import {
    compilePvpTables,
    loadPvpTables,
    type ZCPvpTables,
} from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { ZC_RUNTIME_TABLE_NAMES } from '../assets/script/app/zcds/application/ZCRuntimePrecompiler';
import { ZC_RUNTIME_CONFIG } from '../assets/script/app/zcds/model/ZCRuntimeConfigStore';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { configureZCMap, ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { captureZCMatchConfig, type ZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { buildLineupQualityBonusView, qualityBonusPercent } from '../assets/script/app/card/LineupQualityBonus';
import { CARD_LINEUP_TEXTS } from '../assets/script/app/card/CardLineupTexts';
import type { ZCPvpRarityModifier } from '../assets/script/app/zcds/model/ZCPvpTileRules';

/**
 * 上阵品质会改变地块抽卡概率（2026-12-21）。
 *
 * 用户口径：
 *   - 上阵兵营卡达到品质档位时，该品质基础概率（权重/总权重）×（1 + bonusRate）；
 *   - 史诗 3 张 +50%、5 张累计 +100%；传说 2 张 +100%、4 张累计 +200%；取最高已达档；
 *   - 有空档先扣空、空不够顺延扣绿；绿扣到 0 剩余作废，不扣蓝；
 *   - 既无空也无绿（如 10004 高级兵营 紫 0.9 / 金 0.1）时紫从金扣、金从紫扣，同时触发相抵；
 *   - 只统计玩家已保存的 8 个上阵位里的兵营卡（金矿/主城等不参与），只对玩家生效；
 *   - 两个入口（阵容页 TopBar / 布阵页 Footer）打开同一个品质加成弹窗，实时展示当前已上阵数量与生效档位。
 */

const TABLE_NAMES = [
    'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
    'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
    'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
    'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpQualityBonus',
];

function refRows(name: string): Array<Record<string, any>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source as Array<Record<string, any>>;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

const REAL_RULES = parsePvpQualityBonuses(refRows('pvpQualityBonus'));
const REAL_TABLES = Object.fromEntries(TABLE_NAMES.map((name) => [name, refRows(name)])) as unknown as ZCPvpTables;
loadPvpTables(REAL_TABLES);

function barracks(id: string, rarity: ZCCardRarity, type: ZCCardType = ZCCardType.Barracks): ZCDeckCard {
    return { id, name: id, type, rarity } as ZCDeckCard;
}

/** 取真卡作模板（带 traits/unitId 等完整字段），只改 id / rarity / type，避免模型编译缺列。 */
function realCard(id: string, rarity: ZCCardRarity, type: ZCCardType = ZCCardType.Barracks): ZCDeckCard {
    const template = getPlayerDeck().find((card) => card.type === ZCCardType.Barracks) ?? getPlayerDeck()[0];
    assert.ok(template, '真表应有玩家卡牌');
    return { ...template, id, rarity, type };
}

/** 确定性 LCG：同一颗种子两次跑逐位一致，避免概率断言偶发飘。 */
function createRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

function tileOf(type: ZCPvpTileType, weights: Readonly<Record<ZCPvpDrawRarity, number>>) {
    return {
        [type]: {
            type,
            name: 'test',
            price: 100,
            rarityWeights: weights,
            eligibleCardTypes: [ZCCardType.Barracks],
        },
    } as unknown as Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>;
}

// ============================================================================
// 一、配表：PVP-地块 新分页「品质加成」→ remoteRef/pvpQualityBonus.json
// ============================================================================

test('配表「品质加成」四档：史诗 3/5、传说 2/4，真表与源行一致', () => {
    assert.deepEqual(REAL_RULES, [
        { rarity: 3, requireCount: 3, bonusRate: 0.5, sort: 1 },
        { rarity: 3, requireCount: 5, bonusRate: 1, sort: 2 },
        { rarity: 4, requireCount: 2, bonusRate: 1, sort: 3 },
        { rarity: 4, requireCount: 4, bonusRate: 2, sort: 4 },
    ] as ZCPvpQualityBonusRule[]);
    assert.deepEqual(getPvpQualityBonuses(), REAL_RULES, '运行时读到的档位与真表一致');
});

test('编译与预编译名单都带上 pvpQualityBonus', () => {
    assert.equal(ZC_RUNTIME_TABLE_NAMES.includes('pvpQualityBonus'), true);
    assert.ok(ZC_RUNTIME_TABLE_NAMES.indexOf('pvpQualityBonus') === ZC_RUNTIME_TABLE_NAMES.indexOf('pvpTile') + 1);
    const compiled = compilePvpTables(REAL_TABLES);
    assert.deepEqual(compiled.qualityBonuses, REAL_RULES);
    const empty = compilePvpTables({ ...REAL_TABLES, pvpQualityBonus: [] });
    assert.deepEqual(empty.qualityBonuses, [], '缺表按空配置处理，不报错');
});

test('档位解析：只认紫/金、数量≥1、加成率>0、同品质同档不重复', () => {
    assert.throws(() => parsePvpQualityBonuses([{ rarity: 2, requireCount: 3, bonusRate: 0.5, sort: 1 }]), /rarity/);
    assert.throws(() => parsePvpQualityBonuses([{ rarity: 3, requireCount: 0, bonusRate: 0.5, sort: 1 }]), /requireCount/);
    assert.throws(() => parsePvpQualityBonuses([{ rarity: 3, requireCount: 3, bonusRate: 0, sort: 1 }]), /bonusRate/);
    assert.throws(() => parsePvpQualityBonuses([
        { rarity: 3, requireCount: 3, bonusRate: 0.5, sort: 1 },
        { rarity: 3, requireCount: 3, bonusRate: 1, sort: 2 },
    ]), /重复/);
});

test('档位解析：sort 缺省按 requireCount，输出按品质升序、需要数量升序', () => {
    const parsed = parsePvpQualityBonuses([
        { rarity: 4, requireCount: 4, bonusRate: 2 },
        { rarity: 3, requireCount: 5, bonusRate: 1, sort: 2 },
        { rarity: 4, requireCount: 2, bonusRate: 1, sort: 3 },
        { rarity: 3, requireCount: 3, bonusRate: 0.5, sort: 1 },
    ]);
    assert.deepEqual(parsed.map((rule) => [rule.rarity, rule.requireCount, rule.sort]), [
        [3, 3, 1], [3, 5, 2], [4, 2, 3], [4, 4, 4],
    ]);
    const defaulted = parsePvpQualityBonuses([{ rarity: 3, requireCount: 5, bonusRate: 1 }]);
    assert.equal(defaulted[0].sort, 5);
});

// ============================================================================
// 二、统计与取档
// ============================================================================

test('只统计兵营卡：金矿、主城、防御塔不参与品质计数', () => {
    const deck: ZCDeckCard[] = [
        barracks('p1', 3), barracks('p2', 3), barracks('p3', 3),
        barracks('g1', 4), barracks('g2', 4),
        barracks('mine', 4, ZCCardType.Mine),
        barracks('hq', 4, ZCCardType.Hq),
        barracks('tower', 4, ZCCardType.Tower),
    ];
    const counts = countBarracksRarities(deck);
    assert.equal(counts[ZCCardRarity.Purple], 3);
    assert.equal(counts[ZCCardRarity.Gold], 2);
    assert.equal(counts[ZCCardRarity.Green] + counts[ZCCardRarity.Blue], 0);
});

test('取最高已达档：3 紫 2 金 → 紫 +50% / 金 +100%；5 紫 4 金封顶累计档', () => {
    assert.equal(resolvePvpQualityBonusRateFor(3, 2, REAL_RULES), 0);
    assert.equal(resolvePvpQualityBonusRateFor(3, 3, REAL_RULES), 0.5);
    assert.equal(resolvePvpQualityBonusRateFor(3, 4, REAL_RULES), 0.5);
    assert.equal(resolvePvpQualityBonusRateFor(3, 5, REAL_RULES), 1);
    assert.equal(resolvePvpQualityBonusRateFor(3, 9, REAL_RULES), 1, '超额也封顶最高档');
    assert.equal(resolvePvpQualityBonusRateFor(4, 1, REAL_RULES), 0);
    assert.equal(resolvePvpQualityBonusRateFor(4, 2, REAL_RULES), 1);
    assert.equal(resolvePvpQualityBonusRateFor(4, 4, REAL_RULES), 2);

    const both = resolvePvpQualityBonusRates(
        { [1]: 0, [2]: 0, [3]: 3, [4]: 2 } as any, REAL_RULES,
    );
    assert.deepEqual(both, { 3: 0.5, 4: 1 });
    assert.equal(resolvePvpQualityBonusRates({ [1]: 0, [2]: 0, [3]: 2, [4]: 1 } as any, REAL_RULES), null);
});

// ============================================================================
// 三、权重修正
// ============================================================================

const MEDIUM: Readonly<Record<ZCPvpDrawRarity, number>> = { 0: 0, 1: 0.5, 2: 0.4, 3: 0.08, 4: 0.02 };
const ALL_RANDOM: Readonly<Record<ZCPvpDrawRarity, number>> = { 0: 0.7, 1: 0.1, 2: 0, 3: 0.15, 4: 0.05 };
const ADVANCED: Readonly<Record<ZCPvpDrawRarity, number>> = { 0: 0, 1: 0, 2: 0, 3: 0.9, 4: 0.1 };

function totalOf(weights: Readonly<Record<ZCPvpDrawRarity, number>>): number {
    return weights[0] + weights[1] + weights[2] + weights[3] + weights[4];
}

test('未触发加成或目标权重为 0 时原样返回同一个对象', () => {
    assert.equal(applyPvpQualityBonus(MEDIUM, null), MEDIUM);
    assert.equal(applyPvpQualityBonus(MEDIUM, undefined), MEDIUM);
    assert.equal(applyPvpQualityBonus(MEDIUM, {}), MEDIUM);
    const zeroPurple: Readonly<Record<ZCPvpDrawRarity, number>> = { 0: 0, 1: 0.5, 2: 0.5, 3: 0, 4: 0 };
    assert.equal(applyPvpQualityBonus(zeroPurple, { 3: 0.5 }), zeroPurple);
});

test('无空档：先扣绿；紫 +50% / 金 +100% 可同时生效，总权重不变', () => {
    const purpleOnly = applyPvpQualityBonus(MEDIUM, { 3: 0.5 });
    assert.ok(Math.abs(purpleOnly[1] - 0.46) < 1e-12);
    assert.ok(Math.abs(purpleOnly[3] - 0.12) < 1e-12);
    assert.equal(purpleOnly[2], MEDIUM[2]);
    assert.equal(purpleOnly[4], MEDIUM[4]);
    assert.ok(Math.abs(totalOf(purpleOnly) - totalOf(MEDIUM)) < 1e-12);

    const both = applyPvpQualityBonus(MEDIUM, { 3: 0.5, 4: 1 });
    assert.ok(Math.abs(both[1] - 0.44) < 1e-12);
    assert.ok(Math.abs(both[3] - 0.12) < 1e-12);
    assert.ok(Math.abs(both[4] - 0.04) < 1e-12);
    assert.equal(both[2], MEDIUM[2]);
    assert.ok(Math.abs(totalOf(both) - totalOf(MEDIUM)) < 1e-12);
});

test('有空档先扣空，空不够再顺延扣绿，绿不够剩余作废且不扣蓝', () => {
    const fromAllRandom = applyPvpQualityBonus(ALL_RANDOM, { 3: 1 });
    // 紫 +100% ⇒ 增量 0.15：空档 0.7 足够扣，扣成 0.55，绿不动。
    assert.ok(Math.abs(fromAllRandom[0] - 0.55) < 1e-12);
    assert.equal(fromAllRandom[1], ALL_RANDOM[1]);
    assert.ok(Math.abs(fromAllRandom[3] - 0.3) < 1e-12);
    assert.ok(Math.abs(totalOf(fromAllRandom) - totalOf(ALL_RANDOM)) < 1e-12);

    // 空档只够一部分：weights 空 0.05 / 绿 0.1 / 蓝 0.3 / 紫 0.5 / 金 0.05；紫 +50% ⇒ 增量 0.25。
    // 空扣 0.05 → 0，绿扣 0.1 → 0，还剩 0.10 作废 ⇒ 紫只加 0.15（不继续扣蓝）。
    const emptyShort: Readonly<Record<ZCPvpDrawRarity, number>> = { 0: 0.05, 1: 0.1, 2: 0.3, 3: 0.5, 4: 0.05 };
    const applied = applyPvpQualityBonus(emptyShort, { 3: 0.5 });
    assert.equal(applied[0], 0);
    assert.equal(applied[1], 0);
    assert.ok(Math.abs(applied[3] - 0.65) < 1e-12);
    assert.equal(applied[2], emptyShort[2], '蓝卡不许被顺延扣');
    assert.equal(applied[4], emptyShort[4]);
    assert.ok(Math.abs(totalOf(applied) - totalOf(emptyShort)) < 1e-12, '权重只在池间转移，总权重守恒');
});

test('无空无绿（10004 紫 0.9 / 金 0.1）：紫提升从金扣、金提升从紫扣，同时触发相抵', () => {
    const purpleOnly = applyPvpQualityBonus(ADVANCED, { 3: 0.5 });
    // 紫 +50% = +0.45，金只有 0.1 ⇒ 金扣到 0，紫只加 0.1。
    assert.ok(Math.abs(purpleOnly[3] - 1.0) < 1e-12);
    assert.ok(Math.abs(purpleOnly[4] - 0) < 1e-12);
    assert.ok(Math.abs(totalOf(purpleOnly) - totalOf(ADVANCED)) < 1e-12);

    const goldOnly = applyPvpQualityBonus(ADVANCED, { 4: 1 });
    // 金 +100% = +0.1，从紫扣 0.1。
    assert.ok(Math.abs(goldOnly[3] - 0.8) < 1e-12);
    assert.ok(Math.abs(goldOnly[4] - 0.2) < 1e-12);
    assert.ok(Math.abs(totalOf(goldOnly) - totalOf(ADVANCED)) < 1e-12);

    const both = applyPvpQualityBonus(ADVANCED, { 3: 0.5, 4: 1 });
    // 紫可拿 0.1、金可拿 0.1，相抵后不变。
    assert.ok(Math.abs(both[3] - 0.9) < 1e-12);
    assert.ok(Math.abs(both[4] - 0.1) < 1e-12);

    const goldHeavy = applyPvpQualityBonus(ADVANCED, { 3: 1, 4: 2 });
    // 紫可拿 min(0.9, 0.1)=0.1；金可拿 min(0.2, 0.9)=0.2 ⇒ 净 紫 0.9+0.1-0.2=0.8 / 金 0.1+0.2-0.1=0.2。
    assert.ok(Math.abs(goldHeavy[3] - 0.8) < 1e-12);
    assert.ok(Math.abs(goldHeavy[4] - 0.2) < 1e-12);
    assert.ok(Math.abs(totalOf(goldHeavy) - totalOf(ADVANCED)) < 1e-12);
});

test('drawPvpTile：玩家带品质加成时同一颗随机数翻出更高品质', () => {
    const deck = [barracks('g', 1), barracks('b', 2), barracks('p', 3), barracks('y', 4)];
    const tiles = tileOf(ZCPvpTileType.BarracksMedium, MEDIUM);
    const rules = { qualityBonusRates: { 3: 0.5 } };
    // 同 r = 0.47：原表绿阈值 0.5 ⇒ 绿；加成后绿阈值 0.46 ⇒ 落蓝。
    assert.equal(drawPvpTile(deck, ZCPvpTileType.BarracksMedium, 0, () => 0.47, tiles, 1e9, null).rarity, 1);
    assert.equal(drawPvpTile(deck, ZCPvpTileType.BarracksMedium, 0, () => 0.47, tiles, 1e9, rules).rarity, 2);
    // 加成后阈值顺序 绿 .46 → 蓝 .86 → 紫 .98 → 金 1；r = 0.88 原表落蓝、加成后落紫。
    assert.equal(drawPvpTile(deck, ZCPvpTileType.BarracksMedium, 0, () => 0.88, tiles, 1e9, null).rarity, 2);
    assert.equal(drawPvpTile(deck, ZCPvpTileType.BarracksMedium, 0, () => 0.88, tiles, 1e9, rules).rarity, 3);
    // 高级兵营无空无绿：紫 0.9/金 0.1 加成后紫 1.0/金 0，r = 0.95 从金变紫。
    const advancedTiles = tileOf(ZCPvpTileType.BarracksAdvanced, ADVANCED);
    assert.equal(drawPvpTile(deck, ZCPvpTileType.BarracksAdvanced, 0, () => 0.95, advancedTiles, 1e9, null).rarity, 4);
    assert.equal(drawPvpTile(deck, ZCPvpTileType.BarracksAdvanced, 0, () => 0.95, advancedTiles, 1e9, rules).rarity, 3);
});

test('drawPvpTile 抽样：紫概率明显上升、绿下降，蓝金不受影响', () => {
    const deck = [barracks('g', 1), barracks('b', 2), barracks('p', 3), barracks('y', 4)];
    const tiles = tileOf(ZCPvpTileType.BarracksMedium, MEDIUM);
    const draws = 6000;
    const run = (rules: Parameters<typeof drawPvpTile>[6]) => {
        const random = createRandom(20261221);
        const counts = [0, 0, 0, 0, 0];
        for (let index = 0; index < draws; index += 1) {
            counts[drawPvpTile(deck, ZCPvpTileType.BarracksMedium, 0, random, tiles, 1e9, rules).rarity] += 1;
        }
        return counts;
    };
    const base = run(null);
    const boosted = run({ qualityBonusRates: { 3: 0.5 } });
    const ratio = (counts: number[], rarity: number) => counts[rarity] / draws;
    assert.ok(Math.abs(ratio(base, 3) - 0.08) < 0.025);
    assert.ok(Math.abs(ratio(boosted, 3) - 0.12) < 0.025, `紫概率应接近 12%（实际 ${(ratio(boosted, 3) * 100).toFixed(1)}%）`);
    assert.ok(Math.abs(ratio(boosted, 1) - 0.46) < 0.025);
    assert.ok(boosted[3] > base[3]);
    assert.ok(boosted[1] < base[1]);
    assert.ok(Math.abs(ratio(boosted, 2) - ratio(base, 2)) < 0.03);
    assert.ok(Math.abs(ratio(boosted, 4) - ratio(base, 4)) < 0.02);
});

// ============================================================================
// 四、玩家 / NPC 席位规则注入
// ============================================================================

test('ZCGameModel：玩家席位带 qualityBonusRates（只统计兵营卡），NPC 仍只带 gradeProModifier', () => {
    configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));
    const base = captureZCMatchConfig();
    const gradeProModifier: ZCPvpRarityModifier = { 1: 3, 2: 3 };
    const makeModel = (deck: readonly ZCDeckCard[], copy?: readonly ZCDeckCard[]) => {
        const config: ZCMatchConfig = {
            ...base,
            rules: { ...base.rules, enemyAiIntervalSeconds: 10000 },
            map: copy ? { ...base.map, rallyBossOwner: ZCOwner.Enemy2,
                rallyAutoJoin: { owners: [ZCOwner.Enemy], developInterval: 0 } } : base.map,
            ownerDecks: { [ZCOwner.Player]: deck, [ZCOwner.Enemy]: copy },
            gradeProModifier,
        };
        const snapshot = ZCGameModel.createInitialState(() => 0.1, config);
        return new ZCGameModel(snapshot, () => 0.1, config);
    };
    const rulesOf = (model: ZCGameModel, owner: ZCOwner) => (
        model as unknown as { developmentContext: { drawRulesOf(owner: ZCOwner): unknown } }
    ).developmentContext.drawRulesOf(owner);

    // 3 紫 + 2 金 + 金矿/主城（金品质非兵营卡不得计入）
    const deck = [
        realCard('p1', 3), realCard('p2', 3), realCard('p3', 3),
        realCard('g1', 4), realCard('g2', 4),
        realCard('mine', 4, ZCCardType.Mine), realCard('hq', 4, ZCCardType.Hq),
    ];
    const model = makeModel(deck);
    assert.deepEqual(rulesOf(model, ZCOwner.Player), { qualityBonusRates: { 3: 0.5, 4: 1 } });
    assert.deepEqual(rulesOf(model, ZCOwner.Enemy), {
        rarityModifier: gradeProModifier, goldPity: false, rarityFallback: true,
    }, 'NPC 保持现有乘数逻辑，不吃玩家品质加成');

    // 只有 2 紫 + 1 金：未达标位 ⇒ 玩家仍返回 null（原表 + 保底）
    const weak = makeModel([realCard('p1', 3), realCard('p2', 3), realCard('g1', 4)]);
    assert.equal(rulesOf(weak, ZCOwner.Player), null);

    const managed = makeModel([], deck);
    assert.equal(rulesOf(managed, ZCOwner.Player), null);
    assert.deepEqual(rulesOf(managed, ZCOwner.Enemy), { qualityBonusRates: { 3: 0.5, 4: 1 } });
    assert.equal(rulesOf(makeModel(deck, []), ZCOwner.Enemy), null, '托管使用自己的卡组，保留金色保底');
});

test('接线守卫：两种入口都走 buildLineupQualityBonusView → 同一弹窗，且弹窗/预制体绑定齐全', () => {
    const read = (path: string): string => readFileSync(path, 'utf8');
    // 阵容页入口
    const lineupPage = read('assets/script/app/card/CardLineupPage.ts');
    const lineupController = read('assets/script/app/card/CardLineupController.ts');
    const mainComposition = read('assets/script/app/bootstrap/main/MainPageComposition.ts');
    assert.match(lineupPage, /qualityBonusButton\.node\.on\(Button\.EventType\.CLICK, this\.onQualityBonusClick, this\)/);
    assert.match(lineupPage, /qualityBonusIconButton\.node\.on\(Button\.EventType\.CLICK, this\.onQualityBonusClick, this\)/);
    assert.match(lineupPage, /CardLineupIntent\.OpenQualityBonus/);
    assert.match(lineupController, /buildLineupQualityBonusView\(data\.deck, getPvpQualityBonuses\(\)\)/);
    assert.match(lineupController, /kind: CardLineupOutput\.OpenQualityBonus, view/);
    assert.match(mainComposition, /LineupQualityBonusPage, \{ userData: output\.view \}/);

    // 布阵页入口
    const boardPage = read('assets/script/app/card/LineupBoardPage.ts');
    const boardController = read('assets/script/app/card/LineupBoardController.ts');
    const popupComposition = read('assets/script/app/bootstrap/card/CardPopupComposition.ts');
    assert.match(boardPage, /qualityBonusButton\.node\.on\(Button\.EventType\.CLICK, this\.onQualityBonusClick, this\)/);
    assert.match(boardPage, /qualityBonusIconButton\.node\.on\(Button\.EventType\.CLICK, this\.onQualityBonusClick, this\)/);
    assert.match(boardPage, /LineupBoardIntent\.QualityBonus/);
    assert.match(boardController, /buildLineupQualityBonusView\(state\.cards, getPvpQualityBonuses\(\)\)/);
    assert.match(boardController, /kind: LineupBoardOutput\.OpenQualityBonus, view/);
    assert.match(popupComposition, /LineupQualityBonusPage\.open\(\{ userData: output\.view \}\)/);

    // 两个入口预制体的按钮绑定：字段声明为 cc.Button ⇒ 必须是 cc.Button 组件且挂在对应节点上
    const checkPrefabButton = (file: string, entries: Array<[string, string]>) => {
        const objects = JSON.parse(read(file)) as Array<Record<string, any>>;
        const script = objects.find((item) => item && typeof item === 'object' && 'qualityBonusButton' in item);
        assert.ok(script, `${file} 找不到页面脚本组件（qualityBonusButton 漏绑）`);
        for (const [key, nodeName] of entries) {
            const ref = script![key] as { __id__?: number } | null;
            assert.ok(ref && typeof ref.__id__ === 'number', `${file} ${key} 未绑定`);
            const component = objects[ref!.__id__!];
            assert.equal(component.__type__, 'cc.Button', `${file} ${key} 必须直接绑 cc.Button 组件`);
            assert.equal(objects[component.node.__id__]._name, nodeName, `${file} ${key} 必须挂在 ${nodeName}`);
            assert.equal(component._transition, 0, `${file} ${key} 用 NONE 过渡`);
            assert.equal(component._target, null);
        }
    };
    checkPrefabButton('assets/bundles/main-pages/ui/card/CardLineup.prefab', [
        ['qualityBonusButton', 'QualityLabel'],
        ['qualityBonusIconButton', 'Star'],
    ]);
    checkPrefabButton('assets/bundles/main-pages/ui/card/LineupBoard.prefab', [
        ['qualityBonusButton', 'QualityLabel'],
        ['qualityBonusIconButton', 'QualityIcon'],
    ]);

    // 弹窗页与预制体：根节点挂脚本 + 所有引用绑定到正确组件类型与节点名
    const pageSource = read('assets/script/app/card/LineupQualityBonusPage.ts');
    assert.match(pageSource, /static prefabPath = 'ui\/card\/LineupQualityBonus'/);
    const popup = JSON.parse(read('assets/bundles/main-pages/ui/card/LineupQualityBonus.prefab')) as Array<Record<string, any>>;
    const meta = JSON.parse(read('assets/script/app/card/LineupQualityBonusPage.ts.meta')) as { uuid: string };
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = meta.uuid.replace(/-/g, '');
    let cid = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        cid += KEYS[value >> 6] + KEYS[value & 63];
    }
    const root = popup[1];
    assert.equal(root._name, 'LineupQualityBonus');
    const rootComponents = root._components.map((ref: { __id__: number }) => popup[ref.__id__]);
    assert.ok(rootComponents.some((component: Record<string, any>) => component.__type__ === cid), '根节点缺 LineupQualityBonusPage 组件');
    const script = rootComponents.find((component: Record<string, any>) => component.__type__ === cid);
    const labelOf = (key: string, nodeName?: string) => {
        const component = popup[script[key].__id__];
        assert.equal(component.__type__, 'cc.Label', `${key} 必须绑 cc.Label`);
        if (nodeName) assert.equal(popup[component.node.__id__]._name, nodeName, `${key} 必须绑 ${nodeName}`);
        return component;
    };
    for (const [key, nodeName] of [
        ['purpleTitleLabel', 'Title'], ['purpleCountLabel', 'Count'],
        ['goldTitleLabel', 'Title'], ['goldCountLabel', 'Count'],
    ] as Array<[string, string]>) {
        assert.ok(labelOf(key, nodeName));
    }
    assert.equal(popup[script.purpleCard.__id__]._name, 'PurpleCard');
    assert.equal(popup[script.goldCard.__id__]._name, 'GoldCard');
    for (const [labelsKey, statesKey] of [['purpleTierLabels', 'purpleTierStates'], ['goldTierLabels', 'goldTierStates']] as const) {
        assert.equal(script[labelsKey].length, 2, `${labelsKey} 应绑两档`);
        assert.equal(script[statesKey].length, 2, `${statesKey} 应绑两档`);
        for (const ref of script[labelsKey]) assert.equal(popup[ref.__id__].__type__, 'cc.Label');
        for (const ref of script[statesKey]) assert.equal(popup[ref.__id__].__type__, 'cc.Label');
    }
    // 2026-12-22 改版新增：关闭按钮、档位进度数字与进度条填充
    const closeComp = popup[script.closeButton.__id__];
    assert.equal(closeComp.__type__, 'cc.Button', 'closeButton 必须绑 cc.Button');
    assert.equal(popup[closeComp.node.__id__]._name, 'CloseButton', 'closeButton 必须挂在 CloseButton');
    assert.equal(closeComp._transition, 0, '关闭按钮用 NONE 过渡');
    assert.equal(closeComp._target, null);
    assert.match(pageSource, /this\.closeButton\.node\.on\(Button\.EventType\.CLICK, this\.closeByButton, this\)/);
    assert.match(pageSource, /fill\.width = TIER_PROGRESS_WIDTH \* tier\.progress/);
    assert.match(pageSource, /tier\.progressCurrent/);
    for (const [countsKey, fillsKey] of [['purpleTierCounts', 'purpleTierFills'], ['goldTierCounts', 'goldTierFills']] as const) {
        assert.equal(script[countsKey].length, 2, `${countsKey} 应绑两档`);
        assert.equal(script[fillsKey].length, 2, `${fillsKey} 应绑两档`);
        for (const ref of script[countsKey]) assert.equal(popup[ref.__id__].__type__, 'cc.Label');
        for (const ref of script[fillsKey]) {
            const fillComp = popup[ref.__id__];
            assert.equal(fillComp.__type__, 'cc.UITransform', `${fillsKey} 必须绑 cc.UITransform`);
            assert.equal(popup[fillComp.node.__id__]._name, 'ProgressFill');
        }
    }
    // 新版切图与公共面板切图确实被预制体引用（避免换图漏改 prefab）
    for (const metaPath of [
        'assets/resources/image/common/ui/panel/bg.png.meta',
        'assets/resources/image/common/ui/panel/title.png.meta',
        'assets/bundles/main-pages/image/card_quality_bonus/qb_desc.png.meta',
        'assets/bundles/main-pages/image/card_quality_bonus/qb_card.png.meta',
        'assets/bundles/main-pages/image/card_quality_bonus/qb_lock.png.meta',
    ]) {
        const assetMeta = JSON.parse(read(metaPath)) as { uuid: string };
        assert.ok(read('assets/bundles/main-pages/ui/card/LineupQualityBonus.prefab').includes(`${assetMeta.uuid}@f9941`),
            `预制体未引用 ${metaPath}`);
    }
    assert.deepEqual(rootComponents.find((c: any) => c.__type__ === cid)!.contentNodes.map((r: any) => popup[r.__id__]._name), ['Panel']);
});

// ============================================================================
// 五、弹窗展示数据（文案、数量、生效档位）
// ============================================================================

test('弹窗数据：实时按上阵兵营卡统计数量、档位是否生效，首档「提升」/ 后档「累计提升」', () => {
    const deck: ZCDeckCard[] = [
        barracks('p1', 3), barracks('p2', 3), barracks('p3', 3),
        barracks('g1', 4), barracks('g2', 4),
        barracks('mine', 4, ZCCardType.Mine),
        barracks('hq', 4, ZCCardType.Hq),
    ];
    const view = buildLineupQualityBonusView(deck, REAL_RULES);
    assert.equal(view.groups.length, 2);
    const purple = view.groups.find((group) => group.rarity === ZCCardRarity.Purple)!;
    assert.equal(purple.name, '史诗');
    assert.equal(purple.title, '史诗' + CARD_LINEUP_TEXTS.qualityBonusTroop);
    assert.equal(purple.count, 3, '只统计兵营卡');
    assert.deepEqual(purple.tiers.map((tier) => tier.text), [
        '上阵3位史诗兵种，\n史诗概率提升50%',
        '上阵5位史诗兵种，\n史诗概率累计提升100%',
    ]);
    assert.deepEqual(purple.tiers.map((tier) => tier.reached), [true, false]);
    assert.deepEqual(purple.tiers.map((tier) => tier.bonusPercent), [50, 100]);
    assert.deepEqual(purple.tiers.map((tier) => tier.progressCurrent), [3, 3], '进度数字按当前上阵数封顶目标值');
    assert.deepEqual(purple.tiers.map((tier) => tier.progress), [1, 0.6], '进度条比例 = min(上阵数, 目标数) / 目标数');

    const gold = view.groups.find((group) => group.rarity === ZCCardRarity.Gold)!;
    assert.equal(gold.title, '传说兵种');
    assert.equal(gold.count, 2);
    assert.deepEqual(gold.tiers.map((tier) => tier.text), [
        '上阵2位传说兵种，\n传说概率提升100%',
        '上阵4位传说兵种，\n传说概率累计提升200%',
    ]);
    assert.deepEqual(gold.tiers.map((tier) => tier.reached), [true, false]);
    assert.deepEqual(gold.tiers.map((tier) => tier.progressCurrent), [2, 2]);
    assert.deepEqual(gold.tiers.map((tier) => tier.progress), [1, 0.5]);
    assert.equal(qualityBonusPercent(0.5), 50);
    assert.equal(qualityBonusPercent(2), 200);

    // 满档：5 紫 4 金全生效
    const full = buildLineupQualityBonusView([
        barracks('p1', 3), barracks('p2', 3), barracks('p3', 3), barracks('p4', 3), barracks('p5', 3),
        barracks('g1', 4), barracks('g2', 4), barracks('g3', 4), barracks('g4', 4),
    ], REAL_RULES);
    for (const group of full.groups) {
        assert.ok(group.tiers.every((tier) => tier.reached), '满档应全部已生效');
    }
    assert.ok(full.groups.find((group) => group.rarity === ZCCardRarity.Gold)!.tiers[1].reached);

    // 未触发任何档位：仍然展示卡片，但全部「未生效」；进度按当前上阵数显示
    const none = buildLineupQualityBonusView([barracks('g1', 4)], REAL_RULES);
    const noneGold = none.groups.find((group) => group.rarity === ZCCardRarity.Gold)!;
    assert.equal(noneGold.count, 1);
    assert.deepEqual(noneGold.tiers.map((tier) => tier.progressCurrent), [1, 1]);
    assert.deepEqual(noneGold.tiers.map((tier) => tier.progress), [0.5, 0.25]);
    assert.ok(none.groups.every((group) => group.tiers.every((tier) => !tier.reached)));
});

test('弹窗数据：无配置档位的品质不出卡片', () => {
    const onlyPurple = REAL_RULES.filter((rule) => rule.rarity === 3);
    const view = buildLineupQualityBonusView([barracks('g1', 4)], onlyPurple);
    assert.deepEqual(view.groups.map((group) => group.rarity), [3]);
});

test('运行时配置未加载时 getPvpQualityBonuses 返回空数组（两入口不崩）', () => {
    const snapshot = ZC_RUNTIME_CONFIG.snapshot;
    try {
        (ZC_RUNTIME_CONFIG as unknown as { reset(): void }).reset();
        assert.deepEqual(getPvpQualityBonuses(), []);
        // 复原真表，避免影响同文件后续用例
        ZC_RUNTIME_CONFIG.install(compilePvpTables(REAL_TABLES));
    } finally {
        if (ZC_RUNTIME_CONFIG.snapshot.qualityBonuses === undefined && snapshot.qualityBonuses) {
            ZC_RUNTIME_CONFIG.install(compilePvpTables(REAL_TABLES));
        }
    }
});
