/**
 * 主角复活徽标（2026-12-02 第 81 批）。
 *
 * 需求原话：「当主角死亡，基地重新生产主角时，在基地上方展示主角的头像和进度来表示复活进度，
 * tx_01 对应默认皮肤，tx_02 对应重剑守护，tx_03 对应刺客守护」。
 *
 * 三件事各钉一条：
 *  ① **进度真源**是 `spawnClocks['captain:<hqId>']`，不是渲染层自己数秒 ——
 *     主角在场时它被 `tick` 写成 `interval`，阵亡才被 `onDeath` 清零重跑；
 *  ② 「**键不存在**」必须当成「没在复活」：开局那块主城从没产出过主角，
 *     `tick` 当拍直接出兵，把它当 0 秒会让基地在第一帧闪一下满格进度；
 *  ③ 头像目前**恒是默认皮肤 `tx_01`**：战斗侧拿不到 skinId（主城页的
 *     `leadInfo.leadSkinSelect.skinId` 没随开局下发，主角模型也固定是 `skel/主角铁拳`）。
 *     三张图的映射关系先记在常量与文档里，皮肤链路接进来只换图、不改判据。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { assetExists } from './helpers/asset-paths';
import {
    captainRespawnOf,
    ZCCaptainSystem,
} from '../assets/script/app/zcds/model/systems/ZCCaptainSystem';

const PREFAB = 'assets/bundles/battle/ui/ZCGameHex.prefab';
const HQ_ID = 1;

/** 主城格：`hqOf` 要求 `building === 'hq'` + 未成废墟 + 有血 + 不在施工。 */
function hqHex(over: Record<string, unknown> = {}): any {
    return {
        id: HQ_ID, owner: 'player', building: 'hq', state: 'occupiable',
        hp: 100, maxHp: 100, wallHp: 0, wallMaxHp: 0, constructionRemainingSeconds: 0,
        ...over,
    };
}

/** 只搭 `respawnOf` 真正会读的那几格上下文，其余按 any 放过。 */
function captainSystem(hq: any, units: readonly any[] = []): ZCCaptainSystem {
    const hexes = new Map<number, any>();
    if (hq) hexes.set(hq.id, hq);
    return new ZCCaptainSystem({
        owners: ['player'],
        map: { hexes: [] },
        geometry: {},
        rules: {},
        units: { unitsOf: () => units },
        movement: {},
        homeId: () => HQ_ID,
        random: () => 0,
        hex: (id: number) => hexes.get(id) ?? null,
        spawn: () => {},
    } as any);
}

/** 快照只带 `spawnClocks`；`undefined` = 从来没有这个键（首次出兵前）。 */
function snapshot(clock?: number): any {
    return { spawnClocks: clock === undefined ? {} : { [`captain:${HQ_ID}`]: clock } };
}

const livingCaptain = { captain: true, hp: 10, battleState: 'moving' } as any;
const deadCaptain = { captain: true, hp: 0, battleState: 'dead' } as any;

test('复活进度是纯函数：只认 0 ≤ 时钟 < 间隔，键不存在不算 0 秒', () => {
    // 🔴 键不存在（= 这块基地从没产出过主角）必须 null：当成 0 会让开局第一帧闪满格
    assert.equal(captainRespawnOf(HQ_ID, undefined, 16), null, '缺键 = 没在复活');
    assert.equal(captainRespawnOf(HQ_ID, 0, 16)?.progress, 0);
    assert.equal(captainRespawnOf(HQ_ID, 8, 16)?.progress, 0.5);
    assert.equal(captainRespawnOf(HQ_ID, 8, 16)?.secondsLeft, 8);
    // 到点 / 越界 ⇒ 不该再显示（主角在场时 `tick` 就把键写成 interval）
    assert.equal(captainRespawnOf(HQ_ID, 16, 16), null);
    assert.equal(captainRespawnOf(HQ_ID, 99, 16), null);
    // 脏数据不许算出倒退的环
    assert.equal(captainRespawnOf(HQ_ID, -1, 16), null);
    assert.equal(captainRespawnOf(HQ_ID, NaN, 16), null);
    // 间隔非正 ⇒ 本局不产主角（塔防关 `captainSpawnSeconds = 0`）
    assert.equal(captainRespawnOf(HQ_ID, 1, 0), null);
    assert.equal(captainRespawnOf(HQ_ID, 1, -5), null);
    assert.equal(captainRespawnOf(HQ_ID, 1, Number.NaN), null);
});

test('基地正在重新生产主角：阵亡后进度从 0 往上走，出兵那一拍消失', () => {
    const system = captainSystem(hqHex(), [deadCaptain]);
    assert.equal(system.respawnOf(snapshot(), 'player' as any, 16), null, '缺键 ⇒ 不显示（首次出兵）');
    assert.equal(system.respawnOf(snapshot(0), 'player' as any, 16)?.progress, 0, '刚阵亡：0%');
    const half = system.respawnOf(snapshot(8), 'player' as any, 16);
    assert.equal(half?.hexId, HQ_ID, '要给到主城格 id，视图才找得到那一格');
    assert.equal(half?.progress, 0.5);
    assert.equal(half?.secondsLeft, 8);
    assert.equal(system.respawnOf(snapshot(16), 'player' as any, 16), null, '到点即不再显示');
});

test('主角还活着 / 主城没了 / 在施工 ⇒ 都不显示（三种「不该冒头像」）', () => {
    assert.equal(captainSystem(hqHex(), [livingCaptain]).respawnOf(snapshot(8), 'player' as any, 16), null,
        '🔴 主角在场时 `tick` 把键写成 interval，但即使读到中间值也不能显示');
    assert.equal(captainSystem(hqHex({ building: 'none' }), []).respawnOf(snapshot(8), 'player' as any, 16), null);
    assert.equal(captainSystem(hqHex({ state: 'ruins' }), []).respawnOf(snapshot(8), 'player' as any, 16), null);
    assert.equal(captainSystem(hqHex({ hp: 0 }), []).respawnOf(snapshot(8), 'player' as any, 16), null);
    assert.equal(captainSystem(hqHex({ constructionRemainingSeconds: 3 }), []).respawnOf(snapshot(8), 'player' as any, 16), null);
    // 间隔为 0（塔防关）⇒ 整条链路不出现
    assert.equal(captainSystem(hqHex(), []).respawnOf(snapshot(8), 'player' as any, 0), null);
});

/** 补复活徽标引用和地块视图的常规必填项。 */
function stubHexView(load: (name: string) => any, cc: any, bar: () => any): any {
    const view = new (load('./ZCHexView').ZCHexView)();
    const sprite = () => ({ node: new cc.Node(), isValid: true, enabled: true, spriteFrame: null, color: null });
    for (const key of ['tileSprite', 'buildingSprite', 'iconSprite', 'priceIcon']) view[key] = sprite();
    view.groundGlow = { node: new cc.Node(), enabled: true, spriteFrame: null, color: new cc.Color(255, 255, 255, 255) };
    for (const key of ['tileFrame', 'mineIconFrame', 'barracksIconFrame', 'mysteryFrame',
        'mineFrame', 'ruinsFrame', 'enemyDevelopFrame',
        'goldResourceFrame', 'mineResourceFrame', 'chestResourceFrame']) view[key] = { name: key };
    view.buildingLayer = new cc.Node('BuildingLayer');
    view.iconLabel = { node: new cc.Node(), string: '', enabled: true, color: null };
    view.healthBar = bar();
    view.cooldownBar = bar();
    view.buildingLayer.setPosition(0, 15.101, 0);
    view.node.setPosition(300, 200, 0);

    view.respawnBadge = new cc.Node('RespawnBadge');
    view.respawnBadge.active = false;
    view.respawnRing = { node: view.respawnBadge, isValid: true, fillRange: -1, spriteFrame: null };
    view.respawnHead = { node: view.respawnBadge, isValid: true, spriteFrame: null };
    view.respawnHeadFrame = { name: 'tx_01' };
    view.respawnSecondsLabel = { string: '' };
    return view;
}

function presentation(owner: string, respawn: { progress: number } | null): any {
    return {
        state: {
            id: HQ_ID, owner, state: 'occupiable', building: 'hq', tier: 0,
            hp: 100, maxHp: 100, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
            developmentCost: 25, tileType: null, developmentResolved: false,
            neutralResourceId: null, cardId: null, constructionRemainingSeconds: 0,
        },
        canDevelop: false,
        playerGold: 0,
        cooldown: null,
        now: 0,
        captainRespawn: respawn ? { owner: owner as any, hexId: HQ_ID, progress: respawn.progress, secondsLeft: 4 } : null,
    };
}

test('真跑 render：我方基地冒头像 + 进度环，敌方基地不冒', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);

    view.render(presentation('player', { progress: 0.25 }));
    assert.equal(view.respawnBadge.active, true, '我方基地复活中 ⇒ 显示徽标');
    assert.equal(view.respawnRing.fillRange, 0.25, '环的填充 = 复活进度');
    assert.equal(view.respawnHead.spriteFrame, view.respawnHeadFrame, '头像帧必须写上去（不能留空）');
    assert.equal(view.respawnSecondsLabel.string, '4');

    // 敌方也在复活，但本批口径只给我方看
    view.render(presentation('enemy', { progress: 0.5 }));
    assert.equal(view.respawnBadge.active, false, '敌方基地不显示');

    // 复活结束（模型不给 captainRespawn 了）⇒ 关掉
    view.render(presentation('player', null));
    assert.equal(view.respawnBadge.active, false, '出兵后要收回');
});

test('逐帧同步复活环与向上取整的剩余秒数', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);

    view.render(presentation('player', { progress: 0.1 }));
    assert.equal(view.advanceCaptainRespawn(0.6, 2.1), true);
    assert.equal(view.respawnRing.fillRange, 0.6);
    assert.equal(view.respawnSecondsLabel.string, '3');
    // 越界进度按 0..1 夹（快照被改 / 旧存档），不许让环倒着转
    view.advanceCaptainRespawn(1.4, 0.1);
    assert.equal(view.respawnRing.fillRange, 1);
    assert.equal(view.respawnSecondsLabel.string, '1');
    view.advanceCaptainRespawn(-1, 5);
    assert.equal(view.respawnRing.fillRange, 0);

    view.render(presentation('player', null));
    assert.equal(view.advanceCaptainRespawn(0.5, 2), false, '徽标关掉后不再占用逐帧通道');
});

test('联动：地块渲染把 captainRespawns 按格 id 命中，且每帧推进挂在 renderDynamic 上', () => {
    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    assert.ok(world.includes('renderArgs.captainRespawn = frame.captainRespawns?.get(state.id) ?? null'),
        '地块入参要按格 id 从 frame.captainRespawns 里取');
    const dynamic = world.slice(world.indexOf('renderDynamic(frame: ZCGameRenderFrame'));
    assert.ok(dynamic.slice(0, 1200).includes('this.renderCaptainRespawns(frame)'),
        '逐帧推进必须挂进 renderDynamic，否则 0.15s 节流下环会一格一格跳');
    const view = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    const render = view.slice(view.indexOf('render(presentation: Readonly<IZCHexPresentation>)'));
    const callAt = render.indexOf('this.renderCaptainRespawn(state,');
    const cacheAt = render.indexOf('if (key === this.contentKey) return;');
    assert.ok(callAt > 0 && cacheAt > 0 && callAt < cacheAt,
        '🔴 徽标必须在 contentKey 缓存之前刷：active / 环进度不是「内容」，被缓存拦住就不动了');
});

test('预制体：RespawnBadge 挂在 ZCGameHex 下，环是 FILLED RADIAL，头像是默认皮肤 tx_01', () => {
    const prefab = JSON.parse(readFileSync(PREFAB, 'utf8'));
    const byType = (type: string) => prefab
        .map((o: any, index: number) => ({ o, index }))
        .filter((entry: any) => entry.o.__type__ === type);

    const badge = byType('cc.Node').find((entry: any) => entry.o._name === 'RespawnBadge');
    assert.ok(badge, '缺 RespawnBadge 节点（跑 python tools/ui/add_hex_respawn_badge.py 会补）');
    assert.equal(badge.o._active, false, '默认必须关着：每格都挂着它，只有一座基地会开');
    assert.equal(badge.o._parent.__id__, 1, '必须是根节点 ZCGameHex 的子节点（跟随地块移动）');

    // 视图组件的四个引用都要指向真实对象
    const hexView = byType('31b34XeKYpNZ7jBV6AuT2iR')[0].o;
    const towerSiteMeta = JSON.parse(readFileSync(
        'assets/bundles/battle/image/gameui/common_img_shouweita.png.meta', 'utf8',
    ));
    assert.equal(hexView.towerSiteFrame.__uuid__, towerSiteMeta.subMetas.f9941.uuid);
    assert.equal(prefab[hexView.respawnBadge.__id__]._name, 'RespawnBadge');
    const ringNode = prefab[hexView.respawnRing.__id__].node.__id__;
    const headNode = prefab[hexView.respawnHead.__id__].node.__id__;
    assert.equal(prefab[ringNode]._name, 'Ring');
    assert.equal(prefab[headNode]._name, 'Head');
    const seconds = prefab[hexView.respawnSecondsLabel.__id__];
    assert.equal(seconds.__type__, 'cc.Label');
    assert.equal(prefab[seconds.node.__id__]._name, 'Seconds');
    assert.deepEqual(prefab[badge.index]._children.map((c: any) => c.__id__), [ringNode, headNode, seconds.node.__id__]);

    // 环：FILLED + RADIAL，从 12 点方向顺时针（与神器充能环同一口径）
    const ring = prefab[hexView.respawnRing.__id__];
    assert.equal(ring._type, 3, 'Sprite 必须是 FILLED');
    assert.equal(ring._fillType, 2, '必须是 RADIAL（扇形/环形进度）');
    assert.equal(ring._fillStart, 0.25, '0.25 = 从正上方开始');
    assert.equal(ring._fillRange, 0, '初始 0，由代码每帧写');
    assert.equal(ring._sizeMode, 0, 'CUSTOM：尺寸由 prefab 定，别跟贴图走');
    const ringFrame = JSON.parse(readFileSync('assets/bundles/battle/image/gameui/jindutiao_01.png.meta', 'utf8'));
    assert.equal(ring._spriteFrame.__uuid__, `${ringFrame.uuid}@f9941`, '环用的必须是 jindutiao_01（神器充能同款）');
    // 🔴 素材是纯黄 (252,229,0)，染色是乘算 ⇒ 蓝通道永远是 0，只能是黄绿 (#77DA00)
    assert.equal(ring._color.b, 255, '蓝通道给 255 是「不衰减」；给 0 会让黄环变红');
    assert.ok(ring._color.r < ring._color.g, '红分量要压下去才偏绿');

    // 头像：默认皮肤 tx_01
    const head = prefab[hexView.respawnHead.__id__];
    const headFrame = JSON.parse(readFileSync('assets/bundles/battle/image/gameui/tx_01.png.meta', 'utf8'));
    assert.equal(head._spriteFrame.__uuid__, `${headFrame.uuid}@f9941`, '头像必须是 tx_01');
    assert.equal(hexView.respawnHeadFrame.__uuid__, `${headFrame.uuid}@f9941`, '组件上的 respawnHeadFrame 也要绑同一张（按皮肤换图走这里）');
    assert.equal(head._sizeMode, 0);
    assert.equal(head._isTrimmedMode, false, 'CUSTOM Sprite 必须关 trim（AGENTS 约定）');
    assert.ok(assetExists('image/gameui/tx_01.png'), '缺 tx_01.png');

    // 尺寸口径（2026-12-04 实测后修订）：「和生产倒计时的 UI 圈大小相近，略大 10%」——
    // 生产 / 建造倒计时圈是 `Cooldown`（`jindu_02` 绿环，39×40）⇒ 徽标外径 44、头像 40。
    // 上一版按「产金金币图标 30×30」取的 34/30 偏小一档，已作废。
    const uitOf = (nodeIndex: number) => prefab[nodeIndex]._components
        .map((c: any) => prefab[c.__id__])
        .find((c: any) => c.__type__ === 'cc.UITransform')._contentSize;
    const cooldownNode = byType('cc.Node').find((entry: any) => entry.o._name === 'Cooldown');
    const cooldownUit = prefab[(cooldownNode.o._components as any[])
        .find((c: any) => prefab[c.__id__].__type__ === 'cc.UITransform').__id__];
    assert.equal(cooldownUit._contentSize.height, 40, '判据前提：生产倒计时圈（Cooldown）高 40');
    assert.equal(uitOf(badge.index).width, 44, '徽标框 44 = 生产圈 40 × 1.1');
    assert.equal(uitOf(ringNode).width, 44, '进度环 44');
    assert.equal(uitOf(headNode).width, 40, '头像 40 = 生产倒计时圈等大');
    assert.equal(uitOf(seconds.node.__id__).width, 44, '数字框不能比环宽，否则溢出');
});

/**
 * 落点与尺寸口径（2026-12-04 用户）：「位于基地的上方 2px 的位置，不要遮挡基地建筑」。
 * 建筑顶按**当前帧**现算（`BuildingIcon` 是 TRIMMED ⇒ 画的就是 `rect`），换主城图 / 改类型倍率自动跟随。
 */
test('落点纯函数：徽标圆心 = 建筑顶 + 2px + 半个徽标，脏值原样返回', () => {
    const { load } = loadViews();
    const mod = load('./ZCHexView');
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9;

    assert.equal(mod.RESPAWN_BADGE_SIZE, 44, '徽标直径与 prefab 同步（生产圈 40 × 1.1）');
    assert.equal(mod.RESPAWN_BADGE_GAP, 2, '需求：基地上方 2px');
    assert.ok(near(mod.zcRespawnBadgeCenterY(46.8), 46.8 + 2 + 22),
        `圆心必须是 顶+2+半径，实际 ${mod.zcRespawnBadgeCenterY(46.8)}`);
    // 非法尺寸 / 间距回退默认值，别把徽标缩没或推飞
    assert.ok(near(mod.zcRespawnBadgeCenterY(0, 0), 24));
    assert.ok(near(mod.zcRespawnBadgeCenterY(0, Number.NaN, Number.NaN), 24));
    // 建筑顶本身不合法 ⇒ 原样返回（调用方据此不搬）
    assert.ok(Number.isNaN(mod.zcRespawnBadgeCenterY(Number.NaN)));
});

test('真跑 render：徽标底边贴建筑可见顶 + 2px，换主城图跟着走（不压住基地）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
    const topOf = (rectHeight: number) => 15.651
        + rectHeight * view.buildingSprite.node.scale.y * 0.5;

    // 主城配的是 `base_main`（裁剪 174×155）：归一 ×类型倍率后 顶边 ≈ 46.8
    const baseMain = { name: 'base_main', rect: { width: 174, height: 155 } };
    view.setBuildingFrameResolver(() => baseMain);
    view.buildingSprite.node.setPosition(0, 15.651, 0);
    view.render(presentation('player', { progress: 0.3 }));
    const topMain = topOf(155);
    assert.ok(near(view.respawnBadge.position.y, topMain + 2 + 22),
        `徽标圆心应为 建筑顶 ${topMain.toFixed(2)} + 2 + 22，实际 ${view.respawnBadge.position.y}`);
    // 判据本身：徽标**可见底边**不能落进建筑里
    assert.ok(view.respawnBadge.position.y - 22 >= topMain,
        '徽标底边压进基地建筑了（需求：不要遮挡基地）');

    // 换回 121 高的通用主城图 ⇒ 位置必须跟着重算，不是停在 prefab 的 66
    const hqBase = { name: 'hq-base', rect: { width: 103, height: 121 } };
    view.setBuildingFrameResolver(() => hqBase);
    // 假帧没有 uuid，光换 resolver 骗不过 contentKey（真帧靠 uuid 变），这里顺带改 tier 顶一下。
    const switched = presentation('player', { progress: 0.6 });
    switched.state.tier = 1;
    view.render(switched);
    const topBase = topOf(121);
    assert.ok(near(view.respawnBadge.position.y, topBase + 2 + 22),
        `换图后必须重算（期望 ${(topBase + 24).toFixed(2)}，实际 ${view.respawnBadge.position.y}）`);
    assert.ok(topBase > topMain, '判据前提：hq-base 比 base_main 高');
});

/**
 * 层级（2026-12-04 同事实测截图）：「复活的角色 UI 没在最上层」。
 *
 * 两级都不够：留在格节点里会被邻格沿格边切掉半圈；只搬进 `CooldownOverlay` 也仍被
 * **角色层**（单位 / 野怪，整层排在棋盘之后）压住 —— 站在基地上的主角正好盖在徽标上。
 * 所以挂角色层，并在 `renderCharacterOrder`（每帧按 y 重排单位）**之后**每帧顶一次。
 */
test('层级：徽标搬出格节点进角色层，且每帧在角色排序之后置顶', () => {
    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    const attachStart = world.indexOf('private attachCooldownOverlay(');
    const attach = world.slice(attachStart, world.indexOf('\n    }\n', attachStart));
    assert.ok(attach.includes('view.respawnBadge'), '必须把复活徽标搬出格节点（否则被邻格 / 上层剪掉）');
    assert.ok(attach.includes('this.characterLayer'), '要挂角色层：只进 CooldownOverlay 会被主角盖住');
    assert.ok(attach.includes('if (badge.parent !== badgeLayer)'), '重复构建不许再叠一次坐标');
    assert.ok(attach.includes('this.reparentedNodes.push(badge)'), '登记销毁：脱离地块子树后 scene 遍历收不到');

    const dynamic = world.slice(world.indexOf('renderDynamic(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void {'));
    const orderAt = dynamic.indexOf('this.renderCharacterOrder(frame)');
    const raiseAt = dynamic.indexOf('this.raiseCaptainRespawnBadges(frame)');
    assert.ok(orderAt > 0, '判据前提：renderDynamic 里还有角色排序');
    assert.ok(raiseAt > orderAt, '必须在 role 排序之后顶，否则下一帧就被重排挤下去');
    assert.match(world, /private raiseCaptainRespawnBadges\(frame: ZCGameRenderFrame\): void \{/);

    const view = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    assert.match(view, /\n    raiseRespawnBadge\(\): void \{/, '要 public：渲染世界每帧都要调');
    assert.match(view, /badge\.setSiblingIndex\(last\)/);
    assert.match(view, /badge\.setPosition\(position\.x, y, 0\)/,
        '落位要把横坐标一起写：徽标与建筑同在棋盘坐标');
});

test('主角皮肤复活头像闭环：tx_02/tx_03 资产在位，注入与清空可即时切换，渲染世界与 ZCGame 全链路对接', () => {
    assert.ok(assetExists('image/gameui/tx_02.png'), '缺重剑守护复活头像 tx_02.png');
    assert.ok(assetExists('image/gameui/tx_03.png'), '缺刺客守护复活头像 tx_03.png');

    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const tx02 = { name: 'tx_02' };
    const tx03 = { name: 'tx_03' };

    view.setCaptainRespawnHeadFrame(tx02);
    view.render(presentation('player', { progress: 0.4 }));
    assert.strictEqual(view.respawnHead.spriteFrame, tx02, '重剑守护皮肤应显示 tx_02');

    // 徽标已显示时热切换也立即刷新，清空后回落默认 tx_01
    view.setCaptainRespawnHeadFrame(tx03);
    assert.strictEqual(view.respawnHead.spriteFrame, tx03, '刺客守护皮肤应显示 tx_03');
    view.setCaptainRespawnHeadFrame(null);
    assert.strictEqual(view.respawnHead.spriteFrame, view.respawnHeadFrame, '清空覆盖后应回落默认 tx_01');

    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    assert.ok(world.includes('setCaptainSkins(ownerCaptains: ZCMatchConfig[\'ownerCaptains\']): void'));
    assert.ok(world.includes('view.setCaptainRespawnHeadFrame(headFrame)'));
    assert.ok(world.includes('view.initialize(definition, skinSkeletonData, unit.owner)'));

    const game = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    assert.ok(game.includes('captainSkinSkeletons: prepared.captainSkinSkeletons'));
    assert.ok(game.includes('captainRespawnHeadFrames: prepared.captainRespawnHeadFrames'));
    assert.ok(game.includes('this.renderWorld.setCaptainSkins(setupConfig.ownerCaptains)'));
    assert.ok(game.includes('this.renderWorld.setCaptainSkins(config.ownerCaptains)'));
});
