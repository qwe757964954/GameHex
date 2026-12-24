import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BIGMAP_TABLE, parseBigMapConfig } from '../assets/script/app/bigmap/model/BigMapConfig';
import { loadRallyConfig as loadRuntimeRallyConfig } from '../assets/script/app/rally/model/RallyConfig';
import {
    rallyAutoJoinMaxCount,
    rallyAutoJoinPrepaid,
    rallyAutoJoinRefund,
    rallyAutoJoinUnitPrice,
    rallyCapacity,
    rallyCountdownRemain,
    rallyCountdownSeconds,
    rallyDamageBonusFor,
    rallyEntryOpen,
    rallyJoinSlots,
    rallyManualJoinOpen,
    rallyStaminaCost,
    stepRallyListFilter,
} from '../assets/script/app/rally/model/RallyRules';
import { loadRallyConfig, readRallyRows } from './helpers/rally-fixtures';

test('策划导出的 rallyBattleConfig / rallyBattleTarget 表可按配置口径解析', () => {
    const unusedClientTables = readFileSync('tools/ref/unused_client_tables.txt', 'utf8').split(/\r?\n/);
    assert.ok(!unusedClientTables.includes('rallyBattleConfig'), '集结配置用于客户端 UI，导表不可删除');
    assert.ok(!unusedClientTables.includes('rallyBattleTarget'), '集结目标配置用于世界地图，导表不可删除');
    const config = loadRallyConfig();
    assert.equal(config.battle.cfgId, 1);
    assert.equal(config.battle.teamSize, 2);
    assert.equal(config.battle.rallyCountdownSeconds, 25);
    assert.equal(config.battle.allowImmediateBattle, true);
    assert.equal(config.battle.rallyDamageBonusPct, 5);
    assert.equal(config.battle.manualJoinEnabled, true);
    assert.equal(config.battle.manualJoinListLimit, 15);
    assert.equal(config.battle.autoJoinEnabled, true);
    assert.equal(config.battle.autoJoinMaxCount, 10);
    assert.equal(config.battle.autoJoinStaminaCap, 120);
    assert.deepEqual(config.battle.autoJoinTypes.map(type => ({ ...type })), [{ typeId: 1, name: '精英野怪' }]);
    assert.deepEqual(config.battle.leaderReward.map(item => ({ ...item })), [{ resId: 18501, number: 200 }]);
    assert.equal(config.targets.size, 14);
    assert.equal(config.targets.get(9001)?.openRally, -1);
    assert.equal(config.targets.get(9014)?.allowAutoJoin, true);
    assert.equal(config.targets.get(9014)?.allowManualJoin, true);
});

test('配置加载经 ConfigService；缺表或坏表退回未配置，不抛错', async () => {
    const configured = await loadRuntimeRallyConfig({
        initialize: async () => {},
        getTable: async (name: string) => name === 'rallyBattleConfig'
            ? readRallyRows('rallyBattleConfig')
            : name === 'rallyBattleTarget' ? readRallyRows('rallyBattleTarget') : [],
    });
    assert.equal(configured.battle.teamSize, 2);
    assert.equal(configured.targets.size, 14);
    const missing = await loadRuntimeRallyConfig({ initialize: async () => {}, getTable: async () => [] });
    assert.equal(missing.battle.cfgId, 0);
    assert.equal(missing.battle.autoJoinEnabled, false);
    assert.equal(missing.targets.size, 0);
    const broken = await loadRuntimeRallyConfig({
        initialize: async () => {},
        getTable: async (name: string) => name === 'rallyBattleConfig' ? [{ ...readRallyRows('rallyBattleConfig')[0], teamSize: 9 }] : [],
    });
    assert.equal(broken.battle.cfgId, 0);
    assert.equal(rallyEntryOpen(true, undefined), true);
});

test('入口开关优先级：目标表 openRally 覆盖野怪 rallyOpen，-1 跟随', () => {
    const base = loadRallyConfig();
    const target = base.targets.get(9001);
    assert.ok(target);
    assert.equal(rallyEntryOpen(false, { ...target, openRally: 1 }), true);
    assert.equal(rallyEntryOpen(true, { ...target, openRally: 0 }), false);
    assert.equal(rallyEntryOpen(true, { ...target, openRally: -1 }), true);
    assert.equal(rallyEntryOpen(false, { ...target, openRally: -1 }), false);
    assert.equal(rallyEntryOpen(true, undefined), true);
});

test('容量优先级：目标表 teamSize → 野怪 rallyNum → 全局 teamSize，上限 4 且至少 1', () => {
    const base = loadRallyConfig();
    const target = base.targets.get(9001);
    assert.ok(target);
    assert.equal(rallyCapacity(3, { ...target, teamSize: 2 }, 4), 2);
    assert.equal(rallyCapacity(3, { ...target, teamSize: 0 }, 2), 3);
    assert.equal(rallyCapacity(0, { ...target, teamSize: 0 }, 2), 2);
    assert.equal(rallyCapacity(9, { ...target, teamSize: 0 }, 2), 4);
    assert.equal(rallyCapacity(0, undefined, 4), 4);
    assert.equal(rallyCapacity(0, undefined, 0), 1);
    assert.equal(rallyJoinSlots(4), 3);
    assert.equal(rallyJoinSlots(2), 1);
    assert.equal(rallyJoinSlots(1), 0);
});

test('行动力消耗、倒计时与手动/自动加入开关读取目标表覆盖', () => {
    const base = loadRallyConfig();
    const target = base.targets.get(9002);
    assert.ok(target);
    assert.equal(rallyStaminaCost(60, { ...target, staminaCostOverride: 45 }), 45);
    assert.equal(rallyStaminaCost(60, { ...target, staminaCostOverride: 0 }), 60);
    assert.equal(rallyStaminaCost(60, undefined), 60);
    assert.equal(rallyCountdownSeconds(25, { ...target, rallyCountdownSeconds: 30 }), 30);
    assert.equal(rallyCountdownSeconds(25, { ...target, rallyCountdownSeconds: -1 }), 25);
    assert.equal(rallyCountdownSeconds(25, undefined), 25);
    assert.equal(rallyManualJoinOpen({ ...target, allowManualJoin: true }), true);
    assert.equal(rallyManualJoinOpen({ ...target, allowManualJoin: false }), false);
    assert.equal(rallyManualJoinOpen(undefined), false);
    assert.equal(rallyEntryOpen(true, undefined), true);
});

test('倒计时按 countdownEndAt − 当前秒数向上取整，归零后不为负', () => {
    assert.equal(rallyCountdownRemain(1000, 975), 25);
    assert.equal(rallyCountdownRemain(1000, 999.2), 1);
    assert.equal(rallyCountdownRemain(1000, 1000), 0);
    assert.equal(rallyCountdownRemain(1000, 1200), 0);
    assert.equal(rallyCountdownRemain(0, 100), 0);
});

test('伤害加成：精确匹配 → 超出取最高档 → 回退全局 rallyDamageBonusPct', () => {
    const tiers = [{ memberCount: 1, pct: 3 }, { memberCount: 2, pct: 5 }, { memberCount: 3, pct: 8 }];
    assert.equal(rallyDamageBonusFor(tiers, 1, 5), 3);
    assert.equal(rallyDamageBonusFor(tiers, 2, 5), 5);
    assert.equal(rallyDamageBonusFor(tiers, 3, 8), 8);
    assert.equal(rallyDamageBonusFor(tiers, 4, 5), 8);
    assert.equal(rallyDamageBonusFor([], 2, 5), 5);
    assert.equal(rallyDamageBonusFor([{ memberCount: 2, pct: 6 }], 1, 5), 5);
    assert.equal(rallyDamageBonusFor([{ memberCount: 1, pct: 3 }], 3, 5), 3);
});

test('自动加入次数受 autoJoinMaxCount、体力上限与当前行动力三重约束', () => {
    const input = { maxCount: 10, staminaCap: 120, singleCost: 30, stamina: 100 };
    assert.equal(rallyAutoJoinMaxCount(input), 3);
    assert.equal(rallyAutoJoinMaxCount({ ...input, staminaCap: 0, stamina: 500 }), 10);
    assert.equal(rallyAutoJoinMaxCount({ ...input, stamina: 500 }), 4);
    assert.equal(rallyAutoJoinMaxCount({ ...input, stamina: 500, maxCount: 3 }), 3);
    assert.equal(rallyAutoJoinMaxCount({ ...input, singleCost: 0 }), 0);
    assert.equal(rallyAutoJoinMaxCount({ ...input, stamina: 29 }), 0);
    assert.equal(rallyAutoJoinMaxCount({ ...input, stamina: -10 }), 0);
});

test('预扣预览 = min(次数×单次, 上限)；不能按未封顶值预览', () => {
    assert.equal(rallyAutoJoinPrepaid(3, 30, 120), 90);
    assert.equal(rallyAutoJoinPrepaid(5, 30, 0), 150);
    assert.equal(rallyAutoJoinPrepaid(5, 30, 120), 120);
    assert.equal(rallyAutoJoinPrepaid(0, 30, 120), 0);
    assert.equal(rallyAutoJoinPrepaid(2, 0, 120), 0);
});

test('退还按 unitPrice=floor(prepaid/totalCount) 计算，不按 totalCount×单次消耗', () => {
    assert.equal(rallyAutoJoinUnitPrice(120, 10), 12);
    assert.equal(rallyAutoJoinUnitPrice(100, 3), 33);
    assert.equal(rallyAutoJoinUnitPrice(100, 0), 0);
    assert.equal(rallyAutoJoinRefund(120, 3, 10), 84);
    assert.equal(rallyAutoJoinRefund(120, 3, 10) === 120 - 3 * 30, false);
    assert.equal(rallyAutoJoinRefund(100, 1, 3), 67);
    assert.equal(rallyAutoJoinRefund(100, 3, 3), 0);
    assert.equal(rallyAutoJoinRefund(100, 9, 3), 0);
    assert.equal(rallyAutoJoinRefund(100, 0, 3), 100);
    assert.equal(rallyAutoJoinRefund(0, 3, 10), 0);
    assert.equal(rallyAutoJoinRefund(120, 3, 0), 0);
});

test('bigmapMonster.rallyDamageBonusTiers：单对象与数组都能解析，坏值降级为空档位', () => {
    const raw = (name: string) => JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'));
    const tables = (): Record<string, unknown> => Object.fromEntries(
        Object.values(BIGMAP_TABLE).map(name => [name, raw(name)]),
    );
    const base = parseBigMapConfig(tables());
    assert.deepEqual(base.monsters.get(9001)?.battle?.rallyDamageBonusTiers.map(tier => ({ ...tier })), [{ memberCount: 1, pct: 3 }]);
    assert.deepEqual(base.monsters.get(9003)?.battle?.rallyDamageBonusTiers.map(tier => ({ ...tier })), [
        { memberCount: 1, pct: 3 }, { memberCount: 2, pct: 5 }, { memberCount: 3, pct: 8 },
    ]);
    assert.deepEqual(base.monsters.get(8001)?.battle?.rallyDamageBonusTiers ?? [], []);

    for (const bad of ['not-json', 123, { memberCount: 0, pct: 3 }, [{ memberCount: 1, pct: -1 }], [null]]) {
        const changed = tables();
        const rows = JSON.parse(readFileSync('assets/remoteRef/bigmapMonster.json', 'utf8'));
        const keys: string[] = rows.k;
        const tierIndex = keys.indexOf('rallyDamageBonusTiers');
        const idIndex = keys.indexOf('monsterId');
        rows.v[rows.v.findIndex((row: unknown[]) => Number(row[idIndex]) === 9003)][tierIndex] = bad;
        changed[BIGMAP_TABLE.Monster] = rows;
        const config = parseBigMapConfig(changed);
        assert.deepEqual(config.monsters.get(9003)?.battle?.rallyDamageBonusTiers ?? [], [], `坏值 ${JSON.stringify(bad)}`);
    }
});

test('手动列表等级筛选步进：0 表示不限，上下限互相约束，越界步进保持原对象', () => {
    const none = { levelMin: 0, levelMax: 0 };
    assert.equal(stepRallyListFilter(none, 'min', -1), none, '下限已不限时再减应无变化');
    assert.deepEqual(stepRallyListFilter(none, 'min', 1), { levelMin: 1, levelMax: 0 });
    assert.deepEqual(stepRallyListFilter(none, 'max', 1), { levelMin: 0, levelMax: 1 });
    assert.deepEqual(stepRallyListFilter({ levelMin: 1, levelMax: 0 }, 'max', -1), { levelMin: 1, levelMax: 0 });
    assert.deepEqual(stepRallyListFilter({ levelMin: 3, levelMax: 5 }, 'min', 1), { levelMin: 4, levelMax: 5 });
    assert.deepEqual(stepRallyListFilter({ levelMin: 3, levelMax: 5 }, 'max', -1), { levelMin: 3, levelMax: 4 });
    assert.deepEqual(stepRallyListFilter({ levelMin: 5, levelMax: 5 }, 'min', 1), { levelMin: 5, levelMax: 5 }, '下限不能越过上限');
    assert.deepEqual(stepRallyListFilter({ levelMin: 5, levelMax: 0 }, 'max', 1), { levelMin: 5, levelMax: 5 }, '上限从 0 起调不得小于下限');
    assert.deepEqual(stepRallyListFilter({ levelMin: 2, levelMax: 4 }, 'max', 0), { levelMin: 2, levelMax: 4 }, 'delta=0 不改变原值');
    assert.deepEqual(stepRallyListFilter({ levelMin: 99, levelMax: 0 }, 'min', 1), { levelMin: 99, levelMax: 0 }, '等级封顶 99');
});
