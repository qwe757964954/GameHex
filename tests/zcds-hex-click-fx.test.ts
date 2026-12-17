/**
 * 战斗内「我方玩家点击地块」主题特效（规范 §230，2026-12-15）：
 *  - 只在战斗中、仅 `owner === 'player'` 的激活叠加蓝绿光圈扩散（贴近玩家阵营色）；
 *  - 不改动原有 0.2~0.7s 缩没 / 0.7s 卡牌段 / 1.856s 激活总长，不加回弹；
 *  - 敌方 AI / 旧事件（无 owner）不叠主题、脉冲仍按卡牌品阶染色。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    ZCBattlePresentationQueue,
    ZC_HEX_ACTIVATION_SECONDS,
} from '../assets/script/app/zcds/model/ZCBattlePresentationQueue';
import { HEX_GRID_CONTENT_LIFT } from '../assets/script/core/hex/HexGridLayout';
import { HEX_PULSE_FRAME_COUNT, HEX_PULSE_FRAME_SECONDS } from '../assets/script/core/hex/HexFlipPresentation';
import { loadViews } from './helpers/zcds-view-fixtures';

function clickFxModules() {
    const views = loadViews();
    const clickFx: any = views.load('./ZCHexClickFx');
    const theme: any = views.load('./ZCTheme');
    return { ...views, clickFx, theme };
}

test('激活事件携带触发席位：队列原样保留 owner，模型三条入队路径按真实操作方写', () => {
    const queue = new ZCBattlePresentationQueue();
    queue.pushHexActivation(1, 7, true, 0, 'player');
    queue.pushHexActivation(1.1, 8, true, 4, 'enemy');
    queue.pushHexActivation(1.2, 9, false);
    assert.equal(queue.activationOf(7)?.owner, 'player');
    assert.equal(queue.activationOf(8)?.owner, 'enemy');
    assert.equal(queue.activationOf(8)?.cardRarity, 4, '既有品阶字段不受影响');
    assert.equal(queue.activationOf(9)?.owner, undefined, '未传 owner 时保持缺省（旧调用兼容）');

    // 源码守卫：玩家点格 / 建塔 / 领到金矿兵营都写真实操作方（claim 取 claimant），
    // 敌方 AI 走 `developFor(owner)` ⇒ 不能被我方主题特效误命中。
    const model = readFileSync('assets/script/app/zcds/model/ZCGameModel.ts', 'utf8');
    assert.match(model, /this\.presentation\.pushHexActivation\(this\.state\.elapsedSeconds, hexId, hasCardReveal, cardRarity, owner\)/);
    assert.match(model, /commitHexDevelopment\(hex\.id, true, 1, owner\)/);
    assert.match(model, /commitHexDevelopment\(hex\.id, result\.building !== null, result\.card \? rarityRank\(result\.card\.rarity\) : 0, owner\)/);
    assert.match(model, /this\.pushHexActivation\(hexId, false, 0, owner\)/);
    const devSystem = readFileSync('assets/script/app/zcds/model/systems/ZCDevelopmentSystem.ts', 'utf8');
    assert.match(devSystem, /onClaim\(hex\.id, itemId, claimant\)/);
});

test('仅本机玩家激活命中主题特效；边缘点亮曲线 0→1→0', () => {
    const { clickFx } = clickFxModules();
    assert.equal(clickFx.zcIsPlayerClickActivation({ owner: 'player' }), true);
    assert.equal(clickFx.zcIsPlayerClickActivation({ owner: 'enemy' }), false);
    assert.equal(clickFx.zcIsPlayerClickActivation({ owner: 'enemy2' }), false);
    assert.equal(clickFx.zcIsPlayerClickActivation({}), false, '未标 owner 的旧事件不叠我方主题');
    assert.equal(clickFx.zcIsPlayerClickActivation(null), false);

    assert.equal(clickFx.zcHexClickFxRimAlpha(0), 0);
    assert.equal(clickFx.zcHexClickFxRimAlpha(0.03), 0.5);
    assert.equal(clickFx.zcHexClickFxRimAlpha(0.06), 1);
    assert.equal(clickFx.zcHexClickFxRimAlpha(0.16), 1);
    assert.ok(Math.abs(clickFx.zcHexClickFxRimAlpha(0.32) - 0.5) < 1e-9);
    assert.equal(clickFx.zcHexClickFxRimAlpha(0.48), 0);
    assert.equal(clickFx.zcHexClickFxRimAlpha(0.6), 0);
    assert.equal(clickFx.zcHexClickFxRimAlpha(Number.NaN), 0);
});

test('绘制：蓝绿配色（无暖金）、中心对齐台面、光圈随时间外扩', () => {
    const { cc, clickFx, theme } = clickFxModules();
    const palette = theme.ZC_HEX_CLICK_FX_COLORS;
    const draw = (elapsed: number, x = 30, y = 15) => {
        const graphics: any = new cc.Graphics();
        const inside = clickFx.drawHexClickFx(graphics, x, y, elapsed);
        return { graphics, inside };
    };
    // 窗口外不画、不报 inside（-0.01 与 0.6 均在 [0, 0.6) 外）。
    const before = draw(-0.01);
    assert.equal(before.inside, false);
    assert.equal(before.graphics.commands.length, 0);
    const after = draw(clickFx.ZC_HEX_CLICK_FX_SECONDS);
    assert.equal(after.inside, false);
    assert.equal(after.graphics.commands.length, 0);

    const early = draw(0.06);
    assert.equal(early.inside, true);
    const commands = early.graphics.commands as any[];
    const strokes = commands.filter((c) => c.kind === 'stroke');
    const fills = commands.filter((c) => c.kind === 'fill');
    assert.ok(strokes.length >= 5, `0.06s：3 笔六边描边 + 主环 2 笔，实际 ${strokes.length}`);
    assert.ok(fills.length >= 3, '核心闪光至少三层柔光');

    // 主题色整体是蓝绿：所有描边 / 填充满足 G、B 均不低于 R（暖金是 R>G>B，会在这里直接失败）。
    const colors = [...strokes, ...fills].map((c) => c.color).filter(Boolean);
    assert.ok(colors.length > 0);
    for (const color of colors) {
        assert.ok(color.g >= color.r && color.b >= color.r, `颜色偏暖：${JSON.stringify(color)}`);
    }
    // 边缘主亮线 / 主环必须用主题色（薄荷白 + 青绿）。
    const hasColor = (list: any[], color: { r: number; g: number; b: number }): boolean => list.some((c) => c.color
        && c.color.r === color.r && c.color.g === color.g && c.color.b === color.b);
    assert.ok(hasColor(strokes, palette.edgeCore), '边缘主亮线走主题薄荷白');
    assert.ok(hasColor(strokes, palette.ringMain), '主环走主题蓝绿');

    // 圆环 / 核心都对台面中心（y = 格心 + CONTENT_LIFT），不是整图中心。
    const circles = commands.filter((c) => c.kind === 'circle');
    assert.ok(circles.length > 0);
    for (const circle of circles) {
        assert.equal(circle.x, 30);
        assert.ok(Math.abs(circle.y - (15 + HEX_GRID_CONTENT_LIFT)) < 1e-6, `圆心应贴台面中心，实际 ${circle.y}`);
    }

    // 扩散：0.34s 的主环半径明显大于 0.06s，且同一主环透明度在下降。
    const mid = draw(0.34);
    const maxRingRadius = (list: any[]): number => Math.max(...list
        .filter((c) => c.kind === 'circle' && c.radius > 10)
        .map((c) => c.radius), 0);
    assert.ok(maxRingRadius(mid.graphics.commands) > maxRingRadius(early.graphics.commands) + 20,
        '主环必须随时间往外扩');
    const mainAlpha = (list: any[]): number => {
        const hit = list.find((c) => c.kind === 'stroke'
            && c.color.r === palette.ringMain.r
            && c.color.b === palette.ringMain.b);
        return hit ? hit.color.a : -1;
    };
    assert.ok(mainAlpha(early.graphics.commands) > mainAlpha(mid.graphics.commands), '扩散越远透明度越低');
    // 星屑：0.34s 已有 9 颗小圆点（fill 数远超核心三层）。
    assert.equal(mid.graphics.commands.filter((c) => c.kind === 'fill').length, 9, '星屑 9 颗');
});

test('ZCHexView：我方点击脉冲染玩家蓝绿主题色并覆盖品阶色；敌方 / 旧事件保持品阶色', () => {
    const { load, FakeNode, theme } = clickFxModules();
    const playerPulse = theme.ZC_HEX_CLICK_FX_COLORS.pulse;
    const mod = load('./ZCHexView');
    const view = new mod.ZCHexView();
    view.buildingSprite = { node: new FakeNode() };
    const node = new FakeNode('GroundGlow');
    const sprite: any = { node, enabled: true, spriteFrame: null, color: { r: 255, g: 255, b: 255, a: 255 } };
    view.groundGlow = sprite;
    view.setHexPulseFrames(Array.from({ length: HEX_PULSE_FRAME_COUNT }, (_, index) => ({ name: `hex_pulse_${index}` })));
    const base = { id: 1, hexId: 7, startedAt: 0, durationSeconds: ZC_HEX_ACTIVATION_SECONDS, hasCardReveal: true };
    const pulseTime = HEX_PULSE_FRAME_SECONDS * 1.5;

    // 我方点击：哪怕抽到金阶（4），脉冲也必须是玩家主题蓝绿。
    view.renderActivation({ ...base, owner: 'player', cardRarity: 4 }, pulseTime, 'player');
    assert.deepEqual([sprite.color.r, sprite.color.g, sprite.color.b],
        [playerPulse.r, playerPulse.g, playerPulse.b]);
    // 敌方 AI 激活：维持品阶金。
    view.renderActivation({ ...base, id: 2, owner: 'enemy', cardRarity: 4 }, pulseTime, 'enemy');
    assert.deepEqual([sprite.color.r, sprite.color.g, sprite.color.b], [255, 196, 60]);
    // 旧事件（缺 owner）：维持品阶蓝。
    view.renderActivation({ ...base, id: 3, cardRarity: 2 }, pulseTime, 'player');
    assert.deepEqual([sprite.color.r, sprite.color.g, sprite.color.b], [72, 148, 255]);

    // 源码守卫：视图走统一判定，别在视图里另写第二份字符串比较。
    const source = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    assert.match(source, /zcIsPlayerClickActivation\(activation\)/);
});

/**
 * 渲染世界用的假棋盘：只需 `CooldownOverlay` 一层（主题画布挂它）与一格视图。
 */
function makeClickFxWorld(load: (name: string) => unknown, cc: any, hexPosition: { x: number; y: number }) {
    const { ZCGameRenderWorld } = load('./ZCGameRenderWorld') as any;
    const board = new cc.Node('ZCGameBoard');
    const cooldownLayer = new cc.Node('CooldownOverlay');
    cooldownLayer.setParent(board);
    const world: any = new ZCGameRenderWorld({ mapLayer: { scale: { x: 1 } }, board });
    const calls: any[] = [];
    const node = new cc.Node('hex_7');
    node.setPosition(hexPosition.x, hexPosition.y, 0);
    const entityId = 1007;
    world.hexEntityBySource.set(7, entityId);
    world.hexViews.set(entityId, {
        node,
        renderActivation: (...args: any[]) => calls.push(args),
    });
    const state = { owner: 'player', towerUnlockOwner: null };
    const frameAt = (activation: any, now: number) => ({
        snapshot: { hexes: [state], elapsedSeconds: now, status: 'playing', pendingSeconds: 0 },
        hexesById: new Map([[7, { state, canDevelop: true, cooldown: null, activation, towerUnlockOwner: null }]]),
        hexActivations: [activation],
        mapConfig: { cityMode: 'battle' },
    });
    return { world, board, cooldownLayer, calls, frameAt };
}

test('渲染世界通道：我方激活在 CooldownOverlay 共享画布画蓝绿光圈；敌方不建、过期收掉', () => {
    const { load, cc } = clickFxModules();
    const { world, cooldownLayer, calls, frameAt } = makeClickFxWorld(load, cc, { x: 300, y: 15 });
    const playerActivation = {
        id: 1, hexId: 7, owner: 'player', startedAt: 10,
        durationSeconds: ZC_HEX_ACTIVATION_SECONDS, hasCardReveal: true, cardRarity: 0,
    };

    world.renderHexActivations(frameAt(playerActivation, 10.2));
    assert.equal(calls.length, 1, '原有 renderActivation 仍被调用');
    assert.equal(calls[0][2], 'player', '归属色照旧传给视图（与主题判定无关）');
    assert.ok(world.clickFxNode, '我方点击要建主题画布');
    assert.equal(world.clickFxNode.parent.name, 'CooldownOverlay');
    const siblings = cooldownLayer.children;
    assert.equal(siblings[siblings.length - 1], world.clickFxNode, '画布追加在同层末尾（压过冷却环 / 提示）');
    assert.equal(world.clickFxGraphics.enabled, true);
    assert.ok(world.clickFxGraphics.commands.some((c: any) => c.kind === 'stroke'), '0.2s 时已有描边');
    assert.ok(world.clickFxGraphics.commands.some((c: any) => c.kind === 'circle'), '0.2s 时已有光圈');
    // 画布按格心位置扩边不裁：x=300 ⇒ 宽至少 (300+160)*2。
    const size = world.clickFxNode.getComponent(cc.UITransform).contentSize;
    assert.ok(size.width >= (300 + 160) * 2, `画布未按格心扩边：${size.width}`);

    // 0.75s 后超出主题窗口（0.6s）：画布收掉并清空，但激活事件本身还在（缩没 / 卡牌照常）。
    world.renderHexActivations(frameAt(playerActivation, 10.75));
    assert.equal(world.clickFxGraphics.enabled, false);
    assert.equal(world.clickFxGraphics.commands.length, 0, '收掉时 clear，不留静态光圈');

    // 同一格之后只有敌方激活（新起一次点击）：画布不被重新打开。
    const enemyActivation = { ...playerActivation, id: 2, owner: 'enemy', startedAt: 11 };
    world.renderHexActivations(frameAt(enemyActivation, 11.2));
    assert.equal(world.clickFxGraphics.enabled, false, '敌方 AI 激活不叠我方主题特效');

    // 另一张棋盘只有敌方激活：连画布都不建。
    const enemyOnly = makeClickFxWorld(load, cc, { x: 0, y: 0 });
    enemyOnly.world.renderHexActivations(enemyOnly.frameAt(enemyActivation, 11.2));
    assert.equal(enemyOnly.world.clickFxNode, null, '敌方激活不该创建主题画布');
    assert.equal(enemyOnly.world.clickFxGraphics, null);
    assert.equal(enemyOnly.calls.length, 1, '敌方激活的既有脉冲 / 缩没仍叫 renderActivation');
});
