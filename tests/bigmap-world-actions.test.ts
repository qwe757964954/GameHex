import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import { BIGMAP_MARKER_BASE_WIDTH } from '../assets/script/app/bigmap/view/BigMapWorldLayout';
import { buildBigMapOtherBaseDefenseContent } from '../assets/script/app/bigmap/view/BigMapPageContent';
import { assetPath } from './helpers/asset-paths';

interface IPrefabRef { __id__: number }
interface IPrefabObject {
    readonly __type__: string;
    readonly _name: string;
    readonly _layer: number;
    readonly _children: IPrefabRef[];
    readonly _components: IPrefabRef[];
    readonly _spriteFrame?: { readonly __uuid__: string } | null;
    readonly _color?: { readonly r: number; readonly g: number; readonly b: number };
    readonly _string?: string;
    readonly [field: string]: unknown;
}

const WORLD_PATH = assetPath('ui/BigMapWorldView.prefab');
const VIEW_PATH = 'assets/script/app/bigmap/view/BigMapWorldView.ts';
const CIRCLE_META = assetPath('image/rally/btn_circle.png.meta');

// MoveCancel / MoveConfirm 复用公共九宫按钮：btn_primary_yellow / btn_secondary_green
const MOVE_CANCEL_UUID = '02870320-caf5-4d54-986c-fc8248fb9d3d@f9941';
const MOVE_CONFIRM_UUID = '629dadbf-58fb-4f07-8c9f-16f310898464@f9941';
const MOVE_BASE_ICON_UUID = 'a51e1bbb-3d69-4ffc-8ac0-839de7a475e6@f9941';
const SHIELD_UUID = 'abb7377b-696b-49a4-bdef-b955b1b77fc3@f9941';
const HOME_UUID = 'ae25b08e-2fcf-49dd-9667-1082a3654aa8@f9941';
const SWORD_UUID = '12f3ae65-9a35-4730-9b85-8b10ea7e4e20@f9941';
const BUILD_GLOW_UUID = 'a6e6c89d-20d8-48a5-9886-5cc934abbb31@f9941';

class Color {
    static WHITE = new Color();
    r = 255; g = 255; b = 255; a = 255;
    set(r: number, g: number, b: number, a: number) { this.r = r; this.g = g; this.b = b; this.a = a; }
}

function loadWorldView() {
    class Component {}
    class Vec2 {
        constructor(public x = 0, public y = 0) {}
    }
    class Vec3 {
        constructor(public x = 0, public y = 0, public z = 0) {}
    }
    class Button { static EventType = { CLICK: 'click' }; }
    class Node { static EventType = { TOUCH_START: 'touchstart' }; }
    const clicks: Array<{ readonly event: string; readonly callback: () => void; readonly target: unknown }> = [];
    const bindable = () => ({
        on(event: string, callback: () => void, target: unknown) { clicks.push({ event, callback, target }); },
    });
    const exports: Record<string, unknown> = {};
    const source = readFileSync(VIEW_PATH, 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true,
    } }).outputText;
    runInNewContext(code, { exports, require(name: string) {
        if (name === 'cc') return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
            Component, Color, Vec2, Vec3, Button, Node,
            Graphics: class {}, Sprite: class {}, UITransform: class {}, Widget: class {},
            Prefab: class {}, EventMouse: class {}, EventTouch: class {}, instantiate: () => null,
        };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name.endsWith('/BigMapTerritoryColor')) return { BigMapTerritoryOwner: {} };
        if (name.endsWith('/BigMapTypes')) return { BigMapCityState: {}, BigMapTerrain: {} };
        if (name.endsWith('/BigMapBackgroundLayout')) return { bigMapBackgroundLayout: () => ({}) };
        if (name.endsWith('/BigMapTheme')) return {
            createBigMapScratchColor: () => new Color(),
            BIGMAP_BUTTON_COLORS: { disabledSkin: new Color(), disabledText: new Color() },
            BIGMAP_SKIN_COLORS: { placeOk: {}, placeGlowOuter: {}, placeGlowInner: {}, placeLocked: {} },
            BIGMAP_TERRAIN_TINT: {}, BIGMAP_TERRAIN_FILL: {}, BIGMAP_TRANSPARENT_TERRAIN_FILL: {},
            BIGMAP_WORLD_COLORS: { transparentGrid: {}, fallbackGrid: {}, cityUnavailable: {}, monsterRespawning: {} },
        };
        if (name.endsWith('/BigMapWorldLayout')) return {
            BIGMAP_MARKER_BASE_WIDTH, BIGMAP_MARKER_CITY_WIDTH: 100, BIGMAP_MARKER_MONSTER_WIDTH: 80,
            BIGMAP_TILE_WIDTH: 60, BIGMAP_TILE_HEIGHT: 52,
            bigMapGroundIndex: () => 0, buildBigMapTerritoryEdges: () => [],
            buildBigMapWorldLayout: () => ({}), pickBigMapHex: () => -1, pickBigMapMarker: () => -1,
            visibleBigMapHexes: () => [],
        };
        if (name.endsWith('/BigMapWorldMarker')) return { BigMapWorldMarker: class {} };
        if (name.endsWith('/BigMapWorldTemplates')) return { BigMapWorldTemplates: class {} };
        return {};
    } });
    const View = exports.BigMapWorldView as new () => Record<string, any>;
    const view = new View();
    view.setEventScope('scope-a');
    view.viewport = bindable();
    const confirmSprite = { color: Color.WHITE, grayscale: false };
    for (const field of ['zoomInButton', 'zoomOutButton', 'focusButton',
        'moveCancelButton', 'moveConfirmButton', 'baseDefenseButton', 'baseEnterButton', 'baseAttackButton']) {
        view[field] = { node: Object.assign(bindable(), field === 'moveConfirmButton'
            ? { getComponent: () => confirmSprite } : {}) };
    }
    const moveConfirmIcon = { color: Color.WHITE, grayscale: false };
    const moveConfirmCaption = { color: Color.WHITE };
    view.moveConfirmIcon = moveConfirmIcon;
    view.moveConfirmCaption = moveConfirmCaption;
    const spriteNode = () => ({
        active: true,
        scale: { x: 1, y: 1 },
        setScale(x: number, y: number) { this.scale = { x, y }; },
        getComponent: () => ({ setContentSize() {} }),
    });
    const builtFxRoot = { active: false, setPosition(x: number, y: number) { this.x = x; this.y = y; } };
    const builtBuildingNode = spriteNode();
    const builtGlowNode = spriteNode();
    const builtBuilding = Object.assign(builtBuildingNode, { spriteFrame: null as unknown, color: new Color() });
    const builtGlow = Object.assign(builtGlowNode, { spriteFrame: null as unknown, color: new Color() });
    builtBuilding.node = builtBuildingNode;
    builtGlow.node = builtGlowNode;
    view.builtFxRoot = builtFxRoot;
    view.builtBuilding = builtBuilding;
    view.builtGlow = builtGlow;
    view.viewportTransform = { width: 1000, height: 800 };
    view.content = { position: { x: 0, y: 0 }, setPosition(x: number, y: number) { this.position = { x, y }; },
        setScale() {} };
    view.zoom = 1;
    view.layout = { points: new Map([[5, { x: 100, y: 200 }], [9, { x: -40, y: 60 }]]) };
    view.art = { home: { uuid: 'home-frame' } };
    const ghostSize: Array<[number, number]> = [];
    const moveGhostNode = { active: true, getComponent: () => ({ setContentSize: (w: number, h: number) => ghostSize.push([w, h]) }) };
    const moveGhost = { spriteFrame: null as unknown, node: moveGhostNode };
    view.moveGhost = moveGhost;
    view.moveTargetRoot = { active: false, setPosition(x: number, y: number) { this.x = x; this.y = y; } };
    view.otherBaseActions = { active: false, setPosition(x: number, y: number) { this.x = x; this.y = y; } };
    const intents: unknown[] = [];
    const owner = {};
    EventMgr.instance.on(mvcEvents.BigMapUiEvent.Intent, (event: { scope?: string }) => {
        intents.push(event);
    }, owner);
    return { view, clicks, intents, ghostSize, moveGhost, confirmSprite, moveConfirmIcon, moveConfirmCaption,
        builtFxRoot, builtBuilding, builtGlow, owner,
        dispose: () => EventMgr.instance.offTarget(owner) };
}

function state(overrides: Record<string, unknown> = {}) {
    return {
        ui: {
            pendingCampMoveId: 0, selectedBaseHexId: -1, campMoveTargetValid: false,
            selectedOtherBaseHexId: -1, otherBaseDefenseVisible: false, enteringBattle: false, ...overrides,
        },
    };
}

test('世界浮层 prefab 挂在根节点最上层，完整绑定迁城与三图标节点及资源', () => {
    const objects = JSON.parse(readFileSync(WORLD_PATH, 'utf8')) as IPrefabObject[];
    const view = objects.find((item) => 'viewport' in item) as unknown as Record<string, IPrefabRef>;
    assert.ok(view);
    const root = objects.find((item) => item.__type__ === 'cc.Node' && !item._parent);
    assert.ok(root, '根节点须存在');
    const actionRoot = root._children.map((ref) => objects[ref.__id__]).find((item) => item._name === 'WorldActionRoot');
    assert.ok(actionRoot, '浮层须挂在根节点最末，高于 Viewport 与 Controls 渲染');
    assert.equal(root._children.at(-1)?.__id__, objects.indexOf(actionRoot), 'WorldActionRoot 须是根节点最后一个子节点');
    const viewport = objects[view.viewport.__id__];
    assert.ok(!viewport._children.some((ref) => objects[ref.__id__]._name === 'WorldActionRoot'),
        '浮层不再挂在 Viewport 内，避免被视口裁剪与图层遮挡');
    assert.deepEqual(actionRoot._children.map((ref) => objects[ref.__id__]._name),
        ['MoveTarget', 'OtherBaseActions', 'BuiltFxRoot']);

    const componentsOf = (node: IPrefabObject) => node._components.map((ref) => objects[ref.__id__].__type__);
    const spriteOf = (node: IPrefabObject) => node._components.map((ref) => objects[ref.__id__])
        .find((item) => item.__type__ === 'cc.Sprite');
    const childOf = (node: IPrefabObject, name: string) => node._children.map((ref) => objects[ref.__id__])
        .find((item) => item._name === name);
    assert.ok(childOf(actionRoot, 'MoveTarget'));
    const moveTarget = childOf(actionRoot, 'MoveTarget')!;
    assert.deepEqual(moveTarget._children.map((ref) => objects[ref.__id__]._name),
        ['MoveGhost', 'MoveCancel', 'MoveConfirm']);
    const otherBase = childOf(actionRoot, 'OtherBaseActions')!;
    assert.deepEqual(otherBase._children.map((ref) => objects[ref.__id__]._name),
        ['BaseDefense', 'BaseEnter', 'BaseAttack']);

    for (const [field, type] of [
        ['moveTargetRoot', 'cc.Node'], ['moveGhost', 'cc.Sprite'], ['moveCancelButton', 'cc.Button'],
        ['moveConfirmButton', 'cc.Button'], ['moveConfirmIcon', 'cc.Sprite'], ['moveConfirmCaption', 'cc.Label'],
        ['builtFxRoot', 'cc.Node'],
        ['builtBuilding', 'cc.Sprite'], ['builtGlow', 'cc.Sprite'],
        ['otherBaseActions', 'cc.Node'], ['baseDefenseButton', 'cc.Button'],
        ['baseEnterButton', 'cc.Button'], ['baseAttackButton', 'cc.Button'],
    ] as const) {
        assert.equal(objects[view[field].__id__].__type__, type, `未绑定：${field}`);
    }
    assert.equal(spriteOf(childOf(moveTarget, 'MoveCancel')!)!._spriteFrame?.__uuid__, MOVE_CANCEL_UUID);
    assert.equal(childOf(moveTarget, 'MoveGhost')!._active, false, '选点态不显示建筑虚影');
    assert.equal(childOf(moveTarget, 'MoveCancel')!._active, false, '选点态不显示取消按钮');
    const moveConfirm = childOf(moveTarget, 'MoveConfirm')!;
    assert.equal(spriteOf(moveConfirm)!._spriteFrame?.__uuid__, MOVE_CONFIRM_UUID);
    assert.equal(moveConfirm._lpos.x, 0, '取消按钮移除后绿色迁城按钮居中');
    assert.equal(spriteOf(childOf(moveConfirm, 'MoveBaseIcon')!)!._spriteFrame?.__uuid__, MOVE_BASE_ICON_UUID,
        '绿色迁城按钮使用 move_base 图标');
    const caption = childOf(moveConfirm, 'Caption');
    assert.ok(caption, '迁城按钮文案节点须挂在 MoveConfirm 下');
    const captionLabel = caption!._components.map((ref) => objects[ref.__id__])
        .find((item) => item.__type__ === 'cc.Label');
    assert.equal(captionLabel?._string, '迁城', '迁城按钮文案为「迁城」');
    const builtFx = childOf(actionRoot, 'BuiltFxRoot')!;
    assert.equal(builtFx._active, false, '生成特效默认隐藏');
    assert.equal(spriteOf(childOf(builtFx, 'BuiltGlow')!)!._spriteFrame?.__uuid__, BUILD_GLOW_UUID);
    assert.ok(objects.some((item) => item.__type__ === 'cc.Label' && item._string === '取消'));
    assert.ok(objects.some((item) => item.__type__ === 'cc.Label' && item._string === '迁城'));

    const circleMeta = JSON.parse(readFileSync(CIRCLE_META, 'utf8')) as { uuid: string };
    const circleUuid = `${circleMeta.uuid}@f9941`;
    const icons: Array<[string, string, string]> = [
        ['BaseDefense', SHIELD_UUID, '255,155,62'],
        ['BaseEnter', HOME_UUID, '74,174,232'],
        ['BaseAttack', SWORD_UUID, '255,155,62'],
    ];
    for (const [name, iconUuid, color] of icons) {
        const buttonNode = childOf(otherBase, name)!;
        assert.ok(componentsOf(buttonNode).includes('cc.Button'), name);
        const bg = spriteOf(buttonNode)!;
        assert.equal(bg._spriteFrame?.__uuid__, circleUuid, `${name} 圆底`);
        assert.equal(`${bg._color!.r},${bg._color!.g},${bg._color!.b}`, color, `${name} 底色`);
        const icon = spriteOf(childOf(buttonNode, 'Icon')!)!;
        assert.equal(icon._spriteFrame?.__uuid__, iconUuid, `${name} 图标`);
    }
    for (const node of objects.filter((item) => item.__type__ === 'cc.Node')) {
        assert.equal(node._layer, 33554432, node._name);
        assert.ok(componentsOf(node).includes('cc.UITransform'), node._name);
    }
});

test('世界浮层五个按钮在 onLoad 集中绑定并派发对应意图', () => {
    const h = loadWorldView();
    try {
        h.view.onLoad();
        h.view.data = state({ pendingCampMoveId: 7, selectedBaseHexId: 5, campMoveTargetValid: true });
        const expected: Array<[string, string, string]> = [
            ['moveCancelButton', 'onMoveCancel', 'clear'],
            ['moveConfirmButton', 'onMoveConfirm', 'confirmCampMove'],
            ['baseDefenseButton', 'onBaseDefense', 'viewBaseDefense'],
            ['baseEnterButton', 'onBaseEnter', 'enterOtherBase'],
            ['baseAttackButton', 'onBaseAttack', 'attackOtherBase'],
        ];
        for (const [field, handler, kind] of expected) {
            const click = h.clicks.find((item) => item.callback === h.view[handler]);
            assert.ok(click, `${field} 未绑定点击事件`);
            assert.equal(click.event, 'click');
            assert.equal(click.target, h.view);
            click.callback.call(click.target);
            assert.deepEqual(JSON.parse(JSON.stringify(h.intents.at(-1))), { intent: { kind }, scope: 'scope-a' });
        }
        assert.equal(h.clicks.length, 13);
    } finally { h.dispose(); }
});

test('世界浮层按迁城/其他基地/关闭三态显隐并跟随格心定位', () => {
    const h = loadWorldView();
    try {
        h.view.data = state({ pendingCampMoveId: 7, selectedBaseHexId: 5, campMoveTargetValid: true });
        (h.view.syncWorldActions as () => void)();
        assert.equal(h.view.moveTargetRoot.active, true);
        assert.equal(h.view.moveTargetRoot.x, 100);
        assert.equal(h.view.moveTargetRoot.y, 200);
        assert.equal(h.moveGhost.spriteFrame, null, '不再给建筑虚影设置主城图');
        assert.equal(h.moveGhost.node.active, false, '选点态隐藏建筑虚影');
        assert.equal(h.view.moveCancelButton.node.active, false, '选点态隐藏取消按钮');
        assert.equal(h.ghostSize.length, 0, '不再计算建筑虚影尺寸');
        assert.equal(h.view.moveConfirmButton.interactable, true, '可迁城格按钮可点');
        assert.equal(h.confirmSprite.color, Color.WHITE);
        assert.equal(h.confirmSprite.grayscale, false);
        assert.equal(h.moveConfirmIcon.grayscale, false);
        assert.equal(h.view.otherBaseActions.active, false);

        // 不可迁城格：浮层仍在，但迁城按钮整颗置灰（灰度渲染）不可点。
        h.view.data = state({ pendingCampMoveId: 7, selectedBaseHexId: 5, campMoveTargetValid: false });
        (h.view.syncWorldActions as () => void)();
        assert.equal(h.view.moveTargetRoot.active, true);
        assert.equal(h.view.moveConfirmButton.interactable, false);
        assert.equal(h.confirmSprite.grayscale, true, '不可迁城按钮底图转灰度');
        assert.notEqual(h.confirmSprite.color, Color.WHITE, '不可迁城按钮底图压暗');
        assert.equal(h.moveConfirmIcon.grayscale, true, '不可迁城按钮图标转灰度');
        assert.notEqual(h.moveConfirmIcon.color, Color.WHITE, '不可迁城按钮图标压暗');
        assert.notEqual(h.moveConfirmCaption.color, Color.WHITE, '不可迁城按钮文案置灰');
        // 重新点回可迁城格：灰度与颜色恢复。
        h.view.data = state({ pendingCampMoveId: 7, selectedBaseHexId: 5, campMoveTargetValid: true });
        (h.view.syncWorldActions as () => void)();
        assert.equal(h.confirmSprite.grayscale, false);
        assert.equal(h.moveConfirmIcon.grayscale, false);
        assert.equal(h.confirmSprite.color, Color.WHITE);
        assert.equal(h.moveConfirmIcon.color, Color.WHITE);
        assert.equal(h.moveConfirmCaption.color, Color.WHITE);

        // 取消后迁城浮层收起；选中其他玩家基地时三图标出现并跟随目标格。
        h.view.data = state({ selectedOtherBaseHexId: 9 });
        (h.view.syncWorldActions as () => void)();
        assert.equal(h.view.moveTargetRoot.active, false);
        assert.equal(h.view.otherBaseActions.active, true);
        assert.equal(h.view.otherBaseActions.x, -40);
        assert.equal(h.view.otherBaseActions.y, 60);

        // 防御信息弹窗或进入战斗时收起浮层，避免与弹窗叠在一起。
        h.view.data = state({ selectedOtherBaseHexId: 9, otherBaseDefenseVisible: true });
        (h.view.syncWorldActions as () => void)();
        assert.equal(h.view.otherBaseActions.active, false);
        h.view.data = state({ selectedOtherBaseHexId: 9, enteringBattle: true });
        (h.view.syncWorldActions as () => void)();
        assert.equal(h.view.otherBaseActions.active, false);
    } finally { h.dispose(); }
});

test('迁城确认成功后建筑虚影变实并播放弹跳生成动效与扩散光效', () => {
    const h = loadWorldView();
    try {
        h.view.data = state({ pendingCampMoveId: 7, selectedBaseHexId: 5 });
        h.view.playCampMoveBuildFx(5);
        assert.equal(h.builtFxRoot.active, true);
        assert.equal(h.builtFxRoot.x, 100);
        assert.equal(h.builtFxRoot.y, 200);
        assert.equal(h.builtBuilding.spriteFrame, h.view.art.home, '虚影变实取主城建筑图');
        assert.equal(h.builtBuilding.color.a, 0, '起手透明');
        h.view.update(0.25);
        assert.equal(h.builtBuilding.color.a, 255, '生成中途已变实');
        assert.ok(h.builtBuilding.scale.x > 1, '弹跳放大超过 1 倍');
        assert.ok(h.builtGlow.color.a < 220, '光效开始淡出');
        h.view.update(0.7);
        assert.equal(h.builtFxRoot.active, false, '动效结束后收起');
    } finally { h.dispose(); }
});

test('迁城确认弹窗走通用 CommonTips，成功后发 CampMoveBuilt 命令并描绿/置灰', () => {
    const page = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.match(page, /CommonTips\.open\(\{/);
    assert.match(page, /是否把基地搬到这个【\$\{name\}】所在的范围/);
    assert.match(page, /onSure: \(\) => this\.sendIntent\(\{ kind: BigMapIntent\.Primary \}\)/);
    assert.match(page, /onCancel: \(\) => this\.sendIntent\(\{ kind: BigMapIntent\.Clear \}\)/);
    assert.match(page, /BigMapViewCommand\.CampMoveBuilt\)\s*this\.worldView\.playCampMoveBuildFx/);

    const controller = readFileSync('assets/script/app/bigmap/application/BigMapController.ts', 'utf8');
    assert.match(controller, /if \(result\.ok\) this\.command\(\{ kind: BigMapViewCommand\.CampMoveBuilt, hexId: pos \}\)/);

    const world = readFileSync(VIEW_PATH, 'utf8');
    assert.match(world, /@property\(\{ type: Graphics, group: '地图图层' \}\) private selectionLayer: Graphics = null!/,
        '选中描边须有独立顶层 Graphics');
    assert.match(world, /this\.selectionHexPath\(g, x, y, halfWidth \+ SELECT_OUTER_GLOW_EXPAND, halfHeight\)/,
        '外发光外扩 3px');
    assert.match(world, /this\.selectionHexPath\(g, x, y, halfWidth - SELECT_INNER_GLOW_INSET, halfHeight\)/,
        '内发光内缩 4px');
    assert.equal(/selectionLayer\.fill\(/.test(world), false, '选中格中间挖孔不填充');
    assert.match(world, /this\.moveConfirmButton\.interactable = valid/);
});

test('选中格描边画在独立顶层且用视口像素宽度，缩放后仍清晰可见', () => {
    const h = loadWorldView();
    try {
        const strokes: Array<{ width: number; color: unknown; points: number[][] }> = [];
        let current: number[][] = [];
        let fills = 0;
        h.view.selectionLayer = {
            strokeColor: {}, fillColor: {}, lineWidth: 0,
            clear() { strokes.length = 0; },
            moveTo(x: number, y: number) { current = [[x, y]]; },
            lineTo(x: number, y: number) { current.push([x, y]); },
            close() {},
            stroke() { strokes.push({ width: this.lineWidth, color: this.strokeColor, points: current }); },
            fill() { fills += 1; },
        };
        h.view.data = state({ pendingCampMoveId: 7, selectedBaseHexId: 5, campMoveTargetValid: true });
        h.view.selectedHexId = 5;
        h.view.zoom = 0.5;
        h.view.content.position = { x: 10, y: -20 };
        (h.view.drawSelection as () => void)();
        assert.equal(fills, 0, '中间挖孔不填充');
        assert.deepEqual(strokes.map((item) => item.width), [2, 3, 1.5], '外层发光/主绿边/内层发光均为视口像素宽度');
        // 测试桩 BIGMAP_TILE_WIDTH=60 / HEIGHT=52：格心 (100,200) 在 zoom=0.5、content=(10,-20) 下落到 (60,80)。
        assert.deepEqual(strokes[1].points[0], [60 + 15, 80], '主绿边随地图缩放平移落在选中格');
        assert.equal(strokes[0].points[0][0], 60 + 15 + 3, '外发光再外扩 3px');
        assert.equal(strokes[2].points[0][0], 60 + 15 - 4, '内发光再内缩 4px');

        // 缩放到更小仍保持 2/3/1.5 像素线宽，不再被缩放压成亚像素而看不清。
        h.view.zoom = 0.15;
        (h.view.drawSelection as () => void)();
        assert.deepEqual(strokes.map((item) => item.width), [2, 3, 1.5]);
    } finally { h.dispose(); }
});

test('防御信息弹窗内容仅对选中的非玩家基地生成，展示名称与战力', () => {
    const base = { baseId: 'npc-01', name: '藤蔓占星师', isPlayer: false, hexId: 42, ring: 1, power: 780 };
    const playerBase = { baseId: 'player', name: '我的基地', isPlayer: true, hexId: 7, ring: 0, power: 0 };
    const world = { baseByHex: new Map([[42, base], [7, playerBase]]) };
    const make = (hexId: number) => ({ ui: { selectedOtherBaseHexId: hexId }, world } as never);
    assert.equal(buildBigMapOtherBaseDefenseContent(make(-1)), null);
    assert.equal(buildBigMapOtherBaseDefenseContent(make(7)), null);
    assert.deepEqual(buildBigMapOtherBaseDefenseContent(make(42)), {
        title: '藤蔓占星师 · 防御信息',
        body: '战力：780\n所在格：42',
        icon: null,
        primary: null,
        secondary: null,
    });
});
