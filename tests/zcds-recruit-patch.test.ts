import assert from 'node:assert/strict';
import test from 'node:test';
import { ZCEconomySystem, ZC_BARRACKS_SPAWN_INTERVAL_SECONDS, type ZCEconomyContext } from '../assets/script/app/zcds/model/systems/ZCEconomySystem';
import type { ZCDeckCard } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCHexState, ZCSnapshot } from '../assets/script/app/zcds/model/ZCGameTypes';

function barracks(): ZCHexState {
    return {
        id: 0, owner: 'player', building: 'barracks', cardId: 'card', tier: 1,
        hp: 100, constructionRemainingSeconds: 0,
    } as ZCHexState;
}

function match(): { context: ZCEconomyContext; spawned: number[]; card: ZCDeckCard } {
    const card = { id: 'card', unitId: 'unit', cycleBaseValue: 2 } as ZCDeckCard;
    const spawned: number[] = [];
    const context: ZCEconomyContext = {
        rules: { unitCapPerSide: 20, spawnMinimumSeconds: 0.1 } as ZCEconomyContext['rules'],
        owners: ['player', 'enemy'],
        homeId: () => 0,
        bonuses: () => ({}) as ReturnType<ZCEconomyContext['bonuses']>,
        cardById: () => card,
        cycleSeconds: () => 4,
        grantGold: () => {},
        constructionComplete: () => {},
        unitCount: () => spawned.length,
        random: () => 0.37,
        hexCenter: () => ({ x: 0, y: 0 }),
        spawnUnit: () => { spawned.push(spawned.length + 1); },
        recruitPatch: () => ({
            recruitCdFlat: 1, recruitCdPct: -20, recruitMaxNumFlat: 3,
            singleRecruitNumFlat: 1, singleRecruitLegionCountFlat: 1,
        }),
    };
    return { context, spawned, card };
}

test('首批与周期产兵共用数量和人口限制，倒计时采用修正后的间隔，同批 0.25s 错峰', () => {
    const { context, spawned, card } = match();
    const hex = barracks();
    const state = {
        hexes: [hex], spawnClocks: { 'barracks:0': 0 }, elapsedSeconds: 0,
    } as unknown as ZCSnapshot;
    assert.equal(ZCEconomySystem.recruitIntervalSeconds(hex, card, context), 4);
    ZCEconomySystem.spawnFirstBarracksUnit(state, hex, context);
    assert.equal(spawned.length, 1, '首批第一只立即出生');
    for (let count = 2; count <= 3; count += 1) {
        state.elapsedSeconds += ZC_BARRACKS_SPAWN_INTERVAL_SECONDS;
        ZCEconomySystem.flushBarracksSpawns(state, context);
        assert.equal(spawned.length, count, '同批每 0.25s 补一只');
    }
    ZCEconomySystem.tickBarracks(state, 4, context);
    assert.equal(spawned.length, 3, '人口上限截断后不再多出');
    assert.equal(state.spawnClocks['barracks:0'], 0);
});

test('未配置 recruitPatch 时仍按卡表数量和原有间隔产兵', () => {
    const { context, spawned, card } = match();
    delete context.recruitPatch;
    const hex = barracks();
    const state = {
        hexes: [hex], spawnClocks: { 'barracks:0': 0 }, elapsedSeconds: 0,
    } as unknown as ZCSnapshot;
    assert.equal(ZCEconomySystem.recruitIntervalSeconds(hex, card, context), 4);
    ZCEconomySystem.spawnFirstBarracksUnit(state, hex, context);
    assert.equal(spawned.length, 1, '首批第一只立即出生');
    state.elapsedSeconds += ZC_BARRACKS_SPAWN_INTERVAL_SECONDS;
    ZCEconomySystem.flushBarracksSpawns(state, context);
    assert.equal(spawned.length, 2);
});
