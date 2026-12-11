/**
 * 可开发格价格数字的「刚买得起」弹跳（2026-12-04）。
 *
 * 需求原话：「战斗中的金币充足时，切换成可购买状态时，数字跳动一次做切换动画」。
 *
 * 三件事各钉一条：
 *  ① 触发只认 `false → true` 的**上升沿**，且只认可开发格的价格（塔价另有一套口径）；
 *  ② 首帧 `priceAffordable === null` 只记基线 —— 否则一进对局所有买得起的格子一起跳；
 *  ③ 动效本体是 `IconLabel` 节点的缩放，走 `progress` 纯函数 + 每帧推进，
 *     播完必须精确落回**静止基准 0.95**（2026-12-11 需求「IconLabel 缩小成 95%」；
 *     落回 1 就等于缩小的需求被脉冲吃掉了，对象池复用还会带着上一个值回来）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import { readSource } from './helpers/source-text';

/** 可开发空地：与截图里那格 250 的价格一致。 */
const COST = 250;
/** `IconLabel` 的静止缩放：与 prefab `_lscale` / `ZCHexView.PRICE_LABEL_SCALE` 同值。 */
const PRICE_LABEL_SCALE = 0.95;

function stubHexView(load: (name: string) => any, cc: any, bar: () => any): any {
    const view = new (load('./ZCHexView').ZCHexView)();
    const sprite = () => ({ node: new cc.Node(), isValid: true, enabled: true, spriteFrame: null, color: null });
    for (const key of ['tileSprite', 'buildingSprite', 'iconSprite', 'priceIcon']) view[key] = sprite();
    view.groundGlow = { node: new cc.Node(), enabled: true, spriteFrame: null, color: new cc.Color(255, 255, 255, 255) };
    for (const key of ['tileFrame', 'mineIconFrame', 'barracksIconFrame', 'mysteryFrame',
        'mineFrame', 'ruinsFrame', 'enemyDevelopFrame',
        'goldResourceFrame', 'mineResourceFrame', 'chestResourceFrame']) view[key] = { name: key };
    view.buildingLayer = new cc.Node('BuildingLayer');
    view.iconLabel = { node: new cc.Node('IconLabel'), string: '', enabled: true, color: null };
    // 数字的静止基准是 prefab 的 0.95，不是 1 —— 桩不还原就永远测不出「弹完掉回 100%」。
    view.iconLabel.node.setScale(PRICE_LABEL_SCALE, PRICE_LABEL_SCALE, 1);
    view.healthBar = bar();
    view.cooldownBar = bar();
    view.buildingLayer.setPosition(0, 15.101, 0);
    view.node.setPosition(300, 200, 0);
    view.respawnBadge = new cc.Node('RespawnBadge');
    view.respawnBadge.active = false;
    return view;
}

/** 可开发空地（`canDevelop = true`、还没建筑），价格 `COST`。 */
function presentation(playerGold: number, now: number): any {
    return {
        state: {
            id: 7, owner: 'player', state: 'developable', building: 'none', tier: 0,
            hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
            developmentCost: COST, tileType: null, developmentResolved: false,
            neutralResourceId: null, cardId: null, constructionRemainingSeconds: 0,
        },
        canDevelop: true,
        playerGold,
        cooldown: null,
        now,
        captainRespawn: null,
    };
}

test('弹跳倍率是纯函数：0 → 1、中点是峰值、越界 / 脏值一律回 1', () => {
    const { load } = loadViews();
    const mod = load('./ZCHexView');
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9;

    assert.equal(mod.ZC_HEX_PRICE_PULSE_SECONDS, 0.26, '与文档 / 用例同值');
    assert.ok(mod.ZC_HEX_PRICE_PULSE_PEAK > 1, '峰值必须真的放大');
    assert.equal(mod.zcPricePulseScale(0), 1, '起点不动');
    assert.ok(near(mod.zcPricePulseScale(0.5), mod.ZC_HEX_PRICE_PULSE_PEAK), '中点是峰值');
    // 半波：两侧对称回到 1
    assert.ok(near(mod.zcPricePulseScale(0.25), mod.zcPricePulseScale(0.75)), '左右对称');
    assert.ok(mod.zcPricePulseScale(0.1) > 1, '起来就是放大，不是先缩小');
    assert.equal(mod.zcPricePulseScale(1), 1, '结束必须落在 1');
    assert.equal(mod.zcPricePulseScale(-0.2), 1);
    assert.equal(mod.zcPricePulseScale(1.4), 1);
    assert.equal(mod.zcPricePulseScale(Number.NaN), 1);
});

test('真跑 render：金币由不足转充足 ⇒ 数字弹一次，播完精确落回 1', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const node = view.iconLabel.node;
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;

    // ① 买不起：不弹
    view.render(presentation(COST - 1, 1));
    assert.equal(view.isPricePulsing(), false, '金币不够时不许弹');
    assert.equal(node.scale.x, PRICE_LABEL_SCALE);

    // ② 够了 ⇒ 上升沿触发
    view.render(presentation(COST, 1.1));
    assert.equal(view.isPricePulsing(), true, '金币刚好够那一拍要弹');
    assert.equal(node.scale.x, PRICE_LABEL_SCALE, '触发这一拍只是起点，还停在静止基准');

    // ③ 逐帧推进：中点最大
    assert.equal(view.advancePricePulse(1.1 + 0.13), true);
    assert.ok(near(node.scale.x, PRICE_LABEL_SCALE * load('./ZCHexView').ZC_HEX_PRICE_PULSE_PEAK),
        `中点应是「静止基准 × 峰值」，实际 ${node.scale.x}`);
    assert.equal(node.scale.y, node.scale.x, '两轴同值，数字不变形');
    assert.equal(node.scale.z, 1);

    // ④ 播完 ⇒ 出队 + 落回 1
    assert.equal(view.advancePricePulse(1.1 + 0.26), false, '到点即结束');
    assert.equal(view.isPricePulsing(), false);
    assert.equal(node.scale.x, PRICE_LABEL_SCALE, '播完必须精确回到静止基准 0.95（否则 95% 的需求被脉冲吃掉）');

    // ⑤ 一直够 / 又渲染一次 ⇒ 不重复弹
    view.render(presentation(COST + 100, 2));
    assert.equal(view.isPricePulsing(), false, '一直买得起不许反复弹');
});

test('首帧就买得起不弹（开局整场齐跳），花钱退回不够再涨回来才算一次切换', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);

    // 首帧 null → true：只记基线
    view.render(presentation(COST + 500, 1));
    assert.equal(view.isPricePulsing(), false, '首帧只记基线，不许弹');

    // 花钱花到不够（true → false）：不弹（需求只讲「切换成可购买」）
    view.render(presentation(0, 1.2));
    assert.equal(view.isPricePulsing(), false, '变穷不弹');

    // 再攒够（false → true）：这是一次真的状态切换
    view.render(presentation(COST, 1.4));
    assert.equal(view.isPricePulsing(), true, '从买不起变成买得起要弹');
});

test('只有可开发格的价格弹；渲染世界把它挂进逐帧集合推完即出队', () => {
    const view = readSource('assets/script/app/zcds/view/ZCHexView.ts');
    // 触发点在 `renderContent` 里，且 `priced` 排掉塔价（塔另有一套 `towerAffordable`）。
    assert.match(view, /this\.watchPricePulse\(!towerItem && effectiveCanDevelop, affordable, now\)/);
    assert.match(view, /wasAffordable !== false\) return;/, '只认 false → true 的上升沿');
    assert.match(view, /node\.setScale\(scale, scale, 1\)/, '动的是 `IconLabel` 节点');

    const world = readSource('assets/script/app/zcds/view/ZCGameRenderWorld.ts');
    assert.match(world, /private readonly pricePulseHexes = new Set<number>\(\)/);
    assert.match(world, /if \(view\.isPricePulsing\(\)\) this\.pricePulseHexes\.add\(state\.id\)/);
    assert.match(world, /this\.renderPricePulses\(frame\)/, '每帧推进（0.15s 静态刷新播不出 0.26s 的弹跳）');
    assert.match(world, /if \(!view \|\| !view\.advancePricePulse\(now\)\) this\.pricePulseHexes\.delete\(hexId\)/);
    assert.match(world, /this\.pricePulseHexes\.clear\(\)/, '换局必须清集合');
});
