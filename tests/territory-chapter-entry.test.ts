import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TERRITORY_EVENTS } from '../assets/script/app/territory/application/TerritoryEvents';
import { TerritoryUiEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { makeStationView, stationEmitLog } from './helpers/territory-station-fixtures';

/**
 * 需求 2026-11-03（两张截图 + 两句话）：
 *
 * 1. *「章节弹窗对应的打开按钮是章节建筑（包括气泡部分」*
 *    ⇒ 地图起始格那颗**章节建筑**、以及它头上那颗「章节」**气泡**，点了都要打开「章节选择」。
 * 2. *「关闭快速寻敌的左右侧的三角形按钮 UI」*
 *    ⇒ 快速寻敌两侧那两颗 `PreviousChapter` / `NextChapter` 三角永久隐藏（它们原来就是章节选择入口）。
 *
 * 这两条是同一件事的两半：**入口从三角搬到地图上的建筑**。所以放在一个文件里，
 * 否则只改一半就会出现「弹窗没有入口」或「两个入口同时存在」。
 */

const MAP_VIEW_PATH = 'assets/script/app/territory/view/TerritoryMapView.ts';
const STATION_VIEW_PATH = 'assets/script/app/territory/view/TerritoryStationView.ts';
const MAIN_PAGE_PATH = 'assets/script/app/main/MainPage.ts';

// 行尾归一化：SVN 合并后这几个文件是 CRLF，而下面的接线断言都按 `\n` 切块 / 匹配多行。
const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

// ============================================================
// 一、视图：章节建筑 / 气泡点了发「章节入口」事件
// ============================================================

test('★★★起始格内容带 `chapterEntry`，点建筑交由地图判断输入锁', () => {
    const { view, root, iconSprite } = makeStationView();
    view.render({
        site: null,
        icon: null,
        caption: '',
        tint: iconSprite.color,
        badge: '',
        chapterEntry: true,
        interactive: true,
    });
    stationEmitLog.length = 0;
    root.emit('click');
    assert.deepEqual(stationEmitLog, [TERRITORY_EVENTS.STATION_TAP]);
});

test('★★★`chapterEntry` 是**每帧**从内容写的（池化复用不能带上一格的身份）', () => {
    const { view, root, iconSprite } = makeStationView();
    const base = { icon: null, caption: '', tint: iconSprite.color, badge: '', interactive: true } as const;
    // 先当章节入口
    view.render({ ...base, site: null, chapterEntry: true });
    // 再变回普通站点（同一具视图，模拟节点被复用）
    view.render({ ...base, site: { kind: 'randomResource', cellId: 5 }, chapterEntry: false });
    stationEmitLog.length = 0;
    root.emit('click');
    assert.deepEqual(stationEmitLog, [TERRITORY_EVENTS.STATION_TAP],
        '复用后必须回到「站点」语义，不能还往章节弹窗发');
});

test('★★★`interactive` 同时管住建筑与气泡两处点击', () => {
    const { view, iconSprite } = makeStationView();
    const render = (interactive: boolean): any => {
        view.render({
            site: null,
            icon: null,
            caption: '',
            tint: iconSprite.color,
            badge: '',
            chapterEntry: true,
            interactive,
        });
        return view;
    };
    assert.equal(render(true).button.interactable, true, '建筑那颗 Button 要能点');
    assert.equal(render(false).button.interactable, false, '关掉后建筑不能点（气泡同理，见下）');
    // 两棵气泡（`LevelBubble` / `ChestBubble`）的 `interactable` 与建筑共用同一个 `interactive`，
    // 所以「包括气泡部分」不需要再单独一个开关 —— 这里钉住那份共用关系。
    //
    // 2026-12-02 唯一的例外：**装饰建筑的说明气泡**（推土机 / 添加门 / 放大门）。
    // 那种格子的 `content.interactive` 恒 `false`（没有业务可派发），气泡若也跟着不能点，
    // 『再次点击气泡提前关闭』就只能退化成"再点一次建筑" —— 所以按 `tapBubble` 单独放开。
    // `tapBubble` 自身要求「文案非空 + 计时器在跑」，普通站点格恒 `false`，共用关系不动。
    const source = read(STATION_VIEW_PATH);
    assert.match(source,
        /this\.levelBubbleButton\.interactable = visible && !showChest\s*&& \(content\.interactive \|\| tapBubble\);/);
    assert.match(source, /this\.chestBubbleButton\.interactable = showChest && content\.interactive;/,
        '宝箱气泡也要跟 `interactive` 走（否则宝箱格的气泡点不动）');
    assert.match(source, /const tapBubble = this\.tapBubbleText !== '' && this\.tapBubbleElapsed >= 0;/,
        '`tapBubble` 必须同时要求「配了文案」与「正在展示」，否则普通格也会被放开');
});

test('★★地图：起始格渲染 `chapterEntry: true` + 可交互（待领随机格 / 未到 1-9 时让位）', () => {
    const source = read(MAP_VIEW_PATH);
    const start = source.indexOf("levelBubble: chapterEntryVisible ? TERRITORY_START_BUBBLE_TEXT : '',");
    assert.ok(start > 0, '没找到起始格渲染');
    const block = source.slice(source.indexOf('const startPoint = input.layout.points.get(input.map.startCellId);'), start);
    assert.match(block, /chapterEntry: true,/, '起始格没标成章节入口 ⇒ 点了没反应');
    // 2026-11-04：`interactive` 不是写死的 `true`，而是「没有待领取的随机资源格」。
    // 随机格待领期间铺着全屏遮罩，此时还能点开章节弹窗就会叠两层；闲时必须可点。
    //
    // 2026-12-10：再加一道闸 —— open 表 refId=712 的显示条件（激活 1-9）不满足时，
    // 气泡整颗不画、建筑与气泡两处点击一起关掉（用户：「章节气泡隐藏…才可以点击打开章节弹窗」）。
    assert.match(block, /const chapterEntryVisible = input\.chapterEntryVisible !== false;/,
        '闸门必须「未传 = 可见」：老夹具与别的页面不传这个字段');
    assert.match(block, /interactive: chapterEntryVisible && input\.pendingRandomResourceCells\.length === 0,/,
        '未放开交互 ⇒ 建筑与气泡都点不动（两道闸都要叠在同一行）');
    assert.ok(!/interactive: false,\s*$/m.test(block), '起始格不许再写 `interactive: false`');
    // `ensureStartView` 原来传 `false`（不可点）⇒ 现在必须走默认值。
    const ensure = source.slice(source.indexOf('private ensureStartView()'), source.indexOf('private getStationLayers()'));
    assert.match(ensure, /view\.initialize\(this\.getStationLayers\(\)\);/, '起始格仍被初始化成「不可点」');
    assert.ok(!ensure.includes('false),'), '`initialize(layers, false)` 会关掉 clickable，点不出事件');
});

test('★★★未到 1-9：气泡文案给空串 + 建筑与气泡都不可点（站内行为）', () => {
    // 视图侧的判据只有一条：`text !== '' || pvpBadge` 才`visible` ⇒ 空串气泡整颗收起。
    // 底图也得给（`frame !== null` 是另一半判据）：不然「未开放」和「没配图」看起来一样。
    const { view, root, iconSprite } = makeStationView();
    const BUBBLE_FRAME = { name: 'frame_03' };
    const render = (visible: boolean): void => {
        view.render({
            site: null,
            icon: null,
            caption: '',
            tint: iconSprite.color,
            badge: '',
            chapterEntry: true,
            interactive: visible,
            levelBubble: visible ? '章节' : '',
            levelBubbleFrame: BUBBLE_FRAME,
            // 起始格本来有建筑帧，气泡靠它估高；夹具里给一个「可见顶端」就够
            // （`visible` 的第三半判据 = 锚点高 > 0 或 icon 非空）。
            levelBubbleAnchorHeight: 120,
        });
    };
    render(true);
    assert.equal(view.levelBubbleNode.active, true, '到了 1-9 气泡要出来');
    assert.equal(view.levelBubbleButton.interactable, true, '气泡本身也要能点开章节弹窗');
    render(false);
    assert.equal(view.levelBubbleNode.active, false, '未到 1-9 气泡必须整颗收起（只藏 Label 会剩空胶囊底图）');
    assert.equal(view.levelBubbleButton.interactable, false, '气泡不可交互');
    assert.equal(view.button.interactable, false, '建筑也不可交互（同一个 `interactive` 管两处）');
    // 这里不再 `root.emit('click')` 断言「不发事件」：引擎在 `interactable = false` 时就不派发，
    // 夹具的 `FakeNode.emit` 是直接调监听、绕过引擎那一道 —— 钉 `interactable` 才是真判据。
});

test('★事件常量只此一份：view 发、application 定义', () => {
    assert.equal(TerritoryUiEvent.ChapterSelect, 'territory:chapter-select');
    assert.notEqual(TERRITORY_EVENTS.STATION_TAP, TerritoryUiEvent.ChapterSelect,
        '两条事件不能撞名：一条带站点、一条开弹窗');
    const map = read(MAP_VIEW_PATH);
    assert.match(map, /EventMgr\.instance\.emit\(TerritoryUiEvent\.ChapterSelect\)/,
        '地图视图没发 ChapterSelect');
});

// ============================================================
// 二、宿主页：三角关闭 + 订阅章节入口
// ============================================================

test('★★★快速寻敌两侧的三角永久隐藏（不再跟着 ready 显隐）', () => {
    const page = read(MAIN_PAGE_PATH);
    const onLoad = page.slice(page.indexOf('onLoad(): void {'), page.indexOf('start(): void {'));
    assert.match(onLoad, /this\.previousChapterButton\.active = false;/);
    assert.match(onLoad, /this\.nextChapterButton\.active = false;/);
    // 🔴 真正让它们"回来"的是渲染回调里那两行 —— 必须没了。
    const render = page.slice(page.indexOf('private onTerritoryRender('));
    const body = render.slice(0, render.indexOf('\n    }'));
    assert.ok(!body.includes('previousChapterButton.active'),
        '`onTerritoryRender` 里又把它显示出来了（三角会重新出现在快速寻敌两侧）');
    assert.ok(!body.includes('nextChapterButton.active'), '同上');
});

test('★★★宿主页订阅「章节入口」事件并复用同一个打开方法', () => {
    const page = read(MAIN_PAGE_PATH);
    const onLoad = page.slice(page.indexOf('onLoad(): void {'), page.indexOf('start(): void {'));
    assert.match(onLoad, /EventMgr\.instance\.on\(TerritoryUiEvent\.ChapterSelect, this\.onOpenChapterSelect, this\);/,
        '没订阅 ⇒ 点章节建筑没反应');
    // 三角与建筑必须开**同一个**弹窗（同一个方法），否则两套 open 迟早不一致。
    assert.match(onLoad, /this\.previousChapterButton\.on\(Button\.EventType\.CLICK, this\.onOpenChapterSelect, this\);/);
    assert.match(onLoad, /this\.nextChapterButton\.on\(Button\.EventType\.CLICK, this\.onOpenChapterSelect, this\);/);
    assert.match(page, /onOpenChapterSelect = \(\): void => \{ void this\.openChapterSelect\(\); \}/);
    assert.match(page, /await ChapterSelectPanel\.open\(\{\s*userData: \{ rows, currentIndex \}, scope, onClose: \(\) => scope\.dispose\(\),\s*\}\)/,
        '章节弹窗必须传入当前章节并在关闭时释放自己的资源作用域');
    // 退出时必须解绑（页面复用 / 重进会叠监听）。
    assert.match(page, /EventMgr\.instance\.offTarget\(this\);/, '`onDestroy` 没解绑事件');
});

test('★章节入口与「快速寻敌」互不干扰：开始按钮仍发 focusLevel', () => {
    const page = read(MAIN_PAGE_PATH);
    const start = page.slice(page.indexOf('private onStartGame(): void {'), page.indexOf('private onTerritoryRender('));
    assert.match(start, /kind: TerritoryIntent\.FocusLevel/, '快速寻敌的行为不该被这次改动碰到');
    assert.ok(!start.includes('ChapterSelect'), '快速寻敌不该去开章节弹窗');
});
