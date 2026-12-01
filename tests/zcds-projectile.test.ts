import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { configureZCMap } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig, ZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import type { ZCCompiledModifierLoadout } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import type { ZCCombatTarget, ZCProjectileState, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { sweptCircleHit, ZCProjectileSystem } from '../assets/script/app/zcds/model/systems/ZCProjectileSystem';
import { ZC_PROJECTILE_MISS_DISTANCE, ZCCombatSystem } from '../assets/script/app/zcds/model/systems/ZCCombatSystem';
import { ZCAttackResolutionSystem } from '../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import { ZCStatusResolutionSystem } from '../assets/script/app/zcds/model/systems/ZCStatusResolutionSystem';
import { ZCGroundZoneSystem } from '../assets/script/app/zcds/model/systems/ZCGroundZoneSystem';
import { loadViews } from './helpers/zcds-view-fixtures';

//  `pvpUnit` 已于 2026-09-20 并入 `pvpCard`（单位列内联、加 `unit` 前缀），表已下线。
const names = ['pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond', 'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams'];
const tables = Object.fromEntries(names.map(name => {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'));
    return [name, Array.isArray(source) ? source : source.v.map((row: unknown[]) => Object.fromEntries(source.k.map((key: string, i: number) => [key, row[i]])))];
})) as unknown as ZCPvpTables;
loadPvpTables(tables);
configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));
const captured = captureZCMatchConfig();
const config: ZCMatchConfig = {
    ...captured,
    rules: { ...captured.rules, combatDistanceScale: 1, combatDamageMultiplier: 1, enemyAiIntervalSeconds: 10000 },
    units: captured.units.map(definition => ({ ...definition, maxHp: 1000, moveSpeed: 0, bodyRadius: 4,
        attack: 100, attackProfile: { ...definition.attackProfile, mode: 'projectile', projectileSpeed: 100, collisionRadius: 1 },
    })),
};
const definition = config.units.find(definition => !definition.flying)!;

function unit(id: number, owner: 'player' | 'enemy', x: number, y = 0): ZCUnitState {
    return {
        id, owner, unitId: definition.unitId, cardId: 'test', tier: 1, sourceHexId: config.map.playerHomeId,
        targetHexId: null, progress: 0, hp: 1000, maxHp: 1000, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null, nextAttackAt: 10000, waitUntil: 10000,
        attackHitDone: false, hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: y, completedAttackCount: 0,
    };
}

function game(units = [unit(1, 'player', -80), unit(2, 'enemy', 40)], match = config) {
    const snapshot = ZCGameModel.createInitialState(() => .1, match);
    snapshot.units = units;
    snapshot.nextUnitId = Math.max(...units.map(unit => unit.id)) + 1;
    return new ZCGameModel(snapshot, () => .1, match);
}

function launch(model: ZCGameModel, sourceId = 1, targetId = 2) {
    const source = (model as any).state.units.find((unit: ZCUnitState) => unit.id === sourceId);
    source.targetUnitId = targetId;
    (model as any).sendAttack(source);
    return model.snapshot.projectiles[model.snapshot.projectiles.length - 1];
}

test('远程出手不扣血，在途状态存在，命中后移除弹道并产生命中特效', () => {
    const model = game();
    launch(model);
    assert.equal(model.snapshot.units[1].hp, 1000);
    assert.equal(model.snapshot.projectiles.length, 1);
    assert.equal(model.snapshot.combatEvents.length, 0);
    model.tick(.5);
    assert.equal(model.snapshot.units[1].hp, 1000);
    assert.ok(model.snapshot.projectiles[0].x > -80);
    for (let step = 0; step < 20 && model.snapshot.projectiles.length; step++) model.tick(.05);
    assert.equal(model.snapshot.projectiles.length, 0);
    assert.ok(model.snapshot.units[1].hp < 1000);
    assert.equal(model.snapshot.combatEvents.at(-1)?.effectKey, 'hit');
    assert.equal(model.snapshot.combatEvents.at(-1)?.targetUnitId, 2);
});

test('弹道飘字诊断能用弹道 ID 对上出手和命中，并记录实际飘字', (t) => {
    const log = t.mock.method(console, 'info', () => {});
    const model = game([unit(1, 'player', -80), { ...unit(2, 'enemy', 40), shield: 30 }]);
    const projectile = launch(model);
    model.tick(1.4);
    const entry = (stage: string) => log.mock.calls.find(call =>
        call.arguments[0] === `[伤害飘字][${stage}]`)?.arguments[1];
    assert.equal(entry('弹道出手')?.projectileId, projectile.id);
    assert.equal(entry('弹道出手')?.baseDamage, projectile.baseDamage);
    assert.equal(entry('弹道命中')?.projectileId, projectile.id);
    assert.equal(entry('受击结算')?.projectileId, projectile.id);
    assert.equal(entry('受击结算')?.absorbed, 30);
    assert.equal(entry('飘字')?.projectileId, projectile.id);
    assert.equal(entry('飘字')?.value, model.floatTexts.find(text => text.kind === 'damage')?.value);
    assert.ok(entry('飘字')?.value > 0);
});

test('击杀飘字显示完整命中伤害，统计和吸血按实际扣血', () => {
    const model = game([{ ...unit(1, 'player', -80), hp: 500 }, { ...unit(2, 'enemy', 40), hp: 17, shield: 30 }]);
    const statuses = model['statusSystem'];
    statuses.register({ id: 'lifesteal', name: 'lifesteal', durationSeconds: 3,
        statMods: { lifestealRate: 0.5 }, behavior: { kind: 'none' } });
    statuses.apply('1', 'lifesteal', { at: 0 });
    const projectile = launch(model);
    model.tick(1.4);
    assert.equal(model.snapshot.units.find(target => target.id === 2)?.hp, 0);
    assert.equal(model.damageStats.player.dealt, 17);
    const source = model.snapshot.units.find(candidate => candidate.id === 1);
    assert.ok(source && Math.abs(source.hp - 508.5) < 1e-9);
    const damage = model.floatTexts.find(text => text.kind === 'damage');
    assert.equal(damage?.value, Math.round(projectile.baseDamage) - 30);
    assert.equal(damage?.appliedDamage, 17);
});

test('本局文本攻击模式覆盖使远程攻击直接结算', () => {
    const loadout: ZCCompiledModifierLoadout = {
        sourceKey: 'test:text', sourceKind: 'skill', targetUnitId: definition.unitId,
        appliedModifierIds: [31], rawAttributes: {}, statPatch: {}, typedModifiers: [],
        textModifiers: [{ sourceId: 31, targetUnitId: definition.unitId,
            skillId: definition.attackProfile.skillId, statId: 'attackType', value: 'melee', priority: 100 }],
        skillPlans: [], breakdown: [], effects: [], unsupportedAttributes: [], configHash: 'test',
    };
    const match: ZCMatchConfig = { ...config, modifiers: { player: [loadout] } };
    const model = game([unit(1, 'player', -80), unit(2, 'enemy', 40)], match);
    launch(model);
    assert.equal(model.snapshot.projectiles.length, 0);
    assert.ok(model.snapshot.units[1].hp < 1000);
    assert.equal(model.snapshot.combatEvents.at(-1)?.type, 'melee');
});

test('同拍穿过多个小兵只命中沿轨迹最先碰到的敌人，忽略友军', () => {
    const fast = { ...config, units: config.units.map(def => ({ ...def, attackProfile: { ...def.attackProfile, projectileSpeed: 10000 } })) };
    const model = game([unit(1, 'player', -80), unit(2, 'enemy', 40), unit(3, 'enemy', -20), unit(4, 'enemy', -50), unit(5, 'player', -70)], fast);
    launch(model);
    model.tick(.05);
    assert.ok(model.snapshot.units.find(unit => unit.id === 4)!.hp < 1000);
    for (const id of [2, 3, 5]) assert.equal(model.snapshot.units.find(unit => unit.id === id)!.hp, 1000);
    assert.equal(model.snapshot.projectiles.length, 0);
});

test('目标挪开后子弹打空：沿原方向继续飞完续飞距离才消失，不补扣锁定目标血', () => {
    //  需求 2026-11-09：「子弹会打空，但是会沿着方向继续前进，直到达到指定的距离消失，
    //  或者命中其他目标消失」。改前寿命 = 距离 / 速度，目标一挪位子弹就在那条空线上凭空消失。
    const model = game();
    //  `launch` 返回的是**活引用**（同一颗弹道对象），所以出手点当场取成数字再比。
    const startX = launch(model).x;
    (model as any).state.units[1].freeY = 100;

    //  出手点 -80 → 瞄准点 40（120 距离 / 100 速度 = 1.2s）。超过 1.2s 子弹还必须在飞。
    model.tick(1.3);
    const flying = model.snapshot.projectiles;
    assert.equal(flying.length, 1, '瞄准点过了也不该消失');
    assert.ok(flying[0].x > 40, `应该飞过瞄准点（x=${flying[0].x}）`);
    //  位移 ≈ 速度 × 1.3s = 130（出手当拍不飞，取一个逻辑步的容差，别把口径钉死在浮点上）。
    const flown = flying[0].x - startX;
    assert.ok(flown > 120 && flown <= 130, `续飞段速度必须与飞行段一致（飞了 ${flown}）`);

    //  续飞距离 `ZC_PROJECTILE_MISS_DISTANCE`（100）⇒ 总位移 220 ⇒ 寿命 2.2s。
    model.tick(0.6);
    assert.equal(model.snapshot.projectiles.length, 1, '2.0s 时还在飞（改前 1.2s 就没了）');
    model.tick(0.5);
    assert.equal(model.snapshot.projectiles.length, 0, '飞满「目标距离 + 续飞距离」后消失');
    assert.equal(model.snapshot.units.find(unit => unit.id === 2)!.hp, 1000, '打空就是打空，不许补扣');
    assert.equal(model.damageStats.player.dealt, 0);
});

test('打空后继续飞，路上撞到别的敌人就命中它（打空 ≠ 白打）', () => {
    //  锁定 2 号（x=40），但 2 号挪开；3 号站在 x=120（瞄准点之后 80，仍在续飞段内）。
    const model = game([unit(1, 'player', -80), unit(2, 'enemy', 40), unit(3, 'enemy', 120)]);
    launch(model, 1, 2);
    (model as any).state.units[1].freeY = 100;

    for (let step = 0; step < 60 && model.snapshot.projectiles.length; step++) model.tick(.05);
    assert.equal(model.snapshot.projectiles.length, 0);
    assert.equal(model.snapshot.units.find(unit => unit.id === 2)!.hp, 1000, '躲开的那只不掉血');
    assert.ok(model.snapshot.units.find(unit => unit.id === 3)!.hp < 1000, '沿线的另一只应该吃到这一发');
    assert.equal(model.damageStats.player.dealt, 1000 - model.snapshot.units.find(unit => unit.id === 3)!.hp);
});

test('续飞距离只加在 projectile 上：近战 0.32s 与固定寿命技能都不受影响', () => {
    assert.equal(
        ZCCombatSystem.attackTravelSeconds('projectile', 120, 100, ZC_PROJECTILE_MISS_DISTANCE),
        (120 + ZC_PROJECTILE_MISS_DISTANCE) / 100,
        '寿命 = (目标距离 + 续飞距离) / 速度',
    );
    assert.equal(ZCCombatSystem.attackTravelSeconds('projectile', 120, 100), 1.2, '不传续飞 ⇒ 与改前一致');
    assert.equal(ZCCombatSystem.attackTravelSeconds('melee', 120, 100, 150), 0.32, '近战恒 0.32s');
    assert.equal(ZCCombatSystem.attackTravelSeconds('area', 120, 100, 150), 0.32);
    //  续飞距离是「打空后还能飞多远」的唯一来源：100 ≈ 2.4 格（一格 36×42）。
    assert.equal(ZC_PROJECTILE_MISS_DISTANCE, 100);
});

test('真实卡表的单位轻微调整站位后停下，覆盖身体的子弹仍应命中', () => {
    // 录像中的目标只偏移很小距离；使用真表半径，避免夹具 bodyRadius=4 掩盖空值问题。
    const match: ZCMatchConfig = {
        ...captured,
        rules: { ...captured.rules, enemyAiIntervalSeconds: 10000 },
        units: captured.units.map(def => ({ ...def, moveSpeed: 0 })),
    };
    const missed: string[] = [];
    for (const target of match.units) {
        const source = unit(1, 'player', -40, -23);
        source.unitId = target.flying ? '68004' : '68001'; source.cardId = source.unitId;
        const victim = unit(2, 'enemy', 40);
        victim.unitId = target.unitId; victim.cardId = target.unitId;
        const model = game([source, victim], match);
        launch(model);
        model.tick(.05);
        const shifted = model.exportSnapshot();
        shifted.units[1].freeY += 2;
        const restored = new ZCGameModel(shifted, () => .1, match);
        restored.tick(1);
        if (restored.snapshot.units[1].hp === victim.hp) missed.push(target.unitId);
        assert.equal(restored.snapshot.projectiles.length, 0, target.unitId);
    }
    assert.deepEqual(missed, [], '身体碰撞范围不能因配置留空退化成一个点');
});

test('攻击者死亡并被移除后子弹仍命中，击杀奖励和伤害统计归发射方', () => {
    const enemy = unit(2, 'enemy', 40); enemy.hp = 1;
    const model = game([unit(1, 'player', -80), enemy]);
    launch(model);
    const source = (model as any).state.units[0];
    (model as any).damageUnit(source, source.hp, { owner: 'enemy', kind: 'artifact' });
    model.tick(.6);
    assert.equal(model.snapshot.units.some(unit => unit.id === 1), false);
    assert.equal(model.snapshot.projectiles.length, 1);
    const before = model.snapshot.playerGold;
    for (let step = 0; step < 20 && model.snapshot.projectiles.length; step++) model.tick(.05);
    assert.equal(model.damageStats.player.dealt, 1);
    assert.equal(model.snapshot.playerGold, before + config.rules.killUnitGoldReward);
});

test('在途子弹独立导出并恢复；旧存档补空数组，重开对局清空弹道', () => {
    const model = game();
    launch(model); model.tick(.225);
    const snapshot = model.exportSnapshot();
    assert.equal(snapshot.projectiles.length, 1);
    assert.equal(snapshot.combatEvents.length, 0);
    const restored = new ZCGameModel(snapshot, () => .1, config);
    snapshot.projectiles[0].x = 999;
    assert.notEqual(model.snapshot.projectiles[0].x, 999);
    assert.notEqual(restored.snapshot.projectiles[0].x, 999);
    for (let step = 0; step < 25; step++) { model.tick(.05); restored.tick(.05); }
    assert.deepEqual(restored.exportSnapshot(), model.exportSnapshot());
    assert.deepEqual(restored.damageStats, model.damageStats);
    const legacy = model.exportSnapshot();
    delete (legacy as any).projectiles;
    assert.deepEqual(new ZCGameModel(legacy, () => .1, config).snapshot.projectiles, []);
    model.reset();
    assert.deepEqual(model.snapshot.projectiles, []);
});

test('在途子弹快照拒绝重复 ID、非法半径、零速度、无效目标和计数器冲突', () => {
    const model = game(); launch(model);
    const mutations: Array<(snapshot: ReturnType<typeof model.exportSnapshot>) => void> = [
        s => { s.projectiles.push({ ...s.projectiles[0] }); },
        s => { s.projectiles[0].collisionRadius = -1; },
        s => { s.projectiles[0].velocityX = 0; s.projectiles[0].velocityY = 0; },
        s => { s.projectiles[0].targetId = 10000; },
        s => { s.projectiles[0].x = NaN; },
        s => { s.projectiles[0].durationSeconds = 0; },
        s => { s.nextCombatEventId = s.projectiles[0].id; },
    ];
    for (const mutate of mutations) {
        const snapshot = model.exportSnapshot(); mutate(snapshot);
        assert.equal(ZCGameModel.isValidSnapshot(snapshot, config), false);
        assert.throws(() => new ZCGameModel(snapshot, () => .1, config), /无效对局快照/);
    }
});

test('伤害冻结出手属性，克制系数按实际拦截者计算', () => {
    const match: ZCMatchConfig = { ...config, bonds: [],
        playerDeck: [{ ...config.playerDeck[0], id: 'source', traits: { attack: '射手', camp: '花果' } }],
        enemyDeck: [
            { ...config.enemyDeck[0], id: 'target', traits: { attack: '坦克', camp: '花果' } },
            { ...config.enemyDeck[0], id: 'blocker', traits: { attack: '法师', camp: '花果' } },
        ],
        counters: [
            { trait: 'attack', attacker: '射手', defender: '坦克', damageMultiplier: 2 },
            { trait: 'attack', attacker: '射手', defender: '法师', damageMultiplier: 3 },
        ],
    };
    const source = unit(1, 'player', -80); source.cardId = 'source';
    const target = unit(2, 'enemy', 40); target.cardId = 'target';
    const blocker = unit(3, 'enemy', -30); blocker.cardId = 'blocker';
    const model = game([source, target, blocker], match);
    const shot = launch(model);
    assert.equal(shot.damage, 200);
    (model as any).state.units[0].tier = 4;
    model.tick(.5);
    assert.equal(model.snapshot.units.find(unit => unit.id === 3)!.hp, 700);
    assert.equal(model.snapshot.units.find(unit => unit.id === 2)!.hp, 1000);
    assert.equal(model.damageStats.player.dealt, 300);
});

test('本拍出手的子弹下一拍才移动，不多推进一个逻辑步', () => {
    const source = unit(1, 'player', -80);
    source.battleState = 'attack'; source.stateTime = definition.attackHitTime;
    source.targetUnitId = 2;
    const model = game([source, unit(2, 'enemy', 40)]);
    model.tick(.05);
    assert.equal(model.snapshot.projectiles.length, 1);
    assert.equal(model.snapshot.projectiles[0].x, -80);
    assert.equal(model.snapshot.projectiles[0].startedAt, .05);
    model.tick(.05);
    assert.equal(model.snapshot.projectiles[0].x, -75);
});

test('同一远程战局在不同帧率下弹道、命中和伤害结果相同', () => {
    const slow = game(), fast = game(); launch(slow); launch(fast);
    for (let step = 0; step < 15; step++) slow.tick(.1);
    for (let step = 0; step < 150; step++) fast.tick(.01);
    assert.deepEqual(fast.exportSnapshot(), slow.exportSnapshot());
    assert.deepEqual(fast.damageStats, slow.damageStats);
    assert.deepEqual(fast.floatTexts, slow.floatTexts);
    assert.deepEqual(fast.snapshot.combatEvents, slow.snapshot.combatEvents);
});

function projectile(overrides: Partial<ZCProjectileState> = {}): ZCProjectileState {
    return {
        id: 1, type: 'projectile', owner: 'player', sourceUnitId: 1, targetUnitId: 2, targetKind: 'unit', targetId: 2,
        sourceCardId: 'test', skillId: 1, skillName: 'test', effectKey: null, projectileKey: null,
        fromX: 0, fromY: 0, toX: 100, toY: 0, x: 0, y: 0, previousX: 0, previousY: 0,
        velocityX: 2000, velocityY: 0, radius: 0, collisionRadius: 1, baseDamage: 10, damage: 10,
        canHitAir: false, empowered: false, startedAt: 0, durationSeconds: .05, ...overrides,
    };
}

test('小兵一拍内从弹道上方穿到下方，双方相对运动仍检测到接触', () => {
    const system = new ZCProjectileSystem();
    const enemy = unit(2, 'enemy', 50, -50);
    system.beginStep([enemy]);
    enemy.freeY = 50;
    const shots = [projectile()];
    const hits: ZCCombatTarget[] = [];
    system.update(shots, .05, { now: .05, units: [enemy], distanceScale: 1, effectiveDefinition: () => definition, structureTargets: () => {}, hit: (_shot, target) => hits.push(target) });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, 2);
    assert.equal(shots.length, 0);
});

test('空气攻击过滤和同位置 ID 平局稳定，已死单位不能阻挡后续子弹', () => {
    const flying = unit(2, 'enemy', 20), dead = unit(3, 'enemy', 30), ground = unit(4, 'enemy', 60), tied = unit(5, 'enemy', 60);
    dead.hp = 0; dead.battleState = 'dead';
    const units = [tied, flying, dead, ground];
    const run = (canHitAir: boolean) => {
        const system = new ZCProjectileSystem(); system.beginStep(units);
        const shots = [projectile({ canHitAir })]; let id: number | null = null;
        system.update(shots, .05, { now: .05, units, distanceScale: 1, effectiveDefinition: unit => ({ ...definition, flying: unit.id === 2 }), structureTargets: () => {}, hit: (_shot, target) => { id = target.id; } });
        return id;
    };
    assert.equal(run(false), 4);
    assert.equal(run(true), 2);
});

test('穿透弹在到期的同一拍经过多个静止目标，仍逐个命中并结算伤害', () => {
    const first = unit(2, 'enemy', 20), second = unit(3, 'enemy', 60), third = unit(4, 'enemy', 90);
    const system = new ZCProjectileSystem();
    system.beginStep([first, second, third]);
    const shots = [projectile({ remainingPierces: 1, pierceFalloff: .2, hitUnitIds: [] })];
    const hits: number[] = [];
    system.update(shots, .05, {
        now: .05, units: [third, second, first], distanceScale: 1,
        effectiveDefinition: () => definition, structureTargets: () => {},
        hit: (shot, target) => {
            hits.push(target.id);
            (target.id === first.id ? first : second).hp -= shot.baseDamage;
        },
    });
    assert.deepEqual(hits, [2, 3]);
    assert.equal(first.hp, 990);
    assert.equal(second.hp, 992);
    assert.equal(third.hp, 1000);
    assert.equal(shots.length, 0);
});

test('模型恢复的高速穿透弹在最后一拍对两个静止敌人实际扣血', () => {
    const fast = { ...config, units: config.units.map(def => ({ ...def,
        attackProfile: { ...def.attackProfile, projectileSpeed: 2000 },
    })) };
    const model = game([unit(1, 'player', 0), unit(2, 'enemy', 60), unit(3, 'enemy', 20)], fast);
    launch(model);
    const snapshot = model.exportSnapshot();
    snapshot.projectiles[0].baseDamage = 100;
    snapshot.projectiles[0].remainingPierces = 1;
    snapshot.projectiles[0].pierceFalloff = .2;
    const restored = new ZCGameModel(snapshot, () => .1, fast);
    restored.tick(.05);
    assert.equal(restored.snapshot.units.find(entry => entry.id === 3).hp, 900);
    assert.equal(restored.snapshot.units.find(entry => entry.id === 2).hp, 920);
    assert.equal(restored.damageStats.player.dealt, 180);
    assert.equal(restored.snapshot.projectiles.length, 0);
});

test('穿透后继续走完本拍距离，同位置目标按 ID 命中且后续拍不重复受伤', () => {
    const first = unit(2, 'enemy', 20), tied = unit(3, 'enemy', 20), second = unit(4, 'enemy', 60);
    const units = [second, tied, first];
    const system = new ZCProjectileSystem();
    system.beginStep(units);
    const shots = [projectile({ durationSeconds: .15, remainingPierces: 3, hitUnitIds: [] })];
    const hitUnitIds = shots[0].hitUnitIds;
    const hits: number[] = [];
    const context = { now: .05, units, distanceScale: 1, effectiveDefinition: () => definition,
        structureTargets: () => {}, hit: (_shot: ZCProjectileState, target: ZCCombatTarget) => hits.push(target.id) };
    system.update(shots, .05, context);
    assert.deepEqual(hits, [2, 3, 4]);
    assert.equal(shots[0].x, 100);
    assert.equal(shots[0].remainingPierces, 0);
    assert.deepEqual(shots[0].hitUnitIds, hits);
    assert.equal(shots[0].hitUnitIds, hitUnitIds, '每颗弹道复用自己的命中数组');
    context.now = .1;
    system.beginStep(units);
    system.update(shots, .05, context);
    assert.deepEqual(hits, [2, 3, 4]);
    assert.equal(shots[0].x, 200);
});

test('piercing projectile hits distinct enemies in deterministic order and survives the configured extra hits', () => {
    const first = unit(2, 'enemy', 20), second = unit(3, 'enemy', 140);
    const system = new ZCProjectileSystem();
    system.beginStep([first, second]);
    const shots = [projectile({ durationSeconds: .15, remainingPierces: 1, hitUnitIds: [] })];
    const hits: number[] = [];
    const context = {
        now: .05, units: [second, first], distanceScale: 1, effectiveDefinition: () => definition,
        structureTargets: () => {},
        hit: (_shot: ZCProjectileState, target: ZCCombatTarget) => hits.push(target.id),
    };
    system.update(shots, .05, context);
    assert.deepEqual(hits, [2]);
    assert.equal(shots.length, 1);
    assert.deepEqual(shots[0].hitUnitIds, [2]);
    context.now = .1;
    system.beginStep([first, second]);
    system.update(shots, .05, context);
    assert.deepEqual(hits, [2, 3]);
    assert.equal(shots.length, 0);
});

test('shield absorbs damage without stacking and remains snapshot-safe', () => {
    const source = unit(1, 'player', 0), ally = unit(2, 'player', 10), enemy = unit(3, 'enemy', 20);
    const model = game([source, ally, enemy]);
    ZCStatusResolutionSystem.applyShieldAura((model as any).state, (model as any).state.units[0], .2);
    const protectedUnit = (model as any).state.units[1] as ZCUnitState;
    assert.equal(protectedUnit.shield, 200);
    (model as any).damageUnit(protectedUnit, 150, { owner: 'enemy', kind: 'unit', unitId: 3 });
    assert.equal(protectedUnit.hp, 1000);
    assert.equal(protectedUnit.shield, 50);
    (model as any).damageUnit(protectedUnit, 75, { owner: 'enemy', kind: 'unit', unitId: 3 });
    assert.equal(protectedUnit.hp, 975);
    assert.equal(protectedUnit.shield, 0);
    assert.equal(ZCGameModel.isValidSnapshot(model.exportSnapshot(), config), true);
});

test('haste and banner statuses use deterministic selection and configured critical values', () => {
    const model = game([unit(1, 'player', 0), unit(2, 'player', 10), unit(3, 'enemy', 20)]);
    ZCStatusResolutionSystem.applyMoveSpeedAura((model as any).state, 'player', .5, 5,
        (model as any).attackResolutionContext);
    ZCStatusResolutionSystem.applyBannerBuff((model as any).state, 'player', 1, .3,
        (model as any).attackResolutionContext);
    const statuses = (model as any).statusSystem;
    assert.equal(statuses.statModsOf('1').moveSpeedPct, 50);
    assert.equal(statuses.statModsOf('1').critPct, 30);
    assert.equal(statuses.statModsOf('1').critDamagePct, 30);
    assert.equal(statuses.statModsOf('2').critPct ?? 0, 0);
    assert.equal(ZCAttackResolutionSystem.criticalMultiplier((model as any).state.units[0], (model as any).attackResolutionContext), 1.3);
    const restored = new ZCGameModel(model.exportSnapshot(), () => .1, config);
    assert.equal((restored as any).statusSystem.statModsOf('1').moveSpeedPct, 50);
    assert.equal((restored as any).statusSystem.statModsOf('1').critPct, 30);
});

test('multi-direction skill damages each unit on a radial ray once and misses units between rays', () => {
    const source = unit(1, 'player', 0), east = unit(2, 'enemy', 40), north = unit(3, 'enemy', 0, 40), diagonal = unit(4, 'enemy', 30, 30);
    source.facingRadians = 0;
    const model = game([source, east, north, diagonal]);
    const event = {
        id: 1, type: 'area', owner: 'player', sourceUnitId: 1, targetUnitId: 2,
        skillId: 1, skillName: 'radial', effectKey: null, projectileKey: null,
        fromX: 0, fromY: 0, toX: 40, toY: 0, radius: 0, damage: 100,
        empowered: true, startedAt: 0, durationSeconds: 0,
    } as const;
    ZCAttackResolutionSystem.resolveRadialSkill((model as any).state, (model as any).state.units[0], event,
        100, 4, undefined, [], 'damage', (model as any).attackResolutionContext);
    const hp = Object.fromEntries(model.snapshot.units.map((entry) => [entry.id, entry.hp]));
    assert.equal(hp[2], 900);
    assert.equal(hp[3], 900);
    assert.equal(hp[4], 1000);
});

test('projectile impact and persistent explosion use their separate configured damage values', () => {
    const model = game([unit(1, 'player', 0), unit(2, 'enemy', 20)]);
    const shot = projectile({ sourceUnitId: 1, targetId: 2, targetUnitId: 2, baseDamage: 100, zoneDamage: 250, zoneDuration: 6, zoneWaves: 6, radius: 60 });
    (model as any).resolveProjectileHit(shot, { kind: 'unit', id: 2, x: 20, y: 0, bodyRadius: 4, cardId: 'test' });
    assert.equal(model.snapshot.units[1].hp, 900);
    assert.equal(model.snapshot.groundZones.length, 1);
    assert.equal(model.snapshot.groundZones[0].damage, 250);
});

test('ground-zone expiry deals its own damage and applies per-instance freeze duration', () => {
    const center = config.map.hexes[config.map.playerHomeId];
    const model = game([unit(1, 'player', center.x, center.y), unit(2, 'enemy', center.x, center.y)]);
    (model as any).statusSystem.register({ id: 'freeze', name: 'freeze', durationSeconds: 3, control: 'freeze', behavior: { kind: 'none' } });
    (model as any).state.groundZones.push({
        x: center.x, y: center.y, radius: 60, owner: 'player', sourceUnitId: 1,
        skillId: 36201, skillName: 'ice', remainingSeconds: 0, wavesLeft: 0,
        nextWaveAt: 0, waveInterval: 1, damage: 0, slowRatio: 0,
        expireDamage: 200, expireStatusId: 'freeze', expireStatusDuration: 2,
    });
    ZCGroundZoneSystem.tick((model as any).state, 0, (model as any).groundZoneContext);
    assert.equal(model.snapshot.units[1].hp, 800);
    const freeze = model.snapshot.statusEffects?.units.flatMap((entry) => entry.instances).find((entry) => entry.defId === 'freeze');
    assert.equal(freeze?.remainingSeconds, 2);
});

test('短于一拍的弹道停在射程终点，超长扫掠回退候选查询仍正确命中', () => {
    const enemy = unit(2, 'enemy', 110);
    const system = new ZCProjectileSystem(); system.beginStep([enemy]);
    const shot = projectile({ velocityX: 10000, durationSeconds: .01 });
    const shots = [shot]; let hits = 0;
    const context = { now: .05, units: [enemy], distanceScale: 1, effectiveDefinition: () => definition, structureTargets: () => {}, hit: () => hits++ };
    system.update(shots, .05, context);
    assert.equal(hits, 0); assert.equal(shots.length, 0); assert.equal(shot.x, 100);
    enemy.freeX = 500000;
    system.beginStep([enemy]);
    const long = [projectile({ velocityX: 20000000 })];
    system.update(long, .05, context);
    assert.equal(hits, 1); assert.equal(long.length, 0);
});

test('撞墙仅扣墙血，破墙后新弹道可以命中建筑，前方小兵可拦截建筑攻击', () => {
    const center = config.map.hexes[config.map.enemyHomeId];
    const match = { ...config, rules: { ...config.rules, combatDistanceScale: .3 } };
    const model = game([unit(1, 'player', center.x - 100, center.y)], match);
    const state = (model as any).state, source = state.units[0], wall = state.hexes[center.id];
    wall.wallHp = 1;
    source.targetWallHexId = wall.id;
    (model as any).sendAttack(source);
    const originalHp = wall.hp;
    for (let step = 0; step < 20 && model.snapshot.projectiles.length; step++) model.tick(.05);
    assert.equal(wall.wallHp, 0); assert.equal(wall.hp, originalHp);
    source.targetWallHexId = null; source.targetBuildingHexId = wall.id;
    (model as any).sendAttack(source);
    for (let step = 0; step < 20 && model.snapshot.projectiles.length; step++) model.tick(.05);
    assert.ok(wall.hp < originalHp);
    const blocked = game([unit(1, 'player', center.x - 100, center.y), unit(2, 'enemy', center.x - 50, center.y)], match);
    const actor = (blocked as any).state.units[0]; actor.targetWallHexId = center.id;
    const before = blocked.snapshot.hexes[center.id].wallHp;
    (blocked as any).sendAttack(actor);
    for (let step = 0; step < 20 && blocked.snapshot.projectiles.length; step++) blocked.tick(.05);
    assert.equal(blocked.snapshot.hexes[center.id].wallHp, before);
    assert.ok(blocked.snapshot.units[1].hp < 1000);
});

test('连续碰撞涵盖起点重叠、擦边、零移动及高速跨过，不命中反方向圆', () => {
    const origin = { x: 0, y: 0 };
    assert.equal(sweptCircleHit(origin, origin, origin, 1), 0);
    assert.equal(sweptCircleHit(origin, origin, { x: 10, y: 0 }, 1), null);
    assert.equal(sweptCircleHit(origin, { x: 100, y: 0 }, { x: 50, y: 5 }, 5), .5);
    assert.equal(sweptCircleHit(origin, { x: 100, y: 0 }, { x: -20, y: 0 }, 5), null);
    assert.equal(sweptCircleHit(origin, { x: 100, y: 0 }, { x: 50, y: 0 }, 5), .45);
});

test('渲染使用逻辑弹道插值，碰撞移除后回收节点，单位显示中心等于逻辑中心', () => {
    const { load, FakeNode } = loadViews();
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({ mapLayer: new FakeNode(), board: new FakeNode(), effectPrefab: { make: () => {
        const node = new FakeNode(); node.getComponent = (() => ({ initialize() {}, render: (...args: any[]) => { rendered = args; } })) as any; return node;
    } }, effectVisualPrefabs: new Map() });
    let rendered: any[] = [];
    const shot = projectile({ previousX: 20, x: 30 });
    const model = { interpolationAlpha: .5, snapshot: { combatEvents: [], projectiles: [shot], status: 'playing', elapsedSeconds: .05, pendingSeconds: .025 } };
    world.renderEffectSystem(model);
    assert.equal(rendered[2], shot); assert.equal(rendered[3], .5);
    const node = [...world.scene.values()][0].node;
    model.snapshot.projectiles = []; world.renderEffectSystem(model);
    assert.equal(node.active, false);
    const view = new (load('./ZCCombatEffectView').ZCCombatEffectView)();
    view.spriteNode = new FakeNode(); view.sprite = {};
    view.graphics = { clear() {}, moveTo() {}, lineTo() {}, stroke() {} };
    view.render(shot, 999, shot, .5);
    assert.equal(view.node.position.x, load('./ZCGameViewUtil').mapToViewX(25));
    for (let id = 1; id < 10; id++) {
        const position = world.unitPosition(unit(id, 'enemy', 40, 20));
        assert.equal(position.x, 40); assert.equal(position.y, 20);
    }
});

/**
 * 多发扇形：**每颗弹道自己的朝向**必须等于它自己的飞行方向（2026-11-11 第五轮）。
 *
 * 用户口径：「1 号是正确的朝向，2 号顺时针 90°、3 号 180°、4 号 270°」。
 * 真因是视图拿 `to - from` 算转角，而四颗弹共用**同一个** `to`（目标点）⇒ 四颗弹体
 * 全部朝同一个方向，只有「正好落在瞄准线上」的那颗看着对，其余三颗是侧着飞的。
 * 修法见 `ZCAttackResolutionSystem.sendAttack`：按各弹自己的 `heading` 把 `to` 沿该方向摊开，
 * 长度保持 `length` 不变（`aimFlightSeconds` 与打空续飞都不受影响）。
 *
 * 守卫用**视图同一条算式**（`atan2(mvY(⊿), mvX(⊿))`）比较，避免「模型对了、视图还是歪的」。
 */
test('多发扇形：每颗弹道的 to-from 方向 = 它自己的速度方向，且角度按张角散开', () => {
    const fan = 90;
    const loadout = {
        targetUnitId: definition.unitId,
        statPatch: {},
        typedModifiers: [
            { sourceId: 'test-bullet-num', sourceKind: 'skill', targetUnitId: definition.unitId, domain: 'unit', statId: 'bulletNum', operation: 'add', value: 1, priority: 0 },
            { sourceId: 'test-bullet-angle', sourceKind: 'skill', targetUnitId: definition.unitId, domain: 'unit', statId: 'bulletAngle', operation: 'add', value: fan, priority: 0 },
        ],
        skillPlans: [], breakdown: [], effects: [], unsupportedAttributes: [], configHash: 'test',
    } as unknown as ZCCompiledModifierLoadout;
    const match: ZCMatchConfig = {
        ...config,
        modifiers: { player: [loadout], enemy: [] } as unknown as ZCMatchConfig['modifiers'],
    };
    const model = game([unit(1, 'player', -80), unit(2, 'enemy', 40)], match);
    const source = (model as any).state.units[0] as ZCUnitState;
    source.targetUnitId = 2;
    (model as any).sendAttack(source);

    const shots = model.snapshot.projectiles;
    assert.equal(shots.length, 2, 'bulletNum +1 ⇒ 两发');
    const angles = shots.map(shot => Math.atan2(shot.toY - shot.fromY, shot.toX - shot.fromX));
    const lengths = shots.map(shot => Math.hypot(shot.toX - shot.fromX, shot.toY - shot.fromY));
    for (const shot of shots) {
        const flight = Math.atan2(shot.velocityY, shot.velocityX);
        const sprite = Math.atan2(shot.toY - shot.fromY, shot.toX - shot.fromX);
        assert.ok(Math.abs(sprite - flight) < 1e-9,
            `弹体朝向必须跟着自己的速度走：速度 ${flight} ≠ to-from ${sprite}`);
    }
    //  `to` 的长度保持不变（两颗一样，且等于原来那个瞄准距离）⇒ 视图的 `aimFlightSeconds`
    //  （弧线进度）与「打空续飞」口径都不受影响，只有**方向**被摊开。
    assert.ok(Math.abs(lengths[0] - lengths[1]) < 1e-9, '散开只改方向，不许改长度');
    //  2026-11-30 用户口径（分裂弹护栏）：
    //  > 「分裂子弹的个数每个等级按照设计表的执行，但是发射时，永远有一颗速度方向朝向敌人，
    //  >  不会因为夹角彻底漏空目标。」
    //  所以 2 颗（`bulletNum +1`）不再「首尾摊满 ±张角/2」——那样两颗都偏 45°，整轮漏空；
    //  现在**最后一颗正对目标**，另一颗偏半个张角。
    const flights = shots.map(shot => Math.atan2(shot.velocityY, shot.velocityX));
    const aimed = flights.filter(flight => Math.abs(flight) < 1e-9);
    assert.equal(aimed.length, 1, '必须（且只有）一颗正对目标：否则这一轮分裂彻底漏空');
    const gap = Math.abs(flights[1] - flights[0]);
    const expected = fan * Math.PI / 180;
    assert.ok(Math.abs(gap - expected / 2) < 1e-9 || Math.abs(gap - (2 * Math.PI - expected / 2)) < 1e-9,
        `两颗的方向差 = 半个张角 ${fan / 2}°（实际 ${gap * 180 / Math.PI}°）`);
});
