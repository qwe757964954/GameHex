import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import { assetPath } from './helpers/asset-paths';
import {
    configureZCMap, ZC_ENEMY_HOME_ID, ZC_HEX_CONFIG, ZC_PLAYER_HOME_ID, ZCGameModel,
    type ZCMapLayout, type ZCSnapshot, type ZCUnitState,
} from '../assets/script/app/zcds/model/ZCGameModel';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';

/**
 * 减速单位脚底的蓝色脚印粒子（2026-12-04）。
 *
 * 需求原文：「单位处于被减速状态时，移动时脚底播放蓝色的粒子特效，类似走路的脚印痕迹跟随，
 * 范围在 30px 长，20px 宽的矩形范围」。
 *
 * 三段判据：
 * 1. 矩形口径：左右脚偏移 + 圆点膨胀后仍在 20 宽内；同单位脚印串掐在 30 长内。
 * 2. 行为：只有「减速 + 真的在走」才落脚印，左右交替，存活完淡出，换局清空。
 * 3. 数据源：`ZCGameRenderFrame.slowedUnitIds` 只认状态系统的「移速净值为负」。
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
const MAP_DIRECTORY = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8')
    .match(/MAP_DIRECTORY = '([^']+)'/)![1];
configureZCMap(JSON.parse(readFileSync(assetPath(`${MAP_DIRECTORY}/PVP4-1.json`), 'utf8')) as ZCMapLayout);

const { load, FakeNode, cc } = loadViews();
const {
    ZCSlowFootprintFx,
    SLOW_FOOTPRINT_LIFE_SECONDS,
    SLOW_FOOTPRINT_INTERVAL_SECONDS,
    SLOW_FOOTPRINT_RADIUS,
    SLOW_FOOTPRINT_LATERAL_PX,
    SLOW_FOOTPRINT_TRAIL_PX,
    SLOW_FOOTPRINT_STEP_PX,
    SLOW_FOOTPRINT_MAX_ALPHA,
    SLOW_FOOTPRINT_ALPHA_STEPS,
    SLOW_FOOTPRINT_RGB,
    zcSlowFootprintAge,
    zcSlowFootprintAlpha,
    zcSlowFootprintRadius,
    zcSlowFootprintAlphaStep,
} = load('./ZCSlowFootprintFx');

/** 0.34s 的寿命 + 0.11s 的间隔 ⇒ 同屏最多三枚（一串）。 */
function makeScene() {
    const mapLayer = new FakeNode('MapLayer');
    const board = new FakeNode('Board');
    board.setParent(mapLayer);
    const fx = new ZCSlowFootprintFx({ mapLayer, board });
    return { mapLayer, board, fx };
}

const circlesOf = (graphics: any) => graphics.commands.filter((command: any) => command.kind === 'circle');
const fillsOf = (graphics: any) => graphics.commands.filter((command: any) => command.kind === 'fill');

test('矩形口径：左右脚 + 半径膨胀后仍在 20 宽内，足迹串掐在 30 长', () => {
    //  横向：两侧各偏 6，圆点最大半径 2.6 × 1.35 = 3.51 ⇒ 12 + 7.02 = 19.02 ≤ 20。
    const widest = SLOW_FOOTPRINT_LATERAL_PX * 2 + zcSlowFootprintRadius(1) * 2;
    assert.ok(widest <= 20, `最宽 ${widest.toFixed(2)}px 必须落在「20px 宽」以内`);
    assert.equal(SLOW_FOOTPRINT_TRAIL_PX, 30, '「30px 长」是硬口径');
    //  寿命 × 间隔 ⇒ 至少 2 枚才算「一串」（1 枚读作「脚下闪了一下」）。
    assert.ok(SLOW_FOOTPRINT_LIFE_SECONDS / SLOW_FOOTPRINT_INTERVAL_SECONDS >= 2);
});

test('纯函数：进度 / 不透明度 / 半径 / 分档都在 0~1 内收口', () => {
    assert.equal(zcSlowFootprintAge(10, 10), 0);
    assert.ok(Math.abs(zcSlowFootprintAge(10, 10 + SLOW_FOOTPRINT_LIFE_SECONDS) - 1) < 1e-9,
        '寿命末点算 1（0.34/0.34 的浮点残差不算数）');
    assert.equal(zcSlowFootprintAge(10, 100), 1, '过期了就是 1，别继续淡成负透明度');
    assert.equal(zcSlowFootprintAge(10, 0), 0, '时间倒流按刚落下算，不外抛');
    assert.equal(zcSlowFootprintAge(Number.NaN, 1), 1);

    assert.equal(zcSlowFootprintAlpha(0), SLOW_FOOTPRINT_MAX_ALPHA);
    assert.equal(zcSlowFootprintAlpha(1), 0);
    assert.ok(zcSlowFootprintAlpha(0.5) < zcSlowFootprintAlpha(0.2), '越老越淡');
    assert.equal(zcSlowFootprintAlpha(Number.NaN), 0);

    assert.equal(zcSlowFootprintRadius(0), SLOW_FOOTPRINT_RADIUS);
    assert.ok(zcSlowFootprintRadius(1) > SLOW_FOOTPRINT_RADIUS, '随年龄轻微膨胀');

    assert.equal(zcSlowFootprintAlphaStep(0), SLOW_FOOTPRINT_ALPHA_STEPS - 1, '刚落下在最实那档');
    assert.equal(zcSlowFootprintAlphaStep(1), 0, '该收掉的那档是最淡');
    assert.equal(SLOW_FOOTPRINT_RGB.length, 3);
    assert.ok(SLOW_FOOTPRINT_RGB[2] > SLOW_FOOTPRINT_RGB[0], '要偏蓝，不能偏红');
});

test('★减速 + 在走才落脚印：左右交替，圆点贴在脚点两侧', () => {
    const { mapLayer, fx } = makeScene();
    const dt = 1 / 60;
    let x = 0;
    // 第一帧只是记账（上一帧位置未知，落不了脚印）。
    fx.track(1, x, 0, true, 0);
    fx.advance(0);
    assert.equal(mapLayer.getChildByName('SlowFootprints'), null, '还没有脚印就不许建节点');

    const seen = new Set<number>();
    for (let frame = 1; frame <= 40; frame += 1) {
        x = frame * 1; // 60px/s 的慢速步兵
        fx.track(1, x, 0, true, frame * dt);
        fx.advance(frame * dt);
    }
    const node = mapLayer.getChildByName('SlowFootprints');
    assert.ok(node, '走起来之后必须建出画布');
    const graphics = node.getComponent(cc.Graphics);
    const circles = circlesOf(graphics);
    assert.ok(circles.length > 0, '★减速 + 移动 ⇒ 必须画脚印');
    //  沿 +x 走 ⇒ 法线是 +y ⇒ 圆点只在 y = ±6 两条线上（左右脚）。
    for (const circle of circles) {
        assert.ok(Math.abs(Math.abs(circle.y) - SLOW_FOOTPRINT_LATERAL_PX) < 1e-6, `脚的横向偏移固定 ${SLOW_FOOTPRINT_LATERAL_PX}`);
        seen.add(Math.sign(circle.y));
        assert.ok(circle.radius >= SLOW_FOOTPRINT_RADIUS && circle.radius <= SLOW_FOOTPRINT_RADIUS * 1.35 + 1e-6);
        assert.ok(Math.abs(circle.x - x) <= SLOW_FOOTPRINT_TRAIL_PX + 1e-6, '脚印不许跑到 30px 之外');
    }
    assert.deepEqual([...seen].sort(), [-1, 1], '★左右脚交替，不是一条直线');
    //  分档填充：一档一次 fill，档数不超过设定值。
    assert.ok(fillsOf(graphics).length >= 1 && fillsOf(graphics).length <= SLOW_FOOTPRINT_ALPHA_STEPS);
    //  层序：插在棋盘之后、角色之下。
    assert.equal(node.getSiblingIndex(), 1, '慢脚印压在地块之上、角色之下');
});

test('不减速 / 原地站着 / 死亡都不落脚印', () => {
    const { mapLayer, fx } = makeScene();
    for (let frame = 0; frame <= 30; frame += 1) {
        // 在走但没被减速
        fx.track(1, frame * 2, 0, false, frame / 60);
        fx.advance(frame / 60);
    }
    assert.equal(mapLayer.getChildByName('SlowFootprints'), null, '没减速就一个节点都不该多');

    // 减速但原地不动（坐标一动不动）。位置接着上一段走，别造一次 30px 的瞬移。
    const resting = 30 * 2;
    for (let frame = 31; frame <= 61; frame += 1) {
        fx.track(1, resting, 0, true, frame / 60);
        fx.advance(frame / 60);
    }
    assert.equal(mapLayer.getChildByName('SlowFootprints'), null, '原地不动不该踩脚印');
});

test('★慢速兵也要落脚印：移速 20px/s 的兵每帧只挪 0.33px，不能按单帧位移判', () => {
    const { mapLayer, fx } = makeScene();
    //  真实移速量级：卡表 unitMoveSpeed 20~32，减速后 14~25 ⇒ 60fps 下每帧 0.23~0.42px。
    const perFrame = 20 / 60 * 0.7;
    assert.ok(perFrame < 0.35, '前提：每帧位移小于「半像素」量级');
    assert.ok(SLOW_FOOTPRINT_STEP_PX <= 0.6, '累计阈值必须小于 1px，否则慢兵攒不出脚印');
    let x = 0;
    fx.track(1, x, 0, true, 0);
    for (let frame = 1; frame <= 120; frame += 1) {
        x += perFrame;
        fx.track(1, x, 0, true, frame / 60);
        fx.advance(frame / 60);
    }
    const node = mapLayer.getChildByName('SlowFootprints');
    assert.ok(node, '★减速慢兵走两秒必须留下脚印（单帧位移判据会在这里全军覆没）');
    assert.ok(circlesOf(node.getComponent(cc.Graphics)).length > 0);
});

test('足迹会淡出：停下后一整段寿命过去，画布清空', () => {
    const { mapLayer, fx } = makeScene();
    let x = 0;
    fx.track(1, x, 0, true, 0);
    for (let frame = 1; frame <= 20; frame += 1) {
        x += 1;
        fx.track(1, x, 0, true, frame / 60);
        fx.advance(frame / 60);
    }
    const graphics = mapLayer.getChildByName('SlowFootprints').getComponent(cc.Graphics);
    assert.ok(circlesOf(graphics).length > 0);
    // 到生命末段仍有残留（淡出中），不是「一走完就整片消失」。
    assert.ok(SLOW_FOOTPRINT_LIFE_SECONDS > 0.2);
    // 停下之后逐帧推进一整段寿命（原地不动 ⇒ 不会再落新脚印）：全部收掉。
    for (let frame = 21; frame <= 21 + 30; frame += 1) {
        fx.track(1, x, 0, true, frame / 60);
        fx.advance(frame / 60);
    }
    assert.equal(circlesOf(graphics).length, 0, '★寿命到了必须清干净');
    assert.equal(graphics.commands.length, 0);
});

test('快兵不拖长尾巴：超出 30px 的老脚印当帧掐掉', () => {
    const { mapLayer, fx } = makeScene();
    let x = 0;
    fx.track(1, x, 0, true, 0);
    for (let frame = 1; frame <= 12; frame += 1) {
        x += 40; // 2400px/s：0.11s 就能跑出 4 格
        fx.track(1, x, 0, true, frame / 60);
        fx.advance(frame / 60);
    }
    const graphics = mapLayer.getChildByName('SlowFootprints').getComponent(cc.Graphics);
    const circles = circlesOf(graphics);
    for (const circle of circles) {
        assert.ok(Math.abs(circle.x - x) <= SLOW_FOOTPRINT_TRAIL_PX + 1e-6,
            `离脚 ${Math.abs(circle.x - x).toFixed(1)}px 超过 30px 就该掐掉`);
    }
});

test('换局 clear 与退出 destroy', () => {
    const { mapLayer, fx } = makeScene();
    let x = 0;
    fx.track(1, x, 0, true, 0);
    for (let frame = 1; frame <= 15; frame += 1) {
        x += 1;
        fx.track(1, x, 0, true, frame / 60);
        fx.advance(frame / 60);
    }
    fx.clear();
    const graphics = mapLayer.getChildByName('SlowFootprints').getComponent(cc.Graphics);
    assert.equal(circlesOf(graphics).length, 0, 'clear 必须把上一局的足迹清干净');

    fx.track(2, 0, 0, true, 10);
    fx.track(2, 1, 0, true, 10.12);
    fx.track(2, 2, 0, true, 10.24);
    fx.advance(10.24);
    assert.ok(circlesOf(graphics).length > 0, '新一局还能继续画');
    fx.destroy();
    assert.equal(mapLayer.getChildByName('SlowFootprints'), null, 'destroy 后节点不许留在 mapLayer 上');
});

/** 一条最小可用单位（id 必须是真卡号，快照解码要拿它查 unit 定义）。 */
function makeUnit(id: number, owner: 'player' | 'enemy', sourceHexId: number): ZCUnitState {
    return {
        id, owner, unitId: '68001', cardId: '68001', tier: 1, sourceHexId,
        targetHexId: null, progress: 0, hp: 500, maxHp: 500, battleState: 'target', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 99, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0, marchAngle: null,
        freeX: ZC_HEX_CONFIG[sourceHexId].x, freeY: ZC_HEX_CONFIG[sourceHexId].y,
        completedAttackCount: 0,
    };
}

test('★渲染帧只把「移速净值为负」的单位放进 slowedUnitIds', () => {
    const config = captureZCMatchConfig();
    const snapshot: ZCSnapshot = ZCGameModel.createInitialState(() => 0.1, config);
    snapshot.units = [makeUnit(1, 'player', ZC_PLAYER_HOME_ID), makeUnit(2, 'enemy', ZC_ENEMY_HOME_ID)];
    snapshot.nextUnitId = 3;
    //  走既有约定：`__slow:<ratio>__` 是「动态移速状态」，模型恢复时会自动注册定义。
    snapshot.statusEffects = {
        nextUid: 2,
        units: [{
            unitId: '1',
            instances: [{ uid: 1, defId: '__slow:0.3__', stacks: 1, remainingSeconds: 30, appliedAt: 0 }],
        }],
    };
    const model = new ZCGameModel(snapshot, () => 0.1, config);
    const frame = model.createRenderFrame();
    assert.ok(frame.slowedUnitIds);
    assert.equal(frame.slowedUnitIds!.has(1), true, '★被减速的单位要在集合里');
    assert.equal(frame.slowedUnitIds!.has(2), false, '没减速的不许混进来');
    //  同一逻辑拍的显示帧复用同一个 Set（60Hz 显示帧不重复扫状态）。
    assert.equal(model.createRenderFrame().slowedUnitIds, frame.slowedUnitIds);
});

test('渲染世界接线：减速集合 → 脚印，且每帧推进一次', () => {
    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    assert.match(world, /this\.slowFootprints\.track\(\s*unit\.id, presentation\.x, presentation\.y,/,
        '脚印必须用插值后的 presentation 坐标（否则和脚错开半格）');
    assert.match(world, /frame\.slowedUnitIds/, '减速判据必须来自模型帧，不许视图自己推速度');
    assert.equal((world.match(/this\.slowFootprints\.advance\(/g) ?? []).length, 1,
        'advance 每帧只调一次（多调会重复掐尾）');
    assert.match(world, /this\.slowFootprints\.destroy\(\)/, '退出对局要一并销毁画布');
});
