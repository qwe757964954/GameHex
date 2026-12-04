import assert from 'node:assert/strict';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';

test('通用弹道显式启用；池化后拿到专属 Prefab 清空通用图形', () => {
    const { load, cc, FakeNode } = loadViews();
    const view = new (load('./ZCCombatEffectView').ZCCombatEffectView)();
    view.sprite = { enabled: true, spriteFrame: {} };
    view.spriteNode = new FakeNode(); view.graphics = new cc.Graphics();
    const event = { id: 1, type: 2, startedAt: 0, durationSeconds: 1, fromX: 0, fromY: 0, toX: 100, toY: 0 };
    view.initialize(null); view.render(event, .5);
    assert.equal(view.graphics.commands.length, 0, '旧模式缺配置仍不猜表现');
    view.initialize(null, true); view.render(event, .5);
    assert.ok(view.graphics.commands.some((c: any) => c.kind === 'stroke'));
    const prefab = { make: () => new FakeNode('specific') };
    view.initialize(prefab, true); view.render({ ...event, id: 2 }, .5);
    assert.equal(view.graphics.commands.length, 0);
    assert.equal(view.node.children.length, 1);
});

function buildCombatEffect() {
    const { load, cc, FakeNode } = loadViews();
    const view = new (load('./ZCCombatEffectView').ZCCombatEffectView)();
    view.sprite = { enabled: true, spriteFrame: {} };
    view.spriteNode = new FakeNode();
    view.graphics = new cc.Graphics();
    view.spriteTransform = new cc.UITransform();
    const { ZCCombatEventType } = load('../model/ZCCombatCatalog');
    const { ZC_EFFECT_PATHS } = load('../model/ZCEffectCatalog');
    const event = { id: 1, skillId: 0, type: ZCCombatEventType.Projectile, startedAt: 0,
        durationSeconds: 1, fromX: 0, fromY: 0, toX: 100, toY: 0 };
    return { view, FakeNode, event, ZCCombatEventType, ZC_EFFECT_PATHS };
}

test('弹体补挂后在当前事件应用自转、抖动及回池后的新时间轴', () => {
    const { view, FakeNode, event, ZC_EFFECT_PATHS } = buildCombatEffect();
    for (const [path, read] of [
        [ZC_EFFECT_PATHS.cardBulletBasket, (body: InstanceType<typeof FakeNode>) => body.rotation.z],
        [ZC_EFFECT_PATHS.cardBulletDujuan, (body: InstanceType<typeof FakeNode>) => body.scale.y],
    ] as const) {
        const body = new FakeNode('body');
        const visual = new FakeNode();
        visual.addChild(body);
        const prefab = { make: () => visual };
        const shot = { ...event, effectPrefabPath: path };
        const base = read(body);
        view.initialize(null, false, path);
        view.render(shot, .05);
        view.attachVisualPrefab(prefab);
        view.render(shot, .125);
        const late = read(body);
        assert.notEqual(late, base, path);

        view.initialize(prefab, false, path);
        assert.equal(read(body), base, '借出同一节点时恢复初始变换');
        view.render({ ...shot, id: 2, startedAt: 1 }, 1.125);
        assert.equal(read(body), late, '补挂和复用按事件年龄得出同一变换');
    }
});

test('弹道补挂美术时移除光束兜底线并保留拖尾 Sprite', () => {
    const { view, FakeNode, event, ZC_EFFECT_PATHS } = buildCombatEffect();
    const prefab = { make: () => new FakeNode() };
    const beam = 'units/projectiles/镭射飞龙_普攻/镭射飞龙_普攻';
    const beamShot = { ...event, effectPrefabPath: beam };
    view.initialize(null, false, beam);
    view.render(beamShot, .3);
    assert.ok(view.graphics.commands.length > 0);
    view.attachVisualPrefab(prefab);
    view.render(beamShot, .4);
    assert.equal(view.graphics.commands.length, 0);

    const path = ZC_EFFECT_PATHS.missileBody;
    const missile = { ...event, id: 2, effectPrefabPath: path };
    const trailFrame = { name: 'missileBody' };
    view.initialize(null, true, path, null, trailFrame);
    view.render(missile, .3);
    assert.equal(view.sprite.spriteFrame, trailFrame);
    assert.equal(view.graphics.commands.length, 0);
    view.attachVisualPrefab(prefab);
    view.render(missile, .4);
    assert.equal(view.sprite.spriteFrame, trailFrame);
    assert.equal(view.graphics.commands.length, 0);
});

test('飞入到达后只隐藏一次，持续事件的后续帧保持隐藏', () => {
    const { view, FakeNode, event, ZCCombatEventType } = buildCombatEffect();
    const visual = new FakeNode();
    let active = visual.active;
    const changes: boolean[] = [];
    Object.defineProperty(visual, 'active', {
        get: () => active,
        set(next: boolean) {
            if (next !== active) changes.push(next);
            active = next;
        },
    });
    const falling = { ...event, type: ZCCombatEventType.Area, flyInSeconds: .2, flyFromX: 0, flyFromY: 0 };
    view.initialize({ make: () => visual });
    view.render(falling, .1);
    assert.equal(visual.active, true);
    view.render(falling, .2);
    view.render(falling, .3);
    view.render(falling, .4);
    assert.equal(visual.active, false);
    assert.deepEqual(changes, [false]);

    view.initialize(null);
    view.render(falling, .3);
    const late = new FakeNode();
    view.attachVisualPrefab({ make: () => late });
    assert.equal(late.active, false, '飞入结束后才到货的美术也直接挂为隐藏');
    view.render(falling, .4);
    assert.equal(late.active, false);
});

test('通用命中只播 0.15s；补载后新命中采用职业特效，旧通用节点正常回池', () => {
    const { load, FakeNode } = loadViews();
    const pool = new (load('./ZCNodePool').ZCNodePool)();
    const mapLayer = new FakeNode();
    const effects = new (load('./ZCEffectPool').ZCEffectPool)({ pool, mapLayer, allowGenericHitFx: true,
        spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null, hitFxPrefabs: new Map(),
        mapToViewX: (x: number) => x, mapToViewY: (y: number) => y });
    effects.playHitFx({ trait: 1, id: 1, x: 10, y: 20, durationSeconds: .15 }, 0);
    assert.equal(mapLayer.children.length, 1);
    effects.setArt({ spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
        hitFxPrefabs: new Map([['射手', { make: () => new FakeNode('specific') }]]) });
    effects.playHitFx({ trait: 1, id: 2, x: 10, y: 20, durationSeconds: .15 }, .1);
    assert.equal(mapLayer.children.length, 2);
    effects.update(.15);
    assert.equal(mapLayer.children.filter(n => n.active).length, 1);
    effects.update(.25);
    assert.equal(mapLayer.children.filter(n => n.active).length, 0);
});


test('后补等真实 after-draw，离场或换局后不派发和刷新', async () => {
    const ts = (await import('typescript')).default;
    const { readFileSync } = await import('node:fs');
    const { runInNewContext } = await import('node:vm');
    const source = ts.createSourceFile('ZCGame.ts', readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8'), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ZCGame') as import('typescript').ClassDeclaration;
    const method = declaration.members.find(n => ts.isMethodDeclaration(n) && n.name.getText(source) === 'scheduleDeferredArt')!;
    let afterDraw!: () => void;
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(`export class Harness { ${method.getText(source)} }`, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    } }).outputText, { exports, console, ZCDC_LOG_DIAGNOSTICS: false, ZCDC_LOG_WARNINGS: true, Director: { EVENT_AFTER_DRAW: 'draw' }, director: {
        once(event: string, callback: () => void) { assert.equal(event, 'draw'); afterDraw = callback; },
    } });
    for (const closeBeforeDraw of [false, true]) {
        let loads = 0, updates = 0; let publish!: (art: unknown) => void;
        const game = new exports.Harness(); game.leaving = false; game.isValid = true;
        game.renderWorld = { applyDeferredArt: () => updates++ };
        game.installMapDecor = () => {};
        const frames = new Map();
        const prepared = { decorFrames: frames, loadDeferredArt: (callback: (art: unknown) => void) => {
            loads++; publish = callback; return Promise.resolve();
        } };
        game.preparedResources = prepared; game.scheduleDeferredArt(prepared, {});
        assert.equal(loads, 0);
        if (closeBeforeDraw) game.leaving = true;
        afterDraw();
        assert.equal(loads, closeBeforeDraw ? 0 : 1);
        if (!closeBeforeDraw) {
            publish({ decorFrames: frames }); assert.equal(updates, 1);
            game.preparedResources = {}; publish({ decorFrames: frames }); assert.equal(updates, 1);
        }
    }
});


test('补载序列帧显式刷新已有地块，同一快照不重置动画或重复写入', () => {
    const { load, FakeNode } = loadViews();
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({ mapLayer: new FakeNode(), effectVisualPrefabs: new Map() });
    const pulses: unknown[] = [], glows: unknown[] = [], bursts: unknown[] = [];
    world.hexViews.set(1, { setHexPulseFrames: (frames: unknown) => pulses.push(frames), setGroundGlowFrames: (frames: unknown) => glows.push(frames) });
    world.neutralRewardFx.setBurstFrames = (frames: unknown) => bursts.push(frames);
    const art = { effectVisualPrefabs: new Map(), hitFxPrefabs: new Map(), spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
        hexPulseFrames: [{ name: 'pulse' }], hexGroundGlowFrames: [{ name: 'glow' }], artifactClaimBurstFrames: [{ name: 'burst' }] };
    world.applyDeferredArt(art); world.applyDeferredArt(art);
    assert.equal(pulses.length, 1); assert.equal(glows.length, 1); assert.equal(bursts.length, 1);
    assert.equal(pulses[0], art.hexPulseFrames); assert.equal(bursts[0], art.artifactClaimBurstFrames);
});

/**
 * 后补美术是**补丁**，不能把首帧已经准备好的特效冲成空。
 *
 * 真实回归（2026-11-04，「法师受击一次都不出现」）：`createDeferredArt` 的初始壳是
 * `spawnFxPrefab/deathFxPrefab/buildingDestroyFxPrefab = null` + `hitFxPrefabs = 空 Map`，
 * 第一个 job 是「翻格脉冲」（不带任何 prefab），它一 `onUpdate` 就整对象替换，
 * 把首帧加载好的四组受击图全冲掉了。
 */
test('后补美术只加不降级：空壳补丁不能冲掉首帧已备好的受击/出生/死亡 prefab', () => {
    const { load, FakeNode } = loadViews();
    const pool = new (load('./ZCNodePool').ZCNodePool)();
    const mapLayer = new FakeNode();
    //  `playHitFx` 会覆盖节点名（`HitFx_<职业>_<id>`），所以不能靠节点名认图 ——
    //  用 `make()` 的调用次数来判「到底实例化了哪一组 prefab」。
    const made: string[] = [];
    const prefabOf = (name: string) => ({ make: () => { made.push(name); return new FakeNode(name); } });
    const effects = new (load('./ZCEffectPool').ZCEffectPool)({
        pool, mapLayer, allowGenericHitFx: false,
        spawnFxPrefab: prefabOf('spawn'), deathFxPrefab: prefabOf('death'),
        buildingDestroyFxPrefab: prefabOf('building'),
        hitFxPrefabs: new Map([
            [1, prefabOf('hit-射手')], [2, prefabOf('hit-战士')],
            [3, prefabOf('hit-法师')], [4, prefabOf('hit-坦克')],
        ]),
        mapToViewX: (x: number) => x, mapToViewY: (y: number) => y,
    });

    // 模拟 deferred 的第一帧：除翻格脉冲外全是空壳
    effects.setArt({
        spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
        hitFxPrefabs: new Map(),
    });

    const art = (effects as unknown as { art: Record<string, any> }).art;
    assert.ok(art.spawnFxPrefab, '出生光柱被空壳补丁冲掉了');
    assert.ok(art.deathFxPrefab, '死亡特效被空壳补丁冲掉了');
    assert.ok(art.buildingDestroyFxPrefab, '建筑摧毁特效被空壳补丁冲掉了');
    assert.deepEqual([...art.hitFxPrefabs.keys()].sort(), [1, 2, 3, 4],
        '四组受击图被空壳补丁冲掉了');

    // 法师这一下必须还能拿到自己的图（不是通用兜底，也不是别人的图）
    effects.playHitFx({ trait: 3, id: 1, x: 10, y: 20, durationSeconds: .15 }, 0);
    assert.equal(mapLayer.children.length, 1);
    assert.deepEqual(made, ['hit-法师'], `实例化的应该是法师那组图，实际 ${JSON.stringify(made)}`);

    // 再来一个只含「射手」的增量补丁：法师必须还在
    effects.setArt({
        spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
        hitFxPrefabs: new Map([[1, prefabOf('hit-射手2')]]),
    });
    const after = (effects as unknown as { art: Record<string, any> }).art;
    assert.equal(after.hitFxPrefabs.size, 4, '增量补丁不能把其余职业删掉');
    assert.notEqual(after.hitFxPrefabs, art.hitFxPrefabs, '合并生成独立 Map，保留此前快照');
    made.length = 0;
    art.hitFxPrefabs.get(1).make();
    assert.deepEqual(made, ['hit-射手'], '此前快照保留旧的同名资源');
    made.length = 0;
    after.hitFxPrefabs.get(1).make();
    assert.deepEqual(made, ['hit-射手2'], '同名键应以新补丁为准');
});

test('后补和运行期弹道资源合并保留旧快照，新资源覆盖同名键', () => {
    const { load, FakeNode } = loadViews();
    const oldPrefab = {}, newPrefab = {}, extraPrefab = {};
    const original = new Map([['old', oldPrefab], ['shared', oldPrefab]]);
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({ mapLayer: new FakeNode(), effectVisualPrefabs: original });
    const patch = new Map([['shared', newPrefab], ['extra', extraPrefab]]);
    world.applyDeferredArt({
        effectVisualPrefabs: patch, hitFxPrefabs: new Map(),
        spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
    });
    const snapshot = world.effectVisualPrefabs;
    assert.equal(snapshot.get('old'), oldPrefab);
    assert.equal(snapshot.get('shared'), newPrefab);
    assert.equal(snapshot.get('extra'), extraPrefab);
    assert.equal(original.get('shared'), oldPrefab);
    assert.equal(original.has('extra'), false);
    assert.equal(patch.size, 2);
    world.applyEffectPrefab('runtime', newPrefab);
    assert.equal(world.effectVisualPrefabs.get('runtime'), newPrefab);
    assert.equal(snapshot.has('runtime'), false);
});
