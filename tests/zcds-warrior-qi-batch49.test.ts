import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { configureZCMap, ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import type { ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import type { ZCSkillRuntimeDefinition } from '../assets/script/app/zcds/model/ZCSkillRuntime';
import { ZCSkillTriggerSystem } from '../assets/script/app/zcds/model/systems/ZCSkillTriggerSystem';
import {
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_EFFECT_PATHS,
    zcEffectAnchorOf,
    zcEffectFlightOf,
    zcEffectLayerOfPath,
    zcEffectNodeScaleOf,
    zcEffectPathsForBehavior,
    zcWarmupEffectPaths,
} from '../assets/script/app/zcds/model/ZCEffectCatalog';
import {
    ZC_DASH_EFFECT_LIFT_PX, ZC_DASH_EFFECT_PREFAB_PATH, ZC_DASH_EFFECT_SECONDS,
    ZC_DASH_EFFECT_TOTAL_SECONDS, ZC_DASH_GUARD_PREFAB_PATH,
} from '../assets/script/app/zcds/model/ZCDashFx';
import {
    ZC_WARRIOR_QI_FRAME_COUNT, ZC_WARRIOR_QI_HEAD_FRAMES, ZC_WARRIOR_QI_HOLD_INDEX,
    zcIsWarriorQiPrefabPath, zcWarriorQiFrame, zcWarriorQiHeadSeconds,
    zcWarriorQiTailSeconds, zcWarriorQiTotalSeconds,
} from '../assets/script/app/zcds/model/ZCWarriorQiFx';
import { assetPath } from './helpers/asset-paths';
import { readSource } from './helpers/source-text';

/**
 * 第 49 批 · 冲锋三卡统一换【战士通用剑气】（2026-11-25）／序列帧改版（2026-12-03）。
 *
 * 用户口径原文（改版）：
 *   「菇八戒的【战士通用剑气】技能没有播放后续的序列帧动画，只有飞行中的第 1-24 动画阶段。
 *     生成 1_23~1_24 / 持续飞行 1_24 定格 / 接触目标或达到极限距离 1_24~1_34。」
 *
 * 涉及的三条技能（都在冲锋车道上）：
 *   · 菇八戒 68012「菌盾冲锋」101204 —— `charge_shield`，朝目标方向定长 1 格；
 *   · 南瓜战神 68023「冲锋」102303 —— `legacy_dash`，朝最近敌人冲 3 格；
 *   · 爆锤莲王 68027「尖刺冲锋」102703 —— `legacy_dash`，朝面朝方向冲 2 格。
 *
 * 🔴 四个「照直觉写就会静默错」的点：
 *   ① 这是**子弹**不是贴图：必须在目录里登记 `flight`，否则剑气「凭空出现在半路」。
 *   ② 朝向偏移是 **180°**：素材是 C 形月牙、凸面朝 −X，漏了就是「剑气横着飞」。
 *   ③ 三段式的**飞行段时长**由事件的 `flightSeconds` 给，事件总寿命 = 飞行 + 命中尾段。
 *      两个数混成一个，位置插值会被尾段拖慢（飞 0.7s 才到落点）。
 *   ④ 帧是**散图**不是图集：`.pac` 的 `removeImageInBundle` 会把原图移出 bundle，
 *      运行时扫目录一张都拿不到 —— 症状是剑气整段不出现、零报错。
 */

const SET_DIR = 'units/projectiles/战士通用剑气';
const PREFAB_NAME = '战士通用剑气';
/** 三段帧：1_23 起、1_24 定格、1_34 收尾。*/
const FRAMES = Array.from({ length: 12 }, (_, index) => `070-1-Skill_1_${23 + index}.png`);
const HOLD_FRAME = '070-1-Skill_1_24.png';
/** 并集框 1379×580 × 0.322（= 1_24 内容 382 宽 → 屏上 123）。*/
const CANVAS_W = 444;
const CANVAS_H = 187;
/** 1_24 内容中心在画布内偏右 151 px ⇒ 根节点左移同样距离，剑光中心对准弹体。*/
const PREFAB_POS_X = -151.2;

const PREFAB_FILE = assetPath(`${SET_DIR}/${PREFAB_NAME}.prefab`);
const HOLD_FRAME_FILE = assetPath(`${SET_DIR}/${HOLD_FRAME}`);
const HOLD_FRAME_META = `${HOLD_FRAME_FILE}.meta`;
const ROOT = process.cwd();

interface IPrefabNode {
    __type__: string;
    _name?: string;
    _children?: Array<{ __id__: number }>;
    _components?: Array<{ __id__: number }>;
    _lscale?: { x: number; y: number };
    _lpos?: { x: number; y: number };
}
interface IPrefabItem { __type__: string; [key: string]: unknown }

const rawPrefab = JSON.parse(readFileSync(PREFAB_FILE, 'utf8')) as IPrefabItem[];
const nodes = rawPrefab.filter((item) => item.__type__ === 'cc.Node') as unknown as IPrefabNode[];
const findOne = (type: string): IPrefabItem => {
    const hit = rawPrefab.find((item) => item.__type__ === type);
    assert.ok(hit, `预制体里没有 ${type}`);
    return hit!;
};

// ────────────────────────────────────────────── 一、预制体（序列帧壳）

test('战士通用剑气 prefab：单节点壳，没有 cc.Animation（三段由视图按事件秒数换帧）', () => {
    //  与 `急冻瓜_冰山陨落` 同构：根 Node 自己承载 UITransform / Sprite。
    //  🔴 不能再挂 `cc.Animation`：飞行段多长由逻辑层的事件时长决定，clip 表达不了
    //  （挂了就会自己从 1_23 播到 1_34，飞行定格帧根本停不住）。
    assert.equal(nodes.length, 1, '单节点壳：根 Node + UITransform + Sprite');
    assert.equal(nodes[0]._name, PREFAB_NAME);
    assert.deepEqual(nodes[0]._children, []);
    assert.equal(rawPrefab.some((item) => item.__type__ === 'cc.Animation'), false,
        '有 Animation 就会自己播完整段，飞行定格帧停不住');
    assert.equal(nodes[0]._lscale!.x, 1, '贴图就是屏上尺寸（生成脚本已按 0.322 缩过）');
    assert.equal(nodes[0]._lscale!.y, 1);
    assert.equal(nodes[0]._lpos!.y, 0, '不许带纵向摆位（会被转角转成侧移）');

    const transform = findOne('cc.UITransform');
    assert.deepEqual(transform._contentSize, { __type__: 'cc.Size', width: CANVAS_W, height: CANVAS_H });
    assert.deepEqual(transform._anchorPoint, { __type__: 'cc.Vec2', x: 0.5, y: 0.5 });
});

test('根节点横向补偿：让 1_24 的剑光中心对准弹体（画布比剑光宽得多）', () => {
    //  并集框把 12 帧的斩击轨迹都包进来了，1_24 的内容中心落在画布右侧 151 px。
    //  不补偿就是「剑气跑在弹体前面 151px」，而且命中段还会再往前扫 —— 看着像另一颗子弹。
    assert.ok(Math.abs(nodes[0]._lpos!.x - PREFAB_POS_X) < 0.05,
        `根节点 _lpos.x 应为 ${PREFAB_POS_X}，实际 ${nodes[0]._lpos!.x}`);
});

test('占位帧就是 skill_1_24：Sprite 指向它，且按整帧对齐', () => {
    //  🔴 `_sizeMode = 0 (CUSTOM)` + `_isTrimmedMode = false`：取整帧画布、不裁剪。
    //  帧已经在生成脚本里按**统一并集框**裁过空白，这里「不裁剪」只是锁住「按画布 1:1 贴」。
    const sprite = findOne('cc.Sprite');
    const frameMeta = JSON.parse(readFileSync(HOLD_FRAME_META, 'utf8')) as {
        uuid: string;
        subMetas: Record<string, { uuid: string; displayName: string }>;
    };
    assert.equal(frameMeta.subMetas.f9941.displayName, '070-1-Skill_1_24');
    assert.deepEqual(sprite._spriteFrame, {
        __uuid__: `${frameMeta.uuid}@f9941`,
        __expectedType__: 'cc.SpriteFrame',
    });
    assert.equal(sprite._sizeMode, 0);
    assert.equal(sprite._isTrimmedMode, false);
    //  壳 prefab 的 `_color` 是默认白（与冰山同一份结构），不烘染色：颜色就是美术原样。
    assert.deepEqual(sprite._color, { __type__: 'cc.Color', r: 255, g: 255, b: 255, a: 255 });
});

test('12 张帧都在、都是 444×187，且目录里没有 .pac / anim（散图口径）', () => {
    for (const name of FRAMES) {
        const file = assetPath(`${SET_DIR}/${name}`);
        assert.ok(existsSync(file), `缺帧 ${name} ⇒ 命中段会提前收`);
        assert.ok(existsSync(`${file}.meta`), `缺 ${name}.meta ⇒ 帧不进 bundle`);
        const png = readFileSync(file);
        assert.equal(png.readUInt32BE(16), CANVAS_W, `${name} PNG 宽`);
        assert.equal(png.readUInt32BE(20), CANVAS_H, `${name} PNG 高`);
    }
    //  🔴 `.pac` 的 `removeImageInBundle` 会把原图移出 bundle，`loadDir` 一张都拿不到。
    const setRoot = join(ROOT, 'assets/bundles/battle', SET_DIR);
    assert.equal(existsSync(join(setRoot, 'atlas')), false, '图集目录必须清掉（散图 + 扫目录口径）');
    assert.equal(existsSync(join(setRoot, 'anim')), false, '单帧 clip 已无用，留在包里只会误导');
});

// ────────────────────────────────────────────── 二、时间轴（三段）

test('时间轴：生成 1_23→1_24 / 飞行定格 1_24 / 命中 1_24→1_34', () => {
    const count = ZC_WARRIOR_QI_FRAME_COUNT;
    const flight = ZC_DASH_EFFECT_SECONDS;
    const head = zcWarriorQiHeadSeconds();
    const tail = zcWarriorQiTailSeconds();

    assert.equal(count, 12, '1_23 … 1_34');
    assert.equal(ZC_WARRIOR_QI_HEAD_FRAMES, 2, '生成段就是 1_23、1_24 两张');
    assert.equal(ZC_WARRIOR_QI_HOLD_INDEX, 1, '定格帧下标 = 1_24');
    assert.ok(Math.abs(head - 2 / 24) < 1e-9);
    assert.ok(Math.abs(tail - 11 / 24) < 1e-9, '1_24 … 1_34 共 11 张，每张停 1 帧');

    //  生成段：第 0 帧起，不越过定格帧。
    assert.deepEqual(zcWarriorQiFrame(count, 0, flight), { index: 0, visible: true });
    assert.deepEqual(zcWarriorQiFrame(count, 0.05, flight), { index: 1, visible: true });
    //  飞行段：整段钉在 1_24。
    assert.deepEqual(zcWarriorQiFrame(count, head, flight), { index: 1, visible: true });
    assert.deepEqual(zcWarriorQiFrame(count, flight - 1e-6, flight), { index: 1, visible: true });
    //  命中段：从 1_24 接着往后走。
    assert.deepEqual(zcWarriorQiFrame(count, flight, flight), { index: 1, visible: true });
    assert.deepEqual(zcWarriorQiFrame(count, flight + 1 / 24, flight), { index: 2, visible: true });
    assert.deepEqual(zcWarriorQiFrame(count, flight + tail - 1e-6, flight), { index: 11, visible: true });
    //  播完：藏起来（事件到点回池，不会留在末帧）。
    assert.deepEqual(zcWarriorQiFrame(count, flight + tail, flight), { index: 11, visible: false });
});

test('时间轴：飞行段被配表调短时，生成段压进飞行内、绝不提前进命中段', () => {
    const count = ZC_WARRIOR_QI_FRAME_COUNT;
    //  飞行只有 0.02s（比生成段 0.0833s 还短）：0.01s 仍在生成段，0.03s 已经在命中段之前
    //  必须落在 1_24（而不是 1_25）。
    assert.deepEqual(zcWarriorQiFrame(count, 0.01, 0.02), { index: 0, visible: true });
    assert.deepEqual(zcWarriorQiFrame(count, 0.02, 0.02), { index: 1, visible: true });
    //  非法飞行时长按 0 处理：整段退化成「立刻命中」，不会除以 0（起点就是 1_24）。
    assert.deepEqual(zcWarriorQiFrame(count, 0, 0), { index: 1, visible: true });
});

test('事件寿命 = 飞行段 + 命中尾段，两个数各自独立', () => {
    assert.ok(Math.abs(ZC_DASH_EFFECT_SECONDS - 0.3) < 1e-9, '飞行段仍是 0.3s');
    assert.ok(Math.abs(ZC_DASH_EFFECT_TOTAL_SECONDS - (0.3 + 11 / 24)) < 1e-9,
        '总寿命少了尾段就是「永远停在 1_24」——正是这次报障的症状');
    assert.ok(Math.abs(zcWarriorQiTotalSeconds(0.3) - ZC_DASH_EFFECT_TOTAL_SECONDS) < 1e-9);
    assert.equal(zcIsWarriorQiPrefabPath(ZC_EFFECT_PATHS.warriorQi), true);
    assert.equal(zcIsWarriorQiPrefabPath(ZC_EFFECT_PATHS.dashGuard), false);
});

// ────────────────────────────────────────────── 三、目录：冲锋车道改播剑气

test('两条冲锋车道都换成剑气，护盾那条不动', () => {
    assert.equal(ZC_DASH_EFFECT_PREFAB_PATH, ZC_EFFECT_PATHS.warriorQi, '冲锋出口只能有一个真源');
    for (const key of [ZC_EFFECT_BEHAVIOR_KEYS.chargeShield, ZC_EFFECT_BEHAVIOR_KEYS.legacyDash]) {
        assert.deepEqual(zcEffectPathsForBehavior(key),
            [ZC_EFFECT_PATHS.warriorQi, ZC_EFFECT_PATHS.dashGuard], key);
    }
    //  预热清单：剑气进、旧残影出（旧图只剩配表 30191 按字面量取，那条路不预热）。
    const warmup = zcWarmupEffectPaths();
    assert.ok(warmup.includes(ZC_EFFECT_PATHS.warriorQi), '不进预热就是「照常结算、屏幕上不播」');
    assert.equal(warmup.includes(ZC_EFFECT_PATHS.chargeDash), false,
        'warriorQi 已经换掉残影，旧图不该再占首包');
    assert.ok(warmup.includes(ZC_DASH_GUARD_PREFAB_PATH));
});

test('目录登记：flight（而非 facingDegrees）+ 180° 朝向 + 置顶 + 不叠 nodeScale', () => {
    const path = ZC_EFFECT_PATHS.warriorQi;
    assert.deepEqual(zcEffectFlightOf(path), {
        speed: 420,
        minSeconds: 0.14,
        maxSeconds: 0.6,
        //  美术凸面朝 −X ⇒ 转角 = 弹道方向 + 180。
        facingOffsetDegrees: 180,
    }, '不登记 flight 就只是「贴锚点播一次」，剑气不会飞');
    assert.equal(zcEffectLayerOfPath(path), 'top', '剑气要从角色身前掠过，压地面层会被挡住');
    assert.equal(zcEffectNodeScaleOf(path), 1, '尺寸烘焙在贴图里（444×187），目录再乘就是两处真源');
    //  🔴 飞行分支在锚点逻辑之前就 return，`anchor` 对这条不生效 —— 必须保持默认 `caster`。
    assert.equal(zcEffectAnchorOf(path), 'caster');
});

test('旧残影的目录口径保留（配表 30191「轻骑兵普攻」仍按字面量取它）', () => {
    //  它已经不在任何行为组里，但 `pvpSkill 30191` 的 `effectPrefabPath` 就是这条字符串，
    //  视图按路径查目录 ⇒ 删了这格，那条普攻会退回「1 倍、贴施法者」的兜底口径。
    assert.equal(zcEffectNodeScaleOf(ZC_EFFECT_PATHS.chargeDash), 0.4);
    assert.equal(zcEffectAnchorOf(ZC_EFFECT_PATHS.chargeDash), 'midpoint');
    assert.equal(zcEffectFlightOf(ZC_EFFECT_PATHS.chargeDash), null, '旧图不飞，保持残影口径');
});

// ────────────────────────────────────────────── 四、全链路：技能真的推出剑气事件

const TABLE_NAMES = [
    'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
    'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
    'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
    'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpSkillPlan',
];

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function prepare(): void {
    loadPvpTables(Object.fromEntries(TABLE_NAMES.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables);
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/normal.json'), 'utf8')));
    captureZCMatchConfig();
}

function makeUnit(id: number, owner: ZCOwner, x: number, y: number, unitId: string): ZCUnitState {
    return {
        id, owner, unitId, cardId: String(id), tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0,
        hp: 1000, maxHp: 1000, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: y, completedAttackCount: 0,
    };
}

function makeState(units: ZCUnitState[]): ZCSnapshot {
    return {
        version: 4, elapsedSeconds: 0, durationSeconds: 300,
        playerGold: 0, enemyGold: 0, artifactReadyUses: 0, artifactCharge: 0,
        artifactCooldown: 0, enemyFrozenSeconds: 0, status: 'running', resultReason: '',
        hexes: [], units, nextUnitId: units.length + 1,
        incomeClock: 0, aiClock: 0, towerClock: 0, spawnClocks: {},
        drawCursor: { player: 0, enemy: 0 },
        allRandomNonGoldDraws: { player: 0, enemy: 0 },
        builtTypeCounts: { player: {}, enemy: {} },
        combatEvents: [], projectiles: [], nextCombatEventId: 1, groundZones: [],
        statusEffects: { nextUid: 1, units: [] },
    } as unknown as ZCSnapshot;
}

test('菌盾冲锋 101204：冲出去那一刻推的是剑气事件（两端坐标 + 飞行段 + 总寿命）', () => {
    prepare();
    const params = {
        chargeCooldown: 12, chargeDamageRate: 1.2, chargeCells: 1,
        chargeHitRadius: 40, chargeShieldRatio: 0.15, chargeShieldSeconds: 3,
    };
    const caster = makeUnit(1, ZCOwner.Player, 0, 0, '68012');
    const state = makeState([caster]);
    const runtime = {
        skillChainId: 101204, behaviorKey: 'charge_shield',
        trigger: 'none', stateMode: 1, parameters: { ...params },
    } as unknown as ZCSkillRuntimeDefinition;
    const registered = new Map<string, Record<string, unknown>>();
    const landed: Array<{ x: number; y: number }> = [];
    const context = {
        statusSystem: {
            statModsOf: () => ({}),
            exportSnapshot: () => ({ nextUid: 1, units: [] }),
            hasDef: (id: string) => registered.has(id),
            register: (definition: Record<string, unknown>) => { registered.set(String(definition.id), definition); },
            apply: () => ({ applied: true }),
        },
        distanceScale: 0.3,
        runtimeOf: (unit: ZCUnitState) => (unit.id === caster.id ? runtime : undefined),
        fireBurst: () => undefined,
        cast: () => false,
        //  射程闸门：`charge_shield` 到点还要「有敌人进普攻射程」才冲（2026-11-27 用户报障），
        //  这条用例钉的是「冲出去那一刻推哪张图」，所以要让闸门放行。
        inAttackRange: () => true,
        hexIdAt: () => 1,
        blinkTo: (_unit: ZCUnitState, x: number, y: number) => { landed.push({ x, y }); },
        currentTarget: () => ({ x: 100, y: 0 }),
    } as unknown as Parameters<typeof ZCSkillTriggerSystem.tick>[2];

    state.elapsedSeconds = 0;
    ZCSkillTriggerSystem.tick(state, 0.05, context);
    state.elapsedSeconds = 12;
    ZCSkillTriggerSystem.tick(state, 0.05, context);

    const fx = state.combatEvents.filter((event) => event.effectPrefabPath === ZC_EFFECT_PATHS.warriorQi);
    assert.equal(fx.length, 1, '冲锋必须推一条剑气事件（旧口径推的是 chargeDash）');
    assert.equal(state.combatEvents.some((event) => event.effectPrefabPath === ZC_EFFECT_PATHS.chargeDash),
        false, '残影不该再出现在任何一条事件里');
    assert.equal(fx[0].fromX, 0, 'from = 起冲点');
    assert.ok(Math.abs(fx[0].toX - 42 * 0.3) < 1e-9, `to = 落点（1 格 = 42×0.3 = 12.6），实际 ${fx[0].toX}`);
    assert.ok(Math.abs(Number(fx[0].durationSeconds) - ZC_DASH_EFFECT_TOTAL_SECONDS) < 1e-9,
        '寿命必须含命中尾段，否则序列帧播到 1_24 就被摘掉');
    assert.ok(Math.abs(Number(fx[0].flightSeconds) - ZC_DASH_EFFECT_SECONDS) < 1e-9,
        '飞行段单独给，位置插值不能走总寿命');
    assert.equal(fx[0].damage, 0, '纯表现：伤害由 castChargeDash 结算');
    assert.equal(fx[0].visualLiftPx, ZC_DASH_EFFECT_LIFT_PX, '剑气要抬到腰线，不能一半插进地面');
    assert.equal(landed.length, 1, '人照样冲过去（换的只是表现）');
});

test('视图：飞行分支读 `flightSeconds`，换帧按事件秒数（源码守卫）', () => {
    const view = readSource('assets/script/app/zcds/view/ZCCombatEffectView.ts');
    assert.ok(view.includes('mapToViewY(headY) + (event.visualLiftPx ?? 0)'),
        '飞行分支没读事件级抬升 ⇒ 141px 高的剑气会有一半在地面以下');
    assert.ok(view.includes('const flightSeconds = event.flightSeconds ?? event.durationSeconds;'),
        '位置插值必须走飞行段；用总寿命会拖成 0.7s 才到落点');
    assert.ok(view.includes('zcIsWarriorQiPrefabPath(event.effectPrefabPath)'),
        '换帧判据要用路径（可选字段会半路丢）');
    assert.ok(view.includes('this.applyWarriorQiFrames(event, now)'), '换帧没接进 render ⇒ 永远定格首帧');
});

// ────────────────────────────────────────────── 五、生成脚本（改尺寸/换帧的唯一入口）

test('生成脚本仍是唯一入口：帧范围、并集框与缩放写在脚本里', () => {
    const source = readSource(join(ROOT, 'tools/fx/build_warrior_qi_fx.py'));
    assert.match(source, /FRAMES = \[f'070-1-Skill_1_\{i\}\.png' for i in range\(23, 35\)\]/,
        '三段帧 1_23 … 1_34 写死在脚本里');
    assert.match(source, /UNION_BOX = \(247, 62, 1626, 642\)/, '并集框来自 12 帧 alpha bbox 实测');
    assert.match(source, /CONTENT_SCALE = 123 \/ 382/, '缩放只改这一格（1_24 内容 382 → 屏上 123）');
    assert.match(source, /def drop_legacy/, '图集 / 单帧 clip 必须由脚本清理，不能留在 bundle 里');
});
