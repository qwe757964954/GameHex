import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { createControllerContext } from './helpers/controller-context';
import { PopupEvent } from '../assets/script/framework/ui/PopupDef';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { GuideEvent, GuideOutput, reportGuideComplete } from '../assets/script/app/guide/application/GuideEvents';
import { COMMON_TEXTS } from '../assets/script/app/common/CommonTexts';
import { TerritoryUiEvent, TerritoryViewEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { GuideMaskType, isGuideBattleOnlyStep, isGuideBattleTutorialStep, isGuideEventStep, resolveGuideMainStepIds } from '../assets/script/app/guide/model/GuideStepConfig';
import { FIRST_TILE_GUIDE_HAND_LIFT, RESCUE_CHEST_GUIDE_HAND_LIFT } from '../assets/script/app/guide/model/GuidePresentation';
import { CHEST_EVENTS } from '../assets/script/app/main/ChestEvents';
import { CHEST_GUIDE_FOCUS, CHEST_GUIDE_STEPS } from '../assets/script/app/main/ChestGuideConfig';
import {
    LINEUP_GUIDE_CARD_FOCUS, LINEUP_GUIDE_FOCUS, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_BOARD,
    LINEUP_GUIDE_STEP_CARD, LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_UNLOCK_FOCUS,
} from '../assets/script/app/guide/model/GuideLineupConfig';
import { GuideIntroPreparation } from '../assets/script/app/guide/application/GuideIntroVideoCoordinator';
import { disabledGuideIntroVideoConfig, shouldPlayGuideIntroVideo } from '../assets/script/core/guide/GuideIntroVideo';

const tick = () => new Promise(resolve => setImmediate(resolve));

/** `guideStep` 表里的步骤顺序（门控按它判「走到第几步」，不比字符串）。 */
// 2026-12-14 删掉 `3-1`（翻第 3 块地）：`2-3` 之后直接接 `4-1`；
// 同一天把「拯救完成」并进 `8-2`（用户拍板，主链尾巴不再有 `6-2`）：
// `6-1 前往救援` → `8-2 解救完成`，`8-1 巡逻宝箱救援` 仍是排在主链之后的旁支。
const GUIDE_STEP_IDS = ['1-1', '1-2', '2-1', '2-2', '2-3',
    '4-1', '4-2', '4-3', '4-4', '4-5', '4-6', '5-1', '5-2', '5-3', '6-1', '8-2'] as const;

/** `MainTaskEntry` 的桩：只需要静态门控与 `refresh()` 两个副作用。 */
class FakeMainTaskEntry {
    static guideUnlocked = true;
}

/** 右上入口排里仍归 `MainTopHudToggle` 管的兄弟节点（招募入口已移到右下角 `BottomHud` 下，随底栏一起门控）。 */
const TOP_ENTRY_SIBLING_NAMES = [
    'EntryBar', 'Friend', 'Mail', 'Rank', 'Invite', 'Arrow',
    'FriendLabel', 'MailLabel', 'RankLabel', 'InviteLabel',
] as const;

interface FixtureOptions {
    withTopToggle?: boolean;
    withTopSiblings?: boolean;
    missingCanvas?: boolean;
    missingView?: boolean;
    startFails?: boolean;
    resolveInRender?: boolean;
    steps?: object[];
    /** 模拟存档恢复后主链停在哪一步（`FakeGuideController.mainStepId` 直接返回它）。 */
    startStepId?: string;
    /** 模拟 `Map/Chest_Rescue` 因前置关卡未通关回退指到前置关卡格（`isGuideFocusLevelFallback`）。 */
    rescueLevelFallback?: boolean;
    /** 救援宝箱格在配表里的引导介绍组（`MainTerritoryMap.rescueIntroGroupOf`）；不传表示页面没配/还没状态。 */
    rescueIntroGroup?: string;
    /** 8-2 收尾奖励调度桩（主界面组合层用：先播解锁弹窗再放行奖励）；不传则保持立即弹。 */
    scheduleFinishReward?: (present: () => void) => void;
    introConfig?: import('../assets/script/core/guide/GuideIntroVideo').GuideIntroVideoConfig;
    introStore?: Record<string, any>;
    introPending?: { stage: 'config' | 'frames' | 'prefab'; request: Promise<unknown> };
    introLaunch?: (input: unknown) => Promise<'ended' | 'skipped' | 'error'>;
    remoteReady?: () => Promise<void>;
    startState?: object;
    /** 构造时就告知地图已经呈现过（对局返回复用保活领地页时用）。 */
    mapPresented?: boolean;
}

function loadMainTopHudToggle() {
    const exports: Record<string, any> = {};
    class FakeComponent {}
    class FakeNode {}
    class FakeButton {
        static EventType = { CLICK: 'click' };
    }
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/main/MainTopHudToggle.ts', 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText, {
        exports,
        require: (path: string) => {
            assert.equal(path, 'cc');
            return {
                _decorator: {
                    ccclass: () => (target: unknown) => target,
                    property: () => () => {},
                },
                Button: FakeButton,
                Component: FakeComponent,
                Node: FakeNode,
            };
        },
    });
    return exports.MainTopHudToggle as new () => Record<string, any>;
}

const RealMainTopHudToggle = loadMainTopHudToggle();

function fixture(
    waitForDialogs = false,
    existingReward = false,
    page: 'battle' | 'card' | 'territory' = 'battle',
    existingGoal = false,
    tabsReady = true,
    mapReady = true,
    opts: FixtureOptions = {},
) {
    class ShowRewardPage {
        /** `GuideComposition.showFinishReward` 主动开窗的参数（§218）。 */
        static opened: object[] = [];
        static open(params: object) { ShowRewardPage.opened.push(params); return Promise.resolve(null); }
    }
    class CardUpgradePage { guideCardId = ''; }
    // 新英雄解锁页 / 布阵弹窗：只做 `instanceof` 与 `popupManager.get` 用（弹窗栈变化由用例驱动）。
    class CardUnlockedPage {}
    class LineupBoardPage {}
    // 领地宝箱演出链路上的两个全屏页 + 演出窗口事件（`GuideComposition` 靠它们判断「该让位」）。
    class TerritoryChestOpenPage {}
    class HeroObtainPage {}
    // 巡逻宝箱面板（救援格）：`6-1` 的焦点格被它盖住时引导要收层。
    // `rescueGuideGroup` 是面板下发的强制介绍台词组（`content.rescueDialogId`），
    // 引导层拿它问「这一格的介绍播过没有」（§213）。
    class TerritoryMonsterBoxPanel { rescueGuideGroup = 'D19'; }
    // 8-2 完成时的系统提示（「引导完成，获得奖励」）：只记文案，不建节点。
    const toasts: string[] = [];
    class Toast { static show(text: string) { toasts.push(text); } }
    // 组合层没有自己的调度器，8-2 的「等奖励演出」兜底是 `setTimeout`。
    // 沙箱里没有宿主计时器（`vm` 的新 context 不带 `setTimeout`）⇒ 注入一套可手动推进的。
    const timers = new Map<number, () => void>();
    let timerSeq = 0;
    const setTimeoutStub = (handler: () => void): number => { timerSeq += 1; timers.set(timerSeq, handler); return timerSeq; };
    const clearTimeoutStub = (id: number): void => { timers.delete(id); };
    let goalRequests = 0, goalCancels = 0, goalCancelled = false;
    let finishGoal!: () => void;
    class MainTaskDetailPage {
        static open() {
            goalRequests++;
            return new Promise<MainTaskDetailPage | null>(resolve => {
                finishGoal = () => {
                    if (goalCancelled) { resolve(null); return; }
                    openedPopups.push(goalPopup);
                    resolve(goalPopup);
                };
            });
        }
    }
    const goalPopup = new MainTaskDetailPage();
    const revealedCards: string[] = [];
    // 卡库拖拽锁的调用轨迹：`CardList/*` 步锁上，切到详情 / 收引导时解开（第 16 条 ③）。
    const scrollLocks: boolean[] = [];
    class CardLineupPage {
        // 真实实现按 `guideCardIndex` 去重（同一个 index 不重复滚动），夹具照抄这个口径，
        // 否则「同一目标被解析多次」会被记成多次展示。
        private guideIndex = '';
        revealGuideCard(id: string) { if (this.guideIndex === id) return; this.guideIndex = id; revealedCards.push(id); }
        setGuideScrollLocked(locked: boolean) { scrollLocks.push(locked); }
    }
    const firstReward = new ShowRewardPage();
    const openedPopups: object[] = existingReward ? [firstReward] : [];
    // ---- GM 调试面板挡在光圈上（用户 12-08：点了没反馈、没有报错）----
    // 夹具只用到两个能力：按 `prefabPath` 认类、按包围盒判「挡没挡住」。
    // 真实 `UITransform` 在沙盒里没有，这里塞一个当 type 用的哨兵类。
    class UITransformStub {}
    let mapFocusBox = { x: 0, y: 0, width: 120, height: 120 };
    let debugPanelBox = { x: 0, y: 0, width: 600, height: 900 };
    const boxHolder = (getBox: () => { x: number; y: number; width: number; height: number }) => ({
        getComponent: (type: unknown) => type === UITransformStub ? { getBoundingBoxToWorld: getBox } : null,
    });
    class FakeDebugPanel {
        static prefabPath = 'ui/gm/GMPanel';
        node = { isValid: true, ...boxHolder(() => debugPanelBox) };
    }
    const debugPanel = new FakeDebugPanel();
    const setPopupOpen = (popup: object, open: boolean) => {
        const index = openedPopups.indexOf(popup);
        if (open && index < 0) openedPopups.push(popup);
        if (!open && index >= 0) openedPopups.splice(index, 1);
        EventMgr.instance.emit(PopupEvent.StackChanged, undefined, popup);
    };
    if (existingGoal) openedPopups.push(goalPopup);
    let finishDialogs!: (value: object) => void;
    const dialogs = waitForDialogs ? new Promise(resolve => { finishDialogs = resolve; })
        : Promise.resolve({ groups: new Map() });
    let destroys = 0, starts = 0, stops = 0, hidden = 0, rendered = 0, taskRefreshes = 0;
    const dismissedHints: string[] = [];
    let renderedFocus = '';
    const notifications: string[] = [];
    let controllerRef: object | null = null;
    const render = (state: object, completedStepId?: string, detachedEnded?: boolean): void => {
        // `detachedEnded` 只在「旁支步播完」那一拍为真：视层据此收层，除非有下一步接上。
        const base = completedStepId ? { kind: 'render', state, completedStepId } : { kind: 'render', state };
        const output = detachedEnded ? { ...base, detachedEnded } : base;
        EventMgr.instance.emit(GuideEvent.Output, output);
    };
    let focus!: (key: string) => { node: object; shape: string; levelFallback?: boolean } | null;
    const anchors = [
        { key: 'Battle/DrawnCard', shownAt: 2, node: { activeInHierarchy: true } },
        { key: 'Battle/DrawnCard', shownAt: 9, node: { activeInHierarchy: false } },
        { key: 'Battle/DrawnCard', shownAt: 4, node: { activeInHierarchy: true } },
        { key: 'CardList/Card_68001', shownAt: 0, node: { activeInHierarchy: true } },
        { key: 'CardDetail/BtnUpgrade', shownAt: 0, node: { activeInHierarchy: true } },
    ];
    const view = {
        node: {
            isValid: true,
            destroy() { destroys++; },
        },
        setFocusProvider(provider: typeof focus) { focus = provider; },
        initialize() {},
        hide() { hidden++; },
        dismissStepHint(stepId: string) { dismissedHints.push(stepId); },
        render(state: { focusNode: string }) {
            rendered++;
            renderedFocus = state.focusNode;
            if (opts.resolveInRender && state.focusNode) focus(state.focusNode);
        },
    };
    // 重登兜底的计数：主界面启动时停在局内步要调一次 `reportBattleGuideSettled`。
    let battleSettled = 0;
    // 战斗宝箱引导 `9-1` 的完成判据（点开宝箱栏）也是走 `reportGuideComplete`。
    let completeReports = 0;
    /** 旁支步进入记录（战斗宝箱 `9-1` → `9-2` 的链式接续靠它验）。 */
    const enters: string[] = [];
    /** 关卡详情弹窗的桩：只用于 `popupManager.get(LevelInfoPanel)` 的 `instanceof` 判据。 */
    class FakeLevelInfoPanel {}

    class FakeGuideController {
        constructor() { controllerRef = this; }
        /** 存档恢复后的主链游标；缺省停首步（不是局内步，不影响既有用例）。 */
        get mainStepId() { return opts.startStepId ?? '1-1'; }
        start() {
            starts++;
            if (!opts.startFails && opts.startState) render(opts.startState);
            return !opts.startFails;
        }
        whenRemoteSettled() { return opts.remoteReady ? opts.remoteReady() : Promise.resolve(); }
        notify(name: string, arg?: string) { notifications.push(arg === undefined ? name : `${name}:${arg}`); }
        enterEvent(stepId: string) { enters.push(stepId); return true; }
        dispose() { stops++; }
    }
    const introLaunchers: Array<{ input: unknown; cancelled: boolean }> = [];
    const introLaunch = opts.introLaunch ?? (() => Promise.resolve('ended' as const));
    const instantiatedNode = {
        isValid: true,
        active: true,
        destroy() { destroys++; },
        getComponent: () => opts.missingView ? null : view,
    };
    // 组合层只调用组件的静态查找口；测试锚点用普通对象时按同一规则匹配。
    class GuideFocusAnchorStub {
        static findIn(root: { getComponentsInChildren: () => Array<{ key: string; shownAt: number; node: { activeInHierarchy: boolean } }> }, key: string) {
            let anchor: { key: string; shownAt: number; node: { activeInHierarchy: boolean } } | null = null;
            for (const item of root.getComponentsInChildren()) {
                if (item.key === key && item.node.activeInHierarchy && (!anchor || item.shownAt > anchor.shownAt)) anchor = item;
            }
            return anchor;
        }
    }
    // 「这句旁支步播过没有」的存档答案（组合层启动时会绑定查询口，真链路读 `playedEventSteps`）。
    const playedEventDialogs = new Set<string>();
    const imports: Record<string, object> = {
        cc: { Prefab: class {}, instantiate: () => instantiatedNode, UITransform: UITransformStub },
        ControllerBase: { ControllerBase },
        DevLog: { devLog: () => {} },
        GuideController: { GuideController: FakeGuideController },
        // 门控按**表序**判「走到第几步」，桩里必须是真实 stepId 序列（第 26 条）。
        GuideLoader: {
            loadGuideIntroConfig: async () => opts.introPending?.stage === 'config'
                ? opts.introPending.request : opts.introConfig ?? disabledGuideIntroVideoConfig(),
            loadGuideIntroSkipFrames: async () => opts.introPending?.stage === 'frames' ? opts.introPending.request : null,
            loadGuideIntroVideoPrefab: async () => opts.introPending?.stage === 'prefab' ? opts.introPending.request : {},
            loadGuideSteps: async () => opts.steps ?? GUIDE_STEP_IDS.map(stepId => ({
                stepId, focusNode: '',
                ...(stepId === '8-2' ? { rewards: [{ resId: 10010, number: 30, pro: 10000 }] } : {}),
            })),
            loadGuideDialog: () => dialogs,
            loadGuidePortraits: async () => new Map(),
            // 选项按钮底图（2026-12-07 分支对话）：桩里没有美术，返回 null ⇒ 按钮退化成纯文字。
            loadGuideOptionButton: async () => null,
        },
        GuideStorageAdapter: { createGuidePersistence: () => ({ store: opts.introStore ?? {}, outbox: {} }) },
        GuideGateway: { GameNetGuideGateway: class {} },
        GuideDialogView: { GuideDialogView: class {} }, GuideFocusAnchor: { GuideFocusAnchor: GuideFocusAnchorStub },
        MainTabHost: { MainTabHost: class {}, MainTab: { Hero: 'hero', Territory: 'territory' } }, FW: { FW: {} },
        CardLineupPage: { CardLineupPage },
        CardUpgradePage: { CardUpgradePage },
        CardUnlockedPage: { CardUnlockedPage },
        LineupBoardPage: { LineupBoardPage },
        // 局内步了结：用真实现会 emit 事件，但这里的控制器是桩；只记调用次数就够验时序。
        // 战斗宝箱引导的链式接续：`9-1` 点开宝箱栏后当场上报 `chestPanelOpened`。
        GuideEvents: { GuideEvent, GuideOutput, reportGuideComplete: () => { completeReports += 1; },
            reportBattleGuideSettled: () => { battleSettled += 1; },
            // 「这句旁支步播过没有」的查询口：组合层启动成功后会绑定它；桩读本用例的存档集合。
            bindGuideEventPlayedQuery: () => {},
            isGuideEventStepPlayed: (dialogId: string) => playedEventDialogs.has(dialogId) },
        // 宝箱栏展开事件与两处焦点 key：用真常量，避免夹具抄一份字符串。
        ChestEvents: { CHEST_EVENTS },
        ChestGuideConfig: { CHEST_GUIDE_FOCUS, CHEST_GUIDE_STEPS },
        GuideLineupConfig: {
            LINEUP_GUIDE_FOCUS, LINEUP_GUIDE_CARD_FOCUS, LINEUP_GUIDE_UNLOCK_FOCUS,
            LINEUP_GUIDE_STEP_CARD, LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_STEP_BACK,
            LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_BOARD,
        },
        MainTopHudToggle: { MainTopHudToggle: RealMainTopHudToggle },
        PopupDef: { PopupEvent }, PopupManager: { PopupManager: { inst: {
            openedPopups,
            get: (type: new () => object) => openedPopups.find(popup => popup instanceof type) ?? null,
            // 调试面板的收起走这条（`dismissDebugPopupOverFocus`）：只移出栈，不再触发事件 ——
            // 真实 `close()` 是异步淡出，夹具里不需要那层时序。
            close(popup: object) {
                const index = openedPopups.indexOf(popup);
                if (index >= 0) openedPopups.splice(index, 1);
            },
            closeByClass(type: new () => object) {
                assert.equal(type, MainTaskDetailPage);
                goalCancels++; goalCancelled = true;
                const index = openedPopups.indexOf(goalPopup);
                if (index >= 0) openedPopups.splice(index, 1);
            },
        } } },
        ShowRewardPage: { ShowRewardPage },
        ShowRewardLauncher: {
            showRewardQueued: (goods: unknown[]) => { ShowRewardPage.open({ userData: { goods } }); },
        },
        MainTaskDetailPage: { MainTaskDetailPage },
        MainTaskEntry: { MainTaskEntry: FakeMainTaskEntry },
        TerritoryChestOpenPage: { TerritoryChestOpenPage },
        // 4-2 的兜底要问「关卡详情面板开着没有」：桩类只做 `instanceof` 用，
        // 面板开没开由 `setPopupOpen(new LevelInfoPanel(), true)` 表达。
        LevelInfoPanel: { LevelInfoPanel: FakeLevelInfoPanel },
        HeroObtainPage: { HeroObtainPage },
        TerritoryMonsterBoxPanel: { TerritoryMonsterBoxPanel },
        TerritoryEvents: { TerritoryUiEvent, TerritoryViewEvent },
        // 8-2 完成时的系统提示（「新手引导完成，获得奖励」）：只记文案，不建节点。
        // 用真常量而不是抄一份字符串 —— 文案通过 CommonTexts 统一暴露给组合层。
        CommonTexts: { COMMON_TEXTS },
        Toast: { Toast },
        // 战场教学（4-3 / 4-4）没有焦点控件，组合层要按步骤 id 把它算成「对局内」——
        // 用真函数，别在夹具里抄一份 id 表。
        GuideStepConfig: { GuideMaskType, isGuideBattleTutorialStep, isGuideBattleOnlyStep,
            // 「这一格有没有强制介绍」按 `triggerType=event` 判，夹具里用真函数别抄一份比较。
            isGuideEventStep, resolveGuideMainStepIds },
        GuidePresentation: { FIRST_TILE_GUIDE_HAND_LIFT, RESCUE_CHEST_GUIDE_HAND_LIFT },
        GuideIntroVideoCoordinator: {
            GuideIntroPreparation: class extends GuideIntroPreparation {
                constructor() {
                    super((handler) => setTimeoutStub(handler) as unknown as ReturnType<typeof setTimeout>,
                        handle => clearTimeoutStub(Number(handle)));
                }
            },
        },
        GuideIntroVideo: { shouldPlayGuideIntroVideo, GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS: 4500 },
        GuideIntroVideoConfig: { GUIDE_INTRO_REMOTE_CHECK_TIMEOUT_MS: 1200 },
        GuideIntroVideoLauncher: {
            GuideIntroVideoLauncher: class {
                input: unknown;
                cancelled = false;
                constructor(input: unknown) {
                    this.input = input;
                    introLaunchers.push(this);
                }
                launch() { return introLaunch(this.input); }
                cancel() { this.cancelled = true; }
            },
        },
    };
    const loadBootstrapHelper = (file: string): Record<string, any> => {
        const helperExports: Record<string, any> = {};
        runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        }).outputText, {
            exports: helperExports,
            console,
            require: (path: string) => {
                const value = imports[path.split('/').pop()!];
                assert.ok(value, `unbound import: ${path}`);
                return value;
            },
        });
        return helperExports;
    };
    imports.GuideFocusResolver = loadBootstrapHelper('assets/script/app/bootstrap/guide/GuideFocusResolver.ts');
    imports.GuideHudGate = loadBootstrapHelper('assets/script/app/bootstrap/guide/GuideHudGate.ts');
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, setTimeout: setTimeoutStub, clearTimeout: clearTimeoutStub, require: (path: string) => {
        const value = imports[path.split('/').pop()!];
        assert.ok(value, `unbound import: ${path}`);
        return value;
    } });
    const cardTab: { parent?: object } = {};
    const territoryTab: { parent?: object } = {};
    // 底栏与页签维持真实父子关系，引导不改变底栏自身的显隐。
    const navBar = { isValid: true, active: true, parent: null as object | null };
    cardTab.parent = navBar;
    territoryTab.parent = navBar;
    // `tabsReady=false` 模拟「刚切回主页、页签还没注册」那几帧（焦点解析必然为空）。
    const tabHost = { isValid: true, navBar,
        getGuideTabNode: (tab: string) => tabsReady ? (tab === 'territory' ? territoryTab : cardTab) : null };
    // 常驻 GM 入口挂在 `Canvas` 上（不在 tab 页里），也压在右上角那一片。
    const gmButton = { name: 'GMButton', isValid: true, active: true, children: [] as object[], parent: null as object | null };
    const procedureNode = { name: 'Procedure', isValid: true, active: true, children: [] as object[], parent: null as object | null };
    const popupNode = { name: 'Popup', isValid: true, active: true, children: [] as object[], parent: null as object | null };
    const canvasChildren: object[] = [procedureNode, popupNode, gmButton];
    const canvas = {
        isValid: true,
        children: canvasChildren,
        addChild(child: object) { canvasChildren.push(child); },
        insertChild(child: object, index: number) { canvasChildren.splice(index, 0, child); },
        getComponentsInChildren: () => anchors,
        getComponentInChildren: () => tabHost,
        getChildByName: (name: string) => name === 'GMButton' ? gmButton : null,
    };
    // 页面里的常驻 HUD：对话步要连它们一起收（顶栏 / 底部挂件 / 快速寻敌）。
    const hudNode = (name: string) => ({ name, isValid: true, active: true, children: [] as object[], parent: null as object | null });
    const topToggle: Record<string, any> | null = opts.withTopToggle ? new RealMainTopHudToggle() : null;
    const topHud = {
        ...hudNode('TopHud'),
        getComponent: (type: unknown) => type === RealMainTopHudToggle ? topToggle : null,
    };
    const bottomHud = hudNode('BottomHud');
    const beginGame = hudNode('BeginGame');
    // 右上入口排（好友 / 邮件 / 排行榜 / 邀请）：4-4 之前要收，但左上玩家卡与资源条要留着。
    const topEntries: Record<string, any> = {};
    const entryNames = (opts.withTopToggle || opts.withTopSiblings) ? TOP_ENTRY_SIBLING_NAMES : (['EntryBar'] as const);
    for (const name of entryNames) {
        const node: Record<string, any> = {
            ...hudNode(name),
            angle: 0,
            on() {},
            off() {},
        };
        topEntries[name] = node;
        topHud.children.push(node);
        node.parent = topHud;
    }
    const entryBar = topEntries.EntryBar;
    if (topToggle) {
        topToggle.entryBar = topEntries.EntryBar;
        topToggle.friend = topEntries.Friend;
        topToggle.mail = topEntries.Mail;
        topToggle.rank = topEntries.Rank;
        topToggle.invite = topEntries.Invite;
        topToggle.friendLabel = topEntries.FriendLabel;
        topToggle.mailLabel = topEntries.MailLabel;
        topToggle.rankLabel = topEntries.RankLabel;
        topToggle.inviteLabel = topEntries.InviteLabel;
        topToggle.arrow = { node: topEntries.Arrow };
        topToggle.onEnable();
    }
    // 任务入口：跟着常驻 HUD 那道闸（4-6 之后）一起露出来，旧 `7-1` 已删。
    // `refresh()` 照抄真实 `applySnapshot` 的显隐口径（`snapshot.visible && guideUnlocked`）：
    // `taskConfigured=false` 模拟「没配任务 / 已领完」⇒ 入口自己关回去，组合层不再代开面板。
    let taskConfigured = true;
    // `refresh()` 真实实现是 `async`（读表 + 读缓存）⇒ 落地前有几帧空窗。`taskRefreshPending`
    // 让夹具停在那一拍，验「解锁那一拍按快照重算一次，不许无脑显示」。
    let taskRefreshPending = false;
    let finishTaskRefresh: (() => void) | null = null;
    const mainTaskEntry = { ...hudNode('MainTaskEntry'),
        getComponent: () => ({ refresh() {
            taskRefreshes += 1;
            if (taskRefreshPending) {
                return new Promise<void>(resolve => {
                    finishTaskRefresh = () => {
                        mainTaskEntry.active = taskConfigured && FakeMainTaskEntry.guideUnlocked;
                        resolve();
                    };
                });
            }
            mainTaskEntry.active = taskConfigured && FakeMainTaskEntry.guideUnlocked;
        } }) };
    bottomHud.children.push(mainTaskEntry);
    // 父子关系要真：`syncDialogHud` 用 `isInsideNode` 判「焦点是不是在这块 HUD 里」，
    // 少了 `parent` 就会把装着焦点的底栏当普通挂件收掉。
    mainTaskEntry.parent = bottomHud;
    const cardPage = new CardLineupPage();
    const arena = {
        name: 'ArenaRoot', isValid: true, active: true, children: [topHud, bottomHud, beginGame],
        scene: { getChildByName: () => opts.missingCanvas ? null : canvas },
        getComponent: (type: unknown) => page === 'card' && type === CardLineupPage ? cardPage : null,
    };
    const mapTile = { activeInHierarchy: true, ...boxHolder(() => mapFocusBox) };
    // 关卡格子上的「1-1」编号气泡：引导要把它和地块一起圈进光圈（第 17 条）。
    const levelBubble = { activeInHierarchy: true };
    // 救援宝箱头顶的「救救我！」气泡：同样挂在 StationBadgeLayer，必须随 extra 并进光圈
    // （2026-12-18 用户截图：6-1 的橙色六边形描边压穿气泡）。
    const rescueBubble = { activeInHierarchy: true };
    let mapFocusQueries = 0;
    // 「焦点在屏幕外 ⇒ 把镜头挪过去」那一次调用：`4-7 关卡预告` 靠它看得到 1-5。
    const mapFocusScrolls: string[] = [];
    const territoryView = page === 'territory' ? {
        getGuideFocusNode: (key: string) => {
            mapFocusQueries += 1;
            return key.startsWith('Map/') ? mapTile : null;
        },
        // 真实实现见 `MainTerritoryMap.getGuideFocusExtraNodes`：关卡步取编号气泡；
        // 6-1 走 `getGuideBubbleNodes` 收该格全部气泡，前置未通关回退到关卡格时取到的是编号气泡。
        getGuideFocusExtraNodes: (key: string) => key.startsWith('Map/Level_') ? [levelBubble]
            : key === 'Map/Chest_Rescue' ? [opts.rescueLevelFallback === true ? levelBubble : rescueBubble] : [],
        isGuideFocusLevelFallback: (key: string) => opts.rescueLevelFallback === true && key === 'Map/Chest_Rescue',
        ensureGuideFocusVisible: (key: string) => { mapFocusScrolls.push(key); },
        // 「等地图首帧」的兜底计时（第 23 条）走领地页的 `Component.scheduleOnce`；夹具什么都不做 ——
        // 真实链路里它 8s 后才补画一次，用例靠显式 `presentMap()` 推动，不靠计时。
        scheduleOnce() {},
        // 关卡预告的镜头占用 / 回位 / 待播判据：本文件不验这三条口径（见 `territory-preview-guide`），
        // 但组合层在 `renderState` / `detachedEnded` 上会调，桩不实现就整文件 TypeError。
        holdPreviewGuideCamera() {},
        restorePreviewGuideCamera() {},
        isPreviewGuidePending: () => false,
        // 真实实现见 `MainTerritoryMap.rescueIntroGroupOf`：按 `chestRescueRules.dialogId` 给组名，
        // 供对局返回重建的 `GuideComposition` 判断「强制介绍已经播过」。
        rescueIntroGroupOf: (key: string) => key.startsWith('Map/Chest') ? (opts.rescueIntroGroup ?? '') : '',
    } : null;
    // 引导只认 MainPage 的 Inspector 绑定，不再按节点名查找。
    const hudRefs: Record<string, any> | null = page === 'battle' ? null : {
        topHud, bottomHud, beginGame, taskEntry: mainTaskEntry,
        topEntries: entryNames.map(name => topEntries[name]),
    };
    const composition = new exports.GuideComposition(createControllerContext(), arena, page === 'battle' ? 'battle' : 'main', territoryView, hudRefs, opts.scheduleFinishReward ?? null, null, opts.mapPresented) as ControllerBase;
    // 真实链路里 `MainTerritoryMap` 首帧成功渲染时才发 `presented`；夹具默认照抄这一拍，
    // 否则领地页上的每条用例都得先「等地图」（第 23 条的新闸门）。
    // `mapReady=false` 用来复现「结算返回、地图还没出来」那一刻。
    if (page === 'territory' && mapReady) {
        setImmediate(() => EventMgr.instance.emit(TerritoryViewEvent.Presented));
    }
    return { composition, anchors, notifications, revealedCards, scrollLocks, cardTab, territoryTab, mapTile, levelBubble, rescueBubble, ShowRewardPage, HeroObtainPage, TerritoryMonsterBoxPanel, LevelInfoPanel: FakeLevelInfoPanel, firstReward, setPopupOpen,
        /** 存档里「这句旁支步播过」的集合（`D19` 之类）。 */
        playedEventDialogs,
        navBar, topHud, bottomHud, beginGame, gmButton, entryBar, topEntries, topToggle, mainTaskEntry,
        canvasChildren, guideNode: instantiatedNode,
        taskRefreshes: () => taskRefreshes,
        taskGuideUnlocked: () => FakeMainTaskEntry.guideUnlocked,
        /** 8-2 对话结束前要压住功能解锁弹窗（`isHoldingFeatureUnlockPopup`）。 */
        holdingFeatureUnlock: () => (composition as unknown as { isHoldingFeatureUnlockPopup(): boolean }).isHoldingFeatureUnlockPopup(),
        mapFocusQueries: () => mapFocusQueries,
        /** 模拟 MainTabsComposition 切页：`GuideComposition.setPageHost` 原地换宿主（不重建引导层）。 */
        setPageHost: () => (composition as unknown as {
            setPageHost(root: object, territory: object | null, refs: object | null, presented?: boolean): void;
        }).setPageHost(arena, territoryView, hudRefs, true),
        /** 组合层调过 `dismissStepHint` 的步（弱引导点击即隐的业务兜底）。 */
        dismissedHints: () => dismissedHints,
        /** 引导为了「让焦点可见」请求过的镜头滚动（每步最多一次）。 */
        mapFocusScrolls: () => mapFocusScrolls,
        /** 模拟「没有可展示的主线任务」：`refresh()` 会把入口关回去。 */
        setTaskConfigured: (value: boolean) => { taskConfigured = value; },
        /** 让 `refresh()` 停在未决状态，模拟「快照还在路上」那几帧。 */
        setTaskRefreshPending: (value: boolean) => { taskRefreshPending = value; },
        finishTaskRefresh: () => {
            finishTaskRefresh?.();
            finishTaskRefresh = null;
        },
        setTaskEntryRef: (node: object | null) => { if (hudRefs) hudRefs.taskEntry = node; },
        /** 模拟 prefab 未回填 Inspector 绑定：所有 HUD 引用都为空。 */
        clearHudRefs: () => {
            if (!hudRefs) return;
            Object.assign(hudRefs, { topHud: null, bottomHud: null, beginGame: null, taskEntry: null, topEntries: [] });
        },
        presentMap: () => EventMgr.instance.emit(TerritoryViewEvent.Presented),
        // GM 调试面板挡光圈：只改包围盒，用例自己决定「挡没挡住」。
        setDebugPanelOpen: (open: boolean) => setPopupOpen(debugPanel, open),
        debugPanelOpen: () => openedPopups.includes(debugPanel),
        setMapFocusBox: (box: { x: number; y: number; width: number; height: number }) => { mapFocusBox = box; },
        setDebugPanelBox: (box: { x: number; y: number; width: number; height: number }) => { debugPanelBox = box; },
        openCard(id: string) {
            const popup = new CardUpgradePage(); popup.guideCardId = id;
            setPopupOpen(popup, true);
            return popup;
        },
        closeCard(popup: CardUpgradePage) {
            setPopupOpen(popup, false);
        },
        /** 新英雄解锁页（0→1 解锁展示）：整屏压在详情页上，引导要整层让位。 */
        openUnlockPage() {
            const popup = new CardUnlockedPage();
            setPopupOpen(popup, true);
            return popup;
        },
        closeUnlockPage(popup: object) { setPopupOpen(popup, false); },
        /** 布阵弹窗：真正打开后才把 `11-4` 的强制步换成 `11-5` 弱引导。 */
        openBoard() {
            const popup = new LineupBoardPage();
            setPopupOpen(popup, true);
            return popup;
        },
        closeBoard(popup: object) { setPopupOpen(popup, false); },
        finishGoal: () => finishGoal(), goalCounts: () => ({ requests: goalRequests, cancels: goalCancels, opened: openedPopups.includes(goalPopup) }),
        reopenGoalManually: () => { openedPopups.splice(openedPopups.indexOf(goalPopup), 1, new MainTaskDetailPage()); },
        finishDialogs: () => finishDialogs({ groups: new Map() }),
        render: (state: object, completedStepId?: string, detachedEnded?: boolean) => render(state, completedStepId, detachedEnded),
        focus: (key: string) => focus(key),
        renderedFocus: () => renderedFocus,
        navVisible: () => navBar.active,
        toasts: () => toasts,
        /** 8-2 完成时主动开的「获得奖励」弹窗参数（§218）。 */
        rewardPopups: () => ShowRewardPage.opened,
        pendingTimers: () => timers.size,
        /** 推进沙箱里的 `setTimeout`（兜底计时）。只跑一次快照，按时序来。 */
        runTimers() {
            const due = [...timers.values()];
            timers.clear();
            for (const handler of due) handler();
        },
        battleSettled: () => battleSettled,
        completeReports: () => completeReports,
        enters: () => enters,
        introLaunchers,
        counts: () => ({ destroys, starts, stops, hidden, rendered }) };
}

test('连点误开的卡牌详情不会挡住选卡引导；关闭后恢复，正确卡就绪才显示升级引导', async () => {
    const f = fixture(false, false, 'card');
    try {
        await tick();
        const select = { finished: false, focusNode: 'CardList/Card_68001', completeCond: 'cardSelected:68001' };
        const upgrade = { finished: false, focusNode: 'CardDetail/BtnUpgrade', completeCond: 'cardLevelUp:68001' };
        f.render(select);
        assert.equal(f.scrollLocks.at(-1), true, '孔挖在某张卡上 ⇒ 卡库列表不许拖');
        const wrong = f.openCard('68012');
        const count = f.counts().rendered;
        reportGuideComplete('cardSelected', '68012');
        assert.equal(f.counts().rendered, count, '错误卡牌在前台时暂停引导，允许返回');
        f.closeCard(wrong);
        assert.equal(f.renderedFocus(), select.focusNode);
        const loading = f.openCard('');
        f.render(upgrade);
        assert.equal(f.scrollLocks.at(-1), false, '切到详情页后把拖拽还回去');
        const waiting = f.counts().rendered;
        loading.guideCardId = '68001';
        reportGuideComplete('cardSelected', '68001');
        assert.equal(f.counts().rendered, waiting + 1);
        assert.equal(f.focus(upgrade.focusNode)?.node, f.anchors[4].node);
        loading.guideCardId = '68012';
        reportGuideComplete('cardSelected', '68012');
        assert.equal(f.counts().rendered, waiting + 1, '详情变成另一张卡时不能继续指向它的升级按钮');
        f.closeCard(loading);
        assert.equal(f.focus(upgrade.focusNode)?.node, f.anchors[3].node, '旧进度或误关详情后可重新选目标卡');
        assert.deepEqual(f.revealedCards, ['68001']);
    } finally { f.composition.dispose(); }
});

test('快速打开的详情早于引导加载完成时，按已就绪的实际卡牌补报选中', async () => {
    const f = fixture(true, false, 'card');
    try {
        f.openCard('68001');
        await tick();
        assert.deepEqual(f.notifications, []);
        f.finishDialogs(); await tick();
        assert.deepEqual(f.notifications, ['pageOpened:card', 'cardSelected:68001']);
    } finally { f.composition.dispose(); }
});

test('回到主页面时先等章节地图首帧，再出卡牌升级引导（第 23 条）', async () => {
    // 结算页点「确定」= 先 `reportGuideComplete('backToMap')` 再 `navigate`（`BattleComposition.onReturnToMain`）
    // ⇒ 主页组合层比领地页早建好几拍，5-1 会浮在一片裸底上开口说话。
    // 现在首帧先压住，等 `MainTerritoryMap` 首次成功渲染的 `presented` 一到再补画一次。
    const f = fixture(false, false, 'territory', false, true, false);
    try {
        await tick();
        const state = { stepId: '5-1', finished: false, focusNode: 'Main/CardEntry', completeCond: 'pageOpened:card', dialogId: 'D07' };
        f.render(state);
        assert.equal(f.counts().rendered, 0, '地图还没画出来就不许出引导（会盖在裸底上开口）');
        f.presentMap();
        assert.equal(f.counts().rendered, 1, '领地页首帧一到必须立刻补画一次，不能等下一次状态变化');
        assert.equal(f.renderedFocus(), 'Main/CardEntry');
        // 幂等：同一个 `presented` 再来一次不许重复画。
        f.presentMap();
        assert.equal(f.counts().rendered, 1);
    } finally { f.composition.dispose(); }
});

test('对局返回复用保活领地页：新建引导直接按已呈现处理，5-1 不再等首帧兜底', async () => {
    // 进入战斗时 MainTabsComposition 释放引导，返回时重建 GuideComposition；领地母页保活后
    // 不会再发一次 `Presented` —— 不把已呈现状态带进新实例，5-1 只能等 8s 兜底
    // （用户：结算返回后卡牌升级引导要等几秒才出来）。
    const f = fixture(false, false, 'territory', false, true, false, { mapPresented: true });
    try {
        await tick();
        const state = { stepId: '5-1', finished: false, focusNode: 'Main/CardEntry', completeCond: 'pageOpened:card', dialogId: 'D09' };
        f.render(state);
        assert.equal(f.counts().rendered, 1, '地图已呈现过 ⇒ 直接出 5-1，不等 Presented / 8s 兜底');
        assert.equal(f.renderedFocus(), 'Main/CardEntry');
    } finally { f.composition.dispose(); }
});

test('对局返回重建引导时，控制器就绪前到账的 patrolChestWon 要补报（打赢 1001 要接 8-2）', async () => {
    // 返回领地那一拍：`resumeAfterBattle` 先 `syncGuideHost` 新建 GuideComposition，
    // 紧接着领地模型恢复存档、`applyStoredBattleResult` 同步上报 `patrolChestWon`（6-1 判据）；
    // 新实例的步骤表 / 引导视图还在异步加载，controller 还没 start —— 不攒着就会把判据丢掉，
    // 表现就是打赢巡逻野怪 1001 后 `8-2`（D20）永远不出现。
    const f = fixture(false, false, 'territory', false, true, true, { mapPresented: true });
    try {
        reportGuideComplete('patrolChestWon');
        for (let i = 0; i < 12 && !f.notifications.length; i += 1) await tick();
        assert.deepEqual(f.notifications, ['patrolChestWon'], '加载完成前的完成上报要在 controller start 后补报一次');
    } finally { f.composition.dispose(); }
});

test('重登落在领地页时，选卡或升级旧进度先指向英雄入口，不用空焦点封住页面', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        for (const focusNode of ['CardList/Card_68001', 'CardDetail/BtnUpgrade']) {
            f.render({ finished: false, focusNode, completeCond: 'cardLevelUp:68001' });
            assert.equal(f.focus(focusNode)?.node, f.cardTab);
        }
    } finally { f.composition.dispose(); }
});

test('解锁分裂菇 + 更换阵容引导（11-1）：领地图上退底栏「英雄」，卡牌页命中分裂菇卡牌单孔锚点', async () => {
    const state = { stepId: LINEUP_GUIDE_STEP_CARD, finished: false, focusNode: LINEUP_GUIDE_CARD_FOCUS,
        completeCond: 'cardSelected:68014', dialogId: 'D21' };
    const territory = fixture(false, false, 'territory');
    try {
        await tick();
        territory.render(state);
        assert.equal(territory.renderedFocus(), 'Main/CardEntry', '激活 332 时人在领地图 ⇒ 手指先指底栏「英雄」页签');
        assert.equal(territory.focus(LINEUP_GUIDE_CARD_FOCUS)?.node, territory.cardTab);
    } finally { territory.composition.dispose(); }

    const card = fixture(false, false, 'card');
    try {
        await tick();
        const sailor = { key: LINEUP_GUIDE_CARD_FOCUS, shownAt: 2, node: { activeInHierarchy: true } };
        card.anchors.push(sailor);
        card.render(state);
        assert.equal(card.renderedFocus(), LINEUP_GUIDE_CARD_FOCUS, '卡牌页上焦点就是分裂菇卡牌');
        const target = card.focus(LINEUP_GUIDE_CARD_FOCUS);
        assert.equal(target?.node, sailor.node);
        assert.equal(target?.holes, undefined, '单孔：只高亮分裂菇卡牌，不再顺带挖「队伍编辑」');
        assert.equal(target?.hand, undefined, '没配第二孔 / 手指标，手指自然落在主焦点（分裂菇卡）');
        assert.deepEqual(card.revealedCards, ['68014'], '卡库是虚拟列表 ⇒ 先把分裂菇卡滚进视口建出槽位');
    } finally { card.composition.dispose(); }

    const loading = fixture(false, false, 'card');
    try {
        await tick();
        loading.render(state);
        const target = loading.focus(LINEUP_GUIDE_CARD_FOCUS);
        assert.equal(target, null, '分裂菇卡槽位还没建好时不硬指别的节点（卡库滚出后重画再高亮）');
        assert.deepEqual(loading.revealedCards, ['68014'], '卡牌锚点没建好也要继续请求滚动');
    } finally { loading.composition.dispose(); }
});

test('切页 setPageHost 先把当前步台词收起再重画：6-1 的 D12 跨页回领地不再挂一遍（12-15 重复对话）', async () => {
    // 合并 SVN 后主界面切 Tab 原地复用 GuideComposition / GuideDialogView（不再重建），
    // 同一步重画会保留未收起的台词条 ⇒ 卡牌页上的 D12 切到领地页仍挂在屏幕上。切页必须先 hide。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue',
            completeCond: 'patrolChestWon', dialogId: 'D12' });
        const hiddenBefore = f.counts().hidden;
        const renderedBefore = f.counts().rendered;
        f.setPageHost();
        assert.equal(f.counts().hidden, hiddenBefore + 1, '切页先 hide：断点按「已收起」记下，旧页台词条不能带进新页');
        assert.equal(f.counts().rendered, renderedBefore + 1, '再按新宿主重画同一步（只恢复光圈 / 手指指引）');
    } finally { f.composition.dispose(); }
});

test('切页 setPageHost：换阵引导落回卡牌页 / 详情页保留台词条同步高亮，离开才收起', async () => {
    // 用户 2026-12-16：「这句话没有同步在英雄界面和挖孔高亮同步展示，现在只展示了挖孔高亮」。
    // §232 拆段后 11-1~11-4 仍是跨页指路的强制步（卡牌页 → 详情页 → 卡牌页）：
    // 落回这些页面时台词条要继续和挖孔一起展示；只有其余页 / 其余步才按 6-1 D12 的口径先 hide 收起。
    const states = [
        { stepId: LINEUP_GUIDE_STEP_CARD, finished: false, focusNode: LINEUP_GUIDE_CARD_FOCUS,
            completeCond: 'cardSelected:68014', dialogId: 'D21' },
        { stepId: LINEUP_GUIDE_STEP_UNLOCK, finished: false, focusNode: 'CardDetail/BtnUpgrade',
            completeCond: 'cardLevelUp:68014', dialogId: 'D22' },
        { stepId: LINEUP_GUIDE_STEP_BACK, finished: false, focusNode: 'CardDetail/Back',
            completeCond: 'cardDetailBackTapped:68014', dialogId: 'D23' },
        { stepId: LINEUP_GUIDE_STEP_EDIT, finished: false, focusNode: LINEUP_GUIDE_FOCUS,
            completeCond: 'teamEditTapped', dialogId: 'D24' },
    ];
    const card = fixture(false, false, 'card');
    try {
        await tick();
        card.anchors.push({ key: LINEUP_GUIDE_CARD_FOCUS, shownAt: 2, node: { activeInHierarchy: true } });
        for (const state of states) {
            card.render(state);
            const hiddenBefore = card.counts().hidden;
            const renderedBefore = card.counts().rendered;
            card.setPageHost();
            assert.equal(card.counts().hidden, hiddenBefore,
                `落回卡牌 / 详情页不许收起 ${state.stepId}/${state.dialogId} 台词条（它要和挖孔一起展示）`);
            assert.equal(card.counts().rendered, renderedBefore + 1, '原地重画同一步，孔 / 光圈 / 手指改指新页面');
        }
    } finally { card.composition.dispose(); }

    const territory = fixture(false, false, 'territory');
    try {
        await tick();
        territory.render(states[0]);
        const hiddenBefore = territory.counts().hidden;
        territory.setPageHost();
        assert.equal(territory.counts().hidden, hiddenBefore + 1, '不在卡牌页时仍按旧口径先 hide 收起台词条');
    } finally { territory.composition.dispose(); }
});

test('解锁分裂菇 + 更换阵容分段接续（11-1~11-5）：同拍换段，跨解锁页 / 布阵弹窗再进', async () => {
    const card = fixture(false, false, 'card');
    try {
        await tick();
        const mainDone = { stepId: '', finished: true, focusNode: '', completeCond: '' };
        const stCard = { stepId: LINEUP_GUIDE_STEP_CARD, finished: false, focusNode: LINEUP_GUIDE_CARD_FOCUS,
            completeCond: 'cardSelected:68014', dialogId: 'D21' };
        card.render(stCard);

        // 11-1 完成（点了分裂菇卡）→ 同拍接 11-2（详情页解锁按钮），中间不收层。
        const hiddenAtStart = card.counts().hidden;
        card.render(mainDone, LINEUP_GUIDE_STEP_CARD, true);
        assert.deepEqual(card.enters(), [LINEUP_GUIDE_STEP_UNLOCK], '点分裂菇卡完成 11-1 同拍接 11-2');
        assert.equal(card.counts().hidden, hiddenAtStart, '接上了就不收层');

        // 11-2 只认分裂菇这张卡的详情弹窗：别的卡在前台时暂停，不把解锁按钮硬指上去。
        const upgrade = card.openCard('68014');
        const stUnlock = { stepId: LINEUP_GUIDE_STEP_UNLOCK, finished: false, focusNode: 'CardDetail/BtnUpgrade',
            completeCond: 'cardLevelUp:68014', dialogId: 'D22' };
        let rendered = card.counts().rendered;
        card.render(stUnlock);
        assert.equal(card.counts().rendered, rendered + 1, '同一张卡的详情在前台照常画 11-2');
        const wrong = card.openCard('68012');
        rendered = card.counts().rendered;
        let hidden = card.counts().hidden;
        card.render(stUnlock);
        assert.equal(card.counts().rendered, rendered, '别的卡详情在前台时暂停 11-2');
        assert.equal(card.counts().hidden, hidden + 1, '暂停时整层收起');
        card.closeCard(wrong);

        // 11-2 完成 → 先收层，等新英雄解锁页关掉才接 11-3（不能抢跑把遮罩压在解锁页上）。
        card.render(mainDone, LINEUP_GUIDE_STEP_UNLOCK, true);
        assert.deepEqual(card.enters(), [LINEUP_GUIDE_STEP_UNLOCK], '解锁页还没关不抢跑 11-3');
        const unlock = card.openUnlockPage();
        rendered = card.counts().rendered;
        hidden = card.counts().hidden;
        card.render(stUnlock);
        assert.equal(card.counts().rendered, rendered, '解锁页整屏在前台时引导层不画');
        assert.equal(card.counts().hidden, hidden + 1, '解锁页一打开就整层收起（holeLock 遮罩不能挡住关闭点击）');
        card.closeUnlockPage(unlock);
        assert.deepEqual(card.enters(), [LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_STEP_BACK],
            '解锁页关闭后才接 11-3（详情页返回按钮）');

        const stBack = { stepId: LINEUP_GUIDE_STEP_BACK, finished: false, focusNode: 'CardDetail/Back',
            completeCond: 'cardDetailBackTapped:68014', dialogId: 'D23' };
        rendered = card.counts().rendered;
        card.render(stBack);
        assert.equal(card.counts().rendered, rendered + 1, '11-3 落回同一张卡的详情页照常画返回按钮');

        // 11-3 完成 → 同拍接 11-4（回卡牌页点队伍编辑）。
        card.render(mainDone, LINEUP_GUIDE_STEP_BACK, true);
        assert.deepEqual(card.enters(),
            [LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_EDIT],
            '点返回完成 11-3 同拍接 11-4');

        card.closeCard(upgrade);
        const stEdit = { stepId: LINEUP_GUIDE_STEP_EDIT, finished: false, focusNode: LINEUP_GUIDE_FOCUS,
            completeCond: 'teamEditTapped', dialogId: 'D24' };
        rendered = card.counts().rendered;
        card.render(stEdit);
        assert.equal(card.counts().rendered, rendered + 1, '11-4 回到卡牌页画「队伍编辑」单孔');

        // 11-4 完成 → 等布阵弹窗真的打开才切 11-5 弱引导。
        card.render(mainDone, LINEUP_GUIDE_STEP_EDIT, true);
        assert.deepEqual(card.enters(),
            [LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_EDIT],
            '布阵弹窗没开不抢跑 11-5');
        const board = card.openBoard();
        assert.deepEqual(card.enters(),
            [LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_BOARD],
            '布阵弹窗打开后进入 11-5 弱引导');
        const stBoard = { stepId: LINEUP_GUIDE_STEP_BOARD, finished: false, focusNode: '',
            completeCond: 'lineupCardDeployed', dialogId: 'D25', maskType: GuideMaskType.None };
        rendered = card.counts().rendered;
        card.render(stBoard);
        assert.equal(card.counts().rendered, rendered + 1, '11-5 弱引导在布阵弹窗打开到一半时就该出台词条');
        card.closeBoard(board);
    } finally { card.composition.dispose(); }
});

test('解锁分裂菇：详情页不在前台时 CardDetail/Back 焦点退回分裂菇卡，其他卡详情不接手', async () => {
    const card = fixture(false, false, 'card');
    try {
        await tick();
        const sailor = { key: LINEUP_GUIDE_CARD_FOCUS, shownAt: 2, node: { activeInHierarchy: true } };
        card.anchors.push(sailor);
        const stBack = { stepId: LINEUP_GUIDE_STEP_BACK, finished: false, focusNode: 'CardDetail/Back',
            completeCond: 'cardDetailBackTapped:68014', dialogId: 'D23' };
        card.render(stBack);
        assert.equal(card.renderedFocus(), LINEUP_GUIDE_CARD_FOCUS, '详情页关了就退回卡牌页的分裂菇卡');
        assert.equal(card.focus('CardDetail/Back')?.node, sailor.node);

        const upgrade = card.openCard('68014');
        card.render(stBack);
        assert.equal(card.renderedFocus(), 'CardDetail/Back', '同一张卡详情在前台时保留返回按钮焦点');
        const wrong = card.openCard('68012');
        const rendered = card.counts().rendered;
        card.render(stBack);
        assert.equal(card.counts().rendered, rendered, '别的卡详情在前台时 11-3 让位');
        card.closeCard(wrong);
        card.closeCard(upgrade);
    } finally { card.composition.dispose(); }
});

test('删除任务引导后：任务入口不再等某一步，4-6 之后跟常驻 HUD 一起放开', async () => {
    // 用户 2026-12-14「删除任务引导」：旧 `7-1`（高亮任务入口 + 代开主线面板）整步删掉，
    // 入口的静态门控挂到常驻 HUD 同一道闸上，没有单独的「引导玩家去点任务」这一拍了。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue',
            completeCond: 'patrolChestWon', dialogId: 'D12' });
        assert.equal(f.mainTaskEntry.active, true, '4-6 之后入口就在，不再有单独的「点任务」那一步');
        assert.equal(f.taskGuideUnlocked(), true);
        assert.equal(f.goalCounts().requests, 0, '入口能立起来就绝不代开主线面板');
        // 救出艾莉丝回主界面：底栏与入口都跟着常驻 HUD 走，没有兜底步可等。
        f.render({ stepId: '8-2', finished: false, focusNode: '', completeCond: 'click' });
        assert.equal(f.bottomHud.active, true, '底栏同样跟着常驻 HUD 走');
        assert.equal(f.mainTaskEntry.active, true);
    } finally { f.composition.dispose(); }
});

test('入口解锁那一拍重读一次快照，快照没回来也不挡玩家', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ stepId: '4-5', finished: false, focusNode: 'Battle/DrawnCard' });
        assert.equal(f.mainTaskEntry.active, false, '4-6 之前收着');
        assert.equal(f.taskGuideUnlocked(), false, '静态门控同步（页面重建后也守得住）');
        // 快照还在路上：真实链路 `MainTaskEntry.refresh()` 是 async（读表 + 读缓存）。
        f.setTaskRefreshPending(true);
        f.render({ stepId: '5-1', finished: false, focusNode: 'Main/CardEntry',
            completeCond: 'pageOpened:card', dialogId: 'D09' });
        assert.equal(f.taskRefreshes(), 1, '解锁时重读一次快照（入口可能没配任务，不能无脑打开）');
        assert.equal(f.taskGuideUnlocked(), true);
        f.finishTaskRefresh();
        await tick();
        assert.equal(f.mainTaskEntry.active, true, '快照落地后按自己的口径显示');
        // 引导结束：静态门控保持解锁，显隐交回快照（不再由引导压着）。
        f.render({ stepId: '', finished: true, focusNode: '', completeCond: '' });
        assert.equal(f.taskGuideUnlocked(), true);
        assert.equal(f.bottomHud.active, true, '结束时底栏还回去');
    } finally { f.composition.dispose(); }
});

test('Inspector 引用缺失时 fail-closed：不会再按节点名兜底解析', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.clearHudRefs();
        assert.equal(f.focus('Main/TaskEntry'), null, '未绑定就没有焦点');
        f.render({ finished: false, stepId: '2-3', focusNode: '' });
        assert.equal(f.beginGame.active, true, '未绑定的节点不会被按名找到并收起');
        assert.equal(f.mainTaskEntry.active, true, '任务入口同样不按名回退');
        assert.equal(f.entryBar.active, true, '右上入口排没有绑定就不动');
        assert.equal(f.navVisible(), false, '导航仍走 MainTabHost，不受 HUD 绑定影响');
    } finally { f.composition.dispose(); }
});

// 第 27 条补丁 B：`8-2`（救出艾莉丝）那一拍既要播开箱演出、英雄获得页，又要弹统一奖励弹窗。
// 这三段都是回包到了才开始演的，老口径一上报就把演出窗口关掉 ⇒ 光圈、台词、手指整个压在粒子上。
const REWARD_HOLD_STATE = { stepId: '8-2', finished: false, focusNode: '',
    completeCond: 'click' };
const presenting = (playing: boolean) => EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing });

const openRewardPopup = (f: ReturnType<typeof fixture>): object => {
    const popup = new f.ShowRewardPage();
    f.setPopupOpen(popup, true);
    return popup;
};

test('8-2 要等救援奖励演出播完才出场（演出窗口开→关之后）', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.counts().rendered, 0, '奖励还在演就不许出场 —— 编辑器和台词会压在奖励上');
        // 奖励到账 ⇒ 领地页开演出窗口（开箱粒子起播）
        presenting(true);
        assert.equal(f.counts().rendered, 0, '窗口开着 = 还在演');
        // 粒子演完 ⇒ 领地页按动画时长收窗
        presenting(false);
        assert.equal(f.counts().rendered, 1, '演完立刻出场，不用等兜底计时');
        assert.equal(f.renderedFocus(), '', '8-2 没有焦点控件，只剩台词那一层');
        assert.equal(f.pendingTimers(), 0, '正常放行之后兜底计时必须摘掉');
        // 放行是一次性的：后面再渲染同一步（含别的演出收窗）不许把它按回去。
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.counts().rendered, 2, '出场过就不再按住 —— 否则台词会从第一句重播');
    } finally { f.composition.dispose(); }
});

test('奖励比引导推进先到（8-2 出场时窗口已经开着）时，同样等它关', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        presenting(true);
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.counts().rendered, 0, '进场时窗口已开 ⇒ 当成已经见过，接着等它关');
        presenting(false);
        assert.equal(f.counts().rendered, 1);
    } finally { f.composition.dispose(); }
});

test('这一段没给奖励（演出窗口一直没开）时，兜底计时到点也要把 8-2 放出来', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.counts().rendered, 0);
        assert.equal(f.pendingTimers(), 1, '按住期间必须挂着一条兜底计时');
        f.runTimers();
        assert.equal(f.counts().rendered, 1, '不能为了等演出把最后一步永久按住');
    } finally { f.composition.dispose(); }
    assert.equal(f.pendingTimers(), 0, '销毁后不许留悬挂计时');
});

// 2026-11-19：救出艾莉丝这一拍除了粒子，还会弹「获得英雄」页与「奖励领取」弹窗
// （宝箱链路先过英雄页）。粒子演完 ≠ 奖励看完。
test('8-2 要等奖励领取弹窗关掉才出场（粒子演完、弹窗还开着 → 继续等）', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.counts().rendered, 0);
        presenting(true);
        const popup = openRewardPopup(f);
        assert.equal(f.counts().rendered, 0, '弹窗一开就接管画面，引导层让位');
        // 统一奖励弹窗 `enabled` 时领地页那一手 `ChestPresentation` 就收了（粒子那一段结束）。
        presenting(false);
        assert.equal(f.counts().rendered, 0, '还有弹窗开着 ⇒ 8-2 不许在弹窗底下开口');
        f.setPopupOpen(popup, false);
        assert.equal(f.counts().rendered, 1, '弹窗关掉才出场');
        assert.equal(f.renderedFocus(), '');
        assert.equal(f.pendingTimers(), 0, '放行之后兜底计时必须摘掉');
    } finally { f.composition.dispose(); }
});

test('救援链（粒子 → 获得英雄 → 统一奖励）全程按住，最后一个弹窗关掉才出场', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        presenting(true);
        // 开箱粒子演完 ⇒ 交组合层弹「获得英雄」，这一拍 `ChestPresentation` 仍是开着。
        const hero = new f.HeroObtainPage();
        f.setPopupOpen(hero, true);
        assert.equal(f.counts().rendered, 0, '英雄页也是奖励页，同样要等');
        f.setPopupOpen(hero, false);
        assert.equal(f.counts().rendered, 0, '英雄页关了不等于看完了 —— 后面还有统一奖励弹窗');
        // 统一奖励弹窗上台 ⇒ 领地页收窗；它关掉，整段才算走完。
        const reward = openRewardPopup(f);
        presenting(false);
        assert.equal(f.counts().rendered, 0);
        f.setPopupOpen(reward, false);
        assert.equal(f.counts().rendered, 1, '最后一个弹窗关掉才出场');
    } finally { f.composition.dispose(); }
});

// 2026-11-24：底栏切到别的 tab 时 `MainTabHost.mountPage` 会把整页换掉、组合层重建。
// `8-2` 没有焦点控件，在非领地页上硬画出来只有全屏 Blocker、没有孔（画面卡死）
// ⇒ `finishOffStage` 直接判「这一页演不了收尾」，把层收掉。
test('8-2 在别的 tab（不是领地页）上根本不弹：这一页演不了收尾，弹出来就是一整块点不动的 Blocker', async () => {
    const f = fixture(false, false, 'card');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.counts().rendered, 0, '卡牌页上没有领地焦点 ⇒ 不许硬画');
        assert.equal(f.pendingTimers(), 0, '也不许占住「等奖励」的兜底 —— 回到领地要重新武装');
        // 奖励照常在别的 tab 上弹（那是全局的），但它不该把引导层拉起来。
        const popup = openRewardPopup(f);
        presenting(true);
        presenting(false);
        assert.equal(f.counts().rendered, 0);
        f.setPopupOpen(popup, false);
        assert.equal(f.counts().rendered, 0, '弹窗关掉也不许在非领地页触发收尾');
    } finally { f.composition.dispose(); }
});

test('同一份 8-2 状态：卡牌页让位、回到领地页才等奖励并出场', async () => {
    const card = fixture(false, false, 'card');
    const territory = fixture(false, false, 'territory');
    try {
        await tick();
        card.render(REWARD_HOLD_STATE);
        assert.equal(card.counts().rendered, 0);
        // 切回领地页 = 旧页销毁 + 新组合层（夹具里用另一个 fixture 表达）。
        territory.render(REWARD_HOLD_STATE);
        assert.equal(territory.counts().rendered, 0, '回来仍要先等奖励');
        assert.equal(territory.pendingTimers(), 1, '领地页才挂兜底');
        presenting(true);
        presenting(false);
        assert.equal(territory.counts().rendered, 1, '奖励看完就出场');
    } finally {
        card.composition.dispose();
        territory.composition.dispose();
    }
});

test('奖励弹窗开着时兜底计时不许挂（2.6s 到点会把 8-2 放到弹窗底下）', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.pendingTimers(), 1, '还没动静 ⇒ 挂着兜底');
        const popup = openRewardPopup(f);
        assert.equal(f.pendingTimers(), 0, '弹窗一开就把兜底摘掉 —— 玩家可能看十几秒');
        f.runTimers();
        assert.equal(f.counts().rendered, 0, '摘掉的兜底不许还能把这一步放出来');
        f.setPopupOpen(popup, false);
        assert.equal(f.counts().rendered, 1);
    } finally { f.composition.dispose(); }
    assert.equal(f.pendingTimers(), 0, '销毁后不许留悬挂计时');
});

test('8-2 真实完成那一下按 rewardJson 主动弹【获得奖励】弹窗，重复播报或引导走完后再开面板不重弹', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        const doneState = { stepId: '', finished: true, focusNode: '', completeCond: '' };
        // 非 8-2 完成事件不应触发奖励弹窗。
        f.render(REWARD_HOLD_STATE, '6-1');
        assert.deepEqual(f.rewardPopups(), []);
        // 8-2 真实完成时 Controller 通过 Output.completedStepId 通知。
        f.render(doneState, '8-2');
        const opened = f.rewardPopups() as { userData?: { goods?: { resId: number; number: number }[] } }[];
        assert.equal(opened.length, 1, '奖励明细取该步 rewardJson（8-2 = 10010 ×30），主动弹「获得奖励」窗');
        const goods = opened[0]?.userData?.goods;
        assert.equal(goods?.length, 1);
        assert.equal(goods?.[0]?.resId, 10010);
        assert.equal(goods?.[0]?.number, 30);
        // 重登续同步或重开任务面板都不许再次弹窗。
        f.render(doneState);
        reportGuideComplete('pageOpened', 'task');
        assert.equal(f.rewardPopups().length, 1, '引导走完后再开任务面板或重渲染不许再弹');
        assert.deepEqual(f.toasts(), [], '正常开窗时不再补 Toast');
    } finally { f.composition.dispose(); }
});

test('★8-2 完成时奖励弹窗交给主界面调度：解锁弹窗（含飞行）播完放行后才弹', async () => {
    const pending: (() => void)[] = [];
    const f = fixture(false, false, 'territory', false, true, true, {
        scheduleFinishReward: (present) => { pending.push(present); },
    });
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        assert.equal(f.holdingFeatureUnlock(), true, '8-2 对话/演出没结束 ⇒ 功能解锁弹窗先压住');
        const doneState = { stepId: '', finished: true, focusNode: '', completeCond: '' };
        f.render(doneState, '8-2');
        assert.equal(f.holdingFeatureUnlock(), false, '8-2 对话结束 ⇒ 解锁弹窗可以弹了');
        assert.equal(pending.length, 1, '8-2 完成那一拍把奖励展示交给调度者');
        assert.deepEqual(f.rewardPopups(), [], '解锁弹窗还没播完，引导奖励弹窗不许抢先');
        // 解锁弹窗关闭（图标已经飞到底栏）后调度者放行 ⇒ 才弹引导奖励。
        pending[0]();
        assert.equal(f.rewardPopups().length, 1, '放行后按 rewardJson 弹「获得奖励」窗');
        assert.deepEqual(f.toasts(), [], '正常开窗不补 Toast');
    } finally { f.composition.dispose(); }
});

test('8-2 完成后调度放行前销毁引导：迟到的奖励回调不再弹窗', async () => {
    const pending: (() => void)[] = [];
    const f = fixture(false, false, 'territory', false, true, true, {
        scheduleFinishReward: (present) => { pending.push(present); },
    });
    try {
        await tick();
        f.render(REWARD_HOLD_STATE);
        const doneState = { stepId: '', finished: true, focusNode: '', completeCond: '' };
        f.render(doneState, '8-2');
        f.composition.dispose();
        pending[0]();
        assert.deepEqual(f.rewardPopups(), [], '引导已释放，迟到的回调不再弹奖励窗');
    } finally { f.composition.dispose(); }
});

test('8-2 完成但表里没配奖励 / 弹窗打开失败 ⇒ 退回【新手引导完成，获得奖励】Toast', async () => {
    const f = fixture(false, false, 'territory', false, true, true, {
        steps: GUIDE_STEP_IDS.map(stepId => ({ stepId, focusNode: '' })),
    });
    try {
        await tick();
        const doneState = { stepId: '', finished: true, focusNode: '', completeCond: '' };
        f.render(doneState, '8-2');
        assert.deepEqual(f.rewardPopups(), []);
        assert.deepEqual(f.toasts(), [COMMON_TEXTS.guideFinishRewardTip]);
        assert.equal(COMMON_TEXTS.guideFinishRewardTip, '新手引导完成，获得奖励');
    } finally { f.composition.dispose(); }
});


test('进入英雄卡牌页或从该页恢复时，在引导启动后推进进入卡牌页步骤', async () => {
    for (const delayed of [false, true]) {
        const f = fixture(delayed, false, 'card');
        try {
            await tick();
            if (delayed) {
                assert.deepEqual(f.notifications, []);
                f.finishDialogs();
                await tick();
            }
            assert.equal(f.counts().starts, 1);
            assert.deepEqual(f.notifications, ['pageOpened:card']);
            assert.equal(f.focus('CardList/Card_68001')?.node, f.anchors[3].node);
            assert.deepEqual(f.revealedCards, ['68001']);
        } finally { f.composition.dispose(); }
    }
});

test('领地页不误报进入卡牌页，卡牌页加载中退出也不上报', async () => {
    const territory = fixture(false, false, 'territory');
    const card = fixture(true, false, 'card');
    try {
        await tick();
        assert.deepEqual(territory.notifications, []);
        card.composition.dispose();
        card.finishDialogs();
        await tick();
        assert.deepEqual(card.notifications, []);
        assert.equal(card.counts().starts, 0);
    } finally { territory.composition.dispose(); card.composition.dispose(); }
});

test('战斗装配只显示战斗步骤，当前卡牌取最新的有效展示节点，退出释放控制器', async () => {
    const f = fixture();
    try {
        await tick();
        assert.deepEqual(f.notifications, ['battleEntered']);
        f.render({ finished: false, focusNode: 'Map/Tile_1' });
        f.render({ finished: false, focusNode: 'Battle/DrawnCard' });
        f.render({ finished: false, focusNode: 'BattleResult/BtnOk' });
        assert.equal(f.counts().hidden, 1);
        assert.equal(f.counts().rendered, 2);
        assert.equal(f.focus('Battle/DrawnCard')?.node, f.anchors[2].node);
        assert.equal(f.focus('Battle/Unknown'), null);
    } finally { f.composition.dispose(); }
    assert.equal(f.counts().stops, 1);
    assert.equal(f.counts().destroys, 1);
});

test('4-6 前引导对话收起页面挂件与底栏；4-6 后常驻 HUD 解锁，引导不再收起底栏（6-1 回领地可见）', async () => {
    const f = fixture(false, false, 'territory');
    // 第 5 位是 `Canvas/GMButton`：常驻调试入口，按 GMManager 的契约「所有界面都可见」，
    // 不参与任何 HUD 门控 ⇒ 这一位恒为 `true`。
    const hud = () => [f.topHud.active, f.bottomHud.active, f.beginGame.active, f.navBar.active, f.gmButton.active];
    try {
        await tick();
        const tile = { stepId: '2-1', finished: false, focusNode: 'Map/Tile_1', completeCond: 'tileFlipped', dialogId: 'D03' };
        f.render(tile);
        // 4-6 之前只留引导 UI：底栏也一起收（用户第 1 条「从第一句台词开始就隐藏底部菜单栏」）。
        assert.deepEqual(hud(), [false, false, false, false, true],
            '地图焦点步骤同样收底栏（GM 入口不参与）');
        // 纯引导步（没有台词、只出手指）：4-6 前仍是「只留引导 UI」，不把挂件放回去。
        f.render({ ...tile, dialogId: '' });
        assert.deepEqual(hud(), [false, false, false, false, true], '无台词但仍有焦点 ⇒ 照样收');
        f.render({ ...tile, dialogId: '', focusNode: '' });
        assert.deepEqual(hud(), [true, false, false, false, true], '4-6 前门控仍压着底栏，只放回 TopHud');
        // 4-6 后常驻 HUD 已解锁：5-1 焦点在英雄页签、6-1 回领地（D12 已在卡牌页收掉，只剩手指）
        // 都不要再把底栏 / 挂件收起 —— 玩家要看到底部菜单栏（此时角色页签还挂锁）。
        f.render({ stepId: '5-1', finished: false, focusNode: 'Main/CardEntry', completeCond: 'pageOpened:card', dialogId: 'D10' });
        assert.deepEqual(hud(), [true, true, true, true, true], '4-6 后 HUD 解锁，焦点在底栏时全保留');
        f.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue', completeCond: 'patrolChestWon', dialogId: 'D12' });
        assert.deepEqual(hud(), [true, true, true, true, true], '6-1 回领地必须展示底部菜单栏');
    } finally { f.composition.dispose(); }
    assert.deepEqual(hud(), [true, true, true, true, true], '引导装配销毁后 HUD 必须还回来');
});

test('回到主页落在 5-1 时，底栏先正常露出：锚点还没注册也不收它', async () => {
    // 切回主页那几帧 `MainTabHost` 还没注册页签 ⇒ 焦点解析为空。
    // 老口径「焦点为空就把底栏当普通 HUD 收掉」会让玩家看不到底栏、也没得点；
    // 现在只要本步焦点是 `Main/*`，底栏一律留着，等锚点就位光圈自己挖出来。
    const f = fixture(false, false, 'card', false, false);
    try {
        await tick();
        f.render({ finished: false, focusNode: 'Main/CardEntry', completeCond: 'pageOpened:card', dialogId: 'D10' });
        assert.equal(f.navVisible(), true, '底栏不能被收起');
        assert.equal(f.focus('Main/CardEntry'), null, '此时确实还没有锚点');
    } finally { f.composition.dispose(); }
});

test('回地图点救援宝箱：别的页先高亮领地页签，回到领地后恢复原格子焦点', async () => {
    const state = { stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue', completeCond: 'patrolChestWon', dialogId: 'D12' };
    const card = fixture(false, false, 'card');
    try {
        await tick();
        card.render(state);
        assert.equal(card.renderedFocus(), 'Main/TerritoryEntry');
        assert.equal(card.focus(card.renderedFocus())?.node, card.territoryTab);
        assert.equal(card.focus(card.renderedFocus())?.shape, 'rect');
        assert.equal(card.navVisible(), true);
        assert.equal(state.focusNode, 'Map/Chest_Rescue', '展示转换不得改写原步骤');
    } finally {
        card.composition.dispose();
    }
    const territory = fixture(false, false, 'territory');
    try {
        await tick();
        territory.render(state);
        assert.equal(territory.renderedFocus(), state.focusNode);
        assert.equal(territory.focus(state.focusNode)?.node, territory.mapTile);
        assert.equal(territory.focus(state.focusNode)?.shape, 'hex');
    } finally {
        territory.composition.dispose();
    }
});

test('巡逻宝箱面板盖住救援格时引导整层让位：气泡与手指不许压在面板上再来一遍', async () => {
    // 现场（用户 2026-12-14）：点 267 之前地图上有「点击打开宝箱」气泡 + 手指（截图一），
    // 点开面板后同一颗气泡和手指还浮在面板里（截图二）—— 同一句提示挨两遍。
    // 面板把那张格子整个盖住，光圈 / 手指 / 气泡跟着地图节点画 ⇒ 只能压在面板上。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        const state = { stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue', completeCond: 'patrolChestWon', dialogId: 'D12' };
        f.render(state);
        assert.equal(f.counts().rendered, 1, '面板没开：地图上照常画气泡与手指');
        assert.equal(f.renderedFocus(), 'Map/Chest_Rescue');
        // 点开 267 那颗巡逻宝箱 ⇒ 面板上台（`StackChanged` 会重画一次）
        const panel = new f.TerritoryMonsterBoxPanel();
        f.setPopupOpen(panel, true);
        assert.equal(f.counts().rendered, 1, '面板一开就收层，不许再把指引画到面板上');
        // 关掉面板没开战 ⇒ 指引放回来，玩家还知道该点哪（台词不重念，见 guide-step-repaint）。
        // 这一格还没播过强制介绍（`playedEventDialogs` 空），所以要放回；播过之后就不放了，见下一条。
        assert.equal(f.playedEventDialogs.size, 0, '这条走的是「没看过介绍」那一支');
        f.setPopupOpen(panel, false);
        assert.equal(f.counts().rendered, 2, '关掉面板要把指引放回来');
        assert.equal(f.renderedFocus(), 'Map/Chest_Rescue');
    } finally { f.composition.dispose(); }
});

test('救援宝箱的强制介绍播过之后，关掉面板不再把「点击打开宝箱」的手指画回地图', async () => {
    // 现场（用户 2026-12-14 第 222 批）：「巡逻宝箱的强制介绍引导结束，玩家可以关闭巡逻宝箱界面，
    // 手指点击的引导也应该关闭」—— 面板里那套介绍（`8-1` / `D19`，挖孔高亮奖励栏 / 守护怪 / 升级）
    // 念完 ⇒ 玩家能关面板了，可关掉之后地图上又冒出气泡与手指，同一句提示第三遍。
    // 判据：面板下发的那组介绍（`rescueGuideGroup` = `D19`）在存档里播过 ⇒ 整层收起；
    // 要打就点那颗格进面板（巡逻宝箱那一场打赢 `6-1` 才完成，判据 `patrolChestWon`，不靠手指）。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        const state = { stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue', completeCond: 'patrolChestWon', dialogId: 'D12' };
        f.render(state);
        assert.equal(f.counts().rendered, 1, '介绍还没播：地图上照常指');
        // 面板打开 → 介绍播完（`playedEventSteps` 落盘）→ 玩家把面板关掉
        f.playedEventDialogs.add('D19');
        const panel = new f.TerritoryMonsterBoxPanel();
        f.setPopupOpen(panel, true);
        f.setPopupOpen(panel, false);
        assert.equal(f.counts().rendered, 1, '介绍播过 + 面板关掉 ⇒ 不许再把气泡与手指画回地图');
    } finally { f.composition.dispose(); }
});

test('对局返回重建引导后：救援宝箱的强制介绍已播过，6-1 不再要求把镜头挪去救援锚点', async () => {
    // 现场（用户 2026-12-24 截图）：打完巡逻野怪 1001 回领地，画面只剩半屏海面 + 整片未探索云海。
    // 根因：对局返回重建 `GuideComposition`，新实例的 `chestIntroDialogs` 是空的 ⇒ `isChestIntroPlayed`
    // 认不出 `D19` 已播过 ⇒ 6-1 重新渲染走 `scrollMapToFocus → ensureGuideFocusVisible →
    // alignRescueGuideCamera`，把刚恢复的出战前相机抢去全图顶部。组名向保活的领地页要（配表同源）。
    const played = fixture(false, false, 'territory', false, true, true,
        { mapPresented: true, rescueIntroGroup: 'D19' });
    try {
        await tick();
        played.playedEventDialogs.add('D19');
        played.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue',
            completeCond: 'patrolChestWon', dialogId: 'D12' });
        assert.equal(played.counts().rendered, 0, 'D19 已播过 ⇒ 整层收起，不再指救援宝箱');
        assert.deepEqual(played.mapFocusScrolls(), [], '不许再请求把镜头挪去救援锚点');
    } finally {
        played.composition.dispose();
    }
    const unplayed = fixture(false, false, 'territory', false, true, true,
        { mapPresented: true, rescueIntroGroup: 'D19' });
    try {
        await tick();
        // 对照：组名拿到了但存档里没播过 ⇒ 手指照常出来、照常对齐镜头（原行为保持）。
        unplayed.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue',
            completeCond: 'patrolChestWon', dialogId: 'D12' });
        assert.equal(unplayed.counts().rendered, 1, 'D19 没播过 ⇒ 引导照常显示');
        assert.deepEqual(unplayed.mapFocusScrolls(), ['Map/Chest_Rescue'], 'D19 没播过 ⇒ 仍要挪镜头');
    } finally {
        unplayed.composition.dispose();
    }
});

test('救援宝箱的前置关卡未通关：手指回退到 1-1 时焦点目标带 levelFallback，文案改说「点击关卡」', async () => {
    // 现场（用户 2026-12-15）：1-1 没通过，卡牌升级引导结束后回到 `6-1 前往救援`；
    // 前置关卡未通关 ⇒ `guideMapFocusCells('Map/Chest_Rescue')` 把候选退回 1-1 关卡格，
    // 手指确实指在 1-1 上，气泡却还写「点击打开宝箱」。
    // 组合层把「回退到关卡格」标在焦点目标上（`levelFallback`），视图据此换文案。
    const blocked = fixture(false, false, 'territory', false, true, true, { rescueLevelFallback: true });
    try {
        await tick();
        const state = { stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue', completeCond: 'patrolChestWon', dialogId: 'D12' };
        blocked.render(state);
        const target = blocked.focus('Map/Chest_Rescue');
        assert.equal(target?.node, blocked.mapTile);
        assert.equal(target?.levelFallback, true, '前置未通关 ⇒ 焦点目标必须带上回退标记');
        assert.equal(target?.hideRing, undefined, '回退指关卡格仍画橙色圈（不是点巡逻宝箱本身）');
        assert.equal(target?.handOffsetY, undefined, '回退指关卡格时手指不抬（关卡格头顶没有宝箱气泡）');
        assert.deepEqual(target?.extra, [blocked.levelBubble],
            '回退指关卡格时并集该格的编号气泡（与 Map/Level_* 同口径）');
    } finally {
        blocked.composition.dispose();
    }
    const open = fixture(false, false, 'territory');
    try {
        await tick();
        open.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue', completeCond: 'patrolChestWon', dialogId: 'D12' });
        const target = open.focus('Map/Chest_Rescue');
        assert.equal(target?.levelFallback, undefined, '前置已通关 ⇒ 还是「点击打开宝箱」，不带回退标记');
        // 用户 2026-12-21：点巡逻宝箱不要橙色描边地块提示，只留手指点击。
        assert.equal(target?.hideRing, true, '指巡逻宝箱本身必须隐藏橙色描边，只出手指');
        // 用户 2026-12-18：手指默认落在格心会盖住巡逻宝箱 1001 头顶的讲话气泡 ⇒ 上抬 50px。
        assert.equal(target?.handOffsetY, RESCUE_CHEST_GUIDE_HAND_LIFT, '指真宝箱时焦点目标必须带上手指上抬量 50px');
        assert.equal(RESCUE_CHEST_GUIDE_HAND_LIFT, 50, '用户拍板的上抬量：50px');
        // 用户 2026-12-18：橙色六边形描边横穿「救救我！」气泡 ⇒ 气泡必须随 extra 并进光圈包围盒。
        assert.deepEqual(target?.extra, [open.rescueBubble],
            '救援宝箱的「救救我！」气泡必须一起交给引导层，否则光圈描边压穿气泡');
    } finally {
        open.composition.dispose();
    }
});

test('首个手指引导（2-1 Map/Tile_1）手指上抬 20px 让出宝箱 348；其它地图焦点照旧落格心', async () => {
    // 用户 2026-12-21 截图：开场地块格心压着紫宝箱（格子 348）⇒ 手指盖住宝箱，需要上移 20px。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ stepId: '2-1', finished: false, focusNode: 'Map/Tile_1', completeCond: 'tileFlipped', dialogId: 'D03' });
        const firstTile = f.focus('Map/Tile_1');
        assert.equal(firstTile?.handOffsetY, FIRST_TILE_GUIDE_HAND_LIFT, '首个翻地引导必须带上手指上抬量');
        assert.equal(FIRST_TILE_GUIDE_HAND_LIFT, 20, '用户拍板的上抬量：20px');
        assert.equal(firstTile?.hideRing, undefined, '翻地块照旧保留橙色描边（只有巡逻宝箱隐藏）');
        // 后续翻地 / 关卡 / 关卡预告等其它地图焦点不受影响（各自照旧落格心，不额外抬）。
        f.render({ stepId: '2-2', finished: false, focusNode: 'Map/Tile_2', completeCond: 'tileFlipped', dialogId: 'D03' });
        assert.equal(f.focus('Map/Tile_2')?.handOffsetY, undefined, '第二块地不带首个引导的偏移');
        f.render({ stepId: '4-1', finished: false, focusNode: 'Map/Level_10001', completeCond: 'siteTap', dialogId: 'D05' });
        assert.equal(f.focus('Map/Level_10001')?.handOffsetY, undefined, '关卡焦点不带偏移');
    } finally { f.composition.dispose(); }
});

test('关卡界面没开时 4-2 把焦点退回地图上的关卡格，面板一开再交回列表项', async () => {
    // 现场（2026-12-14「点击 1-1 关卡的引导没有衔接上」）：`chapterLevelAutoStartConfig` 开着时
    // 点未解锁的关卡格是「解锁 + 直接开战」，自动开战被拒（体力 / 前置）就只剩解锁；
    // 玩家再点一次已解锁的格才会弹面板。这段空窗里 4-2 的 `LevelList/Item_10001` 解析不出来，
    // 而这步既没台词也没孔 ⇒ 屏幕上什么都不指。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        const state = { stepId: '4-2', finished: false, focusNode: 'LevelList/Item_10001', completeCond: 'battleEntered' };
        f.render(state);
        assert.equal(f.renderedFocus(), 'Map/Level_10001', '面板没开 ⇒ 手指指回 1-1 那颗地块，别留空屏');
        assert.ok(f.focus('Map/Level_10001'), '退回的键必须是领地真能解析出的那一个');
        // 关卡界面弹出来（`StackChanged` 自己重画，不再手动补一次）⇒ 焦点交回列表项自己
        // （玩家要在里面点「挑战」，「点击关卡」的挖孔 / 手指 / 气泡同时撤掉）。
        const panel = new f.LevelInfoPanel();
        f.setPopupOpen(panel, true);
        assert.equal(f.renderedFocus(), 'LevelList/Item_10001', '面板开了就还回去，别一直指着地图');
        // 关掉面板没开战 ⇒ 退回地图上的关卡格，玩家知道再点一次。
        f.setPopupOpen(panel, false);
        assert.equal(f.renderedFocus(), 'Map/Level_10001', '面板关掉 ⇒ 退回地图格');
    } finally { f.composition.dispose(); }
});

test('弱引导（none）点开关卡面板：6-1 回退到 1-1 关卡格时立即收起光圈手指，4-2（焦点在面板按钮）仍保留', async () => {
    // 用户 2026-12-16：1-1 失败 → 卡牌升级引导 → 回领地 6-1 回退指到 1-1 关卡格；
    // 点开面板后引导不能还浮在面板上挡「开始战斗」。业务状态兜底（不依赖视图全局触摸时序）。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ stepId: '6-1', finished: false, focusNode: 'Map/Chest_Rescue',
            completeCond: 'patrolChestWon', dialogId: 'D12', maskType: GuideMaskType.None });
        assert.deepEqual(f.dismissedHints(), [], '面板没开：手指还在指地图格');
        const panel = new f.LevelInfoPanel();
        f.setPopupOpen(panel, true);
        assert.deepEqual(f.dismissedHints(), ['6-1'], '面板一开即收提示（点过关卡就是点过了）');
        f.setPopupOpen(panel, false);
        assert.deepEqual(f.dismissedHints(), ['6-1'], '关面板重画仍只记这一次（同一步保持收起）');
    } finally { f.composition.dispose(); }
    // 4-2 焦点在面板里的开始战斗按钮：面板开着正是要指它的时候，不许收。
    const g = fixture(false, false, 'territory');
    try {
        await tick();
        const panel = new g.LevelInfoPanel();
        g.setPopupOpen(panel, true);
        g.render({ stepId: '4-2', finished: false, focusNode: 'LevelList/Item_10001',
            completeCond: 'battleEntered', dialogId: '', maskType: GuideMaskType.None });
        assert.deepEqual(g.dismissedHints(), [], '4-2 面板开着仍指「开始战斗」，不能因面板自动收起');
    } finally { g.composition.dispose(); }
});

test('弱引导（none）点开始战斗：battleStarted 即收提示（云层过渡不回画）；full / hole 步不归这里管', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ stepId: '4-2', finished: false, focusNode: 'LevelList/Item_10001',
            completeCond: 'battleEntered', dialogId: '', maskType: GuideMaskType.None });
        EventMgr.instance.emit(GuideEvent.Complete, { cond: 'battleStarted' });
        assert.deepEqual(f.dismissedHints(), ['4-2'], '点开始战斗上报 battleStarted 就收提示');
        const g = fixture(false, false, 'territory');
        try {
            await tick();
            g.render({ stepId: '5-2', finished: false, focusNode: 'CardList/Card_68001',
                completeCond: 'cardSelected:68001', dialogId: 'D10', maskType: GuideMaskType.HoleLock });
            EventMgr.instance.emit(GuideEvent.Complete, { cond: 'battleStarted' });
            assert.deepEqual(g.dismissedHints(), [], '非弱引导步的点击不由「点击即隐」处理');
        } finally { g.composition.dispose(); }
    } finally { f.composition.dispose(); }
});

test('点击关卡（4-1）把 1-1 编号气泡一起交给引导层圈住', async () => {
    const state = { stepId: '4-1', finished: false, focusNode: 'Map/Level_10001', completeCond: 'siteTap', dialogId: '' };
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(state);
        const target = f.focus(state.focusNode);
        assert.equal(target?.node, f.mapTile, '孔还是挖在地块上');
        assert.deepEqual(target?.extra, [f.levelBubble], '气泡必须一起圈：它在角标层，和地块不是父子');
        // 别的焦点不带附加节点（翻地 / 宝箱别顺手圈个气泡）。
        assert.deepEqual(f.focus('Map/Tile_1')?.extra, []);
    } finally {
        f.composition.dispose();
    }
});

test('4-7 关卡预告：焦点格在屏幕外时把镜头挪过去，同一步只挪一次', async () => {
    // 需求：首次看到 1-5 的地块虚影时，镜头要挪到那一关，再播一句对话。
    // 这一格的焦点天然在屏幕外（回图时镜头停在战果格），而 `getGuideFocusNode` 只挑「当前可见」的格
    // ⇒ 不先把镜头挪过去，光圈就解析不出来，玩家只听到一句没头没尾的话。
    const state = { stepId: '4-7', finished: false, focusNode: 'Map/Level_10005', completeCond: 'click', dialogId: 'D18' };
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(state);
        assert.deepEqual(f.mapFocusScrolls(), ['Map/Level_10005'], '第一次渲染就请求滚到 1-5');
        // `renderState` 会被反复调用（焦点重算 / 弹窗栈变化）：同一步不能再滚，否则玩家拖走的镜头会被拽回来。
        f.render(state);
        f.render(state);
        assert.deepEqual(f.mapFocusScrolls(), ['Map/Level_10005'], '同一步只滚一次');
        // 非地图焦点（5-1 的卡牌入口）不碰镜头。
        f.render({ ...state, stepId: '5-1', focusNode: 'Main/CardEntry' });
        assert.deepEqual(f.mapFocusScrolls(), ['Map/Level_10005'], '非 Map/ 焦点不滚');
    } finally {
        f.composition.dispose();
    }
});

test('GM 调试面板压在光圈上时先把它收起：全屏空白接收层会把这一下点击吃掉', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        // 地块在 (0,0)~(120,120)，面板把这一片整个盖住 ⇒ 光圈里的地块根本点不到，
        // 而且点击被面板的空白接收层吃掉，模型一行日志都不会打（用户 12-08 现场）。
        f.setMapFocusBox({ x: 0, y: 0, width: 120, height: 120 });
        f.setDebugPanelBox({ x: -200, y: -200, width: 600, height: 600 });
        f.setDebugPanelOpen(true);
        assert.equal(f.debugPanelOpen(), true);
        f.render({ stepId: '4-1', finished: false, focusNode: 'Map/Level_10001', completeCond: 'siteTap', dialogId: '' });
        assert.equal(f.debugPanelOpen(), false, '压住光圈 ⇒ 收面板，别让它跟引导抢这一下点击');
    } finally {
        f.composition.dispose();
    }
});

test('面板没压住光圈、或这一步不在藏宝图上：不动玩家开着的 GM 面板', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.setMapFocusBox({ x: 0, y: 0, width: 120, height: 120 });
        f.setDebugPanelBox({ x: 2000, y: 2000, width: 300, height: 300 });
        f.setDebugPanelOpen(true);
        f.render({ stepId: '4-1', finished: false, focusNode: 'Map/Level_10001', completeCond: 'siteTap', dialogId: '' });
        assert.equal(f.debugPanelOpen(), true, '没挡住就别动它（玩家可能正开着 GM 加资源）');
        // 卡牌步要的是列表项，和地图无关：面板盖哪都不管。
        f.setDebugPanelBox({ x: -200, y: -200, width: 600, height: 600 });
        f.render({ stepId: '5-2', finished: false, focusNode: 'CardList/Card_68001', completeCond: 'cardSelected:68001', dialogId: 'D10' });
        assert.equal(f.debugPanelOpen(), true, '非地图步不碰 GM 面板');
    } finally {
        f.composition.dispose();
    }
});

test('4-6 前卡牌引导收底栏、结束还回；4-6 后不再收起；宿主自己隐藏的不碰', async () => {
    const f = fixture(false, false, 'card');
    try {
        await tick();
        const state = { stepId: '2-1', finished: false, focusNode: 'CardList/Card_68001', completeCond: 'cardSelected:68001', dialogId: 'D10' };
        f.render(state);
        assert.equal(f.navVisible(), false, '4-6 前引导期间只留引导 UI');
        f.render({ ...state, finished: true });
        assert.equal(f.navVisible(), true, '结束时还回本次收起的那一条');
        // 4-6 后（解锁态）卡牌步也不收底栏：回领地要展示底部菜单栏
        f.render({ ...state, stepId: '5-2', finished: false });
        assert.equal(f.navVisible(), true, '4-6 后卡牌步不再收起底栏');
        // 宿主本来就藏着的底栏：引导这一帧看到它已经是 inactive ⇒ 不进「本次收起」的账，
        // 退出时也就不会被翻出来。
        f.navBar.active = false;
        f.render(state);
    } finally {
        f.composition.dispose();
    }
    assert.equal(f.navVisible(), false, '宿主的显隐归宿主');
});

test('奖励窗打开时隐藏引导，多个奖励窗全部关闭后恢复最新步骤，退出解除订阅', async () => {
    const f = fixture();
    await tick();
    const second = new f.ShowRewardPage();
    try {
        f.render({ finished: false, focusNode: 'Battle/DrawnCard' });
        assert.equal(f.counts().rendered, 1);
        f.setPopupOpen(f.firstReward, true);
        f.render({ finished: false, focusNode: 'BattleResult/BtnOk' });
        f.setPopupOpen(second, true);
        f.setPopupOpen(f.firstReward, false);
        assert.equal(f.counts().rendered, 1);
        f.setPopupOpen({}, false);
        assert.equal(f.counts().rendered, 1);
        f.setPopupOpen(second, false);
        assert.equal(f.counts().rendered, 2);
        assert.equal(f.renderedFocus(), 'BattleResult/BtnOk');
    } finally { f.composition.dispose(); }
    const before = f.counts();
    f.setPopupOpen(second, true);
    f.setPopupOpen(second, false);
    assert.deepEqual(f.counts(), before);
});

test('引导加载完成时奖励窗已打开，也必须等其关闭再显示', async () => {
    const f = fixture(false, true);
    try {
        await tick();
        f.render({ finished: false, focusNode: 'Battle/DrawnCard' });
        assert.equal(f.counts().rendered, 0);
        f.setPopupOpen(f.firstReward, false);
        assert.equal(f.counts().rendered, 1);
    } finally { f.composition.dispose(); }
});

// 2026-12-16 用户：「为什么 1-1 的引导没有马上衔接上，关闭卡牌奖励界面呢，要等 2~3s？」
// `2-3`（开宝箱奖励）是空台词 `click` 步：关掉奖励弹窗后重画出来只有整屏暗幕 + 手指，
// 玩家不点就靠 8s 无人操作兜底才推进。关窗这一下本身就该算「点过继续」，直接接 `4-1`。
const CHEST_REWARD_ACK_STATE = {
    stepId: '2-3', finished: false, flowName: 'full', maskType: 'full',
    focusNode: '', dialogId: '', requireAction: 'click', completeCond: 'click',
};

test('2-3 开宝箱奖励：关掉奖励弹窗那一拍直接完成，不再铺一张等待点击的整屏空暗幕', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        // 点宝箱即开演出窗口；2-3 进场时被窗口 / 奖励弹窗盖住（隐藏不算出场）
        presenting(true);
        f.render(CHEST_REWARD_ACK_STATE);
        assert.equal(f.counts().rendered, 0, '奖励演出还在进行时引导层让位');
        const reward = openRewardPopup(f);
        assert.equal(f.completeReports(), 0, '奖励弹窗还开着不算看完');
        assert.equal(f.counts().rendered, 0, '弹窗盖着时 2-3 不许画到弹窗上面');
        // 真实关窗：弹窗出栈 → `onClose` 收窗（`ChestPresentation playing:false`）→ 栈变化通知
        f.setPopupOpen(reward, false);
        presenting(false);
        assert.equal(f.completeReports(), 1, '关掉奖励弹窗 ⇒ 直接上报 click 完成 2-3，接上 4-1');
        assert.equal(f.counts().rendered, 0, '不再把 2-3 画成整屏空暗幕等玩家再点一下或等 8s 兜底');
    } finally { f.composition.dispose(); }
});

test('2-3 开宝箱奖励：没开出奖励弹窗（奖励窗打开失败）时，演出收尾那一拍同样直接完成', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        presenting(true);
        f.render(CHEST_REWARD_ACK_STATE);
        assert.equal(f.counts().rendered, 0);
        // 兜底收窗：`ChestPresentation {playing:false}` 直接来，没经过任何奖励弹窗
        presenting(false);
        assert.equal(f.completeReports(), 1, '演出收尾就直接完成 2-3');
        assert.equal(f.counts().rendered, 0, '不再重画 2-3');
    } finally { f.composition.dispose(); }
});

test('2-3 开宝箱奖励：奖励弹窗先开、演出窗口先收，也要等最后一个弹窗关掉才完成', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        presenting(true);
        f.render(CHEST_REWARD_ACK_STATE);
        const reward = openRewardPopup(f);
        presenting(false);
        assert.equal(f.completeReports(), 0, '奖励弹窗还开着不算看完');
        assert.equal(f.counts().rendered, 0, '弹窗还开着时 2-3 不许画到弹窗上面');
        f.setPopupOpen(reward, false);
        assert.equal(f.completeReports(), 1, '最后一个奖励弹窗关掉 ⇒ 2-3 直接完成');
        assert.equal(f.counts().rendered, 0, '完成这一拍不再重画 2-3');
    } finally { f.composition.dispose(); }
});

test('2-3 正常第一次进场（没有奖励弹窗 / 演出信号）照常渲染，不误报完成', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render(CHEST_REWARD_ACK_STATE);
        assert.equal(f.counts().rendered, 1, '首次进场照旧铺 2-3 的点击层');
        assert.equal(f.completeReports(), 0, '不能因为只是渲染了 2-3 就自动完成');
    } finally { f.composition.dispose(); }
});

test('台词异步加载期间退出，不再启动引导或上报进入战斗', async () => {
    const f = fixture(true);
    await tick();
    f.composition.dispose();
    f.finishDialogs();
    await tick();
    assert.equal(f.counts().starts, 0);
    assert.deepEqual(f.notifications, []);
});

// 第 26 条：主界面 HUD 的显隐要跟**引导进度**走，不能跟「引导层这一帧画不画」走。
// 旧口径只靠 `syncDialogHud` 收，一遇到全屏弹窗（领奖 / 宝箱 / 卡牌升级）就
// `view.hide()` + `restoreDialogHud()` 把它们全放回来 —— 玩家在引导第 2 关的领奖弹窗上
// 就看见了完整主界面（用户截图：顶栏入口排、宝箱、聊天条、底部七色导航全在）。
test('重登时存档还停在局内步，主界面启动按「对局已结束」了结，才接得上 5-1 升级卡牌', async () => {
    // 用户 2026-12-07：1-1 打赢后没点结算「确定」就退出登录，重新登录后什么都没衔接上。
    // 这些步的完成判据（battleZoomed / cardRevealFinished / backToMap）只在局内上报，
    // 停在它们身上就等于永久卡死（焦点还解析不到，整层让位）。
    for (const [stepId, focusNode] of [['4-3', ''], ['4-5', 'Battle/DrawnCard'], ['4-6', 'BattleResult/BtnOk']] as const) {
        const f = fixture(false, false, 'card', false, true, true, {
            startStepId: stepId,
            steps: [{ stepId, focusNode }, { stepId: '5-1', focusNode: 'Main/CardEntry' }],
        });
        try {
            await tick();
            assert.equal(f.battleSettled(), 1, `${stepId} 停在局内步 ⇒ 主界面启动即了结`);
        } finally {
            f.composition.dispose();
        }
    }
});

test('局外的步（4-2 关卡列表 / 5-1 卡牌入口）重登时不许被当成战斗步推掉', async () => {
    for (const [stepId, focusNode] of [['4-2', 'LevelList/Item_10001'], ['5-1', 'Main/CardEntry']] as const) {
        const f = fixture(false, false, 'card', false, true, true, {
            startStepId: stepId,
            steps: [{ stepId, focusNode }],
        });
        try {
            await tick();
            assert.equal(f.battleSettled(), 0, `${stepId} 在主界面还能继续，不许当已作废`);
        } finally {
            f.composition.dispose();
        }
    }
});

test('对局内（phase=battle）启动时不做重登兜底：那几步本来就该停着等上报', async () => {
    const f = fixture(false, false, 'battle', false, true, true, {
        startStepId: '4-5',
        steps: [{ stepId: '4-5', focusNode: 'Battle/DrawnCard' }],
    });
    try {
        await tick();
        assert.equal(f.battleSettled(), 0, '对局内完成判定还在路上');
    } finally {
        f.composition.dispose();
    }
});

const chestState = (stepId: string, focusNode: string, dialogId = ''): object => ({
    stepId, flowName: '战斗宝箱', maskType: 'hole', focusNode, dialogId,
    requireAction: 'click', completeCond: 'click', isFirstRun: false, finished: false, skipped: false,
});

test('战斗宝箱：点开宝箱栏只在 9-1 等它时算数，普通步点开什么都不做', async () => {
    const f = fixture(false, false, 'card', false, true, true, {
        steps: [{ stepId: CHEST_GUIDE_STEPS.open, focusNode: CHEST_GUIDE_FOCUS.entry },
            { stepId: CHEST_GUIDE_STEPS.unlock, focusNode: CHEST_GUIDE_FOCUS.unlock }],
    });
    try {
        await tick();
        // 普通步（5-1）：玩家自己点开宝箱栏是日常操作，不许当成引导推进。
        f.render(chestState('5-1', 'Main/CardEntry', 'D09'));
        EventMgr.instance.emit(CHEST_EVENTS.PANEL_OPENED);
        assert.equal(f.completeReports(), 0, '不在 9-1 就不该上报完成判据');
        assert.deepEqual(f.enters(), [], '更不该把 9-2 拉起来');

        f.render(chestState(CHEST_GUIDE_STEPS.open, CHEST_GUIDE_FOCUS.entry, 'D16'));
        EventMgr.instance.emit(CHEST_EVENTS.PANEL_OPENED);
        assert.equal(f.completeReports(), 1, '9-1 的完成判据就是「点开宝箱栏」');
    } finally {
        f.composition.dispose();
    }
});

test('战斗宝箱：9-1 收尾那一拍直接接 9-2，不中途收层（底栏不闪）', async () => {
    const f = fixture(false, false, 'card', false, true, true, {
        steps: [{ stepId: CHEST_GUIDE_STEPS.open, focusNode: CHEST_GUIDE_FOCUS.entry },
            { stepId: CHEST_GUIDE_STEPS.unlock, focusNode: CHEST_GUIDE_FOCUS.unlock }],
    });
    try {
        await tick();
        f.render(chestState(CHEST_GUIDE_STEPS.open, CHEST_GUIDE_FOCUS.entry, 'D16'));
        const hiddenBefore = f.counts().hidden;
        // 玩家点开宝箱栏 ⇒ 控制器发布「旁支结束」；组合层应当场进 9-2，而不是先 hide 再重开。
        EventMgr.instance.emit(CHEST_EVENTS.PANEL_OPENED);
        assert.equal(f.completeReports(), 1, 'DEBUG 完成判据已上报');
        f.render({ ...chestState('', ''), finished: true }, CHEST_GUIDE_STEPS.open, true);
        assert.deepEqual(f.enters(), [CHEST_GUIDE_STEPS.unlock], '第二句要立刻接上');
        assert.equal(f.counts().hidden, hiddenBefore, '接上了就不该收层 — 收了底栏会闪一下');
    } finally {
        f.composition.dispose();
    }
});

test('战斗宝箱：没有后续步骤的旁支（8-1）照旧收层', async () => {
    const f = fixture(false, false, 'card', false, true, true, {
        steps: [{ stepId: '8-1', focusNode: '' }],
    });
    try {
        await tick();
        f.render({ ...chestState('', ''), finished: true }, '8-1', true);
        assert.deepEqual(f.enters(), [], '没配下一步就不许乱进');
        assert.equal(f.counts().hidden, 1, '8-1 播完该收层');
    } finally {
        f.composition.dispose();
    }
});

test('主界面 HUD 按引导进度解锁：4-6 之前一律不显示（领奖让位也不例外），任务入口跟着同一道闸', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ finished: false, stepId: '2-3', focusNode: '' });
        assert.equal(f.entryBar.active, false, '4-4 之前右上入口排（好友/邮件/排行/邀请）不许显示');
        assert.equal(f.bottomHud.active, false, '宝箱 / 聊天条 / 挂机 / 任务入口一起收');
        assert.equal(f.beginGame.active, false, '快速寻敌同样收');
        assert.equal(f.navVisible(), false, '底部七格导航收');
        assert.equal(f.gmButton.active, true, 'GM 入口不参与门控：游标卡在 4-4 之前也得留着');
        assert.equal(f.topHud.active, true, '门控不碰整块 TopHud —— 左上玩家卡与资源条不在紫框里');

        // 领奖弹窗让位（`view.hide()` + `restoreDialogHud()`）—— 这就是现场那一刻，仍不许露。
        f.setPopupOpen(f.firstReward, true);
        assert.equal(f.entryBar.active, false, '让位不等于解锁');
        assert.equal(f.bottomHud.active, false);
        assert.equal(f.navVisible(), false);
        f.setPopupOpen(f.firstReward, false);

        // 4-4 打完回主页（stepId 已经是 5-1）⇒ 这批 HUD 一起放出来。
        f.render({ finished: false, stepId: '5-1', focusNode: '' });
        assert.equal(f.entryBar.active, true, '4-6 之后入口排解锁');
        assert.equal(f.bottomHud.active, true, '底栏解锁');
        assert.equal(f.navVisible(), true, '导航解锁');
        // 任务入口跟着同一道闸（旧 `7-1` 已删）：解锁那一拍按自己的快照重算一次。
        assert.equal(f.taskGuideUnlocked(), true, '静态门控同步（页面重建后也守得住）');
        assert.equal(f.taskRefreshes(), 1, '解锁时重读一次快照（入口可能没配任务，不能无脑打开）');

        // 引导全部结束 ⇒ 全部保持解锁。
        f.render({ finished: true, stepId: '', focusNode: '' });
        assert.equal(f.entryBar.active, true);
        assert.equal(f.taskGuideUnlocked(), true);
    } finally { f.composition.dispose(); }
});

test('主界面进战斗保活页面：引导销毁要归还门控收起的底栏 / 底栏挂件 / 快速寻敌 / 入口排', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.render({ finished: false, stepId: '4-1', focusNode: '' });
        assert.equal(f.navVisible(), false, '4-6 之前底栏被门控收起');
        assert.equal(f.bottomHud.active, false, '底栏挂件同样收起');
        assert.equal(f.beginGame.active, false, '快速寻敌同样收起');
        assert.equal(f.entryBar.active, false, '右上入口排同样收起');

        // 进战斗时 MainTabsComposition 会 dispose 引导但保活主界面节点：
        // 节点状态必须归还，否则返回后新实例的 gateHidden 为空，5-1 的底栏锚点永远找不到。
        f.composition.dispose();
        assert.equal(f.navVisible(), true, '销毁后底栏要还回去');
        assert.equal(f.bottomHud.active, true, '销毁后底栏挂件要还回去');
        assert.equal(f.beginGame.active, true, '销毁后快速寻敌要还回去');
        assert.equal(f.entryBar.active, true, '销毁后右上入口排要还回去');
    } finally { f.composition.dispose(); }
});

test('4-4 之前即使 TopHud 带真实 MainTopHudToggle 并被恢复激活，全部顶栏兄弟入口节点也保持隐藏；5-1 后一并恢复', async () => {
    const withToggle = fixture(false, false, 'territory', false, true, true, { withTopToggle: true });
    try {
        await tick();
        withToggle.render({ finished: false, stepId: '2-3', focusNode: '' });
        for (const name of TOP_ENTRY_SIBLING_NAMES) {
            assert.equal(withToggle.topEntries[name].active, false, `4-4 之前 ${name} 必须隐藏`);
        }
        // 领奖弹窗让位会把 TopHud 翻回可见，引擎随之触发 MainTopHudToggle.onEnable()；不得把兄弟节点翻回可见。
        const reward = openRewardPopup(withToggle);
        assert.equal(withToggle.topHud.active, true);
        withToggle.topToggle!.onEnable();
        for (const name of TOP_ENTRY_SIBLING_NAMES) {
            assert.equal(withToggle.topEntries[name].active, false, `TopHud 重激活后 ${name} 仍不得露出`);
        }
        withToggle.setPopupOpen(reward, false);
        withToggle.render({ finished: false, stepId: '5-1', focusNode: '' });
        for (const name of TOP_ENTRY_SIBLING_NAMES) {
            assert.equal(withToggle.topEntries[name].active, true, `5-1 解锁后 ${name} 应恢复可见`);
        }
    } finally { withToggle.composition.dispose(); }

    const fallback = fixture(false, false, 'territory', false, true, true, { withTopSiblings: true });
    try {
        await tick();
        fallback.render({ finished: false, stepId: '2-3', focusNode: '' });
        for (const name of TOP_ENTRY_SIBLING_NAMES) {
            assert.equal(fallback.topEntries[name].active, false, `无 Toggle 兜底也应隐藏 ${name}`);
        }
        fallback.render({ finished: false, stepId: '5-1', focusNode: '' });
        for (const name of TOP_ENTRY_SIBLING_NAMES) {
            assert.equal(fallback.topEntries[name].active, true, `无 Toggle 兜底在 5-1 后应恢复 ${name}`);
        }
    } finally { fallback.composition.dispose(); }
});

test('冷启动 finished=true 且无任务配置时不强制点亮 MainTaskEntry，也不自动弹出 MainTaskDetailPage', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.setTaskConfigured(false);
        f.mainTaskEntry.active = false;
        f.render({ finished: true, stepId: '', focusNode: '', completeCond: '' });
        await tick();
        assert.equal(f.taskGuideUnlocked(), true);
        assert.equal(f.taskRefreshes(), 1);
        assert.equal(f.mainTaskEntry.active, false);
        assert.equal(f.goalCounts().requests, 0);
    } finally { f.composition.dispose(); }
});

test('销毁顺序：Arrow 的 node 被清空时 MainTopHudToggle.onDisable 不抛错，正常停用仍解绑点击', () => {
    const toggle = new RealMainTopHudToggle() as Record<string, any>;
    const calls: unknown[][] = [];
    toggle.arrow = { node: { off(...args: unknown[]) { calls.push(args); } } };
    toggle.onDisable();
    assert.equal(calls.length, 1, '正常停用仍要解绑 Arrow 点击');
    toggle.arrow.node = null;
    assert.doesNotThrow(() => toggle.onDisable());
});

test('任务入口不再代开主线面板：没配任务时入口自己收着，门控照样放开不卡步', async () => {
    // 旧 `7-1` 的「入口立不起来 ⇒ 组合层代开 MainTaskDetailPage」兜底随那一步一起删了。
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.setTaskConfigured(false);
        f.render(REWARD_HOLD_STATE);
        await tick();
        assert.equal(f.mainTaskEntry.active, false, '没配任务 ⇒ 入口按自己的快照收着');
        assert.equal(f.goalCounts().requests, 0, '入口立不起来也不再越权弹面板（没有那一步了）');
        assert.equal(f.taskGuideUnlocked(), true, '门控仍按 4-6 放开，不会因为没配任务卡住');
    } finally { f.composition.dispose(); }
});

test('syncDialogHud 过渡步恢复 BottomNav 且源码不使用 [...this.hiddenHud]', async () => {
    const source = readFileSync('assets/script/app/bootstrap/guide/GuideHudGate.ts', 'utf8');
    assert.equal(source.includes('[...this.hiddenHud]'), false);
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        // 4-6 前（门控压着）地图焦点收底栏；推到 5-1 后解锁，焦点落底栏时恢复
        f.render({ stepId: '2-1', finished: false, focusNode: 'Map/Level_1', completeCond: 'tileFlipped:1' });
        assert.equal(f.navVisible(), false);
        f.render({ stepId: '5-1', finished: false, focusNode: 'Main/CardEntry', completeCond: 'pageOpened:card' });
        assert.equal(f.navVisible(), true);
    } finally { f.composition.dispose(); }
});

test('5-1 门控解锁时保留本来就是隐藏态的 BeginGame，不强行设为可见', async () => {
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        f.beginGame.active = false;
        f.render({ stepId: '2-3', finished: false, focusNode: '' });
        f.render({ stepId: '5-1', finished: false, focusNode: '' });
        assert.equal(f.beginGame.active, false);
    } finally { f.composition.dispose(); }
});

test('启动中止（空步骤表 / 缺少 Canvas / 缺少 GuideDialogView / start 失败）清理节点并放行 MainTaskEntry', async () => {
    const emptySteps = fixture(false, false, 'territory', false, true, true, { steps: [] });
    try {
        FakeMainTaskEntry.guideUnlocked = false;
        await tick();
        assert.equal(emptySteps.counts().starts, 0);
        assert.equal(emptySteps.counts().stops, 0);
        assert.equal(emptySteps.taskGuideUnlocked(), true);
        emptySteps.render({ stepId: '1-1', finished: false, focusNode: '' });
        assert.equal(emptySteps.counts().rendered, 0, '中止销毁后不再响应 Output 事件');
    } finally { emptySteps.composition.dispose(); }

    const noCanvas = fixture(false, false, 'territory', false, true, true, { missingCanvas: true });
    try {
        await tick();
        assert.equal(noCanvas.counts().starts, 0);
        assert.equal(noCanvas.counts().stops, 0);
        assert.equal(noCanvas.taskGuideUnlocked(), true);
    } finally { noCanvas.composition.dispose(); }

    const noView = fixture(false, false, 'territory', false, true, true, { missingView: true });
    try {
        await tick();
        assert.equal(noView.counts().starts, 0);
        assert.equal(noView.counts().destroys, 1);
        assert.equal(noView.counts().stops, 0);
        assert.equal(noView.taskGuideUnlocked(), true);
    } finally { noView.composition.dispose(); }

    const startFail = fixture(false, false, 'territory', false, true, true, { startFails: true });
    try {
        FakeMainTaskEntry.guideUnlocked = false;
        await tick();
        assert.equal(startFail.counts().starts, 1);
        assert.equal(startFail.counts().stops, 1);
        assert.equal(startFail.counts().destroys, 1);
        assert.equal(startFail.taskGuideUnlocked(), true);
    } finally { startFail.composition.dispose(); }
});

test('GuideDialog 挂载在 Canvas 时插入 GMButton 之前，且单次渲染只查一次地图焦点并锁定 5-3 回退列表拖拽', async () => {
    const territory = fixture(false, false, 'territory', false, true, true, { resolveInRender: true });
    try {
        await tick();
        const guideIndex = territory.canvasChildren.indexOf(territory.guideNode);
        const gmIndex = territory.canvasChildren.indexOf(territory.gmButton);
        assert.ok(guideIndex >= 0);
        assert.ok(guideIndex < gmIndex, 'GuideDialog 必须排在 GMButton 之前');
        territory.render({ stepId: '5-1', finished: false, focusNode: 'Map/Level_1', completeCond: 'tileFlipped:1' });
        assert.equal(territory.mapFocusQueries(), 1, 'view.render 与 syncDialogHud 不得重复查地图焦点');
    } finally { territory.composition.dispose(); }

    const card = fixture(false, false, 'card', false, true, true, { resolveInRender: true });
    try {
        await tick();
        card.render({ stepId: '5-3', finished: false, focusNode: 'CardDetail/BtnUpgrade', completeCond: 'cardLevelUp:68001' });
        assert.equal(card.renderedFocus(), 'CardList/Card_68001');
        assert.equal(card.scrollLocks.at(-1), true, '5-3 详情页未开回退到目标卡时必须锁定卡库拖拽');
    } finally { card.composition.dispose(); }
});

test('ArenaRoot.prefab：MainPage 已绑定引导 HUD 引用（不再按节点名查找）', () => {
    const data = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8')) as any[];
    const main = data.find(o => o?.__type__ === '2395fnYYflA25GtoK/UxJXu');
    assert.ok(main, 'ArenaRoot 上缺 MainPage 组件');
    const node = (ref: { __id__: number }) => data[ref.__id__];
    assert.equal(node(main.topHud)._name, 'TopHud');
    assert.equal(node(main.bottomHud)._name, 'BottomHud');
    const taskEntry = node(main.mainTaskEntry);
    assert.equal(data[taskEntry._prefab.__id__].asset.__uuid__, '80eba0ea-6600-4cd1-98f0-37eec4a55ddb',
        'mainTaskEntry 必须是 MainTaskEntry 嵌套 prefab 的根');
    assert.deepEqual(main.guideTopEntries.map((ref: { __id__: number }) => node(ref)._name),
        ['EntryBar', 'Friend', 'Mail', 'Rank', 'Invite', 'Arrow', 'FriendLabel', 'MailLabel', 'RankLabel', 'InviteLabel']);
});

test('进战斗云层起演（BattleCover）立刻收掉引导层，不把光圈 / 手指留在云上；散场后按当前步重画', async () => {
    const battleCover = (playing: boolean) => EventMgr.instance.emit(TerritoryUiEvent.BattleCover, { playing });
    const f = fixture(false, false, 'territory');
    try {
        await tick();
        const state = { stepId: '4-2', finished: false, focusNode: 'Map/Level_10001',
            completeCond: 'battleEntered', dialogId: '', maskType: GuideMaskType.None };
        f.render(state);
        assert.equal(f.counts().rendered, 1, '初始渲染正常');
        const hiddenBefore = f.counts().hidden;
        battleCover(true);
        assert.equal(f.counts().hidden, hiddenBefore + 1, '云层一出现引导层立刻收起');
        assert.equal(f.counts().rendered, 1, '不再往云层上画引导');
        battleCover(true);
        assert.equal(f.counts().hidden, hiddenBefore + 1, '重复事件按值去重');
        battleCover(false);
        assert.equal(f.counts().rendered, 2, '云层还原后按当前状态重画');
        f.render(state);
        assert.equal(f.counts().rendered, 3, '引导状态之后照常更新');
    } finally {
        battleCover(false);
        f.composition.dispose();
    }
});

const INTRO_TEST_CONFIG = {
    enabled: true,
    videoAsset: '',
    videoUrl: 'https://cdn.example.com/guide/intro/guide_intro_v1.mp4',
    videoVersion: 'v1',
    videoHash: '',
    aspectRatio: 9 / 16,
    durationMs: 29420,
    timeoutMs: 36000,
    prefetchEnabled: true,
    skipEnabled: true,
};

const INTRO_START_STATE = {
    stepId: '1-1',
    flowName: '攻打第一关',
    maskType: GuideMaskType.Full,
    focusNode: 'Battle/DrawnCard',
    dialogId: 'D01',
    requireAction: 'none',
    completeCond: 'battleEntered',
    isFirstRun: true,
    finished: false,
    skipped: false,
};

async function flushGuideComposition(times = 8): Promise<void> {
    for (let i = 0; i < times; i++) await tick();
}

test('首玩开场视频：播放期间压住首帧渲染，跳过结算后写入已看标记并进入 1-1', async () => {
    let markSeen = 0;
    let resolveLaunch!: (result: 'ended' | 'skipped' | 'error') => void;
    const f = fixture(false, false, 'battle', false, true, true, {
        introConfig: INTRO_TEST_CONFIG,
        introStore: { load: () => null, markIntroVideoSeen: () => { markSeen += 1; return true; } },
        introLaunch: () => new Promise(resolve => { resolveLaunch = resolve; }),
        startState: INTRO_START_STATE,
    });
    try {
        await flushGuideComposition();
        assert.equal(f.introLaunchers.length, 1, '首次进入 1-1 必须发起开场视频');
        assert.equal(f.counts().rendered, 0, '视频未结束前禁止渲染引导对话层');
        assert.equal(markSeen, 0);
        resolveLaunch('skipped');
        await flushGuideComposition(12);
        assert.equal(markSeen, 1, '跳过等同于已看，下次不再重播');
        assert.ok(f.counts().rendered >= 1, '视频结束后补画 1-1 引导');
    } finally {
        f.composition.dispose();
    }
});

test('首玩开场视频：播放失败不写已看标记且照常进入引导', async () => {
    let markSeen = 0;
    const f = fixture(false, false, 'battle', false, true, true, {
        introConfig: INTRO_TEST_CONFIG,
        introStore: { load: () => null, markIntroVideoSeen: () => { markSeen += 1; return true; } },
        introLaunch: () => Promise.resolve('error'),
        startState: INTRO_START_STATE,
    });
    try {
        await flushGuideComposition(12);
        assert.equal(f.introLaunchers.length, 1);
        assert.equal(markSeen, 0, '播放错误不落已看标记，允许下次重试');
        assert.ok(f.counts().rendered >= 1, '播放失败不能卡住新手引导');
    } finally {
        f.composition.dispose();
    }
});

test('首玩开场视频：远端同步显示已推进时不播放，直接进入当前引导', async () => {
    let resolveRemote!: () => void;
    const remoteReady = new Promise<void>(resolve => { resolveRemote = resolve; });
    let saved: Record<string, unknown> | null = null;
    let markSeen = 0;
    const f = fixture(false, false, 'battle', false, true, true, {
        introConfig: INTRO_TEST_CONFIG,
        introStore: { load: () => saved, markIntroVideoSeen: () => { markSeen += 1; return true; } },
        remoteReady: () => remoteReady,
        startState: INTRO_START_STATE,
    });
    try {
        await flushGuideComposition();
        assert.equal(f.introLaunchers.length, 0, '远端进度未落定前不启动视频');
        saved = {
            currentStepId: '1-2', completedSteps: ['1-1'], grantedSteps: [], skipped: false,
            playedEventSteps: [], pendingEventStepId: '', dialogProgress: [],
        };
        resolveRemote();
        await flushGuideComposition(12);
        assert.equal(f.introLaunchers.length, 0, '远端已推进则首期视频不再补播');
        assert.equal(markSeen, 0);
        assert.ok(f.counts().rendered >= 1);
    } finally {
        f.composition.dispose();
    }
});

test('首玩开场视频：组合层销毁时取消进行中的播放器', async () => {
    let resolveLaunch!: (result: 'ended' | 'skipped' | 'error') => void;
    const f = fixture(false, false, 'battle', false, true, true, {
        introConfig: INTRO_TEST_CONFIG,
        introStore: { load: () => null, markIntroVideoSeen: () => true },
        introLaunch: () => new Promise(resolve => { resolveLaunch = resolve; }),
        startState: INTRO_START_STATE,
    });
    await flushGuideComposition();
    assert.equal(f.introLaunchers.length, 1);
    f.composition.dispose();
    assert.equal(f.introLaunchers[0].cancelled, true);
    resolveLaunch('error');
    await tick();
});

for (const stage of ['config', 'frames', 'prefab'] as const) {
    for (const exit of [false, true]) {
        test(`开场准备 ${stage} ${exit ? '退出' : '超时'} 后忽略迟到资源，不记已看`, async () => {
            let release!: (value: unknown) => void;
            let seen = 0;
            const request = new Promise(resolve => { release = resolve; });
            const f = fixture(false, false, 'battle', false, true, true, {
                introConfig: INTRO_TEST_CONFIG,
                introPending: { stage, request },
                introStore: { load: () => null, markIntroVideoSeen: () => { seen++; } },
                startState: INTRO_START_STATE,
            });
            try {
                await flushGuideComposition();
                assert.equal(f.pendingTimers(), 1);
                assert.equal(f.counts().rendered, 0);
                if (exit) f.composition.dispose();
                else f.runTimers();
                await flushGuideComposition(12);
                assert.equal(await f.composition.whenStarted(), !exit);
                assert.equal(f.pendingTimers(), 0);
                const counts = f.counts();
                assert.equal(counts.rendered, exit ? 0 : 1);
                release(stage === 'config' ? INTRO_TEST_CONFIG : {});
                await flushGuideComposition();
                assert.deepEqual(f.counts(), counts);
                assert.equal(f.introLaunchers.length, 0);
                assert.equal(seen, 0);
            } finally {
                f.composition.dispose();
            }
        });
    }
}
