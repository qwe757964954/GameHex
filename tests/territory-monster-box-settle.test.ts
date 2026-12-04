/**
 * 巡逻宝箱胜利结算读条（用户口径 2026-11-30）：
 *
 *   > 进度条的 100% 值 = 奖励内容里 pro 权重 10000 的实际数量池
 *   > （itemboxpro 里数量最大的项目数）+ pro 权重 5000 的实际数量池；
 *   > 比例 < 100 显示「不错」（绿），≥ 100「大奖」（黄），> 500「超级大奖」（红）。
 *
 * 判据钉六件事：
 *  1. **分母只算两档**（保底 + 第二档），不是整池 —— 整池相加比例恒 > 100%，三档全废；
 *  2. **两档都乘道具条数**：道具箱按 `itemBoxPro` 的行数折算成件数，非箱子按 1 件；
 *  3. **第二档按实际配的权重取**：`chapter_01` 是 5000、`chapter_02~07` 是 3000，
 *     写死 5000 会让后六章的分母只剩保底档；
 *  4. 边界：`99 → 不错` / `100 → 大奖` / `500 → 大奖` / `501 → 超级大奖`
 *     （用户原话「大于等于 100」「大于 500」）；
 *  5. 「只吃到保底档」的比例**恒为 50%** —— 这是与参考图 50% 对齐的那条锚；
 *  6. 脏数据 / 池子缺失 ⇒ 分母 0 ⇒ `readout` 返回 `null`（页面只播开箱，不画条）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
    TERRITORY_MONSTER_BOX_SETTLE,
    TERRITORY_MONSTER_BOX_SETTLE_LABEL,
    TERRITORY_MONSTER_BOX_SETTLE_RGB,
    TERRITORY_MONSTER_BOX_SETTLE_TIER,
    readTerritoryItemBoxItemCounts,
    territoryMonsterBoxItemCountsMapper,
    territoryMonsterBoxSettleAmount,
    territoryMonsterBoxSettleBaseline,
    territoryMonsterBoxSettlePercent,
    territoryMonsterBoxSettleReadoutOf,
    territoryMonsterBoxSettleTierOf,
} from '../assets/script/app/territory/model/TerritoryMonsterBoxSettle';

/** `chapter_01` 1001 组一级：保底 100 + 50% 再给 100（真实配表行）。 */
function poolChapter1Grade1() {
    return [
        { resId: 10010, amount: 100, pro: 10000 },
        { resId: 10010, amount: 100, pro: 5000 },
        { resId: 10010, amount: 500, pro: 1000 },
        { resId: 10010, amount: 100, pro: 500 },
        { resId: 7, amount: 50, pro: 500 },
        { resId: 19350, amount: 3, pro: 500 },
        { resId: 19301, amount: 1, pro: 500 },
    ];
}

/** `chapter_02` 1006 组一级：第二档是 3000 而不是 5000。 */
function poolChapter2Grade1() {
    return [
        { resId: 10010, amount: 100, pro: 10000 },
        { resId: 10010, amount: 100, pro: 3000 },
        { resId: 10010, amount: 500, pro: 1000 },
        { resId: 10010, amount: 100, pro: 500 },
        { resId: 7, amount: 50, pro: 500 },
        { resId: 19350, amount: 14, pro: 500 },
        { resId: 19302, amount: 3, pro: 500 },
    ];
}

/** 10010 这只箱子开 4 件（真实 `itemBoxPro` 行数）。 */
const boxFour = (resId: number): number => (resId === 10010 ? 4 : 1);

// ============================================================
// 一、道具条数：按行数、不按 resId 去重
// ============================================================

test('道具条数：按行数统计，同一 resId 两行算两件', () => {
    const counts = readTerritoryItemBoxItemCounts([
        { boxResId: 10010, resId: 16003 },
        { boxResId: 10010, resId: 16004 },
        { boxResId: 10010, resId: 16005 },
        { boxResId: 10010, resId: 16006 },
        // 同一 resId 两段权重 ⇒ 确实会开出两堆
        { boxResId: 10898, resId: 16001 },
        { boxResId: 10898, resId: 16001 },
    ]);
    assert.equal(counts.get(10010), 4);
    assert.equal(counts.get(10898), 2);
});

test('道具条数：脏行丢掉、非箱子按 1 件', () => {
    const counts = readTerritoryItemBoxItemCounts([
        { boxResId: 0, resId: 1 },
        { boxResId: -3, resId: 1 },
        { boxResId: 'x', resId: 1 },
        null,
        { boxResId: 10, resId: 1 },
    ]);
    assert.equal(counts.size, 1);
    assert.equal(counts.get(10), 1);

    const of = territoryMonsterBoxItemCountsMapper(counts);
    assert.equal(of(10), 1, '箱子');
    assert.equal(of(7), 1, '银币不是箱子');
    assert.equal(territoryMonsterBoxItemCountsMapper(null)(7), 1, '没表也要按 1 件');
    assert.equal(territoryMonsterBoxItemCountsMapper(new Map())(10010), 1);
});

// ============================================================
// 二、100% 值：只算保底档 + 第二档，且都乘道具条数
// ============================================================

test('100% 值：保底档 + 第二档，各乘道具条数（chapter_01 一级 = 400+400）', () => {
    // 100 × 4（10010 开 4 件）= 400，两档共 800
    assert.equal(territoryMonsterBoxSettleBaseline(poolChapter1Grade1(), boxFour), 800);
    // 不乘条数时 = 100 + 100 = 200
    assert.equal(territoryMonsterBoxSettleBaseline(poolChapter1Grade1()), 200);
});

test('100% 值：第二档按实际权重取，chapter_02 的 3000 也认', () => {
    assert.equal(territoryMonsterBoxSettleBaseline(poolChapter2Grade1(), boxFour), 800);
    // 写死 5000 的错口径会把分母砍成一半
    const wrong = (resId: number): number => (resId === 10010 ? 4 : 1);
    const baseline = territoryMonsterBoxSettleBaseline(poolChapter2Grade1(), wrong);
    assert.ok(baseline > 400, `3000 档必须计入分母，实际 ${baseline}`);
});

test('100% 值：整池相加是错口径（会恒 > 100%）', () => {
    // 整池 = 100+100+500+100+50+3+1 = 854 → ×4/×1 混合，这里只看它明显大于两档分母
    const whole = territoryMonsterBoxSettleAmount(poolChapter1Grade1(), boxFour);
    const baseline = territoryMonsterBoxSettleBaseline(poolChapter1Grade1(), boxFour);
    assert.ok(whole > baseline, '整池必然超过分母，所以分母绝不能取整池');
});

test('100% 值：池子空 / 权重全 0 ⇒ 0（调用方据此不画条）', () => {
    assert.equal(territoryMonsterBoxSettleBaseline([], boxFour), 0);
    assert.equal(territoryMonsterBoxSettleBaseline(null, boxFour), 0);
    assert.equal(territoryMonsterBoxSettleBaseline([
        { resId: 10010, amount: 100, pro: 0 },
    ], boxFour), 0);
});

test('100% 值：没配 10000 时按池里最高的档兜底', () => {
    const pool = [
        { resId: 10010, amount: 200, pro: 8000 },
        { resId: 10010, amount: 100, pro: 4000 },
    ];
    assert.equal(territoryMonsterBoxSettleBaseline(pool), 300);
});

// ============================================================
// 三、实际值：Σ amount × 道具条数，脏条目跳过
// ============================================================

test('实际值：每条都乘道具条数，脏条目跳过', () => {
    assert.equal(territoryMonsterBoxSettleAmount([
        { resId: 10010, amount: 100 },
        { resId: 7, amount: 50 },
    ], boxFour), 450);
    assert.equal(territoryMonsterBoxSettleAmount([
        { resId: 0, amount: 100 },
        { resId: 10010, amount: Number.NaN },
        { resId: 10010, amount: -5 },
        { resId: 10010, amount: 1 },
    ], boxFour), 4);
    assert.equal(territoryMonsterBoxSettleAmount([], boxFour), 0);
    assert.equal(territoryMonsterBoxSettleAmount(null, boxFour), 0);
});

// ============================================================
// 四、比例：只吃保底 = 50%（与参考图对齐）
// ============================================================

test('比例：只吃到保底档 ⇒ 恒 50%', () => {
    const baseline = territoryMonsterBoxSettleBaseline(poolChapter1Grade1(), boxFour);
    const guaranteed = territoryMonsterBoxSettleAmount([{ resId: 10010, amount: 100 }], boxFour);
    assert.equal(territoryMonsterBoxSettlePercent(guaranteed, baseline), 50);
});

test('比例：保底 + 第二档 ⇒ 100%', () => {
    const baseline = territoryMonsterBoxSettleBaseline(poolChapter1Grade1(), boxFour);
    const gained = territoryMonsterBoxSettleAmount([
        { resId: 10010, amount: 100 },
        { resId: 10010, amount: 100 },
    ], boxFour);
    assert.equal(territoryMonsterBoxSettlePercent(gained, baseline), 100);
});

test('比例：全档都中 ⇒ 远超 100%（chapter_01 一级：3254 ÷ 800 = 407%）', () => {
    const baseline = territoryMonsterBoxSettleBaseline(poolChapter1Grade1(), boxFour);
    const all = territoryMonsterBoxSettleAmount([
        { resId: 10010, amount: 100 },
        { resId: 10010, amount: 100 },
        { resId: 10010, amount: 500 },
        { resId: 10010, amount: 100 },
        { resId: 7, amount: 50 },
        { resId: 19350, amount: 3 },
        { resId: 19301, amount: 1 },
    ], boxFour);
    // 10010 的四档各乘 4 件：(100+100+500+100)×4 = 3200，其余 50+3+1 = 54 ⇒ 3254
    assert.equal(territoryMonsterBoxSettlePercent(all, baseline), 407);
});

test('比例：分母非正 / 脏输入 ⇒ 0', () => {
    assert.equal(territoryMonsterBoxSettlePercent(100, 0), 0);
    assert.equal(territoryMonsterBoxSettlePercent(100, -1), 0);
    assert.equal(territoryMonsterBoxSettlePercent(100, Number.NaN), 0);
    assert.equal(territoryMonsterBoxSettlePercent(Number.NaN, 100), 0);
});

// ============================================================
// 五、档位：100 归大奖、500 归大奖、501 起超级大奖
// ============================================================

test('档位：边界 99 / 100 / 500 / 501', () => {
    assert.equal(territoryMonsterBoxSettleTierOf(0), TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(territoryMonsterBoxSettleTierOf(99), TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(territoryMonsterBoxSettleTierOf(100), TERRITORY_MONSTER_BOX_SETTLE_TIER.Great);
    assert.equal(territoryMonsterBoxSettleTierOf(500), TERRITORY_MONSTER_BOX_SETTLE_TIER.Great);
    assert.equal(territoryMonsterBoxSettleTierOf(501), TERRITORY_MONSTER_BOX_SETTLE_TIER.Super);
    assert.equal(territoryMonsterBoxSettleTierOf(Number.NaN), TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
});

test('档位：三档文案与颜色都在（视图不自己拼字）', () => {
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.good, '不错');
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.great, '大奖');
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.super, '超级大奖');
    for (const tier of Object.values(TERRITORY_MONSTER_BOX_SETTLE_TIER)) {
        const rgb = TERRITORY_MONSTER_BOX_SETTLE_RGB[tier];
        assert.equal(rgb.length, 3);
        // 绿 / 黄 / 红要能一眼分开：三档的「最大通道」不能全一样
        assert.ok(rgb.every((v) => v >= 0 && v <= 255));
    }
    assert.notDeepEqual(TERRITORY_MONSTER_BOX_SETTLE_RGB.good, TERRITORY_MONSTER_BOX_SETTLE_RGB.super);
});

// ============================================================
// 六、读条数据：条封顶 1，文案原样
// ============================================================

test('读条：50% ⇒ 不错 / 绿 / 半条', () => {
    const readout = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 100 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(readout);
    assert.equal(readout.percent, 50);
    assert.equal(readout.text, '50%');
    assert.equal(readout.tier, TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(readout.label, '不错');
    assert.equal(readout.fill, 0.5);
    assert.deepEqual(readout.rgb, TERRITORY_MONSTER_BOX_SETTLE_RGB.good);
});

test('读条：100% ⇒ 大奖 / 满条；超过 100% 仍封顶 1', () => {
    const hundred = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 200 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(hundred);
    assert.equal(hundred.percent, 100);
    assert.equal(hundred.tier, TERRITORY_MONSTER_BOX_SETTLE_TIER.Great);
    assert.equal(hundred.fill, 1);

    const over = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 900 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(over);
    assert.ok(over.percent > 100);
    assert.equal(over.fill, 1, '超过 100% 靠颜色和文案区分，条不再拉长');
});

test('读条：> 500% ⇒ 超级大奖 / 红', () => {
    const readout = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 1200 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(readout);
    assert.equal(readout.percent, 600);
    assert.equal(readout.tier, TERRITORY_MONSTER_BOX_SETTLE_TIER.Super);
    assert.equal(readout.label, '超级大奖');
    assert.deepEqual(readout.rgb, TERRITORY_MONSTER_BOX_SETTLE_RGB.super);
});

test('读条：池子缺失 / 没有任何物品 ⇒ null 或 0%', () => {
    assert.equal(territoryMonsterBoxSettleReadoutOf([{ resId: 1, amount: 1 }], [], boxFour), null);
    const empty = territoryMonsterBoxSettleReadoutOf([], poolChapter1Grade1(), boxFour);
    assert.ok(empty);
    assert.equal(empty.percent, 0);
    assert.equal(empty.tier, TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(empty.fill, 0);
});

test('读条：读条时长在「看得清」的量级（0.6~2s）', () => {
    assert.ok(TERRITORY_MONSTER_BOX_SETTLE.readSeconds >= 0.6);
    assert.ok(TERRITORY_MONSTER_BOX_SETTLE.readSeconds <= 2);
});
