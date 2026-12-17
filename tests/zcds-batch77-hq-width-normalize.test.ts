/**
 * 第 77 批：建筑外观「按基准宽归一化」（只登记主城，美术不出新图）。
 *
 * 用户原话：「单独一批做 ，动 applyBuildingScale，美术不出新图」
 * —— 承接 §84.4 留下的那半句「或改成『按基准宽归一化』（要动 `applyBuildingScale`，
 * 那是单一写入口 + 有 golden 卡着，单独一批做）」。
 *
 * 症状回顾：`BuildingIcon` 的 `_sizeMode` 是 `TRIMMED(1)`，换帧会把节点 `contentSize`
 * 覆写成新帧裁剪矩形 ⇒ 同一个 `BUILDING_ICON_SCALE = 0.612`：
 *   `hq-base`  103×121 → ≈63×74
 *   `base_main` 174×155 → ≈106×95  （宽 ×1.69）
 *
 * 判据钉四件事：
 *  1. 纯函数 `zcBuildingWidthRatio`：等于「基准宽 ÷ 帧裁剪宽」，没登记/取不到宽 ⇒ 1；
 *  2. 基准宽 103 是**从 `hq-base.png.meta` 读出来的真值**，不是拍脑袋写的；
 *  3. 真跑 `render`：主城换成 174 宽的帧 ⇒ 节点缩放 = 0.612 × 103/174；换成 103 的帧 ⇒ 仍是 0.612；
 *     兵营（未登记）任何宽度都不动 —— 这条是防误伤，几十张 `barracks-<卡名>` 靠它保住；
 *  4. 表里只许登记 `hq`（源码锚点），防止有人顺手把其它类型塞进来把存量图一起改尺寸。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);

const EPS = 1e-9;
const near = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= EPS;

/** prefab `ZCGameHex/BuildingIcon` 的 `_lscale` 0.9 × 0.8 × 0.85（同 `zcds-building-icon-scale`）。 */
const BASE_SCALE = 0.612;
/**
 * 类型倍率（`BUILDING_ICON_TYPE_SCALE`）：hq 1.332、mine 1.32、barracks 0.9
 * （2026-12-04「基地的大小要和兵营大小一致」→ 2026-12-09「主城和金矿改大 1.2 倍，兵营统一 0.9」）。
 * 本用例只关心「归一化不能把 unregistered 类型的倍率抹平」，所以三个值都要跟着表走。
 */
const HQ_TYPE_SCALE = 1.332;
const MINE_TYPE_SCALE = 1.32;
const BARRACKS_TYPE_SCALE = 0.9;
/** `hq-base` / `base_main` 的真实裁剪宽（下面用例会从 `.meta` 再核一遍）。 */
const HQ_BASE_WIDTH = 103;
const BASE_MAIN_WIDTH = 174;
const HQ_RATIO = HQ_BASE_WIDTH / BASE_MAIN_WIDTH;

const BUILDING_DIR = 'assets/resources/image/buildings';

function trimmedWidth(name: string): number {
    const meta = JSON.parse(readFileSync(`${BUILDING_DIR}/${name}.png.meta`, 'utf8'));
    return meta.subMetas.f9941.userData.width;
}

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

const DEVELOPED = {
    id: 7, owner: 'player', state: 'developed', building: 'hq', tier: 1,
    hp: 100, maxHp: 100, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
    developmentCost: 25, tileType: null, developmentResolved: true,
    neutralResourceId: null, cardId: null,
} as never;

function presentationOf(state: unknown, over: Record<string, unknown> = {}): any {
    return { state, canDevelop: false, playerGold: 999, cooldown: null, now: 0, ...over };
}

/** 带裁剪矩形的假帧：`_sizeMode = TRIMMED` 真正吃的是 `rect`，宽度归一化就按它算。 */
const frame = (name: string, width: number, height = width): any => ({ name, rect: { width, height } });

test('纯函数：归一化倍率 = 基准宽 ÷ 帧裁剪宽；没登记 / 取不到宽 ⇒ 1', () => {
    const { load } = loadViews();
    const { zcBuildingWidthRatio: ratio, ZC_BUILDING_BASE_WIDTH: table } = load('./ZCHexView');

    assert.equal(table.hq, HQ_BASE_WIDTH, '主城基准宽必须等于 hq-base 的裁剪宽');
    assert.equal(ratio('hq', HQ_BASE_WIDTH), 1, '画的就是基准图 ⇒ 一字不改');
    assert.ok(near(ratio('hq', BASE_MAIN_WIDTH), HQ_RATIO), '换 174 宽的主城图 ⇒ 压到 103/174');
    assert.ok(near(ratio('hq', BASE_MAIN_WIDTH) * BASE_MAIN_WIDTH, HQ_BASE_WIDTH),
        '乘回去必须正好等于基准宽（「按基准宽归一化」的定义式）');

    // 未登记的类型：一律 1（防误伤几十张 barracks-<卡名>）。
    assert.equal(ratio('barracks', 240), 1);
    assert.equal(ratio('mine', 96), 1);
    assert.equal(ratio(null, 174), 1);
    assert.equal(ratio(undefined, 174), 1);
    // 取不到宽度：不能 NaN 也不能把建筑缩没。
    assert.equal(ratio('hq', 0), 1);
    assert.equal(ratio('hq', -3), 1);
    assert.equal(ratio('hq', null), 1);
    assert.equal(ratio('hq', undefined), 1);
});

test('基准宽 103 是真值：从 hq-base.png.meta 读出来，base_main 确实是 174', () => {
    assert.equal(trimmedWidth('hq-base'), HQ_BASE_WIDTH);
    assert.equal(trimmedWidth('base_main'), BASE_MAIN_WIDTH);
    // 反向：两张图宽度本来就不同，才需要归一化（若哪天美术按同宽出图，这条会提醒可以撤掉本批）。
    assert.notEqual(trimmedWidth('hq-base'), trimmedWidth('base_main'));
});

test('真跑 render：主城换 174 宽的图 ⇒ 缩放 × 103/174 × 1.332；换回 103 宽的图 ⇒ ×1.332', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const baseMain = frame('base_main', BASE_MAIN_WIDTH);
    view.setBuildingFrameResolver(() => baseMain);

    view.render(presentationOf(DEVELOPED));
    const node = view.buildingSprite.node;
    assert.equal(view.buildingSprite.spriteFrame, baseMain, '判据前提：这格确实画的是主城外观');
    assert.ok(near(node.scale.x, BASE_SCALE * HQ_RATIO * HQ_TYPE_SCALE),
        `主城外观应按 103/174 归一再乘 1.332（期望 ${BASE_SCALE * HQ_RATIO * HQ_TYPE_SCALE}，实际 ${node.scale.x}）`);
    // 反向判据：不归一就是 §84.4 那个「宽 ×1.69」。
    assert.ok(!near(node.scale.x, BASE_SCALE * HQ_TYPE_SCALE), '不能停在未归一的 0.612 × 1.332（那就是主城偏大的原症状）');
    assert.equal(node.scale.y, node.scale.x, '两轴同值，等比不变形');
    assert.equal(node.scale.z, 1);

    // 换回通用主城图：倍率必须回到 1，不能把上一张图的归一因子留着。
    const hqBase = frame('hq-base', HQ_BASE_WIDTH);
    view.setBuildingFrameResolver(() => hqBase);
    view.render(presentationOf({ ...(DEVELOPED as any), tier: 2 } as never));
    assert.ok(near(node.scale.x, BASE_SCALE * HQ_TYPE_SCALE),
        `换回 103 宽的图应只留类型倍率（期望 ${BASE_SCALE * HQ_TYPE_SCALE}，实际 ${node.scale.x}）`);
});

test('兵营 / 金矿不受影响：未登记类型无论帧多宽都只吃自己的类型倍率（兵营 0.9 / 金矿 1.32）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const wideBarracks = frame('barracks-peashooter', 212);
    view.setBuildingFrameResolver(() => wideBarracks);

    view.render(presentationOf({ ...(DEVELOPED as any), building: 'barracks' } as never));
    const node = view.buildingSprite.node;
    assert.ok(near(node.scale.x, BASE_SCALE * BARRACKS_TYPE_SCALE),
        `兵营不能跟着归一化（存量几十张图靠这条保住），只吃 0.9：${node.scale.x}`);

    view.setBuildingFrameResolver(() => frame('mine', 96));
    view.render(presentationOf({ ...(DEVELOPED as any), building: 'mine' } as never));
    assert.ok(near(node.scale.x, BASE_SCALE * MINE_TYPE_SCALE), `金矿只吃 1.32，实际 ${node.scale.x}`);
});

test('激活弹入 / 复位仍叠在归一化之上；选点阶段与正式对局同尺寸', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const baseMain = frame('base_main', BASE_MAIN_WIDTH);
    view.setBuildingFrameResolver(() => baseMain);
    const normalized = BASE_SCALE * HQ_RATIO * HQ_TYPE_SCALE;
    const node = view.buildingSprite.node;

    // 激活段：隐藏期不显示（倍率 0 时不许被宽度归一化顶出来）。
    const activation = { startedAt: 0, durationSeconds: 10 };
    view.render(presentationOf(DEVELOPED, { activation, now: 0.2 }));
    assert.equal(node.active, false, '卡牌独占视线期间建筑必须隐藏（归一化不能越权把 active 打开）');

    // 结束后复位到「归一化后的基准」，不是 0.612 也不是 1.0。
    view.render(presentationOf(DEVELOPED, { activation: { ...activation }, now: 99 }));
    assert.ok(near(node.scale.x, normalized),
        `激活结束应复位到 ${normalized}，实际 ${node.scale.x}`);
    assert.equal(node.active, true);

    // 池化复用：先当过金矿（不归一），再被拿去选点 —— 类型必须复位成 hq。
    view.setBuildingFrameResolver(() => frame('mine', 96));
    view.render(presentationOf({ ...(DEVELOPED as any), building: 'mine' } as never));
    view.setBuildingFrameResolver(() => baseMain);
    view.renderSpawnSelection({
        sectionOwner: 'player', homeHighlight: false, blocked: false, selectedBy: 'player',
        confirmed: true, resourcePoint: false, resourceId: null,
    } as never);
    assert.ok(near(node.scale.x, normalized),
        `选点阶段的主城必须与正式对局同尺寸（期望 ${normalized}，实际 ${node.scale.x}）`);
});

test('归一化表只登记 hq（源码锚点，防止顺手塞别的类型把存量图一起改尺寸）', () => {
    const source = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    const blockStart = source.indexOf('export const ZC_BUILDING_BASE_WIDTH');
    const blockEnd = source.indexOf('export function zcBuildingWidthRatio', blockStart);
    assert.ok(blockStart >= 0 && blockEnd > blockStart, '归一化表源码锚点必须存在');
    const block = source.slice(blockStart, blockEnd);
    const keys = [...block.matchAll(/^\s{4}(\w+):\s*(\d+),?$/gm)].map((m) => m[1]);
    assert.deepEqual(keys, ['hq'], `表里只许登记 hq，实际 ${JSON.stringify(keys)}`);
    // 归一化必须真的落在唯一写入口里，而不是某个渲染分支临时乘一下。
    const apply = source.slice(source.indexOf('private applyBuildingScale('));
    assert.ok(/zcBuildingWidthRatio\(\s*this\.buildingType/.test(apply.slice(0, 900)),
        'applyBuildingScale 里必须按 buildingType 调 zcBuildingWidthRatio');
});
