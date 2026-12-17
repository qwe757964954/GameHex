import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';
import { ZC_HEX_ACTIVATION_SECONDS } from '../assets/script/app/zcds/model/ZCBattlePresentationQueue';
import { installZCNeutralTestCatalog, ZC_TEST_ITEM } from './helpers/zcds-neutral-catalog';
import { ZC_MONSTER_AWAKE_RED } from '../assets/script/app/zcds/model/ZCMonsterPresentation';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);
installZCNeutralTestCatalog();

test('野怪地表在阵营底色下方，重复设置和池化清理不改变图层顺序', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const root = new cc.Node('hex');
    const tile = view.tileSprite.node;
    const ground = new cc.Node('MonsterGround');
    tile.setParent(root);
    ground.setParent(root);
    view.monsterGround = { node: ground, spriteFrame: null };
    const frame = { name: 'monster_ground' };
    view.setMonsterGround(frame);
    view.setMonsterGround(frame);
    assert.deepEqual(root.children, [ground, tile]);
    assert.equal(ground.active, true);
    assert.equal(view.monsterGround.spriteFrame, frame);
    view.setMonsterGround(null);
    assert.equal(ground.active, false);
    assert.equal(view.monsterGround.spriteFrame, null);
});

test('野怪按钮显示我方独立解锁、集火与小数冷却状态，归属后隐藏', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.monsterFocusButton = { node: bar().node, interactable: true };
    view.monsterFocusLabel = { node: bar().node, string: '', color: null };
    view.onLoad();
    const textColor = () => [view.monsterFocusLabel.color.r, view.monsterFocusLabel.color.g, view.monsterFocusLabel.color.b];
    const feature = { awake: false, claimed: false, unlockedOwners: ['enemy'], focusOwners: [], focusReadyAt: {} };
    const state = { neutralFeature: feature };
    view.renderMonsterFocus(state, 0);
    assert.equal(view.monsterFocusButton.node.active, true);
    //  🔴 按钮**恒可点**（2026-11-26 第 56 批）：「能不能集火」不再靠 `interactable = false` 沉默，
    //  改成点了由模型回原因、控制器弹「相邻地块才能集火野怪」。这里断言的是**可点**，
    //  「现在不能集火」的视觉由下面两条（文案收起 + 底特效压灰）表达。
    assert.equal(view.monsterFocusButton.interactable, true, '未解锁也要可点，否则玩家得不到任何反馈');
    // 未解锁：整段文字收起（2026-11-25「隐藏未解锁的文字提示」）—— 只留底特效定格 + 压灰。
    assert.equal(view.monsterFocusLabel.node.active, false, '未解锁不显示任何文案');
    assert.equal(view.monsterFocusLabel.string, '', '锁定时连字符串都不留');
    assert.deepEqual(textColor(), [130, 140, 150]);
    feature.unlockedOwners.push('player');
    view.renderMonsterFocus(state, 0);
    assert.equal(view.monsterFocusLabel.node.active, true, '解锁后文字要回来（池化复用不能一直藏着）');
    assert.equal(view.monsterFocusLabel.string, '集火野怪');
    assert.equal(view.monsterFocusButton.interactable, true);
    assert.deepEqual(textColor(), [45, 120, 225]);
    Object.assign(feature, { focusOwners: ['player'], focusReadyAt: { player: 0.5 } });
    view.renderMonsterFocus(state, 0.25);
    assert.match(view.monsterFocusLabel.string, /^取消集火 0\.3s$/);
    assert.deepEqual(textColor(), [235, 145, 55]);
    //  冷却中照样可点：点了控制器会弹「集火冷却中，请稍候」（`ZC_MONSTER_FOCUS_TOAST.cooldown`）。
    assert.equal(view.monsterFocusButton.interactable, true, '冷却中也可点，改成弹提示');
    view.renderMonsterFocus(state, 0.5);
    assert.equal(view.monsterFocusButton.interactable, true);
    feature.claimed = true;
    view.renderMonsterFocus(state, 1);
    assert.equal(view.monsterFocusButton.node.active, false);
});

test('集火特效：可点循环播 action，未解锁定格在倒数第2帧并压灰，每帧重复渲染不重播', () => {
    //  这条要看「按钮灰不灰」，而灰的判据来自野怪三态（`zcMonsterTintStateOf`），需要一张
    //  `resourceType=11` 的目录才有 `Monster` 视觉。用完自己还回去，别污染后续用例。
    installZCNeutralTestCatalog([{ groupId: 14009, id: 1400901, groupName: '野怪', resourceType: 11, weight: 1,
        param: { resId: '68001', wakeRange: 2, reviveRate: 1 } }]);
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const spine = view.monsterFocusSpine;
    view.monsterFocusButton = { node: bar().node, interactable: true };
    view.monsterFocusLabel = { node: bar().node, string: '', color: null };
    view.onLoad();
    const feature = { awake: false, claimed: false, unlockedOwners: ['enemy'], focusOwners: [], focusReadyAt: {} };
    //  🔴 三样都得带齐（野怪 + 中立归属 + 血没空），否则算出来的三态是 `null`，
    //  `zcMonsterFocusSpineVisualOf` 会当成"已激活"直接白染，这条就测不到灰。
    const state = { neutralResourceId: 1400901, owner: 'neutral', hp: 900, neutralFeature: feature };
    view.renderMonsterFocus(state, 0);
    // 未解锁：单次播放 + 时间轴钉死 + 压灰。定格点 = 墨迹附件时间轴倒数第 2 格的窗口中点
    // （2/30 → 3/30 的中间），**不是**「总时长 − 一帧」：后者会落到已经淡出的末帧。
    assert.deepEqual(spine.played, [{ clip: 'action', loop: false }]);
    assert.equal(spine.timeScale, 0, '定格：时间轴不再前进');
    assert.ok(Math.abs(spine.track.trackTime - 2.5 / 30) < 1e-9,
        `定格在倒数第2帧（墨迹第 3 张），实际 ${spine.track.trackTime}`);
    assert.deepEqual([spine.color.r, spine.color.g, spine.color.b], [140, 146, 158]);
    assert.equal(spine.updates, 1, '定格后要手动推一帧把姿势算出来');
    // 同一状态每帧都来：不许重播（否则动画永远停在第 1 帧）。
    view.renderMonsterFocus(state, 0.1);
    view.renderMonsterFocus(state, 0.2);
    assert.equal(spine.played.length, 1, '状态没变就不该重设动画');
    // 解锁 ⇒ 循环播放、恢复 1 倍速，并且**点亮回原色**（2026-11-30 第 70 批用户：
    // 「野怪的按钮可激活颜色要点亮」）。灰从此只跟「解锁」走 —— 第 59 批那套
    // 「解锁但野怪没醒也压灰」已作废（按钮自第 56 批起恒可点，压灰读不出「能点」）。
    feature.unlockedOwners.push('player');
    view.renderMonsterFocus(state, 0.3);
    assert.deepEqual(spine.played, [{ clip: 'action', loop: false }, { clip: 'action', loop: true }]);
    assert.equal(spine.timeScale, 1);
    assert.deepEqual([spine.color.r, spine.color.g, spine.color.b], [255, 255, 255],
        '可激活（已解锁）就必须点亮，不能再压灰');
    // 冷却只是按钮不可点，特效继续循环（不翻回定格态）。
    Object.assign(feature, { focusOwners: ['player'], focusReadyAt: { player: 10 } });
    view.renderMonsterFocus(state, 0.5);
    assert.equal(view.monsterFocusButton.interactable, true, '冷却只是弹提示，不再禁点');
    assert.equal(spine.timeScale, 1, '冷却中仍循环播放');
    assert.equal(spine.played.length, 2);
    // 回落未解锁：重新定格（按钮在别处被解锁/回滚时不能停在循环态）。
    Object.assign(feature, { unlockedOwners: ['enemy'], focusOwners: [], focusReadyAt: {} });
    view.renderMonsterFocus(state, 0.6);
    assert.equal(spine.timeScale, 0);
    assert.equal(spine.played.length, 3);
    assert.deepEqual([spine.color.r, spine.color.g, spine.color.b], [140, 146, 158],
        '未解锁（点不出结果）才压灰 —— 灰只表达"这一下没结果"');
    // 野怪**被激活**之后仍是原色（`active` 档，与 `idle` 只差动画节奏）。
    feature.unlockedOwners.push('player');
    feature.awake = true;
    view.renderMonsterFocus(state, 0.9);
    assert.equal(spine.timeScale, 1, '激活不回到定格，只是换成循环');
    assert.deepEqual([spine.color.r, spine.color.g, spine.color.b], [255, 255, 255],
        '激活后按钮仍是原色');
    installZCNeutralTestCatalog();
});

test('集火按钮随地图缩放并留在原层（不再单独抬顶），归属后隐藏', () => {
    const { load, cc, bar } = loadViews();
    const mapLayer = new cc.Node('Map');
    const board = new cc.Node('Board');
    mapLayer.addChild(board);
    const view = stubHexView(load, cc, bar);
    const button = view.monsterFocusButton.node;
    board.addChild(button);
    button.setPosition(-110, 240, 0);
    view.monsterFocusLabel = { node: bar().node, string: '', color: null };
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({ mapLayer });
    world.hexEntityBySource.set(7, 1);
    world.hexViews.set(1, view);
    const feature = { awake: true, claimed: false, unlockedOwners: ['player'] };
    const frame = { mapConfig: { cityMode: 'fixed' }, snapshot: { status: 'playing', elapsedSeconds: 1,
        hexes: [{ id: 7, neutralFeature: feature }] } };
    world.renderNeutralFeatures(frame);
    const unit = new cc.Node('NewUnit');
    world.attachToMapLayer(unit);
    world.renderNeutralFeatures(frame);
    //  2026-11-26 第 55 批：按钮不再单独抬到 `MonsterFocusLayer` 去压所有单位。
    //  它跟野怪身体 / 血条一起进角色层，由「层次 + 屏幕 y」统一排（野怪 = 空中层）。
    //  没注入角色层时（本用例）就待在调用方挂的那一层，视图不再偷偷搬它。
    assert.equal(button.parent, board, '没注入角色层 ⇒ 视图不许自己搬按钮');
    assert.equal(button.parent.parent, mapLayer);
    assert.deepEqual([button.position.x, button.position.y], [-110, 240]);
    assert.equal(view.monsterFocusButton.interactable, true);
    feature.claimed = true;
    world.renderNeutralFeatures(frame);
    assert.equal(button.active, false);
});

test('集火按钮在 prefab 上挂野怪激活 Spine：点击区仍是 150×42，文字压在特效之上', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/battle/ui/ZCGameHex.prefab', 'utf8')) as any[];
    const nodeIndex = prefab.findIndex((o: any) => o?.__type__ === 'cc.Node' && o._name === 'MonsterFocus');
    assert.ok(nodeIndex >= 0, 'prefab 里要有 MonsterFocus 节点');
    const node = prefab[nodeIndex];
    // prefab 的 `_lpos` 只是编辑器里的基准位 / `restoreMonsterHeader` 的归位点：
    // 实战坐标由 `positionMonsterHeader` 每帧算（穷举不了模型头高），但两者必须同口径 ——
    // 否则编辑器里拖 prefab 看不出效果，改完还得推算对不上。口径 = 血条顶边 + 3。
    const healthBar = prefab.find((o: any) => o?.__type__ === 'cc.Node' && o._name === 'HealthBar');
    const barHeight = (healthBar._components.map((ref: any) => prefab[ref.__id__])
        .find((c: any) => c.__type__ === 'cc.UITransform')._contentSize.height as number);
    assert.ok(Math.abs((node._lpos.y - 42 / 2) - (healthBar._lpos.y + barHeight / 2 + 3)) < 1e-3,
        `prefab 基准位也要「血条上方 3px」：按钮底 ${node._lpos.y - 21}、血条顶 ${healthBar._lpos.y + barHeight / 2}`);
    const components = (node._components as any[]).map((ref: any) => prefab[ref.__id__]);
    const transform = components.find((c: any) => c.__type__ === 'cc.UITransform');
    const oldBubble = components.find((c: any) => c.__type__ === 'cc.Sprite');
    assert.deepEqual([transform._contentSize.width, transform._contentSize.height], [150, 42],
        '按钮大小维持原样：Spine 只是底特效，点击区仍是 150×42');
    assert.equal(oldBubble._enabled, false, '三态气泡退役：Sprite 留着只为不改结构，必须停用');
    // 子节点序 = [特效, 文字]：文字在上，才盖得住墨迹。
    assert.deepEqual(node._children.map((ref: any) => prefab[ref.__id__]._name), ['FocusSpine', 'Text']);
    const spineNode = prefab[node._children[0].__id__];
    const spine = (spineNode._components as any[]).map((ref: any) => prefab[ref.__id__])
        .find((c: any) => c.__type__ === 'sp.Skeleton');
    assert.ok(spine, 'FocusSpine 上要挂 sp.Skeleton');
    assert.equal(spine.loop, true, '默认循环');
    assert.equal(spine._useTint, false, '染色走顶点色乘算，不启用 two-color tint');
    const skelMeta = JSON.parse(readFileSync('assets/bundles/battle/units/effects/野怪激活可攻击UI特效/E20999.skel.meta', 'utf8'));
    assert.equal(spine._skeletonData.__uuid__, skelMeta.uuid, '骨架数据要指向 野怪激活可攻击UI特效/E20999');
    assert.deepEqual([spineNode._lscale.x, spineNode._lscale.y], [0.5, 0.5], '256 画布缩到 128，与 150 宽的按钮同量级');
});

test('强化门缩小图标，各阶段及缺图时都不显示资源文字', () => {
    installZCNeutralTestCatalog([{ groupId: 14001, id: 1400101, groupName: '门', resourceType: 7, weight: 1,
        param: { gateIds: [102] } }], [{ id: 102, name: '乘法', effectType: 2, value: 2, cooldownSeconds: 10,
            windowSeconds: 0.3, scale: 0, hpRate: 0, moveMultiplier: 0, attackSpeedMultiplier: 0, damageMultiplier: 0 }]);
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        const gateFrame = { name: 'gate', originalSize: { width: 256, height: 256 } };
        const frames = new Map(['gate', 'gate_add', 'gate_multiply', 'gate_shrink', 'gate_enlarge'].map(name =>
            [name, { name, originalSize: { width: 256, height: 256 } }]));
        frames.set('gate', gateFrame);
        view.setNeutralResourceFrames(frames);
        const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({});
        world.hexEntityBySource.set(7, 1);
        world.hexViews.set(1, view);
        world.syncResolvedResources([{ hexId: 7, itemId: 1400101 }]);
        const feature = { claimed: false, effect: 'multiply', readyAt: 0, windowUntil: 0, insideUnitIds: [] };
        const presentation = { state: resourceHexState(1400101, { neutralFeature: feature }),
            canDevelop: false, playerGold: 0, cooldown: null, now: 0 };
        view.render(presentation);
        for (const effect of ['add', 'multiply', 'shrink', 'enlarge', 'multiply']) {
            feature.effect = effect;
            view.render(presentation);
            assert.equal(view.iconSprite.spriteFrame, frames.get(`gate_${effect}`), '随机门效果变化必须切换图形，不能被内容缓存拦住');
        }
        assert.ok(view.iconSprite.node.scale.x < load('./ZCHexView').resourceIconScale(gateFrame), '趣味图标比普通资源缩小一档');
        assert.equal(view.iconLabel.string, '');
        assert.equal(view.iconLabel.enabled, false);
        feature.windowUntil = 0.3;
        view.render(presentation);
        assert.equal(view.iconLabel.string, '');
        assert.equal(view.cooldownBar.node.active, true);
        assert.equal(view.cooldownBar.progress, 1);
        assert.equal(view.cooldownBar.node.scale.x, 2);
        feature.windowUntil = 0;
        feature.readyAt = 10.3;
        presentation.now = 1;
        view.render(presentation);
        assert.equal(view.iconLabel.string, '');
        assert.equal(view.iconSprite.color.r, 105);
        assert.equal(view.cooldownBar.node.scale.x, 1);
        presentation.now = 5.3;
        view.render(presentation);
        assert.ok(Math.abs(view.cooldownBar.progress - 0.5) < 1e-9, '冷却环依据配置总时长与快照截止时间计算');
        view.render(presentation);
        assert.ok(Math.abs(view.cooldownBar.progress - 0.5) < 1e-9, '重复渲染不重置冷却进度');
        presentation.now = 10.3;
        view.render(presentation);
        assert.equal(view.cooldownBar.node.active, false);
        assert.equal(view.iconSprite.color.r, 255);
        view.setNeutralResourceFrames(null);
        view.render(presentation);
        assert.equal(view.iconSprite.spriteFrame, null, '清空注入后不残留旧图标');
        assert.equal(view.iconLabel.string, '');
        presentation.state = resourceHexState(null);
        view.render(presentation);
        assert.equal(view.cooldownBar.node.active, false);
        assert.equal(view.cooldownBar.node.scale.x, 1);
    } finally { installZCNeutralTestCatalog(); }
});

test('衍生、传送与号角显示对应图形，池化换格不会沿用上一种资源', () => {
    const visuals = ['extension', 'portal', 'horn'];
    installZCNeutralTestCatalog(visuals.map((visual, index) => ({
        groupId: 14006 + index, id: 1400601 + index, groupName: visual,
        resourceType: 8 + index, weight: 1, param: index === 0 ? { damageRate: 1, speed: 2 }
            : index === 1 ? { range: 6, uses: 3, cooldownSeconds: 10 } : {},
    })));
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        const frames = new Map(visuals.map(name => [name, { name, originalSize: { width: 256, height: 256 } }]));
        view.setNeutralResourceFrames(frames);
        for (let index = 0; index < visuals.length; index++) {
            view.render({ state: resourceHexState(1400601 + index, { neutralFeature: { claimed: false } }),
                canDevelop: false, playerGold: 0, cooldown: null, now: 0 });
            assert.equal(view.iconSprite.spriteFrame, frames.get(visuals[index]));
            assert.equal(view.iconLabel.enabled, false);
            assert.equal(view.iconLabel.string, '');
        }
        view.render({ state: resourceHexState(null), canDevelop: false, playerGold: 0, cooldown: null, now: 0 });
        assert.equal(view.iconSprite.spriteFrame, null);
    } finally { installZCNeutralTestCatalog(); }
});

test('野怪通过模型表现沉睡与攻击，转身不影响头顶按钮和血条', () => {
    installZCNeutralTestCatalog([{ groupId: 14009, id: 1400901, groupName: '野怪', resourceType: 11, weight: 1,
        param: { resId: '68001', wakeRange: 2, reviveRate: 1 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        const sleep = { name: 'monster_sleep', originalSize: { width: 256, height: 256 } };
        const awake = { name: 'monster_awake', originalSize: { width: 256, height: 256 } };
        view.setNeutralResourceFrames(new Map([['monster_sleep', sleep], ['monster_awake', awake]]));
        const prefab = spinePrefab(load, cc);
        load('../model/ZCCombatCatalog').resolveUnitDefinition = () => ({ prefabSize: 1.5, attackDuration: 2 });
        const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({ unitVisualPrefabs: new Map([['68001', prefab]]) });
        world.hexEntityBySource.set(7, 1);
        world.hexViews.set(1, view);
        world.syncResolvedResources([{ hexId: 7, itemId: 1400901 }]);
        view.healthBar.node.setPosition(0, -40, 0);
        view.healthBar.node.size = { width: 56, height: 19 };
        view.monsterFocusButton.node.size = { width: 150, height: 42 };
        view.monsterFocusButton.node.setPosition(0, 120, 0);
        view.node.setPosition(-240, 170, 0);
        const board = new cc.Node('ZCGameBoard');
        const hexLayer = new cc.Node('HexLayer');
        board.addChild(hexLayer);
        hexLayer.addChild(view.node);
        const outline = new cc.Node('OutlineLayer');
        board.addChild(outline);
        const resourceLayer = new cc.Node('ResourceLayer');
        board.addChild(resourceLayer);
        view.setResourceIconLayer(resourceLayer);
        const overlay = bar().node;
        world.attachCooldownOverlay([{ x: -240, y: 170, view }], overlay);
        const feature = { claimed: false, awake: false };
        //  野怪格的真实血量来自 `definition.maxHp`（`ZCNeutralFeatureSystem.initialize`），
        //  这里补上：2026-11-26 第 53 批起，「能打」的判据要看 `hp > 0`（血量归零 ⇒ 不该再挂暗红）。
        const presentation = { state: resourceHexState(1400901, { neutralFeature: feature, hp: 900, maxHp: 900 }),
            canDevelop: false, playerGold: 0, cooldown: null, now: 0 };
        view.render(presentation);
        assert.equal(view.resourceUnitNodes.length, 1);
        assert.equal(view.iconLabel.string, '');
        const body = view.resourceUnitNodes[0];
        assert.equal(body.parent, resourceLayer);
        assert.ok(body.parent.getSiblingIndex() > outline.getSiblingIndex());
        assert.equal(view.iconSprite.spriteFrame, null);
        assert.equal(body.__skeleton.timeScale, 0.35);
        const unitHeight = load('./ZCUnitView').ZC_SPINE_CANVAS_TARGET_HEIGHT;
        assert.equal(body.scale.y, unitHeight / 916.29 * 1.5);
        //  野怪与兵团同一个「居中于地块」口径：模型下沿落在格心下方 `5 + RESOURCE_UNIT_DROP_Y`。
        const drop = load('./ZCHexView').RESOURCE_UNIT_DROP_Y;
        assert.ok(Math.abs(body.position.y - (170 + 90 * body.scale.y - 5 - drop)) < 1e-6,
            `野怪下沿应下移 ${drop}，实际 y=${body.position.y}`);
        const head = body.position.y + (916.29 - 90) * body.scale.y;
        assert.equal(view.healthBar.node.position.x, -240);
        assert.equal(view.monsterFocusButton.node.position.x, -240);
        assert.ok(view.healthBar.node.position.y - 19 / 2 > head);
        // 「特效按钮移动到血条位置上方 3px」（2026-11-25 用户）：量的是**按钮底边 ↔ 血条顶边**，
        // 不是中心距 —— 两个半高各加一次，写死 3 才有约束力。
        assert.equal(view.monsterFocusButton.node.position.y - 42 / 2,
            view.healthBar.node.position.y + 19 / 2 + 3, '按钮底边贴血条顶边 3px');
        assert.ok(body.__skeleton.color.r < 255);
        feature.awake = true;
        view.render(presentation);
        assert.equal(view.iconLabel.string, '');
        assert.equal(view.iconSprite.spriteFrame, null);
        assert.equal(view.resourceUnitNodes[0], body);
        assert.equal(body.__skeleton.timeScale, 1);
        //  2026-11-26 第 53 批：激活（能打）不再是原色，而是叠**暗红**（用户：「改成叠加暗色，
        //  类似敌方卡牌」）。数值真源在 `model/ZCMonsterPresentation`。
        assert.equal(body.__skeleton.color.r, ZC_MONSTER_AWAKE_RED);
        assert.ok(body.__skeleton.color.r > body.__skeleton.color.g, '暗红：红通道高于绿');
        assert.equal(body.__skeleton.color.g, body.__skeleton.color.b);
        assert.equal(body.__skeleton.color.a, 255, '激活态不透明');
        view.setResourceUnits('68001', prefab, 1, { prefabSize: 1.5, attackDuration: 2 });
        view.render(presentation);
        const centered = view.resourceUnitNodes[0];
        const factor = unitHeight * 1.5 / 916.29;
        assert.ok(Math.abs(centered.scale.x - factor) < 1e-9);
        assert.ok(Math.abs(centered.position.x + 240 + 90 * factor) < 1e-9);
        assert.ok(Math.abs(centered.position.y - 170 - 90 * factor + 5 + drop) < 1e-9,
            '野怪下沿同样叠单位下移量');
        view.renderMonsterPatrol(30, -20);
        assert.ok(Math.abs(centered.position.x + 210 + 90 * factor) < 1e-9);
        assert.ok(Math.abs(centered.position.y - 150 - 90 * factor + 5 + drop) < 1e-9);
        view.renderMonsterAttack(0, 0.5, -1);
        assert.equal(centered.scale.x, -centered.scale.y);
        assert.ok(Math.abs(centered.position.x + 210 - 90 * factor) < 1e-9);
        view.render({ ...presentation, state: resourceHexState(1400901, { owner: 'player', neutralFeature: feature }) });
        //  2026-11-26 第 53 批：野怪被玩家方打下来（归属改了）⇒ 回正常色 + 置一次性出生特效通知。
        assert.equal(centered.__skeleton.color.r, 255, '归属改了就必须回原色（去掉暗红）');
        assert.equal(centered.__skeleton.color.a, 255);
        assert.equal(view.consumeMonsterCapturedFx(), true, '刚被打下：取到一次性通知');
        assert.equal(view.consumeMonsterCapturedFx(), false, '取走即空，不会连播两帧');
        view.renderMonsterAttack(0, 1, -1);
        assert.deepEqual(prefab.played.slice(-2), [{ clip: 'idle', loop: true }, { clip: 'attack', loop: false }]);
        assert.equal(centered.__skeleton.timeScale, 0.4);
        assert.equal(centered.__skeleton.track.trackTime, 0.2);
        view.renderMonsterAttack(0, 2, -1);
        assert.deepEqual(prefab.played.at(-1), { clip: 'idle', loop: true });
        assert.equal(centered.__skeleton.timeScale, 1);
        view.renderMonsterAttack(3, 3, 1);
        assert.equal(centered.scale.x, centered.scale.y);
        const activation = { startedAt: 3, durationSeconds: ZC_HEX_ACTIVATION_SECONDS };
        view.renderActivation(activation, 3 + 0.4 * ZC_HEX_ACTIVATION_SECONDS);
        assert.equal(centered.active, false);
        view.renderActivation(activation, 4 + ZC_HEX_ACTIVATION_SECONDS);
        assert.equal(centered.active, true);
        presentation.state = resourceHexState(null, { neutralFeature: { claimed: true, awake: true } });
        view.render(presentation);
        assert.ok(view.resourceUnitNodes.every((node: { active: boolean }) => !node.active));
        assert.equal(view.iconSprite.spriteFrame, null);
        assert.equal(view.healthBar.node.position.y, 170 - 40);
        assert.equal(view.monsterFocusButton.node.position.y, 170 + 120);
        view.onDestroy();
        assert.equal(centered.isValid, false);
    } finally { installZCNeutralTestCatalog(); }
});

/** 与 `zcds-progress.test.ts` 同款：补齐 prefab 必填引用。 */
/**
 * 集火特效的 `sp.Skeleton` 桩：只记会改变表现的那几件事 ——
 * 播了哪条动画 / 循环与否 / 定格时间轴落在哪 / 染色与倍速。
 */
function focusSpine(duration = 0.8333) {
    const played: Array<{ clip: string; loop: boolean }> = [];
    // 附件时间轴：墨迹 4 帧翻页（0 / 1/30 / 2/30 / 3/30）；另外混一条骨骼时间轴（帧更多），
    // 用来证明定格只认附件轨道、不会被帧数更多的骨骼轨道带偏。
    const ink = {
        frames: [0, 1 / 30, 2 / 30, 3 / 30],
        attachmentNames: ['hit_00000', 'hit_00001', 'hit_00002', 'hit_00003'],
    };
    const bone = { frames: [0, 0.2, 0.4, 0.5, 0.6, 0.7, 0.8], attachmentNames: undefined };
    return {
        duration,
        played,
        updates: 0,
        color: { r: 255, g: 255, b: 255, a: 255 },
        timeScale: 1,
        track: { trackTime: 0 },
        findAnimation(name: string) {
            return name === 'action' ? { duration, timelines: [ink, bone] } : null;
        },
        setAnimation(_track: number, clip: string, loop = false) {
            played.push({ clip, loop });
            this.track = { trackTime: 0 };
            return this.track;
        },
        updateAnimation() {
            this.updates += 1;
        },
    };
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
    view.monsterFocusButton = { node: bar().node };
    view.monsterFocusSpine = focusSpine();
    view.cooldownBar = bar();
    return view;
}

/** 造一个「骨骼 prefab」：根节点 + 固定子节点 `spine`，带假骨架（动画名默认 idle/move/attack，canvas 高 916.29）。 */
function spinePrefab(load: (name: string) => any, cc: any, name = '豌豆射手', canvasHeight = 916.29,
    animationNames = ['idle', 'move', 'attack']) {
    const played: Array<{ clip: string; loop: boolean }> = [];
    const track = { trackTime: 0 };
    const skeleton = {
        skeletonData: { getRuntimeData: () => ({ y: -90, height: canvasHeight, animations: animationNames.map((name) => ({ name })) }) },
        findAnimation(name: string) {
            return name === 'attack' ? { duration: 0.8 } : null;
        },
        track: { trackTime: 0 },
        setAnimation(_track: number, clip: string, loop: boolean) {
            played.push({ clip, loop });
            this.track = { trackTime: 0 };
            return this.track;
        },
    };
    const make = () => {
        const node = new (cc.Node as any)();
        const spine = new (cc.Node as any)('spine');
        spine.setParent(node);
        // 桩组件要挂在固定子节点上才能被 getComponent 找到；根节点保留 __skeleton 供用例读状态。
        const sk = { ...skeleton, skeletonData: skeleton.skeletonData, setAnimation: skeleton.setAnimation };
        sk.node = spine;
        node.__skeleton = sk;
        spine.getComponent = (type: any) => {
            if (type === cc.sp?.Skeleton || type?.name === 'Skeleton') return sk;
            if (type === cc.UITransform) return { width: 900, height: canvasHeight, anchorX: 0.4, anchorY: 0.1 };
            return null;
        };
        node.getComponent = () => null;
        node.name = name;
        node.componentName = name;
        return node;
    };
    return { name, make, played, track };
}

function resourceHexState(id: number | null, extra: Record<string, unknown> = {}): never {
    return {
        id: 7, owner: 'neutral', state: 'occupiable', building: 'none', tier: 0,
        hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
        developmentCost: 25, tileType: null, developmentResolved: false,
        neutralResourceId: id, cardId: null, ...extra,
    } as never;
}

test('选点后同步抽签结果，为已有资源格补上兵团模型并清除文字回退', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const prefab = spinePrefab(load, cc);
    const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({
        unitVisualPrefabs: new Map([['68001', prefab]]),
    });
    world.hexEntityBySource.set(7, 1);
    world.hexViews.set(1, view);
    const presentation = {
        state: resourceHexState(ZC_TEST_ITEM.Unit),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    };
    view.render(presentation);
    assert.equal(view.iconLabel.string, '兵力', '复现选点时尚未注入骨骼');
    world.syncResolvedResources([{ hexId: 7, itemId: ZC_TEST_ITEM.Unit }]);
    view.render(presentation);
    assert.equal(view.resourceUnitNodes.length, 3);
    assert.ok(view.resourceUnitNodes.every((node: { active: boolean }) => node.active));
    assert.equal(view.iconLabel.string, '');
    assert.equal(view.iconLabel.enabled, false);
    const nodes = [...view.resourceUnitNodes];
    world.syncResolvedResources([{ hexId: 7, itemId: ZC_TEST_ITEM.Unit }]);
    view.render(presentation);
    assert.ok(nodes.every((node, index) => node === view.resourceUnitNodes[index]), '重复同步不重建骨骼');
    world.syncResolvedResources([]);
    assert.equal(view.resourceUnitCount, 0, '清空抽签结果时移除旧兵团绑定');
});

test('选点结束必须在首次战斗渲染前同步资源抽签结果', () => {
    const source = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    const finish = source.slice(source.indexOf('startPlaying('), source.indexOf('private presentationResources'));
    const sync = finish.indexOf('this.renderWorld.syncResolvedResources(config.map.resolvedResources ?? []);');
    assert.ok(sync >= 0 && sync < finish.indexOf('this.renderWorld.render('));
});

test('unit_cap 不再写中文「兵力」：按配置站N 个中立待机兵，播idle', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const prefab = spinePrefab(load, cc, '豌豆射手');
    view.setResourceIconLayer(new cc.Node('ResourceLayer'));
    view.setResourceUnits('68001', prefab as never, 3);

    view.render({
        state: resourceHexState(ZC_TEST_ITEM.Unit),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    });

    // ① 站了 3 个（表里 `rewardUnitCount = 3`）。
    const nodes = (view as any).resourceUnitNodes as any[];
    assert.equal(nodes.length, 3, `应站 3 个中立兵，实际 ${nodes.length}`);
    assert.ok(nodes.every((n) => n.active), '未领取时三个兵都该可见');
    assert.ok(nodes.every((n) => n.parent === view.node));

    // ② 播的是 idle 且循环。
    assert.equal(prefab.played.length, 3, '每个兵都要起一次待机动作');
    assert.ok(prefab.played.every((p) => p.clip === 'idle' && p.loop), `应播 idle 循环，实际 ${JSON.stringify(prefab.played)}`);

    // ③ **不再有中文「兵力」字**：标签不启用、字符串为空。
    assert.equal(view.iconLabel.enabled, false, '有骨骼时不该再显示文字');
    assert.equal(view.iconLabel.string, '', `不该写中文兜底，实际 "${view.iconLabel.string}"`);

    // ④ 与战场卡牌默认体型同源（2026-11-30 第 78 批，替换旧的「格内目标高度 48.6」口径）：
    //   `69.4 / canvas 高 × prefabSize`。这里没传 prefabSize ⇒ 按 1，等价于「表里配 1 的兵」。
    const target = load('./ZCUnitView').ZC_SPINE_CANVAS_TARGET_HEIGHT;
    const factor = target / 916.29;
    assert.ok(Math.abs(nodes[0].scale.x - factor) < 1e-9, `缩放应按 canvas 高归一，实际 ${nodes[0].scale.x}`);
    assert.equal(nodes[0].scale.y, nodes[0].scale.x, '等比：两轴同值');
    // 反向判据：旧口径 48.6 必须彻底消失，不然「站在资源点上小一圈」会再回来。
    assert.ok(Math.abs(nodes[0].scale.x - 48.6 / 916.29) > 1e-6, '不能退回旧的格内目标高度口径');

    // ⑤ 并排且都在格内：偏移以格心对称，间距 16 ⇒ 三个占 [-16, 0, 16]。
    // ⚠️ 逐项断言而不是 deepEqual：桩对象来自 `runInNewContext` 的另一个 realm，
    // 跨 realm 的 Array 原型不同，deepEqual 必红（规则 167 同族坑）。
    assert.deepEqual(Array.from(nodes, (n) => n.position.x), [-16, 0, 16]);

    const drop = load('./ZCHexView').RESOURCE_UNIT_DROP_Y;
    assert.equal(drop, 30, '2026-12-03 口径：中立资源格内单位统一下移 30，让角色整体居中于地块');
    const y = 12 + load('./ZCHexView').NEUTRAL_RESOURCE_LIFT - drop;
    assert.deepEqual(Array.from(nodes, (n) => n.position.y), [y, y, y],
        '兵团预览与中立资源图标共用整体上移量，再叠单位下移量');
});

test('资源点单位缺少 idle 动画时直接抛错，不播空动画或降级', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const prefab = spinePrefab(load, cc, '坏兵', 916.29, ['move']);
    view.setResourceUnits('68001', prefab as never, 1);
    assert.throws(() => view.render({
        state: resourceHexState(ZC_TEST_ITEM.Unit),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    }), /缺少动画 idle/);
});

test('领取后（neutralResourceId 清空）骨���收掉，不残留', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.setResourceUnits('68001', spinePrefab(load, cc) as never, 3);
    view.render({
        state: resourceHexState(ZC_TEST_ITEM.Unit),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    });
    const nodes = (view as any).resourceUnitNodes as any[];
    assert.equal(nodes.length, 3);

    // 领取后：资源标识清空（`claimAdjacentNeutralResources` 的行为）。
    view.render({
        state: resourceHexState('', { neutralResourceId: null }),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    });
    assert.ok(nodes.every((n) => !n.active), '领取后三个兵都该隐藏');
});

test('没注入骨骼 prefab 时退回中文兜底，不留空格', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    // 表里 rewardCardId 为空、或该卡没单位 prefab ⇒ 渲染层会喂 null。
    view.setResourceUnits('', null, 3);
    view.render({
        state: resourceHexState(ZC_TEST_ITEM.Unit),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    });
    assert.equal(view.iconLabel.enabled, true, '兜底要显示文字');
    assert.equal(view.iconLabel.string, '兵力');
    assert.equal(((view as any).resourceUnitNodes as any[]).length, 0, '不该凭空造节点');
});

test('同一个 prefab 每帧 render 不会反复重建节点（否则节点无限增长）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const prefab = spinePrefab(load, cc);
    view.setResourceUnits('68001', prefab as never, 2);
    const presentation = {
        state: resourceHexState(ZC_TEST_ITEM.Unit),
        canDevelop: false, playerGold: 0, cooldown: null, now: 0,
    };
    view.render(presentation);
    const first = ((view as any).resourceUnitNodes as any[]).slice();
    for (let i = 0; i < 10; i += 1) view.render(presentation);
    const after = (view as any).resourceUnitNodes as any[];
    assert.equal(after.length, first.length, '不该每帧重建');
    assert.ok(after.every((n, i) => n === first[i]), '节点实例应被复用，不是重建的');
    assert.equal(prefab.played.length, 2, '待机只播一次，不重复 setAnimation');
});

test('换兵种（cardId / prefab 变了）必须重建节点', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.setResourceUnits('68001', spinePrefab(load, cc, '豌豆射手') as never, 2);
    view.render({ state: resourceHexState(ZC_TEST_ITEM.Unit), canDevelop: false, playerGold: 0, cooldown: null, now: 0 });
    const before = ((view as any).resourceUnitNodes as any[]).slice();

    const nutPrefab = spinePrefab(load, cc, '坚果');
    view.setResourceUnits('68002', nutPrefab as never, 2);
    view.render({ state: resourceHexState(ZC_TEST_ITEM.Unit), canDevelop: false, playerGold: 0, cooldown: null, now: 0 });

    const after = (view as any).resourceUnitNodes as any[];
    assert.equal(after.length, 2);
    assert.ok(after.every((n) => !before.includes(n)), '换兵种后应是全新节点，不能沿用旧的骨架');
    assert.equal(nutPrefab.played.length, 2, '新兵种要起自己的待机动作');
});

test('数量变化按配置走：改成 1 个只留 1 个可见', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    view.setResourceUnits('68001', spinePrefab(load, cc) as never, 3);
    const presentation = { state: resourceHexState(ZC_TEST_ITEM.Unit), canDevelop: false, playerGold: 0, cooldown: null, now: 0 };
    view.render(presentation);
    assert.equal(((view as any).resourceUnitNodes as any[]).filter((n) => n.active).length, 3);

    // 策划把 rewardUnitCount 改成 1。
    // ⚠️ 必须重新取 `resourceUnitNodes`：数量变化会**重建**节点（旧数组里的已被 destroy），
    // 拿旧数组断言会看到过期的 [-16,0,16]，误判成「位置没重算」。
    view.setResourceUnits('68001', ((view as any).resourceUnitPrefab as any), 1);
    view.render(presentation);
    const nodes = (view as any).resourceUnitNodes as any[];
    assert.equal(nodes.length, 1, '数量改成 1 后应只剩 1 个节点');
    assert.equal(nodes.filter((n) => n.active).length, 1, '只剩 1 个可见');
    assert.deepEqual(Array.from(nodes, (n) => n.position.x), [0],
        '并排位置要按新数量重算：1 个时正中那只 offset 必须为 0');
});

test('★自选出生点阶段：兵力资源点与对局一致（站待机兵、不画兵营图标、不写文字）', () => {
    const { load, cc, bar } = loadViews();
    const view = stubHexView(load, cc, bar);
    const prefab = spinePrefab(load, cc, '豌豆射手');
    view.setResourceUnits('68001', prefab as never, 3);
    // 给一个区名，验「站了骨骼的格子一个字都不写」——包括本来会画上去的区名。
    view.renderSpawnSelection({
        sectionOwner: 'player', selectedBy: null, confirmed: false, blocked: false,
        resourcePoint: true, resourceItemId: ZC_TEST_ITEM.Unit, unlocksResource: false,
    } as never);

    const nodes = (view as any).resourceUnitNodes as any[];
    assert.equal(nodes.length, 3, `选点阶段该站 3 个待机兵，实际 ${nodes.length}`);
    assert.ok(nodes.every((n) => n.active), '三个兵都该可见');
    assert.equal(prefab.played.length, 3, '每个兵都要起待机动作');
    assert.ok(prefab.played.every((p) => p.clip === 'idle' && p.loop), '播 idle 循环');
    // ① 不再画兵营图标（这正是用户报的那一处）。
    assert.equal(view.iconSprite.enabled, false, '★兵力点不该再画兵营图标');
    assert.equal(view.iconSprite.spriteFrame, null, '★图标帧该被清掉（对象池复用的节点也是）');
    // ② 一个字都不写（区名 / × / 锁 都让位给兵）。
    assert.equal(view.iconLabel.enabled, false, '★兵力点不该有任何文字');
    assert.equal(view.iconLabel.string, '', `不该写文字，实际 "${view.iconLabel.string}"`);
    assert.equal(view.buildingLayer.active, false, '骨骼模式下 buildingLayer 该关（那是「可开发」的语义）');

    // 反例：骨骼建不出来（表没配 rewardCardId / 没单位 prefab）才退回兵营图标兜底，不留空格。
    const fallback = stubHexView(load, cc, bar);
    fallback.renderSpawnSelection({
        sectionOwner: 'player', selectedBy: null, confirmed: false, blocked: false,
        resourcePoint: true, resourceItemId: ZC_TEST_ITEM.Unit, unlocksResource: false,
    } as never);
    assert.equal((fallback as any).resourceUnitNodes.length, 0, '没喂骨骼时不该凭空造兵');
    assert.equal(fallback.iconSprite.spriteFrame, fallback.barracksIconFrame,
        '骨骼缺失时才退回兵营图标（保住「这一格是兵力点」的信息）');
});


test('割草机静态朝左下，触发后六向切图，刷新与复用不残留方向', () => {
    installZCNeutralTestCatalog([{ groupId: 1, id: 1, groupName: '割草机', resourceType: 8, weight: 1,
        param: { damageRate: 1, speed: 2 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        const frames = new Map(['extension', 'extension_right_up', 'extension_up', 'extension_down']
            .map(name => [name, { name, originalSize: { width: 150, height: 150 } }]));
        view.setNeutralResourceFrames(frames);
        const world = new (load('./ZCGameRenderWorld').ZCGameRenderWorld)({});
        world.hexEntityBySource.set(7, 1);
        world.hexEntityBySource.set(8, 2);
        world.hexViews.set(1, view);
        view.setMowerSpeed(1);
        const p = { state: resourceHexState(1, { neutralFeature: { claimed: true } }),
            canDevelop: false, playerGold: 0, cooldown: null, now: 1 };
        view.render(p);
        assert.equal(view.iconSprite.spriteFrame, frames.get('extension'));
        assert.ok(view.iconSprite.node.scale.x < 0);
        for (const [dx, dy, key, flip] of [
            [1, 1, 'extension_right_up', 1], [-1, 1, 'extension_right_up', -1],
            [1, -1, 'extension', 1], [-1, -1, 'extension', -1],
            [0, 1, 'extension_up', 1], [0, -1, 'extension_down', 1],
        ] as const) {
            view.setNeutralResourceFrames(frames);
            view.render(p);
            // 启动帧位移为零，方向仍取路线；末段和静态刷新后也必须一致。
            for (const distance of [0, 100, 200]) {
                view.renderMower(dx * distance, dy * distance, true, dx, dy);
                assert.equal(view.iconSprite.spriteFrame, frames.get(key));
                assert.equal(Math.sign(view.iconSprite.node.scale.x), flip);
                assert.equal(Math.abs(view.iconSprite.node.scale.x), view.iconSprite.node.scale.y);
            }
            const origin = view.node.position;
            world.scene.get = (entity: number) => ({ node: { position: entity === 1 ? origin
                : { x: origin.x + dx * 100, y: origin.y + dy * 100, z: 0 } } });
            for (const elapsedSeconds of [0, 0.5, 1.5]) {
                view.setNeutralResourceFrames(frames);
                view.render(p);
                world.renderNeutralFeatures({ mapConfig: { cityMode: 'fixed' }, snapshot: {
                    elapsedSeconds, status: 'playing', hexes: [{ id: 7, neutralFeature: {
                        claimed: true, startedAt: 0, lineHexIds: [7, 8],
                    } }],
                } });
                assert.equal(view.iconSprite.spriteFrame, frames.get(key));
                assert.equal(Math.sign(view.iconSprite.node.scale.x), flip);
            }
        }
        view.initialize(() => {});
        view.render(p);
        assert.equal(view.iconSprite.spriteFrame, frames.get('extension'));
        assert.ok(view.iconSprite.node.scale.x < 0);
        view.render({ ...p, state: resourceHexState(null) });
        assert.ok(view.iconSprite.node.scale.x > 0, '换成普通格后解除镜像');
    } finally { installZCNeutralTestCatalog(); }
});

test('割草机结束后刷新、地块动画和换层均不回显，复用后恢复', () => {
    installZCNeutralTestCatalog([{ groupId: 1, id: 1, groupName: '割草机', resourceType: 8, weight: 1,
        param: { damageRate: 1, speed: 2 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        const frames = new Map([['extension', { name: 'extension', originalSize: { width: 256, height: 256 } }]]);
        view.setNeutralResourceFrames(frames);
        view.setResourceIconLayer(new cc.Node());
        const p = { state: resourceHexState(1, { neutralFeature: { claimed: true } }),
            canDevelop: false, playerGold: 0, cooldown: null, now: 10 };
        view.render(p);
        view.renderMower(100, 20, false);
        view.render(p);
        assert.equal(view.iconSprite.node.active, false, '静态刷新不能重新显示已结束的割草机');
        const fx = { hidden: false, tileFlip: 1, tileScale: 1, tileLift: 0, buildingPopScale: 1, glowRadius: 0 };
        view.applyActivationFx({ ...fx, hidden: true });
        view.applyActivationFx(fx);
        assert.equal(view.iconSprite.node.active, false, '激活动画结束也不能回显');
        view.setResourceIconLayer(new cc.Node());
        view.setNeutralResourceFrames(frames);
        view.render(p);
        assert.equal(view.iconSprite.node.active, false, '换层不能回显');
        view.initialize(() => {});
        view.render(p);
        assert.equal(view.iconSprite.node.active, true, '复用时恢复正常资源图标');
        view.applyActivationFx({ ...fx, hidden: true });
        view.renderMower(100, 20, true);
        assert.equal(view.iconSprite.node.active, false, '移动刷新不能覆盖地块动画的隐藏段');
        view.applyActivationFx(fx);
        assert.equal(view.iconSprite.node.active, true);
    } finally { installZCNeutralTestCatalog(); }
});

test('割草机移动中按拖拉机节奏缩放抖动：起步满幅、之后怠速，静止不抖', () => {
    installZCNeutralTestCatalog([{ groupId: 1, id: 1, groupName: '割草机', resourceType: 8, weight: 1,
        param: { damageRate: 1, speed: 2 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const util = load('./ZCGameViewUtil');
        // ① 纯函数：静止 / 非法时间一律不抖（首帧、池化复位都靠这条）。
        for (const elapsed of [0, -0.5, Number.NaN, Infinity]) {
            assert.equal(util.zcMowerRumbleStretch(elapsed), 0, `elapsed=${elapsed} 不许抖`);
        }
        const period = 1 / util.ZC_MOWER_RUMBLE_HZ;
        const quarter = period / 4;
        const peak = util.zcMowerRumbleStretch(quarter);
        const trough = util.zcMowerRumbleStretch(quarter + period / 2);
        assert.ok(peak > 0.055, `起步四分之一周期应是满幅拉伸，实际 ${peak}`);
        assert.ok(trough < -0.055, `过半周期应反向压扁，实际 ${trough}`);
        // 0.8s 之后转怠速：幅度收到 45%，且 2s = 18 个整周期，四分之一相位仍是峰值。
        const idle = util.ZC_MOWER_RUMBLE_STRETCH * util.ZC_MOWER_RUMBLE_SUSTAIN;
        assert.ok(Math.abs(util.zcMowerRumbleStretch(quarter + 2) - idle) < 1e-9,
            `怠速幅度应是满幅的 ${util.ZC_MOWER_RUMBLE_SUSTAIN}，实际 ${util.zcMowerRumbleStretch(quarter + 2)}`);
        assert.ok(idle < peak * 0.6, '怠速必须明显小于起步那一拍');

        // ② 视图：X 拉 / Y 压对称换，基准缩放本身不变（不是整体变大）。
        const view = stubHexView(load, cc, bar);
        const frames = new Map([['extension', { name: 'extension', originalSize: { width: 256, height: 256 } }]]);
        view.setNeutralResourceFrames(frames);
        view.renderMower(0, 0, true, 1, 0, 0);
        const base = view.iconSprite.node.scale.y;
        assert.ok(base > 0);
        view.renderMower(0, 0, true, 1, 0, quarter);
        const sx = view.iconSprite.node.scale.x;
        const sy = view.iconSprite.node.scale.y;
        assert.ok(Math.abs(sx - base * (1 + peak)) < 1e-9, `X 应拉长到 base×(1+d)，实际 ${sx} / 基准 ${base}`);
        assert.ok(Math.abs(sy - base * (1 - peak)) < 1e-9, `Y 应压到 base×(1-d)，实际 ${sy} / 基准 ${base}`);
        // 反向那一拍：镜像符号照旧跟方向，抖动不许把左向车翻成正向。
        view.renderMower(0, 0, true, -1, 0, quarter + period / 2);
        assert.ok(view.iconSprite.node.scale.x < 0, '负方向那趟仍要镜像');
        assert.ok(view.iconSprite.node.scale.y > base, '反相那一拍改由 Y 拉长（X 压扁但幅度照乘）');
        assert.ok(Math.abs(view.iconSprite.node.scale.x) < base);
        // 停车（active=false）走默认 elapsed=0：必须回到基准，不能带着上一拍的拉伸留在场上。
        view.renderMower(0, 0, false);
        assert.ok(Math.abs(view.iconSprite.node.scale.y - base) < 1e-12, '停车后 Y 要回基准');
        assert.ok(Math.abs(Math.abs(view.iconSprite.node.scale.x) - base) < 1e-12, '停车后 X 要回基准');
    } finally { installZCNeutralTestCatalog(); }
});

test('割草机移动中两侧轮胎烟按 10fps 循环，停车/缺帧不出烟，位置补帧偏移，烟甩在车尾', () => {
    installZCNeutralTestCatalog([{ groupId: 1, id: 1, groupName: '割草机', resourceType: 8, weight: 1,
        param: { damageRate: 1, speed: 2 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const util = load('./ZCGameViewUtil');
        // ① 帧序：8 帧 @10fps ⇒ 0.8s 一圈，帧 7 接帧 0；非法时间停在首帧。
        assert.equal(util.zcMowerSmokeFrameIndex(0), 0);
        assert.equal(util.zcMowerSmokeFrameIndex(0.099), 0);
        assert.equal(util.zcMowerSmokeFrameIndex(0.1), 1);
        assert.equal(util.zcMowerSmokeFrameIndex(0.79), 7);
        assert.equal(util.zcMowerSmokeFrameIndex(0.8), 0, '0.8s 要无缝回到首帧');
        assert.equal(util.zcMowerSmokeFrameIndex(-1), 0);
        assert.equal(util.zcMowerSmokeFrameIndex(Number.NaN), 0);
        assert.equal(util.zcMowerSmokeFrameIndex(0.5, 0), 0, '空帧表不许算出索引');

        // ② 烟的角度：帧按「车头朝下」烘焙（烟团在画布上半）⇒ 旋转＝前进角 +90°，
        //    朝下 0°、朝上 ±180°、朝右 90°、朝左 −90°；镜像父级下再乘 flip 把角翻回来。
        assert.equal(util.zcMowerSmokeAngle(0, -1, 1), 0, '向下走 = 帧原样');
        assert.equal(Math.abs(util.zcMowerSmokeAngle(0, 1, 1)), 180, '向上走要把烟转到车尾（下方）');
        assert.equal(util.zcMowerSmokeAngle(1, 0, 1), 90, '向右走烟在左');
        assert.equal(util.zcMowerSmokeAngle(-1, 0, 1), -90, '向左走烟在右');
        assert.equal(util.zcMowerSmokeAngle(-1, 0, -1), 90, '车图被镜像（flip=-1）时本地角要取反');
        assert.equal(util.zcMowerSmokeAngle(-1, 1, -1), 135, '左上行走：本地 135° ⇒ 世界 −45°（右下）');
        assert.equal(util.zcMowerSmokeAngle(0, 0, 1), 0, '静止不摆烟');

        // ③ 视图：烟挂在车图节点下、补 −frame.offset（画布中心 vs 裁切中心）。
        const view = stubHexView(load, cc, bar);
        const carFrame = { name: 'extension', originalSize: { width: 128, height: 128 }, offset: { x: -0.5, y: -3.5 } };
        view.setNeutralResourceFrames(new Map([['extension', carFrame], ['extension_down', carFrame]]));
        const smoke = Array.from({ length: 8 }, (_, index) => ({ name: `fx_smokeWheel_${index}` }));
        view.setMowerSmokeFrames(smoke);
        view.renderMower(0, 0, true, 1, 0, 0);
        const node = view.mowerSmokeNode;
        assert.ok(node, '有帧时应建出烟节点');
        assert.equal(node.parent, view.iconSprite.node, '烟必须挂在车图节点下（继承落点/镜像/抖动）');
        assert.equal(node.active, true);
        assert.ok(Math.abs(node.position.x - 0.5) < 1e-9 && Math.abs(node.position.y - 3.5) < 1e-9,
            `落点应是 −offset，实际 (${node.position.x}, ${node.position.y})`);
        assert.equal(node.rotation.z, 90, '向右走时烟转到车尾（左）');
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[0]);
        view.renderMower(0, 0, true, 1, 0, 0.1);
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[1], '0.1s 进第 2 帧');
        view.renderMower(0, 0, true, 1, 0, 0.8);
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[0], '0.8s 整圈回到首帧');
        // 掉头：烟要跟着翻到另一侧（每帧全量写，不许留上一趟的角度）。
        // 左行时车图被镜像（flip = −1）⇒ 本地角与「未镜像的 −90°」差一个符号，世界角仍是车尾。
        view.renderMower(0, 0, true, -1, 0, 0.8);
        assert.equal(node.rotation.z, 90, '向左走时烟转到车尾（右）');
        view.renderMower(0, 0, true, 0, -1, 0.8);
        assert.equal(node.rotation.z, 0, '向下走回到帧原样');
        view.renderMower(0, 0, false);
        assert.equal(node.active, false, '停车（走完线）不显示烟');
        // ④ 帧序列没注入：推车照常走，绝不建节点、不抛错。
        const bare = stubHexView(load, cc, bar);
        bare.setNeutralResourceFrames(new Map([['extension', carFrame]]));
        bare.renderMower(0, 0, true, 1, 0, 0.2);
        assert.equal(bare.mowerSmokeNode, null);
    } finally { installZCNeutralTestCatalog(); }
});

test('原地割草机间歇播抖动 + 浓烟：3s 播 12s 冷却，冷却回基准，开动让位', () => {
    installZCNeutralTestCatalog([{ groupId: 1, id: 1, groupName: '割草机', resourceType: 8, weight: 1,
        param: { damageRate: 1, speed: 2 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const util = load('./ZCGameViewUtil');
        // ① 纯函数：15s 周期，前 3s 返回本次已过秒数，后 12s / 非法值 -1。
        assert.equal(util.ZC_MOWER_IDLE_PLAY_SECONDS, 3);
        assert.equal(util.ZC_MOWER_IDLE_COOLDOWN_SECONDS, 12);
        assert.equal(util.ZC_MOWER_IDLE_PERIOD_SECONDS, 15);
        assert.equal(util.zcMowerIdlePlayElapsed(0), 0);
        assert.ok(Math.abs(util.zcMowerIdlePlayElapsed(2.99) - 2.99) < 1e-9);
        assert.equal(util.zcMowerIdlePlayElapsed(3), -1, '3s 整进冷却');
        assert.equal(util.zcMowerIdlePlayElapsed(14.99), -1);
        assert.equal(util.zcMowerIdlePlayElapsed(15), 0, '15s 回到下一个周期起播');
        assert.ok(Math.abs(util.zcMowerIdlePlayElapsed(17.25) - 2.25) < 1e-9);
        for (const bad of [-1, Number.NaN, Infinity]) assert.equal(util.zcMowerIdlePlayElapsed(bad), -1);

        // ② 视图：静态 extension（未开动）才登记原地动画；冷却期回基准且藏烟。
        const view = stubHexView(load, cc, bar);
        const carFrame = { name: 'extension', originalSize: { width: 128, height: 128 }, offset: { x: -0.5, y: -3.5 } };
        view.setNeutralResourceFrames(new Map([['extension', carFrame]]));
        const smoke = Array.from({ length: 8 }, (_, index) => ({ name: `fx_smokeWheel_${index}` }));
        view.setMowerSmokeFrames(smoke);
        const p = { state: resourceHexState(1, { neutralFeature: { claimed: false } }),
            canDevelop: false, playerGold: 0, cooldown: null, now: 0 };
        view.render(p);
        assert.equal(view.hasIdleMower(), true, '未开动的割草机要登记原地间歇动画');
        const base = view.iconSprite.node.scale.y;
        assert.ok(base > 0);
        assert.ok(view.iconSprite.node.scale.x < 0, '静态割草机朝左下（镜像）');
        // 起播那一拍 stretch=0，姿态与基准一致、烟显示首帧。
        assert.equal(view.renderMowerIdle(0), true);
        assert.ok(Math.abs(view.iconSprite.node.scale.y - base) < 1e-12);
        assert.ok(Math.abs(view.iconSprite.node.scale.x + base) < 1e-12);
        const node = view.mowerSmokeNode;
        assert.ok(node && node.active, '播放窗口内要有烟');
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[0]);
        assert.ok(Math.abs(node.position.x - 0.5) < 1e-9 && Math.abs(node.position.y - 3.5) < 1e-9, '烟按画布中心补 −offset');
        assert.equal(node.rotation.z, 0, '原地不转向：烟保持帧原样（画布上半 = 车顶上方）');
        // 抖动缩放一拉一压（X 拉长 / Y 压扁，镜像符号不变）；烟 10fps 逐帧。
        const quarter = 1 / (util.ZC_MOWER_RUMBLE_HZ * 4);
        view.renderMowerIdle(quarter);
        const peak = util.zcMowerRumbleStretch(quarter);
        assert.ok(Math.abs(view.iconSprite.node.scale.x + base * (1 + peak)) < 1e-9);
        assert.ok(Math.abs(view.iconSprite.node.scale.y - base * (1 - peak)) < 1e-9);
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[0], 'quarter<0.1s 仍首帧');
        view.renderMowerIdle(0.1);
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[1], '0.1s 进第 2 帧');
        // 3s 整进冷却：拉伸复位、烟收起；15s 重新开播。
        view.renderMowerIdle(3);
        assert.ok(Math.abs(view.iconSprite.node.scale.x + base) < 1e-12 && Math.abs(view.iconSprite.node.scale.y - base) < 1e-12);
        assert.equal(node.active, false, '冷却期不出烟');
        assert.equal(view.renderMowerIdle(15.25), true, '冷却仍是这台原地割草机');
        assert.equal(node.active, true);
        assert.equal(view.mowerSmokeSprite.spriteFrame, smoke[2], '15s 起播后 0.25s 是烟序列第 3 帧');
        // ③ 开动（renderMower 接管）后原地登记让位；换走资源格同理。
        view.renderMower(0, 0, true, 1, 0, 0);
        assert.equal(view.hasIdleMower(), false, '开动后不再走原地间歇动画');
        assert.equal(view.renderMowerIdle(0), false);
        view.render({ ...p, state: resourceHexState(null) });
        assert.equal(view.hasIdleMower(), false);
        // ④ 没有烟帧也要抖（资源图 / 烟帧未注入时不能整段失效）。
        const bare = stubHexView(load, cc, bar);
        bare.setNeutralResourceFrames(new Map([['extension', carFrame]]));
        bare.render(p);
        assert.equal(bare.hasIdleMower(), true);
        const bareBase = bare.iconSprite.node.scale.y;
        assert.equal(bare.renderMowerIdle(quarter), true);
        assert.ok(Math.abs(bare.iconSprite.node.scale.y - bareBase * (1 - util.zcMowerRumbleStretch(quarter))) < 1e-9);
        assert.equal(bare.mowerSmokeNode, null, '没烟帧不建烟节点');
    } finally { installZCNeutralTestCatalog(); }
});

test('传送圆环按批次扣除、冷却恢复；割草机时间轴与坐标幂等', () => {
    installZCNeutralTestCatalog([{ groupId: 1, id: 1, groupName: '传送', resourceType: 9, weight: 1,
        param: { range: 6, uses: 3, cooldownSeconds: 10 } }]);
    try {
        const { load, cc, bar } = loadViews();
        const view = stubHexView(load, cc, bar);
        view.setPortalUses(3);
        const feature = { claimed: true, usesRemaining: 2, readyAt: 0, cooldownSeconds: 10 };
        const p = { state: resourceHexState(1, { neutralFeature: feature }), canDevelop: false, playerGold: 0, cooldown: null, now: 0 };
        view.render(p);
        assert.equal(view.cooldownBar.progress, 2 / 3);
        feature.usesRemaining = 0; feature.readyAt = 10; p.now = 5;
        view.render(p);
        assert.equal(view.cooldownBar.progress, 0.5);
        feature.usesRemaining = 3; p.now = 10;
        view.render(p);
        assert.equal(view.cooldownBar.progress, 1);
        view.setMowerSpeed(2);
        assert.equal(view.mowerProgress(1, 1.25), 0.5);
        view.renderMower(100, 20, true);
        const x = view.iconSprite.node.position.x;
        view.renderMower(100, 20, true);
        assert.equal(view.iconSprite.node.position.x, x);
        view.renderMower(0, 0, false);
        assert.equal(view.iconSprite.node.active, false);
        view.initialize(() => {});
        assert.equal(view.iconSprite.node.active, true, '复用地块时恢复已消失的割草机图标节点');
    } finally { installZCNeutralTestCatalog(); }
});
