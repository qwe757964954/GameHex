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

function flyModules() {
    const views = loadViews();
    const fly: any = views.load('./ZCArtifactChargeFlyFx');
    const theme: any = views.load('./ZCTheme');
    return { ...views, fly, theme };
}

function samplePaths(fly: any, seed = 7): any[] {
    return [fly.zcArtifactFlyBuildPath(START, TARGET, seed, 0)];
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

    const recomputed = fly.zcArtifactFlyPathLengths(path.start, path.control, path.end);
    assert.equal(recomputed.length, path.lengths.length);
    for (let index = 0; index < recomputed.length; index += 1) {
        assert.ok(Math.abs(recomputed[index] - path.lengths[index]) < 1e-9);
    }

    const atStart = fly.zcArtifactFlyPointAtDistance(path, 0);
    const atEnd = fly.zcArtifactFlyPointAtDistance(path, path.length + 50);
    assert.ok(Math.abs(atStart.x - path.start.x) < 1e-9 && Math.abs(atStart.y - path.start.y) < 1e-9);
    assert.ok(Math.abs(atEnd.x - path.end.x) < 1e-9 && Math.abs(atEnd.y - path.end.y) < 1e-9);

    const customPath = {
        start: { x: 0, y: 0 },
        control: { x: 50, y: 0 },
        end: { x: 100, y: 0 },
        lengths: [0, 25, 50, 75, 100],
        length: 100,
    };
    const customMid = fly.zcArtifactFlyPointAtDistance(customPath, 50);
    assert.ok(Math.abs(customMid.x - 50) < 1e-9 && Math.abs(customMid.y) < 1e-9, '弧长表按实际段数 lengths.length - 1 折算 t');

    const paths = samplePaths(fly, 7);
    assert.equal(paths.length, 1, '每次点击只飞 1 颗粒子');
    const controls = new Set(paths.map((item) => `${item.control.x.toFixed(2)},${item.control.y.toFixed(2)}`));
    assert.equal(controls.size, 1);
});

test('飞行速度恒为 300px/s：沿弧长匀速推进，到达后停在神器图标上', () => {
    const { fly } = flyModules();
    const speed = fly.ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
    assert.equal(speed, 300);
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

    // P1-1 回归：IEEE-754 下 local * 300 >= path.length 但 local < path.length / 300 的临界帧不得 1 帧隐身
    const boundaryLength = 128.00464;
    const boundaryPath = {
        start: { x: 0, y: 0 },
        control: { x: boundaryLength / 2, y: 0 },
        end: { x: boundaryLength, y: 0 },
        lengths: [0, boundaryLength],
        length: boundaryLength,
    };
    const boundaryDuration = boundaryLength / speed;
    const buf = new ArrayBuffer(8);
    const f64 = new Float64Array(buf);
    const u64 = new BigUint64Array(buf);
    f64[0] = boundaryDuration;
    u64[0] -= 1n;
    const justBeforeDuration = f64[0];
    assert.ok(justBeforeDuration * speed >= boundaryLength && justBeforeDuration < boundaryDuration);
    const beforeFrame = fly.zcArtifactFlyParticleFrame(boundaryPath, 0, 0, justBeforeDuration);
    assert.equal(beforeFrame.visible, true, '到达前 1 ULP 临界帧仍可见，不闪烁');
    assert.equal(beforeFrame.arrived, false);
    const exactFrame = fly.zcArtifactFlyParticleFrame(boundaryPath, 0, 0, boundaryDuration);
    assert.equal(exactFrame.visible, true, '正好到达时无缝进入暖环首帧');
    assert.equal(exactFrame.arrived, true);
    assert.equal(exactFrame.arrivalFlash, 0);
});

test('单颗出发：到达暖环 0.3s 后收尾；总时长覆盖本颗 + 暖环；多颗错峰公式仍保留', () => {
    const { fly } = flyModules();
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

    const stagger = fly.ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS;
    assert.equal(fly.zcArtifactFlyParticleFrame(path, 1, startedAt, startedAt + stagger - 0.001).visible, false);
    assert.equal(fly.zcArtifactFlyParticleFrame(path, 1, startedAt, startedAt + stagger + 0.001).visible, true);
});

test('精灵绘制：用 Sprite 贴图绘粒子与尾迹，到达切暖环，播完隐藏', () => {
    const { cc, fly, theme, FakeNode } = flyModules();
    const palette = theme.ZC_ARTIFACT_FLY_FX_COLORS;
    const paths = samplePaths(fly, 7);
    const startedAt = 3;
    const host = new FakeNode('overlay');
    const glowFrame = new cc.SpriteFrame();
    const ringFrame = new cc.SpriteFrame();
    const view = fly.createArtifactFlyEntryView(host, 'entry', paths, glowFrame, ringFrame);
    const particle = view.particles[0];
    assert.equal(view.root.getComponentsInChildren(cc.Graphics).length, 0, '不得使用 Graphics 绘制');
    assert.ok(view.root.getComponent(cc.UITransform) instanceof cc.UITransform, '容器节点应挂载 UITransform');
    assert.equal(view.root.children.length, 10, '复用 inner/core 作为闪光内芯，每颗仅 10 个子 Sprite 节点');
    assert.ok(
        particle.flashRing.node.getSiblingIndex() < particle.inner.node.getSiblingIndex()
            && particle.inner.node.getSiblingIndex() < particle.core.node.getSiblingIndex(),
        '暖环位于 inner/core 之下，保证闪光叠层顺序不变',
    );

    const render = (now: number) => fly.renderArtifactFlyEntryView(view, paths, startedAt, now);

    assert.equal(render(startedAt - 0.01), false);
    assert.equal(particle.core.node.active, false, '没到出发时刻不显示');
    assert.equal(particle.inner.node.active, false);

    const scale = fly.ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
    assert.equal(scale, 3);
    assert.equal(render(startedAt + 0.2), true);
    assert.equal(particle.halo.node.active, true);
    assert.equal(particle.inner.node.active, true);
    assert.equal(particle.core.node.active, true);
    assert.equal(particle.halo.sprite.spriteFrame, glowFrame);
    assert.equal(particle.core.sprite.spriteFrame, glowFrame);
    assert.equal(particle.halo.sprite.sizeMode, cc.Sprite.SizeMode.CUSTOM);
    assert.equal(particle.halo.sprite.trim, false);
    assert.equal(particle.halo.opacity.opacity, Math.round(255 * 0.20));
    assert.equal(particle.inner.opacity.opacity, Math.round(255 * 0.48));
    assert.equal(particle.core.opacity.opacity, Math.round(255 * 0.95));
    assert.equal(particle.halo.transform.width, 2 * 10.5 * scale);
    assert.equal(particle.inner.transform.width, 2 * 6.2 * scale);
    assert.equal(particle.core.transform.width, 2 * 3.2 * scale);
    assert.equal(particle.halo.sprite.color.r, palette.halo.r);
    assert.equal(particle.halo.sprite.color.g, palette.halo.g);
    assert.equal(particle.inner.sprite.color.r, palette.inner.r);
    assert.equal(particle.core.sprite.color.r, palette.core.r);
    assert.ok(particle.core.node.position.x >= -10 && particle.core.node.position.x <= TARGET.x + 1);
    assert.ok(particle.core.node.position.y >= -10 && particle.core.node.position.y <= 120);

    assert.equal(particle.trail.length, 3);
    assert.equal(particle.trail[0].halo.node.active, true, '尾迹第 1 点可见');
    assert.equal(particle.trail[1].halo.node.active, true, '尾迹第 2 点可见');
    assert.equal(particle.trail[2].halo.node.active, false, '尾迹第 3 点还没拖出');
    assert.equal(particle.trail[0].halo.sprite.color.r, palette.halo.r);
    assert.equal(particle.trail[0].inner.sprite.color.r, palette.inner.r);
    assert.equal(particle.flashRing && particle.flashRing.node.active, false);

    const path0 = paths[0];
    const arrivedAt = startedAt
        + path0.length / fly.ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND
        + fly.ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS * 0.3;
    assert.equal(render(arrivedAt), true);
    assert.equal(particle.halo.node.active, false, '到达后外晕与尾迹隐藏');
    assert.equal(particle.trail[0].halo.node.active, false);
    assert.ok(particle.flashRing, '需要暖环贴图帧');
    assert.equal(particle.flashRing.node.active, true);
    assert.equal(particle.flashRing.sprite.spriteFrame, ringFrame);
    assert.equal(particle.flashRing.sprite.color.r, palette.ring.r);
    assert.equal(particle.flashRing.node.position.x, TARGET.x);
    assert.equal(particle.flashRing.node.position.y, TARGET.y);
    const progress = 0.3;
    const radius = (10 + 24 * (1 - (1 - progress) ** 3)) * scale;
    assert.ok(Math.abs(particle.flashRing.transform.width - (2 * radius) / 0.8) < 1e-6);
    assert.ok(Math.abs(particle.flashRing.opacity.opacity - Math.round(255 * (1 - progress) ** 1.5)) <= 1);
    assert.equal(particle.inner.node.active, true, '到达闪光期复用 inner 展示内芯');
    assert.equal(particle.core.node.active, true, '到达闪光期复用 core 展示亮芯');
    assert.equal(particle.inner.node.position.x, TARGET.x);
    assert.equal(particle.core.node.position.x, TARGET.x);
    assert.ok(Math.abs(particle.inner.transform.width - 2 * (16 - 6 * progress) * scale) < 1e-6);
    assert.ok(Math.abs(particle.core.transform.width - 2 * (7 - 3 * progress) * scale) < 1e-6);

    assert.equal(render(startedAt + fly.zcArtifactFlyTotalSeconds(paths) + 0.01), false);
    assert.equal(particle.core.node.active, false);
    assert.equal(particle.inner.node.active, false);
    assert.equal(particle.flashRing.node.active, false);

    const noRing = fly.createArtifactFlyEntryView(host, 'no-ring', paths, glowFrame, null);
    assert.equal(noRing.particles[0].flashRing, null);
    assert.equal(fly.renderArtifactFlyEntryView(noRing, paths, startedAt, arrivedAt), true);

    // P1-2 回归：glowFrame 缺失时对称降级，不创建空帧 Sprite，仅保留暖环
    const noGlow = fly.createArtifactFlyEntryView(host, 'no-glow', paths, null, ringFrame);
    const noGlowParticle = noGlow.particles[0];
    assert.equal(noGlowParticle.halo, null);
    assert.equal(noGlowParticle.inner, null);
    assert.equal(noGlowParticle.core, null);
    assert.equal(noGlowParticle.trail.length, 0);
    assert.ok(noGlowParticle.flashRing);
    assert.equal(noGlow.root.children.length, 1, 'glowFrame 为空时只建暖环 1 个子 Sprite，不建空帧 Sprite');
    assert.equal(fly.renderArtifactFlyEntryView(noGlow, paths, startedAt, startedAt + 0.2), true);
    assert.equal(noGlowParticle.flashRing.node.active, false);
    assert.equal(fly.renderArtifactFlyEntryView(noGlow, paths, startedAt, arrivedAt), true);
    assert.equal(noGlowParticle.flashRing.node.active, true);
});

test('资源与接线：暖环贴图可加载，加载器把光点/暖环帧交给渲染层', () => {
    const artPaths = readFileSync('assets/script/app/ArtPaths.ts', 'utf8');
    assert.match(artPaths, /export const ARTIFACT_FLY_FX_ART_ROOT = `\$\{ART_ROOT\}\/effects\/artifact_fly_fx`/);
    const meta = JSON.parse(readFileSync('assets/bundles/battle/image/effects/artifact_fly_fx/artifact_fly_ring.png.meta', 'utf8'));
    assert.equal(meta.userData.type, 'sprite-frame');
    assert.ok(meta.subMetas.f9941 && meta.subMetas.f9941.name === 'spriteFrame');
    const loader = readFileSync('assets/script/app/zcds/application/ZCGameLoader.ts', 'utf8');
    assert.match(loader, /loadArtifactFlyFrames/);
    assert.match(loader, /cu_star_01/);
    assert.match(loader, /artifact_fly_ring/);
    const prepared = readFileSync('assets/script/app/zcds/application/ZCGamePreparedResources.ts', 'utf8');
    assert.match(prepared, /artifactFlyGlowFrame\?: SpriteFrame \| null/);
    assert.match(prepared, /artifactFlyRingFrame\?: SpriteFrame \| null/);
    const game = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    assert.match(game, /artifactFlyGlowFrame: prepared\.artifactFlyGlowFrame/);
    assert.match(game, /artifactFlyRingFrame: prepared\.artifactFlyRingFrame/);
});

test('守卫：飞行粒子不再使用 Graphics 绘制', () => {
    const fx = readFileSync('assets/script/app/zcds/view/ZCArtifactChargeFlyFx.ts', 'utf8');
    assert.doesNotMatch(fx, /\bGraphics\b/);
    const world = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    assert.doesNotMatch(world, /artifactFlyGraphics|ensureArtifactFlyGraphics|drawArtifactChargeFly/);
});

function makeFlyWorld(views: ReturnType<typeof loadViews>, options: { withTarget?: boolean } = {}) {
    const { load, FakeNode, cc } = views;
    const { ZCGameRenderWorld } = load('./ZCGameRenderWorld') as any;
    const { ZCArtifactChargeFlyFx } = load('./ZCArtifactChargeFlyFx') as any;
    const host = new FakeNode('overlay');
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
    const glowFrame = new cc.SpriteFrame();
    const ringFrame = new cc.SpriteFrame();
    const fx = new ZCArtifactChargeFlyFx(host, glowFrame, ringFrame);
    Object.assign(world, {
        options: {
            overlayLayer: host,
            artifactButtonNode: options.withTarget === false ? null : artifactButton,
            artifactFlyGlowFrame: glowFrame,
            artifactFlyRingFrame: ringFrame,
        },
        artifactFlyFx: fx,
        artifactFlyLastEventId: 0,
        hexViewOf: () => ({ node: hexNode }),
        visualTime: () => now,
    });
    return { world, fx, host, hexNode, artifactButton, glowFrame, ringFrame, setNow: (value: number) => { now = value; } };
}

test('渲染世界通道：充能事件从格心飞向 ArtifactButton，事件重复不重飞，飞完收掉画布', () => {
    const views = loadViews();
    const { fly } = flyModules();
    const { world, fx, host, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(0.2);

    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.ok(fx.canvasNode, '收到充能增长通知要建粒子画布');
    assert.equal(fx.canvasNode.name, 'ZCArtifactChargeFlyFx');
    assert.equal(fx.canvasNode.parent, host, '画布挂全屏演出层（HUD 根）');
    assert.ok(fx.canvasNode.getComponent(views.cc.UITransform) instanceof views.cc.UITransform, '画布节点挂 UITransform');
    assert.equal(fx.canvasNode.getComponentsInChildren(views.cc.Graphics).length, 0, '画布不挂 Graphics');
    assert.equal(fx.size, 1);
    const entry = fx.entries[0];
    assert.ok(entry.view, '首次渲染按需建 Sprite 视图');
    assert.equal(entry.view.root.parent, fx.canvasNode);
    assert.equal(entry.view.particles[0].core.node.active, true);
    assert.equal(entry.view.particles[0].core.sprite.spriteFrame, world.options.artifactFlyGlowFrame);
    assert.equal(entry.paths.length, 1);
    const start0 = entry.paths[0].start;
    assert.ok(Math.abs(start0.x - 180) <= 10 + 1e-9 && Math.abs(start0.y - 270) <= 10 + 1e-9, '起点应为格心 overlay 坐标 ± 抖动');
    for (const path of entry.paths) {
        assert.equal(path.end.x, 600, '落点为 ArtifactButton 的 overlay 局部坐标 x');
        assert.equal(path.end.y, 30, '落点为 ArtifactButton 的 overlay 局部坐标 y');
        assert.ok(path.length > 0);
    }
    const viewRoot = entry.view.root;

    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(fx.size, 1);
    assert.equal(fx.entries[0].view, entry.view, '同批只建一次视图');

    setNow(0.4);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(fx.size, 1, '事件过期不等于粒子停飞');
    assert.equal(fx.canvasNode.active, true);
    assert.equal(entry.view.particles[0].core.node.active, true);

    setNow(entry.totalSeconds + 0.01);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(fx.size, 0);
    assert.equal(viewRoot.isValid, true, '飞完视图回收到池供下次复用');
    assert.equal(viewRoot.active, false, '回收视图隐藏');
    assert.equal(entry.view, null);
    assert.equal(fx.canvasNode.active, false, '画布收起');

    const secondEvent = { id: 2, hexId: 7, amount: 12.5, startedAt: entry.totalSeconds + 0.1, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(secondEvent.startedAt + 0.1);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [secondEvent] });
    assert.equal(fx.size, 1);
    assert.equal(fx.entries[0].view.root, viewRoot, '新批次复用池中视图节点，不再重复建节点');
    assert.equal(fx.canvasNode.children.length, 1);
    assert.equal(viewRoot.active, true);

    fx.destroy();
    assert.equal(viewRoot.isValid, false, 'destroy 统一销毁池化与活跃视图节点');
    assert.equal(fx.canvasNode, null);
});

test('渲染世界通道：缺失落点 / 起点时静默跳过，不建画布不抛错', () => {
    const views = loadViews();
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    const noTarget = makeFlyWorld(views, { withTarget: false });
    noTarget.world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(noTarget.fx.canvasNode, null, '没有 ArtifactButton 落点不建画布');
    assert.equal(noTarget.fx.size, 0);

    const noHex = makeFlyWorld(views);
    noHex.world.hexViewOf = () => null;
    noHex.world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(noHex.fx.canvasNode, null);

    const legacy = makeFlyWorld(views);
    legacy.world.renderArtifactChargeFlyFx({});
    assert.equal(legacy.fx.canvasNode, null);
});

test('神器未解锁（按钮未显示）：不建路径、不建画布；解锁后旧事件不补播', () => {
    const views = loadViews();
    const { world, fx, artifactButton, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    artifactButton.active = false;
    setNow(0.2);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(fx.size, 0, '按钮未显示不建飞行批次');
    assert.equal(fx.canvasNode, null, '不建粒子画布');
    assert.equal(world.artifactFlyLastEventId, 1, '事件仍消费掉，不留在队列里等解锁后补播');

    artifactButton.active = true;
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(fx.size, 0, '旧事件不补播');
    const next = { id: 2, hexId: 7, amount: 12.5, startedAt: 0.3, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [next] });
    assert.equal(fx.size, 1, '解锁后新充能事件正常起飞');
    assert.ok(fx.canvasNode, '画布按需建');
});

test('神器在飞过程中被隐藏：清掉在飞批次与 Sprite 节点，不再继续画', () => {
    const views = loadViews();
    const { world, fx, artifactButton, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(0.2);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    assert.equal(fx.size, 1);
    const viewRoot = fx.entries[0].view.root;
    assert.equal(fx.canvasNode.active, true);

    artifactButton.active = false;
    setNow(0.3);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(fx.size, 0, '隐藏后清空在飞批次');
    assert.equal(viewRoot.active, false, '在飞 Sprite 视图隐藏回收');
    assert.equal(fx.canvasNode.active, false, '画布收起');
    fx.destroy();
    assert.equal(viewRoot.isValid, false, '销毁特效器时彻底释放回收节点');
});

test('双帧均缺失时跳过入队与建画布；单批子视图被外部销毁时自动重建', () => {
    const views = loadViews();
    const { ZCArtifactChargeFlyFx } = views.load('./ZCArtifactChargeFlyFx') as any;
    const emptyHost = new views.FakeNode('overlay');
    const noFramesFx = new ZCArtifactChargeFlyFx(emptyHost, null, null);
    noFramesFx.spawn(1, 0, START, TARGET);
    noFramesFx.render(0.2);
    assert.equal(noFramesFx.size, 0, 'glowFrame 与 ringFrame 均为空时不入队');
    assert.equal(noFramesFx.canvasNode, null, '双帧缺失时不建画布');

    const { world, fx, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(0.2);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    const canvas = fx.canvasNode;
    const staleViewRoot = fx.entries[0].view.root;
    staleViewRoot.destroy();
    assert.equal(canvas.isValid, true);
    assert.equal(staleViewRoot.isValid, false);

    setNow(0.3);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.equal(fx.canvasNode, canvas, '画布仍有效时不重建画布');
    assert.notEqual(fx.entries[0].view.root, staleViewRoot, '失效子视图应重建');
    assert.equal(fx.entries[0].view.root.isValid, true);
    assert.equal(fx.entries[0].view.particles[0].core.node.active, true);
});

test('粒子画布被外部销毁：重建画布并按原批次剩余时间重绘，不继续写已销毁节点', () => {
    const views = loadViews();
    const { world, fx, host, setNow } = makeFlyWorld(views);
    const event = { id: 1, hexId: 7, amount: 12.5, startedAt: 0, durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS };
    setNow(0.2);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [event] });
    const staleCanvas = fx.canvasNode;
    const staleViewRoot = fx.entries[0].view.root;
    staleCanvas.destroy();
    assert.equal(staleCanvas.isValid, false);

    setNow(0.3);
    world.renderArtifactChargeFlyFx({ artifactChargeGains: [] });
    assert.notEqual(fx.canvasNode, staleCanvas, '应重建粒子画布');
    assert.equal(fx.canvasNode.parent, host);
    assert.equal(fx.size, 1, '原批次继续播完');
    const entry = fx.entries[0];
    assert.notEqual(entry.view.root, staleViewRoot, '按需重建 Sprite 视图');
    assert.equal(entry.view.root.parent, fx.canvasNode);
    assert.equal(entry.view.root.isValid, true);
    assert.equal(entry.view.particles[0].core.node.active, true);
    assert.equal(fx.canvasNode.active, true);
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