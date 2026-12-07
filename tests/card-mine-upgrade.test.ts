/**
 * 金矿升级（`mineLevelUp`）与 `mine/` MVC + 组合层的单测。
 *
 * `mineLevelUp` 与 `cardLevelUp` 同键不同列：消耗是「金矿碎片 + 金币」，产出是
 * 「每次产金 + 建筑耐久」。同时验证 `MineModel`、`MineController`、`MineRepository`、
 * `MinePopupComposition`、`MineUpgradePage` 与 `MineUpgrade.prefab` 的绑定和生命周期边界。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { evaluateUpgrade } from '../assets/script/app/card/CardUpgradeCost';
import type { ZCItemCounter } from '../assets/script/app/card/CardUpgradeCost';
import {
    buildMineCardLevelUpTable,
    buildMineLevelUpTable,
    mineRowAt,
    mineUpgradeRewardText,
    normalizeMineLevel,
    parseMineLevelUpRow,
} from '../assets/script/app/card/CardMineUpgrade';
import { resolveCardLevelAttrs, resolveCardLevelAttrsPair } from '../assets/script/app/card/CardLevelAttr';
import { CardLineupEvent, type IHeroUpgradedPayload } from '../assets/script/app/card/CardLineupEvents';
import { UpgradeHeroResult, type UpgradeHeroResultEvent } from '../assets/script/app/card/CardUpgradeResults';
import { resBarCellOfRefId, ResBarCell } from '../assets/script/app/common/ResTypes';
import { toCount } from '../assets/script/core/value/Coerce';
import { toCount } from '../assets/script/core/value/Coerce';
import { MineEvent, MineIntent, MineOutput, type MineIntentEvent, type MineOutputEvent } from '../assets/script/app/mine/MineEvents';
import { MineModel, type IMineTables, type MineViewState } from '../assets/script/app/mine/model/MineModel';
import { ZCCardType } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { PopupSession, type IPopupComposition } from '../assets/script/framework/ui/PopupCompositionHost';
import { createControllerContext } from './helpers/controller-context';
import { readRefTable } from './helpers/ref-kvc';

function readMineLevelUp(): readonly IRefmineLevelUp[] {
    const source = readRefTable('mineLevelUp');
    return source.v.map((row) => {
        const entry: Record<string, unknown> = {};
        source.k.forEach((key, index) => { entry[key] = row[index]; });
        return entry;
    }) as unknown as readonly IRefmineLevelUp[];
}

function readRows(name: string): readonly Record<string, unknown>[] {
    const source = readRefTable(name);
    return source.v.map((row) => {
        const entry: Record<string, unknown> = {};
        source.k.forEach((key, index) => { entry[key] = row[index]; });
        return entry;
    });
}

function bagOf(counts: Record<string, number>): ZCItemCounter {
    return (itemId: string) => counts[String(itemId)] ?? 0;
}

function loadModule<T>(file: string, imports: Record<string, unknown>): T {
    const exports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync(file, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(code, {
        exports,
        console,
        Promise,
        require: (name: string) => {
            const key = name.split('/').pop() as string;
            assert.ok(key in imports, `Missing sandbox import ${name} for ${file}`);
            return imports[key];
        },
    });
    return exports as T;
}

const MINE = '2001';
/** 金矿碎片道具（`item.resId`）。 */
const MINE_CARD_ITEM = '18002';
/** roleProperty 7 = 银币（游戏内口语「金币」）。 */
const SILVER = '7';

const ROWS = readMineLevelUp();
const TABLE = buildMineLevelUpTable(ROWS);
const UPGRADE = buildMineCardLevelUpTable(TABLE);
const MINE_TABLES: IMineTables = {
    cardId: MINE,
    heroId: Number(MINE),
    name: '金矿',
    interval: 6,
    levels: TABLE,
    propertyKeys: new Map([[SILVER, 'gold']]),
};

test('mineLevelUp：真实表只有金矿 2001，覆盖 1~50 级', () => {
    assert.equal(TABLE.size, 1);
    assert.equal(TABLE.has(MINE), true);
    const levels = TABLE.get(MINE)!;
    assert.equal(levels.size, 50);
    assert.equal(Math.max(...Array.from(levels.keys())), 50);
});

test('mineLevelUp：1 级是基础态（不消耗），2 级起才是碎片 + 金币', () => {
    const level1 = mineRowAt(TABLE, MINE, 1)!;
    assert.equal(level1.costCardNum, 0, '1 级行是基础档，没有消耗');
    assert.equal(level1.costCoinNum, 0);
    assert.equal(level1.digGoldNum, 10, '与 pvpCard.buildDigGoldNum 同值');
    assert.equal(level1.buildHp, 420, '与 pvpCard.baseHp 同值');

    const level2 = mineRowAt(TABLE, MINE, 2)!;
    assert.equal(level2.costCardID, MINE_CARD_ITEM);
    assert.equal(level2.costCardNum, 10);
    assert.equal(level2.costCoinID, SILVER);
    assert.equal(level2.costCoinNum, 1000);
    assert.equal(level2.digGoldNum, 16);
    assert.equal(level2.buildHp, 470);
});

test('mineLevelUp：1 → 2 的材料行是 [card, coin]，金币不足单独挡', () => {
    const short = evaluateUpgrade(UPGRADE, MINE, 1, bagOf({ [MINE_CARD_ITEM]: 10, [SILVER]: 999 }));
    assert.deepEqual(short.requirements.map((row) => row.key), ['card', 'coin']);
    assert.equal(short.requirements[0].itemId, MINE_CARD_ITEM);
    assert.equal(short.requirements[0].need, 10);
    assert.equal(short.requirements[1].itemId, SILVER);
    assert.equal(short.requirements[1].owned, 999);
    assert.equal(short.requirements[1].need, 1000);
    assert.equal(short.canUpgrade, false);
    assert.equal(short.coinItemId, SILVER);
    assert.equal(short.coinOwned, 999);
    assert.match(short.blockedReason, /金币不足（999\/1000）/);
    assert.equal(short.targetLevel, 2);
    assert.equal(short.maxLevel, 50);

    const ok = evaluateUpgrade(UPGRADE, MINE, 1, bagOf({ [MINE_CARD_ITEM]: 10, [SILVER]: 1000 }));
    assert.equal(ok.canUpgrade, true);
    assert.equal(ok.blockedReason, '');
});

test('mineLevelUp：碎片不够时金币再多也升不了', () => {
    const status = evaluateUpgrade(UPGRADE, MINE, 1, bagOf({ [MINE_CARD_ITEM]: 9, [SILVER]: 99999 }));
    assert.equal(status.canUpgrade, false);
    assert.match(status.blockedReason, /卡牌不足（9\/10）/);
});

test('mineLevelUp：50 级满级，不再出材料行', () => {
    const maxed = evaluateUpgrade(UPGRADE, MINE, 50, bagOf({}));
    assert.equal(maxed.configured, true);
    assert.equal(maxed.maxed, true);
    assert.equal(maxed.requirements.length, 0);
    assert.equal(maxed.maxLevel, 50);
});

test('mineLevelUp：等级属性只落建筑耐久，产金数放到奖励条', () => {
    const attrs = resolveCardLevelAttrsPair(UPGRADE, MINE, 1);
    assert.deepEqual(attrs.current, { maxHp: 0, attack: 0, buildingHp: 420 });
    assert.deepEqual(attrs.next, { maxHp: 0, attack: 0, buildingHp: 470 });
    assert.equal(resolveCardLevelAttrs(UPGRADE, MINE, 10)!.buildingHp, 870);

    assert.equal(mineUpgradeRewardText(TABLE, MINE, 1), '每次产金：10 → 16');
    assert.equal(mineUpgradeRewardText(TABLE, MINE, 49), '每次产金：298 → 304');
    assert.equal(mineUpgradeRewardText(TABLE, MINE, 50), '', '满级没有下一档');
    assert.equal(mineUpgradeRewardText(TABLE, '9999', 1), '', '没有配置的卡为空');
});

test('mineLevelUp：只丢等级 < 1 的行，列类型由导表保证', () => {
    const good = ROWS[0];
    assert.equal(parseMineLevelUpRow({ ...good, level: 0 }), null, '0 级不在 mineLevelUp 里');
    assert.equal(parseMineLevelUpRow({ ...good, level: -1 }), null);
    assert.equal(parseMineLevelUpRow({ ...good, level: Number.NaN }), null);
    assert.deepEqual(parseMineLevelUpRow(good), {
        id: MINE, level: 1, costCardID: MINE_CARD_ITEM, costCardNum: 0,
        costCoinID: SILVER, costCoinNum: 0, digGoldNum: 10, buildHp: 420,
    });
});

test('mineLevelUp：等级兜底按 1 级（常驻系统卡没有 0 级）', () => {
    assert.equal(normalizeMineLevel(0), 1);
    assert.equal(normalizeMineLevel(-3), 1);
    assert.equal(normalizeMineLevel(7), 7);
    assert.equal(normalizeMineLevel(Number.NaN), 1);
});

test('MineModel：纯规则投影当前与下一档、货币与满级态', () => {
    const model = new MineModel(MINE_TABLES, 0);
    assert.equal(model.level, 1, '0 级兜底为 1 级');
    const short = model.present(new Map([[MINE_CARD_ITEM, 10]]), { gold: 999 });
    assert.deepEqual(short.current, { hp: 420, gold: 10 });
    assert.deepEqual(short.next, { hp: 470, gold: 16 });
    assert.equal(short.interval, 6);
    assert.equal(short.targetLevel, 2);
    assert.equal(short.cardCost?.owned, 10);
    assert.equal(short.coinCost?.owned, 999);
    assert.equal(short.canUpgrade, false);
    assert.match(short.blockedReason, /金币不足/);

    model.applyLevel(2);
    const ready = model.present(new Map([[MINE_CARD_ITEM, 20]]), { gold: 1500 });
    assert.equal(ready.level, 2);
    assert.equal(ready.targetLevel, 3);
    assert.equal(ready.canUpgrade, true);
    assert.deepEqual(ready.current, { hp: 470, gold: 16 });
    assert.deepEqual(ready.next, { hp: 520, gold: 22 });

    model.applyLevel(50);
    const maxed = model.present(new Map(), { gold: 0 });
    assert.equal(maxed.maxed, true);
    assert.equal(maxed.next, null);
    assert.equal(maxed.cardCost, null);
    assert.equal(maxed.coinCost, null);
    assert.equal(maxed.canUpgrade, false);
});

test('MineRepository.loadTables：从 ConfigService 加载金矿卡、mineLevelUp 与货币映射', async () => {
    const cards = readRows('pvpCard');
    const properties = JSON.parse(readFileSync('assets/remoteRef/roleProperty.json', 'utf8')) as readonly unknown[];
    const { loadTables } = loadModule<{
        loadTables: (configs: { getTable: (name: string) => Promise<readonly unknown[]> }) => Promise<IMineTables>;
    }>('assets/script/app/mine/MineRepository.ts', {
        TableNames: {
            MINE_LEVEL_UP_TABLE: 'mineLevelUp',
            PVP_CARD_TABLE: 'pvpCard',
            ROLE_PROPERTY_TABLE: 'roleProperty',
        },
        Coerce: { toCount },
        CardMineUpgrade: { buildMineLevelUpTable },
        CardRepository: { cardRepository: {} },
        ResTypes: { resBarCellOfRefId, ResBarCell },
        Coerce: { toCount },
        ZCCombatCatalog: { ZCCardType },
    });

    const tables = await loadTables({
        getTable: async (name: string) => name === 'pvpCard' ? cards : name === 'mineLevelUp' ? ROWS : properties,
    });
    assert.equal(tables.cardId, MINE);
    assert.equal(tables.heroId, Number(MINE));
    assert.equal(tables.name, '金矿');
    assert.equal(tables.interval, 6);
    assert.equal(tables.propertyKeys.get(SILVER), 'gold');
    assert.equal(tables.levels.get(MINE)?.size, 50);
});

function createControllerHarness(options?: {
    levelResult?: number | null;
    items?: Record<string, number>;
    gold?: number;
}) {
    const cacheListeners = new Map<string, Set<{ target: object; fn: () => void }>>();
    const removedCallers: object[] = [];
    let itemCounts = new Map<string, number>(Object.entries(options?.items ?? { [MINE_CARD_ITEM]: 16 }));
    let gold = options?.gold ?? 41200;
    let levelResult: number | null = options && 'levelResult' in options ? (options.levelResult ?? null) : 1;
    const upgradeQueue: Promise<UpgradeHeroResultEvent>[] = [];
    let upgradeCalls = 0;
    let appliedLevel: number | null = null;
    const caller = { tag: 'MineUpgradePage' };

    const { MineController } = loadModule<{
        MineController: new (
            context: ReturnType<typeof createControllerContext>,
            caller: object,
            repository: unknown,
        ) => ControllerBase & { start(): void };
    }>('assets/script/app/mine/MineController.ts', {
        ControllerBase: { ControllerBase },
        EventMgr: { EventMgr },
        CardLineupEvents: { CardLineupEvent },
        CardUpgradeResults: { UpgradeHeroResult },
        ItemBag: { readItemCounts: () => itemCounts },
        MainRoleRow: { readRoleRow: () => ({ gold }) },
        CacheMgr: {
            CacheMgr: {
                instance: {
                    setEventChange(table: string, target: object, fn: () => void) {
                        const set = cacheListeners.get(table) ?? new Set();
                        set.add({ target, fn });
                        cacheListeners.set(table, set);
                    },
                    removeEventChange(table: string, target: object, fn: () => void) {
                        const set = cacheListeners.get(table);
                        if (!set) return;
                        for (const entry of set) {
                            if (entry.target === target && entry.fn === fn) set.delete(entry);
                        }
                    },
                },
            },
        },
        GameNet: { GameNet: { instance: { removeCaller: (target: object) => removedCallers.push(target) } } },
        MineEvents: { MineEvent, MineIntent, MineOutput },
        MineRepository: { mineRepository: {} },
        MineModel: { MineModel },
    });

    const controller = new MineController(createControllerContext(), caller, {
        loadTables: async () => MINE_TABLES,
        loadLevel: async () => levelResult,
        upgrade: async (_heroId: number, requestCaller: object) => {
            assert.equal(requestCaller, caller);
            upgradeCalls++;
            return upgradeQueue.shift() ?? { kind: UpgradeHeroResult.Failed };
        },
        applyLevel: (_heroId: number, level: number) => { appliedLevel = level; },
    });

    return {
        controller,
        caller,
        removedCallers,
        cacheListeners,
        setBag(nextItems: Record<string, number>, nextGold: number) {
            itemCounts = new Map(Object.entries(nextItems));
            gold = nextGold;
        },
        setLevelResult(next: number | null) {
            levelResult = next;
        },
        pushUpgrade(promise: Promise<UpgradeHeroResultEvent>) {
            upgradeQueue.push(promise);
        },
        emitCache(table: 'CmdItem' | 'CmdRole') {
            for (const entry of cacheListeners.get(table) ?? []) {
                entry.fn.call(entry.target);
            }
        },
        get upgradeCalls() { return upgradeCalls; },
        get appliedLevel() { return appliedLevel; },
    };
}

test('MineController：加载、并发去重、提交确认后不闪空且监听缓存变化，退出清理 caller', async () => {
    const h = createControllerHarness();
    const outputs: MineOutputEvent[] = [];
    const upgraded: IHeroUpgradedPayload[] = [];
    const observer = {};
    EventMgr.instance.on(MineEvent.Output, (output: MineOutputEvent) => outputs.push(output), observer);
    EventMgr.instance.on(CardLineupEvent.HeroUpgraded, (payload: IHeroUpgradedPayload) => upgraded.push(payload), observer);
    try {
        h.controller.start();
        assert.equal(outputs[0].kind, MineOutput.Render);
        assert.equal(outputs[0].state, null);
        assert.equal(outputs[0].pending, true);
        await new Promise<void>(resolve => setImmediate(resolve));

        const ready = outputs.at(-1);
        assert.equal(ready?.kind, MineOutput.Render);
        assert.equal(ready.pending, false);
        assert.equal(ready.state?.level, 1);

        const pending = Promise.withResolvers<UpgradeHeroResultEvent>();
        h.pushUpgrade(pending.promise);
        EventMgr.instance.emit(MineEvent.Intent, { kind: MineIntent.Submit });
        EventMgr.instance.emit(MineEvent.Intent, { kind: MineIntent.Submit });
        assert.equal(h.upgradeCalls, 1, '提交期间忽略重复点击');

        const submitting = outputs.at(-1);
        assert.equal(submitting?.kind, MineOutput.Render);
        assert.equal(submitting.pending, true);
        assert.equal(submitting.state?.level, 1, '提交期间保留当前状态，不退回 null 闪烁');

        h.setBag({ [MINE_CARD_ITEM]: 6 }, 40200);
        pending.resolve({ kind: UpgradeHeroResult.Success, heroId: Number(MINE), level: 2 });
        await new Promise<void>(resolve => setImmediate(resolve));

        assert.equal(h.appliedLevel, 2);
        assert.equal(upgraded.length, 1);
        assert.equal(upgraded[0].heroId, Number(MINE));
        assert.equal(upgraded[0].level, 2);
        const tipOut = outputs.at(-2);
        const renderOut = outputs.at(-1);
        assert.equal(tipOut?.kind, MineOutput.Tip);
        assert.equal(tipOut.text, '升级成功');
        assert.equal(renderOut?.kind, MineOutput.Render);
        assert.equal(renderOut.pending, false);
        assert.equal(renderOut.state?.level, 2);
        assert.equal(renderOut.state?.cardCost?.owned, 6);
        assert.equal(renderOut.state?.coinCost?.owned, 40200);

        // 材料不足时直接阻断，不再发协议。
        EventMgr.instance.emit(MineEvent.Intent, { kind: MineIntent.Submit });
        assert.equal(h.upgradeCalls, 1);

        // 背包补齐后通过 CmdItem 缓存事件立即点亮。
        h.setBag({ [MINE_CARD_ITEM]: 20 }, 40200);
        h.emitCache('CmdItem');
        const refreshed = outputs.at(-1);
        assert.equal(refreshed?.kind, MineOutput.Render);
        assert.equal(refreshed.state?.canUpgrade, true);

        h.controller.dispose();
        assert.deepEqual(h.removedCallers, [h.caller]);
        assert.equal(h.cacheListeners.get('CmdItem')?.size ?? 0, 0);
        assert.equal(h.cacheListeners.get('CmdRole')?.size ?? 0, 0);
    } finally {
        EventMgr.instance.offTarget(observer);
        h.controller.dispose();
    }
});

test('MineController：加载失败支持 Retry，升级失败保留原等级', async () => {
    const h = createControllerHarness({ levelResult: null });
    const outputs: MineOutputEvent[] = [];
    const observer = {};
    EventMgr.instance.on(MineEvent.Output, (output: MineOutputEvent) => outputs.push(output), observer);
    try {
        h.controller.start();
        await new Promise<void>(resolve => setImmediate(resolve));
        const failTip = outputs.at(-2);
        const failRender = outputs.at(-1);
        assert.equal(failTip?.kind, MineOutput.Tip);
        assert.equal(failTip.text, '金矿数据加载失败，请重试');
        assert.equal(failRender?.kind, MineOutput.Render);
        assert.equal(failRender.state, null);
        assert.equal(failRender.pending, false);

        h.setLevelResult(1);
        EventMgr.instance.emit(MineEvent.Intent, { kind: MineIntent.Retry });
        await new Promise<void>(resolve => setImmediate(resolve));
        const loaded = outputs.at(-1);
        assert.equal(loaded?.kind, MineOutput.Render);
        assert.equal(loaded.state?.level, 1);

        h.pushUpgrade(Promise.resolve({ kind: UpgradeHeroResult.Offline }));
        EventMgr.instance.emit(MineEvent.Intent, { kind: MineIntent.Submit });
        await new Promise<void>(resolve => setImmediate(resolve));
        assert.equal(h.appliedLevel, null);
        const failUpgradeTip = outputs.at(-2);
        const afterFail = outputs.at(-1);
        assert.equal(failUpgradeTip?.kind, MineOutput.Tip);
        assert.equal(failUpgradeTip.text, '未连接服务器，先登录才能升级');
        assert.equal(afterFail?.kind, MineOutput.Render);
        assert.equal(afterFail.pending, false);
        assert.equal(afterFail.state?.level, 1);
    } finally {
        EventMgr.instance.offTarget(observer);
        h.controller.dispose();
    }
});

test('MinePopupComposition 与入口装配：对标 Wall / 藏品，不耦合 CardPopupComposition', () => {
    class MineUpgradePage {
        renders: Array<{ state: MineViewState | null; pending: boolean }> = [];
        render(state: MineViewState | null, pending: boolean) {
            this.renders.push({ state, pending });
        }
    }
    const tips: string[] = [];
    const controllers: Array<{ context: unknown; caller: object; disposed: number; started: number }> = [];
    const { createMinePopupComposition } = loadModule<{
        createMinePopupComposition: (context: ReturnType<typeof createControllerContext>, view: object) => IPopupComposition | null;
    }>('assets/script/app/bootstrap/MinePopupComposition.ts', {
        PopupCompositionHost: { PopupSession },
        FW: { FW: { showTip: (text: string) => tips.push(text) } },
        MineEvents: { MineEvent, MineOutput },
        MineUpgradePage: { MineUpgradePage },
        MineController: {
            MineController: class {
                disposed = 0;
                started = 0;
                constructor(public context: unknown, public caller: object) {
                    controllers.push(this);
                }
                start() {
                    this.started++;
                    EventMgr.instance.emit(MineEvent.Output, { kind: MineOutput.Render, state: null, pending: true });
                }
                dispose() {
                    this.disposed++;
                }
            },
        },
    });

    const context = createControllerContext();
    assert.equal(createMinePopupComposition(context, {}), null);
    const view = new MineUpgradePage();
    const session = createMinePopupComposition(context, view);
    assert.ok(session);
    session.open(undefined);
    assert.equal(controllers.length, 1);
    assert.equal(controllers[0].caller, view);
    assert.equal(controllers[0].started, 1);
    assert.deepEqual(view.renders, [{ state: null, pending: true }]);

    EventMgr.instance.emit(MineEvent.Output, { kind: MineOutput.Tip, text: '升级成功' });
    assert.deepEqual(tips, ['升级成功']);

    session.dispose();
    assert.equal(controllers[0].disposed, 1);
    EventMgr.instance.emit(MineEvent.Output, { kind: MineOutput.Tip, text: 'after-dispose' });
    assert.deepEqual(tips, ['升级成功']);

    const bootstrap = readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8');
    const mainComposition = readFileSync('assets/script/app/bootstrap/main/MainPageComposition.ts', 'utf8');
    const cardComposition = readFileSync('assets/script/app/bootstrap/card/CardPopupComposition.ts', 'utf8');
    const cardController = readFileSync('assets/script/app/card/CardUpgradeController.ts', 'utf8');
    const cardEvents = readFileSync('assets/script/app/card/CardPopupEvents.ts', 'utf8');
    assert.match(bootstrap, /createMinePopupComposition\(manager\.context, view\)/);
    assert.match(mainComposition, /case RoleOutput\.OpenMine:\s*this\.openPopup\(MineUpgradePage, \{ closeOnBlank: false \}\);/);
    assert.doesNotMatch(mainComposition, /loadMineUpgradeOpenData|openRoleMine/);
    assert.doesNotMatch(cardComposition, /MineUpgradePage|minePage|MineUpgradeOutput|Confirmed/);
    assert.doesNotMatch(cardController, /minePage|MineUpgradeIntent|MineUpgradeOutput|Confirmed/);
    assert.doesNotMatch(cardEvents, /MineUpgradeIntent|MineUpgradeOutput/);
});

test('MineUpgradePage：事件绑定、幂等渲染与失败重试、提交态与满级态行为正确', () => {
    class NodeStub {
        active = true;
        private readonly handlers = new Map<string, { callback: () => void; target: object }>();
        on(event: string, callback: () => void, target: object): void { this.handlers.set(event, { callback, target }); }
        emit(event: string): void { const entry = this.handlers.get(event); if (entry) entry.callback.call(entry.target); }
    }
    const label = () => ({ string: '', color: null as unknown });
    const btn = () => ({ node: new NodeStub(), interactable: false });
    class PopupBaseStub {
        closed = 0;
        closeByButton() { this.closed++; }
    }
    const { MineUpgradePage } = loadModule<{
        MineUpgradePage: new () => Record<string, any> & {
            onInit(): void;
            render(state: MineViewState | null, pending: boolean): void;
        };
    }>('assets/script/app/mine/view/MineUpgradePage.ts', {
        cc: {
            _decorator: { ccclass: () => (v: unknown) => v, property: () => () => {} },
            Button: { EventType: { CLICK: 'click' } },
            Color: class {},
            Label: class {},
            Node: NodeStub,
            Sprite: class {},
        },
        EventMgr: { EventMgr },
        PopupBase: { PopupBase: PopupBaseStub },
        RedDot: { RedDot: class {} },
        MineEvents: { MineEvent, MineIntent },
    });

    const page = new MineUpgradePage();
    page.title = label();
    page.badge = label();
    page.level = label();
    page.nextLevel = label();
    page.levelArrow = new NodeStub();
    page.hp = label();
    page.nextHp = label();
    page.hpArrow = new NodeStub();
    page.interval = label();
    page.gold = label();
    page.nextGold = label();
    page.goldArrow = new NodeStub();
    page.materials = new NodeStub();
    page.cardCost = label();
    page.coinCost = label();
    page.hint = label();
    page.upgradeButton = btn();
    page.upgradeSprite = { grayscale: false };
    page.upgradeLabel = label();
    page.upgradeDot = { active: false, setRedDot(v: boolean) { this.active = v; } };
    page.backButton = btn();
    page.enoughColor = 'enough';
    page.lackColor = 'lack';

    const intents: Array<{ intent: MineIntentEvent; source: object | undefined }> = [];
    const listener = {};
    EventMgr.instance.on(MineEvent.Intent, (intent: MineIntentEvent, source: object | undefined) => intents.push({ intent, source }), listener);
    try {
        page.onInit();
        assert.equal(page.hint.string, '金矿加载中…');
        assert.equal(page.upgradeButton.interactable, false);

        // 加载失败：按钮切换为重试并派发 MineIntent.Retry。
        page.render(null, false);
        assert.equal(page.hint.string, '金矿数据加载失败');
        assert.equal(page.upgradeLabel.string, '重试');
        assert.equal(page.upgradeButton.interactable, true);
        page.upgradeButton.node.emit('click');
        assert.equal(intents.at(-1)?.intent.kind, MineIntent.Retry);
        assert.equal(intents.at(-1)?.source, undefined);

        // 正常可升级状态：属性对比、材料高亮、红点开启，点击派发 Submit。
        const model = new MineModel(MINE_TABLES, 1);
        const readyState = model.present(new Map([[MINE_CARD_ITEM, 10]]), { gold: 1000 });
        page.render(readyState, false);
        assert.equal(page.level.string, '1级');
        assert.equal(page.nextLevel.string, '2级');
        assert.equal(page.hp.string, '420');
        assert.equal(page.nextHp.string, '470');
        assert.equal(page.interval.string, '6 秒');
        assert.equal(page.gold.string, '10');
        assert.equal(page.nextGold.string, '16');
        assert.equal(page.materials.active, true);
        assert.equal(page.cardCost.color, 'enough');
        assert.equal(page.coinCost.color, 'enough');
        assert.equal(page.upgradeButton.interactable, true);
        assert.equal(page.upgradeDot.active, true);
        assert.equal(page.upgradeLabel.string, '升级');

        page.upgradeButton.node.emit('click');
        assert.equal(intents.at(-1)?.intent.kind, MineIntent.Submit);

        // 提交中：保留当前数据，不闪退回占位，按钮置灰并显示「升级中…」。
        page.render(readyState, true);
        assert.equal(page.hp.string, '420');
        assert.equal(page.upgradeButton.interactable, false);
        assert.equal(page.upgradeSprite.grayscale, true);
        assert.equal(page.upgradeDot.active, false);
        assert.equal(page.upgradeLabel.string, '升级中…');

        // 满级：隐藏目标档与材料区，显示「已满级」。
        model.applyLevel(50);
        page.render(model.present(new Map(), { gold: 0 }), false);
        assert.equal(page.materials.active, false);
        assert.equal(page.levelArrow.active, false);
        assert.equal(page.hpArrow.active, false);
        assert.equal(page.goldArrow.active, false);
        assert.equal(page.upgradeLabel.string, '已满级');
        assert.equal(page.upgradeButton.interactable, false);

        page.backButton.node.emit('click');
        assert.equal(page.closed, 1);
    } finally {
        EventMgr.instance.offTarget(listener);
    }
});

test('MineUpgradePage 与 MineUpgrade.prefab 绑定完整且无 Card 耦合', () => {
    const pageSource = readFileSync('assets/script/app/mine/view/MineUpgradePage.ts', 'utf8');
    const meta = JSON.parse(readFileSync('assets/script/app/mine/view/MineUpgradePage.ts.meta', 'utf8')) as { uuid: string };
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/card/MineUpgrade.prefab', 'utf8')) as Array<Record<string, unknown>>;

    assert.equal(meta.uuid, '5e71daf5-abd2-4d5b-b06f-f2916f45adc7');
    const comp = prefab.find((entry) => entry.__type__ === '5e71dr1q9JNW7Bv8pFvRa3H');
    assert.ok(comp, 'MineUpgrade.prefab 必须保留 MineUpgradePage 组件引用');
    for (const key of [
        'title', 'badge', 'level', 'nextLevel', 'levelArrow',
        'hp', 'nextHp', 'hpArrow', 'interval', 'gold', 'nextGold', 'goldArrow',
        'materials', 'cardCost', 'coinCost', 'hint',
        'upgradeButton', 'upgradeSprite', 'upgradeLabel', 'upgradeDot', 'backButton',
        'enoughColor', 'lackColor',
    ]) {
        assert.ok(comp[key] !== undefined, `MineUpgrade.prefab 缺少绑定字段 ${key}`);
    }
    assert.doesNotMatch(pageSource, /CardPopupEvents|CardPresentations|CardUpgradeController|CardUpgradeModel/);
    assert.match(pageSource, /EventMgr\.instance\.emit\(MineEvent\.Intent/);
});
