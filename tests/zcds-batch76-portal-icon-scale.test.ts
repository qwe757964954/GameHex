/**
 * 战斗里「弹簧」（传送门 `portal`）的图标再缩小 85%（2026-11-30 第 76 批）。
 *
 * 需求原话：「战斗中立资源的弹簧 缩小成 85%」。
 *
 * 先量再改（不然很容易改错方向）：传送门**本来就已经**吃 `NEUTRAL_FEATURE_ICON_SCALE = 0.85`
 * —— 它不是「忘了缩」，而是「同样缩了 85% 看起来还是比门大一圈」。原因是 0.85 按**画布**缩，
 * 各图可见内容的占比差很多（alpha 包围盒占 128 画布）：
 *   horn 90% / **portal 76%（可见 106×118）** / gate_add 63%（116×89） / mine 45% / chest 40% / gold 27%
 * ⇒ 需求要的是「相对现在再 ×0.85」，实得 `0.85 × 0.85 ≈ 0.7225`。
 *
 * 所以判据有两条，缺一条就会改歪：
 *  ① 传送门 = 0.7225（相对上一版真的小了 15%）；
 *  ② **别的资源一个都没动**（门仍 0.85、金币仍 1.0）—— 这条防的是「顺手全局缩」。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';
import {
    installZCNeutralTestCatalog, ZC_TEST_ITEM, ZC_TEST_NEUTRAL_RESOURCE_ROWS,
} from './helpers/zcds-neutral-catalog';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);

const GATE_ITEM = 1400501;
const PORTAL_ITEM = 1400701;
installZCNeutralTestCatalog([
    ...ZC_TEST_NEUTRAL_RESOURCE_ROWS,
    { groupId: 14005, id: GATE_ITEM, groupName: '强化门', resourceType: 7, weight: 10000, param: { gateIds: [101] }, icon: null },
    { groupId: 14007, id: PORTAL_ITEM, groupName: '传送门', resourceType: 9, weight: 10000, param: { range: 6, uses: 3, cooldownSeconds: 10 }, icon: null },
], [{
    id: 101, effectType: 1, value: 2, scale: 0, hpRate: 0,
    windowSeconds: 0, cooldownSeconds: 0,
    attackSpeedMultiplier: 0, moveMultiplier: 0, damageMultiplier: 0,
}]);

/** 目标值：趣味资源基准 0.85 × 传送门再压 0.85。 */
const PORTAL_SCALE = 0.85 * 0.85;
const FEATURE_SCALE = 0.85;

function stubHexView(load: (name: string) => any, cc: any, bar: () => any): any {
    const view = new (load('./ZCHexView').ZCHexView)();
    const sprite = () => ({ node: new cc.Node(), enabled: true, spriteFrame: null, color: null });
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
    return view;
}

/** 128×128 的帧（`resourceIconScale` 此时为 1，缩放只剩「基准 × 逐键倍率」两个因子）。 */
const FRAME_128 = { name: 'portal', originalSize: { width: 128, height: 128 } };

const near = (actual: number, expected: number, eps = 1e-6): boolean => Math.abs(actual - expected) <= eps;

test('传送门图标倍率：0.85 基准再压 0.85，其它资源一个都不动', () => {
    const { zcNeutralResourceIconScale } = loadViews().load('./ZCHexView');

    // ① 弹簧：相对上一版（0.85）再小 15%
    assert.ok(near(zcNeutralResourceIconScale('portal', FRAME_128, true), PORTAL_SCALE),
        `传送门应为 ${PORTAL_SCALE}，实际 ${zcNeutralResourceIconScale('portal', FRAME_128, true)}`);
    // ② 反向：门 / 金币宝箱 / 衍生地块都不许被顺手改
    for (const visual of ['gate', 'gold', 'chest', 'mine', 'extension', 'horn']) {
        assert.ok(near(zcNeutralResourceIconScale(visual, FRAME_128, true), FEATURE_SCALE),
            `${visual} 必须仍是 ${FEATURE_SCALE}`);
    }
    // 没有 neutralFeature 的资源（金币宝箱格没有 feature）保持原尺寸
    assert.ok(near(zcNeutralResourceIconScale('gold', FRAME_128, false), 1));
    // 大图仍然先按 128 归一，再乘两个倍率（三个因子缺一个都会漂）
    const big = { originalSize: { width: 230, height: 230 } };
    assert.ok(near(zcNeutralResourceIconScale('portal', big, true), (128 / 230) * PORTAL_SCALE));
    assert.equal(zcNeutralResourceIconScale(null, null, true), FEATURE_SCALE, '取不到帧时 `resourceIconScale` 为 1');
});

test('真跑 render：棋盘上的弹簧节点缩放 = 0.7225，门仍是 0.85', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const art = new Map<string, unknown>([
        ['portal', FRAME_128],
        ['monster_ice', { name: 'monster_ice' }],
        ['gate_add', { name: 'gate_add', originalSize: { width: 128, height: 128 } }],
    ]);
    view.setNeutralResourceFrames(art);
    view.setPortalUses(3);

    const presentation = (neutralResourceId: number): any => ({
        state: {
            id: 1, owner: 'neutral', state: 'occupiable', building: 'none', tier: 0,
            hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
            developmentCost: 25, tileType: null, developmentResolved: false,
            neutralResourceId, cardId: null,
            neutralFeature: { claimed: false, effect: 'add', readyAt: 0, windowUntil: 0, insideUnitIds: [], usesRemaining: 3 },
        },
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    });

    view.render(presentation(PORTAL_ITEM));
    assert.equal(view.iconSprite.spriteFrame, art.get('portal'), '判据前提：画的是弹簧');
    assert.ok(near(view.iconSprite.node.scale.x, PORTAL_SCALE),
        `棋盘上的弹簧实际缩放 ${view.iconSprite.node.scale.x}`);
    assert.ok(near(view.iconSprite.node.scale.y, PORTAL_SCALE));

    view.render(presentation(GATE_ITEM));
    assert.ok(near(view.iconSprite.node.scale.x, FEATURE_SCALE),
        `门不能被一起缩小，实际 ${view.iconSprite.node.scale.x}`);
    // 语义判据：两态差的就是那 15%，不是「门变大了」也不是「全都小了」
    assert.ok(near(PORTAL_SCALE / FEATURE_SCALE, 0.85));
});

test('传送门是唯一登记了附加倍率的资源（防止有人往表里塞别的键）', () => {
    const source = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    const table = source.match(/NEUTRAL_RESOURCE_ICON_RATIO[^=]*=\s*\{([\s\S]*?)\};/);
    assert.ok(table, '常量表必须存在');
    const keys = Array.from(table![1].matchAll(/(\w+):\s*0?\.\d+/g)).map((m) => m[1]);
    assert.deepEqual(keys, ['portal'], `附加倍率表当前只应登记 portal，实际 ${keys.join(',')}`);
});
