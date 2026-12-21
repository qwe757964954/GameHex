import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    defenceMonsterScale, ZC_DEFENCE_SPAWN_INTERVAL_SECONDS, ZC_DEFENCE_SPAWN_RADIUS, ZCGameModel,
} from '../assets/script/app/zcds/model/ZCGameModel';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { configureZCMap } from '../assets/script/app/zcds/model/ZCMapConfig';
import { projectDefenceWave } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import { captureZCMatchConfig, type ZCMatchConfig, type ZCPveDefenceWave } from '../assets/script/app/zcds/model/ZCMatchConfig';
import type { ZCHexState, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import type { ZCDeckCard } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCUnitTargeting } from '../assets/script/app/zcds/model/systems/ZCUnitTargeting';
import { ZCSnapshotCodec } from '../assets/script/app/zcds/model/ZCSnapshotCodec';
import { assetPath } from './helpers/asset-paths';

function rows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

const tableNames = [
    'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
    'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
    'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
    'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus',
];
loadPvpTables(Object.fromEntries(tableNames.map((name) => [name, rows(name)])) as unknown as ZCPvpTables);
configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/normal.json'), 'utf8')));

function defenceConfig(waves: readonly ZCPveDefenceWave[]): ZCMatchConfig {
    const base = captureZCMatchConfig();
    const playable = base.enemyDeck.find((card) => card.unitId);
    assert.ok(playable, 'test requires a spawnable enemy card');
    return captureZCMatchConfig({
        ...base,
        enemyDeck: [playable],
        pveDefence: {
            waves: waves.map((wave) => ({ ...wave, cardId: playable.id })),
        },
    });
}

// 波次系数是叠加在服务端关卡级倍率之上的第二乘区：同一张卡两波不同系数 ⇒ 两波数值必须不同。
const timedWaves: readonly ZCPveDefenceWave[] = [
    { waveId: 1, showAtSeconds: .1, cardId: '', monsterCount: 1, tier: 1, hpRate: 1, attackRate: 1 },
    { waveId: 2, showAtSeconds: .2, cardId: '', monsterCount: 1, tier: 1, hpRate: 2, attackRate: 1.5 },
];

test('territory defence spawns configured waves at deterministic times and applies local wave rates', () => {
    const config = defenceConfig(timedWaves);
    const largeStep = new ZCGameModel(null, () => .25, config);
    const smallSteps = new ZCGameModel(null, () => .25, config);

    assert.deepEqual(largeStep.defenceWaveProgress, {
        totalWaves: 2,
        spawnedWaves: 0,
        currentWaveId: null,
        nextWaveId: 1,
        secondsUntilNextWave: .1,
        aliveEnemies: 0,
        // 一波动还没出：本波血条三个数全是空值（HUD 会画一条空条）
        currentWaveHp: 0,
        currentWaveMaxHp: 0,
        currentWaveHpRate: 1,
        currentWaveCardId: null,
        currentWaveIsBoss: false,
    });
    largeStep.tick(.05);
    assert.equal(largeStep.snapshot.units.length, 0);
    largeStep.tick(.05);
    assert.equal(largeStep.snapshot.units.length, 1);
    const first = largeStep.snapshot.units[0];
    assert.equal(first.attackMultiplier, 1);
    assert.deepEqual(largeStep.defenceWaveProgress, {
        totalWaves: 2,
        spawnedWaves: 1,
        currentWaveId: 1,
        nextWaveId: 2,
        secondsUntilNextWave: .1,
        aliveEnemies: 1,
        // 本波血条 = 本波剩余 / 本波总：分母是**生成那一刻记下**的 maxHp（不随死亡变小）
        currentWaveHp: first.hp,
        currentWaveMaxHp: first.maxHp,
        currentWaveHpRate: 1,
        currentWaveCardId: first.cardId,
        // 2 波配置里第 1 波是普通小怪：只有最后一波才是 BOSS
        currentWaveIsBoss: false,
    });

    largeStep.tick(.1);
    assert.equal(largeStep.snapshot.units.length, 2);
    const second = largeStep.snapshot.units.find((unit) => unit.id !== first.id);
    assert.ok(second);
    assert.equal(second.attackMultiplier, 1.5, '应用本波攻击系数');
    assert.equal(second.maxHp, Math.max(1, Math.round(first.maxHp * 2)), '应用本波生命系数');
    assert.deepEqual(largeStep.defenceWaveProgress, {
        totalWaves: 2,
        spawnedWaves: 2,
        currentWaveId: 2,
        nextWaveId: null,
        secondsUntilNextWave: null,
        aliveEnemies: 2,
        // 切到第 2 波后条只统计**第 2 波**的怪（第 1 波还活着但不算进这条）
        currentWaveHp: second.hp,
        currentWaveMaxHp: second.maxHp,
        // `X{n}` 是关卡级 × 本波系数后的综合倍率
        currentWaveHpRate: 2,
        currentWaveCardId: second.cardId,
        currentWaveIsBoss: true,
    });

    for (let index = 0; index < 4; index += 1) smallSteps.tick(.05);
    assert.deepEqual(smallSteps.exportSnapshot(), largeStep.exportSnapshot());
});

test('塔防清空本轮怪物后立即出下一波，死亡动画不阻塞且不连出多波', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: .1, cardId: '', monsterCount: 2, tier: 1 },
        { waveId: 2, showAtSeconds: 30, cardId: '', monsterCount: 1, tier: 1 },
        { waveId: 3, showAtSeconds: 60, cardId: '', monsterCount: 1, tier: 1 },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 0, '首波仍等待配置时间');
    model.tick(.05);
    // 2026-11-20：同一波逐只出怪（间隔 0.15s）⇒ 触发那一拍只出第一只。
    assert.equal(model.snapshot.units.length, 1, '波次触发当拍只出一只');
    const firstWave = [...model.snapshot.units];
    Object.assign(firstWave[0], { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1, '排队中的第二只还没出生，也要继续等待');
    while (model.snapshot.units.length < 2) model.tick(.05);
    assert.equal(model.snapshot.units.length, 2, '间隔到点后补出第二只');
    Object.assign(model.snapshot.units[1], { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 2, '清空后无需等到 30 秒');
    assert.equal(model.defenceWaveProgress?.aliveEnemies, 1, '只提前生成下一波');
    assert.equal(model.snapshot.status, 'playing');

    const restored = new ZCGameModel(model.exportSnapshot(), () => .25, config);
    assert.equal(restored.defenceWaveProgress?.spawnedWaves, 2, '恢复快照保留提前出怪进度');
    restored.tick(.05);
    assert.equal(restored.defenceWaveProgress?.spawnedWaves, 2, '恢复后不重复生成第二波');
    for (const unit of restored.snapshot.units) {
        Object.assign(unit, { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    }
    restored.tick(.05);
    assert.equal(restored.defenceWaveProgress?.spawnedWaves, 3);
    for (const unit of restored.snapshot.units) {
        Object.assign(unit, { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    }
    restored.tick(.05);
    assert.equal(restored.snapshot.status, 'victory', '末波清空正常结算');
    for (const index of [-1, .5, 4, '2']) {
        assert.throws(() => new ZCGameModel({
            ...model.exportSnapshot(), nextDefenceWaveIndex: index,
        } as unknown as ReturnType<ZCGameModel['exportSnapshot']>, () => .25, config), /nextDefenceWaveIndex/);
    }
    restored.reset();
    assert.equal(restored.defenceWaveProgress?.spawnedWaves, 0, '重开清空提前出怪进度');
    restored.tick(.05);
    assert.equal(restored.defenceWaveProgress?.spawnedWaves, 0, '重开后首波重新等待');
});

test('塔防场景剩余 ≤ restMonsterNum 时提前出下一波，队列未出也算剩余', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: .1, cardId: '', monsterCount: 4, tier: 1 },
        { waveId: 2, showAtSeconds: 50, cardId: '', monsterCount: 1, tier: 1, restMonsterNum: 2 },
        { waveId: 3, showAtSeconds: 80, cardId: '', monsterCount: 1, tier: 1 },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1, '首波触发只出第一只');
    // 1 只已死 + 队列 3 只未出 ⇒ 剩余 3 > 2，不能提前
    Object.assign(model.snapshot.units[0], { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1, '队列里未出生的怪也计入剩余');
    while (model.snapshot.units.length < 4) model.tick(.05);
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1, '4 只全出生后剩 3 只 > 2，仍不提前');
    Object.assign(model.snapshot.units[1], { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 2, '剩余 2 ≤ restMonsterNum=2 提前出第二波');
    assert.equal(model.defenceWaveProgress?.currentWaveId, 2);
    // 第三波没配 restMonsterNum ⇒ 阈值 0，沿用旧口径：场上还有怪就不提前
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 2, '缺省阈值 0：场上还有怪不提前');
    for (const unit of model.snapshot.units) {
        Object.assign(unit, { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    }
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 3, '清场后仍按旧口径提前第三波');
});

test('塔防首波永远等配置时间，配了 restMonsterNum 也不提前', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: 10, cardId: '', monsterCount: 1, tier: 1, restMonsterNum: 5 },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 0, '首波不吃剩余提前出怪阈值');
});

test('塔防没有三分钟时限，超过原结束时间后仍能出怪、继续战斗和正常结算', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: 181, cardId: '', monsterCount: 1, tier: 1 },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    assert.equal(model.remainingSeconds, null, '塔防不提供结束倒计时');
    const saved = model.exportSnapshot();
    saved.durationSeconds = 180;
    saved.elapsedSeconds = 179.95;
    const continuing = new ZCGameModel(saved, () => .25, config);
    continuing.tick(.1);
    assert.equal(continuing.snapshot.status, 'playing', '超过三分钟不按分数结算');
    assert.ok(continuing.snapshot.elapsedSeconds > 180);
    assert.equal(continuing.remainingSeconds, null);
    continuing.tick(1);
    assert.equal(continuing.defenceWaveProgress?.spawnedWaves, 1, '超过三分钟继续生成波次');
    assert.equal(continuing.snapshot.status, 'playing', '末波存活时不结束');
    const restored = new ZCGameModel(continuing.exportSnapshot(), () => .25, config);
    assert.equal(restored.snapshot.status, 'playing', '超时快照恢复仍继续战斗');
    const brokenHome = restored.exportSnapshot();
    brokenHome.hexes[config.map.playerHomeId].hp = 0;
    assert.equal(new ZCGameModel(brokenHome, () => .25, config).snapshot.status, 'defeat');
    for (const unit of restored.snapshot.units) Object.assign(unit, { hp: 0, battleState: 'dead' });
    restored.tick(.05);
    assert.equal(restored.snapshot.status, 'victory', '超时后仍按清空末波结算');

    const normal = new ZCGameModel(null, () => .25, captureZCMatchConfig({ ...config, pveDefence: undefined }));
    assert.equal(normal.remainingSeconds, normal.snapshot.durationSeconds, '普通对战保留时限');
});

test('本波血条：分子随存活血量走，分母固定在生成那一刻', () => {
    const config = defenceConfig(timedWaves);
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.1);
    const unit = model.snapshot.units[0];
    assert.ok(unit, '第一波应当已经出怪');
    const wave = model.defenceWaveProgress;
    assert.ok(wave);
    assert.equal(wave.currentWaveMaxHp, unit.maxHp, '分母 = 生成那一刻的 maxHp');
    assert.equal(wave.currentWaveCardId, unit.cardId, 'HUD 靠这个 id 取首领头像与名字');

    // 打掉四分之三：分子要跟着掉，分母**不许**跟着掉（否则血条永远满格）
    // ⚠️ 快照里的字段是 `readonly`（对外是只读视图）⇒ 用 `Object.assign` 改活状态，
    //    与 `zcds-hud.test.ts` 改快照的手法是同一个。
    Object.assign(unit, { hp: Math.max(1, Math.round(unit.maxHp / 4)) });
    assert.equal(model.defenceWaveProgress?.currentWaveHp, unit.hp);
    assert.equal(model.defenceWaveProgress?.currentWaveMaxHp, unit.maxHp);

    // 死掉的怪不再计入剩余血量（分母保持不动）
    Object.assign(unit, { battleState: 'dead' });
    assert.equal(model.defenceWaveProgress?.currentWaveHp, 0);
    assert.equal(model.defenceWaveProgress?.currentWaveMaxHp, unit.maxHp);
});

test('首领关的敌方在首领出场前后都不翻格，首领仍按波次出场', () => {
    const interval = captureZCMatchConfig().rules.enemyAiIntervalSeconds;
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: interval * 2, cardId: '', monsterCount: 1, tier: 1, isBoss: true },
    ]);
    const model = new ZCGameModel(null, () => .1, config);
    const start = enemyDevelopedCount(model);
    advanceBy(model, interval + .1);
    assert.equal(enemyDevelopedCount(model), start, '首领出场前敌方不翻格');
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 0);

    advanceBy(model, interval * 2);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1);
    assert.equal(model.defenceWaveProgress?.currentWaveIsBoss, true);
    assert.equal(enemyDevelopedCount(model), start, '首领出场后敌方不翻格');
});

/** 普通（非塔防）局面：AI 会翻地块，用它量「翻地块速度」。 */
function aiConfig(openGrideTime?: number): ZCMatchConfig {
    const base = captureZCMatchConfig();
    return captureZCMatchConfig({ ...base, pveDefence: undefined, ...(openGrideTime === undefined ? {} : { openGrideTime }) });
}

/** `tick` 单次最多推进 5 秒，长时段要分批喂。 */
function advanceBy(model: ZCGameModel, seconds: number): void {
    let left = seconds;
    while (left > 1e-9) {
        const step = Math.min(left, 5);
        model.tick(step);
        left -= step;
    }
}

function enemyDevelopedCount(model: ZCGameModel): number {
    return model.snapshot.hexes.filter((hex) => hex.owner === 'enemy' && hex.developmentResolved).length;
}

test('openGrideTime 是「两次翻格之间的最小间隔」，从第一次翻格之后开始计时', () => {
    const capped = aiConfig(18);
    const free = aiConfig();
    // 兜底前提：不配 openGrideTime 时 AI 仍按全局间隔翻（否则这条用例量不到东西）。
    const fast = new ZCGameModel(null, () => .1, free);
    const before = enemyDevelopedCount(fast);
    advanceBy(fast, free.rules.enemyAiIntervalSeconds + .1);
    assert.ok(enemyDevelopedCount(fast) > before, '未配置时 AI 应该已经翻过地块');

    const model = new ZCGameModel(null, () => .1, capped);
    const start = enemyDevelopedCount(model);
    // 首格不被间隔拖后：间隔只管「两次点击之间的距离」，计时从第一次翻格之后才开始。
    advanceBy(model, .1);
    assert.equal(enemyDevelopedCount(model), start + 1, '第一格不受 openGrideTime 限制');
    // 之后 3 秒（远小于 18）一格都不许再翻 —— 这里量的是「间距」，不是全局 2.8s 的旧口径。
    advanceBy(model, 3);
    assert.equal(enemyDevelopedCount(model), start + 1, 'openGrideTime 内不许再翻');
    // 距首格满 18 秒：放开一拍，且只翻一格。
    advanceBy(model, 15);
    assert.equal(enemyDevelopedCount(model), start + 2, '到点只翻一格');
    // 再等不足 18 秒：不许接着翻。
    advanceBy(model, 2.9);
    assert.equal(enemyDevelopedCount(model), start + 2);
});

test('openGrideTime 的下限是 1 秒：填 1 真按 1 秒翻，不再被全局 2.8s 抬回去', () => {
    // 旧实现 `max(enemyAiIntervalSeconds, openGrideTime)` 会把 1~2.7 秒的配置**静默抬到 2.8s**，
    // 策划想调快等于没配（用户 2026-11-11）。现在下限固定 `ZC_AI_MIN_DEVELOP_INTERVAL_SECONDS = 1`。
    const fast = new ZCGameModel(null, () => .1, aiConfig(1));
    advanceBy(fast, 3.1);
    const fastCount = enemyDevelopedCount(fast);
    const slow = new ZCGameModel(null, () => .1, aiConfig());
    advanceBy(slow, 3.1);
    const slowCount = enemyDevelopedCount(slow);
    // 首格立刻翻，之后每 1 秒一拍 ⇒ 3.1 秒内 4 格；全局 2.8s 档只有 2 格。
    assert.ok(fastCount >= 4, `1 秒档 3.1s 内应翻 >= 4 格，实际 ${fastCount}`);
    assert.ok(fastCount > slowCount, `1 秒档必须比全局 2.8s 档快（${fastCount} vs ${slowCount}）`);
});

test('出怪表的怪物体型（monsterSize）要用上：BOSS 行放大模型，普通行保持原尺寸', () => {
    const base = captureZCMatchConfig();
    const playable = base.enemyDeck.filter((card) => card.unitId).slice(0, 2);
    assert.equal(playable.length, 2, 'test requires two spawnable enemy cards');
    const [minion, boss] = playable;
    const config = captureZCMatchConfig({
        ...base,
        enemyDeck: playable,
        pveDefence: {
            waves: [
                { waveId: 1, showAtSeconds: .05, cardId: minion.id, monsterCount: 1, tier: 1, monsterSize: 1 },
                { waveId: 2, showAtSeconds: .05, cardId: boss.id, monsterCount: 1, tier: 1, monsterSize: 2, isBoss: true },
            ],
        },
    });
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    const units = [...model.snapshot.units];
    const bossUnit = units.find((unit) => unit.cardId === boss.id);
    const minionUnit = units.find((unit) => unit.cardId === minion.id);
    assert.ok(bossUnit && minionUnit, '两波都要出场');
    assert.equal(bossUnit.gateScale, 2, 'BOSS 行的模型要按体型放大（gateScale 是视图缩放通道）');
    assert.equal(bossUnit.defenceBoss, true, 'BOSS 行单位带首领标记（模型头顶不叠小血条）');
    assert.equal(minionUnit.gateScale, undefined, '普通行不许被放大');
    assert.equal(minionUnit.defenceBoss, undefined, '普通行不带首领标记');
});

test('快照：首领标记 defenceBoss 随存读档保留，非布尔脏值被校验拒绝', () => {
    const base = captureZCMatchConfig();
    const playable = base.enemyDeck.filter((card) => card.unitId).slice(0, 1);
    assert.equal(playable.length, 1);
    const config = captureZCMatchConfig({
        ...base,
        enemyDeck: playable,
        pveDefence: {
            waves: [{ waveId: 1, showAtSeconds: .05, cardId: playable[0].id, monsterCount: 1, tier: 1, isBoss: true }],
        },
    });
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    const boss = model.snapshot.units[0];
    assert.equal(boss?.defenceBoss, true, 'BOSS 波单位带首领标记');
    const saved = ZCSnapshotCodec.clone(model.snapshot);
    assert.equal(saved.units[0].defenceBoss, true, '存档深拷贝保留标记');
    const restored = new ZCGameModel(saved, () => .25, config);
    assert.equal(restored.snapshot.units[0].defenceBoss, true, '读档后首领仍不叠小血条');
    const dirty = ZCSnapshotCodec.clone(model.snapshot);
    (dirty.units[0] as unknown as Record<string, unknown>).defenceBoss = 'yes';
    assert.ok(ZCSnapshotCodec.errors(dirty, config).some((error) => error.includes('defenceBoss')),
        '脏值被校验拒绝');
});

test('体型倍率：缺省 / 0 / 1 都不缩放，超上限封顶（防止表里手滑写大数）', () => {
    assert.equal(defenceMonsterScale(undefined), 1);
    assert.equal(defenceMonsterScale(null), 1);
    assert.equal(defenceMonsterScale(0), 1);
    assert.equal(defenceMonsterScale(1), 1);
    assert.equal(defenceMonsterScale(2), 2);
    assert.equal(defenceMonsterScale(99), 2.5);
    assert.equal(defenceMonsterScale(Number.NaN), 1);
});

test('塔防 BOSS 被打死即结算，未清完的中间波残兵不再阻塞胜利', () => {
    const base = captureZCMatchConfig();
    const playable = base.enemyDeck.filter((card) => card.unitId).slice(0, 2);
    assert.equal(playable.length, 2, 'test requires two spawnable enemy cards');
    const [minion, boss] = playable;
    const config = captureZCMatchConfig({
        ...base,
        enemyDeck: playable,
        pveDefence: {
            waves: [
                { waveId: 1, showAtSeconds: .05, cardId: minion.id, monsterCount: 1, tier: 1 },
                { waveId: 2, showAtSeconds: .05, cardId: boss.id, monsterCount: 1, tier: 1, isBoss: true },
            ],
        },
    });
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    const spawned = [...model.snapshot.units];
    const bossUnit = spawned.find((unit) => unit.cardId === boss.id);
    const minionUnit = spawned.find((unit) => unit.cardId === minion.id);
    assert.ok(bossUnit && minionUnit, '两波都该出场');
    assert.equal(model.snapshot.status, 'playing');

    // 只打死小怪：BOSS 还活着 ⇒ 不结算。
    Object.assign(minionUnit, { hp: 0, battleState: 'dead' });
    model.tick(.05);
    assert.equal(model.snapshot.status, 'playing', '清中间波不等于赢');

    // 打死 BOSS：即便还有别的怪，也立即胜利（「只有击败 BOSS 才算胜利」）。
    Object.assign(bossUnit, { hp: 0, battleState: 'dead' });
    model.tick(.05);
    assert.equal(model.snapshot.status, 'victory');
    assert.match(model.snapshot.resultReason, /BOSS 已被击败/);
});

test('territory defence settles victory after the final live monster and defeat after the player base is lost', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: .05, cardId: '', monsterCount: 1, tier: 1 },
    ]);
    const spawned = new ZCGameModel(null, () => .1, config);
    spawned.tick(.05);
    const cleared = JSON.parse(JSON.stringify(spawned.exportSnapshot()));
    for (const unit of cleared.units) {
        unit.hp = 0;
        unit.battleState = 'dead';
    }
    const victory = new ZCGameModel(cleared, () => .1, config);
    assert.equal(victory.snapshot.status, 'victory');
    assert.match(victory.snapshot.resultReason, /BOSS 已被击败/);

    const brokenBase = JSON.parse(JSON.stringify(new ZCGameModel(null, () => .1, config).exportSnapshot()));
    brokenBase.hexes[config.map.playerHomeId].hp = 0;
    const defeat = new ZCGameModel(brokenBase, () => .1, config);
    assert.equal(defeat.snapshot.status, 'defeat');
    assert.match(defeat.snapshot.resultReason, /已开发地块归零/);
});

test('塔防失败与普通关卡同口径：主城被毁但还有已开发地块时不失败，全部归零才失败', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: 999, cardId: '', monsterCount: 1, tier: 1 },
    ]);
    const seed = JSON.parse(JSON.stringify(new ZCGameModel(null, () => .1, config).exportSnapshot()));
    const home = seed.hexes[config.map.playerHomeId];
    // 玩家在别处还有一座已开发建筑（模拟塔防关卡多基地布局）
    const spare = seed.hexes.find((hex: ZCHexState) =>
        hex.owner === 'player' && hex.id !== home.id && hex.building === 'none');
    assert.ok(spare, '默认地图需要有玩家未开发格');
    Object.assign(spare, { building: 'barracks', hp: 60, maxHp: 60 });
    // 主城被打掉
    Object.assign(home, { hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0 });
    const surviving = new ZCGameModel(seed, () => .1, config);
    assert.equal(surviving.snapshot.status, 'playing', '主城没了但还有已开发建筑 ⇒ 不失败');

    const wiped = JSON.parse(JSON.stringify(surviving.exportSnapshot()));
    for (const hex of wiped.hexes) {
        if (hex.owner === 'player') Object.assign(hex, { building: 'none', hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0 });
    }
    const defeat = new ZCGameModel(wiped, () => .1, config);
    assert.equal(defeat.snapshot.status, 'defeat', '一个已开发地块都不剩才失败');
    assert.match(defeat.snapshot.resultReason, /已开发地块归零/);
});

interface ICombatHarness {
    damageWall(source: Pick<ZCUnitState, 'owner' | 'freeX' | 'freeY'>, wall: ZCHexState, damage: number): void;
    damageBuilding(source: Pick<ZCUnitState, 'owner'>, building: ZCHexState, damage: number): void;
    hasExposedWall(wall: ZCHexState): boolean;
    spawnUnit(owner: ZCUnitState['owner'], card: ZCDeckCard, tier: number, hexId: number): ZCUnitState | null;
    readonly unitTargeting: ZCUnitTargeting;
}

function waitingWaveConfig(): ZCMatchConfig {
    return defenceConfig([
        { waveId: 1, showAtSeconds: 999, cardId: '', monsterCount: 1, tier: 1 },
    ]);
}

test('塔防主城可受伤，摧毁后立即跳到末波 Boss，保留场上怪物且不重复出怪', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: .05, cardId: '', monsterCount: 1, tier: 1 },
        { waveId: 2, showAtSeconds: 50, cardId: '', monsterCount: 2, tier: 2 },
        { waveId: 3, showAtSeconds: 100, cardId: '', monsterCount: 1, tier: 4 },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    const combat = model as unknown as ICombatHarness;
    model.tick(.05);
    const first = model.snapshot.units[0];
    const home = model.snapshot.hexes[config.map.enemyHomeId];
    Object.assign(home, { wallHp: 0 });
    const hp = home.hp;
    combat.damageBuilding({ owner: 'player' }, home, 1);
    assert.equal(home.hp, hp - 1);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 1, '非致命伤不跳波');
    combat.damageBuilding({ owner: 'player' }, home, home.hp * 100);
    assert.equal(home.building, 'none');
    assert.equal(model.defenceWaveProgress?.currentWaveId, 3);
    assert.equal(model.defenceWaveProgress?.nextWaveId, null);
    assert.equal(model.snapshot.units.length, 2, '跳过中间波，已有第一波怪物保留');
    assert.equal(model.snapshot.units[0], first);
    const boss = model.snapshot.units.find((unit) => unit.id !== first.id);
    assert.ok(boss);
    assert.equal(boss.tier, 4, '按末波配置生成 Boss');
    assert.equal(boss.sourceHexId, home.id, 'Boss 从被摧毁的主城位置出现');
    assert.equal(model.defenceWaveProgress?.currentWaveMaxHp, boss.maxHp);
    assert.equal(model.damageStats.player.dealt, hp);
    combat.damageBuilding({ owner: 'player' }, home, 99999);
    model.tick(.05);
    assert.equal(model.snapshot.units.length, 2, '重复命中和后续计时不重复生成 Boss');
    assert.equal(model.snapshot.status, 'playing', '主城摧毁不能直接判胜');
    const restored = new ZCGameModel(model.exportSnapshot(), () => .25, config);
    assert.equal(restored.defenceWaveProgress?.currentWaveId, 3, '快照保留跳波进度');
    for (const unit of restored.snapshot.units) Object.assign(unit, { hp: 0, battleState: 'dead' });
    restored.tick(.05);
    assert.equal(restored.snapshot.status, 'victory');
});

test('塔防小兵通过实际攻击先破墙再拆主城，自动召出末波 Boss', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: 999, cardId: '', monsterCount: 2, tier: 1 },
        { waveId: 2, showAtSeconds: 1999, cardId: '', monsterCount: 1, tier: 4 },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    const home = model.snapshot.hexes[config.map.enemyHomeId];
    Object.assign(home, { hp: 1, wallHp: 1 });
    const card = config.playerDeck.find((entry) => entry.unitId);
    assert.ok(card);
    const soldier = (model as unknown as ICombatHarness).spawnUnit('player', card, 1, home.id);
    assert.ok(soldier);
    const point = config.map.hexes[home.id];
    Object.assign(soldier, { freeX: point.x + 1, freeY: point.y });
    for (let i = 0; i < 300 && model.defenceWaveProgress?.currentWaveId !== 2; i += 1) model.tick(.05);
    assert.equal(home.building, 'none');
    assert.equal(model.defenceWaveProgress?.currentWaveId, 2);
    assert.ok(model.snapshot.units.some((unit) => unit.owner === 'enemy' && unit.tier === 4));
    assert.equal(model.snapshot.status, 'playing');
});

test('塔防主城摧毁触发的 Boss 不被已有兵力上限吞掉', () => {
    const base = defenceConfig([
        { waveId: 1, showAtSeconds: .05, cardId: '', monsterCount: 1, tier: 1 },
        { waveId: 2, showAtSeconds: 100, cardId: '', monsterCount: 1, tier: 4 },
    ]);
    const config = captureZCMatchConfig({ ...base, rules: { ...base.rules, unitCapPerSide: 1 } });
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    const home = model.snapshot.hexes[config.map.enemyHomeId];
    Object.assign(home, { wallHp: 0 });
    (model as unknown as ICombatHarness).damageBuilding({ owner: 'player' }, home, home.hp);
    assert.equal(model.snapshot.units.length, 2);
    assert.ok(model.snapshot.units.some((unit) => unit.tier === 4));
    assert.equal(model.defenceWaveProgress?.currentWaveId, 2);
});

test('塔防末波已出场后拆城不重复出 Boss，首波前拆城也可直接召出末波', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: .05, cardId: '', monsterCount: 1, tier: 4 },
    ]);
    for (const spawnFirst of [false, true]) {
        const model = new ZCGameModel(null, () => .25, config);
        if (spawnFirst) {
            model.tick(.05);
            assert.equal(model.defenceWaveProgress?.spawnedWaves, 1);
        }
        const home = model.snapshot.hexes[config.map.enemyHomeId];
        Object.assign(home, { wallHp: 0 });
        (model as unknown as ICombatHarness).damageBuilding({ owner: 'player' }, home, home.hp);
        assert.equal(model.defenceWaveProgress?.spawnedWaves, 1);
        assert.equal(model.snapshot.units.length, 1);
        model.tick(.05);
        assert.equal(model.snapshot.status, 'playing');
    }
});

test('塔防敌方城墙可被击破，记录真实伤害与缺口', () => {
    const model = new ZCGameModel(null, () => .25, waitingWaveConfig());
    const combat = model as unknown as ICombatHarness;
    const wall = model.snapshot.hexes.find((hex) => hex.owner === 'enemy' && combat.hasExposedWall(hex));
    assert.ok(wall, '需要一段实际可攻击的敌方外墙');
    const beforeHp = wall.wallHp;
    const source = { owner: 'player' as const, freeX: 0, freeY: 0 };
    combat.damageWall(source, wall, beforeHp * 100);
    assert.equal(wall.wallHp, 0);
    assert.notEqual(wall.wallBreachedEdge, null);
    assert.equal(model.damageStats.player.dealt, beforeHp);
    assert.ok(model.floatTexts.length > 0);
    assert.equal(model.defenceWaveProgress?.spawnedWaves, 0, '仅破墙不触发 Boss');
});

test('波次模式保留向敌方城墙集结和攻击新怪的索敌能力', () => {
    const config = waitingWaveConfig();
    const model = new ZCGameModel(null, () => .25, config);
    const combat = model as unknown as ICombatHarness;
    const wall = model.snapshot.hexes.find((hex) => hex.owner === 'enemy' && combat.hasExposedWall(hex));
    const card = config.playerDeck.find((entry) => entry.unitId);
    assert.ok(wall && card);
    const soldier = combat.spawnUnit('player', card, 1, wall.id);
    assert.ok(soldier);
    const point = config.map.hexes[wall.id];
    Object.assign(soldier, { freeX: point.x + 1, freeY: point.y });
    combat.unitTargeting.acquire(soldier);
    assert.equal(combat.unitTargeting.current(soldier)?.kind, 'wall');
    const beforeHp = wall.wallHp;
    for (let i = 0; i < 80; i++) model.tick(.05);
    assert.ok(wall.wallHp < beforeHp, '等待下一波期间可以攻击城墙');
    const monster = combat.spawnUnit('enemy', card, 1, wall.id);
    assert.ok(monster);
    Object.assign(monster, { freeX: soldier.freeX, freeY: soldier.freeY });
    combat.unitTargeting.acquire(soldier);
    assert.equal(combat.unitTargeting.current(soldier)?.id, monster.id);
    assert.equal(combat.unitTargeting.current(soldier)?.kind, 'unit');
});

for (const structure of ['wall', 'building'] as const) {
    for (const state of ['idle', 'waitAttack', 'attack', 'move'] as const) {
        test(`波次新怪比${structure}远时，${state}状态及时离开建筑目标迎怪`, () => {
            const config = waitingWaveConfig();
            const model = new ZCGameModel(null, () => .25, config);
            const combat = model as unknown as ICombatHarness;
            const home = model.snapshot.hexes[config.map.enemyHomeId];
            if (structure === 'building') Object.assign(home, { wallHp: 0 });
            const card = config.playerDeck.find((entry) => entry.unitId);
            assert.ok(card);
            const soldier = combat.spawnUnit('player', card, 1, home.id);
            assert.ok(soldier);
            const point = config.map.hexes[home.id];
            Object.assign(soldier, { freeX: point.x + 1, freeY: point.y });
            combat.unitTargeting.acquire(soldier);
            assert.equal(combat.unitTargeting.current(soldier)?.kind, structure);
            Object.assign(soldier, { battleState: state, stateTime: 0, nextAttackAt: 10, waitUntil: 10 });
            const monster = combat.spawnUnit('enemy', card, 1, home.id);
            assert.ok(monster);
            Object.assign(monster, { freeX: point.x + 350, freeY: point.y });
            model.tick(.05);
            assert.equal(soldier.targetUnitId, monster.id, '怪物比建筑远也必须优先');
            assert.equal(soldier.targetWallHexId, null);
            assert.equal(soldier.targetBuildingHexId, null);
            assert.equal(soldier.battleState, 'move', '不等旧建筑攻击冷却结束才追怪');
            Object.assign(monster, { battleState: 'dead', hp: 0 });
            combat.unitTargeting.acquire(soldier);
            assert.equal(combat.unitTargeting.current(soldier)?.kind, structure, '怪物清完恢复原有集结目标');
        });
    }
}

test('普通对战仍按距离索敌，不因波次优先规则放弃更近的城墙', () => {
    const config = captureZCMatchConfig({ ...waitingWaveConfig(), pveDefence: undefined });
    const model = new ZCGameModel(null, () => .25, config);
    const combat = model as unknown as ICombatHarness;
    const home = model.snapshot.hexes[config.map.enemyHomeId];
    const card = config.playerDeck.find((entry) => entry.unitId);
    assert.ok(card);
    const soldier = combat.spawnUnit('player', card, 1, home.id);
    const monster = combat.spawnUnit('enemy', card, 1, home.id);
    assert.ok(soldier && monster);
    const point = config.map.hexes[home.id];
    Object.assign(soldier, { freeX: point.x + 1, freeY: point.y });
    Object.assign(monster, { freeX: point.x + 350, freeY: point.y });
    combat.unitTargeting.acquire(soldier);
    assert.equal(combat.unitTargeting.current(soldier)?.kind, 'wall');
});

test('波次模式我方建筑仍可受伤，普通对战敌方主城和城墙仍可被拆毁', () => {
    const config = waitingWaveConfig();
    const defence = new ZCGameModel(null, () => .25, config);
    const defenceCombat = defence as unknown as ICombatHarness;
    const playerWall = defence.snapshot.hexes.find((hex) => hex.owner === 'player' && defenceCombat.hasExposedWall(hex));
    assert.ok(playerWall);
    const playerWallHp = playerWall.wallHp;
    defenceCombat.damageWall({ owner: 'enemy', freeX: 0, freeY: 0 }, playerWall, 1);
    assert.equal(playerWall.wallHp, playerWallHp - 1);
    const playerHome = defence.snapshot.hexes[config.map.playerHomeId];
    Object.assign(playerHome, { wallHp: 0 });
    const playerHp = playerHome.hp;
    (defence as unknown as ICombatHarness).damageBuilding({ owner: 'enemy' }, playerHome, 1);
    assert.equal(playerHome.hp, playerHp - 1);

    const normal = new ZCGameModel(null, () => .25, captureZCMatchConfig({ ...config, pveDefence: undefined }));
    const combat = normal as unknown as ICombatHarness;
    const wall = normal.snapshot.hexes.find((hex) => hex.owner === 'enemy' && combat.hasExposedWall(hex));
    assert.ok(wall);
    combat.damageWall({ owner: 'player', freeX: 0, freeY: 0 }, wall, wall.wallHp * 2);
    assert.equal(wall.wallHp, 0);
    const home = normal.snapshot.hexes[config.map.enemyHomeId];
    Object.assign(home, { wallHp: 0 });
    combat.damageBuilding({ owner: 'player' }, home, home.hp * 2);
    assert.equal(home.building, 'none');
    assert.equal(home.owner, 'player');
});

test('塔防一波多只每只间隔 0.3s 逐只出怪，落点落在敌方基地直径 70px 圆内随机分布', () => {
    const config = defenceConfig([{ waveId: 1, showAtSeconds: .1, cardId: '', monsterCount: 4, tier: 1 }]);
    let seed = 20261216;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };
    const model = new ZCGameModel(null, random, config);
    model.tick(.1);
    const timeline = [model.snapshot.units.length];
    for (let step = 0; step < 18; step += 1) {
        model.tick(.05);
        timeline.push(model.snapshot.units.length);
    }
    // 触发那一拍出第一只，之后每 0.3s（= 6 拍）补一只：0.10 / 0.40 / 0.70 / 1.00。
    assert.deepEqual(
        timeline,
        [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4],
        '同一波逐只出怪，且间隔由 0.15s 放大到 0.3s',
    );
    assert.equal(ZC_DEFENCE_SPAWN_INTERVAL_SECONDS, .3, '原 0.15s 上再增 0.15s');
    assert.equal(ZC_DEFENCE_SPAWN_RADIUS, 35, '用户口径：以敌方基地为圆心、直径 70px');

    const home = config.map.hexes[config.map.enemyHomeId];
    const units = model.snapshot.units.filter((unit) => unit.battleState !== 'dead');
    assert.equal(units.length, 4);
    const points = units.map((unit) => ({
        x: unit.freeX - home.x,
        y: unit.freeY - home.y,
        distance: Math.hypot(unit.freeX - home.x, unit.freeY - home.y),
    }));
    for (const point of points) {
        assert.ok(point.distance > 0 && point.distance <= ZC_DEFENCE_SPAWN_RADIUS + 1e-6,
            `落点须在直径 70px 圆内（当前 ${point.distance.toFixed(2)}px）`);
    }
    assert.equal(new Set(points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`)).size, 4,
        '同一波怪物随机落在圆内不同点位，不再挤在同一处');
    for (const unit of units) assert.ok(unit.facingRadians < 0, '朝向朝向目标行军半平面');
});

test('塔防末波还在排队出怪时不算击败 BOSS', () => {
    const config = defenceConfig([
        { waveId: 1, showAtSeconds: .05, cardId: '', monsterCount: 1, tier: 1 },
        { waveId: 2, showAtSeconds: 100, cardId: '', monsterCount: 2, tier: 4, isBoss: true },
    ]);
    const model = new ZCGameModel(null, () => .25, config);
    model.tick(.05);
    Object.assign(model.snapshot.units[0], { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    // 清空第一波 ⇒ 末波提前触发，只出第一只 BOSS。
    model.tick(.05);
    assert.equal(model.defenceWaveProgress?.currentWaveId, 2);
    const bossUnits = model.snapshot.units.filter((unit) => unit.battleState !== 'dead');
    assert.equal(bossUnits.length, 1, '末波也是逐只出怪');
    Object.assign(bossUnits[0], { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    for (let step = 0; step < 2; step += 1) model.tick(.05);
    assert.equal(model.snapshot.status, 'playing', '还有一只没出生，不能因为场上空了就判胜');
    while (model.snapshot.units.filter((unit) => unit.battleState !== 'dead').length === 0) model.tick(.05);
    const last = model.snapshot.units.find((unit) => unit.battleState !== 'dead');
    assert.ok(last);
    Object.assign(last, { hp: 0, battleState: 'dead', deathRemoveAt: 100 });
    model.tick(.05);
    assert.equal(model.snapshot.status, 'victory', '末波真正清空才结算');
});

/**
 * ★ 塔防关的防守方也要发育（2026-11-23 用户报「NPC 还是翻不出新卡牌」）。
 *
 * 两处断点同时钉在这里：
 *  1. `tick()` 原来一刀切 `if (!this.pveDefence)` —— 首领关整段跳过通用敌方翻格，
 *     于是 NPC 半场永远是空地，配在 `npcTeam.npcCard` 里的卡组一张都用不上；
 *  2. 只有本关**真的配了卡组**（`npcDeckFromTeam`）才放行，否则首领关仍按原样由波次出怪。
 */
function defenceDeckConfig(npcDeckFromTeam: boolean): ZCMatchConfig {
    const base = captureZCMatchConfig();
    const wanted = new Set(['2001', '68001', '68002', '68019']);
    const deck = base.enemyDeck.filter((card: ZCDeckCard) => wanted.has(card.id));
    assert.ok(deck.length >= 3, `测试卡组至少要 3 张，实际 ${deck.map((card) => card.id).join(',')}`);
    return captureZCMatchConfig({
        ...base,
        enemyDeck: deck,
        npcDeckFromTeam,
        openGrideTime: 1,
        pveDefence: {
            waves: [{ waveId: 1, showAtSeconds: 9999, cardId: '', monsterCount: 1, tier: 1 }],
        },
    });
}

/** 走满 120 秒，返回防守方**除主城以外**真正开发出来的格子。*/
function developedByEnemy(config: ZCMatchConfig): ZCHexState[] {
    const model = new ZCGameModel(null, () => .7, config);
    for (let step = 0; step < 120 / .05; step += 1) model.tick(.05);
    // 主城（`building === 'hq'`）开局就是已开发的，不能算进「翻出来的格子」。
    return model.snapshot.hexes.filter((hex) => hex.owner === 'enemy'
        && hex.developmentResolved && hex.building !== 'hq');
}

test('★ 塔防关配了 NPC 卡组时防守方照常翻地块（不是整局站着不动）', () => {
    const equipped = developedByEnemy(defenceDeckConfig(true));
    assert.ok(equipped.length >= 3, `NPC 至少要开发 3 格，实际 ${equipped.length}`);

    // 对照组：摘掉标记就是旧行为 —— 首领关整段跳过 AI 翻格，只剩主城。
    const legacy = developedByEnemy(defenceDeckConfig(false));
    assert.equal(legacy.length, 0, `没有卡组标记时不该翻格，实际翻了 ${legacy.length} 格`);

    // 翻出来的建筑只能是卡组里的卡（系统卡 2001 金矿也算），不许冒出卡池外的兵种。
    const allowed = new Set(['2001', '68001', '68002', '68019']);
    for (const hex of equipped) {
        assert.ok(hex.cardId === null || allowed.has(String(hex.cardId)),
            `冒出了卡组外的卡：${hex.cardId}`);
    }
});

// 「出怪表 → 战斗」这一跳是本次数值架构的关键：曾经在这里把两列系数整个丢掉，
// 表里配了 BOSS 10 倍也不生效。用纯函数钉住：非 1 必带出，1 不写键，脏值退回基准。
test('出怪表的生命/攻击系数投影成波次乘区，等于 1 时不写键', () => {
    const scaled = projectDefenceWave({
        waveId: 3, showAtSeconds: 12, monsterId: 5001, pvpCardId: 6001,
        monsterCount: 10, hpRate: 2.5, attackRate: 1.2, isBoss: false, monsterSize: 1,
    });
    assert.equal(scaled.hpRate, 2.5);
    assert.equal(scaled.attackRate, 1.2);
    assert.equal(scaled.monsterSize, undefined, '体型 1 不写键');
    assert.equal(scaled.cardId, '6001');

    const plain = projectDefenceWave({
        waveId: 4, showAtSeconds: 20, pvpCardId: 6001, monsterCount: 5, hpRate: 1, attackRate: 1,
    });
    assert.ok(!('hpRate' in plain), '1 倍是关卡基准，不写键（旧表与旧快照同形）');
    assert.ok(!('attackRate' in plain));

    const dirty = projectDefenceWave({
        waveId: 5, showAtSeconds: 30, pvpCardId: 6001, monsterCount: 5,
        hpRate: Number.NaN, attackRate: -1, restMonsterNum: 0,
    });
    assert.ok(!('hpRate' in dirty) && !('attackRate' in dirty), '脏值按 1 处理，不把 NaN 带进战斗');
    assert.ok(!('restMonsterNum' in dirty), '阈值 0 是清场兜底，不写键');

    const early = projectDefenceWave({
        waveId: 6, showAtSeconds: 40, pvpCardId: 6001, monsterCount: 5,
        hpRate: 1, attackRate: 1, restMonsterNum: 10,
    });
    assert.equal(early.restMonsterNum, 10, '场景剩余提前出怪阈值带入战斗');
    const dirtyEarly = projectDefenceWave({
        waveId: 7, showAtSeconds: 50, pvpCardId: 6001, monsterCount: 5,
        hpRate: 1, attackRate: 1, restMonsterNum: Number.NaN,
    });
    assert.ok(!('restMonsterNum' in dirtyEarly), '非有限阈值按缺省处理');
});
