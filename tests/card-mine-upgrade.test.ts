/**
 * 金矿升级（`mineLevelUp`）的单测。
 *
 * `mineLevelUp` 与 `cardLevelUp` 同键不同列：消耗是「金矿碎片 + 金币」，产出是
 * 「每次产金 + 建筑耐久」。这里钉住几件容易静默错的事：
 *   ① 1 级是基础态（消耗 0），1 → 2 才第一次扣材料；
 *   ② 第二条件是**金币余额**（roleProperty 7），不是经验，材料行是 [card, coin]；
 *   ③ 等级属性只落 buildingHp，产金数走奖励条文案；
 *   ④ 上限 50 级，满级后不再出材料行。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateUpgrade } from '../assets/script/app/card/CardUpgradeCost';
import type { ZCItemCounter } from '../assets/script/app/card/CardUpgradeCost';
import {
    buildMineCardLevelUpTable,
    buildMineLevelUpTable,
    mineRowAt,
    mineUpgradeRewardText,
    normalizeMineLevel,
    parseMineLevelUpRow,
} from '../assets/script/app/card/CardMineUpgrade';
import { resolveCardLevelAttrs, resolveCardLevelAttrsPair } from '../assets/script/app/card/CardLevelAttr';
import { readRefTable } from './helpers/ref-kvc';

/** 读 remoteRef 的行 → 行对象数组（与 card-upgrade 测试同一条链）。 */
function readMineLevelUp(): Array<Record<string, unknown>> {
    const source = readRefTable('mineLevelUp');
    return source.v.map((row) => {
        const entry: Record<string, unknown> = {};
        source.k.forEach((key, index) => { entry[key] = row[index]; });
        return entry;
    });
}

function bagOf(counts: Record<string, number>): ZCItemCounter {
    return (itemId: string) => counts[String(itemId)] ?? 0;
}

const MINE = '2001';
/** 金矿碎片道具（`item.resId`）。 */
const MINE_CARD_ITEM = '18002';
/** roleProperty 7 = 银币（游戏内口语「金币」）。 */
const SILVER = '7';

const ROWS = readMineLevelUp();
const TABLE = buildMineLevelUpTable(ROWS);
const UPGRADE = buildMineCardLevelUpTable(TABLE);

test('mineLevelUp：真实表只有金矿 2001，覆盖 1~50 级', () => {
    assert.equal(TABLE.size, 1);
    assert.equal(TABLE.has(MINE), true);
    const levels = TABLE.get(MINE)!;
    assert.equal(levels.size, 50);
    assert.equal(Math.max(...Array.from(levels.keys())), 50);
});

test('mineLevelUp：1 级是基础态（不消耗），2 级起才是碎片 + 金币', () => {
    const level1 = mineRowAt(TABLE, MINE, 1)!;
    assert.equal(level1.costCardNum, 0, '1 级行是基础档，没有消耗');
    assert.equal(level1.costCoinNum, 0);
    assert.equal(level1.digGoldNum, 10, '与 pvpCard.buildDigGoldNum 同值');
    assert.equal(level1.buildHp, 420, '与 pvpCard.baseHp 同值');

    const level2 = mineRowAt(TABLE, MINE, 2)!;
    assert.equal(level2.costCardID, MINE_CARD_ITEM);
    assert.equal(level2.costCardNum, 10);
    assert.equal(level2.costCoinID, SILVER);
    assert.equal(level2.costCoinNum, 1000);
    assert.equal(level2.digGoldNum, 16);
    assert.equal(level2.buildHp, 470);
});

test('mineLevelUp：1 → 2 的材料行是 [card, coin]，金币不足单独挡', () => {
    const short = evaluateUpgrade(UPGRADE, MINE, 1, bagOf({ [MINE_CARD_ITEM]: 10, [SILVER]: 999 }));
    assert.deepEqual(short.requirements.map((row) => row.key), ['card', 'coin']);
    assert.equal(short.requirements[0].itemId, MINE_CARD_ITEM);
    assert.equal(short.requirements[0].need, 10);
    assert.equal(short.requirements[1].itemId, SILVER);
    assert.equal(short.requirements[1].owned, 999);
    assert.equal(short.requirements[1].need, 1000);
    assert.equal(short.canUpgrade, false);
    assert.equal(short.coinItemId, SILVER);
    assert.equal(short.coinOwned, 999);
    assert.match(short.blockedReason, /金币不足（999\/1000）/);
    assert.equal(short.targetLevel, 2);
    assert.equal(short.maxLevel, 50);

    const ok = evaluateUpgrade(UPGRADE, MINE, 1, bagOf({ [MINE_CARD_ITEM]: 10, [SILVER]: 1000 }));
    assert.equal(ok.canUpgrade, true);
    assert.equal(ok.blockedReason, '');
});

test('mineLevelUp：碎片不够时金币再多也升不了', () => {
    const status = evaluateUpgrade(UPGRADE, MINE, 1, bagOf({ [MINE_CARD_ITEM]: 9, [SILVER]: 99999 }));
    assert.equal(status.canUpgrade, false);
    assert.match(status.blockedReason, /卡牌不足（9\/10）/);
});

test('mineLevelUp：50 级满级，不再出材料行', () => {
    const maxed = evaluateUpgrade(UPGRADE, MINE, 50, bagOf({}));
    assert.equal(maxed.configured, true);
    assert.equal(maxed.maxed, true);
    assert.equal(maxed.requirements.length, 0);
    assert.equal(maxed.maxLevel, 50);
});

test('mineLevelUp：等级属性只落建筑耐久，产金数放到奖励条', () => {
    const attrs = resolveCardLevelAttrsPair(UPGRADE, MINE, 1);
    assert.deepEqual(attrs.current, { maxHp: 0, attack: 0, buildingHp: 420 });
    assert.deepEqual(attrs.next, { maxHp: 0, attack: 0, buildingHp: 470 });
    assert.equal(resolveCardLevelAttrs(UPGRADE, MINE, 10)!.buildingHp, 870);

    assert.equal(mineUpgradeRewardText(TABLE, MINE, 1), '每次产金：10 → 16');
    assert.equal(mineUpgradeRewardText(TABLE, MINE, 49), '每次产金：298 → 304');
    assert.equal(mineUpgradeRewardText(TABLE, MINE, 50), '', '满级没有下一档');
    assert.equal(mineUpgradeRewardText(TABLE, '9999', 1), '', '没有配置的卡为空');
});

test('mineLevelUp：坏行（缺列 / 负数 / 小数 / 0 级）整行丢弃', () => {
    const good = ROWS[0];
    // 数量 / 等级列只认非负安全整数；id 列是业务字符串，不做数字校验（与 cardLevelUp 同口径）。
    for (const field of ['level', 'costCardNum', 'costCoinNum', 'digGoldNum', 'buildHp']) {
        for (const value of ['1', '', true, false, null, undefined, -1, 1.5, NaN, Infinity]) {
            assert.equal(parseMineLevelUpRow({ ...good, [field]: value }), null, `${field}=${String(value)}`);
        }
    }
    assert.equal(parseMineLevelUpRow({ ...good, level: 0 }), null, '0 级不在 mineLevelUp 里');
    assert.equal(parseMineLevelUpRow({ ...good, costCardID: null }), null);
    assert.equal(parseMineLevelUpRow({ ...good, costCoinID: '' }), null);
    assert.deepEqual(parseMineLevelUpRow(good), {
        id: MINE, level: 1, costCardID: MINE_CARD_ITEM, costCardNum: 0,
        costCoinID: SILVER, costCoinNum: 0, digGoldNum: 10, buildHp: 420,
    });
});

test('mineLevelUp：等级兜底按 1 级（常驻系统卡没有 0 级）', () => {
    assert.equal(normalizeMineLevel(0), 1);
    assert.equal(normalizeMineLevel(-3), 1);
    assert.equal(normalizeMineLevel(7), 7);
    assert.equal(normalizeMineLevel(Number.NaN), 1);
});
