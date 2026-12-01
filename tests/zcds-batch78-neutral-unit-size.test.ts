/**
 * 第 78 批：中立资源格上的兵种，大小要与**卡牌默认体型**一致。
 *
 * 用户原话：「中立资源中兵种的大小应该和卡牌默认大小一致」（配图：资源格上的兵明显小一圈）。
 *
 * 真因：两条路径各有一套口径。
 *   · 战场卡牌（`ZCUnitView.applyVisualSize`）：`69.4 / 骨架 canvas 高 × prefabSize`
 *   · 中立资源格（旧 `ZCHexView.RESOURCE_UNIT_TARGET_HEIGHT`）：`48.6 / canvas 高`（**不乘 prefabSize**）
 * ⇒ 恒定只有战场上的 70%，而且丢掉了策划给每个兵种的体型差（`pvpCard.prefabSize`）。
 *
 * 判据钉四件事：
 *  1. 资源格上的兵缩放 = 战场公式（同一个 `ZC_SPINE_CANVAS_TARGET_HEIGHT`、同一个 `prefabSize`）；
 *  2. `prefabSize` 非法（0 / NaN / 缺省）一律按 1 —— 乘 0 会让兵整只消失且零日志；
 *  3. 体型系数变了必须重建节点（缩放只在建节点那一次写）；
 *  4. 源码锚点：`48.6` / `RESOURCE_UNIT_TARGET_HEIGHT` 已彻底消失，渲染层真的把 `card.prefabSize` 传下来。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';
import { installZCNeutralTestCatalog, ZC_TEST_ITEM } from './helpers/zcds-neutral-catalog';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);
installZCNeutralTestCatalog();

/** 豌豆射手的骨架 canvas 高（35 套单位里最高的一档，`zcds-resource-unit-preview` 同源）。 */
const CANVAS_HEIGHT = 916.29;

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

function stubHexView(load: (name: string) => any, cc: any): any {
    const view = new (load('./ZCHexView').ZCHexView)();
    const node = () => new (cc.Node as any)();
    const sprite = () => ({ node: node(), enabled: true, spriteFrame: null, color: null });
    for (const key of ['tileSprite', 'buildingSprite', 'iconSprite', 'priceIcon']) view[key] = sprite();
    view.groundGlow = { ...sprite(), color: { r: 255, g: 255, b: 255, a: 180 }, customMaterial: null };
    for (const key of ['tileFrame', 'mineIconFrame', 'barracksIconFrame', 'mysteryFrame',
        'mineFrame', 'ruinsFrame', 'enemyDevelopFrame',
        'goldResourceFrame', 'mineResourceFrame', 'chestResourceFrame']) view[key] = { name: key };
    for (const key of ['buildingLayer', 'healthBar', 'cooldownBar']) {
        view[key] = { node: node(), progress: 0, active: false };
    }
    view.iconLabel = { node: node(), string: '', enabled: true, color: null };
    return view;
}

/** 骨骼 prefab 桩：根节点 + 固定子节点 `spine`（与真 prefab 同构，视图会校验）。 */
function spinePrefab(load: (name: string) => any, cc: any, name = '豌豆射手', canvasHeight = CANVAS_HEIGHT): any {
    const played: Array<{ clip: string; loop: boolean }> = [];
    const make = () => {
        const root = new (cc.Node as any)();
        const spine = new (cc.Node as any)('spine');
        spine.setParent(root);
        const skeleton = {
            node: spine,
            playing: null as string | null,
            skeletonData: {
                getRuntimeData: () => ({
                    y: -90,
                    height: canvasHeight,
                    animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }],
                }),
            },
            setAnimation(_track: number, clip: string, loop: boolean) {
                played.push({ clip, loop });
                this.playing = clip;
                return { trackTime: 0 };
            },
        };
        spine.getComponent = (type: any) => {
            if (type === cc.sp?.Skeleton || type?.name === 'Skeleton') return skeleton;
            if (type === cc.UITransform) return { width: 900, height: canvasHeight, anchorX: 0.4, anchorY: 0.1 };
            return null;
        };
        root.getComponent = () => null;
        root.name = name;
        return root;
    };
    return { name, make, played };
}

function resourceHex(): never {
    return {
        id: 7, owner: 'neutral', state: 'occupiable', building: 'none', tier: 0,
        hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
        developmentCost: 25, tileType: null, developmentResolved: false,
        neutralResourceId: ZC_TEST_ITEM.Unit, cardId: null,
    } as never;
}

function renderUnitCap(view: any): any[] {
    view.render({ state: resourceHex(), canDevelop: false, playerGold: 0, cooldown: null, now: 0 });
    // ⚠️ 必须拷贝：`resourceUnitNodes` 是视图自己持有的数组，重建时会被 `length = 0` 原地清空，
    // 拿引用会在下一次重建后被悄悄改写（`before[0] === after[0]` 的假红就这么来的）。
    return [...(view.resourceUnitNodes as any[])];
}

test('中立资源格上的兵 = 战场公式：69.4 / canvas × prefabSize（不是旧的 48.6 口径）', () => {
    const { load, cc } = loadViews();
    const target = load('./ZCUnitView').ZC_SPINE_CANVAS_TARGET_HEIGHT;
    const view = stubHexView(load, cc);
    const prefab = spinePrefab(load, cc);

    // 表里 `prefabSize` 留空 / 填 1 的兵：就是「归一后的标准体型」。
    view.setResourceUnits('68001', prefab as never, 1, null, 1);
    const [one] = renderUnitCap(view);
    assert.ok(near(one.scale.x, target / CANVAS_HEIGHT),
        `应按战场口径归一（期望 ${target / CANVAS_HEIGHT}，实际 ${one.scale.x}）`);
    assert.equal(one.scale.y, one.scale.x, '等比：两轴同值');
    // 反向判据：旧口径必须绝迹，否则「站在资源点上小一圈」会原样复现。
    assert.ok(!near(one.scale.x, 48.6 / CANVAS_HEIGHT), '不能退回 48.6 的格内目标高度口径');
    assert.ok(one.scale.x > 48.6 / CANVAS_HEIGHT, '必须比旧口径更大（旧值只有 70%）');
});

test('prefabSize 真的乘进来：1.2 的兵比 1.0 的兵大 20%，与卡牌默认体型同步', () => {
    const { load, cc } = loadViews();
    const target = load('./ZCUnitView').ZC_SPINE_CANVAS_TARGET_HEIGHT;
    const view = stubHexView(load, cc);
    const prefab = spinePrefab(load, cc);

    view.setResourceUnits('68001', prefab as never, 1, null, 1.2);
    const [big] = renderUnitCap(view);
    assert.ok(near(big.scale.x, target / CANVAS_HEIGHT * 1.2),
        `期望 ${target / CANVAS_HEIGHT * 1.2}，实际 ${big.scale.x}`);
    // 与「战场单位视图」同一算式 ⇒ 这就是「和卡牌默认大小一致」的定义。
    const cardPath = target / CANVAS_HEIGHT * 1.2;
    assert.equal(big.scale.x, cardPath, '两边必须逐位相等，不能只是「差不多大」');
});

test('prefabSize 非法值一律按 1：乘 0 会让兵整只消失且零日志', () => {
    const { load, cc } = loadViews();
    const target = load('./ZCUnitView').ZC_SPINE_CANVAS_TARGET_HEIGHT;
    const view = stubHexView(load, cc);
    const prefab = spinePrefab(load, cc);
    view.setResourceUnits('68001', prefab as never, 1, null, 1);
    view.render({ state: resourceHex(), canDevelop: false, playerGold: 0, cooldown: null, now: 0 });

    for (const bad of [0, -2, Number.NaN, undefined]) {
        view.setResourceUnits('68001', prefab as never, 1, null, bad as number);
        const [node] = renderUnitCap(view);
        assert.ok(near(node.scale.x, target / CANVAS_HEIGHT),
            `prefabSize=${String(bad)} 应按 1 处理，实际 ${node.scale.x}`);
        assert.ok(node.scale.x > 0, '任何情况下都不能缩成 0');
    }
});

test('体型系数变了要重建节点（缩放只在建节点那一次写）', () => {
    const { load, cc } = loadViews();
    const target = load('./ZCUnitView').ZC_SPINE_CANVAS_TARGET_HEIGHT;
    const view = stubHexView(load, cc);
    const prefab = spinePrefab(load, cc);

    view.setResourceUnits('68001', prefab as never, 2, null, 1);
    const before = renderUnitCap(view);
    assert.equal(before.length, 2);
    assert.ok(near(before[0].scale.x, target / CANVAS_HEIGHT));

    // 同一个 prefab、同一个数量，只改体型 ⇒ 必须重建，否则停在旧尺寸（零日志）。
    view.setResourceUnits('68001', prefab as never, 2, null, 1.5);
    const after = renderUnitCap(view);
    assert.equal(after.length, 2);
    assert.notEqual(after[0], before[0], '体型变了必须重建节点');
    assert.ok(near(after[0].scale.x, target / CANVAS_HEIGHT * 1.5),
        `重建后应按新体型，实际 ${after[0].scale.x}`);
});

test('源码锚点：旧的「格内目标高度」彻底删掉，渲染层把 card.prefabSize 传下来', () => {
    const hex = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    assert.ok(!hex.includes('RESOURCE_UNIT_TARGET_HEIGHT'), '旧的格内目标高度常量必须删干净');
    // 注释里允许出现 48.6（写「旧口径是 48.6，所以只有 70%」这种对照），但不许再被赋给任何常量。
    assert.ok(!/=\s*48\.6\b/.test(hex), '48.6 不许再被赋给常量 / 变量');
    // 归一必须用共享常量 + 视图持有的 prefabSize，而不是另立一个数。
    assert.match(hex, /ZC_SPINE_CANVAS_TARGET_HEIGHT \/ canvasHeight \* this\.resourceUnitPrefabSize/);

    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    const call = world.slice(world.indexOf('view.setResourceUnits('));
    assert.match(call.slice(0, 300), /unitPrefabSize/, 'setResourceUnits 必须收到体型系数');
    assert.match(world, /const unitPrefabSize = card \? card\.prefabSize : 1;/,
        '体型系数要取卡目录的 `prefabSize`（与战场同一列）');
});
