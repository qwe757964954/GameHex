/**
 * 点击地块 → 神器图标 暖色发光粒子（2026-12-16）：
 *  - 模型确认「开发真的涨了神器充能」才发 `artifactChargeGains` 通知；
 *  - 粒子沿二次贝塞尔曲线以 300px/s 匀速飞向 `ArtifactButton`，每次点击 1 颗（2026-12-16 调参：300px/s、1 颗、大小 ×3）；
 *  - 暖色配色（暖白芯 / 暖金 / 琥珀橙），到达后补一圈扩散暖环；画布挂在全屏演出层。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import {
    ZC_ARTIFACT_CHARGE_GAIN_SECONDS,
    ZCBattlePresentationQueue,
} from '../assets/script/app/zcds/model/ZCBattlePresentationQueue';

const START = { x: 0, y: 0 };
const TARGET = { x: 300, y: 0 };

/** 通过夹具加载视图模块（`cc` 在测试进程里由夹具提供，不能直接 import 带 `new Color` 的模块）。*/
function flyModules() {
    const views = loadViews();
    const fly: any = views.load('./ZCArtifactChargeFlyFx');
    const theme: any = views.load('./ZCTheme');
    return { ...views, fly, theme };
}

function samplePaths(fly: any, seed = 7): any[] {
    return Array.from(
        { length: fly.ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT },
        (_, index) => fly.zcArtifactFlyBuildPath(START, TARGET, seed, index),
    );
}

test('队列：神器充能增长通知字段 / 拒收非法值 / 上限 / 过期 / reset', () => {
    const queue = new ZCBattlePresentationQueue();
    const empty = queue.artifactChargeGains;
    assert.equal(empty.length, 0);
    assert.equal(queue.artifactChargeGains, empty, '无事件时返回共享空数组，不每帧分配');

    const gain = queue.pushArtifactChargeGain({ now: 1.5, hexId: 7, amount: 12.5 });
    assert.ok(gain);
    assert.equal(gain.id, 1);
    assert.equal(gain.hexId, 7);
    assert.equal(gain.amount, 12.5);
    assert.equal(gain.startedAt, 1.5);
    assert.equal(gain.durationSeconds, ZC_ARTIFACT_CHARGE_GAIN_SECONDS);
    assert.equal(queue.artifactChargeGains.length, 1);
    assert.equal(queue.artifactChargeGains[0], gain);

    for (const bad of [
        { now: Number.NaN, hexId: 7, amount: 12.5 },
        { now: 0, hexId: Number.NaN, amount: 12.5 },
        { now: 0, hexId: 7, amount: 0 },
        { now: 0, hexId: 7, amount: -1 },
        { now: 0, hexId: 7, amount: Number.POSITIVE_INFINITY },
    ]) {
        assert.equal(queue.pushArtifactChargeGain(bad), null, `拒收 ${JSON.stringify(bad)}`);
    }
    assert.equal(queue.artifactChargeGains.length, 1, '拒收的不入队');

    for (let index = 0; index < 20; index += 1) {
        queue.pushArtifactChargeGain({ now: index, hexId: index, amount: 12.5 });
    }
    assert.equal(queue.artifactChargeGains.length, 16, '上限 16 条，丢最旧');
    assert.equal(queue.artifactChargeGains[0].id, 6);

    const windowQueue = new ZCBattlePresentationQueue();
    windowQueue.pushArtifactChargeGain({ now: 10, hexId: 1, amount: 12.5 });
    windowQueue.prune(10 + ZC_ARTIFACT_CHARGE_GAIN_SECONDS - 0.001);
    assert.equal(windowQueue.artifactChargeGains.length, 1, '存活窗内保留');
    windowQueue.prune(10 + ZC_ARTIFACT_CHARGE_GAIN_SECONDS);
    assert.equal(windowQueue.artifactChargeGains.length, 0, '到期摘除');

    const resetQueue = new ZCBattlePresentationQueue();
    resetQueue.pushArtifactChargeGain({ now: 0, hexId: 1, amount: 12.5 });
    resetQueue.reset();
    assert.equal(resetQueue.artifactChargeGains.length, 0, 'reset 清空队列');
    assert.equal(resetQueue.pushArtifactChargeGain({ now: 0, hexId: 1, amount: 12.5 })?.id, 1, 'reset 重置序列号');
});

test('暖色配色：每层都偏暖（R ≥ G ≥ B 且 R 明显高于 B）', () => {
    const { theme } = flyModules();
    const palette = theme.ZC_ARTIFACT_FLY_FX_COLORS;
    assert.ok(palette && palette.core && palette.inner && palette.halo && palette.ring);
    for (const [key, color] of Object.entries<any>(palette)) {
        assert.ok(color.r >= color.g && color.g >= color.b, `${key} 应偏暖：${JSON.stringify(color)}`);
        assert.ok(color.r - color.b >= 30, `${key} 暖度不足：${JSON.stringify(color)}`);
    }
});

test('贝塞尔几何：二次曲线偏离直线、法线朝上拱起，弧长表单调且匹配总长', () => {
    const { fly } = flyModules();
    const path = fly.zcArtifactFlyBuildPath(START, TARGET, 7, 0);
    assert.ok(Math.abs(path.end.x - TARGET.x) < 1e-9 && Math.abs(path.end.y - TARGET.y) < 1e-9);
    assert.ok(path.control.y > 10, '控制点抬到起终点上方 ⇒ 曲线向上拱');
    const mid = fly.zcArtifactFlyQuadraticPoint(path.start, path.control, path.end, 0.5);
    const chordMidY = (path.start.y + path.end.y) / 2;
    assert.ok(mid.y - chordMidY > 5, '曲线中点明显偏离直线');

    assert.equal(path.lengths.length, 17);
    for (let index = 1; index < path.lengths.length; index += 1) {
        assert.ok(path.lengths[index] >= path.lengths[index - 1], '累计弧长单调不减');
    }
    assert.equal(path.length, path.lengths[path.lengths.length - 1]);
    assert.ok(path.length > 300, '弯曲路径比弦长 300 更长');
    assert.ok(path.length < 600, '拱高受弦长约束，不能绕大圈');

    // 独立按同一采样口径复算弧长，确认没把直线弦长当弧长。
    const recomputed = fly.zcArtifactFlyPathLengths(path.start, path.control, path.end);
    assert.equal(recomputed.length, path.lengths.length);
    for (let index = 0; index < recomputed.length; index += 1) {
        assert.ok(Math.abs(recomputed[index] - path.lengths[index]) < 1e-9);
    }

    const atStart = fly.zcArtifactFlyPointAtDistance(path, 0);
    const atEnd = fly.zcArtifactFlyPointAtDistance(path, path.length + 50);
    assert.ok(Math.abs(atStart.x - path.start.x) < 1e-9 && Math.abs(atStart.y - path.start.y) < 1e-9);
    assert.ok(Math.abs(atEnd.x - path.end.x) < 1e-9 && Math.abs(atEnd.y - path.end.y) < 1e-9);

    // 同批每颗粒子的曲线各不相同（起点抖动 + 拱高 + 沿弦错位），不叠成一条。
    const paths = samplePaths(fly, 7);
    assert.equal(paths.length, 1, '用户 2026-12-16：每次点击只飞 1 颗粒子');
    const controls = new Set(paths.map((item) => `${item.control.x.toFixed(2)},${item.control.y.toFixed(2)}`));
    assert.equal(controls.size, fly.ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT);
});

test('飞行速度恒为 300px/s：沿弧长匀速推进，到达后停在神器图标上', () => {
    const { fly } = flyModules();
    const speed = fly.ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
    assert.equal(speed, 300, '用户 2026-12-16：速度改为 300px/s');
    const path = fly.zcArtifactFlyBuildPath(START, TARGET, 7, 0);
    const startedAt = 2;
    let previous = fly.zcArtifactFlyParticleFrame(path, 0, startedAt, startedAt);
    assert.equal(previous.visible, true);
    assert.ok(Math.abs(previous.distance) < 1e-9);
    for (let step = 1; step * 0.1 * speed < path.length - 1; step += 1) {
        const now = startedAt + step * 0.1;
        const frame = fly.zcArtifactFlyParticleFrame(path, 0, startedAt, now);
        assert.equal(frame.visible, true);
        assert.equal(frame.arrived, false);
        assert.ok(
            Math.abs(frame.distance - speed * step * 0.1) < 1e-6,
            `0.1s 应飞 ${speed * 0.1}px，实际 ${frame.distance - previous.distance}`,
        );
        const expected = fly.zcArtifactFlyPointAtDistance(path, frame.distance);
        assert.ok(Math.abs(frame.x - expected.x) < 1e-9);
        assert.ok(Math.abs(frame.y - expected.y) < 1e-9);
        // 相邻 0.1s 的弦长 ≈ speed × 0.1（小步长下弦长贴合弧长 ⇒ 确实是 300px/s 匀速）。
        if (step > 1) {
            assert.ok(
                Math.abs(Math.hypot(frame.x - previous.x, frame.y - previous.y) - speed * 0.1) < 0.6,
                `相邻 0.1s 的位移应为 ${speed * 0.1}px`,
            );
        }
        previous = frame;
    }
    const duration = path.length / speed;
    const arrived = fly.zcArtifactFlyParticleFrame(path, 0, startedAt, startedAt + duration + 0.001);
    assert.equal(arrived.visible, true);
    assert.equal(arrived.arrived, true);
    assert.equal(arrived.x, TARGET.x);
    assert.equal(arrived.y, TARGET.y);
    assert.ok(arrived.arrivalFlash >= 0 && arrived.arrivalFlash < 0.05);
});

test('单颗出发：到达暖环 0.3s 后收尾；总时长覆盖本颗 + 暖环；多颗错峰公式仍保留', () => {
    const { fly } = flyModules();
    assert.equal(fly.ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT, 1, '用户 2026-12-16：粒子数改为 1');
    const paths = samplePaths(fly, 11);
    assert.equal(paths.length, 1);
    const startedAt = 1;
    const path = paths[0];
    assert.equal(fly.zcArtifactFlyParticleFrame(path, 0, startedAt, startedAt - 0.001).visible, false, '未到出发时刻不画');
    assert.equal(fly.zcArtifactFlyParticleFrame(path, 0, startedAt, startedAt + 0.001).visible, true);

    const flashSeconds = fly.ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS;
    const duration = path.length / fly.ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
    const halfFlash = fly.zcArtifactFlyParticleFrame(path, 0, startedAt, startedAt + duration + flashSeconds / 2);
    assert.equal(halfFlash.arrived, true);
    assert.ok(Math.abs(halfFlash.arrivalFlash - 0.5) < 1e-6);
    const finished = fly.zcArtifactFlyParticleFrame(path, 0, startedAt, startedAt + duration + flashSeconds + 1e-6);
    assert.equal(finished.visible, false, '暖环播完整颗收掉');
    assert.ok(Math.abs(fly.zcArtifactFlyTotalSeconds(paths) - (duration + flashSeconds)) < 1e-9);

    // 同批多颗时的 0.05s 错峰口径仍由同一纯函数按 index 偏移（当前配置恒 1 颗）。
    const stagger = fly.ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS;
    assert.equal(fly.zcArtifactFlyParticleFrame(path, 1, startedAt, startedAt + stagger - 0.001).visible, false);
    assert.equal(fly.zcArtifactFlyParticleFrame(path, 1, startedAt, startedAt + stagger + 0.001).visible, true);
});

test('绘制：窗口内画暖色发光粒子与尾迹，到达补暖环，播完不画', () => {
    const { cc, fly, theme } = flyModules();
    const palette = theme.ZC_ARTIFACT_FLY_FX_COLORS;
    const paths = samplePaths(fly, 7);
    const startedAt = 3;
    const draw = (now: number) => {
        const graphics: any = new cc.Graphics();
        const visible = fly.drawArtifactChargeFly(graphics, paths, startedAt, now);
        return { graphics, visible, commands: graphics.commands as any[] };
    };

    const before = draw(startedAt - 0.01);
    assert.equal(before.visible, false);
    assert.equal(before.commands.length, 0, '没到出发时刻不画');

    const scale = fly.ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
    assert.equal(scale, 3, '用户 2026-12-16：粒子大小 ×3');
    const flying = draw(startedAt + 0.2);
    assert.equal(flying.visible, true);
    const fills = flying.commands.filter((command) => command.kind === 'fill');
    const circles = flying.commands.filter((command) => command.kind === 'circle');
    assert.ok(circles.length >= 3, '至少本体的三层柔光');
    // 粒子本体核心半径 = 3.2 × 3 = 9.6（原 3.2），柔光最大半径 = 10.5 × 3 = 31.5。
    assert.ok(circles.some((command) => command.radius === 10.5 * scale), '外层柔光半径 ×3');
    assert.ok(circles.some((command) => command.radius === 3.2 * scale), '光核半径 ×3');
    const colors = fills.map((command) => command.color).filter(Boolean);
    assert.ok(colors.length > 0);
    for (const color of colors) {
        assert.ok(color.r > color.b && color.r >= color.g && color.g >= color.b, `粒子应发暖光：${JSON.stringify(color)}`);
    }
    const hasColor = (list: any[], target: { r: number; g: number; b: number }): boolean => list.some((command) => command.color
        && command.color.r === target.r && command.color.g === target.g && command.color.b === target.b);
    assert.ok(hasColor(fills, palette.core), '亮芯用暖白');
    assert.ok(hasColor(fills, palette.inner), '中层用暖金');
    assert.ok(hasColor(fills, palette.halo), '外晕用琥珀橙');
    // 粒子本体在起点与落点之间（朝神器图标推进）。
    for (const circle of circles.filter((command) => command.radius === 3.2 * scale)) {
        assert.ok(circle.x >= -10 && circle.x <= TARGET.x + 1, `x=${circle.x} 应在起终点之间`);
        assert.ok(circle.y >= -10 && circle.y <= 120, `y=${circle.y} 应在拱起范围内`);
    }

    // 第 1 颗到达后出现扩散暖环（stroke 圆 + palette.ring）。
    const path0 = paths[0];
    const arrivedAt = startedAt
        + path0.length / fly.ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND
        + fly.ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS * 0.3;
    const arrived = draw(arrivedAt);
    assert.equal(arrived.visible, true);
    const strokes = arrived.commands.filter((command) => command.kind === 'stroke');
    assert.ok(strokes.length >= 1, '到达后补扩散暖环');
    assert.ok(strokes.some((command) => command.color
        && command.color.r === palette.ring.r
        && command.color.g === palette.ring.g
        && command.color.b === palette.ring.b));
    for (const circle of arrived.commands.filter((command) => command.kind === 'circle' && command.radius > 20 * scale)) {
        // 扩散暖环（半径 > 20×3，飞行粒子柔光半径 10.5×3=31.5）圆心钉在神器图标上。
        assert.equal(circle.x, TARGET.x);
        assert.equal(circle.y, TARGET.y);
    }

    const done = draw(startedAt + fly.zcArtifactFlyTotalSeconds(paths) + 0.01);
    assert.equal(done.visible, false);
    assert.equal(done.commands.length, 0, '播完不再画任何命令');
});

/** 渲染世界通道用的最小桩：只接 overlay 根、神器按钮、一格视图。*/
function makeFlyWorld(views: ReturnType<typeof loadViews>, options: { withTarget?: boolean } = {}) {
    const { load, FakeNode } = views;
    const { ZCGameRenderWorld } = load('./ZCGameRenderWorld') as any;
    const host = new FakeNode('overlay');
    // 模拟 UITransform.convertToNodeSpaceAR：世界 → overlay 局部平移 (−20, −30)。
    Object.assign(host, {
        getComponent: () => ({
            convertToNodeSpaceAR: (point: { x: number; y: number }) => ({ x: point.x - 20, y: point.y - 30 }),
        }),
    });
    const artifactButton = new FakeNode('ArtifactButton');
    artifactButton.setPosition(620, 60, 0);
    const hexNode = new FakeNode('hex_7');
    hexNode.setPosition(200, 300, 0);
    const world: any = Object.create(ZCGameRenderWorld.prototype);
    let now = 0;
    Object.assign(world, {
        options: {
            overlayLayer: host,
            artifactButtonNode: options.withTarget === false ? null : artifactButton,
        },
        artifactFlyNode: null,
        artifactFlyGraphics: null,
        artifactFlyEntries: [],
        artifactFlyLastEventId: 0,
        hexViewOf: () => ({ node: hexNode }),
        visualTime: () => now,
    });
    return { world, host, hexNode, artifactButton, setNow: (value: number) => { now = value; } };
}

test('渲染世界通道：充能事件从格心飞向 ArtifactButton，事件重复不重飞，飞完收掉画布', () => {
    const views = loadViews();
    const { fly } = flyModules();
    const { world, host, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(0.2);

    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.ok(world.artifactFlyNode, '收到充能增长通知要建粒子画布');
    assert.equal(world.artifactFlyNode.name, 'ZCArtifactChargeFlyFx');
    assert.equal(world.artifactFlyNode.parent, host, '画布挂全屏演出层（HUD 根）');
    assert.equal(world.artifactFlyEntries.length, 1);
    assert.equal(world.artifactFlyGraphics.enabled, true);
    assert.ok(world.artifactFlyGraphics.commands.some((command: any) => command.kind === 'fill'));
    // 起点在格心换算后的 overlay 局部坐标附近（200−20, 300−30），落点是按钮（620−20, 60−30）。
    const entry = world.artifactFlyEntries[0];
    assert.equal(entry.paths.length, fly.ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT);
    const start0 = entry.paths[0].start;
    assert.ok(Math.abs(start0.x - 180) <= 10 + 1e-9 && Math.abs(start0.y - 270) <= 10 + 1e-9, '起点应为格心 overlay 坐标 ± 抖动');
    for (const path of entry.paths) {
        assert.equal(path.end.x, 600, '落点为 ArtifactButton 的 overlay 局部坐标 x');
        assert.equal(path.end.y, 30, '落点为 ArtifactButton 的 overlay 局部坐标 y');
        assert.ok(path.length > 0);
    }

    // 同一事件在队列存活窗内重复出现在帧里：不能重复建批次。
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(world.artifactFlyEntries.length, 1);

    // 队列已过期（不再带事件）但粒子还没飞完：继续画。
    setNow(0.4);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(world.artifactFlyEntries.length, 1, '事件过期不等于粒子停飞');
    assert.equal(world.artifactFlyGraphics.enabled, true);
    assert.ok(world.artifactFlyGraphics.commands.length > 0);

    // 全部飞完 + 暖环收尾：批次摘掉、画布清空并关掉。
    setNow(entry.totalSeconds + 0.01);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(world.artifactFlyEntries.length, 0);
    assert.equal(world.artifactFlyGraphics.enabled, false);
    assert.equal(world.artifactFlyGraphics.commands.length, 0, '收掉时 clear，不留静态光点');
});

test('渲染世界通道：缺失落点 / 起点时静默跳过，不建画布不抛错', () => {
    const views = loadViews();
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    const noTarget = makeFlyWorld(views, { withTarget: false });
    noTarget.world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(noTarget.world.artifactFlyNode, null, '没有 ArtifactButton 落点不建画布');
    assert.equal(noTarget.world.artifactFlyEntries.length, 0);

    const noHex = makeFlyWorld(views);
    noHex.world.hexViewOf = () => null;
    noHex.world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(noHex.world.artifactFlyNode, null);

    // 老帧没有该字段：直接跳过，不崩。
    const legacy = makeFlyWorld(views);
    legacy.world.renderArtifactChargeFlyFx({});
    assert.equal(legacy.world.artifactFlyNode, null);
});

test('神器未解锁（按钮未显示）：不建路径、不建画布；解锁后旧事件不补播', () => {
    const views = loadViews();
    const { world, artifactButton, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    artifactButton.active = false;
    setNow(0.2);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(world.artifactFlyEntries.length, 0, '按钮未显示不建飞行批次');
    assert.equal(world.artifactFlyNode, null, '不建粒子画布');
    assert.equal(world.artifactFlyLastEventId, 1, '事件仍消费掉，不留在队列里等解锁后补播');

    // 重新显示按钮，同一事件仍不应补播；新事件才飞。
    artifactButton.active = true;
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(world.artifactFlyEntries.length, 0, '旧事件不补播');
    const next = { id: 2, hexId: 7, amount: 12.5, startedAt: 0.3, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [next] });
    assert.equal(world.artifactFlyEntries.length, 1, '解锁后新充能事件正常起飞');
    assert.ok(world.artifactFlyNode, '画布按需建');
});

test('神器在飞过程中被隐藏：清掉在飞批次与画布，不再继续画', () => {
    const views = loadViews();
    const { world, artifactButton, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(0.2);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(world.artifactFlyEntries.length, 1);
    assert.equal(world.artifactFlyGraphics.enabled, true);

    artifactButton.active = false;
    setNow(0.3);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(world.artifactFlyEntries.length, 0, '隐藏后清空在飞批次');
    assert.equal(world.artifactFlyGraphics.enabled, false, '画布关掉');
    assert.equal(world.artifactFlyGraphics.commands.length, 0, '画布清空，不留静态光点');
});

test('接线守卫：ZCGame 把 ArtifactButton 与 HUD 根交给渲染世界；模型只有充能真涨才推通知', () => {
    const game = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    assert.match(game, /overlayLayer:\s*this\.hudView\.node/, '粒子画布与落点都用 HUD 根同一坐标系');
    assert.match(game, /artifactButtonNode:\s*this\.hudView\.artifactButton\.node/, '落点必须是 ArtifactButton');
    const model = readFileSync('assets/script/app/zcds/model/ZCGameModel.ts', 'utf8');
    assert.match(model, /chargeArtifactFromDevelopment\(hex\.id\)/, '点地块开发时把该格 id 传去充能');
    assert.match(model, /pushArtifactChargeGain\(/, '模型推充能增长通知');
    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    assert.match(world, /renderArtifactChargeFlyFx\(frame\)/, '动态渲染主循环每帧推进粒子');
});
