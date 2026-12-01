/**
 * 中立资源地块的两个「未激活」表现（2026-11-30 第 75 批）。
 *
 * 需求（用户原话）：
 *  1. 「中立资源地块 强化门 增加一个未激活的状态 使用对应图片的 gray 状态」；
 *  2. 「未激活的中立资源地块统一更换成 monster_ice 的贴图，激活后再回归占据玩家的颜色和透明地块的颜色」。
 *     （第 80 批按新需求把这张贴图换成了 `lock_gride`，判据不变。）
 *
 * 两条都卡在同一个判据上：**怎么算「未激活」**。资源点的「已领取」标记不在同一个字段上 ——
 *  · 金币 / 金矿 / 宝箱 / 号角 / 衍生地块 / 野怪：领取时 `neutralResourceId` 被清空；
 *  · 强化门 / 传送门：领取后**仍保留** id（要用它继续画冷却进度），标记落在 `neutralFeature.claimed`。
 * 所以判据必须是「有 id **且** 没 claimed」，只看 id 会把已激活的门永远当成未激活。
 *
 * 另外一条隐性约束（下面 ③ 专门钉住）：冰面必须写**纯白**。中立格的阵营色 alpha 恒 0，
 * 而 `setSprite` 在 `color.a === 0` 时直接停用 Sprite ⇒ 照搬 tint 等于冰面一张都不显示，
 * 症状是「改完跟没改一样」。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';
import { ZCPvpTileType } from '../assets/script/app/zcds/model/ZCPvpTileRules';
import {
    installZCNeutralTestCatalog, ZC_TEST_ITEM, ZC_TEST_NEUTRAL_RESOURCE_ROWS,
} from './helpers/zcds-neutral-catalog';
import { assetExists } from './helpers/asset-paths';
import { readPngAlphaBox } from './helpers/png-alpha';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);

/** `neutralEnhanceGate` 行（四张门各一行；测试只要 `add` 够用，其它靠名字断言覆盖）。 */
const GATE_ROWS: ReadonlyArray<Record<string, unknown>> = [
    {
        id: 101, effectType: 1, value: 2, scale: 0, hpRate: 0,
        windowSeconds: 0, cooldownSeconds: 0,
        attackSpeedMultiplier: 0, moveMultiplier: 0, damageMultiplier: 0,
    },
];
/** 固定强化门资源项（`resourceType=7`，引用 101 号门 ⇒ effect = add）。 */
const ZC_TEST_GATE_ITEM = 1400501;

installZCNeutralTestCatalog([
    ...ZC_TEST_NEUTRAL_RESOURCE_ROWS,
    { groupId: 14005, id: ZC_TEST_GATE_ITEM, groupName: '强化门', resourceType: 7, weight: 10000, param: { gateIds: [101] }, icon: null },
], GATE_ROWS);

/** 与其它 zcds 视图用例同款：补齐 prefab 上全部必填引用，缺一个就是空指针。 */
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

/** 格子表现入参；`claimed` 决定「激活 / 未激活」，`owner` 决定地块色。 */
function hexPresentation(neutralResourceId: number | null, claimed: boolean, owner = 'neutral'): any {
    return {
        state: {
            id: 1, owner, state: 'occupiable', building: 'none', tier: 0,
            hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
            developmentCost: 25, tileType: null, developmentResolved: false,
            neutralResourceId, cardId: null,
            neutralFeature: { claimed, effect: 'add' },
        },
        canDevelop: false,
        playerGold: 0,
        cooldown: null,
        now: 0,
    };
}

/** 假的图集：键与 `image/map-resource` 里的文件名一一对应（真图存在性由 ④ 单独验）。 */
function artMap(): Map<string, { name: string }> {
    const keys = ['gate', 'lock_gride', 'gold'];
    for (const effect of ['add', 'multiply', 'enlarge', 'shrink']) keys.push(`gate_${effect}`, `gate_${effect}_gray`);
    return new Map(keys.map((key) => [key, { name: key }]));
}

test('未激活判据：两类资源点的「已领取」标记不在同一个字段上', () => {
    const { zcNeutralResourceInactiveOf } = loadViews().load('./ZCHexView');
    // 没有资源点 ⇒ 不适用（按「已激活」处理，地块走常规底图）
    assert.equal(zcNeutralResourceInactiveOf(null, undefined), false);
    assert.equal(zcNeutralResourceInactiveOf(undefined, undefined), false);
    assert.equal(zcNeutralResourceInactiveOf(0, undefined), false);
    // 金币这类：没有 neutralFeature，靠「清空 id」表示领取
    assert.equal(zcNeutralResourceInactiveOf(ZC_TEST_ITEM.Gold, undefined), true, '有 id 就是未激活');
    assert.equal(zcNeutralResourceInactiveOf(ZC_TEST_ITEM.Gold, false), true);
    // 门这类：领取后 id 还在，必须看 claimed
    assert.equal(zcNeutralResourceInactiveOf(ZC_TEST_GATE_ITEM, false), true, '没 claimed ⇒ 未激活');
    assert.equal(zcNeutralResourceInactiveOf(ZC_TEST_GATE_ITEM, true), false,
        '🔴 只看 id 会把已激活的门永远当成未激活（灰门 + 冰面收不回来）');
});

test('强化门图标键：未激活走 `<彩色名>_gray`，激活后回彩色名（只换名字，不做 tint）', () => {
    const { zcGateIconKeyOf } = loadViews().load('./ZCHexView');
    assert.equal(zcGateIconKeyOf('add', true), 'gate_add_gray');
    assert.equal(zcGateIconKeyOf('add', false), 'gate_add');
    assert.equal(zcGateIconKeyOf('multiply', true), 'gate_multiply_gray');
    assert.equal(zcGateIconKeyOf('enlarge', true), 'gate_enlarge_gray');
    assert.equal(zcGateIconKeyOf('shrink', true), 'gate_shrink_gray');
    for (const effect of ['add', 'multiply', 'enlarge', 'shrink'] as const) {
        assert.notEqual(zcGateIconKeyOf(effect, true), zcGateIconKeyOf(effect, false),
            `${effect} 的两态必须是两张不同的图`);
    }
});

test('未激活的强化门：灰版门 + 冰面地块（冰面必须纯白，否则被中立 alpha 0 关掉）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const art = artMap();
    view.setNeutralResourceFrames(art);

    view.render(hexPresentation(ZC_TEST_GATE_ITEM, false));

    assert.equal(view.iconSprite.spriteFrame, art.get('gate_add_gray'), '未激活的门画灰图');
    assert.equal(view.tileSprite.spriteFrame, art.get('lock_gride'), '未激活的中立资源格铺未解锁地块图');
    // 🔴 纯白：中立格 tint 的 alpha 是 0，`setSprite` 会直接停用 Sprite（症状 = 改完跟没改一样）
    assert.equal(view.tileSprite.enabled, true, '冰面必须真的画出来');
    assert.equal(view.tileSprite.color.a, 255, '冰面不能被中立色（alpha 0）盖掉');
    assert.equal(view.tileSprite.color.r, 255);
});

test('激活后：门回彩色、地块回占据玩家的颜色（不再铺冰面）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const art = artMap();
    view.setNeutralResourceFrames(art);

    view.render(hexPresentation(ZC_TEST_GATE_ITEM, false));
    assert.equal(view.tileSprite.spriteFrame, art.get('lock_gride'), '判据前提：本来铺的是未解锁地块图');

    view.render(hexPresentation(ZC_TEST_GATE_ITEM, true, 'player'));

    assert.equal(view.iconSprite.spriteFrame, art.get('gate_add'), '激活后回彩色门图');
    assert.equal(view.tileSprite.spriteFrame, view.tileFrame, '地块回常规底图');
    // 领地填色的 alpha 是 `TERRITORY_FILL_ALPHA`（不是 255），只断言「有色且不是中立的全透明」。
    assert.ok(view.tileSprite.color.a > 0, '占据玩家后地块要有颜色（不能还停在中立的全透明）');
    assert.notEqual(view.tileSprite.color.a, 0);
    assert.equal(view.tileSprite.enabled, true);
});

test('非门的中立资源点同样铺冰面（领取后 id 被清空 ⇒ 自动回常规底图）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const art = artMap();
    view.setNeutralResourceFrames(art);

    view.render(hexPresentation(ZC_TEST_ITEM.Gold, false));
    assert.equal(view.tileSprite.spriteFrame, art.get('lock_gride'), '金币宝箱格也要铺未解锁地块图');

    view.render(hexPresentation(null, false));
    assert.equal(view.tileSprite.spriteFrame, view.tileFrame, 'id 清空 = 已领取 ⇒ 回常规底图');
});

test('灰图缺失时退回彩色门图，绝不把格子画成空白', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const colored = { name: 'gate_add' };
    const locked = { name: 'lock_gride' };
    // 故意不给 `gate_add_gray`（美术漏交 / 改名）
    view.setNeutralResourceFrames(new Map([['gate_add', colored], ['lock_gride', locked]]));

    view.render(hexPresentation(ZC_TEST_GATE_ITEM, false));

    assert.equal(view.iconSprite.spriteFrame, colored, '宁可少一个状态，也不能画成空白');
});

test('资源存在性：四张灰门图 + 未解锁地块图都在 image/map-resource（改名/漏交会在这里红）', () => {
    for (const effect of ['add', 'multiply', 'enlarge', 'shrink']) {
        assert.ok(assetExists(`image/map-resource/gate_${effect}.png`), `缺 gate_${effect}.png`);
        assert.ok(assetExists(`image/map-resource/gate_${effect}_gray.png`), `缺 gate_${effect}_gray.png`);
    }
    assert.ok(assetExists('image/map-resource/lock_gride.png'), '缺 lock_gride.png');
});

/**
 * 第 80 批：`lock_gride` 与 `monster_ice` 的**导入格式不同**（`trimType` 一个 `none` 一个 `auto`，
 * 前者帧 = 整张画布 128×117，后者帧 = 裁剪盒 125×93 + `offsetY 12`），
 * 但铺在 `TileBackground` 上必须**一模一样** —— 换图只许换颜色，不许改大小、不许位移。
 *
 * 判据不是「看起来差不多」，而是把引擎的算式抄一遍对拍：
 * `TileBackground` 的 `Sprite.trim` 是 **false**（prefab 里 `_isTrimmedMode: false`），
 * 引擎在 `simple.ts / updateVertexData` 里走的那条分支**只用 `originalSize`**：
 *   `scale = 内容尺寸 / originalSize`，顶点 = `裁剪边 × scale − 半个内容尺寸`
 * ⇒ `rect` / `offset` 被 `trimmedBorder` 反向抵消，两种 `trimType` 映射到节点空间的
 * **仿射变换完全相同**。于是「同一张像素」落在同一处，唯一的变量就是画什么图。
 *
 * 🔴 这条一旦红，说明有人把 `TileBackground` 的 `trim` 打开了 ——
 * 那 `lock_gride` 会被竖着拉 1.28 倍（93 → 119）、`monster_ice` 不变，两块地块一大一小。
 */
test('格式一致：换 lock_gride 不改任何几何（画布 / alpha 盒 / 节点映射逐项相同）', () => {
    const metaOf = (name: string): any => JSON.parse(readFileSync(
        `assets/bundles/battle/image/map-resource/${name}.png.meta`, 'utf8')).subMetas.f9941.userData;
    const pngOf = (name: string) => readPngAlphaBox(`assets/bundles/battle/image/map-resource/${name}.png`);

    // 前提①：prefab 里 `TileBackground` 是 CUSTOM 130×119 且 `trim` 关着（写死判据，不靠记忆）
    const prefab = JSON.parse(readFileSync('assets/bundles/battle/ui/ZCGameHex.prefab', 'utf8'));
    const node = prefab.find((o: any) => o.__type__ === 'cc.Node' && o._name === 'TileBackground');
    const comps = node._components.map((c: any) => prefab[c.__id__]);
    const ui = comps.find((c: any) => c.__type__ === 'cc.UITransform');
    const sprite = comps.find((c: any) => c.__type__ === 'cc.Sprite');
    assert.equal(sprite._sizeMode, 0, 'TileBackground 必须是 CUSTOM：尺寸由 prefab 写死，不跟贴图走');
    assert.equal(sprite._isTrimmedMode, false,
        '🔴 trim 打开后引擎改走 trimmedBorder 分支 ⇒ lock_gride 会被竖向拉伸，两块地块一大一小');
    const cw = ui._contentSize.width;
    const ch = ui._contentSize.height;

    // 前提②：两张图是**同一张画布**，且可见内容落在同一个 alpha 盒里（逐像素量，不看 meta）
    const iceBox = pngOf('monster_ice');
    const lockBox = pngOf('lock_gride');
    assert.deepEqual(
        { w: lockBox.width, h: lockBox.height, l: lockBox.left, b: lockBox.bottom, r: lockBox.right, t: lockBox.top },
        { w: iceBox.width, h: iceBox.height, l: iceBox.left, b: iceBox.bottom, r: iceBox.right, t: iceBox.top },
        'lock_gride 与 monster_ice 的画布 / 可见内容盒必须逐项相同（128×117，内容 125×93 靠上）');
    assert.equal(lockBox.width, 128);
    assert.equal(lockBox.height, 117);

    // 判据：`trim = false` 分支只用 originalSize ⇒ 两张帧的 texel → 节点空间映射完全一致
    const mapOf = (d: any) => ({
        sx: cw / d.rawWidth,
        sy: ch / d.rawHeight,
        appX: cw * 0.5,
        appY: ch * 0.5,
    });
    const iceMap = mapOf(metaOf('monster_ice'));
    const lockMap = mapOf(metaOf('lock_gride'));
    assert.deepEqual(lockMap, iceMap, '两种 trimType 的映射系数必须相同（都由 originalSize 决定）');

    /** 一个 texel 在节点空间的落点（画布左下为原点）。换图后同一个像素必须落在同一个点。 */
    const nodeX = (map: any, x: number) => x * map.sx - map.appX;
    const nodeY = (map: any, y: number) => y * map.sy - map.appY;
    for (const [x, y] of [[iceBox.left, iceBox.bottom], [iceBox.right, iceBox.top], [0, 0], [128, 117]]) {
        assert.ok(Math.abs(nodeX(lockMap, x) - nodeX(iceMap, x)) < 1e-9, `x=${x} 位移了`);
        assert.ok(Math.abs(nodeY(lockMap, y) - nodeY(iceMap, y)) < 1e-9, `y=${y} 位移了`);
    }
    // 顺带把「六边面靠上、底部留 24px」这个既有观感钉住：内容底边在节点中心下方约 35px
    const contentBottom = nodeY(iceMap, iceBox.bottom);
    assert.ok(contentBottom < -30 && contentBottom > -40, `底部留白应让内容底边落在 −35px 附近，实测 ${contentBottom.toFixed(2)}`);
});
