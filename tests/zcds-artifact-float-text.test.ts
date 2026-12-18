import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    configureZCMap,
    ZC_ENEMY_HOME_ID,
    ZC_HEX_CONFIG,
    ZC_PLAYER_HOME_ID,
    ZC_SIMULATION_STEP_SECONDS,
    ZCGameModel,
    type ZCMapLayout,
    type ZCSnapshot,
    type ZCUnitState,
} from '../assets/script/app/zcds/model/ZCGameModel';
import { ZC_ARTIFACT_WATER_IMPACT_SECONDS } from '../assets/script/app/zcds/model/ZCArtifactWaterFx';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import type { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { assetPath } from './helpers/asset-paths';

/**
 * 神器扣血飘字的「谁该看见」口径（2026-12-04）。
 *
 * 需求原文：「其他玩家使用了神器，只播玩家的自己的扣血（红色数字），不用播放该玩家对其他玩家
 * 造成的伤害数字 UI（蓝色），只有玩家自己放的时候才会有蓝色扣血，但是保留血条变化」。
 *
 * 判据三条：
 * 1. **本机放神器**：全场蓝字（`ZCCombatFloatTextKind.Artifact`，#4495df）。
 * 2. **别人放神器砸本机**：红字（`takenFromPlayer`），带负号 —— 这条一直都有，别改坏。
 * 3. **别人放神器砸别人**（含中立）：只结算不出字，血条照掉。
 */

function readPvpRef(name: string): Array<Record<string, unknown>> {
    return JSON.parse(readFileSync(`../doc/塔防数据配置/json/client/${name}.json`, 'utf8'));
}

function readPvpRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function readPvpTables(): ZCPvpTables {
    return {
        pvpGlobal: readPvpRef('pvpGlobal') as ZCPvpTables['pvpGlobal'],
        pvpArtifact: readPvpRows('pvpArtifact'),
        pvpCard: readPvpRef('pvpCard'),
        //  `pvpUnit` 已于 2026-09-20 并入 `pvpCard`（单位列内联、加 `unit` 前缀），表已下线。
        pvpSkill: readPvpRef('pvpSkill'),
        pvpCounter: readPvpRef('pvpCounter'),
        pvpBond: readPvpRef('pvpBond'),
        pvpSkillBinding: readPvpRef('pvpSkillBinding'),
        skillAttrModifier: readPvpRef('skillAttrModifier'),
        pvpAttrMap: readPvpRef('pvpAttrMap'),
        pvpTile: readPvpRef('pvpTile'),
        pvpPity: readPvpRef('pvpPity'),
        pvpTileGen: readPvpRef('pvpTileGen'),
        pvpTileGenParams: readPvpRef('pvpTileGenParams') as ZCPvpTables['pvpTileGenParams'],
    };
}

loadPvpTables(readPvpTables());

/** 地图目录只在 `ZCGame.ts` 里定义一次，这里读回来，避免路径在两处漂移。 */
const MAP_DIRECTORY = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8')
    .match(/MAP_DIRECTORY = '([^']+)'/)![1];
// 这条口径要「其他玩家」这一角色，2 人镜像图造不出来 ⇒ 固定用 4 人图。
configureZCMap(JSON.parse(readFileSync(assetPath(`${MAP_DIRECTORY}/PVP4-1.json`), 'utf8')) as ZCMapLayout);

/** 一条最小可用的单位（id 必须是真卡号，快照解码会拿它查 unit 定义）。 */
function makeUnit(id: number, owner: ZCOwner, sourceHexId: number): ZCUnitState {
    return {
        id,
        owner,
        unitId: '68001',
        cardId: '68001',
        tier: 1,
        sourceHexId,
        targetHexId: null,
        progress: 0,
        hp: 500,
        maxHp: 500,
        battleState: 'target',
        stateTime: 0,
        targetUnitId: null,
        targetWallHexId: null,
        targetBuildingHexId: null,
        nextAttackAt: 99,
        waitUntil: 0,
        attackHitDone: false,
        hatredUnitId: null,
        hatredUntil: 0,
        facingRadians: 0,
        deathRemoveAt: 0,
        marchAngle: null,
        freeX: ZC_HEX_CONFIG[sourceHexId].x,
        freeY: ZC_HEX_CONFIG[sourceHexId].y,
        completedAttackCount: 0,
    };
}

/** 推到神器那一击的结算点：延迟量取表现层唯一真源，按整步推进（见 zcds-model.test.ts 同名助手）。 */
function tickArtifactImpact(game: ZCGameModel): void {
    const steps = Math.ceil(ZC_ARTIFACT_WATER_IMPACT_SECONDS / ZC_SIMULATION_STEP_SECONDS);
    game.tick(steps * ZC_SIMULATION_STEP_SECONDS);
}

/** 4 人局：本机 + 2 号（放神器的那位）+ 3 号（第三方）。 */
function fourSeatSnapshot(): { snapshot: ZCSnapshot; config: ReturnType<typeof captureZCMatchConfig> } {
    const config = { ...captureZCMatchConfig(), aiArtifactIds: { enemy: 69001 } };
    const snapshot = ZCGameModel.createInitialState(() => 0.1, config);
    snapshot.units = [
        makeUnit(1, 'player', ZC_PLAYER_HOME_ID),
        makeUnit(2, 'enemy', ZC_ENEMY_HOME_ID),
        makeUnit(3, 'enemy2', ZC_HEX_CONFIG[ZC_ENEMY_HOME_ID].neighbors[0]),
    ];
    snapshot.nextUnitId = 4;
    snapshot.aiArtifacts = {
        enemy: { artifactReadyUses: 1, artifactCharge: 0, artifactCooldown: 0, effectUntil: 0, pendingAt: [] },
    };
    return { snapshot, config };
}

test('★敌方神器：只给本机出红字，砸到第三方只掉血不出数字', () => {
    const { snapshot, config } = fourSeatSnapshot();
    const model = new ZCGameModel(snapshot, () => 0.1, config);
    const hpBefore = new Map(model.snapshot.units.map(unit => [unit.id, unit.hp]));
    // 推一步让它把 pending 排上，再推到结算点。
    model.tick(ZC_SIMULATION_STEP_SECONDS);
    tickArtifactImpact(model);

    const units = model.snapshot.units;
    const player = units.find(unit => unit.id === 1)!;
    const third = units.find(unit => unit.id === 3)!;
    const damage = hpBefore.get(1)! - player.hp;
    assert.ok(damage > 0, '本机单位必须掉血');
    // 血条变化保留：第三方也被砸掉同样多的血。
    assert.equal(hpBefore.get(3)! - third.hp, damage, '★第三方同样扣血（只停数字，不停结算）');

    const texts = model.floatTexts.filter(text => text.kind === 'artifact');
    assert.equal(texts.length, 1, '★只有本机头上那一串，第三方一个数字都不许有');
    assert.equal(texts[0].takenFromPlayer, true, '本机被打要红字（走 playerLoss 那一档）');
    assert.equal(texts[0].value, damage, '红字显示的仍是完整命中伤害');
    // 位置也钉一下：飘字必须挂在被打的本机单位上，不是第三方。
    assert.ok(Math.abs(texts[0].x - player.freeX) < 1e-6 && Math.abs(texts[0].y - player.freeY) < 1e-6);
});

test('本机自己放神器：蓝字全场照旧（第三方也出数字）', () => {
    const { snapshot } = fourSeatSnapshot();
    // 本机自己放：充能满一次。
    snapshot.artifactCharge = 100;
    snapshot.aiArtifacts = {};
    const model = new ZCGameModel(snapshot, () => 0.1);
    assert.equal(model.useArtifact().ok, true);
    tickArtifactImpact(model);
    const texts = model.floatTexts.filter(text => text.kind === 'artifact');
    assert.equal(texts.length, 2, '★本机放的神器，2 号与 3 号都该跳蓝字');
    assert.equal(texts.some(text => text.takenFromPlayer === true), false, '蓝字不带「我被打」那一档');
});

test('静音的只有数字：统计照记，且全仓只有神器这一处用 muteFloatText', () => {
    const { snapshot, config } = fourSeatSnapshot();
    const model = new ZCGameModel(snapshot, () => 0.1, config);
    const hpBefore = model.snapshot.units.find(unit => unit.id === 1)!.hp;
    model.tick(ZC_SIMULATION_STEP_SECONDS);
    tickArtifactImpact(model);
    const damage = hpBefore - model.snapshot.units.find(unit => unit.id === 1)!.hp;
    // 两个目标都计入「敌方造成的伤害」：静音只作用于飘字，不动结算账本。
    assert.equal(model.damageStats.enemy.dealt, damage * 2, '★第三方那一下照样记账');
    // 源码级守卫：这条开关只允许出现在神器结算里。别处一旦也 mute，玩家的普攻伤害会静帧。
    const source = readFileSync('assets/script/app/zcds/model/ZCGameModel.ts', 'utf8');
    assert.equal((source.match(/muteFloatText: true/g) ?? []).length, 1,
        '★muteFloatText 只有「敌方神器砸第三方」这一处，多一处就得重新问需求');
});
