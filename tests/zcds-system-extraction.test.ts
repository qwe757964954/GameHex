import assert from 'node:assert/strict';
import test from 'node:test';
import type { ZCDeckBonuses, ZCDeckCard, ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCRuntimeRules } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import type { ZCHexState, ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import type { ZCPveDefenceConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { ZC_SKILL_BEHAVIOR_KEYS, ZC_SKILL_BEHAVIORS } from '../assets/script/app/zcds/model/ZCSkillBehaviors';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZCStatusSystem } from '../assets/script/app/zcds/model/ZCStatusEffect';
import { ZCArtifactSystem } from '../assets/script/app/zcds/model/systems/ZCArtifactSystem';
import { ZCCombatSystem } from '../assets/script/app/zcds/model/systems/ZCCombatSystem';
import {
    defenceMonsterScale,
    ZC_DEFENCE_SPAWN_INTERVAL_SECONDS,
    ZCEconomySystem,
    ZCTowerDefenceWaveSystem,
    type IZCTowerDefenceContext,
} from '../assets/script/app/zcds/model/systems/ZCEconomySystem';
import { ZCSkillTriggerSystem, type IZCSkillTriggerContext } from '../assets/script/app/zcds/model/systems/ZCSkillTriggerSystem';
import {
    ZC_SUMMON_AURA_COVER_SCALE,
    ZCSummonSystem,
    zcSummonAuraLeashHalfWorld,
    type IZCSummonContext,
} from '../assets/script/app/zcds/model/systems/ZCUnitSystem';
import { ZCTargetingSystem } from '../assets/script/app/zcds/model/systems/ZCTargetingSystem';
import type { ZCTargetingContext } from '../assets/script/app/zcds/model/systems/ZCTargetingSystem';

const artifactRules = {
    artifactMaxStored: 2,
    artifactChargeFull: 100,
    artifactChargePerDevelopment: 12.5,
    artifactCooldownSeconds: 1,
    artifactFreezeSeconds: 3,
} as ZCRuntimeRules;

test('Artifact 系统独立处理旧快照归一化、充能和激活', () => {
    const state = { artifactReadyUses: 0, artifactCharge: 112.5, artifactCooldown: -1, enemyFrozenSeconds: -2 };
    ZCArtifactSystem.normalize(state, artifactRules);
    assert.deepEqual(state, { artifactReadyUses: 1, artifactCharge: 12.5, artifactCooldown: 0, enemyFrozenSeconds: 0 });

    for (let index = 0; index < 7; index += 1) ZCArtifactSystem.chargeFromDevelopment(state, artifactRules);
    assert.deepEqual(ZCArtifactSystem.activate(state, artifactRules), { ok: true });
    assert.equal(state.artifactReadyUses, 1);
    assert.equal(state.artifactCooldown, 1);
    //  🔴 2026-11-27：`activate` 只负责「消耗 + 进冷却」，冻结（连同伤害）由模型排到
    //  全屏水浪播完那一拍，走 `applyEffect` 生效 —— 见 `ZCGameModel.flushArtifactImpacts`。
    assert.equal(state.enemyFrozenSeconds, 0, '点击那一拍不冻结');
    ZCArtifactSystem.applyEffect(state, artifactRules);
    assert.equal(state.enemyFrozenSeconds, 3);
});

test('Economy 系统统一建筑工作状态和周期键', () => {
    const hex = { id: 7, hp: 10, constructionRemainingSeconds: 0, building: 'mine' } as any;
    assert.equal(ZCEconomySystem.isBuildingOperational(hex), true);
    assert.equal(ZCEconomySystem.cycleKey(hex), 'mine:7');
    hex.constructionRemainingSeconds = 0.1;
    assert.equal(ZCEconomySystem.isBuildingOperational(hex), false);
});

test('Targeting 系统独立计算射程与确定性 BFS 首步', () => {
    const definition = { attackRange: 60 } as ZCUnitDefinition;
    assert.equal(ZCTargetingSystem.attackReach(definition, 20, 0.5), 35);
    assert.equal(ZCTargetingSystem.isInRange({ x: 0, y: 0 }, { x: 30, y: 0 }, 40), true);
    const graph: Record<number, number[]> = { 0: [2, 1], 1: [3], 2: [3], 3: [] };
    const step = ZCTargetingSystem.findPathStep({
        start: 0,
        isGoal: (id) => id === 3,
        neighborsOf: (id) => graph[id],
        canEnter: () => true,
        rank: (id) => id,
    });
    assert.equal(step, 1);
});

test('索敌复用坐标输出时保持原点、ID 平局、空中筛选和单位优先规则', () => {
    const makeUnit = (id: number, x: number, owner = 'enemy') => ({
        id, unitId: String(id), freeX: x, freeY: 0, owner, hp: 100, battleState: 'idle', hatredUnitId: null,
    } as ZCUnitState);
    const source = makeUnit(1, 100, 'player');
    const candidates = [makeUnit(3, 120), makeUnit(2, 80), makeUnit(5, 100), makeUnit(4, 100, 'player')];
    const hater = makeUnit(6, 101);
    const wall = { id: 1, owner: 'enemy', wallHp: 100, hp: 100, building: 'none' } as ZCHexState;
    const context: ZCTargetingContext = {
        now: 1, units: candidates, hexes: [], unitById: () => hater,
        baseDefinition: (id) => ({ canAttackAir: false, flying: id === '5' } as ZCUnitDefinition),
        effectiveDefinition: (unit) => ({ canAttackAir: false, flying: unit.id === 5 } as ZCUnitDefinition),
        unitPosition: (unit, result = { x: 0, y: 0 }) => { result.x = unit.freeX; result.y = unit.freeY; return result; },
        hexPosition: () => ({ x: 120, y: 0 }), hasExposedWall: () => true,
    };
    assert.deepEqual(ZCTargetingSystem.acquire(source, context), { kind: 'unit', id: 2 });
    // 等距评分时 Hex ID 不会因 ID 较小而踩掉已选中的单位
    assert.deepEqual(ZCTargetingSystem.acquire(source, { ...context, hexes: [wall] }), { kind: 'unit', id: 2 });
    assert.deepEqual(ZCTargetingSystem.acquire(source, { ...context, hexes: [wall], preferUnitTargets: () => true }), { kind: 'unit', id: 2 });
    source.hatredUnitId = hater.id; source.hatredUntil = 2;
    assert.deepEqual(ZCTargetingSystem.acquire(source, context), { kind: 'unit', id: 6 });
    source.hatredUnitId = null;
    assert.equal(ZCTargetingSystem.acquire(source, { ...context, units: [] }, true), null);
});

test('Combat 系统计算有效伤害并维护状态切换不变量', () => {
    const unit = {
        tier: 2,
        battleState: 'move',
        stateTime: 5,
        marchAngle: 1,
        targetHexId: 2,
        progress: 0.5,
    } as ZCUnitState;
    const definition = { attack: 100 } as ZCUnitDefinition;
    const bonuses = { unitAttackMultiplier: 1.2 } as ZCDeckBonuses;
    const rules = { unitAttackPerTier: 0.1, combatDamageMultiplier: 1 } as ZCRuntimeRules;
    assert.equal(ZCCombatSystem.unitDamage(unit, definition, bonuses, 1.3, rules), 172);

    ZCCombatSystem.switchState(unit, 'idle');
    assert.equal(unit.stateTime, 0);
    assert.equal(unit.targetHexId, null);
    assert.equal(unit.progress, 0);
    assert.equal(unit.marchAngle, null);

    const target = { hp: 30 };
    assert.equal(ZCCombatSystem.applyDamage(target, 50), 30);
    assert.equal(target.hp, 0);
});

test('ZCSummonSystem 独立推进延迟队列、到期收场与拴绳半轴计算', () => {
    const state = {
        elapsedSeconds: 0.35,
        nextCombatEventId: 1,
        combatEvents: [],
        groundZones: [],
        units: [],
        pendingSummons: [{
            fxAtSeconds: 0.1,
            spawnAtSeconds: 0.32,
            owner: 'player',
            cardId: '68001',
            tier: 1,
            sourceHexId: 0,
            masterId: 1,
            skillId: 100,
            skillName: '分裂',
            x: 10,
            y: 20,
            maxHp: 50,
            attack: 12,
            moveSpeed: 30,
            attackInterval: 1,
            attackRange: 40,
            bodyRadius: 10,
            summonUntil: 1.0,
            summonIndependent: true,
        }],
    } as unknown as ZCSnapshot;
    let nextId = 100;
    const byId = new Map<number, ZCUnitState>();
    const context: IZCSummonContext = {
        get state() {
            return state;
        },
        rules: { combatDistanceScale: 1 } as ZCRuntimeRules,
        cards: {
            player: new Map([['68001', { id: '68001', unitId: '100101' } as ZCDeckCard]]),
            enemy: new Map(),
            enemy2: new Map(),
            enemy3: new Map(),
        },
        skillRuntime: { player: new Map(), enemy: new Map(), enemy2: new Map(), enemy3: new Map() },
        neutralSkillRuntime: new Map(),
        unitsById: byId,
        random: () => 0.5,
        unitPosition: (unit) => ({ x: unit.freeX, y: unit.freeY }),
        effectiveDefinition: () => ({ attackProfile: { skillId: 100, name: '分裂' } } as ZCUnitDefinition),
        effectiveDefinitionFor: () => ({} as ZCUnitDefinition),
        spawnUnit: (owner, card, tier, sourceHexId) => {
            const spawned = {
                id: nextId++,
                owner,
                cardId: card.id,
                unitId: card.unitId,
                tier,
                sourceHexId,
                freeX: 0,
                freeY: 0,
                hp: 10,
                maxHp: 10,
                battleState: 'idle',
            } as unknown as ZCUnitState;
            state.units.push(spawned);
            byId.set(spawned.id, spawned);
            return spawned;
        },
        markSummon: () => {},
        placeAt: (unit, x, y) => {
            unit.freeX = x;
            unit.freeY = y;
        },
        cloneUnitStatuses: () => {},
    };

    ZCSummonSystem.flushPendingSummons(context);
    assert.equal(state.combatEvents.length, 1);
    assert.equal(state.combatEvents[0].effectPrefabPath, ZC_EFFECT_PATHS.fissionSpawn);
    assert.equal(state.pendingSummons.length, 0);
    assert.equal(state.units.length, 1);
    assert.equal(state.units[0].summonMasterId, 1);
    assert.equal(state.units[0].freeX, 10);
    assert.equal(state.units[0].freeY, 20);

    state.elapsedSeconds = 1.0;
    ZCSummonSystem.syncSummons(context);
    assert.equal(state.units[0].battleState, 'dead');
    assert.equal(state.units[0].hp, 0);
    assert.equal(state.units[0].deathRemoveAt, 1.0);

    const leash = zcSummonAuraLeashHalfWorld(ZC_SUMMON_AURA_COVER_SCALE);
    assert.ok(Number.isFinite(leash.x) && leash.x > 0);
    assert.ok(Number.isFinite(leash.y) && leash.y > 0);
});

test('ZCTowerDefenceWaveSystem 独立调度波次、错峰出怪与 BOSS 状态', () => {
    const defence: Readonly<ZCPveDefenceConfig> = {
        waves: [
            { waveId: 1, showAtSeconds: 5, cardId: 'mob1', monsterCount: 2, tier: 1 },
            { waveId: 2, showAtSeconds: 30, cardId: 'boss1', monsterCount: 1, tier: 2, isBoss: true, monsterSize: 2 },
        ],
    };
    const state = {
        elapsedSeconds: 0,
        units: [] as ZCUnitState[],
        nextDefenceWaveIndex: undefined as number | undefined,
    } as unknown as ZCSnapshot;
    let nextId = 200;
    const byId = new Map<number, ZCUnitState>();
    const context: IZCTowerDefenceContext = {
        get state() {
            return state;
        },
        enemyUnitRates: undefined,
        enemyOwnerHpRate: 1.5,
        unitsById: byId,
        enemyCardById: (cardId) => ({ id: cardId, unitId: cardId } as ZCDeckCard),
        enemyHomeId: () => 9,
        spawnEnemyWaveUnit: (card, tier, hexId) => {
            const unit = {
                id: nextId++,
                owner: 'enemy',
                cardId: card.id,
                unitId: card.unitId,
                tier,
                sourceHexId: hexId,
                hp: 100,
                maxHp: 100,
                battleState: 'idle',
            } as unknown as ZCUnitState;
            state.units.push(unit);
            byId.set(unit.id, unit);
            return unit;
        },
    };

    const waves = new ZCTowerDefenceWaveSystem();
    assert.equal(waves.progress(defence, context)?.secondsUntilNextWave, 5);
    assert.deepEqual(waves.bossState(defence, context), { spawned: false, alive: false });

    state.elapsedSeconds = 5;
    waves.spawnDueWaves(defence, context);
    assert.equal(state.units.length, 1);
    assert.equal(waves.progress(defence, context)?.spawnedWaves, 1);
    assert.equal(waves.progress(defence, context)?.currentWaveMaxHp, 100);

    state.elapsedSeconds = 5 + ZC_DEFENCE_SPAWN_INTERVAL_SECONDS;
    waves.spawnDueWaves(defence, context);
    assert.equal(state.units.length, 2);
    assert.equal(waves.progress(defence, context)?.currentWaveMaxHp, 200);
    assert.equal(waves.progress(defence, context)?.currentWaveHpRate, 1.5);

    waves.spawnDueWaves(defence, context, true);
    assert.equal(state.units.length, 3);
    const boss = state.units[2];
    assert.equal(boss.gateScale, defenceMonsterScale(2));
    assert.equal(boss.defenceBoss, true, 'BOSS 波单位打首领标记（视图据此不叠小血条）');
    assert.equal(state.units[0].defenceBoss, undefined, '普通波单位不带首领标记');
    assert.deepEqual(waves.bossState(defence, context), { spawned: true, alive: true });

    boss.battleState = 'dead';
    assert.deepEqual(waves.bossState(defence, context), { spawned: true, alive: false });

    waves.reset();
    assert.equal(waves.nextWaveIndex, 0);
});

test('ZCSkillTriggerSystem.tick 按 behaviorKey 位掩码跳过无关车道并共享闸门参数', () => {
    const statusSystem = new ZCStatusSystem();
    const state = { elapsedSeconds: 0.5, units: [], statusEffects: { units: [] } } as unknown as ZCSnapshot;
    const unitWithBolt = {
        id: 1,
        unitId: 'u1',
        owner: 'player',
        hp: 100,
        maxHp: 100,
        battleState: 'idle',
        boltReadyAt: 0,
    } as unknown as ZCUnitState;
    const unitEmpty = {
        id: 2,
        unitId: 'u2',
        owner: 'player',
        hp: 100,
        maxHp: 100,
        battleState: 'idle',
    } as unknown as ZCUnitState;
    state.units.push(unitWithBolt, unitEmpty);

    const boltParams = Object.freeze({ boltCooldown: 2, boltRadius: 120, boltTargetMode: 3 });
    const emptyParams = Object.freeze({});
    const boltKeys = Object.freeze(['bolt_strike']);
    const passiveKeys = Object.freeze(['skill_params']);
    const gateCalls: Array<{ unitId: number; radius: number; mode: number | undefined }> = [];
    let castBoltCalls = 0;

    const context: IZCSkillTriggerContext = {
        statusSystem,
        distanceScale: 0.5,
        runtimeOf: (unit) => ({
            behaviorKey: unit.id === 1 ? 'bolt_strike' : 'skill_params',
            behaviorKeys: unit.id === 1 ? boltKeys : passiveKeys,
            parameters: unit.id === 1 ? boltParams : emptyParams,
            statusIds: [],
        } as never),
        fireBurst: () => {},
        cast: (key, unit, runtime) => {
            if (key === 'bolt_strike') {
                assert.equal(unit, unitWithBolt);
                assert.equal(runtime.parameters, boltParams);
                castBoltCalls += 1;
                return true;
            }
            return false;
        },
        selectSkillTarget: (unit, radius, mode) => {
            gateCalls.push({ unitId: unit.id, radius, mode });
            return unit.id === 1 ? unit : null;
        },
        inAttackRange: () => {
            throw new Error('不应回退到 inAttackRange');
        },
    };

    ZCSkillTriggerSystem.tick(state, 0.05, context);
    assert.deepEqual(gateCalls, [{ unitId: 1, radius: 60, mode: 3 }]);
    assert.equal(castBoltCalls, 1);
    assert.equal(unitWithBolt.boltReadyAt, 2.5);
});

test('skill_params 袋里的普攻溅射参数不再误开 SplashShot 车道', () => {
    const statusSystem = new ZCStatusSystem();
    const state = { elapsedSeconds: 0, units: [], statusEffects: { units: [] } } as unknown as ZCSnapshot;
    const passive = {
        id: 1, unitId: 'u1', owner: 'player', hp: 100, maxHp: 100, battleState: 'idle',
    } as unknown as ZCUnitState;
    const active = {
        id: 2, unitId: 'u2', owner: 'player', hp: 100, maxHp: 100, battleState: 'idle',
    } as unknown as ZCUnitState;
    state.units.push(passive, active);

    //  同一组参数、同一个签名键：差别只在袋里声明的 behaviorKey。
    const params = Object.freeze({ shotCooldown: 5, shotRadius: 80 });
    const passiveKeys = Object.freeze(['skill_params']);
    const activeKeys = Object.freeze(['splash_shot']);
    const context: IZCSkillTriggerContext = {
        statusSystem,
        runtimeOf: (unit) => ({
            behaviorKey: unit.id === 1 ? 'skill_params' : 'splash_shot',
            behaviorKeys: unit.id === 1 ? passiveKeys : activeKeys,
            parameters: params,
            statusIds: [],
        } as never),
        fireBurst: () => {},
        cast: (key) => key === 'splash_shot',
    };

    ZCSkillTriggerSystem.tick(state, 0.05, context);
    assert.equal(passive.splashReadyAt, undefined, '被动参数载体不该给 SplashShot 挂冷却');
    assert.equal(active.splashReadyAt, 5, 'splash_shot 行为按签名键正常挂冷却');
});

test('同一袋并入多条技能链时按 behaviorKeys 汇总车道位（68023 同袋 legacy_dash + roar）', () => {
    const statusSystem = new ZCStatusSystem();
    const state = { elapsedSeconds: 0, units: [], statusEffects: { units: [] } } as unknown as ZCSnapshot;
    const unit = {
        id: 1, unitId: '68023', owner: 'player', hp: 100, maxHp: 100, battleState: 'idle',
    } as unknown as ZCUnitState;
    state.units.push(unit);

    const keys = Object.freeze(['roar', 'bolt_strike']);
    const params = Object.freeze({ roarCooldown: 8, boltCooldown: 6, boltCount: 1, boltDamageRate: 1, boltRadius: 10 });
    const context: IZCSkillTriggerContext = {
        statusSystem,
        runtimeOf: () => ({ behaviorKey: 'roar', behaviorKeys: keys, parameters: params, statusIds: [] } as never),
        fireBurst: () => {},
        cast: (key) => {
            if (key === 'roar') {
                return true;
            }
            if (key === 'bolt_strike') {
                return true;
            }
            return false;
        },
    };

    ZCSkillTriggerSystem.tick(state, 0.05, context);
    assert.equal(unit.roarReadyAt, 8);
    assert.equal(unit.boltReadyAt, 6);
});

test('触发车道表：表序即车道位序（I1），位不重复，闸门 / 签名键声明齐全，开触发车道的 behaviorKey 全部在表', () => {
    const lanes = ZCSkillTriggerSystem.LANES;
    const seenBits = new Set<number>();
    for (let i = 0; i < lanes.length; i += 1) {
        const spec = lanes[i];
        assert.ok(spec.lane > 0 && (spec.lane & (spec.lane - 1)) === 0, `车道位必须是单独一位：${spec.behaviorKeys}`);
        assert.ok(!seenBits.has(spec.lane), `车道位重复：${spec.behaviorKeys}`);
        seenBits.add(spec.lane);
        if (i > 0) assert.ok(lanes[i - 1].lane < spec.lane, '表序必须与车道位序一致，调序会改 RNG 消费顺序');
        assert.ok(spec.signatureKeys.length > 0, `${spec.behaviorKeys} 必须声明签名键`);
        if (spec.trigger === 'cd') assert.ok(spec.signatureKeys.some((key) => key.endsWith('Cooldown')), `${spec.behaviorKeys}：cd 车道至少有一个 *Cooldown 签名键`);
        if (spec.gate === 'skill') assert.ok(spec.radiusKeys && spec.radiusKeys.length > 0, `${spec.behaviorKeys}：技能闸门必须有半径键`);
        if (spec.gate !== 'skill') assert.ok(!spec.radiusKeys && !spec.modeKeys, `${spec.behaviorKeys}：非技能闸门不该声明半径键`);
    }

    // 表里的每个键都必须是注册过的 behaviorKey（防手抄错键静默开不了车道）
    const lanesByKey = new Map<string, number>();
    for (const spec of lanes) {
        for (const key of spec.behaviorKeys) {
            assert.ok(ZC_SKILL_BEHAVIOR_KEYS.has(key), `触发表引用了未注册的 behaviorKey：${key}`);
            lanesByKey.set(key, (lanesByKey.get(key) ?? 0) | spec.lane);
        }
    }
    // 注册表里 lane === 'trigger' 的键必须能打开至少一条触发车道；team_aura 由 tick 无条件段推进、不进表
    for (const behavior of ZC_SKILL_BEHAVIORS) {
        if (behavior.lane !== 'trigger' || behavior.key === 'team_aura') continue;
        assert.ok(lanesByKey.has(behavior.key), `触发车道键未登记：${behavior.key}`);
    }
    // 过渡兼容行：导表发布后删，此断言随之删
    assert.ok(lanesByKey.has('skill_params'), 'skill_params 兼容行在导表发布前必须保留');
});
