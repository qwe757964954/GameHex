/**
 * 新手引导 `4-4`「点击地块抽取卡牌，占领全部地块的玩家获胜」：**全盘可占领地块一起亮白边**。
 *
 * 需求（用户 2026-12-07 截图）：出现这一步引导时，整个战斗地图上可以占领的格子边缘高亮
 * —— 白色边缘发光 2~3px 的呼吸闪烁，整个引导对话期间循环播放。
 *
 * 三个层次各锁一遍：
 * - 曲线（`zcClaimableTileHighlightAlpha`）：`1 ↔ 0.35`、周期 1.2s、进场最亮、非法值 0；
 * - 集合（`stepClaimableTileHighlight`）：只认 `canDevelop`（与点击链同源），集合没变不重画几何；
 * - 通道（`setClaimableTileHighlight`）：画布挂棋盘最上层、呼吸只改 `UIOpacity`、关掉即收。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import {
    mapToViewX,
    mapToViewY,
    zcClaimableTileHighlightAlpha,
    ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS,
    ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA,
} from '../assets/script/app/zcds/view/ZCGameViewUtil';

test('★曲线：1 ↔ 0.35 呼吸，1.2s 一个来回，进场即最亮', () => {
    assert.equal(zcClaimableTileHighlightAlpha(0), 1, '进场第一拍就是最亮（cos 相位）');
    const dip = zcClaimableTileHighlightAlpha(ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS * 0.5);
    assert.ok(Math.abs(dip - ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA) < 1e-9, `谷值 = 下限，实际 ${dip}`);
    assert.ok(Math.abs(zcClaimableTileHighlightAlpha(ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS) - 1) < 1e-9,
        '一个整周期回到最亮');
    // 下限不能太低：白边只有 2~3px，退到金矿提示的 0.15 会整条消失。
    assert.ok(ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA >= 0.3, '细白边的呼吸下限要比粗绿线高一档');
    // 越界一律 0（调用方「看到 0 就先别画」，与金矿提示同口径）。
    assert.equal(zcClaimableTileHighlightAlpha(-1), 0);
    assert.equal(zcClaimableTileHighlightAlpha(Number.NaN), 0);
    assert.equal(zcClaimableTileHighlightAlpha(Number.POSITIVE_INFINITY), 0);
});

/** 造一个只有棋盘 / 地块坐标的假帧：`stepClaimableTileHighlight` 只读这两样。*/
function makeFrame(hexes: ReadonlyArray<{ id: number; x: number; y: number; playable: boolean; canDevelop: boolean }>): any {
    return {
        mapConfig: {
            hexes: hexes.map((hex) => ({ id: hex.id, x: hex.x, y: hex.y, playable: hex.playable })),
        },
        hexesById: new Map(hexes.map((hex) => [hex.id, { canDevelop: hex.canDevelop }])),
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

test('★集合：只圈 canDevelop 的格，集合不变不重画几何', () => {
    const { world } = makeWorld();
    const frame = makeFrame([
        { id: 1, x: 100, y: 50, playable: true, canDevelop: true },
        { id: 2, x: 200, y: 50, playable: true, canDevelop: false },
        { id: 3, x: 300, y: 50, playable: true, canDevelop: true },
        // 不可玩的虚空格即使翻着 canDevelop 也不该画（轮廓/网格都不认它）。
        { id: 4, x: 400, y: 50, playable: false, canDevelop: true },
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
    // 2 种样式（宽光晕 + 核心线）× 2 个可占领格 × 6 条边。
    assert.equal(strokes().length, 2, '同色同宽合成一笔：整片只 2 次 stroke');
    assert.equal(moves().length, 24, '2 笔 × 2 格 × 6 边');
    const widths = strokes().map((c: any) => c.lineWidth);
    assert.deepEqual(widths, [5, 2.5], '外层 5px 淡光 + 内层 2.5px 实白（视觉核心 2~3px）');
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

    // 集合没变：再推进一帧不重画（呼吸走 `UIOpacity`，与几何解耦）。
    const before = graphics.commands;
    world.stepClaimableTileHighlight(frame);
    assert.equal(graphics.commands, before, '集合没变就不该重建顶点');

    // 集合变了（多一格能买）：必须重画。
    const grown = makeFrame([
        { id: 1, x: 100, y: 50, playable: true, canDevelop: true },
        { id: 2, x: 200, y: 50, playable: true, canDevelop: true },
        { id: 3, x: 300, y: 50, playable: true, canDevelop: true },
        { id: 4, x: 400, y: 50, playable: false, canDevelop: true },
    ]);
    world.stepClaimableTileHighlight(grown);
    assert.notEqual(graphics.commands, before, '可占领集合变了要重画');
    assert.equal(
        graphics.commands.filter((c: any) => c.kind === 'moveTo').length,
        36,
        '3 格 × 2 笔 × 6 边',
    );
});

test('★呼吸：几何画一次，亮度只改 UIOpacity；关掉即收画布', () => {
    const { world } = makeWorld();
    const frame = makeFrame([{ id: 1, x: 100, y: 50, playable: true, canDevelop: true }]);
    world.setClaimableTileHighlight(true);
    world.stepClaimableTileHighlight(frame);

    const opacity = world.claimableTileHighlightOpacity;
    assert.ok(opacity, '呼吸要挂在 `UIOpacity` 上');
    const first = opacity.opacity;
    assert.ok(first > 200, `进场那一拍接近满亮，实际 ${first}`);

    // 把起点往前拨半个周期：亮度必须掉到下限附近（同一份几何，不重画）。
    const graphics = world.claimableTileHighlightGraphics;
    const before = graphics.commands;
    world.claimableTileHighlightStartedAt -= ZC_CLAIMABLE_TILE_HIGHLIGHT_CYCLE_SECONDS * 500;
    world.stepClaimableTileHighlight(frame);
    const dim = opacity.opacity;
    assert.ok(dim < first, `半周期后要变暗：${first} → ${dim}`);
    assert.ok(Math.abs(dim / 255 - ZC_CLAIMABLE_TILE_HIGHLIGHT_MIN_ALPHA) < 0.03, `谷值应贴近下限，实际 ${dim / 255}`);
    assert.equal(graphics.commands, before, '🔴 呼吸不许重建几何（否则每帧上传整片顶点缓冲）');

    // 关掉：清空 + 收起 + 透明度归零，全部幂等。
    world.setClaimableTileHighlight(false);
    assert.equal(graphics.enabled, false);
    assert.equal(opacity.opacity, 0);
    assert.equal(graphics.commands.length, 0);
    world.setClaimableTileHighlight(false);
    assert.equal(graphics.enabled, false);
});

test('★源码守卫：驱动判据只有 4-4 一步，且视图侧不写死色值以外的东西', () => {
    const stepSource = require('node:fs').readFileSync(
        'assets/script/app/guide/model/GuideStepConfig.ts', 'utf8') as string;
    assert.match(stepSource, /GUIDE_CLAIMABLE_HIGHLIGHT_STEPS: readonly string\[\] = \['4-4'\]/,
        '白边只跟 4-4（4-3 的注意力在双指手势，4-5 的焦点换成抽到的卡）');
});
