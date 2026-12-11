/**
 * 锁住地块头顶的「解锁条件」水滴气泡（2026-12-11 第 186 批）。
 *
 * 用户原话：
 * > 「增加关卡预告的条件气泡提示（**不要现在的进度条了**）。68011 和 68014 的关卡预告显示
 * >  使用类似宝箱消耗的体力的气泡做提示；巡逻宝箱 1-1 的也用这个气泡做提示，展示的是
 * >  地块 icon 和当前需要解锁的个数（需要 40、已解锁 30 ⇒ 显示 10）。当条件气泡已达成，
 * >  就只展示对号在气泡内、居中显示。巡逻宝箱 1-1 的『救救我』文字气泡互斥，
 * >  『救救我』显示 3 秒，条件气泡展示 12 秒，交替展示。」+「制作对应的预制」
 *
 * 第二轮（2026-12-11，看图之后）：
 * > 「这个是需求数字，完成越多数字越小，不要绿色的进度底了」
 *
 * | # | 钉什么 | 为什么 |
 * | :-- | :-- | :-- |
 * | ① 数据 | 承载格 / 未解锁 / 已揭示三条闸；达成仍然保留（`done = true`） | 漏一条就是「4 格叠 4 颗」或「凑够了就整颗消失，玩家看不到对号」 |
 * | ② 数字 | **一律给「还差几格」**（完成越多越小），不再按站点类型分支 | 第一轮分两套口径，第二轮用户明确并成一套 |
 * | ③ 交替 | 0~3s「救救我」、3~15s 条件气泡，循环；秒数由 `monsterBoxRescue` 两列给 | 顺序错了玩家第一眼看不到「箱子里有人」 |
 * | ④ 预制 | 四个子节点（Frame / Icon / Value / Check）、**没有 Fill**、无自定义组件 | 视图按名字取节点；绿色进度底第二轮的「不要了」已连素材一起删 |
 * | ⑤ 接线 | 页面加载两张图 → 视图状态发数据 → 地图视图挂徽标层并互斥 | 漏一环就是「数据有、地图上没有」 |
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import {
    buildTerritoryConditionBubbles,
    TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
    TERRITORY_CONDITION_BUBBLE_HEIGHT,
    TERRITORY_CONDITION_BUBBLE_WIDTH,
    TERRITORY_CONDITION_BUBBLE_SECONDS,
    TERRITORY_RESCUE_BUBBLE_SECONDS,
    territoryBubbleAlternationOf,
    territoryBubbleShowsRescue,
    TERRITORY_CONDITION_BUBBLE_MODEL_GAP_PX,
    territoryConditionBubbleLiftOf,
    territoryConditionBubbleRemaining,
} from '../assets/script/app/territory/model/TerritoryConditionBubble';
import { TERRITORY_CHEST_BUBBLE_FRAME_PATH } from '../assets/script/app/territory/model/TerritoryChestBubble';

const ROOT = path.resolve(import.meta.dirname, '..');
const PREFAB_PATH = path.join(ROOT, 'assets/resources/ui/territory/TerritoryConditionBubble.prefab');
const VIEW_SOURCE = path.join(ROOT, 'assets/script/app/territory/view/TerritoryConditionBubbleView.ts');
const MAP_VIEW_SOURCE = path.join(ROOT, 'assets/script/app/territory/view/TerritoryMapView.ts');
const VIEW_STATE_SOURCE = path.join(ROOT, 'assets/script/app/territory/application/TerritoryViewState.ts');
const PAGE_ASSETS_SOURCE = path.join(ROOT, 'assets/script/app/territory/application/TerritoryPageAssets.ts');
const MAIN_MAP_SOURCE = path.join(ROOT, 'assets/script/app/main/MainTerritoryMap.ts');
const RESCUE_VIEW_SOURCE = path.join(ROOT, 'assets/script/app/territory/view/TerritoryChestRescueBubbleView.ts');
const STATION_SOURCE = path.join(ROOT, 'assets/script/app/territory/view/TerritoryStationView.ts');
const MODEL_SOURCE = path.join(ROOT, 'assets/script/app/territory/model/TerritoryConditionBubble.ts');
const RESCUE_CONFIG_SOURCE = path.join(ROOT, 'assets/script/app/territory/model/TerritoryChestRescueConfig.ts');
const GREEN_PNG = path.join(ROOT, 'assets/bundles/battle/image/spawn-region/frame_04_green.png');
const CHECK_PNG = path.join(ROOT, 'assets/resources/image/territory/icon_gou.png');
const CHECK_CONFIG = path.join(ROOT, 'assets/remoteRef/monsterBoxRescue.json');
const GREEN_META = GREEN_PNG + '.meta';
const CHECK_META = CHECK_PNG + '.meta';

const read = (p: string) => readFileSync(p, 'utf8');

/** 只关心 `unlock.requiredOpenedCellCount`；其余字段不参与这段逻辑。 */
const site = (cellId: number, type: string, required: number, id = `site_${cellId}`) => ({
    id,
    type,
    cellId,
    footprint: [cellId],
    unlock: {
        requiredCells: [], combatPower: 0, silverCost: 10, exploreSeconds: 2, staminaCost: 5,
        requiredOpenedCellCount: required,
    },
}) as never;

const progressOf = (unlocked: readonly number[] = [], owned: readonly number[] = []) => ({
    isCellUnlocked: (cellId: number) => unlocked.includes(cellId),
    isOwned: (cellId: number) => owned.includes(cellId),
});

/** 第 1 章的三颗：巡逻宝箱 1-1（7 格）、预告格 249（70 格）、预告格 332（48 格）。 */
const CHAPTER_MAP = {
    sites: [
        site(387, 'patrolChest', 7),
        site(249, 'fixedResource', 70),
        site(332, 'fixedResource', 48),
    ],
} as never;

// ── ① 数据 ─────────────────────────────────────────────

test('★★★条件气泡：只挂承载格，解锁 / 占领后收掉，未揭示不提前透进度', () => {
    const all = buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf(), 40, [249, 332, 387]);
    assert.deepEqual(all.map((bubble) => bubble.cellId), [249, 332, 387], '三格都锁着 ⇒ 三颗');

    assert.deepEqual(
        buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf([249]), 40, [249, 332, 387])
            .map((bubble) => bubble.cellId),
        [332, 387],
        '花银币翻开过 249 ⇒ 它的条件已经跨过去了，气泡跟着锁标一起收',
    );
    assert.deepEqual(
        buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf(), 40, [332, 387])
            .map((bubble) => bubble.cellId),
        [332, 387],
        '249 还压在云底下 ⇒ 不提前透进度（与「救救我」同一道闸）',
    );
    assert.deepEqual(buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf(), 40, []), [],
        '一格都没露 ⇒ 一颗都不建');
    assert.deepEqual(buildTerritoryConditionBubbles(null, progressOf(), 40, [249]), [],
        '没有地图 / 进度 ⇒ 空表，别抛');
});

test('★★★条件气泡：凑够了仍然保留（气泡里换成一个对号），不是整颗消失', () => {
    // 用户口径：「当条件气泡已达成 就只展示对号在气泡内，居中显示」。
    // 凑够了但还没解锁（银币 / 前置格没到）时，玩家该看到的是「条件已经不是拦路虎」。
    const [bubble249] = buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf(), 70, [249]);
    assert.equal(bubble249.done, true, '70/70 ⇒ 达成');
    assert.equal(bubble249.remaining, 0);
    assert.equal(bubble249.value, 0, '达成 ⇒ 剩余 0（视图此时只画对号，数字被收掉）');

    const [bubble332] = buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf(), 48, [332]);
    assert.equal(bubble332.done, true, '48/48 同样按达成处理（阈值来自每一格自己的配表）');
    assert.equal(bubble332.value, 0, '预告格也走「剩余」口径');

    const [bubble387] = buildTerritoryConditionBubbles(CHAPTER_MAP, progressOf(), 7, [387]);
    assert.equal(bubble387.done, true);
    assert.equal(bubble387.value, 0, '巡逻宝箱同样给剩余 ⇒ 达成时是 0（气泡仍在，画对号）');
});

test('★★★条件气泡：承载格收敛 —— 一片巡逻区 4 格只挂一颗', () => {
    // 真图口径（`chapter_01` 的 `patrolChest_155`）：4 格同 `site.id`，只有 387 那格
    // 配了 `patrolId` + `buildingId`，其余三格由 `territoryNodeMutedCells` 隐掉。
    const patrol = (cellId: number) => ({
        id: 'patrolChest_155', type: 'patrolChest', cellId, footprint: [cellId],
        ...(cellId === 387 ? { patrolId: 50022, buildingId: '69021' } : {}),
        unlock: {
            requiredCells: [], combatPower: 0, silverCost: 10, exploreSeconds: 2, staminaCost: 5,
            requiredOpenedCellCount: 7,
        },
    }) as never;
    const group = { sites: [patrol(346), patrol(366), patrol(387), patrol(368)] } as never;
    const bubbles = buildTerritoryConditionBubbles(group, progressOf(), 3, [346, 366, 387, 368]);
    assert.deepEqual(bubbles.map((bubble) => bubble.cellId), [387],
        '同组只有节点承载格挂气泡（`territoryNodeMutedCells`）');
});

// ── ② 数字与比例 ────────────────────────────────────────

test('★★★数字口径：两类格一律给「还差几格」，完成越多数字越小', () => {
    // 用户例子：需要 40、已解锁 30 ⇒ 显示 10；第二轮口径「完成越多数字越小」。
    const [patrol] = buildTerritoryConditionBubbles(
        { sites: [site(387, 'patrolChest', 40)] } as never, progressOf(), 30, [387]);
    assert.equal(patrol.value, 10, '巡逻宝箱 1-1 显示剩余');
    assert.equal(patrol.remaining, 10);
    assert.equal(patrol.opened, 30);
    assert.equal(patrol.required, 40);

    const [preview] = buildTerritoryConditionBubbles(
        { sites: [site(249, 'fixedResource', 70)] } as never, progressOf(), 40, [249]);
    assert.equal(preview.value, 30, '预告格（68011 / 68014 那两格）同样给剩余：70 − 40 = 30');

    // 完成得越多，两颗数字同步变小（同向、不分支）。
    const more = buildTerritoryConditionBubbles(
        { sites: [site(387, 'patrolChest', 40), site(249, 'fixedResource', 70)] } as never,
        progressOf(), 39, [249, 387]);
    assert.deepEqual(more.map((bubble) => bubble.value), [31, 1],
        '同一份翻开数下两颗各自按自己的目标算剩余 —— 都是「完成越多越小」');
});

test('★★剩余数：夹到 ≥ 0（超目标不会出负数），非数字 / 负数按 0 处理', () => {
    assert.equal(territoryConditionBubbleRemaining(30, 40), 10);
    assert.equal(territoryConditionBubbleRemaining(0, 40), 40);
    assert.equal(territoryConditionBubbleRemaining(80, 40), 0, '超了 ⇒ 0，不许出 −40');
    assert.equal(territoryConditionBubbleRemaining(3, 0), 0, '目标 0 不该建气泡，这里给 0 兜底');
    assert.equal(territoryConditionBubbleRemaining(Number.NaN, 7), 7);
    assert.equal(territoryConditionBubbleRemaining(-5, 7), 7);
});

test('★★★落点：气泡底边压在「这一格的模型可见顶」上方 2px（每格各按自己的模型高度）', () => {
    // 用户口径（12-11 第 186c 批）：「气泡的位置应该在模型的上方，间隔 2px，适配每个模型的高度」
    // —— 固定 96.44 那条把宝箱 / BOSS / 建筑放进同一条线，必然有的压顶、有的悬空。
    assert.equal(TERRITORY_CONDITION_BUBBLE_MODEL_GAP_PX, 2, '空隙是 2px（与 BOSS 关卡气泡同档）');
    const half = TERRITORY_CONDITION_BUBBLE_HEIGHT / 2;
    assert.equal(territoryConditionBubbleLiftOf(42), 42 + 2 + half, '模型顶 42 ⇒ 中心 87.5');
    assert.equal(territoryConditionBubbleLiftOf(0), 2 + half, '贴地模型（顶=格心）也不许钻到地下');
    assert.equal(territoryConditionBubbleLiftOf(null), 2 + half, '拿不到模型顶 ⇒ 贴格心，不飘半空');
    assert.equal(territoryConditionBubbleLiftOf(Number.NaN), 2 + half, 'NaN 不许乘出 NaN 坐标');
    assert.equal(territoryConditionBubbleLiftOf(-30), 2 + half, '负值按 0（别把气泡压到格面下）');
    // 不同模型高度 ⇒ 落点必须不同（这正是「适配每个模型」的验收点）。
    assert.notEqual(territoryConditionBubbleLiftOf(30), territoryConditionBubbleLiftOf(60));
    assert.equal(territoryConditionBubbleLiftOf(60) - territoryConditionBubbleLiftOf(30), 30,
        '模型高 30px ⇒ 气泡跟着抬 30px（1:1，不衰减）');
    assert.equal(TERRITORY_CONDITION_BUBBLE_WIDTH, 77, '底图原尺寸，缩放会让描边发虚');
});

// ── ③ 交替 ─────────────────────────────────────────────

test('★★★交替：0~3 秒「救救我」，3~15 秒条件气泡，15 秒回到「救救我」', () => {
    const alt = TERRITORY_BUBBLE_ALTERNATION_FALLBACK;
    assert.equal(alt.rescueSeconds, 3);
    assert.equal(alt.conditionSeconds, 12);
    assert.equal(TERRITORY_RESCUE_BUBBLE_SECONDS, 3);
    assert.equal(TERRITORY_CONDITION_BUBBLE_SECONDS, 12);

    assert.equal(territoryBubbleShowsRescue(0, alt), true, '第一眼必须是「箱子里有人」');
    assert.equal(territoryBubbleShowsRescue(2.9, alt), true);
    assert.equal(territoryBubbleShowsRescue(3, alt), false, '3 秒整切条件气泡');
    assert.equal(territoryBubbleShowsRescue(14.9, alt), false);
    assert.equal(territoryBubbleShowsRescue(15, alt), true, '一个周期 15 秒');
    assert.equal(territoryBubbleShowsRescue(18, alt), false);
    assert.equal(territoryBubbleShowsRescue(-1, alt), true, '负数当 0（别把刚建出来的那颗藏掉）');
});

test('★★交替：秒数来自配表两列；配错（0 / 负数 / 非数字）退回默认', () => {
    assert.deepEqual(territoryBubbleAlternationOf(5, 20), { rescueSeconds: 5, conditionSeconds: 20 });
    assert.deepEqual(territoryBubbleAlternationOf(0, 0), TERRITORY_BUBBLE_ALTERNATION_FALLBACK);
    assert.deepEqual(territoryBubbleAlternationOf(-3, Number.NaN), TERRITORY_BUBBLE_ALTERNATION_FALLBACK);
    // 只有救救我 3 秒、条件 12 秒 ⇒ 单独改一个也要成立。
    const alt = territoryBubbleAlternationOf(6, 0);
    assert.equal(alt.rescueSeconds, 6);
    assert.equal(alt.conditionSeconds, 12);
    assert.equal(territoryBubbleShowsRescue(5.9, alt), true);
    assert.equal(territoryBubbleShowsRescue(6, alt), false);
});

// ── ④ 预制 ─────────────────────────────────────────────

test('★★★预制：四个子节点（没有 Fill）+ 数字 24 号描边 + 对号默认隐藏', () => {
    assert.ok(existsSync(PREFAB_PATH), '`ui/territory/TerritoryConditionBubble.prefab` 必须存在');
    const objects = JSON.parse(read(PREFAB_PATH)) as any[];
    const root = objects[1];
    assert.equal(root._name, 'TerritoryConditionBubble');
    const names = (root._children as { __id__: number }[]).map((child) => objects[child.__id__]._name);
    assert.deepEqual(names, ['Frame', 'Icon', 'Value', 'Check'],
        '名字与视图里的常量一一对应（`getChildByName` 按名字取）；`Fill` 已随「不要绿色的进度底」删掉');

    const componentOf = (name: string, type: string) => {
        const node = objects.find((item) => item._name === name && item.__type__ === 'cc.Node');
        assert.ok(node, `缺节点 ${name}`);
        const ids = (node._components as { __id__: number }[]).map((ref) => ref.__id__);
        const hit = ids.map((id) => objects[id]).find((comp) => comp.__type__ === type);
        assert.ok(hit, `${name} 缺 ${type}`);
        return hit!;
    };

    const rootTransform = componentOf('TerritoryConditionBubble', 'cc.UITransform');
    assert.deepEqual(
        [rootTransform._contentSize.width, rootTransform._contentSize.height],
        [TERRITORY_CONDITION_BUBBLE_WIDTH, TERRITORY_CONDITION_BUBBLE_HEIGHT],
    );
    // 根节点不许挂 Sprite / Label：它是容器，几张图分别写在子节点上。
    assert.equal(componentOf('Frame', 'cc.Sprite')._sizeMode, 0, 'CUSTOM：按底图原尺寸画，不按内容重排');
    // 三张图都是 SIMPLE：没有需要按比例裁的进度底。
    for (const name of ['Frame', 'Icon', 'Check']) {
        assert.equal(componentOf(name, 'cc.Sprite')._type, 0, `${name} 必须是 SIMPLE（不再有 FILLED 的填充图）`);
    }
    const label = componentOf('Value', 'cc.Label');
    assert.equal(label._fontSize, 24, '与体力气泡那颗数字同档');
    assert.equal(label._enableOutline, true, '深棕字 + 描边，压在水滴白底上才读得清');
    const check = objects.find((item) => item._name === 'Check' && item.__type__ === 'cc.Node');
    assert.equal(check._active, false, '默认不显示：只有一个真正的达成格才由视图点开');

    const scriptTypes = objects
        .map((item) => String(item.__type__ || ''))
        .filter((type) => type && !type.startsWith('cc.'));
    assert.deepEqual(scriptTypes, [],
        '根节点不挂自定义组件：视图按**节点名字**取，省掉手写脚本 uuid 与预制体互绑');
});

test('★★★预制与视图：按名字取四个节点，视图里不写任何 fill', () => {
    const source = read(VIEW_SOURCE);
    for (const name of ['Frame', 'Icon', 'Value', 'Check']) {
        assert.match(source, new RegExp(`'${name}'`), `视图必须按名字取 ${name}`);
    }
    assert.doesNotMatch(source, /fillRange|fillRange|Fill|fillSprite/,
        '绿色进度底整条撤掉：视图不许再碰 fill / fillRange（用户「不要绿色的进度底了」）');
    assert.match(source, /setActive\(visual\.iconNode, !bubble\.done\)/, '未达成才画地块 icon');
    assert.match(source, /setActive\(visual\.checkNode, bubble\.done\)/, '达成才点开对号');
    assert.match(source, /applyAlternation\(showCondition: boolean\)/, '交替接口名与地图视图的调用对齐');
});

test('★★★美术：对号在，绿色填充图已连素材一起删掉', () => {
    assert.ok(!existsSync(GREEN_PNG), '`frame_04_green.png` 已撤（只剩底图，气泡里不再画绿色进度）');
    assert.ok(!existsSync(GREEN_META), '`frame_04_green.png.meta` 也要一起删，别留孤儿 meta');
    assert.ok(existsSync(CHECK_PNG), '`image/territory/icon_gou.png` 必须存在');
    const checkMeta = JSON.parse(read(CHECK_META));
    assert.deepEqual([checkMeta.subMetas.f9941.userData.width, checkMeta.subMetas.f9941.userData.height], [26, 21]);
    assert.equal(TERRITORY_CHEST_BUBBLE_FRAME_PATH, 'image/spawn-region/frame_04/spriteFrame',
        '底图与体力气泡同一张（用户要求「类似宝箱消耗的体力的气泡」）');
});

// ── ⑤ 接线 ─────────────────────────────────────────────

test('★★★页面：对号 + 预制一起加载，图都由视图按槽位写入（不再加载绿色图）', () => {
    const source = read(PAGE_ASSETS_SOURCE);
    assert.doesNotMatch(source, /TERRITORY_CONDITION_BUBBLE_FILL_PATH|conditionBubbleFillFrame/,
        '页面不许再加载 / 传绿色填充图');
    assert.match(source, /loadFrame\(assets, TERRITORY_CONDITION_BUBBLE_CHECK_PATH\)/);
    assert.match(source, /assets\.load\('ui\/territory\/TerritoryConditionBubble', Prefab\)/,
        '条件气泡预制要随页面一起预载');
    assert.doesNotMatch(source, /TerritoryUnlockProgress/,
        '182d 的九宫格进度条整层已撤（用户 12-11「不要现在的进度条了」）');
});

test('★★★接线：视图状态发数据 → 主地图透传 → 地图视图挂徽标层并与「救救我」互斥', () => {
    const viewState = read(VIEW_STATE_SOURCE);
    assert.match(viewState, /conditionBubbles: buildTerritoryConditionBubbles\(/);
    assert.match(viewState, /bubbleAlternation: bubbleAlternationOfRules\(state\.chestRescueRules\)/,
        '交替节奏只跟救援表走（只有那一格两颗都有）');
    assert.doesNotMatch(viewState, /buildTerritoryUnlockProgress/, '旧进度条数据源必须彻底断开');

    const mainMap = read(MAIN_MAP_SOURCE);
    assert.match(mainMap, /conditionBubbles: state\.conditionBubbles/);
    assert.match(mainMap, /bubbleAlternation: state\.bubbleAlternation/);

    const mapView = read(MAP_VIEW_SOURCE);
    assert.match(mapView, /new TerritoryConditionBubbleView\(\s*this\.stationBadgeLayer,/,
        '必须挂徽标层：压在宝箱 / 锁标之上，且不吃站点缩放');
    assert.match(mapView, /icon: input\.art\.tileCleared \?\? null/,
        '「地块 icon」直接用地皮图（`img_land_01`）的缩略，不另存小图');
    assert.match(mapView, /this\.rescueBubbleView\.sync\(input\.layout, input\.rescueBubbles,\s*input\.art\.decorationBubbleFrame \?\? null, alternateCells,/,
        '两颗气泡要共享「交替格」集合 + 同一个模型顶锚点函数');
    assert.match(mapView, /this\.bubbleAlternates = alternateCells\.size > 0/,
        '交替集合每次渲染重算，只把「有没有」留给 update 判（不每帧建集合）');
    assert.match(mapView, /this\.rescueBubbleView\?\.applyAlternation\(showRescue\)/);
    assert.match(mapView, /this\.conditionBubbleView\?\.applyAlternation\(!showRescue\)/,
        '两颗必须互补，否则同帧一起出现或一起消失');
    assert.match(mapView, /this\.bubbleAlternates && dt > 0/,
        '没有交替格就不推时钟（普通章节零开销）');
});

test('★★★落点接线：地图视图逐格问站点视图的模型顶，视图用它算抬升（不再写死常量）', () => {
    const mapView = read(MAP_VIEW_SOURCE);
    assert.match(mapView,
        /\(cellId: number\): number \| null => this\.stationViews\.get\(cellId\)\?\.modelTopOffset\(\) \?\? null/,
        '每格取自己的模型可见顶（BOSS 骨架 / 预告虚影 / 建筑宝箱三档由站点视图实测）');
    assert.match(mapView, /this\.conditionBubbleView\.sync\(input\.layout, input\.conditionBubbles, \{[\s\S]*?\}, alternateCells,/,
        '锚点函数要接到 `sync` 的第 4 个参数之后');

    const view = read(VIEW_SOURCE);
    assert.match(view, /territoryConditionBubbleLiftOf\(modelTop\)/,
        '视图落点必须走模型纯函数（1:1 跟随模型高度）');
    assert.doesNotMatch(view, /96\.44|TERRITORY_CONDITION_BUBBLE_LIFT_PX/,
        '写死的 96.44 已删：不同模型高度会各走各的');

    const station = read(STATION_SOURCE);
    assert.match(station, /modelTopOffset\(\): number \{/,
        '站点视图要暴露模型可见顶（与关卡 / 体力气泡同一把尺）');
    assert.match(station, /const top = this\.mapY \+ (?:this\.guideShiftY \+ )?this\.modelTopOffset\(\);/,
        '关卡气泡也改用它 —— 三处各写一套必然出现「编号贴着顶、条件气泡悬空」');

    const model = read(MODEL_SOURCE);
    assert.doesNotMatch(model, /TERRITORY_CONDITION_BUBBLE_LIFT_PX|TERRITORY_CONDITION_BUBBLE_GAP_PX/,
        '固定抬升常量整条删除（含 6px 空隙）');
});

test('★★★「救救我」让位：只切 active，不重建节点；抖动隐藏的格跳过', () => {
    const source = read(RESCUE_VIEW_SOURCE);
    assert.match(source, /applyAlternation\(showSelf: boolean\)/);
    assert.match(source, /const active = visual\.alternate \? showSelf : true/,
        '只有两颗都挂的那一格让位，别的格照旧常驻');
    assert.match(source, /if \(!visual\.node\.active\) continue;/, '隐藏时不推抖动，省下节点写入');
    assert.match(source, /alternateCells\?: ReadonlySet<number> \| null/, '交替集合由调用方传，视图自己不算');
});

test('★★★配表：`monsterBoxRescue` 两列秒数进了解析与 remoteRef', () => {
    const config = read(RESCUE_CONFIG_SOURCE);
    assert.match(config, /bubbleSeconds: readSeconds\(record\.bubbleSeconds, TERRITORY_RESCUE_BUBBLE_SECONDS\)/);
    assert.match(config, /conditionSeconds: readSeconds\(record\.conditionSeconds, TERRITORY_CONDITION_BUBBLE_SECONDS\)/);
    const remote = JSON.parse(read(CHECK_CONFIG));
    assert.ok(remote.k.includes('bubbleSeconds'), 'remoteRef 必须带 bubbleSeconds 列');
    assert.ok(remote.k.includes('conditionSeconds'), 'remoteRef 必须带 conditionSeconds 列');
    const row = remote.v[0];
    assert.equal(row[remote.k.indexOf('bubbleSeconds')], 3);
    assert.equal(row[remote.k.indexOf('conditionSeconds')], 12);
});
