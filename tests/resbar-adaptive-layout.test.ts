import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as resTypes from '../assets/script/app/common/ResTypes';
import * as mainResBar from '../assets/script/app/main/MainResBarTypes';

function fixture(enabled: boolean, roleProvider?: () => Record<string, unknown> | null) {
    const source = readFileSync('assets/script/app/common/ResBar.ts', 'utf8');
    const dependencies: Record<string, unknown> = {};
    for (const match of source.matchAll(/from '([^']+)'/g)) dependencies[match[1]] = {};
    let cacheCallback: (() => void) | null = null;
    const eventHandlers = new Map<string, (payload: unknown) => void>();
    const roleData = roleProvider ?? (() => ({ gold: 943, coin: 20, gem: 30 }));
    Object.assign(dependencies, {
        cc: {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
            Component: class { isValid = true; },
            Layout: class {},
            Widget: class {},
            UITransform: class {},
        },
        './ResTypes': resTypes,
        '../main/MainResBarTypes': mainResBar,
        '../main/MainRoleRow': { readRoleRow: () => roleData() },
        '../../framework/event/EventMgr': {
            EventMgr: {
                instance: {
                    on: (event: string, fn: (payload: unknown) => void, target?: unknown) => {
                        eventHandlers.set(event, target ? fn.bind(target) : fn);
                    },
                    off: (event: string) => { eventHandlers.delete(event); },
                    emit: () => undefined,
                },
            },
        },
        '../cache/CacheMgr': {
            CacheMgr: {
                instance: {
                    setEventUpdate: (_key: string, _caller: unknown, fn: () => void) => { cacheCallback = fn; },
                    removeEventUpdate: () => { cacheCallback = null; },
                },
            },
        },
    });
    const exports: Record<string, any> = {};
    runInNewContext(
        ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
        }).outputText,
        { exports, require: (name: string) => dependencies[name], console },
    );
    const bar = new exports.ResBar();
    const slots = [0, 1, 2].map(() => ({
        node: { active: true, children: [] },
        value: '',
        amount: null as number | null,
        isFeedbackPlaying: false,
        renderCount: 0,
        shortagePlays: 0,
        resourceKey: '',
        render(cell: { valueText: string; amount: number } | null) {
            this.renderCount += 1;
            this.node.active = !!cell;
            this.value = cell?.valueText ?? '';
            this.amount = cell?.amount ?? null;
        },
        playShortageFeedback() {
            this.shortagePlays += 1;
            this.isFeedbackPlaying = true;
        },
    }));
    [bar.slot0, bar.slot1, bar.slot2] = slots;
    bar.node = { layer: 0, children: [], activeInHierarchy: true };
    let keys = ['gold'];
    const activeCounts: number[] = [];
    let aligned = 0;
    bar.barTransform = { height: 52 };
    bar.slotsLayout = {
        enabled,
        cellSize: { width: 152, height: 52 },
        updateLayout: () => activeCounts.push(slots.filter((slot) => slot.node.active).length),
    };
    bar.barWidget = { updateAlignment: () => { aligned++; } };
    bar.readTables = async () => [[], [], []];
    bar.resolveCells = () => ({ keys, iconByKey: new Map() });
    return {
        bar,
        slots,
        activeCounts,
        keys(value: string[]) { keys = value; },
        get aligned() { return aligned; },
        triggerCacheUpdate() { cacheCallback?.(); },
        triggerShortage(key: string) { eventHandlers.get('ResBar.Shortage')?.({ key }); },
    };
}

test('外部快照模式（itemMode）跟随宿主余额，CmdRole 刷新不覆盖道具数量', async () => {
    const { bar, slots, activeCounts } = fixture(true);
    bar.itemMode = true;
    bar.onLoad();
    bar.renderEntries([{ key: '10901', amount: 12, showPlus: true }]);
    assert.deepEqual(activeCounts, [1]);
    assert.equal(slots[0].value, '12');
    await bar.reload();
    assert.equal(slots[0].value, '12');
    bar.renderEntries([{ key: '10901', amount: 2, showPlus: true }]);
    assert.equal(slots[0].value, '2');
    bar.onDestroy();
});

test('ResBar 根据 1/2/3 个实际资源格重排，再对齐锚边，重填时清理旧格', async () => {
    const f = fixture(true);
    for (const keys of [['gold'], ['gold', 'coin'], ['gold', 'coin', 'gem'], ['gold']]) {
        f.keys(keys);
        await f.bar.reload();
        assert.equal(f.activeCounts.at(-1), keys.length, '先更新显隐，再让 Layout 计算宽度');
        assert.equal(f.bar.barTransform.height, 52);
        assert.equal(f.slots[0].value, '943');
    }
    assert.equal(f.aligned, 4);
    assert.equal(f.slots[1].node.active, false);
    assert.equal(f.slots[2].node.active, false);
});

test('Res0 未绑时 Res1 仍取第二份数据，后面的格子不顶位', async () => {
    const f = fixture(true);
    f.bar.slot0 = null;
    f.keys(['gold', 'coin']);
    await f.bar.reload();
    assert.equal(f.slots[1].value, '20', 'Res1 渲染第二份数据（coin），不顶替 Res0');
    assert.equal(f.slots[2].node.active, false, '没有第三份数据时 Res2 整格隐藏');
});

test('已有固定布局的 ResBar 保留宿主位置和尺寸', async () => {
    const f = fixture(false);
    f.bar.barTransform.height = 106;
    await f.bar.reload();
    assert.equal(f.activeCounts.length, 0);
    assert.equal(f.aligned, 0);
    assert.equal(f.bar.barTransform.height, 106);
});

test('资源反馈逐帧推进所有已绑槽位，空槽跳过且空闲不空转', () => {
    const { bar } = fixture(false);
    const calls: string[] = [];
    let active = true;
    bar.slot0 = { step: () => { calls.push('0'); return active; } };
    bar.slot1 = null;
    bar.slot2 = { step: () => { calls.push('2'); return false; } };
    bar.feedbackActive = true;
    bar.update(1 / 60);
    assert.deepEqual(calls, ['0', '2'], '前槽在播也不能短路掉后槽');
    assert.equal(bar.feedbackActive, true);
    active = false;
    bar.update(1 / 60);
    assert.equal(bar.feedbackActive, false);
    const count = calls.length;
    bar.update(1 / 60);
    assert.equal(calls.length, count, '空闲不继续推进');
});

test('CmdRole 无关字段推送命中 diff 守卫，不重复渲染槽位或重排 Layout', async () => {
    let role = { gold: 500, coin: 20, exp: 1 };
    const f = fixture(true, () => role);
    f.keys(['gold']);
    f.bar.onLoad();
    await f.bar.reload();
    const initialRenders = f.slots[0].renderCount;
    const initialAligned = f.aligned;

    // 仅 exp 变化，gold 未变：同步快路径直接早退
    role = { gold: 500, coin: 20, exp: 99 };
    f.triggerCacheUpdate();
    assert.equal(f.slots[0].renderCount, initialRenders, '关心字段未变时不应重复渲染');
    assert.equal(f.aligned, initialAligned, '关心字段未变时不应触发重排');

    // gold 真实变化：同步更新
    role = { gold: 450, coin: 20, exp: 99 };
    f.triggerCacheUpdate();
    assert.equal(f.slots[0].renderCount, initialRenders + 1);
    assert.equal(f.slots[0].value, '450');
});

test('ResBar 订阅短缺事件：只对 key 匹配的格子播放反馈，销毁后必须退订', () => {
    const f = fixture(true);
    f.slots[0].resourceKey = 'gold';
    f.bar.onLoad();
    f.triggerShortage('mystery');
    assert.equal(f.slots[0].shortagePlays, 0, '没有对应格的事件直接忽略');
    f.triggerShortage('gold');
    assert.equal(f.slots[0].shortagePlays, 1, '匹配 key 的格子播放短缺反馈');
    assert.equal(f.bar.feedbackActive, true, '短缺动画必须点亮心跳');
    f.bar.onDestroy();
    f.triggerShortage('gold');
    assert.equal(f.slots[0].shortagePlays, 1, 'onDestroy 后必须退订');
});

test('共享 ResBar 预挂 Layout 与 Widget，各嵌套宿主均启用自带 Widget；HudTopBar 内联同一套布局件且无重复挂载组件', () => {
    const shared = JSON.parse(readFileSync('assets/resources/ui/common/ResBar.prefab', 'utf8'));
    const resBarUuid = JSON.parse(readFileSync('assets/resources/ui/common/ResBar.prefab.meta', 'utf8')).uuid;
    const widgetFileId = '3f0PLZaXZDkraRcjCVZH2U';
    const bar = shared.find((c: any) => 'slotsLayout' in c);
    assert.equal(shared[bar.slotsLayout.__id__].__type__, 'cc.Layout');
    assert.equal(shared[bar.slotsLayout.__id__]._resizeMode, 1);
    assert.equal(shared[bar.slotsLayout.__id__]._layoutType, 1);
    assert.equal(shared[bar.barWidget.__id__].__type__, 'cc.Widget');

    const hosts = [
        'assets/bundles/main-pages/ui/Store/Store.prefab',
        'assets/bundles/main-pages/ui/adventure/AdventurePage.prefab',
        'assets/bundles/main-pages/ui/card/CardSkill.prefab',
        'assets/bundles/main-pages/ui/card/MineUpgrade.prefab',
        'assets/bundles/main-pages/ui/Tower/TowerPage.prefab',
        'assets/bundles/main-pages/ui/Tower/TowerRecruitPage.prefab',
        'assets/bundles/main-pages/ui/Wall/WallPage.prefab',
    ];
    for (const hostPath of hosts) {
        const host = JSON.parse(readFileSync(hostPath, 'utf8'));
        const info = host.find((o: any) => o.__type__ === 'cc.PrefabInfo' && o.asset?.__uuid__ === resBarUuid);
        assert.ok(info, `${hostPath} 缺少 ResBar 嵌套实例`);
        const instance = host[info.instance.__id__];
        assert.equal((instance.mountedComponents ?? []).length, 0, `${hostPath} 禁止在 ResBar 实例上重复挂载组件`);
        const widgetEnabled = (instance.propertyOverrides ?? [])
            .map((ref: any) => host[ref.__id__])
            .find((ov: any) => host[ov.targetInfo.__id__]?.localID?.[0] === widgetFileId && ov.propertyPath?.[0] === '_enabled');
        assert.equal(widgetEnabled?.value, true, `${hostPath} 必须启用自带 barWidget`);
    }

    // 领地/大地图共用顶栏 HudTopBar 内联了一份 ResBar（领地被 ArenaRoot 嵌套、大地图被 BigMapPage 嵌套），
    // 内联副本必须保留母版的 Layout + Widget 结构与启用状态。
    const hud = JSON.parse(readFileSync('assets/resources/ui/common/HudTopBar.prefab', 'utf8'));
    const resBarNode = hud.find((o: any) => o.__type__ === 'cc.Node' && o._name === 'ResBar');
    assert.ok(resBarNode, 'HudTopBar 缺少 ResBar 节点');
    const comps = (resBarNode._components as { __id__: number }[]).map((ref) => hud[ref.__id__]);
    assert.equal(comps.filter((c: any) => c.__type__ === 'cc.Layout').length, 1, 'ResBar 只能挂一个 Layout');
    assert.equal(comps.filter((c: any) => c.__type__ === 'cc.Widget').length, 1, 'ResBar 只能挂一个 Widget');
    const hudBar = comps.find((c: any) => 'slotsLayout' in c);
    assert.ok(hudBar, 'ResBar 节点缺少 ResBar 组件');
    assert.equal(hud[hudBar.slotsLayout.__id__].__type__, 'cc.Layout');
    assert.equal(hud[hudBar.slotsLayout.__id__]._resizeMode, 1);
    assert.equal(hud[hudBar.slotsLayout.__id__]._layoutType, 1);
    assert.equal(hud[hudBar.barWidget.__id__].__type__, 'cc.Widget');
    assert.equal(hud[hudBar.barWidget.__id__]._enabled, true, 'HudTopBar 必须启用自带 barWidget');
    const slotNodes = (resBarNode._children as { __id__: number }[]).map((ref) => hud[ref.__id__]._name);
    assert.deepEqual(slotNodes, ['Res0', 'Res1', 'Res2', 'Res3', 'Res4']);

    const skill = JSON.parse(readFileSync('assets/bundles/main-pages/ui/card/CardSkill.prefab', 'utf8'));
    const root = skill[skill[0].data.__id__];
    assert.equal(root._children.map((ref: any) => skill[ref.__id__]._name).includes('Currency'), false);
    assert.equal(skill[root._children[0].__id__]._name, 'Dim');
});

test('ResBar.renderEntries 支持多格混合货币与背包道具快照并复用自适应排版', () => {
    const f = fixture(true);
    f.bar.itemMode = true;
    f.bar.renderEntries([
        { key: 'gold', amount: 12379, iconArt: '图标_铜币', showPlus: true },
        { key: '10901', amount: 910, showPlus: true },
        { key: '10902', amount: 15, showPlus: true },
    ]);
    assert.deepEqual(f.activeCounts, [3]);
    assert.equal(f.slots[0].value, '12.3K');
    assert.equal(f.slots[1].value, '910');
    assert.equal(f.slots[2].value, '15');
    assert.equal(f.aligned, 1);
});
