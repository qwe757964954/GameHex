import assert from 'node:assert/strict';
import test from 'node:test';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { buildSettlementMvp, formatSettlementAmount, type IZCSettlementMvpCard } from '../assets/script/app/zcds/model/ZCSettlementMvp';

/**
 * 结算 MVP 卡片的数据口径（纯函数，不依赖引擎）。
 *
 * 蓝湖「结算-MVP」稿（720×1610）：MVP 标识 + **本机玩家自己阵容里输出最高的卡的骨骼模型** +
 * `Lv.x 名字` + 总输出 / 总承伤两条进度条（带百分比与数值）+「查看完整队伍」。
 * 这里只锁「谁当选、百分比怎么算、数字怎么缩写」，几何与美术在 prefab
 * （见 `zcds-settlement-page.test.ts`），骨骼播放契约见 `ZCSettlementMvpActor`。
 *
 * 2026-12-09（第 167 批）口径变更：只和自己这一席相关 —— 赢了评自己，输了也评自己；
 * 一张卡都没翻（逐卡统计里没有玩家行）时用阵容第一张卡兜底，不再把 MVP 整块藏掉。
 *
 * 2026-12-09（第 168 批）：翻出了牌但**完全没有战绩（0 伤害且 0 承伤）**时，改用**翻出的牌**站台，
 * 多张按 品阶 → 等级 → 兵种 id 降序挑；阵容第一张卡只在「连牌都没翻」时兜底。
 */

function card(
    owner: string, unitId: string, damage: number, damageTaken: number, extra: Partial<IZCSettlementMvpCard> = {},
): IZCSettlementMvpCard {
    return {
        owner: owner as ZCOwner, unitId, cardId: `card-${unitId}`,
        name: `${owner}-${unitId}`, prefabPath: `units/${unitId}`, prefabSize: 1,
        rarity: 1, damage, damageTaken, level: 0, ...extra,
    };
}

test('数值缩写：千位 K / 百万位 M，整数不带小数尾巴', () => {
    assert.equal(formatSettlementAmount(0), '0');
    assert.equal(formatSettlementAmount(980), '980');
    assert.equal(formatSettlementAmount(999), '999');
    assert.equal(formatSettlementAmount(1000), '1K');
    assert.equal(formatSettlementAmount(265700), '265.7K', '设计稿示例 265.7K');
    assert.equal(formatSettlementAmount(1234), '1.2K');
    assert.equal(formatSettlementAmount(1234567), '1.2M');
    assert.equal(formatSettlementAmount(-5), '0', '负值按 0 处理');
});

test('只从玩家自己阵营里选输出最高的卡；敌方输出再高也不当选', () => {
    const mvp = buildSettlementMvp([
        card('player', '81', 50000, 90000),
        card('enemy', '82', 265700, 265700),
        card('enemy2', '83', 12000, 30000),
    ]);
    assert.ok(mvp);
    assert.equal(mvp.owner, ZCOwner.Player);
    assert.equal(mvp.unitId, '81');
    assert.equal(mvp.name, 'player-81');
    assert.equal(mvp.prefabPath, 'units/81');
    assert.equal(mvp.dealtText, '50K');
    // 百分比分母仍是**全场所有卡**合计：50000 / 327700 ≈ 15.3% → 15%
    assert.equal(mvp.dealtRateText, '15%');
    assert.equal(mvp.takenText, '90K');
    assert.equal(mvp.takenRateText, '23%', '90000 / 385700 ≈ 23.3% → 23%');
});

test('同一阵营多张卡取输出最大者，百分比按全场合计', () => {
    const mvp = buildSettlementMvp([
        card('player', '81', 10000, 1000),
        card('player', '82', 90000, 10000),
        card('enemy', '83', 10000, 90000),
    ]);
    assert.ok(mvp);
    assert.equal(mvp.unitId, '82');
    assert.equal(mvp.dealtText, '90K');
    assert.equal(mvp.dealtRateText, '82%', '90000 / 110000 ≈ 81.8% → 82%');
    assert.equal(mvp.takenRateText, '10%');
});

test('输了（敌方输出最高）也评自己的输出王，不把敌方卡搬上结算页', () => {
    const mvp = buildSettlementMvp([
        card('player', '81', 5000, 30000),
        card('enemy', '82', 7000, 0),
    ]);
    assert.ok(mvp);
    assert.equal(mvp.owner, ZCOwner.Player);
    assert.equal(mvp.unitId, '81', '胜方是敌方，MVP 仍是玩家自己的卡');
});

test('玩家一张卡都没翻 ⇒ 阵容第一张卡兜底（输出 / 承伤 0，MVP 不整块藏掉）', () => {
    const fallback = card('player', '9', 0, 0, { name: '阵容第一张' });
    const mvp = buildSettlementMvp([card('enemy', '82', 7000, 0)], fallback);
    assert.ok(mvp, '失败结束也要有卡站台');
    assert.equal(mvp.owner, ZCOwner.Player);
    assert.equal(mvp.unitId, '9');
    assert.equal(mvp.name, '阵容第一张');
    assert.equal(mvp.dealtText, '0');
    assert.equal(mvp.dealtRateText, '0%');
    assert.equal(mvp.takenText, '0');
    assert.equal(mvp.takenRateText, '0%');
});

test('玩家有卡但一张都没打出输出（只有承伤）⇒ 选自己那张，不用兜底', () => {
    const fallback = card('player', '9', 0, 0);
    const mvp = buildSettlementMvp([
        card('player', '81', 0, 4000),
        card('enemy', '82', 7000, 0),
    ], fallback);
    assert.ok(mvp);
    assert.equal(mvp.unitId, '81', '逐卡统计里有玩家行 ⇒ 用真实行，不退回阵容第一张');
    assert.equal(mvp.takenText, '4K');
    assert.equal(mvp.dealtRateText, '0%');
});

test('有承伤也算有战绩：品阶更高的 0/0 牌不能把它顶掉', () => {
    const mvp = buildSettlementMvp([
        card('player', '81', 0, 4000, { rarity: 1 }),   // 绿卡，但挨过打
        card('player', '82', 0, 0, { rarity: 4 }),      // 金卡，毫无战绩
    ]);
    assert.ok(mvp);
    assert.equal(mvp.unitId, '81', '0 伤害 + 有承伤 ⇒ 有战绩，不走品阶筛选');
    assert.equal(mvp.takenText, '4K');
    assert.equal(mvp.dealtRateText, '0%');
});

test('翻出的牌全 0 伤害 0 承伤 ⇒ 用翻出的牌站台，按品阶 → 等级 → id 降序挑', () => {
    const fallback = card('player', '9', 0, 0, { rarity: 4, name: '阵容第一张' });
    const mvp = buildSettlementMvp([
        card('player', '81', 0, 0, { rarity: 2 }),                  // 蓝
        card('player', '82', 0, 0, { rarity: 3 }),                  // 紫
        card('player', '83', 0, 0, { rarity: 3, level: 8 }),        // 紫 + 高等级
        card('enemy', '84', 9000, 0),
    ], fallback);
    assert.ok(mvp);
    assert.equal(mvp.unitId, '83', '同品阶看等级 ⇒ Lv.8 那张');
    assert.notEqual(mvp.unitId, '9', '本局翻出过牌就不用阵容第一张卡顶替');
    assert.equal(mvp.dealtRateText, '0%');
    assert.equal(mvp.takenRateText, '0%');
});

test('无战绩筛选：品阶压过等级，等级压过 id', () => {
    const byRarity = buildSettlementMvp([
        card('player', '81', 0, 0, { rarity: 3, level: 1 }),        // 紫 Lv.1
        card('player', '82', 0, 0, { rarity: 2, level: 15 }),       // 蓝 Lv.15
    ]);
    assert.equal(byRarity?.unitId, '81', '品阶是主键，高级别的低品阶卡排后面');
});

test('无战绩筛选：品阶与等级都相同时按兵种 id 数值降序（不是字典序）', () => {
    const mvp = buildSettlementMvp([
        card('player', '9', 0, 0, { rarity: 2 }),
        card('player', '81', 0, 0, { rarity: 2 }),
        card('player', '100', 0, 0, { rarity: 2 }),
    ]);
    assert.equal(mvp?.unitId, '100', '100 > 81 > 9；字典序会把 9 排最前');
});

test('只要有一张打出过输出就仍按输出选，品阶不参与', () => {
    const mvp = buildSettlementMvp([
        card('player', '81', 30, 0, { rarity: 1 }),
        card('player', '82', 10, 0, { rarity: 4 }),
    ]);
    assert.equal(mvp?.unitId, '81', '输出优先；品阶只用于「全 0 伤害 0 承伤」并列');
});

test('并列时先出现者当选（首次出伤顺序 + 卡表序稳定）', () => {
    const mvp = buildSettlementMvp([
        card('player', '81', 5000, 0),
        card('player', '82', 5000, 0),
        card('enemy', '83', 5000, 0),
    ]);
    assert.ok(mvp);
    assert.equal(mvp.unitId, '81');
    assert.equal(mvp.dealtRateText, '33%');
});

test('等级来自卡牌英雄等级：>0 出 Lv.x，缺省收起', () => {
    const leveled = buildSettlementMvp([
        card('player', '81', 9000, 1000, { level: 15 }),
        card('enemy', '82', 1000, 9000),
    ]);
    assert.ok(leveled);
    assert.equal(leveled.levelText, 'Lv.15');

    const unknown = buildSettlementMvp([card('player', '81', 9000, 1000)]);
    assert.ok(unknown);
    assert.equal(unknown.levelText, '', '本地局没有英雄等级 ⇒ 不显示 Lv.');
});

test('空统计且没有兜底卡时不出 MVP；有兜底卡就出 0 数据的卡', () => {
    assert.equal(buildSettlementMvp([]), null, '没有逐卡统计也没有阵容兜底 ⇒ 整组收起');
    assert.equal(buildSettlementMvp([card('enemy', '82', 0, 100)]), null, '只有敌方行不算玩家 MVP');
    const empty = buildSettlementMvp([], card('player', '9', 0, 0));
    assert.ok(empty, '双方都没数据也要给阵容第一张卡');
    assert.equal(empty.unitId, '9');
    assert.equal(empty.dealtRateText, '0%');
});

test('名字缺失退回卡 id；prefabSize 非法按 1', () => {
    const mvp = buildSettlementMvp([
        card('player', '82', 30, 0, { name: '', prefabSize: 0 }),
    ]);
    assert.ok(mvp);
    assert.equal(mvp.name, 'card-82');
    assert.equal(mvp.prefabSize, 1);
    assert.equal(mvp.prefabPath, 'units/82');
});
