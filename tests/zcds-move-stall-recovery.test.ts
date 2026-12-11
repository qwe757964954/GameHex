import assert from 'node:assert/strict';
import test from 'node:test';
import { HEX_GRID_LOGICAL_ROW_STEP } from '../assets/script/core/hex/HexGridLayout';
import type { ZCDeckBonuses, ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCCombatTarget, ZCHexState, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import type { ZCMatchMap } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { ZCMapGeometry } from '../assets/script/app/zcds/model/ZCMapGeometry';
import { ZCMovementSystem, type ZCMovementContext } from '../assets/script/app/zcds/model/systems/ZCMovementSystem';
import { ZCUnitSystem, type IZCUnitContext } from '../assets/script/app/zcds/model/systems/ZCUnitSystem';
import { ZCTargetingSystem, type ZCTargetingContext } from '../assets/script/app/zcds/model/systems/ZCTargetingSystem';

/**
 * 寻敌兜底（P1）：Move 无进展 ⇒ 重算一步、再犯换目标；行军被挡 ⇒ 沿邻格改道。
 *
 * 这两条都是为了掐死「原地来回 / 卡死在墙根」的死循环：状态机自己不会退出
 * `Idle → Target → Move → Idle`（或 `MoveForward` 撞墙即 return）的环，
 * 只能靠「位移跟不上理论行程」和「被挡就换方向」把人拽出来。
 */

const DEFINITION = {
    moveSpeed: 20, attackRange: 45, bodyRadius: 24, attackInterval: 1,
    attackHitTime: 0.1, attackDuration: 0.2, canAttackAir: true, flying: false,
} as unknown as ZCUnitDefinition;

function makeUnit(overrides: Partial<ZCUnitState> = {}): ZCUnitState {
    return {
        id: 1, owner: ZCOwner.Player, unitId: '68002', cardId: '68002', tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0, hp: 100, maxHp: 100,
        battleState: 'move', stateTime: 0, targetUnitId: null, targetWallHexId: null,
        targetBuildingHexId: null, nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: 0, freeY: 0,
        ...overrides,
    } as unknown as ZCUnitState;
}

const unitTarget: ZCCombatTarget = { kind: 'unit', id: 2, x: 300, y: 0, bodyRadius: 24, cardId: null };
const buildingTarget: ZCCombatTarget = { kind: 'building', id: 7, x: 300, y: 0, bodyRadius: 80, cardId: null };

interface IStallHarness {
    readonly unit: ZCUnitState;
    readonly clock: { now: number };
    readonly invalidations: () => number;
    step(seconds: number): void;
}

/** 用真状态机 + 假索敌/假移动：`advanceUnitMovement` 不动，等价于「走了一秒还在原地」。*/
function stallHarness(options: {
    readonly target: ZCCombatTarget | null;
    readonly step?: number | null;
    readonly speed?: number;
    readonly onAdvance?: (unit: ZCUnitState) => void;
    readonly unitOverrides?: Partial<ZCUnitState>;
}): IStallHarness {
    const unit = makeUnit(options.unitOverrides);
    const clock = { now: 0 };
    let invalidated = 0;
    const units = new Map([[unit.id, unit]]);
    const context: IZCUnitContext = {
        now: () => clock.now,
        effectiveDefinition: () => ({ ...DEFINITION, moveSpeed: options.speed ?? DEFINITION.moveSpeed }),
        controlOf: () => null,
        random: () => 0.5,
        unitById: units,
        targeting: {
            acquire: () => undefined,
            current: () => options.target,
            isInAttackRange: () => false,
            isOutOfAttackRange: () => true,
            findStepToward: () => options.step ?? null,
            invalidateStep: () => { invalidated += 1; },
            face: () => undefined,
        },
        movement: {
            advanceTowardUnit: () => undefined,
            advanceUnitMovement: (value: ZCUnitState) => options.onAdvance?.(value),
            startMarch: (value: ZCUnitState) => { value.marchAngle = 0; },
            advanceMarch: () => undefined,
            speedOf: () => options.speed ?? DEFINITION.moveSpeed,
        },
        sendAttack: () => undefined,
    };
    return {
        unit,
        clock,
        invalidations: () => invalidated,
        step(seconds: number) {
            clock.now = Math.round((clock.now + seconds) * 1e9) / 1e9;
            ZCUnitSystem.update([unit], seconds, context);
        },
    };
}

test('Move 原地打转：第一窗只重算一步，第二窗才换目标', () => {
    const harness = stallHarness({ target: unitTarget, step: 3 });
    harness.unit.targetUnitId = 2;
    harness.unit.targetHexId = 3;

    harness.step(0.05);                       // 建窗
    assert.equal(harness.unit.moveStall?.retries, 0);
    assert.equal(harness.unit.battleState, 'move');

    harness.step(1.1);                        // 满一秒没挪窝 ⇒ 丢缓存重算
    assert.equal(harness.unit.battleState, 'move', '第一窗还留在 Move，只是重新要一步');
    assert.equal(harness.unit.moveStall?.retries, 1);
    assert.equal(harness.invalidations(), 1, '必须丢掉缓存的下一步，否则重算拿回同一格');
    assert.equal(harness.unit.targetHexId, 3, '重算后照常拿到下一步');

    harness.step(1.1);                        // 又一个窗口仍无进展 ⇒ 放弃目标
    assert.equal(harness.unit.battleState, 'target');
    assert.equal(harness.unit.targetUnitId, null);
    assert.deepEqual(harness.unit.disengagedUnitIds, [2], '目标进脱战名单，acquire 不会再选回来');
    assert.equal(harness.unit.moveStall, undefined, '换目标后窗口作废');
});

test('Move 有正常位移时不判停滞（减速单位同理）', () => {
    // 20px/s × 1s = 20px：不到半格（21px），但已经吃掉理论行程的一半以上 ⇒ 不算卡死。
    const harness = stallHarness({ target: unitTarget, step: 3, onAdvance: (unit) => { unit.freeX += 1; } });
    harness.unit.targetUnitId = 2;
    for (let frame = 0; frame < 25; frame += 1) harness.step(0.05);
    assert.equal(harness.unit.moveStall?.retries, 0);
    assert.equal(harness.unit.battleState, 'move');
    assert.equal(harness.invalidations(), 0);

    // 冰冻到 25% 也一样：判据用的是它自己当前移速算出来的理论行程。
    const frozen = stallHarness({ target: unitTarget, step: 3, speed: 5, onAdvance: (unit) => { unit.freeX += 0.25; } });
    frozen.unit.targetUnitId = 2;
    for (let frame = 0; frame < 25; frame += 1) frozen.step(0.05);
    assert.equal(frozen.unit.moveStall?.retries, 0, '减速单位爬得慢但不是卡死');
});

test('结构目标走不通：回 Target 而不是回 Idle，并记进「暂时放弃」', () => {
    const harness = stallHarness({ target: buildingTarget, step: null });
    harness.unit.targetBuildingHexId = 7;

    harness.step(0.05);
    assert.equal(harness.unit.battleState, 'target', '别再回 Idle —— 那是 Idle↔Move 每帧空转的入口');
    assert.equal(harness.unit.targetBuildingHexId, null);
    assert.deepEqual(harness.unit.unreachableHex, { id: 7, until: 0.05 + 3 });
});

test('「暂时放弃」的结构格在冷静期内不再入选，过期自动解禁', () => {
    const hexes = [{
        id: 7, owner: 'enemy', building: 'none', hp: 100, maxHp: 100, wallHp: 100, wallMaxHp: 100, x: 100, y: 0,
    }] as unknown as ZCHexState[];
    const unit = makeUnit({ freeX: 0, freeY: 0, targetUnitId: null });
    const clock = { now: 10 };
    const context = {
        now: 10,
        units: [unit],
        hexes,
        unitById: () => null,
        unitPosition: (value: ZCUnitState) => ({ x: value.freeX, y: value.freeY }),
        hexPosition: () => ({ x: 100, y: 0 }),
        effectiveDefinition: () => DEFINITION,
        baseDefinition: () => DEFINITION,
        hasExposedWall: () => true,
    } as unknown as ZCTargetingContext;

    const selection = ZCTargetingSystem.acquire(unit, context);
    assert.equal(selection?.kind, 'wall');
    assert.equal(selection?.id, 7);

    unit.unreachableHex = { id: 7, until: 13 };
    assert.equal(ZCTargetingSystem.acquire(unit, context), null, '冷静期内这一格不参与索敌');

    clock.now = 13.5;
    const revived = ZCTargetingSystem.acquire(unit, { ...context, now: clock.now } as ZCTargetingContext);
    assert.equal(revived?.id, 7, '过期后允许再试（墙被拆了就该重新盯上）');
    assert.equal(unit.unreachableHex, undefined);
});

/** 行军夹具：0 号格东侧 1 号格是敌方城墙，斜后方 3 号格可以绕。*/
function marchFixture(options: { readonly hexIdAt: () => number | null; readonly wallIds?: readonly number[]; readonly goalId?: number }) {
    const wallIds = options.wallIds ?? [1];
    const hexes = [
        { id: 0, x: 0, y: 0, neighbors: [1, 3, 4], playable: true },
        { id: 1, x: 36, y: 0, neighbors: [0, 2], playable: true },
        { id: 2, x: 72, y: 0, neighbors: [1], playable: true },
        { id: 3, x: 18, y: HEX_GRID_LOGICAL_ROW_STEP, neighbors: [0], playable: true },
        { id: 4, x: -18, y: HEX_GRID_LOGICAL_ROW_STEP, neighbors: [0], playable: true },
    ];
    const map = { hexes } as unknown as ZCMatchMap;
    const geometry = new ZCMapGeometry(map);
    const context = {
        map,
        geometry: { distance: (a: number, b: number) => geometry.distance(a, b), hexIdAt: options.hexIdAt },
        effectiveDefinition: () => DEFINITION,
        bonuses: () => ({ moveSpeedMultiplier: 1 } as ZCDeckBonuses),
        hex: (id: number) => ({
            id, owner: wallIds.includes(id) ? ZCOwner.Enemy : 'neutral',
            building: 'none', hp: 100, maxHp: 100,
            wallHp: wallIds.includes(id) ? 100 : 0, wallMaxHp: 100,
            x: hexes[id]?.x ?? 0, y: hexes[id]?.y ?? 0,
        } as unknown as ZCHexState),
        hasExposedWall: (hex: ZCHexState) => wallIds.includes(hex.id),
        rules: { artifactEnemySpeedMultiplier: 1 },
        goalHomeId: () => options.goalId ?? 2,
        frozenSeconds: () => 0,
        moveUnitToHex: () => undefined,
    } as unknown as ZCMovementContext;
    return new ZCMovementSystem(context);
}

test('行军被墙挡住：沿邻格改道，且不会在墙的两侧来回摆', () => {
    const movement = marchFixture({ hexIdAt: () => 1 });
    const unit = makeUnit({ battleState: 'moveForward', marchAngle: 0, sourceHexId: 0, freeX: 0, freeY: 0 });

    movement.advanceMarch(unit, 0.05);
    assert.equal(unit.marchSteerHexId, 3, '1 号格（敌墙）走不过去，改走 3 号斜格');
    assert.ok(Math.abs(unit.marchAngle - Math.atan2(HEX_GRID_LOGICAL_ROW_STEP, 18)) < 1e-9);
    assert.equal(unit.freeX, 0, '改道这一帧只转向、不挪窝');

    const angle = unit.marchAngle;
    movement.advanceMarch(unit, 0.05);
    assert.equal(unit.marchSteerHexId, 3, '同一局面下重复求解必须给同一侧');
    assert.equal(unit.marchAngle, angle);
});

test('绕行不许立刻回头：来时的格子离主城最近也不选它', () => {
    // 主城就在 4 号格（来时的格子）：只按距离贪心，一被挡就会掉头回去，形成 A↔B 反复。
    const greedy = marchFixture({ hexIdAt: () => 1, goalId: 4 });
    const back = makeUnit({ battleState: 'moveForward', marchAngle: 0, sourceHexId: 0, freeX: 0, freeY: 0 });
    greedy.advanceMarch(back, 0.05);
    assert.equal(back.marchSteerHexId, 4, '前提：单看距离确实会选来时的格子');

    const guarded = marchFixture({ hexIdAt: () => 1, goalId: 4 });
    const unit = makeUnit({
        battleState: 'moveForward', marchAngle: 0, sourceHexId: 0, freeX: 0, freeY: 0, marchPrevHexId: 4,
    });
    guarded.advanceMarch(unit, 0.05);
    assert.equal(unit.marchSteerHexId, 3, '上一格被排除，改走另一侧绕行');
});

test('绕行走到目标格：清掉绕行计划，重新朝敌方主城取直', () => {
    const movement = marchFixture({ hexIdAt: () => 2 });
    const unit = makeUnit({
        battleState: 'moveForward', marchAngle: 1, sourceHexId: 3, freeX: 18, freeY: HEX_GRID_LOGICAL_ROW_STEP,
        marchSteerHexId: 3,
    });

    movement.advanceMarch(unit, 0.05);
    assert.equal(unit.marchSteerHexId, undefined);
    assert.ok(Math.abs(unit.marchAngle - Math.atan2(-HEX_GRID_LOGICAL_ROW_STEP, 54)) < 1e-9, '取直指向主城（2 号格）');
    assert.ok(unit.freeX > 18, '这一帧照常前进');
});
