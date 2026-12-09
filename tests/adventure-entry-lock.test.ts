/**
 * 挑战页（底栏「挑战」+ 页内五张卡片）的功能解锁。
 *
 * 需求口径（2026-12-09）：「激活第 7 关解锁了体力领取功能，就要开放挑战入口，
 * 但挑战内其他还没满足解锁的功能依然压暗挂锁」。所以这里有**两条独立的路**：
 *
 *  · 底栏页签 `TabChallenge`（refId 5）走 `condition` ⇒ 未激活时压暗挂锁 + 点击弹提示；
 *  · 页内卡片 707~711 各自一行 ⇒ 体力领取同一条激活门槛，其余四张（还没实现）配 `close`。
 *
 * 钉住的四件事：表行真的在运行时那份数据里、判定行为对、prefab 真有锁图、接线没断。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    findOpenRowByUrl,
    formatStageLevelTip,
    resolveFeatureLock,
    type FeatureOpenRow,
    type LevelStageLookup,
} from '../assets/script/app/main/FeatureUnlock';
import {
    EMPTY_ENTRANCE_PLAYER_STATE,
    indexOpenRowsByRefId,
    type EntrancePlayerState,
} from '../assets/script/app/main/MainEntranceVisible';
import { ADVENTURE_CARD_FEATURE_URLS, FEATURE_URL } from '../assets/script/app/main/MainFeatureKeys';
import { MainTab, mainTabFeatureUrl, mainTabTarget } from '../assets/script/app/main/MainTabModel';
import { MAIN_PAGES_BUNDLE } from '../assets/script/core/asset/BundleCatalog';
import { assetUrl } from './helpers/asset-paths';

const SMALL_TABLE = 'assets/remoteRef/refSmallAll.json';
/** 第 1 章第 7 关的领地关卡 id（`levelInfo.levelId` = 10000 + 关序号）。 */
const STAGE_1_7_LEVEL_ID = 10007;

/**
 * 读运行时真正加载的那份 `open` 表。
 * ⚠️ 只认 `refSmallAll.json` 的 `open` 块 —— 同目录 `open.json` 是死文件，读它等于测旧数据。
 */
function readOpenRows(): FeatureOpenRow[] {
    const raw = JSON.parse(readFileSync(SMALL_TABLE, 'utf8')) as { open?: { k: string[]; v: unknown[][] } };
    const block = raw.open;
    if (!block) throw new Error('refSmallAll.json 里没有 open 块');
    return block.v.map((values) => {
        const row: Record<string, unknown> = {};
        block.k.forEach((key, index) => { row[key] = values[index]; });
        return row as unknown as FeatureOpenRow;
    });
}

const OPEN_ROWS: FeatureOpenRow[] = readOpenRows();
const OPEN_BY_REF = indexOpenRowsByRefId(OPEN_ROWS);

const stateWith = (patch: Partial<EntrancePlayerState>): EntrancePlayerState =>
    ({ ...EMPTY_ENTRANCE_PLAYER_STATE, hasRole: true, ...patch });

/** 一格都没解锁的新号。 */
const NEWBIE = stateWith({ roleLevel: 1 });
/** 第 1-7 关地块已经激活（花银币翻开就算，不需要通关）。 */
const ACTIVATED_1_7 = stateWith({ roleLevel: 10, isTerritoryLevelActivated: (id) => id === STAGE_1_7_LEVEL_ID });
/** 全通的老号，用来证明 `close` 跟进度无关。 */
const VETERAN = stateWith({ roleLevel: 99, isLevelPassed: () => true, isTerritoryLevelActivated: () => true });

const lockOf = (url: string, state: EntrancePlayerState) =>
    resolveFeatureLock(findOpenRowByUrl(OPEN_ROWS, url), OPEN_BY_REF, state);

test('★表：挑战页签与体力领取都挂在「激活第 1-7 关地块」上', () => {
    for (const url of [FEATURE_URL.Challenge, FEATURE_URL.Stamina]) {
        const row = findOpenRowByUrl(OPEN_ROWS, url);
        assert.ok(row, `open 表缺少 ${url} 行（运行时读 refSmallAll.json 的 open 块）`);
        assert.deepEqual(row.condition, [{
            type: 'territoryLevelActivated',
            param: { resId: STAGE_1_7_LEVEL_ID },
            tip: '激活地块 1-7 后解锁',
        }], `${url} 的解锁条件是「激活 1-7 地块」，不是通关`);
        // 底栏 / 卡片都是「先看得见、再解锁」⇒ 门槛必须放在 condition，放 visibleCondition 会整格消失。
        assert.deepEqual(row.visibleCondition ?? [], [], `${url} 不该用显示条件藏入口`);
    }
});

test('★判定：未激活压暗挂锁并有提示，激活后当场放开', () => {
    const before = lockOf(FEATURE_URL.Challenge, NEWBIE);
    assert.equal(before.locked, true);
    assert.equal(before.tip, '激活地块 1-7 后解锁');
    assert.equal(lockOf(FEATURE_URL.Challenge, ACTIVATED_1_7).locked, false);
    // 体力领取与页签同门槛：页签一出现，这张卡就是可用的。
    assert.equal(lockOf(FEATURE_URL.Stamina, NEWBIE).locked, true);
    assert.equal(lockOf(FEATURE_URL.Stamina, ACTIVATED_1_7).locked, false);
    // 「激活」不是「通关」：只通了主线第 7 关（`battleLevel`）不该放行这条门槛。
    const mainlineOnly = stateWith({ roleLevel: 10, isLevelPassed: () => true });
    assert.equal(lockOf(FEATURE_URL.Challenge, mainlineOnly).locked, true,
        'territoryLevelActivated 不能被 isLevelPassed 顶替（否则没翻格子也会解锁）');
});

/**
 * 提示文案原样保留：`formatStageLevelTip` 会把「第 N 关」改写成「第 C-S 关」，
 * 若文案写成「激活第1章第7关…」会被二次改写成「第1章第1-7关」。
 */
test('提示文案不会被「第 N 关 → 第 C-S 关」的改写规则咬到', () => {
    const lookup: LevelStageLookup = (level) => (level === 7 ? { chapter: 1, stage: 7 } : null);
    const tip = lockOf(FEATURE_URL.Challenge, NEWBIE).tip;
    assert.equal(formatStageLevelTip(tip, lookup), tip);
});

test('挑战页内还没实现的四张卡片：无论推到哪里都锁着，提示「暂未开放」', () => {
    const closed = [
        FEATURE_URL.DungeonEquip, FEATURE_URL.DungeonWall, FEATURE_URL.DungeonGold, FEATURE_URL.Ranked,
    ];
    for (const url of closed) {
        const lock = lockOf(url, VETERAN);
        assert.equal(lock.locked, true, `${url} 还没实现 ⇒ 必须锁着（表里配 close）`);
        assert.equal(lock.tip, '暂未开放');
    }
});

test('★卡片下标 → open 表 url 的顺序与 prefab 一致（点哪张判哪张）', () => {
    assert.equal(ADVENTURE_CARD_FEATURE_URLS.length, 5);
    const records = JSON.parse(readFileSync(assetUrl('ui/adventure/AdventurePage.prefab'), 'utf8')) as Array<
        Record<string, any>>;
    const cards = records.find((record) => record.__type__ === 'cc.Node' && record._name === 'Cards');
    const titles = (cards._children as { __id__: number }[]).map((ref) => {
        const card = records[ref.__id__];
        const title = (card._children as { __id__: number }[])
            .map((child) => records[child.__id__])
            .find((child) => child._name === 'Title');
        return (title._components as { __id__: number }[])
            .map((comp) => records[comp.__id__])
            .find((comp) => comp.__type__ === 'cc.Label')._string as string;
    });
    assert.deepEqual(titles, ['装备副本', '城墙副本', '金矿副本', '排位赛', '体力领取']);
    assert.deepEqual(
        ADVENTURE_CARD_FEATURE_URLS.map((url) => findOpenRowByUrl(OPEN_ROWS, url)?.name),
        titles,
        'ADVENTURE_CARD_FEATURE_URLS 的顺序必须与 prefab 卡片顺序一致',
    );
});

test('★prefab：五张卡片各有居中的锁图，默认隐藏', () => {
    const records = JSON.parse(readFileSync(assetUrl('ui/adventure/AdventurePage.prefab'), 'utf8')) as Array<
        Record<string, any>>;
    const cards = records.find((record) => record.__type__ === 'cc.Node' && record._name === 'Cards');
    for (const ref of cards._children as { __id__: number }[]) {
        const card = records[ref.__id__];
        const children = (card._children as { __id__: number }[]).map((child) => child.__id__);
        const lockIndex = children.findIndex((id) => records[id]._name === 'LockIcon');
        assert.ok(lockIndex >= 0, `卡片 ${card._name} 缺 LockIcon（压暗了却看不到锁）`);
        assert.equal(lockIndex, children.length - 1,
            '锁图必须排在最后（否则被底图 / 奖励图标盖住）');
        const lock = records[children[lockIndex]];
        assert.equal(lock._active, false, '锁图默认隐藏，由 AdventurePage.applyFeatureLocks 打开');
        const transform = (lock._components as { __id__: number }[])
            .map((comp) => records[comp.__id__])
            .find((comp) => comp.__type__ === 'cc.UITransform');
        assert.deepEqual(
            [transform._contentSize.width, transform._contentSize.height, lock._lpos.x, lock._lpos.y],
            [56, 70, 0, 0],
            '锁图 56×70 居中（Title / Rewards 都在右半侧，中间是空的）',
        );
    }
});

/** 接线守卫：锁态从表到界面只在一条链上，任何一环掉了都不会报错，只会「点了没反应」。 */
test('★接线：底栏读表 → 卡片压暗 → 点击弹解锁条件', () => {
    const strip = (path: string) => readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');

    const tabModel = strip('assets/script/app/main/MainTabModel.ts');
    assert.match(tabModel, /\[MainTab\.Challenge\]: FEATURE_URL\.Challenge/,
        '挑战页签必须挂到 open 表的 TabChallenge 行');
    const tabsComposition = strip('assets/script/app/bootstrap/main/MainTabsComposition.ts');
    assert.match(tabsComposition, /LOCKABLE_TABS[\s\S]*?MainTab\.Challenge/,
        '挑战页签要进 LOCKABLE_TABS，否则表判了锁也没人渲染');

    const page = strip('assets/script/app/adventure/view/AdventurePage.ts');
    assert.match(page, /COMMON_THEME_COLORS\.tabDisabledTint/, '压暗色复用底栏那一份，不另调一个灰');
    assert.match(page, /applyFeatureLocks\(/, '页面必须收锁态（组合层判，页面只落视觉）');
    assert.match(page, /getChildByName\(ADVENTURE_LOCK_NODE_NAME\)/, '锁图按节点名取，与角色页导航同一手法');
    assert.doesNotMatch(page, /interactable = false/, '锁格也要能点（点了弹解锁条件）');

    const composition = strip('assets/script/app/bootstrap/main/MainPageComposition.ts');
    assert.match(composition, /this\.mountAdventure\(adventure\)/);
    assert.match(composition, /ADVENTURE_CARD_FEATURE_URLS/,
        '五张卡片要按同一张映射表判锁，不能各写一遍 url');
    assert.match(composition, /FW\.showTip\(lock\.tip \|\| FEATURE_LOCKED_TIP\)/,
        '锁格点击必须弹表里的解锁提示，而不是「暂未开放」');
});

/** 「激活」这一列以前没人实现过：`featurePlayerState()` 必须真的喂上，否则条件永远不过。 */
test('★接线：featurePlayerState 提供 isTerritoryLevelActivated（读领地存档）', () => {
    const source = readFileSync('assets/script/app/main/MainFeatureAccess.ts', 'utf8');
    assert.match(source, /loadActivatedLevels\(\)/, '激活口径来自 TerritorySaveStore.loadActivatedLevels');
    assert.match(source, /isTerritoryLevelActivated: \(levelId: number\) => archive\.activated\.has\(levelId\)/,
        '缺这条 ⇒ territoryLevelActivated 条件恒不过（挑战 / 体力永远锁着）');
});

test('底栏路由：表放开后挑战页签落到冒险页，静态名单不再单方面判锁', () => {
    assert.equal(mainTabFeatureUrl(MainTab.Challenge), FEATURE_URL.Challenge);
    assert.deepEqual(mainTabTarget(MainTab.Challenge, new Set([MainTab.Challenge])),
        { kind: 'page', path: 'ui/adventure/AdventurePage', bundle: MAIN_PAGES_BUNDLE });
});

// ============================================================
// 行为：压暗 / 挂锁 / 还原（拿一棵假节点树直接跑组件，不依赖引擎）
// ============================================================

const WHITE = { r: 255, g: 255, b: 255, a: 255 };
/** 与 `COMMON_THEME_COLORS.tabDisabledTint` 同一个值。 */
const LOCKED = { r: 140, g: 140, b: 140, a: 255 };

class FakeColor {
    constructor(public r: number, public g: number, public b: number, public a: number) {}
    clone(): FakeColor { return new FakeColor(this.r, this.g, this.b, this.a); }
}

/** 只比数值：`FakeColor` 来自 vm 里的另一份类，`deepEqual` 会连原型一起比。 */
const rgba = (color: FakeColor): number[] => [color.r, color.g, color.b, color.a];
const WHITE_RGBA = [WHITE.r, WHITE.g, WHITE.b, WHITE.a];
const LOCKED_RGBA = [LOCKED.r, LOCKED.g, LOCKED.b, LOCKED.a];
class FakeComponent {
    constructor(public node: FakeNode) {}
}
class FakeSprite extends FakeComponent {
    constructor(node: FakeNode) { super(node); this.color = new FakeColor(WHITE.r, WHITE.g, WHITE.b, WHITE.a); }
    color: FakeColor;
}
class FakeLabel extends FakeComponent {
    constructor(node: FakeNode) { super(node); this.color = new FakeColor(200, 180, 120, 255); }
    color: FakeColor;
}
class FakeNode {
    private components: FakeComponent[] = [];
    children: FakeNode[] = [];
    parent: FakeNode | null = null;
    active = true;
    isValid = true;
    constructor(public name: string) {}
    add<T extends FakeComponent>(component: T): T {
        component.node = this;
        this.components.push(component);
        return component;
    }
    child(name: string): FakeNode {
        const node = new FakeNode(name);
        node.parent = this;
        this.children.push(node);
        return node;
    }
    getChildByName(name: string): FakeNode | null {
        return this.children.find((child) => child.name === name) ?? null;
    }
    getComponentsInChildren<T>(type: new (...args: never[]) => T): T[] {
        const out: T[] = [];
        const walk = (node: FakeNode) => {
            for (const component of node.components) if (component instanceof type) out.push(component as T);
            for (const child of node.children) walk(child);
        };
        walk(this);
        return out;
    }
}

/** 一张卡：底图 Sprite + Title Label + 锁图 Sprite（顺序同 prefab）。 */
function buildCard(name: string): { node: FakeNode; bg: FakeSprite; title: FakeLabel; lock: FakeNode; lockSprite: FakeSprite } {
    const node = new FakeNode(name);
    const bg = node.add(new FakeSprite(node));
    const titleNode = node.child('Title');
    const title = titleNode.add(new FakeLabel(titleNode));
    const lock = node.child('LockIcon');
    const lockSprite = lock.add(new FakeSprite(lock));
    lock.active = false;
    return { node, bg, title, lock, lockSprite };
}

/** 把 AdventurePage 拉起来：只桩掉模块依赖与 cc 走不到的那部分。 */
function loadAdventurePage(): {
    page: any;
} {
    const exports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/adventure/view/AdventurePage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, {
        exports,
        console,
        require: (name: string) => {
            if (name === 'cc') {
                return {
                    _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
                    Button: { EventType: { CLICK: 'click' } },
                    Color: FakeColor,
                    Component: class { },
                    Label: FakeLabel,
                    Node: FakeNode,
                    Sprite: FakeSprite,
                };
            }
            if (name.endsWith('/CommonTheme')) {
                return { COMMON_THEME_COLORS: { tabDisabledTint: LOCKED, white: WHITE } };
            }
            if (name.endsWith('/EventMgr')) return { EventMgr: { instance: { emit() {} } } };
            return {};
        },
    });
    const Page = exports.AdventurePage as new () => any;
    return { page: new Page() };
}

test('★行为：锁着的卡片整块压暗 + 亮锁，解锁后还原原色、收锁', () => {
    const { page } = loadAdventurePage();
    const cards = ['装备副本', '城墙副本', '金矿副本', '排位赛', '体力领取'].map(buildCard);
    page.cards = cards.map((card) => ({ node: card.node }));

    page.applyFeatureLocks(new Map([
        [0, { locked: true, tip: '暂未开放' }],
        [4, { locked: false, tip: '' }],
    ]));

    assert.deepEqual(rgba(cards[0].bg.color), LOCKED_RGBA, '底图压暗');
    assert.deepEqual(rgba(cards[0].title.color), LOCKED_RGBA, '标题压暗');
    assert.equal(cards[0].lock.active, true, '锁着的卡片必须亮锁');
    assert.deepEqual(rgba(cards[0].lockSprite.color), WHITE_RGBA, '锁图自己不压暗（压成灰就看不出「有锁」）');

    assert.deepEqual(rgba(cards[4].bg.color), WHITE_RGBA, '解锁的卡片保持原色');
    assert.deepEqual(rgba(cards[4].title.color), [200, 180, 120, 255], '标题还原到 prefab 原色');
    assert.equal(cards[4].lock.active, false, '解锁后收锁');

    // 表里没有的下标 = 不锁（与 `resolveFeatureLock` 的「缺行不锁」同口径）。
    assert.deepEqual(rgba(cards[1].bg.color), WHITE_RGBA);
    assert.equal(cards[1].lock.active, false);
});

test('★行为：同一份锁态重刷是幂等的（反复读表不会把「原色」记成灰）', () => {
    const { page } = loadAdventurePage();
    const card = buildCard('体力领取');
    page.cards = [{ node: card.node }];
    const locked = new Map([[0, { locked: true, tip: 'x' }]]);
    page.applyFeatureLocks(locked);
    page.applyFeatureLocks(locked);
    assert.deepEqual(rgba(card.bg.color), LOCKED_RGBA);
    page.applyFeatureLocks(new Map([[0, { locked: false, tip: '' }]]));
    assert.deepEqual(rgba(card.bg.color), WHITE_RGBA, '第二次抓基准色会把灰当成原色 ⇒ 解锁后仍然灰着');
    assert.equal(card.lock.active, false);
});
