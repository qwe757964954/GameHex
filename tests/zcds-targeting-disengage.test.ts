import assert from 'node:assert/strict';
import test from 'node:test';
import type { ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { ZCUnitTargeting, type IZCUnitTargetingContext } from '../assets/script/app/zcds/model/systems/ZCUnitTargeting';

/**
 * 脱战拉黑兜底（A+C）：
 * A 最后目标豁免 —— 拉黑是为了换目标，全场敌人都在名单里时清名单重新索敌；
 *   否则 acquire 恒 null → 永久 MoveForward 朝远端行军、贴地图边缘卡死
 *   （塔防 boss 基地被毁、只剩 boss 本体时的实况）。
 * C 超时过期 —— 拉黑条目不再「只有回到射程内才解除」，超过 6 秒强制解禁。
 */

const DEFINITION = {
    moveSpeed: 20, attackRange: 45, bodyRadius: 24, attackInterval: 1,
    attackHitTime: 0.1, attackDuration: 0.2, canAttackAir: true, flying: false,
} as unknown as ZCUnitDefinition;

/** 战斗距离缩放与 zcds-charge 夹具一致：攻击触达 = (45+24)×0.3 ≈ 20.7。 */
const DISTANCE_SCALE = 0.3;

function makeUnit(id: number, owner: ZCOwner, x: number): ZCUnitState {
    return {
        id, owner, unitId: '68002', cardId: '68002', tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0, hp: 100, maxHp: 100,
        battleState: 'target', stateTime: 0, targetUnitId: null, targetWallHexId: null,
        targetBuildingHexId: null, nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: 0,
    } as unknown as ZCUnitState;
}

function harness(options: { readonly me?: Partial<ZCUnitState>; readonly foes: Array<[number, number]> }) {
    const clock = { now: 0 };
    const me = makeUnit(1, ZCOwner.Player, 0);
    Object.assign(me, options.me);
    const units = new Map<number, ZCUnitState>([[1, me]]);
    for (const [id, x] of options.foes) units.set(id, makeUnit(id, ZCOwner.Enemy, x));
    const targeting = new ZCUnitTargeting({
        map: { hexes: [{ id: 0, x: 0, y: 0, neighbors: [] }] },
        units,
        targeting: {
            unitPosition: (unit: ZCUnitState) => ({ x: unit.freeX, y: unit.freeY }),
            effectiveDefinition: () => DEFINITION,
            hasExposedWall: () => false,
            units: [...units.values()],
            hexes: [],
            get now() { return clock.now; },
            unitById: (id: number) => units.get(id) ?? null,
            hexPosition: () => ({ x: 0, y: 0 }),
        },
        combatDistanceScale: DISTANCE_SCALE,
        baseDefinition: () => DEFINITION,
        geometry: { hexIdAt: () => null },
        effectiveDefinition: () => DEFINITION,
        unitPosition: (unit: ZCUnitState) => ({ x: unit.freeX, y: unit.freeY }),
        hex: () => null,
        hasExposedWall: () => false,
    } as unknown as IZCUnitTargetingContext);
    return { targeting, me, units, clock };
}

test('A·最后目标豁免：全场敌人都在拉黑名单 ⇒ 清名单重新索敌', () => {
    const h = harness({ foes: [[2, 400]] });
    h.me.disengagedUnitIds = [2];

    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 2, '唯一的敌人虽被拉黑，也得重新盯上（否则永久 MoveForward 贴边卡死）');
    assert.equal(h.me.disengagedUnitIds, undefined, '豁免后名单清空');
});

test('A·对照：还有没被拉黑的敌人时不豁免，照常选别人', () => {
    const h = harness({ foes: [[2, 400], [3, 10]] });
    h.me.disengagedUnitIds = [2];

    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 3, '3 号就在近处且没被拉黑，直接选它');
    assert.deepEqual(h.me.disengagedUnitIds, [2], '2 号保持拉黑，追击防死循环语义不变');
});

test('C·拉黑超时：超过 6 秒强制解禁（另有未拉黑敌人，A 不触发）', () => {
    // 2 号近处被拉黑，3 号极远且未拉黑：全场并非都在名单里 ⇒ A 豁免不触发，纯看 C 的过期。
    const h = harness({ foes: [[2, 100], [3, 800]] });
    h.me.disengagedUnitIds = [2];

    h.clock.now = 1;
    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 3, '冷静期内只剩未拉黑的 3 号可选');
    assert.deepEqual(h.me.disengagedUnitIds, [2], '2 号仍在冷静期，名单保持');

    h.clock.now = 1 + 6.1;
    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 2, '超时解禁后按积分选回更近的 2 号');
    assert.equal(h.me.disengagedUnitIds, undefined, '过期条目连同名单一并清掉');
});

test('C·回到射程内照旧即时解禁（原语义不回归）', () => {
    const h = harness({ foes: [[2, 400], [3, 800]] });
    h.me.disengagedUnitIds = [2];

    h.clock.now = 1;
    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 3);
    assert.deepEqual(h.me.disengagedUnitIds, [2]);

    const foe = h.units.get(2);
    if (!foe) throw new Error('foe 2 缺失');
    foe.freeX = 10;
    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 2, '回到射程内立刻解除拉黑并选回');
    assert.equal(h.me.disengagedUnitIds, undefined);
});

test('A·拉黑目标死亡后：剩下唯一活敌同样豁免', () => {
    const h = harness({ foes: [[2, 400], [3, 500]] });
    h.me.disengagedUnitIds = [2, 3];

    const foe = h.units.get(2);
    if (!foe) throw new Error('foe 2 缺失');
    foe.hp = 0;
    foe.battleState = 'dead';
    h.clock.now = 1;
    h.targeting.acquire(h.me);
    assert.equal(h.me.targetUnitId, 3, '2 号死了，3 号是唯一活敌 ⇒ 豁免拉黑重新索敌');
    assert.equal(h.me.disengagedUnitIds, undefined);
});
