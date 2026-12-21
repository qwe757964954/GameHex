import { type ITestDamageStatsPopup, runtimeFixture, deferred, flush as flushRuntime } from './helpers/battle-runtime';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ZC_BATTLE_EVENTS } from '../assets/script/app/zcds/application/ZCBattleEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { assetPath } from './helpers/asset-paths';
import * as DamageStats from '../assets/script/app/zcds/model/ZCDamageStats';

/** 品级底框按 rarity 1..4 的顺序，与 `GameRunAway.prefab` 的 `qualityFrames` 一致。*/
const QUALITY_FRAME_NAMES = [
    'common_img_pzk_03',
    'common_img_pzk_04',
    'common_img_pzk_02',
    'common_img_pzk_01',
] as const;

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function load(file: string, dependencies: Record<string, unknown>) {
    const context = { exports: {} as any, console, require: (name: string) => {
        if (name.endsWith('/ZCBattleEvents')) return { ZC_BATTLE_EVENTS };
        assert.ok(name in dependencies, name); return dependencies[name];
    } };
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    runInNewContext(code, context); return context.exports;
}
const decorator = { ccclass: () => (value: unknown) => value, property: () => () => {} };
const { ZCGameUiEvent } = load('assets/script/app/zcds/application/ZCGameHudEvents.ts', {});

/**
 * 弹窗替身：`open` 挂起（由用例手动兑现）。总线在**控制器自己**身上（`uiEvents`），订阅也在
 * `bindUiEvents` 里注册 —— 所以这里只要一个能 `close` 的壳，事件由用例直接往 `game.uiEvents` 派发。
 */
function popupStub(closed: number[] = []) {
    return { close: (reason: number) => closed.push(reason) };
}

test('战斗统计弹窗初始化绑定双页签与双虚拟列表，切页签重算列并回顶，关闭清空条数', async () => {
    const { GameRunAway } = load('assets/script/app/zcds/ui/GameRunAway.ts', {
        cc: { _decorator: decorator, Button: { EventType: { CLICK: 'click' } }, Sprite: class {}, SpriteFrame: class {} },
        '../../../framework/ui/PopupBase': { PopupBase: class { canCloseOnBlank() { return true; } } },
        '../../../vscrollview/VScrollView': { VirtualScrollView: class {} },
        '../model/ZCDamageStats': DamageStats,
        '../application/ZCGameHudEvents': { ZCGameUiEvent },
        './RunAwayUnitItem': { RunAwayUnitItem: class {} },
        '../view/ZCTheme': { ZC_EFFECT_COLORS: { idleSeat: { r: 120, g: 122, b: 128, a: 255 } } },
        '../../HeadArt': {},
        '../../common/SpriteFrameCache': { createIconLoader: () => async () => null },
    });
    const list = () => ({ renderItemFn: null as any, total: 0, scrolls: 0, setTotalCount(n: number) { this.total = n; }, scrollToTop() { this.scrolls++; } });
    const clicks = new Map<string, Function>();
    const button = (name: string) => ({ node: { on: (event: string, fn: Function) => clicks.set(name, fn) } });
    const popup = new GameRunAway();
    (popup as any).isValid = true;
    (popup as any).resourceScope = { disposed: false };
    const onFrame = { spriteFrame: 'on' }, offFrame = { spriteFrame: 'off' };
    popup.damageTab = button('damage'); popup.takenTab = button('taken');
    popup.damageTabBg = { spriteFrame: onFrame }; popup.takenTabBg = { spriteFrame: offFrame };
    popup.ownList = list(); popup.enemyList = list();
    popup.onInit();
    assert.equal(popup.damageTabBg.spriteFrame, onFrame, '默认伤害页签亮底');
    assert.equal(popup.takenTabBg.spriteFrame, offFrame);
    assert.equal(typeof popup.ownList.renderItemFn, 'function');
    assert.equal(typeof popup.enemyList.renderItemFn, 'function');
    const units = [
        { owner: ZCOwner.Player, unitId: 'a', cardId: 'a', name: '我方输出', iconKey: '', rarity: 3 as const, damage: 300, damageTaken: 10 },
        { owner: ZCOwner.Player, unitId: 'b', cardId: 'b', name: '我方坦克', iconKey: '', rarity: 1 as const, damage: 0, damageTaken: 900 },
        { owner: ZCOwner.Enemy, unitId: 'c', cardId: 'c', name: '敌方输出', iconKey: '', rarity: 4 as const, damage: 200, damageTaken: 100 },
    ];
    await popup.onOpen({ units });
    assert.equal(popup.ownList.total, 1, '伤害页签过滤 0 输出单位');
    assert.equal(popup.enemyList.total, 1);
    clicks.get('taken')!.call(popup);
    assert.equal(popup.takenTabBg.spriteFrame, onFrame, '点承伤页签后亮底转移');
    assert.equal(popup.damageTabBg.spriteFrame, offFrame);
    assert.equal(popup.ownList.total, 2);
    assert.equal(popup.enemyList.total, 1);
    assert.equal(popup.ownList.scrolls, 2, '打开回顶一次、切页签回顶一次');
    assert.equal(popup.enemyList.scrolls, 2);
    assert.equal(popup.canCloseOnBlank(), true, '统计弹窗点空白可关');
    popup.onClose();
    assert.equal(popup.ownList.total, 0);
    assert.equal(popup.enemyList.total, 0);
});

test('神器结果弹吐司，模型与意图在运行控制器内处理', () => {
    const h = runtimeFixture();
    try {
        h.runtime.currentModel.useArtifact = () => ({ ok: true, message: '神器结果' });
        EventMgr.instance.emit(ZCGameUiEvent.UseArtifact);
        assert.ok(h.calls.includes('tip:神器结果'));
        const count = h.calls.filter(call => call.startsWith('tip:')).length;
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, -1);
        assert.equal(h.calls.filter(call => call.startsWith('tip:')).length, count);
    } finally { h.dispose(); }
});

test('战斗统计按单位渲染左右虚拟列表：数据刷新原位更新，切页签重算条数与可见行', async () => {
    const { GameRunAway } = load('assets/script/app/zcds/ui/GameRunAway.ts', {
        cc: { _decorator: decorator, Button: { EventType: { CLICK: 'click' } }, Sprite: class {}, SpriteFrame: class {} },
        '../../../framework/ui/PopupBase': { PopupBase: class {} },
        '../../../vscrollview/VScrollView': { VirtualScrollView: class {} },
        '../model/ZCDamageStats': DamageStats,
        '../application/ZCGameHudEvents': { ZCGameUiEvent },
        './RunAwayUnitItem': { RunAwayUnitItem: class {} },
        '../view/ZCTheme': { ZC_EFFECT_COLORS: { idleSeat: { r: 120, g: 122, b: 128, a: 255 } } },
        '../../HeadArt': {},
        '../../common/SpriteFrameCache': { createIconLoader: () => async (name: string) => ({ name }) },
    });
    const list = () => ({ renderItemFn: null as any, total: -1, scrolls: 0, setTotalCount(n: number) { this.total = n; }, scrollToTop() { this.scrolls++; } });
    const button = () => ({ node: { on() {} } });
    const popup = new GameRunAway();
    (popup as any).isValid = true;
    (popup as any).resourceScope = { disposed: false };
    popup.damageTab = button(); popup.takenTab = button();
    popup.damageTabBg = { spriteFrame: { name: 'on' } }; popup.takenTabBg = { spriteFrame: { name: 'off' } };
    popup.qualityFrames = QUALITY_FRAME_NAMES.map(name => ({ name }));
    popup.ownList = list(); popup.enemyList = list();
    popup.onInit();
    const units = [
        { owner: ZCOwner.Player, unitId: 'p1', cardId: 'p1', name: '豌豆游侠', iconKey: '', rarity: 4 as const, damage: 600, damageTaken: 100 },
        { owner: ZCOwner.Player, unitId: 'p2', cardId: 'p2', name: '巨力坚果', iconKey: '', rarity: 2 as const, damage: 300, damageTaken: 800 },
        { owner: ZCOwner.Enemy, unitId: 'e1', cardId: 'e1', name: '火焰树妖', iconKey: '', rarity: 3 as const, damage: 200, damageTaken: 50 },
    ];
    await popup.onOpen({ units });
    assert.equal(popup.ownList.total, 2);
    assert.equal(popup.enemyList.total, 1);
    const calls: any[] = [];
    const bases: any[] = [];
    const row = {
        render: (value: number, total: number, _frame: unknown, base: unknown) => { calls.push({ value, total }); bases.push(base); },
        clear: () => calls.push('clear'),
    };
    const node = { getComponent: () => row };
    popup.ownList.renderItemFn(node, 0);
    assert.deepEqual(calls.at(-1), { value: 600, total: 900 }, '分母 = 我方全队合计（600 + 300），不是列内最大值');
    assert.deepEqual(bases.at(-1), { name: 'common_img_pzk_01' }, '金品级底框复用品级卡框原图 pzk_01');
    popup.ownList.renderItemFn(node, 1);
    assert.deepEqual(calls.at(-1), { value: 300, total: 900 }, '同一列共用同一个分母');
    assert.deepEqual(bases.at(-1), { name: 'common_img_pzk_04' }, '蓝品级底框走 pzk_04');
    popup.enemyList.renderItemFn(node, 0);
    assert.deepEqual(calls.at(-1), { value: 200, total: 200 }, '敌方分母 = 该席位合计（只有一席时等于它自己）');
    assert.deepEqual(bases.at(-1), { name: 'common_img_pzk_02' }, '紫品级底框走 pzk_02');
    units[0].damage = 900;
    popup.refresh(units);
    assert.equal(popup.ownList.total, 2, '数据刷新不增删行');
    assert.equal(popup.ownList.scrolls, 1, '数据刷新不回顶');
    popup.ownList.renderItemFn(node, 0);
    assert.deepEqual(calls.at(-1), { value: 900, total: 1200 }, '原位更新：分母跟着合计一起变（900 + 300）');
    popup.ownList.renderItemFn(node, 9);
    assert.equal(calls.at(-1), 'clear', '越界槽位清空复用组件');
});
test('敌方列跟随头像栏选中：默认席位序最小的敌方，切换后按该席位重算并回顶', async () => {
    const { GameRunAway } = load('assets/script/app/zcds/ui/GameRunAway.ts', {
        cc: { _decorator: decorator, Button: { EventType: { CLICK: 'click' } }, Sprite: class {}, SpriteFrame: class {} },
        '../../../framework/ui/PopupBase': { PopupBase: class {} },
        '../../../vscrollview/VScrollView': { VirtualScrollView: class {} },
        '../model/ZCDamageStats': DamageStats,
        '../application/ZCGameHudEvents': { ZCGameUiEvent },
        './RunAwayUnitItem': { RunAwayUnitItem: class {} },
        '../view/ZCTheme': { ZC_EFFECT_COLORS: { idleSeat: { r: 120, g: 122, b: 128, a: 255 } } },
        '../../HeadArt': {},
        '../../common/SpriteFrameCache': { createIconLoader: () => async () => null },
    });
    const list = () => ({ renderItemFn: null as any, total: -1, scrolls: 0, setTotalCount(n: number) { this.total = n; }, scrollToTop() { this.scrolls++; } });
    const button = () => ({ node: { on() {} } });
    const popup = new GameRunAway();
    (popup as any).isValid = true;
    (popup as any).resourceScope = { disposed: false };
    popup.damageTab = button(); popup.takenTab = button();
    popup.damageTabBg = { spriteFrame: null }; popup.takenTabBg = { spriteFrame: null };
    popup.ownList = list(); popup.enemyList = list();
    popup.onInit();
    const row = (owner: string, cardId: string, damage: number) => ({
        owner: owner as never, unitId: cardId, cardId, name: cardId, iconKey: '',
        rarity: 1 as const, damage, damageTaken: 0, deckOrder: 0,
    });
    const units = [
        row('player', 'p1', 10),
        row('enemy', 'e1', 300),
        row('enemy2', 'e2a', 900),
        row('enemy2', 'e2b', 100),
    ];
    const seats = { owners: ['player', 'enemy', 'enemy2'] as never, profiles: new Map() };
    await popup.onOpen({ units, seats });
    assert.equal(popup.enemyList.total, 1, '默认只显示席位序最小的那一方（enemy），不把两方合并');
    assert.equal(popup.enemyList.scrolls, 1, '打开时回顶一次');
    (popup as any).selectEnemy('enemy2');
    assert.equal(popup.enemyList.total, 2, '切到 enemy2 后按它重算');
    assert.equal(popup.enemyList.scrolls, 2, '换敌方 = 换一批行，回顶');
    (popup as any).selectEnemy('enemy2');
    assert.equal(popup.enemyList.scrolls, 2, '重复点同一方不重算');
    popup.refresh(units);
    assert.equal(popup.enemyList.total, 2, '实时刷新保留当前选中，不退回默认');
    assert.equal(popup.enemyList.scrolls, 2, '刷新不回顶');
    popup.onClose();
});
test('胜负和平局自动结算一次，返回使用组合层导航端口', async () => {
    for (const status of ['victory', 'defeat', 'draw'] as const) {
        const h = runtimeFixture();
        try {
            h.forceStatus(status);
            for (let i = 0; i < 3; i++) EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
            await flushRuntime();
            assert.equal(h.requests.length, 1);
            assert.equal((h.pages[0] as { victory: boolean }).victory, status === 'victory');
            EventMgr.instance.emit(ZCGameUiEvent.SettlementConfirm);
            assert.ok(h.calls.includes('navigate'));
        } finally { h.dispose(); }
    }
});
test('确定先关页再导航，重复点击不重复导航，切流取消原样重开', async () => {
    const h = runtimeFixture();
    try {
        EventMgr.instance.emit(ZCGameUiEvent.Retreat); await flushRuntime();
        EventMgr.instance.emit(ZCGameUiEvent.SettlementConfirm);
        EventMgr.instance.emit(ZCGameUiEvent.SettlementConfirm);
        assert.ok(h.calls.indexOf('close') < h.calls.indexOf('navigate'));
        assert.equal(h.calls.filter(call => call === 'navigate').length, 1);
        h.settleSwitch(false); await flushRuntime();
        assert.equal(h.pages.length, 2); assert.equal(h.pages[0], h.pages[1]);
        assert.equal(h.requests.length, 1);
    } finally { h.dispose(); }
});
test('主动撤退冻结业务，退出统一关闭统计和指南', async () => {
    const h = runtimeFixture();
    EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
    EventMgr.instance.emit(ZCGameUiEvent.OpenGuide); await flushRuntime();
    EventMgr.instance.emit(ZCGameUiEvent.Retreat);
    let develops = 0;
    h.runtime.currentModel.developHex = () => { develops++; return { ok: true, message: '' }; };
    EventMgr.instance.emit(ZCGameUiEvent.HexClick, 1);
    assert.equal(develops, 0);
    h.dispose();
    assert.ok(h.calls.includes('damageClose')); assert.ok(h.calls.includes('guideClose'));
});
test('退出后迟到的统计和指南窗口立即关闭，旧意图不再导航', async () => {
    for (const event of [ZCGameUiEvent.OpenDamageStats, ZCGameUiEvent.OpenGuide]) {
        const pending = deferred<ITestDamageStatsPopup | null>(); let closed = 0;
        const h = runtimeFixture({}, false, undefined, { openDamage: () => pending.promise, openGuide: () => pending.promise });
        EventMgr.instance.emit(event); await flushRuntime(); h.dispose();
        pending.resolve({ isOpen: true, refresh() {}, close: () => closed++ }); await flushRuntime();
        EventMgr.instance.emit(ZCGameUiEvent.ReturnToMain);
        assert.equal(closed, 1); assert.equal(h.calls.includes('navigate'), false);
    }
});

test('结算页「查看完整队伍」用冻结的席位统计弹面板，重复点击不叠窗', async () => {
    const h = runtimeFixture();
    try {
        h.forceStatus('victory');
        for (let i = 0; i < 3; i++) EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
        await flushRuntime();
        // 结算请求带上本局统计（MVP 卡与「查看完整队伍」共用这一份）
        const request = h.requests[0];
        assert.ok(request.units, '结算请求必须带 units');
        // 这一局没有伤害（夹具不打仗）⇒ 按 2026-12-09 需求用**阵容第一张卡**兜底：
        // 玩家一张卡都没翻也要有卡站台，输出/承伤按 0 展示，不再把 MVP 整组收起。
        const mvp = request.mvp;
        assert.ok(mvp, '一张卡都没翻也要出 MVP（阵容第一张卡兜底）');
        assert.equal(mvp.unitId, '68001', '兜底卡 = 阵容第一张卡（豌豆游侠）');
        assert.equal(mvp.dealtRateText, '0%');
        assert.equal((h.pages[0] as { mvp: { unitId: string } }).mvp.unitId, '68001');
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
        await flushRuntime();
        const opened = h.calls.filter(call => call.startsWith('viewTeam:'));
        assert.equal(opened.length, 1, '第一次点击应打开统计面板');
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
        await flushRuntime();
        assert.equal(h.calls.filter(call => call.startsWith('viewTeam:')).length, 1, '已开着的窗口不重复弹');
    } finally { h.dispose(); }
});

test('战斗统计 Prefab 绑定完整：双虚拟列表、两页签与面板内边界按设计稿落位', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/battle/ui/GameRunAway.prefab', 'utf8'));
    for (const object of prefab) {
        JSON.stringify(object, (key, value) => { if (key === '__id__') assert.ok(value >= 0 && value < prefab.length); return value; });
    }
    const script = prefab.find((x: any) => x.ownList && x.enemyList);
    assert.ok(script, 'GameRunAway 必须绑定左右两个虚拟列表');
    const listOf = (ref: any) => prefab[ref.__id__];
    const nodeOf = (comp: any) => prefab[comp.node.__id__];
    const compOf = (node: any, type: string) => node._components
        .map((ref: any) => prefab[ref.__id__]).find((x: any) => x.__type__ === type);
    const compOfIn = (data: any[], node: any, type: string) => node._components
        .map((ref: any) => data[ref.__id__]).find((x: any) => x.__type__ === type);
    const ownList = listOf(script.ownList), enemyList = listOf(script.enemyList);
    for (const [list, name] of [[ownList, 'OwnList'], [enemyList, 'EnemyList']] as const) {
        assert.equal(list.__type__, '544earF5qRLB4JTuTnSr11+', `${name} 必须挂 VirtualScrollView`);
        assert.equal(list.useVirtualList, true);
        assert.equal(list.direction, 0);
        assert.equal(list.itemCreationMode, 1);
        assert.equal(list.spacing, 6);
        assert.equal(list.headerSpacing, 8);
        assert.equal(list.totalCount, 0);
        assert.equal(list.interactive, true, `${name} 必须接管触摸才能上下滑`);
        const itemMeta = JSON.parse(readFileSync(assetPath('ui/RunAwayUnitItem.prefab.meta'), 'utf8'));
        assert.equal(list.itemPrefab.__uuid__, itemMeta.uuid, `${name} 必须复用 RunAwayUnitItem 预制体`);
        const node = nodeOf(list);
        assert.equal(node._name, name);
        const contentRef = node._children.find((ref: any) => prefab[ref.__id__]._name === 'content');
        assert.ok(contentRef, `${name} 必须有 content 容器，否则 VirtualScrollView.start() 会直接返回`);
        assert.equal(list.content.__id__, contentRef.__id__, `${name} 的 content 必须绑定到虚拟列表`);
        const contentTransform = compOf(prefab[contentRef.__id__], 'cc.UITransform');
        assert.equal(contentTransform._anchorPoint.y, 1);
        assert.equal(contentTransform._contentSize.width, 242);
        const transform = compOf(node, 'cc.UITransform');
        assert.equal(transform._contentSize.width, 242);
        assert.equal(transform._contentSize.height, 435);
        assert.equal(transform._anchorPoint.y, 1);
        assert.ok(node._lpos.y <= 542 / 2, `${name} 顶部不能越过面板`);
        assert.ok(node._lpos.y - transform._contentSize.height >= -542 / 2, `${name} 底部不能越过面板`);
        assert.ok(node._lpos.x - 121 >= -542 / 2 && node._lpos.x + 121 <= 542 / 2, `${name} 左右不能越过面板`);
    }
    assert.equal(nodeOf(ownList)._lpos.x, -136);
    assert.equal(nodeOf(enemyList)._lpos.x, 128);

    // 敌方席位头像栏：脚本必须绑上容器；容器锚点在右沿，右沿与敌方列右沿对齐
    // （只有 1 个敌方时贴最右），且落在「敌方」标头与列表之间的标题带里。
    const seatsNode = prefab.find((x: any) => x.__type__ === 'cc.Node' && x._name === 'EnemySeats');
    assert.ok(seatsNode, 'GameRunAway 必须有 EnemySeats 容器');
    assert.ok(script.enemySeats, 'GameRunAway 脚本必须绑定 EnemySeats');
    assert.equal(prefab[script.enemySeats.__id__], seatsNode);
    const seatsTransform = compOf(seatsNode, 'cc.UITransform');
    assert.equal(seatsTransform._contentSize.width, 151, '「敌方」标头右侧到敌方列右沿的净宽');
    assert.equal(seatsTransform._contentSize.height, 44);
    assert.equal(seatsTransform._anchorPoint.x, 1, '右锚点：子节点从原点向左排，天然右对齐');
    assert.equal(seatsNode._lpos.x, nodeOf(enemyList)._lpos.x + 242 / 2, '右沿 = 敌方列右沿');
    assert.equal(seatsNode._lpos.y, 189, '与「我方 / 敌方」标头同一条基线');
    assert.ok(seatsNode._lpos.y + 44 / 2 <= 238.5 - 41 / 2, '不能顶到两个页签');
    const enemyHeader = prefab.find((x: any) => x.__type__ === 'cc.Node' && x._name === 'EnemyHeader');
    const headerLabel = compOf(enemyHeader, 'cc.Label');
    assert.equal(headerLabel._string, '敌方');
    assert.ok(enemyHeader._lpos.x + compOf(enemyHeader, 'cc.UITransform')._contentSize.width
        <= seatsNode._lpos.x - seatsTransform._contentSize.width, '头像栏不能压到「敌方」二字');

    // 席位槽与选中白框由 prefab 预挂载：3 个槽对齐 ZC_OWNER_ORDER 的 3 个敌方，代码只启停 / 排位 / 换图。
    assert.deepEqual(seatsNode._children.map((ref: any) => prefab[ref.__id__]._name),
        ['Seat0', 'Seat1', 'Seat2', 'SeatRing'], 'EnemySeats 下固定 3 个席位槽 + 1 个白框');
    for (let index = 0; index < 3; index += 1) {
        const chipRef = seatsNode._children[index];
        const chip = prefab[chipRef.__id__];
        assert.equal(script.seatChips[index].__id__, chipRef.__id__, `seatChips[${index}] 必须绑定 Seat${index}`);
        const chipTransform = compOf(chip, 'cc.UITransform');
        assert.equal(chipTransform._contentSize.width, 40);
        assert.equal(chipTransform._contentSize.height, 40);
        assert.equal(chip._active, false, '槽位默认收起，由 applySeatChips 按席位启用');
        assert.equal(compOf(chip, 'cc.Sprite')._sizeMode, 0, '头像必须 CUSTOM 尺寸，不跟原图裁切');
        assert.equal(compOf(chip, 'cc.Button')._transition, 0, '席位槽点击不需要缩放 / 换色过渡');
    }
    const ringNode = prefab[seatsNode._children[3].__id__];
    assert.equal(script.seatRing.__id__, seatsNode._children[3].__id__, 'seatRing 必须绑定 SeatRing');
    assert.equal(compOf(ringNode, 'cc.UITransform')._contentSize.width, 40);
    assert.equal(compOf(ringNode, 'cc.Sprite')._type, 1, '选中白框使用九宫格 Sprite（prim_rect_border）');

    // 品级底框直接绑在脚本数组上，顺序 = rarity 1..4；运行时只按 rarity 取，不再按名加载。
    assert.equal(script.qualityFrames.length, 4, 'qualityFrames 必须按 rarity 1..4 绑定 4 张 pzk 原图');
    QUALITY_FRAME_NAMES.forEach((name, index) => {
        const meta = JSON.parse(readFileSync(assetPath(`image/frame/${name}.png.meta`), 'utf8'));
        assert.equal(script.qualityFrames[index].__uuid__, meta.subMetas.f9941.uuid, `qualityFrames[${index}] 必须是 ${name}`);
    });

    const runawaySource = readFileSync('assets/script/app/zcds/ui/GameRunAway.ts', 'utf8');
    for (const banned of ['new Node(', 'addComponent(']) {
        assert.equal(runawaySource.includes(banned), false, `席位槽必须由 prefab 预挂载，GameRunAway.ts 不得出现 ${banned}`);
    }
    assert.equal(runawaySource.includes('RunAwayQualityArt'), false, '品级底框已由 prefab 绑定，不再运行时按名加载');

    const tabOn = JSON.parse(readFileSync(assetPath('image/gameui/damage_stats_tab_on.png.meta'), 'utf8'));
    const tabOff = JSON.parse(readFileSync(assetPath('image/gameui/damage_stats_tab_off.png.meta'), 'utf8'));
    const damageBg = listOf(script.damageTabBg), takenBg = listOf(script.takenTabBg);
    assert.equal(damageBg._spriteFrame.__uuid__, tabOn.subMetas.f9941.uuid, '默认选中伤害页签（亮底）');
    assert.equal(takenBg._spriteFrame.__uuid__, tabOff.subMetas.f9941.uuid);
    for (const [ref, text] of [[script.damageTab, '伤害统计'], [script.takenTab, '承伤统计']] as const) {
        const button = listOf(ref);
        assert.equal(button.__type__, 'cc.Button');
        const node = nodeOf(button);
        const label = node._children.map((child: any) => compOf(prefab[child.__id__], 'cc.Label')).find(Boolean);
        assert.equal(label._string, text);
        assert.equal(label._fontSize, 20);
    }

    const titleNode = prefab.find((x: any) => x.__type__ === 'cc.Node' && x._name === 'Title');
    const title = compOf(titleNode, 'cc.Label');
    assert.equal(title._string, '战斗统计');
    assert.equal(title._fontSize, 24);

    const item = JSON.parse(readFileSync('assets/bundles/battle/ui/RunAwayUnitItem.prefab', 'utf8'));
    for (const object of item) {
        JSON.stringify(object, (key, value) => { if (key === '__id__') assert.ok(value >= 0 && value < item.length); return value; });
    }
    const itemScript = item.find((x: any) => x.base && x.avatar && x.valueLabel && x.fill);
    assert.ok(itemScript, '列表项必须绑定底框 / 头像 / 数值 / 进度条');
    const itemRoot = item[1];
    const itemTransform = compOfIn(item, itemRoot, 'cc.UITransform');
    assert.equal(itemTransform._contentSize.width, 242);
    assert.equal(itemTransform._contentSize.height, 69);
    const avatar = item[itemScript.avatar.__id__];
    const frameMeta = JSON.parse(readFileSync(assetPath('image/frame/common_img_pzk_02.png.meta'), 'utf8'));
    const avatarNodeId = item[avatar.node.__id__]._parent.__id__;
    const avatarNode = item[avatarNodeId];
    assert.equal(avatar._spriteFrame, null);
    // 头像位 = 69×69 的 Mask 容器：整张 pzk（103×126）挂在子节点 Base 上，上对齐后被裁成方形底。
    const avatarTransform = compOfIn(item, avatarNode, 'cc.UITransform');
    assert.equal(avatarTransform._contentSize.width, 69);
    assert.equal(avatarTransform._contentSize.height, 69);
    const mask = compOfIn(item, avatarNode, 'cc.Mask');
    assert.ok(mask, 'Avatar 必须是 RECT Mask：没有它整张 pzk 的底部卡名条会漏出来');
    assert.equal(mask._type, 0);
    assert.equal(mask._inverted, false);
    const base = item[itemScript.base.__id__];
    assert.equal(base.__type__, 'cc.Sprite');
    const baseNode = item[base.node.__id__];
    assert.equal(baseNode._parent.__id__, avatarNodeId, 'Base 必须挂在 Mask 容器下才会被裁');
    const baseTransform = compOfIn(item, baseNode, 'cc.UITransform');
    assert.equal(baseTransform._contentSize.height, 85, 'Base 比 Mask 高，多出来的部分正好是卡名条');
    assert.equal(base._spriteFrame.__uuid__, frameMeta.subMetas.f9941.uuid, '底框默认挂紫色品级底（pzk 原图，运行时按品级换同尺寸整图）');
    const fill = item[itemScript.fill.__id__];
    assert.equal(fill._type, 3, '进度条填充必须用 FILLED，按比例裁切');
    assert.equal(fill._fillType, 0);
    assert.equal(fill._fillRange, 1, '预制体默认满条，运行时 render 再按数据裁切');
});

/**
 * 「查看完整队伍」敌方排序的第二关键字：死亡先后。
 *
 * 名次从结算前排行榜拿，死亡先后必须由模型自己在「该席位最后一座已开发建筑被拆」那一拍记下来 ——
 * 结算期只读快照，事后推不出来（`ZCOutcomeSystem` 只判胜负，不留时刻）。
 */
test('死亡顺序：席位被拆光时记录先后，重开清零', () => {
    const model = readFileSync('assets/script/app/zcds/model/ZCGameModel.ts', 'utf8');
    assert.match(model, /private readonly defeatOrder: ZCOwner\[\] = \[\];/, '必须有个只增的先后队列');
    assert.match(model, /get defeatedOrder\(\): readonly ZCOwner\[\] \{/, '结算侧要能只读拿到');
    const record = model.indexOf('this.recordDefeat(defender);');
    assert.ok(record > 0, '拆光那一刻必须记录');
    assert.ok(record > model.indexOf('developedCount(defender) === 0'),
        '必须挂在「已开发地块归零」分支里，不能每次拆建筑都记');
    assert.ok(model.includes('if (this.defeatOrder.indexOf(owner) >= 0) return;'),
        '同一席位只记首次（多座建筑同帧倒时不能重复入列）');
    assert.ok(model.includes('this.defeatOrder.length = 0;'), '重开一局必须清零，否则上一局的顺序会带进来');
});

/**
 * MVP 无战绩兜底的接线：模型给「翻出即算」的宽名单，控制器把它补进候选并带上品阶，
 * 排序规则（品阶 → 等级 → 兵种 id 降序）在 `ZCSettlementMvp` 的纯函数里。
 *
 * 分开守的理由：控制器这层是私有方法 + 真实对局夹具，行为测试要造「翻出但 0 伤害」的局面
 * 成本高；规则本身已有纯函数行为测试，这里只保证两个零件确实接上了。
 */
test('MVP 候选：控制器把玩家翻出的牌补进候选并带品阶', () => {
    const runtime = readFileSync('assets/script/app/zcds/application/ZCBattleRuntimeController.ts', 'utf8');
    assert.ok(runtime.includes('for (const card of model.playedCards)'),
        '必须读 `playedCards`（账本只收出过伤/承伤的卡，翻出来 0 伤害的不在里面）');
    assert.ok(runtime.includes('if (card.owner !== ZCOwner.Player || !card.unitId) continue;'),
        '只补玩家这一席，且必须有兵种 id（纯建筑卡没有骨骼模型，站上去是空框）');
    assert.ok(runtime.includes('rarity: deckCard?.rarity ?? definition.rarity ?? ZCCardRarity.Green'),
        '品阶缺省按最低，查不到的卡不能在并列里占便宜');
    assert.ok(runtime.includes('counted.has(`${card.owner}:${card.cardId}`)'),
        '账本里已有行不重复补（同一张卡会出现两次、分母也重复）');
});
