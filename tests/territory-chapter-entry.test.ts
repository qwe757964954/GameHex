import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TERRITORY_EVENTS, TerritoryIntent, TerritoryUiEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import {
    CHAPTER_COLLECT_ANIM,
    ChapterCollectAnimPhase,
    ChapterCollectTierState,
    buildTerritoryChapterCollectProgress,
    resolveChapterCollectFlightSpacing,
    resolveNewlyReachedCollectTier,
    sampleChapterCollectAnim,
    sampleChapterCollectArrivalBounce,
    sampleChapterCollectFlight,
} from '../assets/script/app/territory/model/TerritoryChapterCollectProgress';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { makeStationView, stationEmitLog } from './helpers/territory-station-fixtures';

const MAP_VIEW_PATH = 'assets/script/app/territory/view/TerritoryMapView.ts';
const STATION_VIEW_PATH = 'assets/script/app/territory/view/TerritoryStationView.ts';
const COLLECT_ENTRY_VIEW_PATH = 'assets/script/app/territory/view/ChapterCollectEntryView.ts';
const MAIN_PAGE_PATH = 'assets/script/app/main/MainPage.ts';
const MAIN_COMP_PATH = 'assets/script/app/bootstrap/main/MainPageComposition.ts';

const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

// ============================================================
// 一、初始格改造：旧章节入口下线，不再挂「章节」气泡或打开章节选择
// ============================================================

test('★★★站点视图无 site 时不派发站点点击事件（旧 chapterEntry 已下线）', () => {
    const { view, root, iconSprite } = makeStationView();
    view.render({
        site: null,
        icon: null,
        caption: '',
        tint: iconSprite.color,
        badge: '',
        interactive: false,
    });
    stationEmitLog.length = 0;
    root.emit('click');
    assert.deepEqual(stationEmitLog, []);
    assert.equal(view.button.interactable, false);

    // 复用为普通站点后恢复正常点击语义
    view.render({
        site: { kind: 'randomResource', cellId: 5 },
        icon: null,
        caption: '',
        tint: iconSprite.color,
        badge: '',
        interactive: true,
    });
    stationEmitLog.length = 0;
    root.emit('click');
    assert.deepEqual(stationEmitLog, [TERRITORY_EVENTS.STATION_TAP]);
});

test('★★★`interactive` 仍统一控制建筑与气泡点击（除装饰说明气泡）', () => {
    const source = read(STATION_VIEW_PATH);
    assert.doesNotMatch(source, /\bchapterEntry\b/, 'TerritoryStationView 不应再保留旧 chapterEntry 死代码');
    assert.match(source,
        /this\.levelBubbleButton\.interactable = visible && !showChest\s*&& \(content\.interactive \|\| tapBubble\);/);
    assert.match(source, /this\.chestBubbleButton\.interactable = showChest && content\.interactive;/);
    assert.match(source, /const tapBubble = this\.tapBubbleText !== '' && this\.tapBubbleElapsed >= 0;/);
});

test('★★地图：初始格不再渲染「章节」气泡，点初始格不打开章节选择', () => {
    const source = read(MAP_VIEW_PATH);
    assert.doesNotMatch(source, /TERRITORY_START_BUBBLE_TEXT/, '旧的初始格「章节」气泡常量应已下线');
    const startBlock = source.slice(
        source.indexOf('const startPoint = input.layout.points.get(input.map.startCellId);'),
        source.indexOf('const seen = this.stationSeen;'),
    );
    assert.doesNotMatch(startBlock, /chapterEntry:/, '初始格不应再标记 chapterEntry');
    assert.doesNotMatch(startBlock, /levelBubble:/, '初始格不应再渲染章节气泡');
    assert.match(startBlock, /interactive: false,/, '初始格装饰视图不承担章节入口交互');

    const ensure = source.slice(source.indexOf('private ensureStartView()'), source.indexOf('private getStationLayers()'));
    assert.match(ensure, /view\.initialize\(this\.getStationLayers\(\), false\);/, '起始格装饰视图应保持不可点');

    const onClick = source.slice(source.indexOf('private readonly onStationClick ='), source.indexOf('const site = this.resolveTapSite(target);'));
    assert.doesNotMatch(onClick, /TerritoryUiEvent\.ChapterSelect/, '点初始格(target===null)不再派发 ChapterSelect');
});

// ============================================================
// 二、新悬浮章节入口：独立常驻领地 UI 层，接通门控、领奖与弹窗
// ============================================================

test('★★★新悬浮入口接线：点击始终打开章节选择弹窗（保留既有交互，展开中点击先打断再打开）', () => {
    const entry = read(COLLECT_ENTRY_VIEW_PATH);
    assert.match(entry, /this\.entryButton\.node\.on\(Button\.EventType\.CLICK, this\.onEntryClick, this\);/);
    assert.match(entry, /if \(this\.animPhase !== ChapterCollectAnimPhase\.Collapsed\) \{\s*this\.interruptAnimations\(\);\s*\}/);
    assert.match(entry, /EventMgr\.instance\.emit\(TerritoryUiEvent\.ChapterSelect\);/);

    const comp = read(MAIN_COMP_PATH);
    assert.match(comp, /this\.mainPageView\?\.setChapterEntryVisible\(visible\);/,
        'open 表 refId=712 门控必须同步控制主界面悬浮章节入口显隐');
});

test('★事件常量只此一份：view 发、application 定义', () => {
    assert.equal(TerritoryUiEvent.ChapterSelect, 'territory:chapter-select');
    assert.notEqual(TERRITORY_EVENTS.STATION_TAP, TerritoryUiEvent.ChapterSelect);
    assert.equal(TerritoryIntent.ClaimChapterCollectReward, 'claimChapterCollectReward');
});

// ============================================================
// 三、宿主页：三角关闭 + 订阅章节入口 + 快速寻敌互不干扰
// ============================================================

test('★★★快速寻敌两侧的三角永久隐藏（不再跟着 ready 显隐）', () => {
    const page = read(MAIN_PAGE_PATH);
    const onLoad = page.slice(page.indexOf('onLoad(): void {'), page.indexOf('start(): void {'));
    assert.match(onLoad, /this\.previousChapterButton\.active = false;/);
    assert.match(onLoad, /this\.nextChapterButton\.active = false;/);
    const render = page.slice(page.indexOf('private onTerritoryRender('));
    const body = render.slice(0, render.indexOf('\n    }'));
    assert.ok(!body.includes('previousChapterButton.active'));
    assert.ok(!body.includes('nextChapterButton.active'));
});

test('★★★宿主页订阅「章节入口」事件并复用同一个打开方法', () => {
    const page = read(MAIN_PAGE_PATH);
    const onLoad = page.slice(page.indexOf('onLoad(): void {'), page.indexOf('start(): void {'));
    assert.match(onLoad, /EventMgr\.instance\.on\(TerritoryUiEvent\.ChapterSelect, this\.onOpenChapterSelect, this\);/);
    assert.match(onLoad, /this\.previousChapterButton\.on\(Button\.EventType\.CLICK, this\.onOpenChapterSelect, this\);/);
    assert.match(onLoad, /this\.nextChapterButton\.on\(Button\.EventType\.CLICK, this\.onOpenChapterSelect, this\);/);
    assert.match(page, /onOpenChapterSelect = \(\): void => \{ void this\.openChapterSelect\(\); \}/);
    assert.match(page, /await ChapterSelectPanel\.open\(\{\s*userData: \{ rows, currentIndex \}, scope, onClose: \(\) => scope\.dispose\(\),\s*\}\)/);
    assert.match(page, /EventMgr\.instance\.offTarget\(this\);/);
});

test('★章节入口与「快速寻敌」互不干扰：开始按钮仍发 focusLevel', () => {
    const page = read(MAIN_PAGE_PATH);
    const start = page.slice(page.indexOf('private onStartGame(): void {'), page.indexOf('private onTerritoryRender('));
    assert.match(start, /kind: TerritoryIntent\.FocusLevel/);
    assert.ok(!start.includes('ChapterSelect'));
});

// ============================================================
// 四、销毁期：引擎先销毁子节点与同节点 cc.Button，再跑本组件 onDisable / onDestroy
// ============================================================

function loadEntryViewModule(): { ChapterCollectEntryView: new () => Record<string, any> } {
    const loaded = loadTsModule<{ ChapterCollectEntryView: new () => Record<string, any> }>(
        COLLECT_ENTRY_VIEW_PATH,
        {
            modules: {
                cc: ccStub({
                    instantiate: () => {
                        const node = {
                            active: false,
                            setPosition() {},
                            getComponent: () => segment,
                        };
                        const segment = { node, color: '', fillRange: 0, setContentSize() {} };
                        return node;
                    },
                }),
                '/EventMgr': { EventMgr: { instance: { emit() {} } } },
                '/ResourceLoadQueue': { isResourceLoadCancelled: () => false },
                '/CommonTheme': { COMMON_THEME_COLORS: { chapterHighlight: 'gold', darkLockedTint: 'gray' } },
                '/ArtPaths': { spriteFramePathOf: (path: string) => path },
                '/RewardEntries': {
                    loadRewardGoodsTables: async () => ({}),
                    rewardEntryOf: () => ({ iconPath: '' }),
                },
                '/TerritoryEvents': { TerritoryUiEvent },
                '/TerritoryChapterCollectProgress': {
                    CHAPTER_COLLECT_ANIM,
                    ChapterCollectAnimPhase,
                    ChapterCollectTierState,
                    resolveChapterCollectFlightSpacing,
                    resolveNewlyReachedCollectTier,
                    sampleChapterCollectAnim,
                    sampleChapterCollectArrivalBounce,
                    sampleChapterCollectFlight,
                },
            },
        },
    );
    assert.deepEqual(loaded.unresolved, []);
    return loaded.exports;
}

/** 已随销毁序被引擎 `_destruct()` 的子节点 / 子组件：除 `isValid === false` 外任何读写都算回归。 */
function destroyedRef(name: string): Record<string, unknown> {
    return new Proxy({ isValid: false } as Record<string, unknown>, {
        get(target, key): unknown {
            if (key === 'isValid') return target.isValid;
            throw new Error(`销毁期不应读取已销毁的 ${name}.${String(key)}`);
        },
        set(_target, key): boolean {
            throw new Error(`销毁期不应写入已销毁的 ${name}.${String(key)}`);
        },
    });
}

test('★★★销毁期：同节点 cc.Button 与子节点已先被销毁，onDisable / onDestroy 不抛错也不碰子节点', () => {
    const view = new (loadEntryViewModule().ChapterCollectEntryView)();
    Object.assign(view, {
        node: { isValid: true, active: true },
        // 引擎按 _components 顺序先销毁同节点的 cc.Button，其 _destruct() 把 node 置为 null。
        entryButton: { isValid: false, node: null },
        collapsedBg: destroyedRef('collapsedBg'),
        collapsedBgOpacity: destroyedRef('collapsedBgOpacity'),
        iconNode: destroyedRef('iconNode'),
        smallProgressRoot: destroyedRef('smallProgressRoot'),
        smallProgressOpacity: destroyedRef('smallProgressOpacity'),
        smallProgressFill: destroyedRef('smallProgressFill'),
        redDot: destroyedRef('redDot'),
        expandPlateNode: destroyedRef('expandPlateNode'),
        expandContentOpacity: destroyedRef('expandContentOpacity'),
        chapterTitleLabel: destroyedRef('chapterTitleLabel'),
        expandTileIcon: destroyedRef('expandTileIcon'),
        expandProgressFill: destroyedRef('expandProgressFill'),
        expandProgressLabel: destroyedRef('expandProgressLabel'),
        expandRewardIcon: destroyedRef('expandRewardIcon'),
        state: {
            chapterId: 1, displayTitle: '第一章 枯菌穹顶', valid: true,
            totalCells: 100, passedCells: 20, claimedIndexes: [], tiers: [],
            allClaimed: false, hasClaimable: true,
        },
    });

    assert.doesNotThrow(() => view.onDisable());
    assert.doesNotThrow(() => view.onDestroy());
    assert.equal(view.resources, null);
    assert.equal(view.fxHost, null);
});

test('入口小格逐箱显示完成与领取状态，重复渲染复用，全部领取后保留满格', () => {
    const view = new (loadEntryViewModule().ChapterCollectEntryView)();
    const segments: { color: string; fillRange: number }[] = [];
    Object.assign(view, {
        renderedChapterId: 1,
        smallProgressRoot: {
            active: true,
            addChild(node: { getComponent(): { color: string; fillRange: number } }) {
                segments.push(node.getComponent());
            },
        },
        smallProgressFill: { node: { getComponent: () => ({ width: 70, height: 8 }) }, color: 'green' },
        collapsedBg: {}, redDot: {}, chapterTitleLabel: {}, expandProgressFill: {},
        expandProgressLabel: {}, expandRewardIcon: {},
    });
    const render = (passedCells: number, claimedIndexes: number[]) => {
        view.applyState(buildTerritoryChapterCollectProgress({
            chapterId: 1, totalCells: 100, passedCells, claimedIndexes,
            configs: [20, 45, 70, 95].map(process => ({ process, rewardId: 0, rewardNum: 1 })),
        }));
        return segments.map(segment => segment.color);
    };
    assert.deepEqual(render(19, []), ['gray', 'gray', 'gray', 'gray']);
    assert.equal(view.redDot.active, false);
    assert.deepEqual(render(50, [1]), ['green', 'gold', 'gray', 'gray']);
    assert.equal(view.redDot.active, true);
    assert.deepEqual(render(50, [1, 2]), ['green', 'green', 'gray', 'gray']);
    assert.equal(view.redDot.active, false);
    assert.deepEqual(render(100, [1, 2, 3, 4]), ['green', 'green', 'green', 'green']);
    assert.equal(view.redDot.active, false);
    assert.equal(view.smallProgressRoot.active, true);
    assert.equal(segments.every(segment => segment.fillRange === 1), true);
    render(0, []);
    assert.equal(view.smallProgressRoot.active, true);
    assert.equal(segments.length, 4);
});

test('★正常态 interruptAnimations 仍回写收起态视觉（销毁守卫不改变运行期行为）', () => {
    const view = new (loadEntryViewModule().ChapterCollectEntryView)();
    const aliveNode = () => {
        const node = {
            isValid: true,
            active: true,
            scale: { x: 1, y: 1, z: 1 },
            position: [1, 2, 3],
            rotation: [0, 0, 10],
            setPosition(x: number, y: number, z: number) {
                node.position = [x, y, z];
            },
            setRotationFromEuler(x: number, y: number, z: number) {
                node.rotation = [x, y, z];
            },
            setScale(x: number, y: number, z: number) {
                node.scale = { x, y, z };
            },
        };
        return node;
    };
    const aliveOpacity = () => ({ isValid: true, opacity: 255 });
    Object.assign(view, {
        node: { isValid: true, active: true },
        expandPlateNode: aliveNode(),
        expandContentOpacity: aliveOpacity(),
        collapsedBgOpacity: aliveOpacity(),
        iconNode: aliveNode(),
        iconBasePos: { x: 4, y: 5, z: 0 },
        smallProgressOpacity: aliveOpacity(),
        state: null,
    });

    view.interruptAnimations();

    assert.equal(view.expandPlateNode.active, false);
    assert.deepEqual(view.expandPlateNode.scale, { x: 0, y: 1, z: 1 });
    assert.equal(view.expandContentOpacity.opacity, 0);
    assert.equal(view.collapsedBgOpacity.opacity, 255);
    assert.deepEqual(view.iconNode.position, [4, 5, 0]);
    assert.deepEqual(view.iconNode.rotation, [0, 0, 0]);
    assert.deepEqual(view.iconNode.scale, { x: 1, y: 1, z: 1 });
});
