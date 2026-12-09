import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildResBarSlots } from '../assets/script/app/main/MainResBarTypes';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';
import { assetPath } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

type Obj = Record<string, any>;

const PREFAB = {
    page: assetPath('ui/Role/TabMilitiaTalent.prefab'),
    item: assetPath('ui/Role/MilitiaTalentItem.prefab'),
    overview: assetPath('ui/Role/MilitiaTalentOverview.prefab'),
    resBar: assetPath('ui/common/ResBar.prefab'),
    card: assetPath('ui/card/CardUpgrade.prefab'),
} as const;

/** 美术真源：`.png.meta` 的 uuid（`spriteFrame` 子资源 = `<uuid>@f9941`）。 */
const ART = {
    white: assetPath('image/common/white.png.meta'),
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

test('ResBar.prefab：三格几何、layer 与 @property 绑定逐条对上老端 127/273/420', () => {
    const L = prefabOf(PREFAB.resBar);
    const root = L.find((o) => o && o.__type__ === 'cc.Node' && o._parent === null)!;

    // 整条 552×106（老端 `组件_资源栏` 的 `mid` group）
    const rt = compOf(L, root, 'cc.UITransform');
    assert.deepEqual(rt._contentSize, { __type__: 'cc.Size', width: 552, height: 106 });

    // 三格 left = 127 / 273 / 420（相对整条左边 ⇒ 中心 = left + 66）
    const expect = [
        { name: 'Res0', left: 127 },
        { name: 'Res1', left: 273 },
        { name: 'Res2', left: 420 },
    ];
    for (const e of expect) {
        const cell = byName(L, e.name);
        const t = compOf(L, cell, 'cc.UITransform');
        assert.deepEqual(t._contentSize, { __type__: 'cc.Size', width: 132, height: 40 }, `${e.name} 尺寸`);
        assert.equal(t._anchorPoint.x, 0.5);
        assert.equal(t._anchorPoint.y, 0.5);
        // 中心相对整条中心 = left + 66 - 276
        assert.equal(cell._lpos.x, e.left + 66 - 276, `${e.name} 水平位置`);
        assert.equal(cell._lpos.y, 25, `${e.name} 垂直位置`);
        // 每格内部：底图 / 图标 / 数值 / 加号
        assert.deepEqual(childNames(L, cell), ['Bg', 'Icon', 'Value', 'Plus']);
        const icon = byName(L, 'Icon') === undefined ? undefined : undefined;
        const slot = compOf(L, cell, '429383dc/9E+YZ980tIjNI1');
        assert.ok(L[slot.icon.__id__].__type__ === 'cc.Sprite', `${e.name}.icon 必须是 cc.Sprite 组件`);
        assert.ok(L[slot.valueLabel.__id__].__type__ === 'cc.Label', `${e.name}.valueLabel 必须是 cc.Label 组件`);
        assert.equal(L[slot.plus.__id__]._name, 'Plus', `${e.name}.plus 指向 Plus 节点`);
        assert.equal(icon, undefined); // 占位：保持上面的断言分组清晰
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

test('天赋页全屏展示天赋树，底部与卡牌详情共用导航图和按钮尺寸', () => {
    const page = prefabOf(PREFAB.page);
    const card = prefabOf(PREFAB.card);
    assert.deepEqual(childNames(page, byName(page, 'TabMilitiaTalent')), ['Bg', 'List', 'MenuBar']);
    const list = byName(page, 'List');
    assert.deepEqual(childNames(page, list), ['Water', 'WaterPatternClip', 'Content', 'TalentDetail']);
    const bounds = compOf(page, list, 'cc.Widget');
    assert.equal(bounds._alignFlags, 45);
    assert.equal(bounds._top, 0);
    const cardBar = byName(card, 'TitleBar');
    assert.equal(bounds._bottom, compOf(card, cardBar, 'cc.UITransform')._contentSize.height);

    for (const [target, reference] of [['Plate', 'TitleBar'], ['BtnBack', 'CloseBtn'], ['LevelTab', 'LevelTab']]) {
        const dest = target === 'Plate' ? childOf(page, byName(page, 'MenuBar'), target)! : byName(page, target);
        const source = reference === 'CloseBtn' ? childOf(card, cardBar, reference)! : byName(card, reference);
        assert.equal(spriteUuid(page, dest), spriteUuid(card, source), target);
        assert.deepEqual(compOf(page, dest, 'cc.UITransform')._contentSize,
            compOf(card, source, 'cc.UITransform')._contentSize, target);
    }
    const emblem = byName(page, 'LevelEmblem');
    assert.equal(spriteUuid(page, emblem), metaUuid(assetPath('image/main/tabbar/tab_talent_on.png.meta')));
    assert.deepEqual(compOf(page, emblem, 'cc.UITransform')._contentSize, { __type__: 'cc.Size', width: 52, height: 52 });
    assert.equal(emblem._lpos.y, 17);
    assert.equal(compOf(page, byName(page, 'LevelTabLabel'), 'cc.Label')._string, '天赋');
    const component = page.find(entry => entry?.levelButton && entry.water)!;
    assert.equal(page[component.levelButton.__id__], compOf(page, byName(page, 'LevelTab'), 'cc.Button'));
    assert.equal(page[component.water.__id__], compOf(page, byName(page, 'Water'), 'cc.Graphics'));
    assert.equal(page[component.backButton.__id__], compOf(page, byName(page, 'BtnBack'), 'cc.Button'));
    const clip = byName(page, 'WaterPatternClip');
    const pattern = childOf(page, clip, 'WaterGearPattern')!;
    assert.equal(compOf(page, clip, 'cc.Mask')._type, 0);
    assert.equal(page[component.waterPatternClip.__id__], compOf(page, clip, 'cc.UITransform'));
    const patternSprite = compOf(page, pattern, 'cc.Sprite');
    assert.equal(page[component.waterPattern.__id__], patternSprite);
    assert.equal(patternSprite._type, 2);
    assert.equal(spriteUuid(page, pattern), metaUuid(assetPath('image/militia/talent-water-gears.png.meta')));
});

test('天赋行绑定扁平轨道、分支节点和状态部件', () => {
    const item = prefabOf(PREFAB.item);
    for (const name of ['BarBg', 'BarFg', 'RailInner', 'UpperRail', 'BranchLink', 'BranchRailInner']) {
        assert.equal(spriteUuid(item, byName(item, name)), metaUuid(ART.white));
        assert.equal(compOf(item, byName(item, name), 'cc.Sprite')._type, 0);
    }
    const view = item.find(entry => entry?.barForeground && entry.branchFrame)!;
    for (const [field, name] of [
        ['barForeground', 'BarFg'], ['branch', 'Branch'], ['mainHighlight', 'Glow'], ['branchHighlight', 'BranchHighlight'], ['lock', 'Lock'],
    ]) {
        assert.equal(item[view[field].__id__], byName(item, name));
    }
    assert.equal(item[view.levelLabel.__id__], compOf(item, byName(item, 'LevelLabel'), 'cc.Label'));
});

test('升级后水位从旧行抬升，到达新行才提交解锁显示，滚动时跟随等级行', () => {
    let time = 1000;
    const fills: number[] = [];
    const renders: number[] = [];
    const { exports, unresolved } = loadTsModule<{ MilitiaTalentPage: new () => Obj }>(
        'assets/script/app/role/MilitiaTalentPage.ts',
        {
            globals: { performance: { now: () => time } },
            modules: {
                cc: ccStub(),
                '/PopupBase': { PopupBase: class {} },
                '/VScrollView': {}, '/FW': {}, '/RefUtil': {}, '/ItemDetailArtLoader': {},
                '/RoleArtLoader': {}, '/MilitiaRepository': {}, '/MilitiaTalentOverviewPage': {},
                '/RoleTexts': {}, '/MilitiaTalentItem': {}, '/MilitiaTalentCostItem': {},
                '/MilitiaTypes': {}, '/TableNames': {}, '/RequestGuard': {},
            },
        },
    );
    assert.deepEqual(unresolved, []);
    const page = new exports.MilitiaTalentPage();
    page.viewport = { width: 720, height: 1000 };
    page.list = {
        headerSpacing: 0, itemHeight: 172, spacing: 0, content: { position: { y: 0 } },
        refreshList: (count: number) => renders.push(count),
    };
    page.water = {
        clear: () => fills.length = 0,
        rect: (_x: number, _y: number, _w: number, height: number) => fills.push(height),
        fill() {}, ellipse() {},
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
            x: 0,
            y: 0,
            setPosition(x: number, y: number) {
                this.x = x;
                this.y = y;
            },
        },
    });
    const clip = transform();
    const pattern = transform();
    page.waterPatternClip = clip;
    page.patternTransform = pattern;
    page.patternTileWidth = 320;
    page.patternTileHeight = 240;
    page.waterPatternStartedAt = time;
    page.waterStartedAt = time;
    page.waterFromIndex = 2;
    page.currentIndex = 1;
    page.pendingSnapshot = { cells: [1, 2, 3], redDot: 0 };

    page.renderWaterAndDetail();
    const previousHeight = fills[0];
    assert.equal(clip.node.active, true);
    assert.ok(clip.height < previousHeight && clip.height > previousHeight - 10);
    const initialX = pattern.node.x;
    const initialY = clip.node.y + pattern.node.y;
    time += 225;
    page.renderWaterAndDetail();
    const halfwayHeight = fills[0];
    assert.ok(halfwayHeight > previousHeight);
    assert.deepEqual(renders, []);
    assert.ok(pattern.node.x > initialX);
    assert.ok(clip.node.y + pattern.node.y > initialY);

    time += 225;
    page.renderWaterAndDetail();
    const settledHeight = fills[0];
    assert.ok(settledHeight > halfwayHeight);
    assert.deepEqual(renders, [3]);

    page.list.content.position.y = 30;
    const patternY = clip.node.y + pattern.node.y;
    page.renderWaterAndDetail();
    assert.equal(fills[0], settledHeight + 30);
    assert.equal(clip.node.y + pattern.node.y, patternY);
    assert.deepEqual(renders, [3]);

    page.list.content.position.y = -1000;
    page.renderWaterAndDetail();
    assert.equal(clip.node.active, false);
});

test('天赋总览直接绑定虚拟列表和关闭按钮组件', () => {
    const prefab = prefabOf(PREFAB.overview);
    const page = prefab.find(entry => entry?.attrList && entry.descList);
    assert.ok(page, '缺少天赋总览脚本');
    for (const [field, name, type] of [
        ['attrList', 'AttrList', '544earF5qRLB4JTuTnSr11+'],
        ['descList', 'List', '544earF5qRLB4JTuTnSr11+'],
        ['closeButton', 'CloseBtn', 'cc.Button'],
    ]) {
        assert.equal(prefab[page[field].__id__], compOf(prefab, byName(prefab, name), type));
    }
});

test('天赋详情通过 Prefab 绑定显示节点和两行消耗组件', () => {
    const prefab = prefabOf(PREFAB.page);
    const page = prefab.find(entry => entry?.goldCost && entry.itemCost);
    assert.ok(page, '缺少天赋详情绑定');
    const detail = byName(prefab, 'TalentDetail');
    assert.equal(prefab[page.detailCard.__id__], detail);
    assert.deepEqual(childNames(prefab, detail), ['Plate', 'CloseBtn', 'SkillName', 'NodeIcon', 'SkillDesc', 'Cost1', 'Cost2', 'BtnActivate']);
    assert.equal(prefab[page.detailSurface.__id__], compOf(prefab, childOf(prefab, detail, 'Plate')!, 'cc.Graphics'));
    for (const [field, name, type] of [
        ['skillName', 'SkillName', 'cc.Label'],
        ['skillDesc', 'SkillDesc', 'cc.Label'],
        ['infoCloseButton', 'CloseBtn', 'cc.Button'],
    ]) {
        assert.equal(prefab[page[field].__id__], compOf(prefab, byName(prefab, name), type));
    }
    const iconBox = byName(prefab, 'NodeIcon');
    const detailIcon = iconBox._children.map((ref: Obj) => prefab[ref.__id__]).find((node: Obj) => node._name === 'Icon');
    assert.equal(prefab[page.skillIcon.__id__], compOf(prefab, detailIcon, 'cc.Sprite'));

    for (const [field, name] of [['goldCost', 'Cost1'], ['itemCost', 'Cost2']]) {
        const row = prefab[page[field].__id__];
        const node = byName(prefab, name);
        assert.equal(prefab[row.node.__id__], node);
        for (const [property, childName, type] of [
            ['icon', 'CostIcon', 'cc.Sprite'],
            ['ownedLabel', 'HasText', 'cc.Label'],
            ['needLabel', 'NeedText', 'cc.Label'],
        ]) {
            const child = node._children.map((ref: Obj) => prefab[ref.__id__]).find((entry: Obj) => entry._name === childName);
            assert.equal(prefab[row[property].__id__], compOf(prefab, child, type));
        }
    }
});

test('天赋详情消耗数字：纸底上不加描边，配色跟着「够不够」走', () => {
    // 旧配置（85,53,32 + 2px 近黑描边 24,22,20）在米色纸上会把 19px 的数字糊成黑块。
    const prefab = prefabOf(PREFAB.page);
    for (const costName of ['Cost1', 'Cost2']) {
        const cost = byName(prefab, costName);
        for (const childName of ['HasText', 'NeedText']) {
            const label = compOf(prefab, childOf(prefab, cost, childName)!, 'cc.Label');
            assert.equal(label._enableOutline, false, `${costName}/${childName} 不许开描边`);
            assert.equal(label._isBold, true, `${costName}/${childName} 在纸底上要加粗`);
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
    item.icon = { spriteFrame: null };
    item.ownedLabel = { string: '', color: null };
    item.needLabel = { string: '', color: null };
    const rgb = (label: Obj) => [label.color.r, label.color.g, label.color.b];

    item.render(null, 4700, 50, true);
    assert.equal(item.ownedLabel.string, '4700');
    assert.equal(item.needLabel.string, '/50');
    const ink = theme.exports.ROLE_THEME_COLORS.equipInk;
    assert.deepEqual(rgb(item.ownedLabel), [ink.r, ink.g, ink.b], '够：墨色');
    assert.deepEqual(rgb(item.needLabel), [ink.r, ink.g, ink.b], '够：两段同色');

    item.render(null, 0, 10, false);
    const lack = theme.exports.ROLE_THEME_COLORS.costLack;
    assert.deepEqual(rgb(item.ownedLabel), [lack.r, lack.g, lack.b], '不够：警示红');
    assert.deepEqual(rgb(item.needLabel), [lack.r, lack.g, lack.b], '不够：两段同色');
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
    page.closeButton = { node: { on() {} } };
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
    assert.deepEqual(slots.map((s) => s.iconArt), ['图标_幻灵玉', '图标_铜币']);
    assert.deepEqual(slots.map((s) => s.showPlus), [false, false]);
    // 数据没到位时数值是 0，不是空串（留一片空白更难看出是"没数据"还是"渲染坏了"）
    assert.deepEqual(slots.map((s) => s.valueText), ['0', '0']);
    // 体力格仍然带加号
    assert.equal(buildResBarSlots(['end'])[0].showPlus, true);
});

test('ResBar：拿不到 CmdRole 时也必须按 resKeys 摆骨架（不能退回 prefab 的三格全亮 + 加号全在）', () => {
    // 2026-09-29：预览页没登录 ⇒ CmdRole 0 行 ⇒ buildResBarView 返回 null。
    // 原实现此时直接 return、整条不渲染 ⇒ 天赋页顶部凭空多一格带加号的空货币格，
    // 而且一句错都不报（端到端探针才逮到）。
    const src = readFileSync('assets/script/app/common/ResBar.ts', 'utf8');
    assert.match(src, /view\?\.slots\s*\?\?\s*buildResBarSlots\(keys[,)]/,
        '无数据时必须用 buildResBarSlots(keys[, iconOf]) 兜底，而不是整条跳过渲染');
    assert.doesNotMatch(src, /if\s*\(!view\)\s*\{\s*console\.warn[^}]*return;/s,
        '不许回到「无数据就 return」——那样格数/加号会退回 prefab 默认值');
});

test('ResBar：三格以上的槽位必须整格隐藏（resKeys 不足 3 个时）', () => {
    const src = readFileSync('assets/script/app/common/ResBar.ts', 'utf8');
    assert.match(src, /slot\.render\(slots\[i\]\s*\?\?\s*null\)/,
        '多出来的槽位要传 null ⇒ MainResBarSlot.render 会整格隐藏');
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
