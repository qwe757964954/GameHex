import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { LoginOutput, LoginUiEvent } from '../assets/script/app/login/LoginEvents';
import type { ILoginControllerOptions } from '../assets/script/app/login/LoginController';
import { createControllerContext } from './helpers/controller-context';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';

const root = 'assets/script/app/bootstrap';
function sources(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
        ? sources(`${directory}/${entry.name}`) : entry.name.endsWith('.ts') ? [`${directory}/${entry.name}`] : []);
}

test('bootstrap lifecycle entry points delegate controller/model construction to named factories', () => {
    const files = sources(root);
    // 精确清单而非计数：每加一个弹窗组合会话都要显式纳入本用例，并受下面的命名工厂约束。
    assert.deepEqual(
        files.filter(file => file.endsWith('Composition.ts')).map(file => file.split('/').pop()).sort(),
        [
            'BattleComposition.ts', 'CardPopupComposition.ts', 'GuideComposition.ts', 'LeagueCreatePopupComposition.ts',
            'LeagueDonatePopupComposition.ts', 'LeaguePopupComposition.ts', 'LoginComposition.ts',
            'MainPageComposition.ts', 'MainTabsComposition.ts', 'MatchingComposition.ts',
            'MinePopupComposition.ts', 'MonthCardGiftPopupComposition.ts', 'PostLoginComposition.ts',
            'RankMatchPopupComposition.ts', 'RoleSkinPopupComposition.ts', 'StaminaHarvestPopupComposition.ts',
            'TowerPopupComposition.ts', 'TowerRecruitComposition.ts', 'TreasurePopupComposition.ts', 'WallPopupComposition.ts',
        ],
    );
    for (const file of files) {
        const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        function inspect(node: ts.Node): void {
            if (ts.isConstructorDeclaration(node) || ts.isMethodDeclaration(node) && ['mount', 'open', 'onLoad'].includes(node.name.getText(source))) {
                function inspectConstruction(child: ts.Node): void {
                    if (ts.isNewExpression(child)) assert.doesNotMatch(child.expression.getText(source), /(?:Controller|Model|Root|Entry)$/, file);
                    ts.forEachChild(child, inspectConstruction);
                }
                if (node.body) inspectConstruction(node.body);
            }
            ts.forEachChild(node, inspect);
        }
        inspect(source);
    }
});

test('controller initialization contracts group operational dependencies by responsibility', () => {
    const contracts = [
        ['login/LoginController', 'ILoginControllerOptions'], ['loading/PostLoginController', 'IPostLoginControllerOptions'],
        ['matching/MatchingController', 'IMatchingControllerOptions'], ['main/MainTabController', 'IMainTabControllerOptions'],
        ['role/RoleController', 'IRoleControllerOptions'], ['league/LeagueTabController', 'ILeagueTabControllerOptions'],
        ['card/CardLineupController', 'ICardLineupControllerOptions'], ['card/CardUpgradeController', 'ICardUpgradeControllerOptions'],
        ['card/LineupBoardController', 'ILineupBoardControllerOptions'],
        ['league/LeagueEditController', 'ILeagueEditControllerOptions'],
        ['league/LeagueCreateController', 'ILeagueCreateControllerOptions'],
        ['league/LeagueDonateController', 'ILeagueDonateControllerOptions'],
        ['guide/application/GuideController', 'IGuideControllerOptions'],
        ['zcds/application/ZCBattleRuntimeContract', 'IZCBattleRuntimeServices'],
        ['zcds/application/ZCBattleSettlementController', 'IZCBattleSettlementServices'],
    ];
    for (const [file, name] of contracts) {
        const source = ts.createSourceFile(file, readFileSync(`assets/script/app/${file}.ts`, 'utf8'), ts.ScriptTarget.Latest, true);
        const contract = source.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === name);
        assert.ok(contract && ts.isInterfaceDeclaration(contract), name);
        for (const member of contract.members) {
            const memberName = member.name?.getText(source);
            if (memberName === 'failed' || (name === 'ICardUpgradeControllerOptions' && memberName === 'loadUpgradedArt')) continue;
            assert.ok(!ts.isMethodSignature(member) && !(ts.isPropertySignature(member) && member.type && ts.isFunctionTypeNode(member.type)), `${name}.${memberName}`);
        }
    }
});

function loginFixture(activationFails = false, cleanupFails = false) {
    const calls: string[] = [], failure = new Error('view activation failed');
    let options: ILoginControllerOptions;
    let controllerRef: object | null = null;
    let resolvePanel: (panel: { isValid: boolean; close(): void }) => void;
    const pendingPanel = new Promise<{ isValid: boolean; close(): void }>(resolve => { resolvePanel = resolve; });
    const page = { setTitleVisible() {} };
    let mounted = false;
    const node = {
        isValid: true, getComponent: () => page, setPosition() {},
        setParent() { if (activationFails) throw failure; mounted = true; },
        destroy() { calls.push('destroy'); this.isValid = false; if (cleanupFails) throw new Error('destroy failed'); },
    };
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(readFileSync(`${root}/login/LoginComposition.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console: { ...console, error() {} }, require(name: string) {
        if (name === 'cc') return { instantiate: () => node, Prefab: class {}, Vec3: { ZERO: {} } };
        if (name.endsWith('/ControllerBase')) return { ControllerBase };
        if (name.endsWith('/ResourceScope')) return { ResourceScope };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/LoginEvents')) return { LoginOutput, LoginUiEvent };
        if (name.endsWith('/EngineMain')) return { EngineMain: { isMiniGameWeiXin: false, isMiniGameDouyin: false } };
        if (name.endsWith('/CardRepository')) return { cardRepository: { bindHeroSession: value => { assert.equal(value, null); calls.push('clear-heroes'); } } };
        if (name.endsWith('/LoginRoot')) return { LoginRoot: class { configureGateway() {} } };
        if (name.endsWith('/LoginProtocol')) return { LoginGateway: class {} };
        if (name.endsWith('/LoginController')) return { LoginController: class {
            constructor(_context: unknown, dependencies: ILoginControllerOptions) { controllerRef = this; options = dependencies; calls.push('controller'); }
            start() { assert.equal(mounted, true, 'attach initializes the view before controller output'); calls.push('start'); }
            dispose() { calls.push('dispose'); }
        } };
        if (name.endsWith('/ServerSelectPanel')) {
            return {
                ServerSelectPanel: {
                    async open(params?: { scope?: ResourceScope }) {
                        if (params?.scope?.disposed) return null;
                        const panel = await pendingPanel;
                        if (!panel) return null;
                        if (params?.scope?.disposed) {
                            panel.close();
                            return null;
                        }
                        params?.scope?.defer(() => panel.close());
                        return panel;
                    },
                },
            };
        }
        return {};
    } });
    const Composition = exports.LoginComposition as new (context: unknown, network: unknown, host: unknown) => ControllerBase & {
        preload(context: { resources: ResourceScope; cancelled: boolean }): Promise<void>; mount(): void;
    };
    const composition = new Composition(createControllerContext(), {}, {});
    const preloadScope = new ResourceScope('login-conventions');
    composition.scope.defer(() => calls.push('resources'));
    return { composition, calls, failure, preloadScope,
        get controller() { return controllerRef; },
        get options() { return options; }, resolvePanel: panel => resolvePanel(panel),
        preload: () => composition.preload({ resources: preloadScope, cancelled: false }),
    };
}

test('tab page node is destroyed once by the composition that creates and mounts it', () => {
    const page = readFileSync(`${root}/main/MainPageComposition.ts`, 'utf8');
    const tabs = readFileSync(`${root}/main/MainTabsComposition.ts`, 'utf8');
    assert.doesNotMatch(page, /root\.destroy\(\)/, '传入的根节点只读，销毁归创建者');
    assert.ok(tabs.indexOf('instantiate(prefab)') < tabs.indexOf('this.host.mountPage(node)'));
    assert.equal((tabs.match(/page\.node\.destroy\(\)/g) ?? []).length, 1, '页面节点只经 releasePage 销毁一次');
    assert.match(tabs, /private releasePage\(page: TabPage \| null\): void/);
    assert.match(tabs, /this\.releasePage\(previous\)/);
    assert.match(tabs, /this\.own\(\(\) => this\.releaseCurrentPage\(\)\)/);
});

test('login assembly failure stops controller before destroying view and releasing resources', async () => {
    const h = loginFixture(true);
    await h.preload();
    assert.throws(() => h.composition.mount(), error => error === h.failure);
    assert.deepEqual(h.calls, ['clear-heroes', 'controller', 'dispose', 'destroy', 'resources']);
    h.composition.dispose(); h.preloadScope.dispose();
    assert.equal(h.calls.length, 5);
});

test('login server popup completing after exit closes without retaining a stale panel', async () => {
    const h = loginFixture();
    try {
        assert.throws(() => h.composition.mount(), /LoginRoot 没有可挂载的预加载资源/);
        await h.preload();
        assert.deepEqual(h.calls, []);
        h.composition.mount();
        assert.throws(() => h.composition.mount(), /LoginRoot 没有可挂载的预加载资源/);
        assert.deepEqual(h.calls, ['clear-heroes', 'controller', 'start']);
        EventMgr.instance.emit(LoginUiEvent.Output, { kind: 'openServers', servers: [], selectedServerId: null });
        h.composition.dispose();
        let closed = 0;
        h.resolvePanel({ isValid: true, close() { closed++; } });
        await new Promise(resolve => setImmediate(resolve));
        EventMgr.instance.emit(LoginUiEvent.Output, { kind: 'closeServers' });
        assert.equal(closed, 1);
    } finally { h.composition.dispose(); h.preloadScope.dispose(); }
});

test('login cleanup failure still releases resources and preserves the activation error', async () => {
    const h = loginFixture(true, true);
    await h.preload();
    assert.throws(() => h.composition.mount(), error => error === h.failure);
    assert.deepEqual(h.calls, ['clear-heroes', 'controller', 'dispose', 'destroy', 'resources']);
    h.preloadScope.dispose();
});
