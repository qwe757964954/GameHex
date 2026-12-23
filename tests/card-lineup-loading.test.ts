import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { CardUnitPreviewAssets } from '../assets/script/app/card/CardUnitPreviewAssets';
import { deployableLineupCards, resolveCardDisplayLevel } from '../assets/script/app/card/CardLineupTypes';
import { ZCCardType } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { CardLineupIntent, CardLineupUiEvent } from '../assets/script/app/card/CardLineupEvents';
import { formatCritDamageGain } from '../assets/script/app/card/CardDetailCritDamage';
import { formatPowerText } from '../assets/script/app/card/CardLineupPower';
import { CARD_LINEUP_TEXTS } from '../assets/script/app/card/CardLineupTexts';
import * as idleFloat from '../assets/script/framework/ui/IdleFloat';
import { cardArtConfig } from './helpers/card-art-config';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import * as cardTypes from '../assets/script/app/card/CardLineupTypes';

function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

const settle = () => new Promise<void>(done => setImmediate(done));
type Card = { id: string; unitId: string; unitPrefabPath: string; type: number; rarity: string };
const card = (id: string): Card => ({ id, unitId: id, unitPrefabPath: `skel/${id}`, type: ZCCardType.Barracks, rarity: 1 });

function boardFixture(loadBoardCard: (card: Card) => Promise<unknown>, loadTallyFrames = async (_item: object): Promise<unknown> => null) {
    const writes: string[] = [];
    const counts: number[] = [];
    const icons: unknown[] = [];
    const slot = { getComponent: () => ({
        render(item: Card, frames: { hero: string | null }) {
            writes.push(`${item.id}:${frames.hero}`);
        },
    }) };
    const list = {
        node: { isValid: true },
        visible: -1,
        renderItemFn(_node: typeof slot, _index: number) {},
        setTotalCount(count: number) {
            counts.push(count);
        },
        getItemByIndex(index: number) {
            return this.visible === index ? slot : null;
        },
        refreshIndex(index: number) {
            if (this.getItemByIndex(index)) this.renderItemFn(slot, index);
        },
    };
    interface Board {
        onInit(): void;
        onClose(): void;
        render(data: object): Promise<void>;
    }
    const { exports } = loadTsModule<{ LineupBoardPage: new () => Board }>('assets/script/app/card/LineupBoardPage.ts', {
        modules: {
            cc: ccStub(),
            '/PopupBase': { PopupBase: class {
                node = { isValid: true };
                isPopupOpen = true;
                resourceScope = { disposed: false };
            } },
            '/CardArtProvider': { cardArtProvider: { loadBoardCard, loadTallyFrames } },
            '/CardLineupTypes': cardTypes,
            '/CardLineupTexts': { CARD_LINEUP_TEXTS },
            '/CardUnitPreviewAssets': { CardUnitPreviewAssets },
        },
    });
    const button = { node: { on() {} } };
    const page = Object.assign(new exports.LineupBoardPage(), {
        titleLabel: {}, qualityLabel: {}, resetLabel: {}, deployAllLabel: {}, saveLabel: {},
        resetButton: button, deployAllButton: button, saveButton: button, closeButton: button,
        qualityBonusButton: button, qualityBonusIconButton: button,
        arenaArea: { getComponentsInChildren: () => [] },
        presetBar: { children: [] },
        classBar: { getComponentsInChildren: () => cardArtConfig.lineup.classes.map(() => ({
            render(_tally: unknown, frame: unknown) {
                icons.push(frame);
            },
        })) },
        poolList: list,
    });
    page.onInit();
    const render = (pool: Card[]) => page.render({
        pool, art: cardArtConfig, cards: [], deployedIds: new Set(), heroLevels: new Map(), heroLevelCaps: new Map(),
    });
    return { page, render, list, writes, counts, icons };
}

test('布阵职业图标并行按 kind/key 加载，旧版晚到不覆盖新统计或卡池', async () => {
    const slow = deferred<string>();
    const keys: object[] = [];
    const { render, counts, icons } = boardFixture(async () => slow.promise, async item => {
        keys.push({ ...item });
        return keys.length === 1 ? slow.promise : keys.length;
    });
    const first = render([card('old')]);
    const classes = cardArtConfig.lineup.classes;
    assert.deepEqual(keys, classes.map(meta => ({ kind: cardTypes.ZCCardTallyKind.Class, key: meta.id })));
    await render([]);
    slow.resolve('old');
    await first;
    assert.deepEqual(counts, [0]);
    assert.deepEqual(icons, classes.map((_, i) => classes.length + i + 1));
});

test('布阵补图返回时刷新当前可见卡，重复渲染复用已加载的图片', async () => {
    const late = deferred<object>();
    const { render, list, writes } = boardFixture(async item => item.id === '15' ? late.promise : {});
    const pool = Array.from({ length: 16 }, (_, i) => card(String(i)));
    await render(pool);
    list.visible = 15;
    list.refreshIndex(15);
    late.resolve({ hero: 'ready' });
    await settle();
    await render(pool);
    assert.deepEqual(writes, ['15:null', '15:ready', '15:ready']);
});

test('布阵预热和可见卡片共享补图，滚动复用及关闭后不向旧节点写图', async () => {
    const pending = [deferred<object>(), deferred<object>()];
    const calls: string[] = [];
    const { page, render, list, writes } = boardFixture(async item => {
        calls.push(item.id);
        return pending[Number(item.id) - 15]?.promise ?? { hero: item.id };
    });
    const pool = Array.from({ length: 17 }, (_, i) => card(String(i)));
    await render(pool);
    list.visible = 15;
    list.refreshIndex(15);
    await render(pool);
    assert.equal(calls.filter(id => id === '15').length, 1);
    list.visible = 16;
    list.refreshIndex(16);
    pending[0].resolve({ hero: '15' });
    await settle();
    assert.deepEqual(writes, ['15:null', '15:null', '16:null']);
    page.onClose();
    pending[1].resolve({ hero: '16' });
    await settle();
    assert.equal(writes.length, 3);
});

/**
 * 升级箭头节点替身：抖动的唯一通道就是节点 `position.y`，所以要能读能写。
 * 初始值抄 prefab 真实位置（`UpgradeArrow` 在 (67.5, −88)）。
 */
function arrowStub() {
    const node: Record<string, any> = {
        active: false,
        position: { x: 67.5, y: -88, z: 0 },
        setPosition(x: number, y: number, z: number) { node.position = { x, y, z }; },
    };
    return node;
}

/**
 * 把真实 `CardLineupCard` 源码跑起来：只替换 `cc` 的基类/装饰器/`Color` 与文本常量。
 *
 * 条目是纯视图，`@property` 上的组件在测试里用可写对象顶替（`face.color` 等），
 * 这样「未解锁压暗 + 挂锁」这种状态逻辑能直接验行为，不必起引擎。
 * 箭头浮动的曲线走 `framework/ui/IdleFloat` 的真模块 —— 位移量要跟生产同一份时间轴。
 */
function anchorStub() {
    return {
        key: '',
        setFocus(key: string) { this.key = key; return this; },
    };
}

function loadCardViewClass(): new () => Record<string, any> {
    const moduleExports: Record<string, unknown> = {};
    class Component { isValid = true; }
    class Color {
        constructor(public r: number, public g: number, public b: number, public a: number) {}
    }
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/card/CardLineupCard.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, {
        exports: moduleExports,
        require: (id: string) => id === 'cc'
            ? { Color, Component, _decorator: { ccclass: () => (target: unknown) => target, property: () => () => {} } }
            : id === './CardTheme'
                ? { CARD_THEME_COLORS: { normal: new Color(255, 255, 255, 255) } }
                : id === '../../framework/ui/IdleFloat'
                    ? idleFloat
                    : { CARD_LINEUP_TEXTS: { onField: '出战中', unlockReady: '可解锁', upgradeMaxed: '已满级', progressSeparator: '/' } },
        console: { log() {}, warn() {} },
    });
    return moduleExports.CardLineupCard as new () => Record<string, any>;
}

/** 用已准备好的卡库数据执行真实 Page 的提交与资源调度。 */
function fixture(loadPrefab: (path: string) => Promise<unknown>,
    loadArt: (card: Card) => Promise<unknown> = async () => ({}),
    previewAssetsOverride?: unknown,
    loadCardArt: (card: Card) => Promise<unknown> = loadArt) {
    const scheduled = new Set<() => void>();
    const scheduledOnce = new Set<() => void>();
    const renders: string[] = [];
    const previews: unknown[] = [];
    const poolRenders: string[] = [];
    /** 卡库条目每次 `render` 的**完整实参**（帧是否为空、有没有拿到自取图的 loader）。 */
    const poolCalls: unknown[][] = [];
    let refreshCalls = 0;
    /** 图晚到时 `fillSlotArt` 补到哪个站台、补了什么。 */
    const staticArt: Array<{ index: number; frames: unknown }> = [];
    const upgrades: string[] = [];
    const cardGrid = {
        renderItemFn: (_node: unknown, _index: number) => {},
        onItemClickFn: (_node: unknown, _index: number) => {},
        refreshList(count: number) {
            refreshCalls += 1;
            poolRenders.length = 0;
            poolCalls.length = 0;
            for (let index = 0; index < count; index++) {
                this.renderItemFn({
                    getComponent: () => ({
                        render(...args: unknown[]) {
                            poolRenders.push((args[0] as Card).id);
                            poolCalls.push(args);
                        },
                    }),
                }, index);
            }
        },
    };
    class Component {
        isValid = true;
        schedule(callback: () => void) { scheduled.add(callback); }
        scheduleOnce(callback: () => void) { scheduledOnce.add(callback); }
        unschedule(callback: () => void) { scheduled.delete(callback); scheduledOnce.delete(callback); }
    }
    const moduleExports: Record<string, unknown> = {};
    /**
     * 队力反馈的沙盒替身：真类要 `cc.Color` 和 Label 的节点坐标，沙盒里都没有。
     * 本组用例只验「页面把战力交给反馈类写、最终文本对不对」，滚动曲线另有 `card-lineup-power-feedback`。
     */
    class SandboxLineupPowerFeedback {
        isPlaying = false;
        private settled: number | null = null;
        constructor(private readonly target: { string: string }, _delta: unknown) {}
        set(value: number | null): void {
            this.settled = value;
            this.target.string = value === null ? '--' : formatPowerText(value);
        }
        sync(value: number | undefined): void {
            if (value === undefined || !Number.isFinite(value) || value < 0) {
                this.set(null);
                return;
            }
            this.set(Math.round(value));
        }
        step(): boolean { return false; }
        cancel(): void {}
    }
    const dependencies: Record<string, unknown> = {
        cc: { Component, _decorator: { ccclass: () => (target: unknown) => target, property: () => () => {} } },
        './CardLineupPowerFeedback': { LineupPowerFeedback: SandboxLineupPowerFeedback },
        './CardArtProvider': { cardArtProvider: {
            loadLineupSlot: loadArt, loadLineupCard: loadCardArt, loadTallyFrames: async () => null,
        } },
        './CardLineupEvents': { CardLineupIntent, CardLineupUiEvent },
        './CardDetailCritDamage': { formatCritDamageGain },
        './CardLineupTexts': { CARD_LINEUP_TEXTS },
        './CardLineupPower': { formatPowerText },
        './CardUnitPreviewAssets': { CardUnitPreviewAssets: previewAssetsOverride ?? CardUnitPreviewAssets },
        './CardLineupTypes': { visibleIconTallies: () => [], resolveCardDisplayLevel, deployableLineupCards },
        '../../framework/event/EventMgr': { EventMgr: { instance: { offTarget() {}, emit(_event: string, payload: { kind?: string; card?: Card }) {
            if (payload.kind === CardLineupIntent.Upgrade && payload.card) upgrades.push(payload.card.id);
        } } } },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/card/CardLineupPage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, {
        exports: moduleExports,
        require: (id: string) => dependencies[id] ?? {},
        performance,
        console: { log() {}, warn() {} },
    });
    interface Page {
        isValid: boolean;
        powerLabel: { string: string };
        bondTitleLabel: { string: string };
        bondValueLabel: { string: string };
        initialize(resources: unknown, cachedPower: number | null): void;
        presentLineup(event: unknown): void;
        onDestroy(): void;
    }
    const PageClass = moduleExports.CardLineupPage as new () => Page;
    const page = new PageClass();
    page.initialize({ scope: {}, assets: { load: loadPrefab } }, null);
    Object.assign(page, {
        arenaSlotCache: Array.from({ length: 8 }, (_, index) => ({
            node: { active: false },
            render(value: Card) { renders.push(value.id); },
            setEmpty() {},
            applyStaticArt(frames: unknown) { staticArt.push({ index, frames }); },
            applyPreview(prefab: unknown) { previews.push(prefab); },
        })),
        iconList: { refreshList() {} },
        cardGrid,
        bondTitleLabel: { string: '' },
        bondValueLabel: { string: '' },
        powerLabel: { string: '--' },
        powerDeltaLabel: { string: '' },
    });
    const present = (deck: Card[], cards: Card[] = [], heroLevels = new Map<string, number>(), power?: number,
        critDamageBonus?: number) => page.presentLineup({
        data: { deck, heroListKnown: true, heroLevels, bonuses: {}, art: cardArtConfig, power, critDamageBonus },
        pool: cards.length > 0 ? { cards, fragments: new Map(), deployedIds: new Set(deployableLineupCards(deck).map(value => value.id)) } : null,
    });
    const flush = () => { for (const callback of scheduled) callback(); };
    const startModels = () => {
        for (const callback of Array.from(scheduledOnce)) { scheduledOnce.delete(callback); callback(); }
    };
    return { page, present, flush, startModels, renders, previews, staticArt, scheduled, scheduledOnce,
        poolRenders, poolCalls, refreshCalls: () => refreshCalls, cardGrid, upgrades };
}

test('阵容页战力随渲染更新，空阵容清零，快照未计算时显示占位', async () => {
    const f = fixture(async () => ({}));
    await f.present([card('1')], [], new Map(), 171);
    assert.equal(f.page.powerLabel.string, '171');
    await f.present([card('2')], [], new Map(), 15980);
    assert.equal(f.page.powerLabel.string, '15.98K');
    await f.present([], [], new Map(), 0);
    assert.equal(f.page.powerLabel.string, '0');
    await f.present([card('1')]);
    assert.equal(f.page.powerLabel.string, '--');
});

test('加成条固定「暴击伤害加成：」，数值为全队合计；快照未带值显示占位', () => {
    const f = fixture(async () => ({}));
    f.present([card('1')], [], new Map(), undefined, 8.5);
    assert.equal(f.page.bondTitleLabel.string, '暴击伤害加成：');
    assert.equal(f.page.bondValueLabel.string, '8.5%');
    f.present([card('1')], [], new Map(), undefined, 0);
    assert.equal(f.page.bondTitleLabel.string, '暴击伤害加成：');
    assert.equal(f.page.bondValueLabel.string, '0%');
    f.present([card('1')]);
    assert.equal(f.page.bondValueLabel.string, '--');
});

test('卡库按收到的展示顺序同步渲染与派发点击，快照保留卡库', () => {
    const f = fixture(async () => ({}));
    const mine = { ...card('mine'), type: ZCCardType.Mine };
    const deployed = card('deployed');
    const deck = [mine, deployed];
    const catalog = [deployed, card('unlocked'), card('unlocking'), card('missing'), mine];
    f.present(deck, catalog, new Map([['deployed', 1], ['unlocked', 1]]));
    assert.deepEqual(f.renders, ['deployed'], '上阵站台仍不摆金矿');
    // 卡库不由页面过滤：目录给什么就渲染什么。金矿（走独立入口）在 CardRepository.catalogOf
    // 就被摘掉了，真实链路下面不会出现在这里；这条夹具只验证「页面照单全收」。
    assert.deepEqual(f.poolRenders, ['deployed', 'unlocked', 'unlocking', 'missing', 'mine']);
    f.cardGrid.onItemClickFn({}, 0);
    f.cardGrid.onItemClickFn({}, 2);
    assert.deepEqual(f.upgrades, ['deployed', 'unlocking'], '点击应命中排序后对应的卡');
    assert.equal(deck.length, 2, '展示过滤不得改变实际阵型');
    f.present([mine]);
    assert.deepEqual(f.poolRenders, ['deployed', 'unlocked', 'unlocking', 'missing', 'mine']);
    f.present([mine], [mine]);
    assert.deepEqual(f.poolRenders, ['mine'], '空阵型不影响卡库目录');
});

test('站台图未到也先提交首屏，模型仍延后一帧启动，图到达后只补静态图', async () => {
    const art = deferred<object>();
    const model = deferred<object>();
    const requests: string[] = [];
    const f = fixture(path => { requests.push(path); return model.promise; }, () => art.promise);
    f.present([card('a')]);
    assert.deepEqual(f.renders, ['a'], '空台 + 等级牌先上屏');
    assert.deepEqual(f.staticArt, [], '图没到时不能补图');
    assert.deepEqual(requests, [], '静态提交当帧仍不启动模型加载');
    assert.equal(f.scheduled.size, 0);

    const frames = { disc: 'disc', hero: 'hero', badge: 'badge' };
    art.resolve(frames);
    await settle();
    assert.deepEqual(f.staticArt, [{ index: 0, frames }], '图到了补到对应站台，不动等级牌');

    f.startModels();
    assert.deepEqual(requests, ['skel/a']);
    const prefab = { name: 'a' };
    model.resolve(prefab);
    await settle();
    assert.equal(f.scheduled.size, 1);
    f.flush();
    assert.deepEqual(f.previews, [prefab]);
    assert.equal(f.scheduled.size, 0);
});

test('快照站台图迟到时，不得盖到权威阵容的站台上', async () => {
    const oldArt = deferred<object>();
    const f = fixture(async () => ({}), (value: Card) => value.id === 'old' ? oldArt.promise : Promise.resolve({}));
    void f.present([card('old')]);
    await settle();
    void f.present([card('new')]);
    await settle();
    assert.deepEqual(f.renders, ['old', 'new'], '两轮站台都照常提交');
    assert.equal(f.staticArt.length, 1, '新阵容的图后台补上');
    assert.equal(f.staticArt[0].index, 0, '补的是当前阵容所在的站台');

    oldArt.resolve({ disc: 'old' });
    await settle();
    assert.equal(f.staticArt.length, 1, '旧阵容的迟到图必须被 revision 门闩挡下');
});

test('卡库图未就绪也先提交列表；数据未变跳过重绘，数据变了才重绘且同步命中图', async () => {
    const cardArt = deferred<unknown>();
    const loaded: string[] = [];
    // 站台图（loadArt）当场就给，只有卡库图悬着 —— 首屏因此不该被卡库拖住。
    const f = fixture(async () => ({}), async () => ({}), undefined, (value) => {
        loaded.push(value.id);
        return cardArt.promise;
    });
    await f.present([card('a')], [card('a'), card('b')]);

    assert.deepEqual(f.poolRenders, ['a', 'b'], '卡库图没到也必须先把列表提交出来');
    assert.ok(f.poolCalls.every(args => args[1] === null),
        '图未到的条目要用空占位，不能留着上一张卡的面（虚拟列表槽位复用）');
    assert.equal(typeof f.poolCalls[0][5], 'function', '条目要拿到自取图的 loader');

    const frames = { face: { id: 'face' }, hero: { id: 'hero' }, badge: { id: 'badge' } };
    cardArt.resolve(frames);
    const loader = f.poolCalls[0][5] as (value: Card) => Promise<unknown>;
    await loader(card('a'));
    await loader(card('a'));
    assert.deepEqual(loaded, ['a'], '同 id 的图只取一次（第二次走页面缓存）');

    // 同样的数据再提交一次：`refreshList` 会强制重画所有可见槽位，白跑一趟必须跳过。
    const before = f.refreshCalls();
    await f.present([card('a')], [card('a'), card('b')]);
    assert.equal(f.refreshCalls(), before, '数据指纹未变时不得再调 refreshList');

    // 等级变了 ⇒ 指纹变 ⇒ 必须重绘；此时图已在缓存，条目同步拿得到，不会再空一帧。
    await f.present([card('a')], [card('a'), card('b')], new Map([['a', 2]]));
    assert.equal(f.refreshCalls(), before + 1, '数据变了必须重建列表');
    assert.deepEqual(f.poolCalls[0][1], frames, '已加载过的卡牌图要同步命中');
});

test('卡库条目迟到图不能贴到复用了槽位的另一张卡上，且相同输入不重复重绘', async () => {
    const first = deferred<Record<string, unknown>>();
    const second = deferred<Record<string, unknown>>();
    const painted: Array<unknown> = [];
    const View = loadCardViewClass();
    const view = new View();
    Object.assign(view, {
        guideAnchor: anchorStub(),
        face: { spriteFrame: 'stale', color: null },
        badge: { spriteFrame: 'stale', color: null },
        hero: { color: null, set spriteFrame(frame: unknown) { painted.push(frame); } },
        lock: { active: true },
        lockVeil: { active: true },
        upgradeArrow: arrowStub(),
        unlockReadyLabel: { string: '', node: { active: false } },
        levelPlate: { active: true },
        levelLabel: { string: '' },
        onField: { active: true },
        onFieldLabel: { string: '' },
        progressBar: { progress: 0 },
        cardFragmentLabel: { string: '' },
    });

    // 槽位先画卡 A，A 的图还悬着；列表复用它画卡 B。
    view.render(card('a'), null, false, 1, undefined, () => first.promise);
    assert.equal(view.face.spriteFrame, null, '图没到必须先清空，不能留着上一张的卡面');
    view.render(card('b'), null, false, 1, undefined, () => second.promise);
    assert.equal(view.guideAnchor.key, 'CardList/Card_b', '虚拟槽位复用后焦点标识必须同步换卡');

    first.resolve({ face: 'A', hero: 'A', badge: 'A' });
    await settle();
    assert.equal(view.face.spriteFrame, null, '卡 A 的迟到图不得盖到正在画卡 B 的槽位上');

    second.resolve({ face: 'B', hero: 'B', badge: 'B' });
    await settle();
    assert.equal(view.face.spriteFrame, 'B');
    assert.equal(view.badge.spriteFrame, 'B');
    assert.deepEqual(painted[painted.length - 1], 'B');

    // `refreshList` 会把所有可见槽位同步重画一遍：输入没变时一个属性都不该再写
    // （Sprite/Label/ProgressBar 赋同值也标脏）。短路又不能把 loader 刚补上的图清掉。
    const paintedAfter = painted.length;
    view.render(card('b'), null, false, 1, undefined, () => second.promise);
    assert.equal(view.guideAnchor.key, 'CardList/Card_b', '虚拟槽位复用后焦点标识必须同步换卡');
    assert.equal(painted.length, paintedAfter, '相同输入不得重复标脏');
    assert.equal(view.face.spriteFrame, 'B', '短路后已补上的图要留在槽位上');

    // 池图缓存到位 ⇒ frames 换成另一份对象，必须重画（不能因为指纹相同就吃掉）。
    const ready = { face: 'B2', hero: 'B2', badge: 'B2' };
    view.render(card('b'), ready, false, 1);
    assert.equal(view.face.spriteFrame, 'B2', '图引用变了必须重画');
});

test('未解锁卡（0 级）整卡压暗 + 右上角挂锁，复用回已解锁卡时必须复原', () => {
    const View = loadCardViewClass();
    const view = new View();
    Object.assign(view, {
        guideAnchor: anchorStub(),
        face: { spriteFrame: null, color: null },
        badge: { spriteFrame: null, color: null },
        hero: { spriteFrame: null, color: null },
        lock: { active: false },
        lockVeil: { active: false },
        upgradeArrow: arrowStub(),
        unlockReadyLabel: { string: '', node: { active: false } },
        levelPlate: { active: true },
        levelLabel: { string: '' },
        onField: { active: false },
        onFieldLabel: { string: '' },
        progressBar: { progress: 0 },
        cardFragmentLabel: { string: '' },
    });

    view.render(card('locked'), null, false, 0);
    assert.equal(view.lock.active, true, '0 级 = 未解锁，卡框右上角要挂锁');
    assert.equal(view.lockVeil.active, true, '未解锁要开压暗遮罩（新版 yx_mask）');
    assert.equal(view.upgradeArrow.active, false, '未解锁不提示可升级');
    assert.equal(view.levelPlate.active, false, '未解锁不显示等级底板（原有口径不变）');
    assert.equal(view.unlockReadyLabel.node.active, false, '条件没满足时不出现「可解锁」');

    //  0 级但碎片与经验都够：保持压暗，只把锁换成右上角绿色「可解锁」（解锁后遮暗才消失）。
    view.render(card('unlockable'), null, false, 0,
        { owned: 15, need: 15, maxed: false, upgradeable: true, unlockReady: true });
    assert.equal(view.lockVeil.active, true, '可解锁仍保持遮暗（只是锁 icon 换成可解锁字）');
    assert.equal(view.lock.active, false, '可解锁不挂锁');
    assert.equal(view.unlockReadyLabel.node.active, true, '右上角改显「可解锁」');
    assert.equal(view.unlockReadyLabel.string, '可解锁');
    assert.equal(view.levelPlate.active, false, '还没升到 1 级，等级底板照旧不显示');
    assert.equal(view.upgradeArrow.active, false, '0 级那张卡上的按钮是「解锁」，不是可升级箭头');
    //  碎片数没变、只是经验补够 ⇒ 指纹含 `unlockReady`，同一槽位必须重画（否则旧锁与压暗留着）。
    view.render(card('unlockable'), null, false, 0,
        { owned: 15, need: 15, maxed: false, upgradeable: false, unlockReady: false });
    assert.equal(view.lock.active, true, '经验又不够时回到压暗挂锁，不能被「输入没变」短路吃掉');
    assert.equal(view.lockVeil.active, true, '经验不够保持压暗');
    assert.equal(view.unlockReadyLabel.node.active, false);

    // 虚拟列表把同一个槽位复用给一张已解锁的卡：锁与遮罩都不能留着。
    view.render(card('open'), null, false, 3);
    assert.equal(view.lock.active, false, '已解锁的卡不能留着上一张卡的锁');
    assert.equal(view.lockVeil.active, false, '解锁后（等级 > 0）才收起压暗遮罩');
    assert.equal(view.unlockReadyLabel.node.active, false, '已解锁的卡不能留着上一张卡的「可解锁」');
    assert.equal(view.levelPlate.active, true);

    // 升级按钮激活（碎片与种族经验同时都够）才显形；满级、经验不够都收起。
    view.render(card('ready'), null, false, 3, { owned: 10, need: 10, maxed: false, upgradeable: true });
    assert.equal(view.upgradeArrow.active, true, '升级按钮激活时才提示可升级');
    //  用户 2026-11-20：碎片够了、种族经验还差一截 ⇒ 弹窗按钮是灰的，箭头不能亮。
    view.render(card('exp-short'), null, false, 3, { owned: 10, need: 10, maxed: false, upgradeable: false });
    assert.equal(view.upgradeArrow.active, false, '碎片够但种族经验不够时不提示升级');
    //  碎片数没变、只是经验涨够了 ⇒ 指纹含 `upgradeable`，同一槽位也必须重画成亮箭头。
    view.render(card('exp-short'), null, false, 3, { owned: 10, need: 10, maxed: false, upgradeable: true });
    assert.equal(view.upgradeArrow.active, true, '经验补够后箭头要跟着亮，不能被「输入没变」短路吃掉');
    view.render(card('maxed'), null, false, 3, { owned: 10, need: 0, maxed: true, upgradeable: false });
    assert.equal(view.upgradeArrow.active, false, '满级不再提示升级');
});

/**
 * 浮动的位移量从源码读，测试不另抄一份数字 —— 抄了这条对账就失效。
 * 常量在视图文件里（要 `cc`），所以只能读源码，不能 import。
 */
function arrowFloatPx(): number {
    const source = readFileSync('assets/script/app/card/CardLineupCard.ts', 'utf8');
    const match = /export const CARD_UPGRADE_ARROW_FLOAT_PX = (\d+(?:\.\d+)?);/.exec(source);
    assert.ok(match, '`CARD_UPGRADE_ARROW_FLOAT_PX` 要能定位');
    return Number(match![1]);
}

test('可升级箭头持续浮动：只往上抬 15px、全程不停、收起与复亮都不留半截相位', () => {
    const FLOAT_PX = arrowFloatPx();
    const HOME_Y = -88; // prefab 里 UpgradeArrow 的 _lpos.y
    assert.equal(FLOAT_PX, 15, '需求给的位移量级（2026-12-07，2026-12-08 只调节奏）');
    const View = loadCardViewClass();
    const view = new View();
    const arrow = arrowStub();
    Object.assign(view, {
        guideAnchor: anchorStub(),
        face: { spriteFrame: null, color: null },
        badge: { spriteFrame: null, color: null },
        hero: { spriteFrame: null, color: null },
        lock: { active: false },
        lockVeil: { active: false },
        upgradeArrow: arrow,
        unlockReadyLabel: { string: '', node: { active: false } },
        levelPlate: { active: true },
        levelLabel: { string: '' },
        onField: { active: false },
        onFieldLabel: { string: '' },
        progressBar: { progress: 0 },
        cardFragmentLabel: { string: '' },
    });
    const ready = { owned: 10, need: 10, maxed: false, upgradeable: true };

    // 没到可升级：一次都不该写节点（卡库是虚拟列表，静止的槽位白写会很脏）。
    view.update(1 / 60);
    assert.equal(arrow.position.y, HOME_Y, '箭头不显形时 update 不碰节点');

    view.render(card('ready'), null, false, 3, ready);
    assert.equal(arrow.position.y, HOME_Y, '起手第一拍在原位：曲线 t=0 归零');

    // 一整轮（2.4s ≈ 144 帧）逐帧采样：抬高量恒在 0 ~ 15，且每一帧都在动。
    const LIFT_SECONDS = 2.4;
    const lifts: number[] = [];
    for (let frame = 0; frame < Math.round(LIFT_SECONDS * 60); frame++) {
        view.update(1 / 60);
        lifts.push(arrow.position.y - HOME_Y);
    }
    const peak = Math.max(...lifts);
    assert.ok(peak > FLOAT_PX * 0.9, `要真的抬起来（峰值 ${peak.toFixed(1)}px 应接近 15px）`);
    assert.ok(peak <= FLOAT_PX + 1e-9, `位移不得超过 15px（实测 ${peak.toFixed(1)}px）`);
    assert.ok(lifts.every((value) => value >= 0), '只往上抬：往下 15px 会探出卡框（见常量注释）');
    assert.ok(lifts.some((value) => value < FLOAT_PX * 0.1), '一轮里要落回低位，否则就是「停在高处」');
    assert.equal(arrow.position.x, 67.5, '浮动只走 y，x 保持 prefab 位置');

    // 「一直连续」：老曲线在 0.3s 之后恒 0，这里不允许任何一段停表。
    // 浮点巧合最多容忍 1 帧重复值；连续两帧不动就说明又退回「晃一下停一下」。
    let run = 0;
    let longestStill = 0;
    for (let index = 1; index < lifts.length; index++) {
        if (lifts[index] === lifts[index - 1]) {
            run += 1;
            longestStill = Math.max(longestStill, run);
        } else {
            run = 0;
        }
    }
    assert.ok(longestStill <= 1, `出现 ${longestStill} 帧连续不动的停表段（需求：一直连续浮动）`);

    // 一轮结束回到原位，下一轮立刻接着弹（不再有「停 3 秒」）。
    assert.ok(Math.abs(lifts[lifts.length - 1]) < 0.1, '一轮结束应回到原位');
    view.update(0.3);
    assert.ok(arrow.position.y > HOME_Y + 1, '下一轮 0.3s 内就该抬起来，不许先停一会儿');

    // 同一张卡的数据刷新（碎片数变了但还能升）：相位继续，不许从 0 号相位重来。
    const mid = arrow.position.y;
    assert.ok(mid > HOME_Y, '此刻正抬在半空');
    view.render(card('ready'), null, false, 3, { owned: 9, need: 10, maxed: false, upgradeable: true });
    assert.equal(arrow.position.y, mid, '数据刷新不重置相位（否则列表一刷箭头就弹回原位）');

    // 不再可升：收起箭头，位移一并归零 —— 槽位复用给下一张卡时从原位起表。
    view.render(card('ready'), null, false, 3, { owned: 1, need: 10, maxed: false, upgradeable: false });
    assert.equal(arrow.active, false);
    assert.equal(arrow.position.y, HOME_Y, '收起时回到原位');
    view.update(1 / 60);
    assert.equal(arrow.position.y, HOME_Y, '收起后 update 不再动它');

    // 复亮：从 0 号相位起表（第一帧的位移必须从原位开始，不能接着上一段的尾巴）。
    view.render(card('ready'), null, false, 3, ready);
    assert.equal(arrow.position.y, HOME_Y, '复亮第一拍在原位');
    view.update(1 / 60);
    assert.ok(arrow.position.y > HOME_Y, '复亮后马上开始往上抬');
});

test('权威阵容提交后，快照的迟到模型不能覆盖新阵容', async () => {
    const oldModel = deferred<object>();
    const newModel = deferred<object>();
    const f = fixture(path => path === 'skel/old' ? oldModel.promise : newModel.promise);
    void f.present([card('old')]);
    await settle();
    f.startModels();
    void f.present([card('new')]);
    await settle();
    f.startModels();
    oldModel.resolve({ name: 'old' });
    newModel.resolve({ name: 'new' });
    await settle();
    f.flush();
    assert.deepEqual(f.renders, ['old', 'new']);
    assert.deepEqual(f.previews, [{ name: 'new' }]);
});

test('页面销毁后，迟到模型不再注册调度或操作站台', async () => {
    const model = deferred<object>();
    const f = fixture(() => model.promise);
    void f.present([card('a')]);
    await settle();
    f.startModels();
    f.page.isValid = false;
    f.page.onDestroy();
    model.resolve({});
    await settle();
    assert.equal(f.scheduled.size, 0);
    assert.deepEqual(f.previews, []);
});

test('模型加载失败保留静态展示，不阻止首屏或启动空调度', async () => {
    const f = fixture(async () => { throw new Error('missing prefab'); });
    await f.present([card('a')]);
    f.startModels();
    await settle();
    assert.deepEqual(f.renders, ['a']);
    assert.equal(f.scheduled.size, 0);
    assert.deepEqual(f.previews, []);
});

test('模型全部就绪后依然分帧补齐，每帧最多两个', async () => {
    const models = deferred<object>();
    const f = fixture(() => models.promise);
    void f.present(Array.from({ length: 8 }, (_, index) => card(String(index))));
    await settle();
    assert.equal(f.renders.length, 8);
    f.startModels();
    models.resolve({});
    await settle();
    for (let frame = 1; frame <= 4; frame += 1) {
        f.flush();
        assert.equal(f.previews.length, frame * 2);
    }
    assert.equal(f.scheduled.size, 0);
});

test('新一轮提交要解除上一轮尚未消费的分帧调度', async () => {
    const first = deferred<object>();
    const second = deferred<object>();
    const f = fixture(path => path === 'skel/a' ? first.promise : second.promise);
    void f.present([card('a')]);
    await settle();
    f.startModels();
    first.resolve({ name: 'a' });
    await settle();
    assert.equal(f.scheduled.size, 1, '第一轮模型已注册分帧调度');

    // 权威阵容回来：队列清空的同时必须把旧计时器一并作废，否则新模型会被
    // `previewFlushScheduled` 这个「仍为 true」的标志挡住，永远等不到重新注册。
    void f.present([card('b')]);
    await settle();
    assert.equal(f.scheduled.size, 0, '新一轮提交必须解除上一轮的调度');

    f.startModels();
    second.resolve({ name: 'b' });
    await settle();
    assert.equal(f.scheduled.size, 1, '新模型要重新注册自己的调度');
    f.flush();
    assert.deepEqual(f.previews, [{ name: 'b' }], '旧阵容模型不得被补到新站台');
});

test('模型 Promise 拒绝时保留静态图，且不泄漏未处理的拒绝', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandled);
    try {
        // 换掉 loader：跨模块契约是 Promise<Prefab|null>，任何实现都可能 reject，
        // Page 这一层不能假设对方永远不会失败。
        class RejectingAssets {
            load() { return Promise.reject(new Error('loader boom')); }
        }
        const f = fixture(async () => ({}), async () => ({}), RejectingAssets);
        await f.present([card('a')]);
        f.startModels();
        await settle();
        await settle();
        assert.deepEqual(f.renders, ['a'], '静态图必须照常提交');
        assert.equal(f.scheduled.size, 0, '失败模型不得启动空调度');
        assert.deepEqual(unhandled, [], 'reject 必须被 commitSlots 兜住，不能泄漏到全局');
    } finally {
        process.off('unhandledRejection', onUnhandled);
    }
});

test('首屏提交后立刻销毁，取消尚未启动的模型加载', async () => {
    const requests: string[] = [];
    const f = fixture(async path => { requests.push(path); return {}; });
    await f.present([card('a')]);
    f.page.isValid = false;
    f.page.onDestroy();
    f.startModels();
    await settle();
    assert.deepEqual(requests, []);
    assert.deepEqual(f.previews, []);
});

test('权威阵容同步提交时，取消快照尚未启动的模型加载', () => {
    const requests: string[] = [];
    const art = deferred<object>();
    const f = fixture(async path => { requests.push(path); return {}; }, () => art.promise);
    f.present([card('old')]);
    f.present([card('new')]);
    f.startModels();
    assert.deepEqual(requests, ['skel/new']);
});
