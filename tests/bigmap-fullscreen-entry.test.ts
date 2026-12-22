import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { MainTabEvent, MainTabOutput } from '../assets/script/app/main/MainTabEvents';
import { OfferController } from '../assets/script/app/main/OfferController';
import { MainTabController } from '../assets/script/app/main/MainTabController';
import { MainTab } from '../assets/script/app/main/MainTabModel';
import { createControllerContext } from './helpers/controller-context';
import { componentControllerModule } from './helpers/controller-context';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

interface IEntryOptions {
    parent?: unknown;
    returnHexId?: number;
    bottomInset?: number;
    navigation?: unknown;
    onClose?: () => void;
}

interface IMainTabHostHarness {
    configs: object | null;
    currentTab: number;
    currentPage: object;
    content: object;
    navBar: object;
    openBigMap(): void;
    closeBigMap(): void;
    switchTab(index: number): Promise<void>;
    renderNav(index: number): void;
}

async function makeHost(currentTab = 3, returnHexId?: number) {
    const context = createControllerContext();
    const calls: { configs: object; options: IEntryOptions }[] = [];
    const nav: number[] = [];
    const entry = { isOpen: false, closeCalls: 0, close() { this.closeCalls += 1; },
        open: async (configs: object, options: IEntryOptions) => { calls.push({ configs, options }); } };
    const source = readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const moduleExports: Record<string, unknown> = {};
    runInNewContext(code, {
        exports: moduleExports, console,
        require: (name: string) => {
            if (name.endsWith('/GameNet')) return { GameNet: { instance: { addEvent() {}, removeCaller() {} } } };
            if (name.endsWith('/GameViewClickService')) return { GAME_VIEW_MARK: { World: 1, Other: 2 }, reportGameViewClick() {} };
            if (name.endsWith('/ControllerBase')) return { ControllerBase };
            if (name.endsWith('/MainTabEvents')) return { MainTabEvent, MainTabOutput };
            if (name.endsWith('/MainTabHost')) return { MainTab };
            if (name.endsWith('/MainPageComposition')) return { MainPageComposition: class { territory = null; start() {} dispose() {} } };
            if (name.endsWith('/ComponentController')) return componentControllerModule(context);
            if (name.endsWith('/OfferController')) return { OfferController };
            if (name.endsWith('/MainTabController')) return { MainTabController };
            if (name.endsWith('/MainTabModel')) return { MainTab };
            // 回城 / 快速寻敌那条链订阅「领地页已挂载」；本文件只关心底栏切页。
            if (name.endsWith('/TerritoryEvents')) return {
                TerritoryViewEvent: { Presented: 'presented' },
                TerritoryUiEvent: { Intent: 'territory-intent' },
                TerritoryIntent: { FocusLevel: 'focusLevel' },
                TerritoryCellEvent: { StateChanged: 'territory:cell-state-changed' },
            };
            // 底栏功能锁：表没热 ⇒ 锁态不更新（本文件不测解锁，只要桩可调用）。
            if (name.endsWith('/MainFeatureAccess')) return {
                watchBattleLevel: () => () => {},
                queryFeatureLocksSync: () => null,
                FEATURE_OPEN_TABLE: 'open',
            };
            if (name.endsWith('/CardRepository')) return { cardRepository: {
                prefetchHeroInfos() {}, loadArtConfig: async () => ({}), loadLineupSnapshot: () => null,
            } };
            if (name.endsWith('/FormationService')) return { fetchFormations: async () => {} };
            if (name === 'cc') return {
                _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
                Component: class { isValid = true; }, Node: class {}, Prefab: class {}, UITransform: class {}, CCInteger: 0,
                instantiate: () => ({ getComponent() { return null; }, getComponentInChildren() { return null; }, setParent() {}, setPosition() {}, destroy() {} }), Vec3: { ZERO: {} },
            };
            if (name.endsWith('/BigMapEntry')) return { BigMapEntry: { shared: () => entry } };
            if (name === './MainTabItems') return { mainTabItem: () => undefined };
            return {};
        },
    });
    const host = {
        node: { name: 'MainRoot' }, content: { name: 'Content' }, navBar: { getComponent: () => ({ height: 150 }) },
        currentPage: null as object | null,
        mountPage(node: object) { this.currentPage = node; },
        renderNav(index: number) { nav.push(index); },
        get currentTab() { return composition.tabs.snapshot.currentTab; },
        switchTab(index: number) { return composition.tabs.switchTab(index); },
    };
    const Composition = moduleExports.MainTabsComposition as new (context: unknown, host: unknown, returnHexId?: number) => { tabs: MainTabController<unknown> };
    const composition = new Composition(context, host, returnHexId);
    await host.switchTab(currentTab); nav.length = 0; entry.closeCalls = 0;
    return { host, calls, nav, entry, context };
}

test('战后坐标只消费一次，普通重开不带上次交战位置', async () => {
    const { host, calls } = await makeHost(3, 0);
    await host.switchTab(MainTab.World);
    assert.equal(calls[0].options.returnHexId, 0);
    calls[0].options.onClose?.();
    await host.switchTab(MainTab.World);
    assert.equal(calls[1].options.returnHexId, undefined);
});

test('世界页挂在主界面宿主，由导航提供底栏，无需额外留白', async () => {
    const { host, calls, nav, context } = await makeHost();
    await host.switchTab(6);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].configs, context.configs);
    assert.equal(calls[0].options.parent, host.node);
    assert.equal(calls[0].options.bottomInset, undefined);
    assert.equal(calls[0].options.navigation, host);
    assert.deepEqual(nav, [6]);
    calls[0].options.onClose?.();
    assert.deepEqual(nav, [6, 3]);
});

test('大地图已打开时重复入口不创建第二层页面', async () => {
    const { host, calls, entry } = await makeHost();
    entry.isOpen = true;
    await host.switchTab(6);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.length, 0);
});

test('切换主导航也会取消尚未创建根节点的世界入口', async () => {
    const { host, entry } = await makeHost();
    await host.switchTab(3);
    assert.equal(entry.closeCalls, 1);
});

// 2026-11-05 角色(2) 恢复开放，「联盟」(5) 与「挑战」(4) 保持锁定 ⇒ 四个可切底页都验一遍。
for (const currentTab of [0, 1, 2, 3]) {
    test(`从第 ${currentTab} 页打开世界不切换底页，关闭后保留原页`, async () => {
        const { host, calls, nav } = await makeHost(currentTab);
        const originalPage = host.currentPage;
        const switches: number[] = [];
        await host.switchTab(6);
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(switches, []);
        assert.equal(host.currentTab, currentTab);
        assert.equal(host.currentPage, originalPage);
        assert.equal(calls.length, 1);
        assert.deepEqual(nav, [6]);
        calls[0].options.onClose?.();
        assert.deepEqual(nav, [6, currentTab]);
    });
}
