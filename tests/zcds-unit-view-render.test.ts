import assert from 'node:assert/strict';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';

test('静止帧不重复写位置、血条和染色，受伤与死亡仍即时更新', () => {
    const { load, bar, cc, FakeNode, presentationArt } = loadViews();
    const view = new (load('./ZCUnitView').ZCUnitView)();
    const writes = { root: 0, barPosition: 0, progress: 0, barFrame: 0, active: 0, tint: 0 };
    const rootPosition = view.node.setPosition.bind(view.node);
    view.node.setPosition = (...args: Parameters<typeof view.node.setPosition>) => {
        writes.root++;
        rootPosition(...args);
    };
    view.rootTransform = { setContentSize() {} };
    view.visualRoot = new FakeNode();
    view.sprite = { enabled: true, spriteFrame: null };
    view.fallback = { node: new FakeNode(), enabled: false, color: null };
    view.fallbackTransform = { setContentSize: (width: number, height: number) => { view.fallback.node.size = { width, height }; } };
    view.fallbackLabel = { node: new FakeNode(), enabled: true, string: '' };
    view.healthBar = bar();
    // 血条阵营不再走 `color` 染色，改成换填充图 —— 这里统计的是 `spriteFrame` 的写入次数。
    view.barFillPlayer = { name: 'jindutiao_b' } as any;
    view.barFillEnemy = { name: 'jindutiao_r' } as any;
    view.barFillEnemy2 = { name: 'jindutiao_y' } as any;
    const barPosition = view.healthBar.node.setPosition.bind(view.healthBar.node);
    view.healthBar.node.setPosition = (...args: Parameters<typeof view.healthBar.node.setPosition>) => {
        writes.barPosition++;
        barPosition(...args);
    };
    let progress = 0;
    Object.defineProperty(view.healthBar, 'progress', {
        get: () => progress,
        set: (value: number) => { writes.progress++; progress = value; },
    });
    let barFrame: unknown = null;
    Object.defineProperty(view.healthBar.barSprite, 'spriteFrame', {
        get: () => barFrame,
        set: (value: unknown) => {
            if (barFrame !== value) writes.barFrame++;
            barFrame = value;
        },
    });
    let active = true;
    Object.defineProperty(view.healthBar.node, 'active', {
        get: () => active,
        set: (value: boolean) => {
            // 模拟 Cocos Node.active 的同值早退，只统计真正的显隐切换。
            if (value !== active) writes.active++;
            active = value;
        },
    });
    const makeSkeleton = () => {
        const skeleton: any = {
            node: null,
            skeletonData: { getRuntimeData: () => ({ height: 916, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) },
            setAnimation: () => true,
            getCurrent: () => ({ trackTime: 0 }),
            customMaterial: null,
            premultipliedAlpha: false,
        };
        Object.defineProperty(skeleton, 'color', {
            get: () => null,
            set: () => { writes.tint++; },
        });
        return skeleton;
    };
    const prefab = { make: () => {
        const node = new FakeNode();
        const spine = new FakeNode('spine');
        spine.setParent(node);
        const skeleton = makeSkeleton();
        skeleton.node = spine;
        spine.getComponent = ((type: unknown) => type === cc.sp.Skeleton ? skeleton : null) as typeof spine.getComponent;
        return node;
    } };
    presentationArt.unitVisualPrefabs.set('test-unit', prefab);
    view.initialize({ unitId: 'test-unit', prefabSize: 1 });
    const unit = { hp: 100, maxHp: 100, owner: 'player', battleState: 'idle', facingRadians: 0, completedAttackCount: 0 };
    const definition = { hero: false, attackRange: 20 };
    const render = (now: number, x = 10) => view.render({ unit, definition, x, y: 20, now });
    render(0);
    const first = { ...writes };
    for (let frame = 1; frame <= 5; frame++) render(frame / 60);
    assert.deepEqual(writes, first);
    unit.hp = 80;
    render(.1);
    assert.equal(view.healthBar.progress, .8);
    assert.equal(view.healthBar.node.active, true);
    assert.equal(writes.progress, first.progress + 1);
    unit.owner = 'enemy';
    render(.2, 11);
    // 只加 1：render(.1) 那次只是掉血、阵营没变 ⇒ 填充图不变、不重复写；
    // 只有 render(.2) 切到敌方才换图写一次（比原来「每次刷 color」少写一次）。
    assert.equal(writes.barFrame, first.barFrame + 1);
    assert.equal(view.healthBar.barSprite.spriteFrame, view.barFillEnemy, '切到敌方要换成红色填充图');
    assert.equal(writes.root, first.root + 1);
    // 2026-10-14：非我方席位的单位要叠一层 #828282 灰（顶点色相乘）⇒ 阵营从 player 切到 enemy
    // 时顶点色多写一次。灰色与阵亡灰共用同一条通道，所以「切阵营」和「阵亡」各算一次写入。
    assert.equal(writes.tint, first.tint + 1, '切到其他玩家要写一次灰');
    unit.battleState = 'dead';
    render(.3, 11);
    assert.equal(view.healthBar.node.active, false);
    // 阵亡灰**优先于**其他玩家灰（阵亡那条 alpha 190 已在表达状态，再叠灰没有额外信息），
    // 但仍然是同一条通道的又一次写入 ⇒ 相对首帧共 +2。
    assert.equal(writes.tint, first.tint + 2, '阵亡要再写一次阵亡灰');
    const dead = { ...writes };
    render(.4, 11);
    assert.deepEqual(writes, dead);
});

test('对象池复用同一美术或切到无美术时，重置受伤窗口、染色与血条偏移', () => {
    const { load, bar, cc, FakeNode, presentationArt } = loadViews();
    const view = new (load('./ZCUnitView').ZCUnitView)();
    view.rootTransform = { setContentSize() {} };
    view.visualRoot = new FakeNode();
    view.sprite = { enabled: true, spriteFrame: null };
    view.fallback = { node: new FakeNode(), enabled: false, color: null };
    view.fallbackTransform = { setContentSize: (width: number, height: number) => { view.fallback.node.size = { width, height }; } };
    view.fallbackLabel = { node: new FakeNode(), enabled: true, string: '' };
    view.healthBar = bar();
    const makeSkeleton = () => ({
        node: null as any,
        color: null as any,
        skeletonData: { getRuntimeData: () => ({ height: 916, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) },
        setAnimation: () => true,
        getCurrent: () => ({ trackTime: 0 }),
        customMaterial: null,
        premultipliedAlpha: false,
    });
    const prefab = { make: () => {
        const node = new FakeNode();
        const spine = new FakeNode('spine');
        spine.setParent(node);
        const skeleton = makeSkeleton();
        skeleton.node = spine;
        spine.getComponent = ((type: unknown) => type === cc.sp.Skeleton ? skeleton : null) as typeof spine.getComponent;
        return node;
    } };
    const unit = { hp: 100, maxHp: 100, owner: 'player', battleState: 'idle', facingRadians: 0, completedAttackCount: 0 };
    const definition = { hero: false, attackRange: 20 };
    const render = (now: number) => view.render({ unit, definition, x: 0, y: 0, now });
    presentationArt.unitVisualPrefabs.set('test-unit', prefab);
    view.initialize({ unitId: 'test-unit', prefabSize: 1 });
    render(0);
    unit.hp = 50;
    unit.battleState = 'dead';
    render(.1);
    assert.equal(view.healthBar.node.active, false);
    view.initialize({ unitId: 'test-unit', prefabSize: 1.2 });
    unit.hp = 100;
    unit.battleState = 'idle';
    render(.2);
    assert.equal(view.healthBar.node.active, false);
    assert.equal(view.healthBar.node.position.y, view.barOffsetY * 1.2);
    assert.equal((view.visualSkeleton as any).color, cc.Color.WHITE);
    presentationArt.unitVisualPrefabs.delete('test-unit');
    view.initialize({ unitId: 'test-unit', prefabSize: .8 });
    render(.3);
    assert.equal(view.healthBar.node.active, false);
    assert.equal(view.healthBar.node.position.y, view.barOffsetY * .8);
});

test('Spine 尚未就绪时下一帧重试 idle，保持脚点和画布缩放', () => {
    const { load, bar, cc, FakeNode, presentationArt } = loadViews();
    const view = new (load('./ZCUnitView').ZCUnitView)();
    view.rootTransform = { setContentSize() {} };
    view.visualRoot = new FakeNode();
    view.sprite = { enabled: true, spriteFrame: null };
    view.fallback = { node: new FakeNode(), enabled: false, color: null };
    view.fallbackTransform = { setContentSize: (width: number, height: number) => { view.fallback.node.size = { width, height }; } };
    view.fallbackLabel = { node: new FakeNode(), enabled: true, string: '' };
    view.healthBar = bar();
    let attempts = 0;
    let made = 0;
    const makeSkeleton = () => {
        const main = made++ === 0;
        return {
            node: null as any,
            color: null as any,
            skeletonData: { getRuntimeData: () => ({ height: 916, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) },
            setAnimation: () => { if (!main) return {}; attempts++; return attempts === 1 ? null : {}; },
            getCurrent: () => ({ trackTime: 0 }),
            customMaterial: null,
            premultipliedAlpha: false,
        };
    };
    const prefab = { make: () => {
        const node = new FakeNode();
        const spine = new FakeNode('spine');
        spine.setParent(node);
        const skeleton = makeSkeleton();
        skeleton.node = spine;
        spine.getComponent = ((type: unknown) => type === cc.sp.Skeleton ? skeleton : null) as typeof spine.getComponent;
        return node;
    } };
    presentationArt.unitVisualPrefabs.set('test-unit', prefab);
    view.initialize({ unitId: 'test-unit', prefabSize: 1.2 });
    assert.equal(view.visualRoot.position.y, 0);
    assert.ok(Math.abs(view.visualNode.scale.y - 69.4 / 916 * 1.2) < 1e-9);
    assert.equal(attempts, 1);
    const presentation = {
        unit: { hp: 100, maxHp: 100, owner: 'player', battleState: 'idle', facingRadians: 0, completedAttackCount: 0 },
        definition: { hero: false, attackRange: 20 }, x: 0, y: 0, now: 0,
    };
    view.render(presentation);
    assert.equal(attempts, 2);
    view.render(presentation);
    assert.equal(attempts, 2);
});


test('Spine 契约动画缺失时直接抛错，不用空动画或旧格式兜底', () => {
    const { load, bar, cc, FakeNode, presentationArt } = loadViews();
    const view = new (load('./ZCUnitView').ZCUnitView)();
    view.rootTransform = { setContentSize() {} };
    view.visualRoot = new FakeNode();
    view.sprite = { enabled: true, spriteFrame: null };
    view.fallback = { node: new FakeNode(), enabled: false, color: null };
    view.fallbackTransform = { setContentSize: (width: number, height: number) => { view.fallback.node.size = { width, height }; } };
    view.fallbackLabel = { node: new FakeNode(), enabled: true, string: '' };
    view.healthBar = bar();
    const makeSkeleton = () => ({
        node: null as any,
        color: null as any,
        skeletonData: { getRuntimeData: () => ({ height: 916, animations: [{ name: 'idle' }] }) },
        setAnimation: () => true,
        getCurrent: () => ({ trackTime: 0 }),
        customMaterial: null,
        premultipliedAlpha: false,
    });
    const prefab = { make: () => {
        const node = new FakeNode();
        const spine = new FakeNode('spine');
        spine.setParent(node);
        const skeleton = makeSkeleton();
        skeleton.node = spine;
        spine.getComponent = ((type: unknown) => type === cc.sp.Skeleton ? skeleton : null) as typeof spine.getComponent;
        return node;
    } };
    presentationArt.unitVisualPrefabs.set('test-unit', prefab);
    assert.throws(() => view.initialize({ unitId: 'test-unit', prefabSize: 1 }), /缺少动画 move\/attack/);
});

test('white 兜底 Sprite 随兵种尺寸和阵营更新，有美术时隐藏，复用后恢复', () => {
    const { load, FakeNode } = loadViews();
    const { ZCUnitView } = load('./ZCUnitView');
    const view = new ZCUnitView();
    view.sprite = { enabled: true, spriteFrame: {} };
    const node = new FakeNode();
    view.fallback = { node, enabled: false, color: null };
    view.fallbackTransform = { setContentSize: (width: number, height: number) => { view.fallback.node.size = { width, height }; } };
    view.fallbackLabel = { node: new FakeNode(), enabled: false, string: '' };
    const unit = { owner: 'player' };
    const definition = { hero: false, attackRange: 20 };
    view.renderFallback(unit, definition);
    assert.equal(view.fallback.enabled, true);
    assert.deepEqual(node.size, { width: 18, height: 18 });
    assert.equal(node.position.y, 9);
    assert.equal(view.fallbackLabel.string, '兵');
    const playerColor = view.fallback.color;
    unit.owner = 'enemy';
    definition.hero = true;
    view.renderFallback(unit, definition);
    assert.deepEqual(node.size, { width: 26, height: 26 });
    assert.equal(node.position.y, 13);
    assert.equal(view.fallbackLabel.string, '将');
    assert.notDeepEqual(view.fallback.color, playerColor);
    view.visualNode = new FakeNode();
    view.renderFallback(unit, definition);
    assert.equal(view.fallback.enabled, false);
    assert.equal(view.fallbackLabel.enabled, false);
    view.visualNode = null;
    definition.hero = false;
    definition.attackRange = 120;
    view.renderFallback(unit, definition);
    assert.equal(view.fallback.enabled, true);
    assert.equal(view.fallbackLabel.enabled, true);
    assert.deepEqual(node.size, { width: 18, height: 18 });
    assert.equal(view.fallbackLabel.string, '弓');
});

test('主角皮肤和四席配色同步替换主骨架与描边，池复用不串色，阵亡优先变灰', () => {
    const { load, bar, cc, FakeNode, presentationArt } = loadViews();
    const view = new (load('./ZCUnitView').ZCUnitView)();
    view.rootTransform = { setContentSize() {} };
    view.visualRoot = new FakeNode();
    view.sprite = { enabled: true, spriteFrame: null };
    view.fallback = { node: new FakeNode(), enabled: false, color: null };
    view.fallbackTransform = { setContentSize() {} };
    view.fallbackLabel = { node: new FakeNode(), enabled: true, string: '' };
    view.healthBar = bar();

    const defaultData = { name: 'tqzj', getRuntimeData: () => ({ y: 0, height: 1000, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) };
    const assassinData = { name: 'gjsw', getRuntimeData: () => ({ y: 0, height: 500, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) };
    const knightData = { name: 'jxjysw', getRuntimeData: () => ({ y: 0, height: 700, animations: [{ name: 'idle' }, { name: 'move' }, { name: 'attack' }] }) };
    const makeSkeleton = () => ({
        node: null as any,
        color: null as any,
        skeletonData: defaultData,
        setAnimation: () => ({}),
        getCurrent: () => ({ trackTime: 0 }),
        customMaterial: null,
        premultipliedAlpha: false,
    });
    const prefab = {
        name: '主角铁拳',
        make: () => {
            const node = new FakeNode('主角铁拳');
            const spine = new FakeNode('spine');
            spine.setParent(node);
            const skeleton = makeSkeleton();
            skeleton.node = spine;
            spine.getComponent = ((type: unknown) => type === cc.sp.Skeleton ? skeleton : null) as typeof spine.getComponent;
            return node;
        },
    };
    presentationArt.unitVisualPrefabs.set('1001', prefab);
    view.setPresentationArt(presentationArt);

    // 1. 穿刺客皮肤（gjsw，高 500）：主骨架与描边副本都换成 gjsw，缩放按 69.4 / 500 归一化
    view.initialize({ unitId: '1001', prefabSize: 1 }, assassinData);
    assert.strictEqual((view as any).visualSkeleton.skeletonData, assassinData);
    assert.strictEqual((view as any).outlineCopySkeleton.skeletonData, assassinData);
    assert.ok(Math.abs((view as any).visualNode.scale.y - 69.4 / 500) < 1e-9);

    // 2. 同节点池复用到重剑皮肤（jxjysw，高 700）：重建视觉与描边副本，不能沿用 gjsw
    view.initialize({ unitId: '1001', prefabSize: 1 }, knightData);
    assert.strictEqual((view as any).visualSkeleton.skeletonData, knightData);
    assert.strictEqual((view as any).outlineCopySkeleton.skeletonData, knightData);
    assert.ok(Math.abs((view as any).visualNode.scale.y - 69.4 / 700) < 1e-9);

    // 3. 切回默认外观（skinSkeletonData = null）：恢复 prefab 原骨架（高 1000）
    view.initialize({ unitId: '1001', prefabSize: 1 }, null);
    assert.strictEqual((view as any).visualSkeleton.skeletonData, defaultData);
    assert.strictEqual((view as any).outlineCopySkeleton.skeletonData, defaultData);
    assert.ok(Math.abs((view as any).visualNode.scale.y - 69.4 / 1000) < 1e-9);

    // 四席复用同一个单位，主骨架、描边必须同步换色，敌方不再叠暗色。
    const definition = { unitId: 'pea', prefabPath: 'skel/豌豆射手/豌豆射手', prefabSize: 1, attackRange: 20 };
    const variants = {
        player: { ...defaultData, name: 'blue' }, enemy: { ...defaultData, name: 'red' },
        enemy2: { ...defaultData, name: 'yellow' }, enemy3: { ...defaultData, name: 'purple' },
    };
    presentationArt.unitVisualPrefabs.set('pea', prefab);
    view.setPresentationArt({ ...presentationArt, factionSkeletons: new Map([[definition.prefabPath, variants]]) });
    for (const [owner, data] of Object.entries(variants)) {
        view.initialize(definition, null, owner);
        const unit = { hp: 100, maxHp: 100, owner, battleState: 'idle', facingRadians: 0, completedAttackCount: 0 };
        view.render({ unit, definition, x: 0, y: 0, now: 0 });
        assert.equal(view.visualSkeleton.skeletonData, data);
        assert.equal(view.outlineCopySkeleton.skeletonData, data);
        assert.equal(view.visualSkeleton.color, cc.Color.WHITE);
        unit.battleState = 'dead';
        view.render({ unit, definition, x: 0, y: 0, now: 1 });
        assert.notEqual(view.visualSkeleton.color, cc.Color.WHITE);
    }
});
