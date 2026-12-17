/**
 * 已建建筑外观图（`barracks-*` / `hq-base`）在对局里太大，要按基准系数缩。
 *
 * 判据钉三件事，缺一件就会退回「改一半格子」的静默偏差：
 *  1. 基准缩放 = prefab 的 `_lscale(0.9) × 0.8 × 0.85 = 0.612`，且**由代码写**（prefab 不是运行时真源）；
 *  2. 激活表现弹入 / 复位后仍落回基准（这里最容易漏 —— 旧代码激活结束会写回 1.0）；
 *  3. 选点阶段的主城与正式对局同缩放（那条路径不调 `applyActivationFx`）。
 *
 * 系数沿革：0.8（2026-10-14 首次缩短）→ 2026-11-11 用户「建筑又放大了，重新缩小回 85%」⇒ 再乘 0.85。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';
import {
    ZC_CARD_FADE_START_PROGRESS,
    ZC_CARD_REVEAL_SECONDS,
    ZC_CARD_START_SECONDS,
    ZC_HEX_ACTIVATION_SECONDS,
    ZC_HEX_BUILDING_SECONDS,
} from '../assets/script/app/zcds/model/ZCBattlePresentationQueue';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);

/** prefab 里 `ZCGameHex/BuildingIcon` 的 `_lscale`；改动它必须同步改代码里的 `BUILDING_ICON_SCALE`。 */
const PREFAB_BUILDING_SCALE = 0.9;
/** 2026-10-14 需求：在此基础上再乘 0.8。 */
const REQUESTED_FACTOR = 0.8;
/** 2026-11-11 需求：「建筑的大小又放大了，重新缩小回 85%」⇒ 再乘 0.85。 */
const SHRINK_BACK_FACTOR = 0.85;
const EXPECTED = PREFAB_BUILDING_SCALE * REQUESTED_FACTOR * SHRINK_BACK_FACTOR;
/**
 * 主城 / 金矿 / 兵营的类型倍率（`BUILDING_ICON_TYPE_SCALE`）。
 * 2026-12-04「基地的大小要和兵营大小一致」：hq 63 → ≈70px；
 * 2026-12-09「主城和金矿建筑改大 1.2 倍，兵营建筑统一再缩小成 0.9」：
 * hq 1.11 × 1.2 = 1.332、mine 1.1 × 1.2 = 1.32、barracks 整档 × 0.9。
 */
const HQ_TYPE_SCALE = 1.332;
const MINE_TYPE_SCALE = 1.32;
const BARRACKS_TYPE_SCALE = 0.9;
/** 兵营的静止缩放 = 基准 × 0.9（几十张 `barracks-<卡名>` 共用这一个乘数）。*/
const BARRACKS = EXPECTED * BARRACKS_TYPE_SCALE;
/** ⚠️ 必须带容差：`0.9 * 0.8 * 0.85` 在 IEEE754 下与字面量 `0.612` 差 1 ULP。 */
const EPS = 1e-9;
const near = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= EPS;

function stubHexView(load: (name: string) => any, cc: any, bar: () => any): any {
    const view = new (load('./ZCHexView').ZCHexView)();
    const sprite = () => ({ node: bar().node, enabled: true, spriteFrame: null, color: null });
    for (const key of ['tileSprite', 'buildingSprite', 'iconSprite', 'priceIcon']) view[key] = sprite();
    view.groundGlow = { ...sprite(), color: { r: 255, g: 255, b: 255, a: 180 }, customMaterial: null };
    for (const key of ['tileFrame', 'mineIconFrame', 'barracksIconFrame', 'mysteryFrame',
        'mineFrame', 'ruinsFrame', 'enemyDevelopFrame',
        'goldResourceFrame', 'mineResourceFrame', 'chestResourceFrame']) view[key] = { name: key };
    view.buildingLayer = bar().node;
    view.iconLabel = { node: bar().node, string: '', enabled: true, color: null };
    view.healthBar = bar();
    view.cooldownBar = bar();
    return view;
}

const DEVELOPED_BARRACKS = {
    id: 7, owner: 'player', state: 'developed', building: 'barracks', tier: 1,
    hp: 100, maxHp: 100, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
    developmentCost: 25, tileType: null, developmentResolved: true,
    neutralResourceId: null, cardId: null,
} as never;

function presentationOf(over: Record<string, unknown>): any {
    return {
        state: DEVELOPED_BARRACKS,
        canDevelop: false,
        playerGold: 999,
        cooldown: null,
        now: 0,
        ...over,
    };
}

test('建筑外观缩放：prefab 的 0.9 × 0.8 × 0.85 = 0.612，由代码写而不是只改 prefab', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const barracksFrame = { name: 'barracks-peashooter' };
    view.setBuildingFrameResolver(() => barracksFrame);

    view.render(presentationOf({}));
    const node = view.buildingSprite.node;
    assert.equal(view.buildingSprite.spriteFrame, barracksFrame, '判据前提：这格确实画了兵营外观');
    assert.ok(near(node.scale.x, BARRACKS), `常规渲染下兵营缩放必须是 ${BARRACKS}（基准 × 0.9），实际 ${node.scale.x}`);
    assert.equal(node.scale.y, node.scale.x, '两轴同值，等比不变形');
    assert.equal(node.scale.z, 1);
    // 反向判据：prefab 的 0.9 是**运行时无意义**的值（激活表现会覆写它），
    // 只改 prefab 会出现「0.9 / 0.612 混杂」，所以断言里必须落在 EXPECTED 而不是 0.9。
    assert.ok(!near(node.scale.x, PREFAB_BUILDING_SCALE), '不能停在 prefab 的 0.9');
});

test('建筑外观缩放：激活表现的生成动画按基准叠加、结束复位回基准（不是 1.0）', () => {
    const { load, cc, bar } = loadViews();
    const util = load('./ZCGameViewUtil');
    const view = stubHexView(load, cc, bar);
    view.setBuildingFrameResolver(() => ({ name: 'barracks-wallnut' }));
    const node = view.buildingSprite.node;
    const activation = { startedAt: 0, durationSeconds: ZC_HEX_ACTIVATION_SECONDS };

    // 激活时间轴（2026-10-15 row13 起两段并发）：**点击动画 = 脉冲 ∥ 缩没（0.7s，同起同收）**
    // → 卡牌段（前 62% 整格隐藏 → 后 38% 卡牌淡出时**建筑与淡出同拍由小变大**）。
    // 卡牌还在独占视线（还没开始淡出）时长建筑 ⇒ 整个生成动画被一张不透明的卡挡掉，等于没播。
    // ⚠️ 锚点必须用 `ZC_CARD_START_SECONDS`（卡牌起点 = 点击动画结束）—— `pushCardReveal` 推的就是
    // `now + ZC_CARD_START_SECONDS`，`hexActivationFx` 也按它切段。单拿 `ZC_HEX_PULSE_SECONDS`（= 同一个
    // 值也行）或领地侧的 `ZC_HEX_FLIP_SECONDS`（0.384，对局已不用它切段）去算会落到真实淡出窗
    // **之前**，「建筑必须显出来」那条必然假红。
    view.render(presentationOf({ activation, now: ZC_CARD_START_SECONDS + ZC_CARD_REVEAL_SECONDS * 0.5 }));
    assert.equal(node.active, false, '卡牌还没开始淡出之前，建筑不该出现');

    // 卡牌淡出段里的过冲峰值（建筑段起点 = 淡出起点，`POP_PEAK_AT` 处）：倍率 1.2 ⇒ 基准 × 1.2。
    const fadeStartSeconds = ZC_CARD_REVEAL_SECONDS * ZC_CARD_FADE_START_PROGRESS;
    view.render(presentationOf({
        activation,
        now: ZC_CARD_START_SECONDS + fadeStartSeconds + ZC_HEX_BUILDING_SECONDS * util.POP_PEAK_AT,
    }));
    assert.equal(node.active, true, '卡牌淡出段建筑必须显出来');
    const popped = node.scale.x;
    assert.ok(popped > BARRACKS, `生成动画的过冲段应大于基准缩放，实际 ${popped}`);
    assert.ok(popped <= BARRACKS * util.POP_PEAK_SCALE + 1e-9,
        `过冲倍率不超过 ${util.POP_PEAK_SCALE}，实际 ${popped / BARRACKS}`);

    // 激活结束后必须复位到基准值 —— 这条是旧代码的真缺陷（写回 1.0 ⇒ 建筑又变大一号）。
    view.render(presentationOf({ activation: { ...activation }, now: 9 }));
    assert.ok(near(node.scale.x, BARRACKS), `激活结束后建筑缩放要复位到 ${BARRACKS}，不能停在 1.0（实际 ${node.scale.x}）`);
    assert.equal(node.active, true, '复位后建筑必须回到可见态（池化复用不留隐藏态）');
});

test('建筑外观缩放：选点阶段的主城与正式对局同缩放', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.setBuildingFrameResolver(() => ({ name: 'hq-base' }));

    view.renderSpawnSelection({
        sectionOwner: 'player',
        // 基地邻格高亮（深蓝 #1D24C8）与建筑缩放无关，这里给 false 走普通路径。
        homeHighlight: false,
        blocked: false,
        selectedBy: 'player',
        confirmed: true,
        resourcePoint: false,
        resourceId: null,
    } as never);
    assert.ok(near(view.buildingSprite.node.scale.x, EXPECTED * HQ_TYPE_SCALE),
        `选点阶段走的是另一条路径，不设缩放就会停在 prefab 的 0.9；必须与正式对局同为基准 ×1.332`
        + `（实际 ${view.buildingSprite.node.scale.x}）`);
});

/**
 * 金矿的类型倍率（2026-11-11「金矿的建筑需要轻微放大成 110%」→ 2026-12-09 再 ×1.2 = 1.32）。
 * 只登记 `mine`，其余类型各走各的 —— 兵营是 0.9，不会被金矿的倍率带起来。
 */
test('金矿外观：在基准之上再乘 1.32，其余建筑类型不受影响', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const mineFrame = { name: 'mine-gold' };
    view.setBuildingFrameResolver(() => mineFrame);

    const mine = { ...(DEVELOPED_BARRACKS as any), building: 'mine' } as never;
    view.render(presentationOf({ state: mine }));
    assert.equal(view.buildingSprite.spriteFrame, mineFrame, '判据前提：这格确实画了金矿外观');
    const mineScale = view.buildingSprite.node.scale.x;
    assert.ok(near(mineScale, EXPECTED * MINE_TYPE_SCALE),
        `金矿应为基准 ×${MINE_TYPE_SCALE} = ${EXPECTED * MINE_TYPE_SCALE}，实际 ${mineScale}`);
    // 反向判据：金矿的倍率不能写进基准，也不能串到兵营上。
    assert.ok(!near(mineScale, EXPECTED), '金矿不能停在基准缩放');
    assert.ok(!near(mineScale, BARRACKS), '金矿不能落成兵营的 0.9 档');

    // 同一视图切成兵营（对象池复用）⇒ 倍率必须换成兵营那档 0.9。
    const barracks = { ...(DEVELOPED_BARRACKS as any), building: 'barracks' } as never;
    view.render(presentationOf({ state: barracks }));
    assert.ok(near(view.buildingSprite.node.scale.x, BARRACKS),
        `换回兵营必须落回${BARRACKS}（基准 × 0.9），实测 ${view.buildingSprite.node.scale.x}`);
});

test('金矿类型倍率不带到选点阶段（视图是池化复用的）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.setBuildingFrameResolver(() => ({ name: 'hq-base' }));

    // 先当金矿用过一次…
    view.render(presentationOf({ state: { ...(DEVELOPED_BARRACKS as any), building: 'mine' } as never }));
    assert.ok(near(view.buildingSprite.node.scale.x, EXPECTED * MINE_TYPE_SCALE), '前提：先落在金矿倍率上');

    // …同一节点被拿去当选点主城：必须按 hq 的类型倍率重取（金矿的 1.1 不许带过来）。
    view.renderSpawnSelection({
        sectionOwner: 'player',
        homeHighlight: false,
        blocked: false,
        selectedBy: 'player',
        confirmed: true,
        resourcePoint: false,
        resourceId: null,
    } as never);
    assert.ok(near(view.buildingSprite.node.scale.x, EXPECTED * HQ_TYPE_SCALE),
        `选点主城不能继承金矿的 1.32，只能是主城自己的 ×1.332（实际 ${view.buildingSprite.node.scale.x}）`);
});

/**
 * 2026-12-09 需求「主城和金矿建筑改大 1.2 倍，兵营建筑统一再缩小成 0.9，使得建筑大小比较统一」。
 *
 * 只钉表、不钉渲染：倍率表是唯一真源（`applyBuildingScale` 是唯一写入口），改表就同时改
 * 激活弹入 / 抖动 / 复位 / 选点四条路径；渲染侧的三条曲线/复位用例在下面各自钉着。
 */
test('类型倍率表：主城 1.332 / 金矿 1.32 / 兵营 0.9，塔与空地不登记', () => {
    const source = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    const block = source.slice(
        source.indexOf('const BUILDING_ICON_TYPE_SCALE'),
        source.indexOf('};', source.indexOf('const BUILDING_ICON_TYPE_SCALE')),
    );
    const rows = [...block.matchAll(/^\s{4}(\w+):\s*([\d.]+),?$/gm)]
        .map((m) => [m[1], Number(m[2])] as const);
    assert.deepEqual(rows.map((r) => r[0]), ['mine', 'hq', 'barracks'],
        `表里只许这三个类型，实际 ${JSON.stringify(rows.map((r) => r[0]))}`);
    const table = Object.fromEntries(rows);
    assert.ok(near(table.hq, 1.332), `主城 1.11 × 1.2 = 1.332，实际 ${table.hq}`);
    assert.ok(near(table.mine, 1.32), `金矿 1.1 × 1.2 = 1.32，实际 ${table.mine}`);
    assert.ok(near(table.barracks, 0.9), `兵营整档 0.9，实际 ${table.barracks}`);
    // 塔 / 空地不登记 ⇒ `?? 1` 兜底，不会被这次改口径带偏。
    assert.equal(table.tower, undefined);
    assert.equal(table.none, undefined);
});

/**
 * 建筑外观的 Sprite 必须是 `TRIMMED`（画出来 = 帧 `rect` 的裁剪尺寸）。
 *
 * 2026-12-14 事故：`ZCGameHex/BuildingIcon` 的 `_sizeMode` 被编辑器回写成 `CUSTOM`，
 * 美术从「按帧 rect 画」变成「压进 prefab 的 108×90 节点」⇒ 主城 84 → 52px、几十张兵营
 * 全并成同一宽（`ZC_BUILDING_BASE_WIDTH` 的宽度归一也跟着失真）。这条守的是**画布尺寸口径**，
 * 与缩放表互补：只钉倍率不钉 sizeMode，改动一合并就来一次「模型突然变小」。
 */
test('建筑外观 Sprite 按帧 rect 画：prefab 与运行时都必须是 TRIMMED', () => {
    // ① prefab：编辑器预览值与运行时同口径，合并回写要能被这条抓住。
    const prefab = JSON.parse(readFileSync('assets/bundles/battle/ui/ZCGameHex.prefab', 'utf8')) as any[];
    const node = prefab.find((o) => o.__type__ === 'cc.Node' && o._name === 'BuildingIcon'
        && Math.abs((o._lpos?.y ?? 0) - 15.651) < 1e-6);
    assert.ok(node, '找不到建筑外观节点 `ZCGameHex/BuildingIcon`（y = 15.651 那一个）');
    const sprite = node._components
        .map((c: any) => prefab[c.__id__])
        .find((c: any) => c.__type__ === 'cc.Sprite');
    assert.ok(sprite, '建筑外观节点上没有 `cc.Sprite`');
    assert.equal(sprite._sizeMode, 1,
        '必须是 TRIMMED(1)：CUSTOM 会把 174×155 的主城压成 108×90（主城 84 → 52px，兵营全并成同宽）');

    // ② 运行时：被回写成 CUSTOM 也要扳回来，不靠 prefab 一帧一帧兜。
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.buildingSprite.sizeMode = cc.Sprite.SizeMode.CUSTOM;
    view.monsterFocusButton = { node: { on() { /* 兜桩：只关心 sizeMode */ } } };
    view.onLoad();
    assert.equal(view.buildingSprite.sizeMode, cc.Sprite.SizeMode.TRIMMED,
        'onLoad 必须把建筑外观扳回 TRIMMED');
});
