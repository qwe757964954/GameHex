/**
 * 第 63 批（2026-12-02）：镭射飞龙 68010「追踪导弹」101003 的三件事一起收口。
 *
 *  ① 撤掉 `ZC_EFFECT_MISSILE_BY_UNIT['68010'].count`（原值 3）：
 *     发数改回听 `pvpSkillPlan.strikeCount` 的 3 / 4 / 5（设计案第 50 行 K/L/M）。
 *  ② L3「导弹飞行速度提高 20%」落表：`skillParamJson.strikeMissileSpeedRate = 1.2`，
 *     消费点在 `ZCSkillTriggerSystem`（`missileFx.speed × 倍率`）。
 *  ③ 倍率只乘在**登记速度**上：没登记 `speed` 的 68024（急冻瓜）保持 `undefined`，
 *     继续回落 `attackProfile.projectileSpeed` —— 先乘再判空会乘出 NaN，弹体直接不动。
 *
 * 🔴 这里钉的是「trigger 产出的 options.missileSpeed」，不是「弹体最后飞多快」：
 *    后者由 `strikeTargets` 原样使用（`zcds-second-active` 那条覆盖了发数口径）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import type { ZCSkillRuntimeDefinition } from '../assets/script/app/zcds/model/ZCSkillRuntime';
import type { IZCStrikeOptions } from '../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import { ZCSkillTriggerSystem } from '../assets/script/app/zcds/model/systems/ZCSkillTriggerSystem';
import { zcMissileFxOf } from '../assets/script/app/zcds/model/ZCCombatEffectFlight';

function perOwner<T>(factory: () => T): Record<ZCOwner, T> {
    return { [ZCOwner.Player]: factory(), [ZCOwner.Enemy]: factory() } as Record<ZCOwner, T>;
}

function makeUnit(id: number, owner: ZCOwner, x: number, unitId: string): ZCUnitState {
    return {
        id, owner, unitId, cardId: String(id), tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0,
        hp: 100000, maxHp: 100000, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: 0, completedAttackCount: 0,
    };
}

function makeHarness(unitId: string, parameters: Record<string, number>) {
    const source = makeUnit(1, ZCOwner.Player, 0, unitId);
    const target = makeUnit(2, ZCOwner.Enemy, 60, '68028');
    const strikes: IZCStrikeOptions[] = [];

    const runtime: ZCSkillRuntimeDefinition = {
        unitId, skillId: 30719, behaviorKey: 'random_strike',
        trigger: 'none', stateMode: 'none', parameters: { ...parameters },
    };

    const state = {
        version: 4, elapsedSeconds: 0, durationSeconds: 300,
        playerGold: 0, enemyGold: 0, artifactReadyUses: 0, artifactCharge: 0,
        artifactCooldown: 0, enemyFrozenSeconds: 0, status: 'running', resultReason: '',
        hexes: [], units: [source, target], nextUnitId: 3,
        incomeClock: 0, aiClock: 0, towerClock: 0, spawnClocks: {},
        drawCursor: perOwner(() => 0),
        allRandomNonGoldDraws: perOwner(() => 0),
        builtTypeCounts: perOwner(() => ({})),
        combatEvents: [], projectiles: [], nextCombatEventId: 1, groundZones: [],
        statusEffects: { nextUid: 1, units: [] },
    } as unknown as ZCSnapshot;

    const triggerContext = {
        statusSystem: {
            statModsOf: () => ({}),
            exportSnapshot: () => ({ nextUid: 1, units: [] }),
            hasDef: () => false,
            register: () => undefined,
        },
        runtimeOf: () => runtime,
        fireBurst: () => undefined,
        cast: () => false,
        strike: (_unit: ZCUnitState, options: IZCStrikeOptions) => {
            strikes.push(options);
            return Math.round(options.count);
        },
        healUnit: () => undefined,
        statPatchOf: () => ({}),
        distanceScale: 0.3,
        attackReachOf: () => 1000,
    } as unknown as Parameters<typeof ZCSkillTriggerSystem.tick>[2];

    return {
        state,
        strikes,
        /** 攒够 1 次普攻就开火（`strikeEvery = 1`）。*/
        step: (dt: number) => {
            state.elapsedSeconds += dt;
            ZCSkillTriggerSystem.tick(state, dt, triggerContext);
        },
    };
}

/** 跑一发：首帧记基线，把攻击计数推到 1 让它落地。*/
function fireOnce(harness: ReturnType<typeof makeHarness>): IZCStrikeOptions {
    harness.step(0.05);
    assert.equal(harness.strikes.length, 0, '开局不许直接开火');
    (harness.state.units as ZCUnitState[])[0].completedAttackCount = 1;
    harness.step(0.05);
    assert.equal(harness.strikes.length, 1, '攒够 1 次普攻后开火');
    return harness.strikes[0];
}

const BASE = {
    strikeEvery: 1, strikeCount: 3, strikeRadius: 1100,
    strikeDamageRate: 3, strikeNearest: 1,
};

test('① 目录不再登记恒定发数：68010 的 count 必须是 undefined', () => {
    const missile = zcMissileFxOf('68010');
    assert.ok(missile, '镭射飞龙必须登记导弹弹体/爆炸 prefab');
    assert.equal(missile.count, undefined, '发数听 pvpSkillPlan.strikeCount（3/4/5）');
    assert.equal(missile.speed, 200, '登记速度仍是 200');
});

test('② L3 提速 20%：strikeMissileSpeedRate=1.2 ⇒ 200 × 1.2 = 240', () => {
    const fired = fireOnce(makeHarness('68010', { ...BASE, strikeMissileSpeedRate: 1.2 }));
    assert.equal(fired.missileSpeed, 240, '倍率要真的乘进 missileSpeed');
});

test('③ 不配倍率时速度逐字不变（L1/L2 仍是 200）', () => {
    const fired = fireOnce(makeHarness('68010', { ...BASE }));
    assert.equal(fired.missileSpeed, 200, '缺省倍率 = 1');
});

test('④ 倍率只作用于登记速度：68024 没登记 speed ⇒ 保持 undefined，不乘出 NaN', () => {
    const fired = fireOnce(makeHarness('68024', { ...BASE, strikeMissileSpeedRate: 1.2 }));
    assert.equal(fired.missileSpeed, undefined, '回落 attackProfile.projectileSpeed 的那条路不能被污染');
    assert.ok(!Number.isNaN(fired.missileSpeed), 'NaN 会让弹体原地不动');
});

test('⑤ 发数由 strikeCount 决定：三档 3 / 4 / 5', () => {
    for (const count of [3, 4, 5]) {
        const fired = fireOnce(makeHarness('68010', { ...BASE, strikeCount: count }));
        assert.equal(fired.count, count, `strikeCount=${count} 要原样传下去`);
        assert.equal(fired.missileCount, undefined, '恒定发数不再登记 ⇒ volley 听 victims');
    }
});
