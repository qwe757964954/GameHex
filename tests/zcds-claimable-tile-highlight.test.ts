/**
 * 新手引导 `4-4`「点击地块抽取卡牌，占领全部地块的玩家获胜」：**全盘空地一起亮白边**。
 *
 * 需求（用户 2026-12-07 截图，2026-12-11 复述并定案）：出现这一步引导时，整个战斗地图上
 * 还没归属的空地边缘一起高亮 —— 白色边缘发光呼吸闪烁，整个引导对话期间循环播放，
 * 对话关掉（`4-4 → 4-5`）同步收。2026-12-23 加强：峰值更亮、线宽 +2px，且呼吸改写到笔画
 * 颜色（Graphics 不认 UIOpacity，之前只有满亮没有亮灭）。
 *
 * 三个层次各锁一遍：
 * - 曲线（`zcClaimableTileHighlightAlpha`）：`1 ↔ 0.2`、周期 1.2s、进场最亮、非法值 0；
 * - 集合（`zcIsClaimableTile`）：只按归属判「空地」，**不认** `canDevelop`；
 *   集合与亮度都没变不重画；
 * - 通道（`setClaimableTileHighlight`）：画布挂棋盘最上层、呼吸改笔画 alpha、关掉即收。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import {
    mapToViewX,
    mapToViewY,
    zcClaimableTileHighlightAlpha,
    zcIsClaimableTile,
    ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS,
    ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA,
} from '../assets/script/app/zcds/view/ZCGameViewUtil';

test('★曲线：1 ↔ 0.2 呼吸，1.2s 一个来回，进场即最亮', () => {
    assert.equal(zcClaimableTileHighlightAlpha(0), 1, '进场第一拍就是最亮（cos 相位）');
    const dip = zcClaimableTileHighlightAlpha(ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS * 0.5);
    assert.ok(Math.abs(dip - ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA) < 1e-9, `谷值 = 下限，实际 ${dip}`);
    assert.ok(Math.abs(zcClaimableTileHighlightAlpha(ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS) - 1) < 1e-9,
        '一个整周期回到最亮');
    // 下限要压到肉眼能看出亮灭，但仍保留轮廓：0.2 时核心白线 alpha≈51，不会整条消失。
    assert.ok(ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA <= 0.25 && ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA >= 0.15,
        '呼吸谷值要明显变暗但别消失');
    // 越界一律 0（调用方「看到 0 就先别画」，与金矿提示同口径）。
    assert.equal(zcClaimableTileHighlightAlpha(-1), 0);
    assert.equal(zcClaimableTileHighlightAlpha(Number.NaN), 0);
    assert.equal(zcClaimableTileHighlightAlpha(Number.POSITIVE_INFINITY), 0);
});

test('★判据：只认「还没归属的空地」，与我方能不能点无关', () => {
    const empty = { owner: 'neutral' as const, state: 'occupiable' as const, building: 'none' as const, developmentResolved: false };
    assert.equal(zcIsClaimableTile(true, empty), true, '无主空地要圈');
    // 远离我方、本帧 `canDevelop` 为假 —— 仍要圈（台词说的是「全部地块」）。
    assert.equal(zcIsClaimableTile(true, { ...empty, state: 'developable' }), true, '可开发态也是空地');

    assert.equal(zcIsClaimableTile(true, { ...empty, owner: 'player' }), false, '我方已占据不算「待占据」');
    assert.equal(zcIsClaimableTile(true, { ...empty, owner: 'enemy' }), false, '敌方地盘不圈（用户选的是「所有空地」）');
    assert.equal(zcIsClaimableTile(true, { ...empty, neutralResourceId: 69001 }), false, '金矿/神器走自己的提示');
    assert.equal(zcIsClaimableTile(true, { ...empty, building: 'tower' }), false, '有建筑就是已占据');
    assert.equal(zcIsClaimableTile(true, { ...empty, developmentResolved: true }), false, '抽过卡的地块不再亮');
    assert.equal(zcIsClaimableTile(true, { ...empty, state: 'ruins' }), false, '废墟不可重建');
    assert.equal(zcIsClaimableTile(false, empty), false, '虚空格连网格都没有');
});

/** 造一个假帧：`stepClaimableTileHighlight` 只读地图形状与每格事实。*/
function makeFrame(hexes: ReadonlyArray<{
    id: number;
    x: number;
    y: number;
    playable: boolean;
    owner?: 'neutral' | 'player' | 'enemy';
    state?: string;
    building?: string;
    developmentResolved?: boolean;
    neutralResourceId?: number | null;
}>): any {
    return {
        mapConfig: {
            hexes: hexes.map((hex) => ({ id: hex.id, x: hex.x, y: hex.y, playable: hex.playable })),
        },
        hexesById: new Map(hexes.map((hex) => [hex.id, {
            // 恒 false：这一步的圈法不许再跟着「我方现在能不能点」走（4-4 期间时钟冻结，
            // 派生状态未必算得出来 —— 曾经按它圈，结果整片白边一格都没出现）。
            canDevelop: false,
            state: {
                owner: hex.owner ?? 'neutral',
                state: hex.state ?? 'occupiable',
                building: hex.building ?? 'none',
                developmentResolved: hex.developmentResolved ?? false,
                neutralResourceId: hex.neutralResourceId ?? null,
            },
        }])),
    };
}

function makeWorld(): { world: any; cc: any; board: any } {
    const { load, cc } = loadViews();
    const { ZCGameRenderWorld } = load('./ZCGameRenderWorld') as any;
    const board: any = new cc.Node('ZCGameBoard');
    const cooldownLayer = new cc.Node('CooldownOverlay');
    cooldownLayer.setParent(board);
    const world: any = new ZCGameRenderWorld({ mapLayer: { scale: { x: 1 } }, board });
    return { world, cc, board };
}

test('★集合：全盘空地一起圈，非空地一律不圈，集合不变不重画几何', () => {
    const { world, cc } = makeWorld();
    const frame = makeFrame([
        { id: 1, x: 100, y: 50, playable: true },
        { id: 2, x: 200, y: 50, playable: true, owner: 'player' },
        { id: 3, x: 300, y: 50, playable: true, owner: 'enemy' },
        { id: 4, x: 400, y: 50, playable: true, neutralResourceId: 69001 },
        { id: 5, x: 500, y: 50, playable: true, building: 'tower' },
        { id: 6, x: 600, y: 50, playable: true, developmentResolved: true },
        { id: 7, x: 700, y: 50, playable: true, state: 'ruins' },
        // 不可玩的虚空格即便字段都像空地也不该画（轮廓/网格都不认它）。
        { id: 8, x: 800, y: 50, playable: false },
        { id: 9, x: 900, y: 50, playable: true },
    ]);

    world.setClaimableTileHighlight(true);
    world.stepClaimableTileHighlight(frame);
    const graphics = world.claimableTileHighlightGraphics;
    assert.ok(graphics, '开一次就要把画布建起来');
    assert.equal(world.claimableTileHighlightNode.parent.name, 'CooldownOverlay',
        '🔴 画布必须挂棋盘最上层，否则会被邻格底色 / 建筑盖掉');
    assert.equal(graphics.enabled, true);

    const strokes = (): any[] => graphics.commands.filter((c: any) => c.kind === 'stroke');
    const moves = (): any[] => graphics.commands.filter((c: any) => c.kind === 'moveTo');
    // 2 种样式（宽光晕 + 核心线）× 2 个空地 × 6 条边。
    assert.equal(strokes().length, 2, '同色同宽合成一笔：整片只 2 次 stroke');
    assert.equal(moves().length, 24, '2 笔 × 2 格 × 6 边；`canDevelop` 为假也照圈');
    const widths = strokes().map((c: any) => c.lineWidth);
    assert.deepEqual(widths, [7, 3.5], '外层 7px 强光晕（范围 +2px）+ 内层 3.5px 实白');
    const peakAlphas = strokes().map((c: any) => c.color.a);
    assert.deepEqual(peakAlphas, [150, 255], '峰值光晕更亮，核心纯白');
    for (const stroke of strokes()) {
        assert.deepEqual({ r: stroke.color.r, g: stroke.color.g, b: stroke.color.b }, { r: 255, g: 255, b: 255 },
            '要求是白色边缘（不是金矿提示的绿色）');
    }
    // 顶点落在 `mapToViewX/Y` 给出的格心周围（六边形半宽 ≈ 62，与共享轮廓同一套口径）。
    const centerX = mapToViewX(100);
    const centerY = mapToViewY(50);
    assert.ok(
        moves().some((c: any) => Math.abs(c.x - centerX) <= 62 && Math.abs(c.y - centerY) <= 62),
        '格心 1 的白边要画在它自己的位置上',
    );
    // 远处那格（id 9，与任何我方地块都不相邻）也必须在里面。
    const farX = mapToViewX(900);
    assert.ok(
        moves().some((c: any) => Math.abs(c.x - farX) <= 62 && Math.abs(c.y - mapToViewY(50)) <= 62),
        '不贴着自家门口的远处空地也要圈（用户要的是「所有空地」）',
    );
    // 画布要盖住最外圈格心：`HexLayer` 在 prefab 上只有 1×1，`ensure` 的 1024 兜底装不下整盘，
    // 撑小了一律被 `UIRenderer` 按包围盒裁掉（以前只圈主城门口几格，看不出这个问题）。
    const canvas = world.claimableTileHighlightNode.getComponent(cc.UITransform);
    assert.ok(Math.abs(farX) > 700, '用例本身要足够远，否则量不出画布');
    assert.ok(canvas.contentSize.width >= Math.abs(farX) * 2,
        `画布半宽要包住最外圈格心：${canvas.contentSize.width} vs ${Math.abs(farX) * 2}`);
    assert.ok(canvas.contentSize.height >= Math.abs(mapToViewY(50)) * 2,
        `画布半高要包住最外圈格心：${canvas.contentSize.height}`);

    // 集合没变：再推进一帧不重画（呼吸走 `UIOpacity`，与几何解耦）。
    const before = graphics.commands;
    world.stepClaimableTileHighlight(frame);
    assert.equal(graphics.commands, before, '集合没变就不该重建顶点');

    // 集合变了（远处那格被占了）：必须重画，且剩 1 格 6 边。
    const shrunk = makeFrame([
        { id: 1, x: 100, y: 50, playable: true },
        { id: 2, x: 200, y: 50, playable: true, owner: 'player' },
        { id: 9, x: 900, y: 50, playable: true, owner: 'enemy' },
    ]);
    world.stepClaimableTileHighlight(shrunk);
    assert.notEqual(graphics.commands, before, '空地集合变了要重画');
    assert.equal(
        graphics.commands.filter((c: any) => c.kind === 'moveTo').length,
        12,
        '1 格 × 2 笔 × 6 边',
    );
});

test('★呼吸：亮度写进笔画 alpha（Graphics 不认 UIOpacity）；关掉即收画布', () => {
    const { world } = makeWorld();
    const frame = makeFrame([{ id: 1, x: 100, y: 50, playable: true }]);
    world.setClaimableTileHighlight(true);
    world.stepClaimableTileHighlight(frame);

    const graphics = world.claimableTileHighlightGraphics;
    const strokeAlphas = (): number[] => graphics.commands
        .filter((c: any) => c.kind === 'stroke')
        .map((c: any) => c.color.a);
    assert.deepEqual(strokeAlphas(), [150, 255], '进场那一拍是峰值亮度');
    const peakMoves = graphics.commands.filter((c: any) => c.kind === 'moveTo').length;

    // 把起点往前拨半个周期：亮度必须掉到下限附近，顶点几何不变但笔画颜色变暗。
    world.claimableTileHighlightStartedAt -= ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS * 500;
    world.stepClaimableTileHighlight(frame);
    const dim = strokeAlphas();
    assert.ok(dim[0] < 150 && dim[1] < 255, `半周期后要变暗：${JSON.stringify(dim)}`);
    assert.ok(Math.abs(dim[1] / 255 - ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA) < 0.03,
        `核心谷值应贴近下限，实际 ${dim[1] / 255}`);
    assert.equal(graphics.commands.filter((c: any) => c.kind === 'moveTo').length, peakMoves,
        '呼吸只换颜色，几何点数量不变');

    // 同一拍重复渲染不重画（亮度未变）。
    const before = graphics.commands;
    world.stepClaimableTileHighlight(frame);
    assert.equal(graphics.commands, before, '亮度与集合都没变就不重画');

    // 关掉：清空 + 收起，全部幂等。
    world.setClaimableTileHighlight(false);
    assert.equal(graphics.enabled, false);
    assert.equal(graphics.commands.length, 0);
    world.setClaimableTileHighlight(false);
    assert.equal(graphics.enabled, false);
});

test('★源码守卫：驱动判据只有 4-4 一步，且视图侧不写死色值以外的东西', () => {
    const { GUIDE_CLAIMABLE_HIGHLIGHT_STEPS, isGuideClaimableHighlightStep } =
        require('../assets/script/app/guide/model/GuideStepConfig');
    assert.deepEqual(GUIDE_CLAIMABLE_HIGHLIGHT_STEPS, ['4-4']);
    assert.ok(Object.isFrozen(GUIDE_CLAIMABLE_HIGHLIGHT_STEPS));
    assert.deepEqual(['4-3', '4-4', '4-5'].map(isGuideClaimableHighlightStep), [false, true, false]);
});
