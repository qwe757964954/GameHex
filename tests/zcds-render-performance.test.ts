import { componentControllerModule } from './helpers/controller-context';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { configureZCMap, ZC_HEX_CONFIG } from '../assets/script/app/zcds/model/ZCMapConfig';
import type { buildZCWallPlacements, ZCWallSpritePlacement } from '../assets/script/app/zcds/view/ZCWallGeometry';
import type { ZCGameRenderFrame } from '../assets/script/app/zcds/model/ZCGameRenderFrame';
import { ZCNodePool } from '../assets/script/app/zcds/view/ZCNodePool';
import { ZCPathWorkspace, ZCTargetingSystem } from '../assets/script/app/zcds/model/systems/ZCTargetingSystem';
import { loadViews } from './helpers/zcds-view-fixtures';
import { assetPath } from './helpers/asset-paths';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));

type BuildWallPlacements = typeof buildZCWallPlacements;

function makeWallFrame(
    terrainRevision: number,
    hexes: Array<{ id: number }>,
    connectedDevelopedHexIds: (id: number) => readonly number[],
): ZCGameRenderFrame {
    return {
        terrainRevision,
        snapshot: { hexes },
        hexesById: new Map(hexes.map(state => [state.id, {
            connectedDevelopedHexIds: connectedDevelopedHexIds(state.id),
        }])),
    } as unknown as ZCGameRenderFrame;
}

test('中立特性索引在真实构造后可首帧刷新，并替换上一静态帧状态', () => {
    const { load } = loadViews();
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({});
    const patrol = { id: 1, neutralFeature: { awake: false } };
    const claimed = { id: 2, neutralFeature: { claimed: true } };
    world.refreshNeutralFeatureHexIds({ snapshot: { hexes: [patrol, claimed, { id: 3 }] } });
    assert.equal(world.neutralFeatureHexStates.size, 2);
    assert.equal(world.neutralFeatureHexStates.get(1), patrol);
    assert.equal(world.neutralFeatureHexStates.get(2), claimed);
    world.refreshNeutralFeatureHexIds({ snapshot: { hexes: [] } });
    assert.equal(world.neutralFeatureHexStates.size, 0);
    world.destroy();
});

test('单位整体轮廓只建一份共享材质，并随对局渲染层销毁', () => {
    const { load } = loadViews();
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({
        unitOutlineCopyEffect: { name: 'unit-outline-copy' },
    });
    const material = world.unitOutlineCopyMaterial;
    assert.ok(material);
    assert.equal(material.isValid, true);
    world.destroy();
    assert.equal(material.isValid, false);
});

function wallTestHexes() {
    return ZC_HEX_CONFIG.map(hex => ({
        id: hex.id, owner: 'neutral', building: 'none', developmentResolved: false, wallHp: 0, wallBreachedEdge: null,
    }));
}

test('城墙只在地形变化时重铺，单边击破后复用 Sprite 节点', () => {
    const { cc, makeWallRenderer } = loadViews();
    const { renderer, wallGeometry, wallLayer } = makeWallRenderer();
    const hexes = wallTestHexes();
    const hex = hexes[ZC_HEX_CONFIG.find(hex => hex.playable)!.id];
    Object.assign(hex, { owner: 'player', developmentResolved: true, wallHp: 100 });
    const makeFrame = (revision: number) => makeWallFrame(revision, hexes, id => id === hex.id ? [id] : []);
    const active = () => wallLayer.children.map(node => node.getComponent(cc.Sprite)).filter(sprite => sprite.enabled);
    const frame = makeFrame(0);
    renderer.render(frame);
    assert.equal(active().length, 12);
    const nodes = [...wallLayer.children];
    const cached = wallGeometry.edges(hex.id);

    hex.wallHp = 50;
    for (let i = 0; i < 120; i += 1) renderer.render(frame);
    assert.deepEqual(wallLayer.children, nodes);
    Object.assign(hex, { wallHp: 0, wallBreachedEdge: 2 });
    renderer.render(frame);
    assert.equal(active().length, 12, '同版本不重铺墙段');
    renderer.render(makeFrame(1));
    assert.equal(active().length, 11, '破口移除一段墙，两端改用端帽');
    assert.deepEqual(wallLayer.children, nodes);
    assert.equal(wallGeometry.edges(hex.id), cached);

    hex.wallBreachedEdge = null;
    renderer.render(makeFrame(2));
    assert.equal(active().length, 0);
    renderer.destroy();
    assert.ok(nodes.every(node => !node.isValid));
    assert.equal(wallLayer.isValid, true);
});

test('相邻同阵营保留外墙，单边破口的端帽贴到实际缺口', () => {
    const { load, makeWallRenderer } = loadViews();
    const build = load('./ZCWallGeometry').buildZCWallPlacements as BuildWallPlacements;
    const { wallGeometry } = makeWallRenderer();
    const first = ZC_HEX_CONFIG.find(hex => hex.playable && hex.neighbors.length > 0)!;
    const second = ZC_HEX_CONFIG[first.neighbors[0]];
    const hexes = wallTestHexes();
    const connected = [first.id, second.id];
    for (const id of connected) Object.assign(hexes[id], { owner: 'player', developmentResolved: true, wallHp: 100 });
    const frame = makeWallFrame(0, hexes, id => connected.includes(id) ? connected : []);
    const placements = build(frame, wallGeometry);
    assert.equal(placements.filter(piece => piece.part.startsWith('edge_')).length, 10);
    const caps = (pieces: readonly ZCWallSpritePlacement[]) =>
        pieces.filter(piece => /^join_(1|2|4|8|16|32)$/.test(piece.part));
    assert.equal(caps(placements).length, 0);
    assert.ok(placements.every((piece, i) => i === 0 || placements[i - 1].y >= piece.y));

    const shared = wallGeometry.edges(first.id).findIndex(edge => edge.adjacentId === second.id);
    const brokenEdge = (shared + 3) % 6;
    Object.assign(hexes[first.id], { wallHp: 0, wallBreachedEdge: brokenEdge });
    const ends = caps(build(frame, wallGeometry));
    assert.equal(ends.length, 2);
    const edge = wallGeometry.edges(first.id)[brokenEdge];
    for (const [x, y] of [[edge.startX, edge.startY], [edge.endX, edge.endY]]) {
        assert.ok(ends.some(end => Math.hypot(end.x - x, end.y - y) < 1e-6));
    }
});

test('三路交点选择三向接头，无墙邻格保留共边，不同阵营分别拼接', () => {
    const { load, makeWallRenderer } = loadViews();
    const build = load('./ZCWallGeometry').buildZCWallPlacements as BuildWallPlacements;
    const { ZC_WALL_PARTS } = load('./ZCWallGeometry');
    const { wallGeometry } = makeWallRenderer();
    const first = ZC_HEX_CONFIG.find(hex => hex.playable && hex.neighbors.length > 0)!;
    const second = ZC_HEX_CONFIG[first.neighbors[0]];
    const hexes = wallTestHexes();
    const connected = [first.id, second.id];
    for (const id of connected) Object.assign(hexes[id], { owner: 'player', developmentResolved: true });
    hexes[first.id].wallHp = 100;
    const frame = makeWallFrame(0, hexes, id => connected.includes(id) ? connected : []);
    const edges = (pieces: readonly ZCWallSpritePlacement[]) => pieces.filter(piece => piece.part.startsWith('edge_'));
    assert.equal(edges(build(frame, wallGeometry)).length, 6);

    const shared = wallGeometry.edges(second.id).findIndex(edge => edge.adjacentId === first.id);
    Object.assign(hexes[second.id], { wallHp: 0, wallBreachedEdge: shared });
    const junctions = build(frame, wallGeometry);
    assert.equal(junctions.filter(piece => piece.part === 'join_21' || piece.part === 'join_42').length, 2);
    assert.ok(junctions.every(piece => ZC_WALL_PARTS.includes(piece.part)));

    Object.assign(hexes[second.id], { wallHp: 100, wallBreachedEdge: null });
    const split = build(makeWallFrame(1, hexes, id => connected.includes(id) ? [id] : []), wallGeometry);
    assert.equal(edges(split).length, 11, '两个分组提交的同一条共边只拼一次');

    hexes[second.id].owner = 'enemy';
    const opposed = build(makeWallFrame(2, hexes, id => connected.includes(id) ? [id] : []), wallGeometry);
    assert.equal(opposed.filter(piece => piece.owner === 'player').length, 12);
    assert.equal(opposed.filter(piece => piece.owner === 'enemy').length, 12);
});

test('城墙按开战席位选择整套皮肤，旧回包、未知和缺件统一回退默认', () => {
    const { cc, makeWallRenderer } = loadViews();
    const { renderer, wallLayer } = makeWallRenderer('wallSkin_2_join_1');
    const hexes = wallTestHexes();
    const ids = ZC_HEX_CONFIG.filter(hex => hex.playable).slice(0, 2).map(hex => hex.id);
    Object.assign(hexes[ids[0]], { owner: 'player', developmentResolved: true, wallHp: 100 });
    Object.assign(hexes[ids[1]], { owner: 'enemy', developmentResolved: true, wallHp: 100 });
    const frame = makeWallFrame(0, hexes, id => ids.includes(id) ? [id] : []);
    const count = (skin: number) => wallLayer.children.filter(node =>
        node.getComponent(cc.Sprite).spriteFrame.name.startsWith('wallSkin_' + skin + '_')).length;

    renderer.render(frame);
    assert.equal(count(0), 24, '旧回包采用默认墙体');
    renderer.setWallSkins({ player: { wallId: 2, wallSkinId: 1 }, enemy: { wallSkinId: 2 } });
    renderer.render(frame);
    assert.equal(count(1), 12);
    assert.equal(count(0), 12, '缺少任何帧时整套回退，避免异色接头');
    renderer.setWallSkins({ player: { wallId: 1, wallSkinId: 99 }, enemy: { wallId: 1 } });
    renderer.render(frame);
    assert.equal(count(0), 24, '未知皮肤和只含 wallId 的回包采用默认墙体');

    const complete = makeWallRenderer();
    complete.renderer.setWallSkins({ player: { wallSkinId: 1 }, enemy: { wallSkinId: 2 } });
    complete.renderer.render(frame);
    assert.equal(complete.wallLayer.children.filter(node =>
        node.getComponent(cc.Sprite).spriteFrame.name.startsWith('wallSkin_2_')).length, 12);
});

test('默认、熔岩和冰晶城墙散图覆盖同一组直墙和接头', () => {
    const { load } = loadViews();
    const { ZC_WALL_PARTS } = load('./ZCWallGeometry');
    for (const skin of [0, 1, 2]) {
        for (const part of ZC_WALL_PARTS) {
            const image = assetPath('image/buildings/walls/skins/wallSkin_' + skin + '_' + part + '.png');
            const meta = JSON.parse(readFileSync(image + '.meta', 'utf8'));
            assert.equal(meta.subMetas.f9941.userData.packable, true, image);
        }
    }
});

test('有界节点池按类型复用、恢复 active，超容量销毁，场景退出清空', () => {
    const { FakeNode } = loadViews();
    const pool = new ZCNodePool<InstanceType<typeof FakeNode>>(2, 1);
    let created = 0;
    const create = () => { created++; return new FakeNode(); };
    const first = pool.acquire('arrow', create);
    pool.release('arrow', first);
    assert.equal(first.active, false);
    const second = pool.acquire('arrow', create);
    assert.equal(second, first);
    assert.equal(second.active, true);
    const melee = pool.acquire('melee', create);
    assert.notEqual(melee, first);
    pool.release('arrow', first);
    const excess = create();
    pool.release('arrow', excess);
    assert.equal(excess.isValid, false);
    pool.release('melee', melee);
    const overTotal = create();
    pool.release('area', overTotal);
    assert.equal(overTotal.isValid, false);
    pool.destroy();
    assert.equal(first.isValid, false);
    assert.equal(melee.isValid, false);
    assert.equal(created, 4);
});

test('单位逻辑帧之间连续插值，攻击状态不改动，长帧与结束状态直接定位', () => {
    const { load } = loadViews();
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({});
    const rendered: any[] = [];
    world.unitEntityBySource.set(4, 1);
    world.unitViews.set(1, { render: (value: any) => rendered.push(value) });
    const unit = { id: 4, unitId: 'test', freeX: 0, freeY: 0, battleState: 'move' };
    const frame = {
        unitDefinitionsById: new Map([['test', {}]]),
        hexesById: new Map(),
        interpolationAlpha: 0,
        simulationStepSeconds: 0.05,
        snapshot: { elapsedSeconds: 0, pendingSeconds: 0, status: 'playing' },
    };
    world.renderUnitEntity(unit, frame);
    unit.freeX = 10; unit.battleState = 'attack';
    frame.snapshot.elapsedSeconds = .05;
    world.renderUnitEntity(unit, frame);
    assert.equal(rendered.at(-1).x, 0);
    frame.snapshot.pendingSeconds = .025;
    frame.interpolationAlpha = 0.5;
    world.renderUnitEntity(unit, frame);
    const scale = load('./ZCGameViewUtil').mapToViewX(1);
    assert.equal(rendered.at(-1).x, 5 * scale);
    assert.equal(unit.freeX, 10);
    assert.equal(rendered.at(-1).unit.battleState, 'attack');
    frame.snapshot.elapsedSeconds = .1; frame.snapshot.pendingSeconds = 0; frame.interpolationAlpha = 0; unit.freeX = 20;
    world.renderUnitEntity(unit, frame);
    assert.equal(rendered.at(-1).x, 10 * scale);
    frame.snapshot.elapsedSeconds = 1; unit.freeX = 50;
    world.renderUnitEntity(unit, frame);
    assert.equal(rendered.at(-1).x, 50 * scale);
    frame.snapshot.status = 'victory'; frame.interpolationAlpha = 1; unit.freeX = 60; frame.snapshot.elapsedSeconds = 1.05;
    world.renderUnitEntity(unit, frame);
    assert.equal(rendered.at(-1).x, 60 * scale);
});

test('特效节点按视觉类型复用，初始化重置，表现时间包含不足逻辑步的余量', () => {
    const { load, FakeNode } = loadViews();
    const nodes: any[] = [], calls: any[] = [];
    const prefab = { make: () => {
        const node = new FakeNode();
        node.getComponent = (() => ({ initialize: (visual: any) => calls.push(['init', visual]), attachVisualPrefab() {}, render: (event: any, now: number) => calls.push([event.id, now]) })) as any;
        nodes.push(node); return node;
    } };
    const visual = {};
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({ board: new FakeNode(), mapLayer: new FakeNode(), effectPrefab: prefab, effectVisualPrefabs: new Map([['arrow', visual]]) });
    const event = { id: 1, skillId: 'test', fromX: 0, fromY: 0, effectPrefabPath: 'arrow' };
    const model = { snapshot: { combatEvents: [event], elapsedSeconds: 1, pendingSeconds: .025, status: 'playing' } };
    world.renderEffectSystem(model);
    assert.deepEqual(calls.at(-1), [1, 1.025]);
    model.snapshot.combatEvents = [];
    world.renderEffectSystem(model);
    assert.equal(nodes[0].active, false);
    model.snapshot.combatEvents = [{ ...event, id: 2 }];
    world.renderEffectSystem(model);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].active, true);
    assert.equal(calls.filter(call => call[0] === 'init').length, 2);
    model.snapshot.combatEvents = [{ ...event, id: 3, effectPrefabPath: 'slash' }];
    world.renderEffectSystem(model);
    assert.equal(nodes.length, 2, '不同视觉类型必须使用不同池');
    world.destroy();
    assert.ok(nodes.every(node => !node.isValid));
});

test('复用单位和特效视觉子树，同时从头播放动画', () => {
    for (const name of ['ZCUnitView', 'ZCCombatEffectView']) {
        const { load, cc, FakeNode, setArtQueries } = loadViews();
        let created = 0, animationPlayed = 0, animationStopped = 0, skeletonPlayed = 0;
        const prefab = { name: 'probe', make: () => {
            created++;
            const node = new FakeNode('probe');
            const animation = { clips: [{ name: 'unit-idle' }], stop: () => animationStopped++, play: () => animationPlayed++ };
            node.getComponent = ((type: { name?: string }) => type?.name === 'Animation' ? animation : null) as any;
            // 单位视图按固定 `spine` 子节点取骨架；特效视图仍走根节点的 Animation。
            const spine = new FakeNode('spine');
            spine.setParent(node);
            const skeleton = {
                node: spine,
                color: null,
                skeletonData: { getRuntimeData: () => ({ height: 916, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) },
                setAnimation: () => { skeletonPlayed++; return {}; },
                customMaterial: null,
                premultipliedAlpha: false,
            };
            spine.getComponent = ((type: unknown) => type === cc.sp.Skeleton ? skeleton : null) as typeof spine.getComponent;
            return node;
        } };
        const view = new (load(`./${name}`)[name])();
        // ZCUnitView 的 visualRoot 是 prefab 绑定的固定容器（不再运行时兜底新建），桩按同一形态给一份。
        if (name === 'ZCUnitView') view.visualRoot = new FakeNode('VisualRoot');
        else view.graphics = { clear() {} };
        const definition = { unitId: 'probe', prefabSize: 1 };
        if (name === 'ZCUnitView') setArtQueries({ resolveUnitPrefab: () => prefab });
        view.initialize(name === 'ZCUnitView' ? definition : prefab);
        if (name === 'ZCUnitView') {
            assert.equal(view.visualRoot.position.y, 0, '骨架脚点即逻辑脚点，视觉容器不再上移');
            assert.equal(view.visualNode.parent, view.visualRoot, '兵种美术必须挂在脚点校准容器下');
        }
        view.initialize(name === 'ZCUnitView' ? definition : prefab);
        // 单位首次挂载会另建一份整体轮廓副本（特效没有）。
        assert.equal(created, name === 'ZCUnitView' ? 2 : 1, `${name} 节点创建次数`);
        if (name === 'ZCUnitView') {
            assert.equal(skeletonPlayed, 2, '单位视图复用后要重播 Spine 待机');
            assert.equal(animationPlayed, 0, '单位视图不得再走 Animation');
        } else {
            assert.equal(animationPlayed, 2, '特效视图复用后要重播 Animation');
            assert.ok(animationStopped >= 1, '特效视图复用前要 stop 旧动画');
            assert.equal(skeletonPlayed, 0, '特效视图不走 Spine');
        }
        const previous = view.visualNode;
        if (name === 'ZCUnitView') setArtQueries({});
        view.initialize(name === 'ZCUnitView' ? definition : null);
        assert.equal(previous.isValid, false, name);
    }
});

test('未启用渐进表现时缺失 Prefab 保持透明，弹道仍每帧移动', () => {
    const { load, FakeNode } = loadViews();
    const view = new (load('./ZCCombatEffectView').ZCCombatEffectView)();
    let clears = 0;
    const drawn = [];
    view.spriteNode = new FakeNode();
    view.sprite = {};
    view.graphics = {
        clear: () => clears++,
        // 这几个方法只用来「证明它们没被调用」。
        moveTo: (...a) => drawn.push(['moveTo', ...a]),
        lineTo: (...a) => drawn.push(['lineTo', ...a]),
        ellipse: (...a) => drawn.push(['ellipse', ...a]),
        fill: () => drawn.push(['fill']),
        stroke: () => drawn.push(['stroke']),
    };
    const event = { id: 1, type: 2, owner: 'player', empowered: false, fromX: 0, fromY: 0, toX: 10, toY: 0, startedAt: 1, durationSeconds: 1 };
    view.initialize(null);
    view.render(event, 1);
    view.render(event, 1.5);
    // 首帧清一次；第二帧是 projectile ⇒ 不再清（与旧口径一致）。
    assert.equal(clears, 2, '初始化清一次，弹道首帧清一次，随后只移动');
    assert.deepEqual(drawn, [], '弹道移动不得触发任何矢量绘制');
    assert.equal(view.node.position.x, load('./ZCGameViewUtil').mapToViewX(5));
    // area 型同样不再画椭圆，但仍要清屏、仍要定位到命中点。
    view.render({ ...event, id: 2, type: 3, radius: 3 }, 1);
    assert.equal(clears, 3, '非弹道事件仍走一次 clear');
    assert.deepEqual(drawn, [], 'area 型不得再画椭圆');
});

test('地块内容不变时不重复写 Sprite，生命和建筑冷却仍更新', () => {
    const { load, bar } = loadViews();
    const view = new (load('./ZCHexView').ZCHexView)();
    // render 每帧都走 renderHealthBar（下面只覆盖了 terrain / content / cooldown 三段），
    // 而它现在按「Inspector 绑定即必填」直接读 healthBar。
    view.healthBar = bar();
    // `applyActivationFx` 每帧也会把建筑外观缩放复位到基准值 ⇒ 同样按 prefab 的真实绑定补节点，
    // 否则这条用例会撞 `buildingSprite` 为 null（桩缺哪个引用，哪个用例当场红）。
    view.buildingSprite = { node: bar().node, enabled: true, spriteFrame: null, color: null };
    view.groundGlow = { node: bar().node };
    view.buildingLayer = bar().node;
    let terrain = 0, content = 0, cooldown = 0;
    view.renderTerrain = () => terrain++;
    view.renderContent = () => content++;
    view.renderCooldown = () => cooldown++;
    const presentation = { state: { owner: 'player', state: 'developable', hp: 100, maxHp: 100, developmentCost: 25 }, playerGold: 24, canDevelop: true, cooldown: null };
    view.render(presentation);
    for (let frame = 0; frame < 10; frame++) view.render(presentation);
    assert.equal(terrain, 1); assert.equal(content, 1); assert.equal(cooldown, 11);
    presentation.playerGold = 25;
    view.render(presentation);
    assert.equal(content, 2, '金币达到开发价格时刷新提示颜色');
    presentation.state.owner = 'enemy';
    view.render(presentation);
    assert.equal(terrain, 3);
});

test('BFS 工作区与原算法在阻挡变化、排序平局和标记溢出时首步一致', () => {
    const neighbors = [[1, 2], [0, 3, 4], [0, 4], [1, 5], [1, 2, 5], [3, 4]];
    const workspace = new ZCPathWorkspace(neighbors.length);
    for (let mask = 0; mask < 64; mask++) for (let goal = 1; goal < 6; goal++) {
        const canEnter = (id: number) => !(mask & (1 << id));
        const rank = (id: number) => id % 2;
        const original = ZCTargetingSystem.findPathStep({
            start: 0, isGoal: id => id === goal, neighborsOf: id => neighbors[id], canEnter, rank,
        });
        const optimized = ZCTargetingSystem.findPathStep({
            start: 0, isGoal: id => id === goal, neighborsOf: id => neighbors[id], canEnter, rank, workspace,
        });
        assert.equal(optimized, original);
    }
    workspace.generation = 0xffffffff;
    assert.equal(ZCTargetingSystem.findPathStep({
        start: 0, isGoal: id => id === 5, neighborsOf: id => neighbors[id],
        canEnter: () => true, rank: () => 0, workspace,
    }), 1);
    assert.equal(workspace.generation, 1);
});

test('游戏帧循环由运行控制器推进，组件只派发帧事件', () => {
    const view = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    const controller = readFileSync('assets/script/app/zcds/application/ZCBattleRuntimeController.ts', 'utf8');
    assert.doesNotMatch(view, /model\.tick\(|drainPresentationEvents\(/);
    // 帧事件 payload 改为复用实例（不再每帧新建对象）：接线仍要求派发 FRAME，Controller 只消费 dt。
    // 「禁止内联对象字面量」由 tests/zcds-hotpath-allocation.test.ts 守卫。
    assert.match(view, /private readonly framePayload: \{ dt: number \} = \{ dt: 0 \};/);
    assert.match(view, /emit\(ZC_BATTLE_EVENTS\.FRAME, this\.framePayload\)/);
    assert.match(view, /this\.framePayload\.dt = dt/);
    assert.match(controller, /model\.tick\(dt\)/);
    assert.match(controller, /this\.renderClock >= 0\.15/);
});

test('城墙边→邻格匹配不得把同一个邻格分给两条边（阈值 ≥0.85）', () => {
    const { load } = loadViews();
    const { ZCWallGeometry } = load('./ZCWallGeometry');
    const fallback = JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8'));
    // 本图块不是正六边形（face 123×90 ⇒ 水平边 61.5 / 斜边 54.5），相邻两条边的法线只差 49.4°：
    // 实测邻居偏移 (36,21)（轴角 30.3°）相对 edge5 法线（-12.2°）的 cos 高达 0.737。
    // 阈值用 0.7 时，棋盘边缘「右下方向没有邻居」的边会误选右上邻格，而城墙渲染
    // 一旦发现 connected.has(adjacentId) 就当「同簇内部边」跳过 ⇒ 外轮廓缺一段（「靠近外层会断」）。
    // 判据：正确匹配的 cos 实测最小 0.951、误匹配 0.737 ⇒ 同一邻格不该被方向不同的两条边同时选中。
    try {
        for (const file of ['normal.json', 'standard_3.json', 'standard_4.json']) {
            configureZCMap(JSON.parse(readFileSync(assetPath(`config/maps/${file}`), 'utf8')));
            const hexes = ZC_HEX_CONFIG;                    // configureZCMap 之后的真源
            // 每张地图独立一个几何缓存（等价于产品路径 initialize 时 setMap）。
            const geometry = new ZCWallGeometry();
            geometry.setMap(hexes);
            const duplicated: string[] = [];
            for (const hex of hexes) {
                if (!hex.playable) continue;
                const seen = new Map<number, number[]>();
                geometry.edges(hex.id).forEach((segment: { adjacentId: number | null }, edge: number) => {
                    if (segment.adjacentId === null) return;
                    const list = seen.get(segment.adjacentId) ?? [];
                    list.push(edge);
                    seen.set(segment.adjacentId, list);
                });
                for (const [id, edges] of seen) {
                    if (edges.length > 1) duplicated.push(`hex=${hex.id} 邻格${id}←edge${edges.join(',')}`);
                }
            }
            assert.equal(duplicated.length, 0,
                `${file}：同一邻格被两条边同时选中 ${duplicated.length} 处（阈值被调松？）\n  ${duplicated.slice(0, 5).join('\n  ')}`);
        }
    } finally {
        configureZCMap(fallback);
    }
});
