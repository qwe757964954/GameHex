import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as MainJump from '../assets/script/app/main/MainJump';
import * as TabModel from '../assets/script/app/main/MainTabModel';
import * as TabEvents from '../assets/script/app/main/MainTabEvents';
import * as TerritoryEvents from '../assets/script/app/territory/application/TerritoryEvents';
import { parseMainTaskRows } from '../assets/script/app/maintask/MainTaskTable';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { OfferController } from '../assets/script/app/main/OfferController';
import { createControllerContext } from './helpers/controller-context';

const { JumpType, MainJumpKind, requestMainJump, resolveMainJump } = MainJump;
const { MainTab, mainTabTarget } = TabModel;
const tick = () => new Promise(resolve => setImmediate(resolve));

function ref(name: string): unknown {
    return JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'));
}

test('真实任务表的前往编号使用当前页签和玩法', () => {
    const daily = ref('dayChallengeActTask') as { goto: number }[];
    for (const task of daily) assert.ok(resolveMainJump(task), `每日挑战 goto=${task.goto}`);
    assert.deepEqual(resolveMainJump({ goto: 2 }), { kind: MainJumpKind.Tab, tab: MainTab.Territory });
    assert.deepEqual(resolveMainJump({ goto: JumpType.FastFight }), {
        kind: MainJumpKind.Tab, tab: MainTab.Territory, focusLevel: true,
    });
    assert.deepEqual(mainTabTarget(MainTab.Territory), { kind: 'page', path: 'ui/main/ArenaRoot' });

    const compact = ref('taskMain') as { k: string[]; v: unknown[][] };
    const main = parseMainTaskRows(compact.v.map(row => Object.fromEntries(compact.k.map((key, i) => [key, row[i]]))));
    for (const task of main.values()) {
        if (task.targetType !== 47 && task.targetType !== 48) continue;
        const route = resolveMainJump({ mainTaskType: task.targetType, goto: task.goto });
        assert.equal(route?.kind, MainJumpKind.Tab);
        if (route?.kind !== MainJumpKind.Tab) continue;
        assert.equal(route.tab, MainTab.Territory);
        // 48（发起战斗）走快速寻敌，47（翻开地块）走「待解锁那一格」；两条互斥，别同时带。
        assert.equal(!!route.focusLevel, task.targetType === 48);
        assert.equal(!!route.focusUnlock, task.targetType === 47);
    }
    const levelThree = main.get(500002)!;
    assert.deepEqual(resolveMainJump({ mainTaskType: levelThree.targetType, goto: levelThree.goto }), {
        kind: MainJumpKind.Tab, tab: MainTab.Territory,
    });
    // 表里 47 的 goto 混填了 1/2/4/7：这些编号一概不生效，落点恒为领地 + 待解锁聚焦。
    assert.deepEqual(resolveMainJump({ mainTaskType: 47, goto: 1 }), {
        kind: MainJumpKind.Tab, tab: MainTab.Territory, focusUnlock: true,
    });

    const sevenDay = ref('sevenDayTask') as { goto: number; resId: number }[];
    assert.deepEqual(resolveMainJump(sevenDay.find(row => row.resId === 10010)!), {
        kind: MainJumpKind.Popup, target: 'hang',
    });
    const league = ref('taskUnion') as { k: string[]; v: number[][] };
    const allianceShop = league.v.find(row => row[0] === 501003)!;
    assert.deepEqual(resolveMainJump({ goto: allianceShop[league.k.indexOf('goto')] }), {
        kind: MainJumpKind.Popup, target: 'leagueShop',
    });
    assert.deepEqual(resolveMainJump({ goto: JumpType.CityBuild }), { kind: MainJumpKind.Popup, target: 'wall' });
    assert.deepEqual(resolveMainJump({ limitTimeTaskType: 8 }), { kind: MainJumpKind.Tab, tab: MainTab.Territory });
    assert.deepEqual(resolveMainJump({ goto: 8 }), { kind: MainJumpKind.Tab, tab: MainTab.Shop });
    for (const goto of [0, -1, 2.9, NaN, 999, JumpType.ShenYuan]) assert.equal(resolveMainJump({ goto }), null);
});

const compositionCode = ts.transpileModule(readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function fixture(currentTab: number = MainTab.Role) {
    const tips: string[] = [];
    const switched: number[] = [];
    const opened: Array<{ scope: ResourceScope }> = [];
    let finishTab: (success: boolean) => void;
    class PopupBase {
        resourceScope = new ResourceScope('test popup');
        isPopupOpen = true;
        popupLayer = 0;
        depth = 0;
        close() {
            this.isPopupOpen = false;
            this.resourceScope.dispose();
        }
    }
    class LeagueStorePage extends PopupBase {
        static async open(params: { scope: ResourceScope }) {
            opened.push(params);
            const popup = new LeagueStorePage();
            popup.depth = 2;
            return popup;
        }
    }
    class MainTabController {
        snapshot = { revision: 0, currentTab };
        unlockedTabs = new Set<number>();
        switchTab(tab: number) {
            switched.push(tab);
            this.snapshot.revision++;
            return new Promise<void>(resolve => {
                finishTab = success => {
                    if (success) this.snapshot.currentTab = tab;
                    resolve();
                };
            });
        }
        dispose() {}
    }
    const parent = new PopupBase();
    const source = new PopupBase();
    source.depth = 1;
    const imports: Record<string, unknown> = {
        ControllerBase: { ControllerBase }, EventMgr: { EventMgr }, PopupBase: { PopupBase },
        PopupManager: { PopupManager: { inst: { openedPopups: [parent, source] } } },
        OfferController: { OfferController }, MainTabController: { MainTabController }, MainJump, MainTabModel: TabModel, MainTabEvents: TabEvents,
        TerritoryEvents, LeagueStorePage: { LeagueStorePage },
        MainTabHost: { MainTab }, MainChestRewardCoordinator: { MainChestRewardCoordinator: class { dispose() {} } },
        FW: { FW: { showTip: (text: string) => tips.push(text) } },
        GameNet: { GameNet: { instance: { removeCaller() {} } } },
        // 组合层构造时订阅 CmdBattleLevel（关卡进度变化后重算页签解锁），这里只要求桩可调用。
        // `queryFeatureLocksSync` 返回 null = 表没热，锁态不更新（本文件不测功能解锁）。
        MainFeatureAccess: {
            watchBattleLevel: () => () => {},
            queryFeatureLocksSync: () => null,
            FEATURE_OPEN_TABLE: 'open',
        },
    };
    const exports = {} as { MainTabsComposition: new (context: unknown, host: object) => ControllerBase };
    runInNewContext(compositionCode, {
        exports,
        console,
        require: (path: string) => imports[path.split('/').pop()!] ?? {},
    });
    const composition = new exports.MainTabsComposition(createControllerContext(), {});
    return {
        composition, parent, source, switched, opened, tips,
        finishTab: (success: boolean) => finishTab(success),
    };
}

test('切页等待成功才关闭来源弹窗，失败可重试，在途点击去重', async t => {
    const h = fixture();
    t.after(() => h.composition.dispose());
    const intent = { goto: JumpType.Fight };
    requestMainJump(h.source, intent);
    requestMainJump(h.source, intent);
    assert.deepEqual(h.switched, [MainTab.Territory]);
    assert.equal(h.source.isPopupOpen, true);
    h.finishTab(false);
    await tick();
    assert.equal(h.source.isPopupOpen, true);
    assert.equal(h.tips.length, 1);

    requestMainJump(h.source, intent);
    h.finishTab(true);
    await tick();
    assert.equal(h.source.isPopupOpen, false);
    assert.equal(h.parent.isPopupOpen, false);
});

test('目标弹窗沿用来源作用域，未开放的目标保留来源', async t => {
    const h = fixture();
    t.after(() => h.composition.dispose());
    requestMainJump(h.source, { goto: JumpType.LeagueShop });
    await tick();
    assert.equal(h.opened[0].scope, h.source.resourceScope);
    assert.equal(h.source.isPopupOpen, true);

    requestMainJump(h.source, { goto: JumpType.ShenYuan });
    assert.equal(h.tips.length, 1);
    assert.equal(h.source.isPopupOpen, true);
    assert.deepEqual(h.switched, []);
});

test('道具途径的快速战斗切到领地，等首屏就绪后派发快速寻敌', async t => {
    const h = fixture();
    const caller = {};
    const intents: string[] = [];
    EventMgr.instance.on(TerritoryEvents.TerritoryUiEvent.Intent, event => { intents.push(event.intent.kind); }, caller);
    t.after(() => {
        EventMgr.instance.offTarget(caller);
        h.composition.dispose();
    });
    const jump = { goto: JumpType.FastFight };
    requestMainJump(h.source, jump);
    requestMainJump(h.source, jump);
    assert.deepEqual(h.switched, [MainTab.Territory]);
    assert.equal(h.source.isPopupOpen, true);
    h.finishTab(true);
    await tick();
    assert.equal(h.source.isPopupOpen, false);
    assert.deepEqual(intents, []);
    EventMgr.instance.emit(TerritoryEvents.TerritoryViewEvent.Presented);
    EventMgr.instance.emit(TerritoryEvents.TerritoryViewEvent.Presented);
    await tick();
    assert.deepEqual(intents, [TerritoryEvents.TerritoryIntent.FocusLevel]);
});

test('翻开地块任务切到领地后派发「待解锁聚焦」，只在首屏就绪时发一次', async t => {
    const h = fixture();
    const caller = {};
    const intents: string[] = [];
    EventMgr.instance.on(TerritoryEvents.TerritoryUiEvent.Intent, event => { intents.push(event.intent.kind); }, caller);
    t.after(() => {
        EventMgr.instance.offTarget(caller);
        h.composition.dispose();
    });
    requestMainJump(h.source, { mainTaskType: 47, goto: 1 });
    assert.deepEqual(h.switched, [MainTab.Territory]);
    h.finishTab(true);
    await tick();
    // 首屏没呈现之前不许发：那时页面还没有地图态，选了也指不到格子。
    assert.deepEqual(intents, []);
    EventMgr.instance.emit(TerritoryEvents.TerritoryViewEvent.Presented);
    EventMgr.instance.emit(TerritoryEvents.TerritoryViewEvent.Presented);
    await tick();
    assert.deepEqual(intents, [TerritoryEvents.TerritoryIntent.FocusNextUnlock]);
});

test('已经站在领地页时点前往，不再等 Presented，切页一落定就聚焦待解锁格', async t => {
    const h = fixture(MainTab.Territory);
    const caller = {};
    const intents: string[] = [];
    EventMgr.instance.on(TerritoryEvents.TerritoryUiEvent.Intent, event => { intents.push(event.intent.kind); }, caller);
    t.after(() => {
        EventMgr.instance.offTarget(caller);
        h.composition.dispose();
    });
    // 页面早已呈现：同页签切页不会重建页面，也就不会再有第二条 Presented。
    EventMgr.instance.emit(TerritoryEvents.TerritoryViewEvent.Presented);
    await tick();
    requestMainJump(h.source, { mainTaskType: 47, goto: 2 });
    h.finishTab(true);
    await tick();
    assert.deepEqual(intents, [TerritoryEvents.TerritoryIntent.FocusNextUnlock]);
});
