/**
 * 巡逻宝箱胜利结算读条（用户口径 2026-11-30，2026-12-15 第 228 批改四档 + 艺术字）：
 *
 *   > 进度条的 100% 值 = 奖励内容里 pro 权重 10000 的实际数量池
 *   > （itemboxpro 里数量最大的项目数）+ pro 权重 5000 的实际数量池；
 *   > 0-99 不错，100-250 运气爆棚，251-350 显示欧皇，351+ 显示超级大奖。
 *
 * 判据钉七件事：
 *  1. **分母只算两档**（保底 + 第二档），不是整池 —— 整池相加比例恒 > 100%，档位全废；
 *  2. **两档都乘道具条数**：道具箱按 `itemBoxPro` 的行数折算成件数，非箱子按 1 件；
 *  3. **第二档按实际配的权重取**：`chapter_01` 是 5000、`chapter_02~07` 是 3000，
 *     写死 5000 会让后六章的分母只剩保底档；
 *  4. 边界：`99 → 不错` / `100、250 → 运气爆棚` / `251、350 → 欧皇` / `351 起 → 超级大奖`；
 *  5. 「只吃到保底档」的比例**恒为 50%** —— 这是与参考图 50% 对齐的那条锚；
 *  6. 脏数据 / 池子缺失 ⇒ 分母 0 ⇒ `readout` 返回 `null`（页面只播开箱，不画条）；
 *  7. 档位展示＝四张艺术字（`TERRITORY_MONSTER_BOX_SETTLE_TIER_ART`），按**跳动中的百分比**切图。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
    TERRITORY_MONSTER_BOX_SETTLE,
    TERRITORY_MONSTER_BOX_SETTLE_LABEL,
    TERRITORY_MONSTER_BOX_SETTLE_RGB,
    TERRITORY_MONSTER_BOX_SETTLE_TIER,
    TERRITORY_MONSTER_BOX_SETTLE_TIER_ART,
    TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT,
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
// 五、档位：99 不错、100~250 运气爆棚、251~350 欧皇、351 起超级大奖
// ============================================================

test('档位：边界 99 / 100 / 250 / 251 / 350 / 351', () => {
    assert.equal(territoryMonsterBoxSettleTierOf(0), TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(territoryMonsterBoxSettleTierOf(99), TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(territoryMonsterBoxSettleTierOf(100), TERRITORY_MONSTER_BOX_SETTLE_TIER.Lucky);
    assert.equal(territoryMonsterBoxSettleTierOf(250), TERRITORY_MONSTER_BOX_SETTLE_TIER.Lucky);
    assert.equal(territoryMonsterBoxSettleTierOf(251), TERRITORY_MONSTER_BOX_SETTLE_TIER.Emperor);
    assert.equal(territoryMonsterBoxSettleTierOf(350), TERRITORY_MONSTER_BOX_SETTLE_TIER.Emperor);
    assert.equal(territoryMonsterBoxSettleTierOf(351), TERRITORY_MONSTER_BOX_SETTLE_TIER.Super);
    assert.equal(territoryMonsterBoxSettleTierOf(9999), TERRITORY_MONSTER_BOX_SETTLE_TIER.Super);
    assert.equal(territoryMonsterBoxSettleTierOf(Number.NaN), TERRITORY_MONSTER_BOX_SETTLE_TIER.Good);
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE.luckyPercent, 100);
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE.emperorPercent, 251);
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE.superPercent, 351);
});

test('档位：四档文案与颜色都在（视图不自己拼字）', () => {
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.good, '不错');
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.lucky, '运气爆棚');
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.emperor, '欧皇');
    assert.equal(TERRITORY_MONSTER_BOX_SETTLE_LABEL.super, '超级大奖');
    const tiers = Object.values(TERRITORY_MONSTER_BOX_SETTLE_TIER);
    assert.equal(tiers.length, 4, '四档枚举不多不少');
    const rgbs: string[] = [];
    for (const tier of tiers) {
        const rgb = TERRITORY_MONSTER_BOX_SETTLE_RGB[tier];
        assert.equal(rgb.length, 3);
        assert.ok(rgb.every((v) => v >= 0 && v <= 255));
        rgbs.push(rgb.join(','));
    }
    assert.equal(new Set(rgbs).size, 4, '四档读条色必须两两不同（否则黄/红分不出运气爆棚与欧皇）');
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

test('读条：100% ⇒ 运气爆棚 / 满条；超过 100% 仍封顶 1', () => {
    const hundred = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 200 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(hundred);
    assert.equal(hundred.percent, 100);
    assert.equal(hundred.tier, TERRITORY_MONSTER_BOX_SETTLE_TIER.Lucky);
    assert.equal(hundred.label, '运气爆棚');
    assert.equal(hundred.fill, 1);

    const over = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 900 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(over);
    assert.ok(over.percent > 100);
    assert.equal(over.fill, 1, '超过 100% 靠颜色和艺术字区分，条不再拉长');
});

test('读条：251%~350% ⇒ 欧皇 / 紫', () => {
    const readout = territoryMonsterBoxSettleReadoutOf(
        [{ resId: 10010, amount: 600 }],
        poolChapter1Grade1(),
        boxFour,
    );
    assert.ok(readout);
    assert.equal(readout.percent, 300);
    assert.equal(readout.tier, TERRITORY_MONSTER_BOX_SETTLE_TIER.Emperor);
    assert.equal(readout.label, '欧皇');
    assert.deepEqual(readout.rgb, TERRITORY_MONSTER_BOX_SETTLE_RGB.emperor);
});

test('读条：≥ 351% ⇒ 超级大奖 / 红', () => {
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

test('艺术字：四档图都在（路径表 → 真实 png），显示高度只比原文字 UI 略大', () => {
    const tiers = Object.values(TERRITORY_MONSTER_BOX_SETTLE_TIER);
    for (const tier of tiers) {
        const art = TERRITORY_MONSTER_BOX_SETTLE_TIER_ART[tier];
        assert.ok(art && art.startsWith('image/territory/word_fx/'), `${tier} 的路径必须在 word_fx 目录`);
        assert.ok(existsSync(`assets/resources/${art}.png`), `${tier} 缺艺术字图：${art}.png`);
        assert.ok(existsSync(`assets/resources/${art}.png.meta`), `${tier} 缺 meta（编辑器不会自动补）`);
        const height = TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT[tier];
        // 原档位文字 Label 高 24 → 艺术字含装饰整体高 30~60，字面 ~20~28px，是「略大」而不是撑爆读条。
        assert.ok(height >= 28 && height <= 62, `${tier} 显示高 ${height} 不在「略大」区间`);
    }
    assert.equal(new Set(tiers.map((tier) => TERRITORY_MONSTER_BOX_SETTLE_TIER_ART[tier])).size, 4, '四档必须各用各的图');
});

test('艺术字：最宽的那档当整张图宽度不超过读条 133（否则横向压出条外）', () => {
    // 实际 PNG 尺寸（已裁掉透明空白）：
    const sizes: Record<string, readonly [number, number]> = {
        good: [471, 285],
        lucky: [1130, 429],
        emperor: [536, 420],
        super: [809, 616],
    };
    for (const tier of Object.values(TERRITORY_MONSTER_BOX_SETTLE_TIER)) {
        const [w, h] = sizes[tier];
        const shownW = TERRITORY_MONSTER_BOX_SETTLE_TIER_HEIGHT[tier] * (w / h);
        assert.ok(shownW <= 133, `${tier} 显示宽 ${shownW.toFixed(1)} 超过读条宽 133`);
        assert.ok(shownW >= 40, `${tier} 显示宽 ${shownW.toFixed(1)} 太小（字面会看不清）`);
    }
});

test('读条视图：档位图跟「跳动中的百分比」走，跨档播消失 → 生成，新一场清场', () => {
    const src = readFileSync('assets/script/app/territory/view/TerritoryChestSettleBarView.ts', 'utf8');
    const body = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    // 档位与百分比同源（同一个 shownPercent），不是拿最终 readout.tier 一步到位。
    assert.match(body, /const shownPercent = Math\.round\(readout\.percent \* eased\);/, '跳动百分比要与百分比文案同源');
    assert.match(body, /territoryMonsterBoxSettleTierOf\(shownPercent\)/, '档位图必须按跳动值判档');
    assert.match(body, /this\.percentLabel\.string = `\$\{shownPercent\}%`/, '百分比文案用同一个 shownPercent');
    assert.doesNotMatch(body, /tierLabel/, '旧的档位文字 Label 引用必须删干净（已换艺术字 Sprite）');
    assert.match(body, /tierSprite: Sprite = null!/, 'Tier 是 Sprite 引用');
    assert.match(body, /tierOpacity: UIOpacity = null!/, '切档淡入淡出用独立 UIOpacity');
    // 切换两段：旧图先收小淡出，再换图弹回来
    assert.match(body, /TIER_SWITCH_OUT_SECONDS/, '要有旧图消失段');
    assert.match(body, /TIER_SWITCH_IN_SECONDS/, '要有新图生成段');
    assert.match(body, /this\.tierSwitchStart = t;/, '跨档要记切换起点');
    assert.match(body, /this\.applyTierArt\(target\);/, '消失段结束才换成新档图');
    assert.match(body, /reset\(\): void \{/, '新一场要能清场');
    // 新一场清场：`render` 里按「t 回到 0」自动判定（开箱视图 play() 的 apply(0) 天然满足）
    assert.match(body, /if \(t < this\.lastT\) this\.reset\(\);/, 'render 开头要按 t 回退自动清场');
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
