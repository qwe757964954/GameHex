import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildResBarSlots } from '../assets/script/app/main/MainResBarTypes';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';
import { roleProperty } from '../assets/script/app/generated/refGen/RefEnum';
import { REWARD_ITEM_DETAIL_INTENT } from '../assets/script/app/common/RewardItemEvents';
import { RoleEvent } from '../assets/script/app/role/RoleEvents';
import { NetRequestStatus } from '../assets/script/app/net/RequestGuard';
import { assetPath } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

type Obj = Record<string, any>;

const PREFAB = {
    page: assetPath('ui/Role/TabMilitiaTalent.prefab'),
    item: assetPath('ui/Role/MilitiaTalentItem.prefab'),
    overview: assetPath('ui/Role/MilitiaTalentOverview.prefab'),
    attrItem: assetPath('ui/Role/MilitiaAttrItem.prefab.meta'),
    descItem: assetPath('ui/Role/MilitiaTalentDescItem.prefab.meta'),
    resBar: assetPath('ui/common/ResBar.prefab'),
} as const;

/** 美术真源：`.png.meta` 的 uuid（`spriteFrame` 子资源 = `<uuid>@f9941`）。 */
const ART = {
    talentBackground: assetPath('image/militia/talent-background.png.meta'),
    talentWater: assetPath('image/militia/talent-background-blue.png.meta'),
    talentAttributes: assetPath('image/militia/talent-attributes.png.meta'),
    talentNode: assetPath('image/militia/talent-node.png.meta'),
    talentSkill: assetPath('image/militia/talent-skill.png.meta'),
    talentArrow: assetPath('image/common/ui/icon/arrow_up_green.png.meta'),
    talentRailOn: assetPath('image/militia/talent-rail-on.png.meta'),
    talentRailOff: assetPath('image/militia/talent-rail-off.png.meta'),
    talentTabOn: assetPath('image/militia/talent-tab-on.png.meta'),
    talentCallout: assetPath('image/militia/talent-callout.png.meta'),
    talentDetail: assetPath('image/militia/talent-detail.png.meta'),
    talentEffect: assetPath('image/militia/talent-effect.png.meta'),
    talentActivate: assetPath('image/common/ui/button/btn_primary_yellow.png.meta'),
} as const;

const UI_2D = 33554432;

function prefabOf(rel: string): Obj[] {
    return JSON.parse(readFileSync(rel, 'utf8')) as Obj[];
}

/** `.meta` 的 uuid（第一个 `"uuid"` 键）。 */
function metaUuid(rel: string): string {
    const m = readFileSync(rel, 'utf8').match(/"uuid":\s*"([^"]+)"/);
    return m ? m[1] : '';
}

function nodes(L: Obj[]): Obj[] {
    return L.filter((o) => o && o.__type__ === 'cc.Node');
}

/** 按 `_name` 找节点（**只找本文件里的普通节点**，嵌套实例根的名字不落 `_name`）。 */
function byName(L: Obj[], name: string): Obj {
    const hit = nodes(L).find((o) => o._name === name);
    assert.ok(hit, `prefab 里找不到节点 ${name}`);
    return hit;
}

function compOf(L: Obj[], node: Obj, type: string): Obj {
    const hit = (node._components ?? [])
        .map((c: Obj) => L[c.__id__])
        .find((c: Obj) => c && c.__type__ === type);
    assert.ok(hit, `节点 ${node._name} 上没有组件 ${type}`);
    return hit;
}

/** 节点上的 `cc.Sprite` 贴图 uuid（去掉 `@f9941` 子资源后缀）。 */
function spriteUuid(L: Obj[], node: Obj): string {
    const sprite = compOf(L, node, 'cc.Sprite');
    const ref = sprite._spriteFrame;
    return ref ? String(ref.__uuid__ ?? '').replace(/@f9941$/, '') : '';
}

/** 子节点在本文件里的名字 / 实例名列表（顺序 = 渲染顺序）。 */
function childNames(L: Obj[], node: Obj): string[] {
    return (node._children ?? []).map((c: Obj) => {
        const n = L[c.__id__];
        return n._name;
    });
}

// ============================================================
// 1. 货币条 ResBar
// ============================================================

test('ResBar.prefab：三格几何、layer、Button 与 @property 绑定统一采用 ArenaRoot 样式', () => {
    const L = prefabOf(PREFAB.resBar);
    const root = L.find((o) => o && o.__type__ === 'cc.Node' && o._parent === null)!;

    // 整条 456×52（三格 152×52 横排，spacingX=0）
    const rt = compOf(L, root, 'cc.UITransform');
    assert.deepEqual(rt._contentSize, { __type__: 'cc.Size', width: 456, height: 52 });

    const expect = [
        { name: 'Res0', x: -152 },
        { name: 'Res1', x: 0 },
        { name: 'Res2', x: 152 },
    ];
    for (const e of expect) {
        const cell = byName(L, e.name);
        const t = compOf(L, cell, 'cc.UITransform');
        assert.deepEqual(t._contentSize, { __type__: 'cc.Size', width: 152, height: 52 }, `${e.name} 尺寸`);
        assert.equal(t._anchorPoint.x, 0.5);
        assert.equal(t._anchorPoint.y, 0.5);
        assert.equal(cell._lpos.x, e.x, `${e.name} 水平位置`);
        assert.equal(cell._lpos.y, 0, `${e.name} 垂直位置`);
        assert.deepEqual(childNames(L, cell), ['Bg', 'Icon', 'Value', 'Plus']);
        const slot = compOf(L, cell, '429383dc/9E+YZ980tIjNI1');
        assert.ok(L[slot.icon.__id__].__type__ === 'cc.Sprite', `${e.name}.icon 必须是 cc.Sprite 组件`);
        assert.ok(L[slot.valueLabel.__id__].__type__ === 'cc.Label', `${e.name}.valueLabel 必须是 cc.Label 组件`);
        assert.equal(L[slot.plus.__id__]._name, 'Plus', `${e.name}.plus 指向 Plus 节点`);
        const btn = compOf(L, cell, 'cc.Button');
        assert.equal(btn._transition, 0, `${e.name} 内置 Button transition 必须为 NONE`);
        assert.equal(btn._target, null, `${e.name} 内置 Button target 必须为 null`);
    }

    // layer：UI prefab 必须全 UI_2D（铁律 5）
    assert.equal(nodes(L).filter((n) => n._layer !== UI_2D).length, 0);

    // 默认口径：天赋页 `open.json refId=18` 的 resShowType=[10,7] ⇒ coin,gold
    const script = L.find((o) => o && typeof o.__type__ === 'string' && o.resKeys !== undefined)!;
    assert.equal(script.resKeys, 'coin,gold');
    assert.equal(L[script.slot0.__id__].__type__, '429383dc/9E+YZ980tIjNI1');
    assert.equal(L[script.slot1.__id__].__type__, '429383dc/9E+YZ980tIjNI1');
    assert.equal(L[script.slot2.__id__].__type__, '429383dc/9E+YZ980tIjNI1');
});

test('ResBar.prefab：每格底图与加号真的绑了图（zjm_huobi_bg / 公用_按钮_加号）', () => {
    const L = prefabOf(PREFAB.resBar);
    for (const name of ['Res0', 'Res1', 'Res2']) {
        const cell = byName(L, name);
        const kids = (cell._children ?? []).map((c: Obj) => L[c.__id__]);
        const bg = kids.find((k: Obj) => k._name === 'Bg')!;
        const plus = kids.find((k: Obj) => k._name === 'Plus')!;
        assert.notEqual(spriteUuid(L, bg), '', `${name}/Bg 没绑底图`);
        assert.notEqual(spriteUuid(L, plus), '', `${name}/Plus 没绑加号`);
        // Sprite 一律 CUSTOM + 关 trim：否则贴图会改写节点尺寸（技能 §1）
        for (const n of [bg, plus]) {
            const s = compOf(L, n, 'cc.Sprite');
            assert.equal(s._sizeMode, 0, `${name}/${n._name} sizeMode 必须 CUSTOM`);
            assert.equal(s._isTrimmedMode, false, `${name}/${n._name} 必须关 trim`);
        }
    }
});

// ============================================================

test('天赋页新版版式：145 底栏配新天赋页签，列表避让底栏并保留水域层级', () => {
    const page = prefabOf(PREFAB.page);
    assert.deepEqual(childNames(page, byName(page, 'TabMilitiaTalent')), ['Bg', 'List', 'MenuBar', 'AttrBtn', 'DetailOverlay']);
    assert.equal(spriteUuid(page, byName(page, 'Bg')), metaUuid(ART.talentBackground));
    const list = byName(page, 'List');
    assert.deepEqual(childNames(page, list), ['Water', 'WaterPatternClip', 'RailBase', 'Rail', 'Content']);
    const bounds = compOf(page, list, 'cc.Widget');
    assert.equal(bounds._alignFlags, 45);
    assert.equal(bounds._top, 0);
    assert.equal(bounds._bottom, 145);
    for (const [name, asset] of [['RailBase', ART.talentRailOff], ['Rail', ART.talentRailOn]] as const) {
        const rail = childOf(page, list, name)!;
        const transform = compOf(page, rail, 'cc.UITransform');
        assert.deepEqual(transform._contentSize, { __type__: 'cc.Size', width: 35, height: 1472 });
        assert.deepEqual([transform._anchorPoint.x, transform._anchorPoint.y], [0.5, 1]);
        assert.deepEqual([rail._lpos.x, rail._lpos.y], [-142.5, 0]);
        assert.equal(spriteUuid(page, rail), metaUuid(asset));
        assert.equal(compOf(page, rail, 'cc.Sprite')._type, 0);
    }

    const menu = byName(page, 'MenuBar');
    assert.deepEqual(compOf(page, menu, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 720, height: 145 });
    const menuWidget = compOf(page, menu, 'cc.Widget');
    assert.equal(menuWidget._alignFlags, 44);
    assert.equal(menuWidget._bottom, 0);
    const plate = childOf(page, menu, 'Plate')!;
    assert.equal(spriteUuid(page, plate), metaUuid(assetPath('image/tabbar/tabbar_bg.png.meta')));
    assert.deepEqual(compOf(page, plate, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 720, height: 145 });
    const back = childOf(page, menu, 'BtnBack')!;
    assert.equal(spriteUuid(page, back), metaUuid(assetPath('image/common/ui/button/btn_back.png.meta')));
    const backWidget = compOf(page, back, 'cc.Widget');
    assert.equal(backWidget._alignFlags, 10);
    assert.equal(backWidget._left, 14);
    const tab = childOf(page, menu, 'LevelTab')!;
    assert.equal(spriteUuid(page, tab), metaUuid(assetPath('image/tabbar/tab_bg_on.png.meta')));
    assert.deepEqual(compOf(page, tab, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 133, height: 101 });
    const tabWidget = compOf(page, tab, 'cc.Widget');
    assert.equal(tabWidget._alignFlags, 34);
    assert.equal(tabWidget._right, 10);
    const emblem = childOf(page, tab, 'LevelEmblem')!;
    assert.equal(spriteUuid(page, emblem), metaUuid(ART.talentTabOn));
    assert.deepEqual(compOf(page, emblem, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 85, height: 68 });
    assert.deepEqual([emblem._lpos.x, emblem._lpos.y], [2, 9.5]);
    const tabLabel = compOf(page, childOf(page, tab, 'LevelTabLabel')!, 'cc.Label');
    assert.equal(tabLabel._string, '天赋');
    assert.equal(tabLabel._isBold, true);
    assert.equal(childOf(page, menu, 'SkinTab'), null);

    const component = page.find(entry => entry?.levelButton && entry.water)!;
    assert.equal(component.detailReadOnlyHeight, 275);
    assert.equal(component.detailActionHeight, 402);
    assert.equal(component.skinButton, undefined);
    assert.equal(page[component.levelButton.__id__], compOf(page, tab, 'cc.Button'));
    const attr = byName(page, 'AttrBtn');
    assert.equal(page[component.attrButton.__id__], compOf(page, attr, 'cc.Button'));
    assert.equal(spriteUuid(page, childOf(page, attr, 'Icon')!), metaUuid(ART.talentAttributes));
    assert.equal(compOf(page, attr, 'cc.Widget')._left, 18);
    assert.equal(compOf(page, attr, 'cc.Widget')._top, 150);
    const water = byName(page, 'Water');
    assert.equal(page[component.water.__id__], compOf(page, water, 'cc.UITransform'));
    assert.equal(spriteUuid(page, water), metaUuid(ART.talentWater));
    assert.equal(page[component.backButton.__id__], compOf(page, back, 'cc.Button'));
    const clip = byName(page, 'WaterPatternClip');
    const pattern = childOf(page, clip, 'WaterGearPattern')!;
    assert.equal(compOf(page, clip, 'cc.Mask')._type, 0);
    assert.equal(page[component.waterPatternClip.__id__], compOf(page, clip, 'cc.UITransform'));
    const patternSprite = compOf(page, pattern, 'cc.Sprite');
    assert.equal(page[component.waterPattern.__id__], patternSprite);
    assert.equal(patternSprite._type, 2);
    assert.equal(spriteUuid(page, pattern), metaUuid(assetPath('image/militia/talent-water-gears.png.meta')));
});

test('天赋行绑定新版轨道、节点底图、升级箭头与气泡', () => {
    const item = prefabOf(PREFAB.item);
    const root = byName(item, 'MilitiaTalentItem');
    assert.deepEqual(compOf(item, root, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 720, height: 244 });
    assert.deepEqual(childNames(item, root), ['NodeIcon', 'UpgradeArrow', 'Plate', 'Name', 'Desc']);
    const nodeIcon = byName(item, 'NodeIcon');
    assert.deepEqual(childNames(item, nodeIcon), ['Frame', 'Icon']);
    assert.deepEqual(compOf(item, nodeIcon, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 133, height: 154 });
    assert.equal(nodeIcon._lpos.x, -142);
    const frame = childOf(item, nodeIcon, 'Frame')!;
    assert.equal(spriteUuid(item, frame), metaUuid(ART.talentNode));
    assert.equal(compOf(item, frame, 'cc.Sprite')._isTrimmedMode, false);
    const icon = childOf(item, nodeIcon, 'Icon')!;
    assert.deepEqual(compOf(item, icon, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 88, height: 88 });
    assert.equal(spriteUuid(item, icon), metaUuid(ART.talentSkill));
    const arrow = byName(item, 'UpgradeArrow');
    assert.equal(spriteUuid(item, arrow), metaUuid(ART.talentArrow));
    assert.deepEqual(compOf(item, arrow, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 51, height: 51 });
    assert.deepEqual([arrow._lpos.x, arrow._lpos.y], [-85.5, 48.5]);
    assert.equal(arrow._active, false);
    const plate = byName(item, 'Plate');
    assert.equal(spriteUuid(item, plate), metaUuid(ART.talentCallout));
    assert.deepEqual(compOf(item, plate, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 298, height: 89 });
    assert.deepEqual([plate._lpos.x, plate._lpos.y], [-38, 44]);
    assert.equal(plate._active, false);
    const name = compOf(item, byName(item, 'Name'), 'cc.Label');
    assert.equal(name._fontSize, 24);
    assert.equal(name._isBold, true);
    assert.deepEqual([name._color.r, name._color.g, name._color.b], [28, 122, 207]);
    const desc = compOf(item, byName(item, 'Desc'), 'cc.Label');
    assert.equal(desc._fontSize, 20);
    assert.equal(desc._isBold, true);
    assert.deepEqual([desc._color.r, desc._color.g, desc._color.b], [30, 123, 215]);
    const view = item.find(entry => entry?.nodeIcon && entry.upgradeArrow)!;
    assert.equal(item[view.frame.__id__], compOf(item, frame, 'cc.Sprite'));
    assert.equal(item[view.icon.__id__], compOf(item, icon, 'cc.Sprite'));
    assert.equal(item[view.nodeIcon.__id__], nodeIcon);
    assert.equal(item[view.upgradeArrow.__id__], arrow);
    assert.equal(item[view.plate.__id__], plate);
    assert.equal(item[view.nameLabel.__id__], name);
    assert.equal(item[view.descLabel.__id__], desc);
});

function talentPage(now: () => number, modules: Obj) {
    const { exports, unresolved } = loadTsModule<{ MilitiaTalentPage: new () => Obj }>(
        'assets/script/app/role/MilitiaTalentPage.ts',
        {
            globals: { performance: { now } },
            modules: {
                cc: ccStub({ Node: { EventType: { SIZE_CHANGED: 'size-changed' } } }),
                '/PopupBase': { PopupBase: class {} },
                '/VScrollView': {}, '/FW': {}, '/RefUtil': {}, '/ItemDetailArtLoader': {},
                '/RoleArtLoader': {}, '/MilitiaRepository': {}, '/MilitiaTalentOverviewPage': {},
                '/RoleTexts': {}, '/MilitiaTalentItem': {}, '/MilitiaTalentCostItem': {},
                '/MilitiaTypes': {}, '/TableNames': {}, '/RequestGuard': { NetRequestStatus }, '/RoleSkinEvents': {},
                '/RoleEvents': { RoleEvent }, '/RewardItemEvents': { REWARD_ITEM_DETAIL_INTENT },
                '/RefEnum': { roleProperty },
                '/audio/AudioMgr': { AudioMgr: { instance: { playSound: async () => true } } },
                '/ResConst': { GAME_AUDIO: { upgradeSuccess: 'upgradeSuccess' } },
                '/common/UiUpgradeFx': { UiUpgradeFx: class { load() { } play() { return true; } step() { } reset() { } } },
                '/common/UiUpgradeFxTable': {
                    UI_UPGRADE_ANIMATION: { LevelUp: 'shengji', RankUp: 'shengjie', StarUp: 'shengxing' },
                },
                ...modules,
            },
        },
    );
    assert.deepEqual(unresolved, []);
    return new exports.MilitiaTalentPage();
}

test('升级成功提示覆盖天赋页时水位仍从旧行抬升，到达新行才解锁，滚动时跟随等级行', async () => {
    let time = 1000;
    const renders: number[] = [];
    const page = talentPage(() => time, {
        '/EventMgr': { EventMgr: { instance: { emit() {} } } },
        '/RoleTexts': { ROLE_TEXTS },
        '/FW': { FW: { showTip() { page.isCovered = true; } } },
        // 字特效演不成时退回文案 toast（此处借 toast 置 covered 验证被遮挡期间的水位）
        '/common/UiUpgradeFx': { UiUpgradeFx: class { load() { } play() { return false; } step() { } reset() { } } },
        '/MilitiaRepository': { militiaRepository: {
            requestLevelUp: async () => NetRequestStatus.Ok,
            loadTables: async () => {},
            snapshot: () => ({ level: 2, cells: [{ level: 3 }, { level: 2 }, { level: 1 }], redDot: 0 }),
        } },
    });
    page.isPopupOpen = page.isValid = true;
    page.popupOpenContext = { cancelled: false };
    page.preloadArt = async () => {};
    page.activateButton = { node: {} };
    page.detailPlate = page.detailOverlay = {};
    page.goldCost = page.itemCost = { node: {} };
    page.detail = { activatable: true, canAfford: true };
    page.viewport = { width: 720, height: 1000 };
    page.list = {
        headerSpacing: 0, itemHeight: 172, spacing: 0, content: { position: { y: 0 } },
        refreshList: (count: number) => renders.push(count),
    };
    const transform = () => ({
        width: 0,
        height: 0,
        setContentSize(width: number, height: number) {
            this.width = width;
            this.height = height;
        },
        node: {
            active: false,
            position: { x: 0, y: 0 },
            setPosition(x: number, y: number) {
                this.position.x = x;
                this.position.y = y;
            },
        },
    });
    const clip = transform();
    const pattern = transform();
    const water = transform();
    const waterDepth = () => page.viewport.height + water.node.position.y;
    page.water = water;
    page.waterArtAspect = 1031 / 720;
    page.waterPatternClip = clip;
    page.patternTransform = pattern;
    page.patternTileWidth = 320;
    page.patternTileHeight = 240;
    page.waterPatternStartedAt = time;
    page.currentIndex = 2;
    await page.onActivateClick();
    assert.equal(page.isCovered, true);

    page.update();
    const previousHeight = waterDepth();
    assert.equal(water.node.active, true);
    assert.equal(water.width, 720);
    assert.equal(water.height, 1031);
    assert.equal(clip.node.active, true);
    assert.ok(clip.height < previousHeight && clip.height > previousHeight - 10);
    const initialX = pattern.node.position.x;
    const initialY = clip.node.position.y + pattern.node.position.y;
    time += 225;
    page.update();
    const halfwayHeight = waterDepth();
    assert.ok(halfwayHeight > previousHeight);
    assert.deepEqual(renders, []);
    assert.ok(pattern.node.position.x > initialX);
    assert.ok(clip.node.position.y + pattern.node.position.y > initialY);

    time += 225;
    page.update();
    const settledHeight = waterDepth();
    assert.ok(settledHeight > halfwayHeight);
    assert.deepEqual(renders, [3]);

    page.isCovered = false;
    page.list.content.position.y = 30;
    const patternY = clip.node.position.y + pattern.node.position.y;
    page.renderWaterAndDetail();
    assert.equal(waterDepth(), settledHeight + 30);
    assert.equal(clip.node.position.y + pattern.node.position.y, patternY);
    assert.deepEqual(renders, [3]);

    const phase = { ...pattern.node.position };
    time += 120_000;
    page.renderWaterAndDetail();
    assert.ok(Math.abs(pattern.node.position.x - phase.x) < 1e-6);
    assert.ok(Math.abs(pattern.node.position.y - phase.y) < 1e-6);

    page.list.content.position.y = -1000;
    page.renderWaterAndDetail();
    assert.equal(clip.node.active, false);
    assert.equal(water.node.active, false);
});

test('天赋激活成功：播通用升级成功音 + 升级成功字特效，字特效能播就不叠 toast', async () => {
    const sounds: Array<[string, unknown]> = [];
    const animations: string[] = [];
    const tips: string[] = [];
    const emissions: string[] = [];
    let refreshed = 0;
    const page = talentPage(() => 1000, {
        '/EventMgr': { EventMgr: { instance: { emit(event: string) { emissions.push(event); } } } },
        '/RoleTexts': { ROLE_TEXTS },
        '/FW': { FW: { showTip: (text: string) => tips.push(text) } },
        '/ResConst': { GAME_AUDIO: { upgradeSuccess: '升级成功通用音效' } },
        '/audio/AudioMgr': {
            AudioMgr: {
                instance: {
                    playSound: (path: string, scope: unknown) => {
                        sounds.push([path, scope]);
                        return Promise.resolve(true);
                    },
                },
            },
        },
        '/common/UiUpgradeFx': {
            UiUpgradeFx: class {
                load() { }
                play(animation: string) { animations.push(animation); return true; }
                step() { }
                reset() { }
            },
        },
        '/MilitiaRepository': { militiaRepository: { requestLevelUp: async () => NetRequestStatus.Ok } },
    });
    page.isPopupOpen = page.isValid = true;
    page.popupOpenContext = { cancelled: false };
    page.activateButton = { interactable: true };
    page.detail = { activatable: true, canAfford: true };
    const scope = { name: 'talent-scope' };
    page.resourceScope = scope;
    page.upgradeFx = {
        load() { },
        play(animation: string) { animations.push(animation); return true; },
        step() { },
        reset() { },
    };
    page.refresh = async () => { refreshed++; };
    await page.onActivateClick();
    assert.deepEqual(sounds, [['升级成功通用音效', scope]]);
    assert.deepEqual(animations, ['shengji']);
    assert.deepEqual(tips, []);
    assert.deepEqual(emissions, [RoleEvent.TalentChanged]);
    assert.equal(refreshed, 1);
});

test('天赋总览直接绑定虚拟列表和关闭按钮组件', () => {
    const prefab = prefabOf(PREFAB.overview);
    const page = prefab.find(entry => entry?.attrList && entry.descList);
    assert.ok(page, '缺少天赋总览脚本');
    for (const [field, name, type] of [
        ['attrList', 'AttrList', '544earF5qRLB4JTuTnSr11+'],
        ['descList', 'List', '544earF5qRLB4JTuTnSr11+'],
    ]) {
        assert.equal(prefab[page[field].__id__], compOf(prefab, byName(prefab, name), type));
    }
    const header = prefab[page.header.__id__];
    assert.ok(header, '缺少 PanelHeader');
    assert.equal(prefab[header.node.__id__], byName(prefab, 'TitleBg'));
    assert.equal(prefab[header.titlePlate.__id__], compOf(prefab, byName(prefab, 'TitleBg'), 'cc.Sprite'));
    assert.equal(prefab[header.titleLabel.__id__], compOf(prefab, byName(prefab, 'Title'), 'cc.Label'));
    assert.equal(prefab[header.closeButton.__id__], compOf(prefab, byName(prefab, 'CloseBtn'), 'cc.Button'));
    const attrs = prefab[page.attrList.__id__];
    const descs = prefab[page.descList.__id__];
    assert.equal(attrs.gridCount, 2);
    assert.equal(attrs.itemPrefab.__uuid__, metaUuid(PREFAB.attrItem));
    assert.equal(descs.gridCount, 1);
    assert.equal(descs.itemPrefab.__uuid__, metaUuid(PREFAB.descItem));
});

test('天赋详情通过 Prefab 绑定新版面板、图标和两行消耗组件', () => {
    const prefab = prefabOf(PREFAB.page);
    const page = prefab.find(entry => entry?.goldCost && entry.itemCost);
    assert.ok(page, '缺少天赋详情绑定');
    const detail = byName(prefab, 'TalentDetail');
    assert.equal(prefab[page.detailCard.__id__], detail);
    assert.deepEqual(compOf(prefab, detail, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 357, height: 402 });
    assert.equal(detail._lpos.x, -38);
    const overlay = byName(prefab, 'DetailOverlay');
    assert.equal(prefab[page.detailOverlay.__id__], overlay);
    assert.equal(overlay._active, false);
    assert.deepEqual(childNames(prefab, overlay), ['DetailDismiss', 'TalentDetail']);
    const dismiss = childOf(prefab, overlay, 'DetailDismiss')!;
    assert.equal(prefab[page.detailDismissButton.__id__], compOf(prefab, dismiss, 'cc.Button'));
    for (const node of [overlay, dismiss]) assert.equal(compOf(prefab, node, 'cc.Widget')._alignFlags, 45);
    assert.deepEqual(childNames(prefab, detail), ['Plate', 'SkillName', 'NodeIcon', 'EffectBackground', 'SkillDesc', 'Cost1', 'Cost2', 'BtnActivate']);
    const plate = childOf(prefab, detail, 'Plate')!;
    assert.equal(prefab[page.detailPlate.__id__], compOf(prefab, plate, 'cc.UITransform'));
    assert.deepEqual(compOf(prefab, plate, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 357, height: 402 });
    assert.equal(spriteUuid(prefab, plate), metaUuid(ART.talentDetail));
    assert.equal(compOf(prefab, plate, 'cc.Sprite')._type, 1);
    compOf(prefab, plate, 'cc.BlockInputEvents');
    for (const [field, name, type] of [
        ['skillName', 'SkillName', 'cc.Label'],
        ['skillDesc', 'SkillDesc', 'cc.Label'],
    ] as const) {
        assert.equal(prefab[page[field].__id__], compOf(prefab, byName(prefab, name), type));
    }
    const skillName = compOf(prefab, byName(prefab, 'SkillName'), 'cc.Label');
    assert.equal(skillName._fontSize, 26);
    assert.equal(byName(prefab, 'SkillName')._lpos.y, -36.5);
    const iconBox = byName(prefab, 'NodeIcon');
    assert.deepEqual(compOf(prefab, iconBox, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 107, height: 124 });
    assert.deepEqual([iconBox._lpos.x, iconBox._lpos.y], [178.5, -123]);
    const detailIcon = childOf(prefab, iconBox, 'Icon')!;
    assert.equal(prefab[page.skillIcon.__id__], compOf(prefab, detailIcon, 'cc.Sprite'));
    assert.equal(spriteUuid(prefab, detailIcon), metaUuid(ART.talentSkill));
    const detailFrame = childOf(prefab, iconBox, 'Frame')!;
    assert.deepEqual(compOf(prefab, detailFrame, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 107, height: 124 });
    assert.equal(compOf(prefab, detailFrame, 'cc.Sprite')._isTrimmedMode, false);
    const effectBackground = byName(prefab, 'EffectBackground');
    assert.equal(spriteUuid(prefab, effectBackground), metaUuid(ART.talentEffect));
    assert.deepEqual(compOf(prefab, effectBackground, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 317, height: 59 });
    assert.deepEqual([effectBackground._lpos.x, effectBackground._lpos.y], [20, -196]);
    const desc = compOf(prefab, byName(prefab, 'SkillDesc'), 'cc.Label');
    assert.equal(desc._fontSize, 20);
    assert.equal(desc._enableWrapText, false);
    assert.equal(desc._overflow, 2);
    assert.deepEqual([desc._color.r, desc._color.g, desc._color.b], [138, 206, 255]);
    assert.deepEqual([byName(prefab, 'SkillDesc')._lpos.x, byName(prefab, 'SkillDesc')._lpos.y], [178.5, -225.5]);
    const cost1 = byName(prefab, 'Cost1');
    const cost2 = byName(prefab, 'Cost2');
    assert.deepEqual([cost1._lpos.x, cost1._lpos.y], [112.5, -284.5]);
    assert.deepEqual([cost2._lpos.x, cost2._lpos.y], [275.5, -284.5]);
    const btn = byName(prefab, 'BtnActivate');
    assert.deepEqual([btn._lpos.x, btn._lpos.y], [178, -346]);
    assert.deepEqual(compOf(prefab, btn, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 174, height: 72 });
    assert.equal(spriteUuid(prefab, childOf(prefab, btn, 'Plate')!), metaUuid(ART.talentActivate));
    assert.equal(compOf(prefab, childOf(prefab, btn, 'Plate')!, 'cc.Sprite')._type, 1);
    const btnTitle = compOf(prefab, childOf(prefab, btn, 'Title')!, 'cc.Label');
    assert.equal(btnTitle._string, '激活');
    assert.equal(btnTitle._fontSize, 28);
    assert.equal(compOf(prefab, btn, 'cc.Button')._transition, 0);

    for (const [field, name] of [['goldCost', 'Cost1'], ['itemCost', 'Cost2']] as const) {
        const row = prefab[page[field].__id__];
        const node = byName(prefab, name);
        assert.equal(prefab[row.node.__id__], node);
        const button = compOf(prefab, node, 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
        assert.equal(button._interactable, true);
        const rowChildren = (node._children ?? []).map((ref: Obj) => prefab[ref.__id__]);
        const costIcon = rowChildren.find((entry: Obj) => entry._name === 'CostIcon');
        assert.equal(prefab[row.icon.__id__], compOf(prefab, costIcon, 'cc.Sprite'));
        const countRow = rowChildren.find((entry: Obj) => entry._name === 'CountRow');
        const layout = compOf(prefab, countRow, 'cc.Layout');
        assert.equal(layout._layoutType, 1);
        assert.equal(layout._resizeMode, 1);
        assert.equal(prefab[row.countRow.__id__], layout);
        assert.equal(countRow._lpos.x, -33);
        for (const [property, childName] of [['ownedLabel', 'HasText'], ['needLabel', 'NeedText']] as const) {
            const child = countRow._children.map((ref: Obj) => prefab[ref.__id__]).find((entry: Obj) => entry._name === childName);
            assert.equal(prefab[row[property].__id__], compOf(prefab, child, 'cc.Label'));
        }
    }
});

test('消耗行点击打开银币和当前材料的物品详情，关闭天赋详情后不再响应', () => {
    const intents: [string, number][] = [];
    const page = talentPage(Date.now, {
        '/EventMgr': { EventMgr: { instance: {
            emit(event: string, payload: { resId: number }) { intents.push([event, payload.resId]); },
        } } },
    });
    const button = () => {
        let click: () => void = () => assert.fail('未绑定点击');
        return {
            node: { on(event: string, handler: () => void, owner: object) {
                assert.equal(event, 'click');
                click = () => handler.call(owner);
            } },
            click: () => click(),
        };
    };
    page.list = { node: { getComponent() {}, on() {} } };
    page.water = { width: 720, height: 1031 };
    page.waterPattern = { node: { getComponent() {} }, spriteFrame: { rect: { width: 320, height: 240 } } };
    page.detailOverlay = {};
    page.detailPlate = {};
    for (const key of ['levelButton', 'attrButton', 'skinButton', 'activateButton', 'backButton',
        'detailDismissButton', 'goldCost', 'itemCost']) page[key] = button();
    page.onInit();
    page.detail = { activatable: true, itemId: 123 };
    page.goldCost.click();
    page.itemCost.click();
    page.detail = { activatable: true, itemId: 456 };
    page.itemCost.click();
    page.detailDismissButton.click();
    page.goldCost.click();
    page.itemCost.click();
    assert.deepEqual(intents, [
        [REWARD_ITEM_DETAIL_INTENT, roleProperty.gold],
        [REWARD_ITEM_DETAIL_INTENT, 123],
        [REWARD_ITEM_DETAIL_INTENT, 456],
    ]);
});

test('天赋详情按材料是否足够给持有数量着色，需要数量保持白色并重新排版', () => {
    const prefab = prefabOf(PREFAB.page);
    for (const costName of ['Cost1', 'Cost2']) {
        const cost = byName(prefab, costName);
        const row = (cost._children ?? []).map((ref: Obj) => prefab[ref.__id__]).find((node: Obj) => node._name === 'CountRow')!;
        for (const childName of ['HasText', 'NeedText']) {
            const label = compOf(prefab, childOf(prefab, row, childName)!, 'cc.Label');
            assert.equal(label._enableOutline, false, `${costName}/${childName} 不许开描边`);
            assert.equal(label._isBold, true, `${costName}/${childName} 要加粗`);
            assert.equal(label._fontSize, 20);
            if (childName === 'NeedText') assert.deepEqual([label._color.r, label._color.g, label._color.b], [255, 255, 255]);
        }
    }

    const theme = loadTsModule<{ ROLE_THEME_COLORS: Record<string, { r: number; g: number; b: number }> }>(
        'assets/script/app/role/RoleTheme.ts',
        { modules: { cc: ccStub() } },
    );
    assert.deepEqual(theme.unresolved, []);
    const { exports, unresolved } = loadTsModule<{ MilitiaTalentCostItem: new () => Obj }>(
        'assets/script/app/role/MilitiaTalentCostItem.ts',
        { modules: { cc: ccStub(), '/RoleTheme': theme.exports } },
    );
    assert.deepEqual(unresolved, []);

    const item = new exports.MilitiaTalentCostItem();
    let renderUpdates = 0;
    let layoutUpdates = 0;
    const makeLabel = () => ({
        string: '',
        color: null as Obj | null,
        updateRenderData(force: boolean) { if (force) renderUpdates += 1; },
    });
    item.icon = { spriteFrame: null };
    item.ownedLabel = makeLabel();
    item.needLabel = { ...makeLabel(), color: theme.exports.ROLE_THEME_COLORS.white };
    item.countRow = { updateLayout(force: boolean) { if (force) layoutUpdates += 1; } };
    const rgb = (label: Obj) => [label.color.r, label.color.g, label.color.b];

    item.render(null, 4700, 50, true);
    assert.equal(item.ownedLabel.string, '4700');
    assert.equal(item.needLabel.string, '/50');
    const enough = theme.exports.ROLE_THEME_COLORS.costEnough;
    assert.deepEqual(rgb(item.ownedLabel), [enough.r, enough.g, enough.b], '够：绿色');
    assert.deepEqual(rgb(item.needLabel), [255, 255, 255]);
    assert.equal(renderUpdates, 2);
    assert.equal(layoutUpdates, 1);

    item.render(null, 0, 10, false);
    const lack = theme.exports.ROLE_THEME_COLORS.costLack;
    assert.deepEqual(rgb(item.ownedLabel), [lack.r, lack.g, lack.b], '不够：警示红');
    assert.deepEqual(rgb(item.needLabel), [255, 255, 255]);
    assert.equal(renderUpdates, 4);
    assert.equal(layoutUpdates, 2);
});

test('属性加成行拆成名字与数值两列，数值右对齐并用橙色强调', () => {
    const prefab = prefabOf(assetPath('ui/Role/MilitiaAttrItem.prefab'));
    const descNode = byName(prefab, 'Desc');
    const valueNode = byName(prefab, 'Value');
    const desc = compOf(prefab, descNode, 'cc.Label');
    const value = compOf(prefab, valueNode, 'cc.Label');
    const script = prefab.find((entry) => entry?.desc && entry?.value);
    assert.ok(script, '缺少属性行组件绑定');
    assert.equal(prefab[script.desc.__id__], desc);
    assert.equal(prefab[script.value.__id__], value);
    assert.equal(descNode._lpos.x, -122);
    assert.equal(desc._fontSize, 22);
    assert.equal(desc._isBold, true);
    assert.deepEqual([desc._color.r, desc._color.g, desc._color.b], [65, 37, 26]);
    assert.equal(value._fontSize, 20);
    assert.equal(value._isBold, true);
    assert.equal(value._horizontalAlign, 2);
    assert.deepEqual([value._color.r, value._color.g, value._color.b], [154, 81, 16]);
    const transform = compOf(prefab, valueNode, 'cc.UITransform');
    assert.equal(transform._anchorPoint.x, 1);
    assert.equal(valueNode._lpos.x, 96);
    const descItem = prefabOf(assetPath('ui/Role/MilitiaTalentDescItem.prefab'));
    const descLabel = compOf(descItem, byName(descItem, 'Desc'), 'cc.Label');
    assert.equal(descLabel._fontSize, 22);
    assert.equal(compOf(descItem, byName(descItem, 'Desc'), 'cc.UITransform')._contentSize.width, 380);
    const arrow = byName(descItem, 'Arrow');
    assert.equal(compOf(descItem, arrow, 'cc.Sprite')._spriteFrame.__uuid__,
        metaUuid(assetPath('image/common/ui/icon/arrow_green.png.meta')) + '@f9941');
    assert.deepEqual(compOf(descItem, arrow, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 34, height: 27 });
    assert.equal(arrow._lpos.x, 143.5);
    const descValueNode = byName(descItem, 'Value');
    const descValue = compOf(descItem, descValueNode, 'cc.Label');
    const descScript = descItem.find((entry) => entry?.desc && entry?.value);
    assert.ok(descScript, '特殊属性行缺少 value 绑定');
    assert.equal(descItem[descScript.desc.__id__], descLabel);
    assert.equal(descItem[descScript.value.__id__], descValue);
    assert.equal(descValue._fontSize, 20);
    assert.equal(descValue._isBold, true);
    assert.equal(descValue._horizontalAlign, 2);
    assert.deepEqual([descValue._color.r, descValue._color.g, descValue._color.b], [154, 81, 16]);
    assert.deepEqual([descValueNode._lpos.x, descValueNode._lpos.y], [234.5, 23]);
    assert.equal(compOf(descItem, descValueNode, 'cc.UITransform')._anchorPoint.x, 1);
    assert.deepEqual(compOf(descItem, descValueNode, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 90, height: 48 });
});

test('角色属性总览弹窗按蓝湖版式：底板落在标题木牌下方，关闭钮位于右上角', () => {
    const prefab = prefabOf(PREFAB.overview);
    const popup = byName(prefab, 'Popup');
    assert.deepEqual(compOf(prefab, popup, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 651, height: 836 });
    const plate = byName(prefab, 'Plate');
    assert.deepEqual(compOf(prefab, plate, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 651, height: 780 });
    assert.deepEqual([plate._lpos.x, plate._lpos.y], [0, -56]);
    const close = byName(prefab, 'CloseBtn');
    assert.deepEqual([close._lpos.x, close._lpos.y], [579, -37]);
    assert.deepEqual(compOf(prefab, close, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 92, height: 91 });
    const icon = childOf(prefab, close, 'Icon')!;
    assert.deepEqual(compOf(prefab, icon, 'cc.UITransform')._contentSize,
        { __type__: 'cc.Size', width: 92, height: 91 });
    assert.equal(spriteUuid(prefab, icon), metaUuid(assetPath('image/common/ui/close/btn_close_red.png.meta')));
});

test('属性行渲染拆分名字和数值，复合特殊属性整行保留并取首个数值', () => {
    const { exports, unresolved } = loadTsModule<{ MilitiaAttrItem: new () => Obj }>(
        'assets/script/app/role/MilitiaAttrItem.ts',
        { modules: { cc: ccStub() } },
    );
    assert.deepEqual(unresolved, []);
    const item = new exports.MilitiaAttrItem();
    item.desc = { string: '' };
    item.value = { string: '' };
    item.render('角色暴击伤害+2%');
    assert.equal(item.desc.string, '角色暴击伤害');
    assert.equal(item.value.string, '+2%');
    item.render('角色攻击间隔-0.5s');
    assert.equal(item.desc.string, '角色攻击间隔');
    assert.equal(item.value.string, '-0.5s');
    item.render(ROLE_TEXTS.talentEmpty);
    assert.equal(item.desc.string, ROLE_TEXTS.talentEmpty);
    assert.equal(item.value.string, '');
    const descOnly = new exports.MilitiaAttrItem();
    descOnly.desc = { string: '' };
    descOnly.render('僵尸种族：攻击+3%，生命+3%');
    assert.equal(descOnly.desc.string, '僵尸种族：攻击+3%，生命+3%');
    const descWithValue = new exports.MilitiaAttrItem();
    descWithValue.desc = { string: '' };
    descWithValue.value = { string: '' };
    descWithValue.render('僵尸种族：攻击+3%，生命+3%');
    assert.equal(descWithValue.desc.string, '僵尸种族：攻击+3%，生命+3%');
    assert.equal(descWithValue.value.string, '+3%', '复合描述整行保留，右侧取首个数值');
    descWithValue.render('攻击+10；坦克职业生命+300');
    assert.equal(descWithValue.desc.string, '攻击+10；坦克职业生命+300');
    assert.equal(descWithValue.value.string, '+10');
    descWithValue.render('射手物理伤害提升+4%');
    assert.equal(descWithValue.desc.string, '射手物理伤害提升');
    assert.equal(descWithValue.value.string, '+4%');
});

test('天赋总览提交列表条数前已准备好行数据和空态提示', async () => {
    let overview: { attrs: string[]; descs: string[] } = { attrs: [], descs: [] };
    const { exports, unresolved } = loadTsModule<{ MilitiaTalentOverviewPage: new () => Obj }>(
        'assets/script/app/role/MilitiaTalentOverviewPage.ts',
        { modules: {
            cc: ccStub(),
            '/PopupBase': { PopupBase: class { isValid = true; popupOpenContext = { cancelled: false }; } },
            '/VScrollView': {},
            '/MilitiaAttrItem': {},
            '/MilitiaRepository': { militiaRepository: { loadTables: async () => {}, overview: () => overview } },
            '/PanelHeader': { PanelHeader: class {} },
            '/RoleTexts': { ROLE_TEXTS },
        } },
    );
    assert.deepEqual(unresolved, []);
    const createList = () => ({
        rows: [] as string[],
        renderItemFn: (_node: Obj, _index: number) => {},
        setTotalCount(count: number) {
            this.rows.length = 0;
            const node = { getComponent: () => ({ render: (text: string) => this.rows.push(text) }) };
            for (let index = 0; index < count; index++) this.renderItemFn(node, index);
        },
        scrollToTop() {},
    });
    const page = new exports.MilitiaTalentOverviewPage();
    page.attrList = createList();
    page.descList = createList();
    page.header = { bindClose() {} };
    page.onInit();

    await page.refresh();
    assert.deepEqual(page.attrList.rows, [ROLE_TEXTS.talentEmpty]);
    assert.deepEqual(page.descList.rows, []);

    overview = { attrs: ['属性'], descs: ['描述'] };
    await page.refresh();
    assert.deepEqual(page.attrList.rows, overview.attrs);
    assert.deepEqual(page.descList.rows, overview.descs);
});

// ── 货币条口径：格数 / 图标 / 加号是静态配置，不许被「没数据」带偏 ──────────

test('buildResBarSlots：格数、图标、加号只由 keys 决定，与 CmdRole 是否在位无关', () => {
    // 民兵天赋 resShowType=[10,7] ⇒ coin,gold 两格；老端货币格**没有**加号（只有体力格有）。
    const slots = buildResBarSlots(['coin', 'gold']);
    assert.equal(slots.length, 2);
    assert.deepEqual(slots.map((s) => s.iconArt), ['图标_钻石', '图标_铜币']);
    assert.deepEqual(slots.map((s) => s.showPlus), [false, false]);
    // 数据没到位时数值是 0，不是空串（留一片空白更难看出是"没数据"还是"渲染坏了"）
    assert.deepEqual(slots.map((s) => s.valueText), ['0', '0']);
    // 体力格仍然带加号
    assert.equal(buildResBarSlots(['end'])[0].showPlus, true);
});

test('ResBar：拿不到 CmdRole 时也必须按 resKeys 摆骨架（不能退回 prefab 的三格全亮 + 加号全在）', () => {
    const src = readFileSync('assets/script/app/common/ResBar.ts', 'utf8');
    assert.match(src, /buildResBarSlots\(config\.keys,\s*iconOf\)/,
        '无数据时必须用 buildResBarSlots(config.keys, iconOf) 兜底，而不是整条跳过渲染');
    assert.doesNotMatch(src, /if\s*\(!role\)\s*\{\s*console\.warn[^}]*return;/s,
        '不许回到「无数据就 return」——那样格数/加号会退回 prefab 默认值');
});

test('ResBar：三格以上的槽位必须整格隐藏（resKeys 不足 3 个时）', () => {
    const src = readFileSync('assets/script/app/common/ResBar.ts', 'utf8');
    assert.match(src, /this\.renderSlot\(this\.slot2,\s*slots\[2\]\s*\?\?\s*null/,
        '多出来的槽位要传 null ⇒ MainResBarSlot.render 会整格隐藏');
});

test('天赋节点按当前/已解锁/未解锁三态着色缩放，下一级可升级时显示绿箭头并保留效果气泡', () => {
    const theme = loadTsModule<{ ROLE_THEME_COLORS: Record<string, any> }>(
        'assets/script/app/role/RoleTheme.ts',
        { modules: { cc: ccStub() } },
    );
    const { exports, unresolved } = loadTsModule<{ MilitiaTalentItem: new () => Obj }>(
        'assets/script/app/role/MilitiaTalentItem.ts',
        {
            modules: {
                cc: ccStub(),
                '/RoleTheme': theme.exports,
                '/MilitiaTypes': { MilitiaTalentState: { Locked: 'locked', Unlocked: 'unlocked', Current: 'current' } },
            },
        },
    );
    assert.deepEqual(unresolved, []);

    const makeNode = () => ({ active: true });
    const makeLabel = () => ({ node: makeNode(), string: '' });
    const item = new exports.MilitiaTalentItem();
    let scaleX = 0;
    let scaleY = 0;
    item.frame = { color: null };
    item.icon = { spriteFrame: null, color: null };
    item.nodeIcon = { setScale(x: number, y: number) { scaleX = x; scaleY = y; } };
    item.upgradeArrow = makeNode();
    item.plate = makeNode();
    item.nameLabel = makeLabel();
    item.descLabel = makeLabel();
    const tint = (col: Obj) => [col.r, col.g, col.b];
    const colors = theme.exports.ROLE_THEME_COLORS;

    item.render(
        { state: 'current', level: 5, isNext: false, hasEffect: true, effectName: '攻击强化', effectDesc: '角色攻击 +10' },
        null, 1, false,
    );
    assert.deepEqual(tint(item.frame.color), tint(colors.talentNode.unlocked), '当前级保持原色底图');
    assert.deepEqual(tint(item.icon.color), tint(colors.talentNode.unlocked), '当前级显示白色图标');
    assert.equal(scaleX, 1.19);
    assert.equal(scaleY, 1.19);
    assert.equal(item.upgradeArrow.active, true);
    assert.equal(item.plate.active, true, '未选中时保留效果框');
    assert.equal(item.nameLabel.node.active, true);
    assert.equal(item.nameLabel.string, '攻击强化');
    assert.equal(item.descLabel.string, '角色攻击 +10');

    item.render(
        { state: 'unlocked', level: 4, isNext: false, hasEffect: true, effectName: '攻击强化', effectDesc: '角色攻击 +10' },
        null, 0, true,
    );
    assert.equal(scaleX, 1);
    assert.equal(scaleY, 1);
    assert.equal(item.upgradeArrow.active, false);
    assert.equal(item.plate.active, false, '选中行收起效果框交给详情面板');
    assert.equal(item.nameLabel.node.active, false);
    assert.equal(item.nameLabel.string, '攻击强化');

    item.render(
        { state: 'locked', level: 6, isNext: true, hasEffect: false, effectName: '', effectDesc: '' },
        null, 1, false,
    );
    assert.deepEqual(tint(item.frame.color), [128, 128, 128], '未解锁节点压暗底图');
    assert.deepEqual(tint(item.icon.color), [128, 128, 128], '未解锁节点压暗图标');
    assert.equal(scaleX, 1);
    assert.equal(scaleY, 1);
    assert.equal(item.upgradeArrow.active, true, '可升级的下一级显示绿色箭头');
    assert.equal(item.plate.active, false);
    assert.equal(item.nameLabel.node.active, false);
});

// ============================================================
// helper
// ============================================================

/** 取子节点（本文件里的普通节点，按 `_name`）。 */
function childOf(L: Obj[], parent: Obj, name: string): Obj | null {
    const hit = (parent._children ?? [])
        .map((c: Obj) => L[c.__id__])
        .find((n: Obj) => n._name === name);
    return hit ?? null;
}
