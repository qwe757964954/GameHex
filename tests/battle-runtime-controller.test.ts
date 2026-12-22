import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZC_RUNTIME_CONFIG } from '../assets/script/app/zcds/model/ZCRuntimeConfigStore';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { compileZCNeutralResourceCatalog } from '../assets/script/app/zcds/model/ZCNeutralResourceGroup';
import { ZCBattleSettlementController } from '../assets/script/app/zcds/application/ZCBattleSettlementController';
import { createControllerContext } from './helpers/controller-context';
import type { ZCBattlePopupCommandEvent } from '../assets/script/app/zcds/application/ZCBattleEvents';
import { ZCBattlePopupCommand } from '../assets/script/app/zcds/application/ZCBattleEvents';
import { ZC_BATTLE_TYPE_RANK_MATCH } from '../assets/script/app/battle/BattleStartModel';
import type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../assets/script/app/zcds/application/ZCBattleRuntimeContract';
import { type ITestBattlePopup, type ITestDamageStatsPopup, runtimeFixture, flush, deferred } from './helpers/battle-runtime';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ZC_BATTLE_EVENTS } from '../assets/script/app/zcds/application/ZCBattleEvents';
import { ZCGameUiEvent } from '../assets/script/app/zcds/application/ZCGameHudEvents';
import type { IZCChapterBattleOutcome } from '../assets/script/app/battle/BattleResultService';
import { GAME_AUDIO } from '../assets/script/app/ResConst';
import { battleDrawSoundOf } from '../assets/script/app/zcds/application/ZCBattleRuntimeController';
import { GuideEvent, type GuideOutputEvent } from '../assets/script/app/guide/application/GuideEvents';
import { findCatalogCard, getPlayerDeck, type ZCDeckCard } from '../assets/script/app/zcds/model/ZCCombatCatalog';

test('战斗翻地块的抽卡音按品阶四选一：抽空 / 蓝绿 / 紫 / 金', () => {
    // 用户 2026-11-24：「抽空播战斗中抽空音效；抽出蓝绿卡都播蓝绿卡音效；
    // 抽出紫卡播紫卡音效；抽出金卡播金卡音效」——四颗是**按品阶**分档，
    // 与领地那三颗（按奖励数量分大小）不是一套刻度。
    assert.equal(battleDrawSoundOf(undefined), GAME_AUDIO.drawEmpty);
    assert.equal(battleDrawSoundOf(1), GAME_AUDIO.drawGreenBlue);
    assert.equal(battleDrawSoundOf(2), GAME_AUDIO.drawGreenBlue);
    assert.equal(battleDrawSoundOf(3), GAME_AUDIO.drawPurple);
    assert.equal(battleDrawSoundOf(4), GAME_AUDIO.drawGold);
    // 四颗互不相同，别把两颗映射到同一个键上（尤其蓝绿与紫）。
    assert.equal(new Set([GAME_AUDIO.drawEmpty, GAME_AUDIO.drawGreenBlue, GAME_AUDIO.drawPurple, GAME_AUDIO.drawGold]).size, 4);
});

test('战斗内点击地块按实际抽到的卡牌品阶播音，开发不了 / 拖拽中静默', () => {
    const played: string[] = [];
    const h = runtimeFixture({}, false, undefined, { playSound: key => played.push(key) });
    try {
        const model = h.runtime.currentModel;
        assert.ok(model);
        model.addDebugGold(100000);
        // 用 GM 指定卡把品阶钉死：声源必须来自 `ZCDevelopResult.cardRarity`（模型算出来的），
        // 不能是控制器自己猜的 —— 所以同时验 `cardReveals` 里真有这张卡。
        const deck = getPlayerDeck().filter(card => card.unitId);
        let verified = 0;
        for (const rarity of [4, 3, 2, 1] as const) {
            const card = deck.find(entry => entry.rarity === rarity);
            if (!card || !model.setDebugDrawCard(card.id, 1).ok) continue;
            const hex = model.snapshot.hexes.find(cell => model.canPlayerDevelop(cell.id));
            if (!hex) break;
            played.length = 0;
            EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
            assert.deepEqual(played, [battleDrawSoundOf(rarity)], `${rarity} 卡应播对应音效`);
            assert.ok(model.cardReveals.some(reveal => reveal.cardId === card.id), `应真的抽出 ${card.id}`);
            verified += 1;
        }
        assert.ok(verified > 0, '测试卡组里至少要有一张带单位的可翻格卡');
        // 同一格已开发 ⇒ 不可开发 ⇒ 静默，不会一直点一直响。
        const developed = model.snapshot.hexes.find(cell => !model.canPlayerDevelop(cell.id) && cell.owner === 'player');
        played.length = 0;
        if (developed) EventMgr.instance.emit(ZCGameUiEvent.HexClick, developed.id, h.view);
        assert.deepEqual(played, []);
        // 拖地图松手那一下会带一次点击（`dragMoved`）⇒ 不许响。
        const another = model.snapshot.hexes.find(cell => model.canPlayerDevelop(cell.id));
        h.view.dragMoved = true;
        if (another) EventMgr.instance.emit(ZCGameUiEvent.HexClick, another.id, h.view);
        h.view.dragMoved = false;
        assert.deepEqual(played, []);
        // 金币不足已有金栏闪红，不许再叠一颗抽卡音（否则像白捡了一次奖励）。
        const broke = model.snapshot.hexes.find(cell => model.canPlayerDevelop(cell.id));
        if (broke) {
            // 直接清零（`addDebugGold` 只收正数）：`goldOf` 读的是 state 上的活值。
            model.snapshot.playerGold = 0;
            played.length = 0;
            EventMgr.instance.emit(ZCGameUiEvent.HexClick, broke.id, h.view);
            assert.deepEqual(played, []);
            assert.ok(h.calls.includes('gold'));
        }
    } finally {
        h.dispose();
    }
});

test('点击野怪所在地块 = 点集火按钮：未激活点一下激活，冷却后再点取消集火', () => {
    const h = runtimeFixture();
    try {
        const card = findCatalogCard('68001');
        assert.ok(card);
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog([
            { groupId: 14001, id: 1400101, groupName: '测试野怪', resourceType: 11, weight: 10000,
                param: { resId: '68001', wakeRange: 2, reviveRate: 1 } },
        ], new Map([[card.id, card]]), []) });
        const model = h.runtime.currentModel;
        assert.ok(model);
        const hexes = model.snapshot.hexes;
        const map = h.entry.matchConfig.map;
        const hex = hexes.find(cell => cell.owner === 'neutral' && map.hexes[cell.id]?.playable
            && map.hexes[cell.id].neighbors.some(id => hexes[id] && !hexes[id].neutralFeature));
        assert.ok(hex, '标准地图上要有中立格可挂野怪');
        const monster = hex as unknown as {
            neutralResourceId: number | null; hp: number; maxHp: number; building: string; cardId: string | null;
            neutralFeature: { awake: boolean; claimed: boolean; focusOwners?: string[]; unlockedOwners?: string[];
                focusReadyAt?: Record<string, number> };
        };
        monster.neutralResourceId = 1400101;
        monster.neutralFeature = { awake: false, claimed: false };
        monster.hp = 1000; monster.maxHp = 1000; monster.building = 'none'; monster.cardId = null;
        const neighborId = map.hexes[hex.id].neighbors.find(id => hexes[id]?.owner === 'player')
            ?? map.hexes[hex.id].neighbors[0];
        Object.assign(hexes[neighborId] as unknown as { owner: string; building: string; hp: number; maxHp: number },
            { owner: 'player', building: 'barracks', hp: 10, maxHp: 10 });
        const focused = () => monster.neutralFeature.focusOwners ?? [];
        const state = model.snapshot as { elapsedSeconds: number };

        // 第一下：和点野怪头顶的集火按钮一样 → 判相邻后直接激活（未激活的怪也吃地块点击）。
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.equal(monster.neutralFeature.awake, true, '点击野怪地块应激活野怪');
        assert.deepEqual(focused(), ['player'], '同时进入集火');

        // 冷却里再点：不重复切状态（模型回冷却原因弹提示）。
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.deepEqual(focused(), ['player']);

        // 冷却结束再点同一格：取消集火，野怪保持已激活。
        state.elapsedSeconds += 10;
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.deepEqual(focused(), [], '再次点击野怪格取消集火');
        assert.equal(monster.neutralFeature.awake, true, '取消集火不退回未激活');
    } finally {
        h.dispose();
    }
});

test('点击兵营显示卡牌属性，点其他格收起', (t) => {
    const h = runtimeFixture();
    try {
        const model = h.runtime.currentModel;
        assert.ok(model);
        const hex = model.snapshot.hexes[0];
        const raw = hex as unknown as { building: string; cardId: string | null; owner: string };
        raw.building = 'barracks';
        raw.cardId = '68029';
        raw.owner = 'player';
        const show = t.mock.method(h.view, 'showBarracksInfo');
        const effective = t.mock.method(model, 'effectiveDefinitionForUnit', () => {
            throw new Error('兵营面板不应读取战斗属性');
        });
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.ok(h.calls.includes('barracks:68029'), '点击兵营应把卡 id 交给面板');
        assert.equal(effective.mock.callCount(), 0);
        assert.equal(show.mock.calls[0].arguments[0].stats.length, 6);
        const other = model.snapshot.hexes.find(cell => cell.id !== hex.id && cell.building !== 'barracks');
        if (other) EventMgr.instance.emit(ZCGameUiEvent.HexClick, other.id, h.view);
        assert.ok(h.calls.includes('barracks:hide'), '点击非兵营格应收起面板');
    } finally {
        h.dispose();
    }
});

test('兵营信息打开后：点地图空白处收起；拖动中不误触', (t) => {
    const h = runtimeFixture();
    try {
        const model = h.runtime.currentModel;
        assert.ok(model);
        const hex = model.snapshot.hexes[0];
        const raw = hex as unknown as { building: string; cardId: string | null; owner: string };
        raw.building = 'barracks';
        raw.cardId = '68029';
        raw.owner = 'player';
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.ok(h.calls.includes('barracks:68029'), '先点出兵营信息');
        h.calls.length = 0;
        EventMgr.instance.emit(ZCGameUiEvent.MapBlankClick);
        assert.ok(h.calls.includes('barracks:hide'), '点地图空白处应收起兵营信息');

        // 拖动松手 / 双指结束后 HUD 侧已拦；控制器仍复核 dragMoved，不误收。
        h.calls.length = 0;
        h.view.dragMoved = true;
        EventMgr.instance.emit(ZCGameUiEvent.MapBlankClick);
        assert.ok(!h.calls.includes('barracks:hide'), '拖动中不收起');
        h.view.dragMoved = false;
    } finally {
        h.dispose();
    }
});

test('固定与自选出生点在开战时打印一份最终配置，后续帧不重复打印', (t) => {
    const log = t.mock.method(console, 'info', () => {});
    for (const selecting of [false, true]) {
        const before = log.mock.callCount();
        const h = runtimeFixture({}, selecting);
        try {
            const openingLogs = () => log.mock.calls.slice(before).filter((call) => call.arguments[0] === '[对局开局配置]');
            if (selecting) {
                assert.equal(openingLogs().length, 0);
                EventMgr.instance.emit(ZCGameUiEvent.SpawnConfirm);
                EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 20 });
                h.finishShowcase();
            }
            const model = h.runtime.currentModel;
            assert.ok(model);
            assert.equal(openingLogs().length, 1);
            const opening = JSON.parse(openingLogs()[0].arguments[1]);
            const config = h.entry.matchConfig;
            assert.equal(opening.seed, h.entry.battleSeed);
            assert.equal(opening.map.id, config.map.id);
            assert.equal(opening.map.spawnMode, selecting ? 'select' : 'fixed');
            assert.equal(opening.rules.initialGold, config.rules.initialGold);
            assert.deepEqual(opening.seats.map(seat => seat.owner), model.owners);
            for (const seat of opening.seats) {
                const { owner, cards: rows } = seat;
                const home = model.snapshot.hexes.find(hex => hex.owner === owner && hex.building === 'hq');
                assert.ok(home);
                assert.deepEqual(seat.home, { hexId: home.id, maxHp: home.maxHp, wallMaxHp: home.wallMaxHp, wallLevel: null });
                assert.equal(seat.gold, model.snapshot.goldByOwner[owner]);
                const deck = config.ownerDecks?.[owner] ?? (owner === 'player' ? config.playerDeck : config.enemyDeck);
                assert.equal(rows.length, deck.length);
                const card = deck.find((item) => item.unitId);
                assert.ok(card);
                const definition = model.effectiveDefinitionForUnit(owner, card.unitId);
                const logged = rows.find(row => row.cardId === card.id);
                assert.equal(logged.heroId, card.unitId);
                assert.equal(logged.buildingHp, card.baseHp ?? null);
                assert.equal(logged.maxHp, definition.maxHp);
                assert.equal(logged.attack, definition.attack);
                const building = deck.find((item) => !item.unitId);
                if (building) assert.equal(rows.find((row) => row.cardId === building.id).maxHp, null);
            }
            EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
            EventMgr.instance.emit(ZCGameUiEvent.SpawnConfirm);
            h.finishShowcase();
            assert.equal(openingLogs().length, 1);
        } finally { h.dispose(); }
    }
});

test('GM 加金币经事件修改当前模型并即时渲染，选点阶段拒绝，退出后解除', () => {
    const target = {}, messages: string[] = [];
    EventMgr.instance.on(ZCGameUiEvent.DebugAddGoldResult, ({ message }) => messages.push(message), target);
    try {
        const selecting = runtimeFixture({}, true);
        try {
            EventMgr.instance.emit(ZCGameUiEvent.DebugAddGold, 123);
            assert.match(messages.at(-1), /出生点/);
            assert.equal(selecting.runtime.currentModel, null);
        } finally { selecting.dispose(); }
        const h = runtimeFixture();
        const model = h.runtime.currentModel;
        const before = model.snapshot.playerGold;
        try {
            h.calls.length = 0;
            EventMgr.instance.emit(ZCGameUiEvent.DebugAddGold, 123);
            assert.equal(model.snapshot.playerGold, before + 123);
            assert.ok(h.calls.includes('all'));
            assert.match(messages.at(-1), /增加 123/);
            h.calls.length = 0;
            EventMgr.instance.emit(ZCGameUiEvent.DebugAddGold, -1);
            assert.equal(model.snapshot.playerGold, before + 123);
            assert.equal(h.calls.length, 0);
        } finally { h.dispose(); }
        const count = messages.length;
        EventMgr.instance.emit(ZCGameUiEvent.DebugAddGold, 123);
        assert.equal(messages.length, count);
        assert.equal(model.snapshot.playerGold, before + 123);
    } finally { EventMgr.instance.offTarget(target); }
});

test('伤害面板按实际席位逐人显示，打开时追平并按静态节奏实时刷新，关闭后停止', async () => {
    for (const count of [2, 3, 4]) {
        const opened: (readonly IZCDamageStatsUnit[])[] = [];
        const openedSeats: (IZCDamageStatsSeats | undefined)[] = [];
        const updates: (readonly IZCDamageStatsUnit[])[] = [];
        let isOpen = true, opens = 0;
        const popup: ITestDamageStatsPopup = { get isOpen() { return isOpen; }, refresh: units => updates.push(units), close() { isOpen = false; } };
        const h = runtimeFixture({}, false, undefined, { openDamage: async (units, seats) => { opens++; opened.push(units); openedSeats.push(seats); return popup; } });
        try {
            const owners = ['player', 'enemy', 'enemy2', 'enemy3'].slice(0, count);
            const deckCard = h.entry.matchConfig.playerDeck.find(item => item.unitId);
            const cards = owners.map((owner, i) => ({
                owner,
                cardId: i === 0 && deckCard ? deckCard.id : '68001',
                unitId: i === 0 && deckCard ? deckCard.unitId! : '68001',
                damage: (i + 1) * 10,
                damageTaken: (i + 1) * 2 + 1,
            }));
            Object.assign(h.entry, { seatProfiles: owners.map((owner, i) => [owner, { name: `玩家${i}`, headKey: `${i + 1}` }]) });
            const model = h.runtime.currentModel;
            Object.defineProperty(model, 'owners', { get: () => owners });
            Object.defineProperty(model, 'damageCards', { get: () => cards });
            model.tick = () => {};
            EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
            EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
            cards[1].damage = 25;
            await flush();
            assert.equal(opens, 1, '打开中的连点不重复加载弹窗');
            assert.deepEqual(opened[0].slice(0, count).map(unit => unit.owner), owners);
            assert.deepEqual(opened[0].slice(0, count).map(unit => unit.damage), [10, 20, 30, 40].slice(0, count));
            assert.deepEqual(openedSeats[0]?.owners, owners);
            assert.equal(opened[0][0].rarity, deckCard?.rarity ?? 1, '头像底框的品级取席位卡池那张卡');
            assert.equal(updates[updates.length - 1][1].damage, 25, '加载期间发生的伤害在打开后追平');
            assert.equal(updates[updates.length - 1][1].name, '豌豆游侠');
            const before = updates.length;
            cards[1].damage = 100;
            for (let i = 0; i < 3; i++) EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.05 });
            assert.equal(updates.length, before + 1);
            assert.deepEqual(updates[updates.length - 1].slice(0, count).map(unit => unit.owner), owners, '席位行序不变（排序在弹窗里做）');
            assert.equal(updates[updates.length - 1][1].damage, 100);
            h.closeDamagePopup();
            EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.15 });
            assert.equal(updates.length, before + 1);
            isOpen = true;
            EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
            await flush();
            assert.equal(opens, 2);
            h.dispose();
            const final = updates.length;
            EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 1 });
            assert.equal(updates.length, final);
            assert.equal(isOpen, false);
        } finally { h.dispose(); }
    }
});

test('missing unit art is scoped to its real view, deduplicated and ignored after disposal', async () => {
    const pending = deferred<any>();
    const loads: string[] = [];
    const h = runtimeFixture({}, false, undefined, {
        loadUnitPrefab: path => { loads.push(path); return pending.promise; },
    });
    const applied: unknown[] = [];
    h.view.applyUnitPrefab = (...args) => applied.push(args);
    const definition = h.entry.matchConfig.units.find(unit => unit.prefabPath);
    assert.ok(definition);
    const unitId = definition.unitId;
    try {
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, 'unknown-unit');
        await flush();
        assert.equal(loads.length, 0);
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, unitId);
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, unitId);
        assert.deepEqual(loads, [definition.prefabPath]);
        h.dispose();
        pending.resolve({});
        await flush();
        assert.deepEqual(applied, []);
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, unitId);
        assert.equal(loads.length, 1);
    } finally { h.dispose(); }
});

test('统计面板加载期间结束对局则关闭迟到窗口，已点空白关闭的窗口不再刷新', async () => {
    for (const settled of [false, true]) {
        const pending = deferred<ITestDamageStatsPopup | null>();
        let closes = 0, refreshes = 0;
        const h = runtimeFixture({}, false, undefined, { openDamage: () => pending.promise });
        try {
            EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
            // 投降要过两次确认（异步），必须先让它落定再放行迟到的统计窗口 ——
            // 否则「加载期间已经结束对局」这个前提根本没成立。
            if (settled) { EventMgr.instance.emit(ZCGameUiEvent.Retreat); await flush(); }
            pending.resolve({ isOpen: settled, refresh: () => refreshes++, close: () => closes++ });
            await flush();
            assert.equal(closes, settled ? 1 : 0);
            assert.equal(refreshes, 0);
        } finally { h.dispose(); }
    }
});

test('successful unit art is published once and failed requests allow a later retry', async () => {
    let attempts = 0;
    const prefab = {};
    const h = runtimeFixture({}, false, undefined, {
        loadUnitPrefab: async () => { if (++attempts === 1) throw new Error('load failed'); return prefab; },
    });
    const applied: unknown[] = [];
    h.view.applyUnitPrefab = (...args) => applied.push(args);
    const unitId = h.entry.matchConfig.units.find(unit => unit.prefabPath).unitId;
    try {
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, unitId);
        await flush();
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, unitId);
        await flush();
        EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, unitId);
        assert.equal(attempts, 2);
        assert.deepEqual(applied, [[unitId, prefab]]);
    } finally { h.dispose(); }
});

test('effect art is loaded on demand, deduplicated per path and published to the view', async () => {
    const loads: string[] = [];
    const prefab = {};
    const path = 'units/projectiles/磁电菇_子弹攻击/磁电菇_子弹攻击';
    const h = runtimeFixture({}, false, undefined, {
        loadEffectPrefab: async (requested: string) => { loads.push(requested); return prefab; },
    });
    const applied: unknown[] = [];
    h.view.applyEffectPrefab = (...args) => applied.push(args);
    try {
        // 弹幕：同一路径同一帧发多次，只加载一次。
        EventMgr.instance.emit(ZCGameUiEvent.RequestEffectArt, path);
        EventMgr.instance.emit(ZCGameUiEvent.RequestEffectArt, path);
        await flush();
        assert.deepEqual(loads, [path]);
        assert.deepEqual(applied, [[path, prefab]]);
        // 到货之后再问不会重复加载。
        EventMgr.instance.emit(ZCGameUiEvent.RequestEffectArt, path);
        await flush();
        assert.deepEqual(loads, [path]);
    } finally { h.dispose(); }
});

test('settlement waits before report, closes before navigation and restores on cancelled switch', async t => {
    const calls: string[] = [], pages: object[] = [];
    let settled = (_entered: boolean) => {};
    const target = {};
    EventMgr.instance.on(ZC_BATTLE_EVENTS.PVE_RESULT, () => { calls.push('record'); }, target);
    EventMgr.instance.on(ZC_BATTLE_EVENTS.RETURN_TO_MAIN, () => { calls.push('navigate'); }, target);
    EventMgr.instance.on(ZC_BATTLE_EVENTS.POPUP_COMMAND, (command: ZCBattlePopupCommand) => {
        if (command.kind === 'openSettlement') {
            pages.push(command.options);
            calls.push('open');
        } else if (command.kind === 'closeSettlement') {
            calls.push('close');
            calls.push(`reason:${command.reason}`);
        }
    }, target);
    t.after(() => EventMgr.instance.offTarget(target));
    const controller = new ZCBattleSettlementController(createControllerContext(), {
        results: {
            waitResult: () => { calls.push('wait'); return Promise.resolve({ code: 2, goods: [] }); },
            finish: async () => { calls.push('finish'); },
            cancelRequests: () => calls.push('cancel'),
        },
        rewards: { loadRewards: async () => [] },
        rank: {
            present: async () => { calls.push('rank'); },
            cancel: () => {},
        },
        flow: { watchSwitch: callback => { settled = callback; return () => calls.push('unwatch'); } },
        failed: () => {},
    }, { hasPveContext: true });
    controller.start({ localVictory: true, elapsedSeconds: 1, commands: [], statistics: [], battleType: 1002, rank: null });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls.slice(0, 3), ['wait', 'finish', 'record']);
    assert.equal((pages[0] as { victory: boolean }).victory, false);
    controller.confirm(); settled(false); await new Promise(resolve => setImmediate(resolve));
    assert.ok(calls.indexOf('close') < calls.indexOf('navigate'));
    assert.ok(calls.includes('reason:manual'));
    assert.equal(pages[0], pages[1]);
    assert.equal(calls.filter(call => call === 'finish').length, 1);
    controller.dispose();
});

test('1-1 战场教学：4-2/4-3/4-4 把镜头按在全景、4-3 起冻结时钟，4-5 才推回机位', async () => {
    const emitGuide = (stepId: string, finished = false) => EventMgr.instance.emit(
        GuideEvent.Output,
        { kind: 'render', state: { stepId, finished } } as unknown as GuideOutputEvent,
        {},
    );
    // 没有可走的引导（老账号重打 1-1）⇒ 立刻放行，镜头照常入场。
    const alone = runtimeFixture();
    try {
        alone.calls.length = 0;
        await alone.runtime.expectBattleTutorial(Promise.resolve(false));
        assert.deepEqual(alone.calls, ['tutorial:release']);
    } finally { alone.dispose(); }

    const h = runtimeFixture();
    try {
        const model = h.runtime.currentModel;
        let ticks = 0;
        model.tick = () => ticks++;
        h.calls.length = 0;
        // 有引导：先按住，谁也不许推镜。
        await h.runtime.expectBattleTutorial(Promise.resolve(true));
        assert.deepEqual(h.calls, []);
        const frame = () => EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.5 });
        // 4-2 是进战斗首帧推的那一步（进列表）：只按镜头，时钟照走。
        emitGuide('4-2');
        assert.deepEqual(h.calls, ['tutorial:overview']);
        // 4-3 双指缩放：镜头继续按着，时钟冻结；白边还不该亮（注意力在双指手势上）。
        h.calls.length = 0;
        emitGuide('4-3');
        assert.deepEqual(h.calls, ['tutorial:overview'], '4-3 只按镜头，不亮白边');
        frame(); frame();
        assert.equal(ticks, 0, '缩放教学没走完，对局时钟一步都不许走');
        // 4-4 规则播报：再按一次全景（玩家在缩放假教学里可能已经捏进去了），并把可占领地块一起点亮。
        h.calls.length = 0;
        emitGuide('4-4');
        assert.deepEqual(h.calls, ['claimable:on', 'tutorial:overview'],
            '白边先亮、镜头再对准全景（同一个引导态里先算开关，再算镜头）');
        frame();
        assert.equal(ticks, 0);
        // 4-5 抽卡展示：放行 —— 推回对局机位、收掉白边（焦点换成抽到的那张卡），时钟照常推进。
        h.calls.length = 0;
        emitGuide('4-5');
        assert.deepEqual(h.calls, ['claimable:off', 'tutorial:release']);
        frame();
        assert.equal(ticks, 1);
        // 幂等：同一档再放行一次也不会重播入场，也不会重复关白边。
        h.calls.length = 0;
        emitGuide('4-5');
        assert.deepEqual(h.calls, []);
    } finally { h.dispose(); }
});
test('runtime consumes frame, drains events once and keeps static cadence', () => {
    const h = runtimeFixture();
    try {
        assert.equal(h.phase.currentPhase, 'playing');
        let ticks = 0, drained = 0;
        const model = h.runtime.currentModel;
        model.tick = () => ticks++;
        const drain = model.drainPresentationEvents.bind(model);
        model.drainPresentationEvents = () => { drained++; return drain(); };
        h.calls.length = 0;
        for (let i = 0; i < 10; i++) EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.05 });
        assert.equal(ticks, 10); assert.equal(drained, 10);
        assert.equal(h.calls.filter(call => call === 'dynamic').length, 10);
        assert.equal(h.calls.filter(call => call === 'static').length, 3);
        h.dispose();
        assert.equal(h.phase.currentPhase, 'leaving');
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 1 });
        assert.equal(ticks, 10);
    } finally { h.dispose(); }
});
test('terminal tick waits for presentation before settlement; retreat reports once and stops model input', async () => {
    for (const retreat of [false, true]) {
        const h = runtimeFixture();
        try {
            let ticks = 0, artifacts = 0;
            h.runtime.currentModel.tick = () => ticks++;
            h.runtime.currentModel.useArtifact = () => { artifacts++; return { ok: true, message: 'ok' }; };
            if (!retreat) {
                h.forceStatus('victory'); h.holdSweep(true);
                EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
                assert.equal(h.requests.length, 0); assert.equal(ticks, 1);
                assert.equal(h.phase.currentPhase, 'settlement-presentation');
                h.holdSweep(false);
                EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
            } else EventMgr.instance.emit(ZCGameUiEvent.Retreat);
            EventMgr.instance.emit(ZCGameUiEvent.Retreat);
            // 投降是「两次确认」的异步流程；这里等它落定再断言阶段与冻结效果。
            await flush();
            assert.equal(h.phase.currentPhase, 'settlement');
            const frozenTicks = ticks;
            EventMgr.instance.emit(ZCGameUiEvent.UseArtifact);
            EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 1 });
            await flush();
            assert.equal(h.requests.length, 1); assert.equal(h.requests[0].localVictory, !retreat);
            assert.equal(artifacts, 0); assert.equal(ticks, frozenTicks);
            assert.deepEqual(h.requests[0].statistics.map(row => row.unitId), [81, 82, 83]);
        } finally { h.dispose(); }
    }
});
test('settlement commands identify player and each AI by server unitId', async () => {
    const h = runtimeFixture();
    try {
        const model = h.runtime.currentModel;
        const hex = model.snapshot.hexes.find(cell => model.canPlayerDevelop(cell.id));
        assert.ok(hex);
        assert.equal(model.developHex(hex.id).ok, true);
        for (let i = 0; i < 100; i++) model.tick(0.1);
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();   // 两次确认走完之后才上报
        assert.equal(h.requests.length, 1);
        const commands = h.requests[0].commands;
        assert.deepEqual(commands[0], { frameId: 0, unitId: 81, op: 1, params: [hex.id] });
        assert.ok(commands.some(event => event.unitId === 82 && event.op === 1));
        assert.ok(commands.some(event => event.unitId === 83 && event.op === 1));
        assert.ok(commands.every(event => [81, 82, 83].includes(event.unitId)));
    } finally { h.dispose(); }
});

test('spawn selection has no battle model, resolves once, then renders before regular ticks', () => {
    const h = runtimeFixture({}, true);
    try {
        assert.equal(h.phase.currentPhase, 'spawn-selection');
        assert.equal(h.runtime.currentModel, null);
        EventMgr.instance.emit(ZCGameUiEvent.SpawnConfirm);
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 20 });
        h.finishShowcase();
        assert.equal(h.phase.currentPhase, 'playing');
        assert.ok(h.runtime.currentModel);
        assert.equal(h.calls.filter(call => call === 'startPlaying').length, 1);
        EventMgr.instance.emit(ZCGameUiEvent.SpawnConfirm); h.finishShowcase();
        assert.equal(h.calls.filter(call => call === 'startPlaying').length, 1);
    } finally { h.dispose(); }
});
test('late result after disposal does not persist, load rewards or open popup', async () => {
    const pending = deferred<IZCChapterBattleOutcome | null>();
    const calls: string[] = [];
    const h = runtimeFixture({ waitResult: () => pending.promise, loadRewards: async () => { calls.push('rewards'); return []; } }, false, 1004);
    EventMgr.instance.emit(ZCGameUiEvent.Retreat); h.dispose();
    pending.resolve({ code: 1, goods: [], treasureId: 0 }); await flush();
    assert.deepEqual(calls, []); assert.equal(h.pages.length, 0);
});
test('late popup closes immediately and cancelled return reuses the original result', async () => {
    const pending = deferred<ITestBattlePopup | null>(), calls: string[] = [];
    const h = runtimeFixture({ open: () => pending.promise });
    EventMgr.instance.emit(ZCGameUiEvent.Retreat); await flush(); h.dispose();
    pending.resolve({ close: () => calls.push('closed') }); await flush();
    EventMgr.instance.emit(ZCGameUiEvent.SettlementConfirm);
    assert.deepEqual(calls, ['closed']); assert.equal(h.calls.includes('navigate'), false);
});
test('排位结算把旧积分、新积分和段位表进度传入结算页', async () => {
    const grades = [
        { gradeId: 1001, gradeName: '暴镇Ⅰ', minPoint: 0, maxPoint: 200 },
        { gradeId: 1002, gradeName: '暴镇Ⅱ', minPoint: 200, maxPoint: 450 },
        { gradeId: 1003, gradeName: '暴镇Ⅲ', minPoint: 450, maxPoint: 700 },
    ];
    const context = createControllerContext({
        configs: {
            initialize: async () => {},
            getTable: async <T>(name: string): Promise<readonly T[]> => (
                name === 'rankGrade' ? grades : []
            ) as unknown as readonly T[],
        },
    });
    let opened: Record<string, unknown> | null = null;
    const failures: unknown[] = [];
    const source = {};
    EventMgr.instance.on(ZC_BATTLE_EVENTS.POPUP_COMMAND, (command: ZCBattlePopupCommandEvent) => {
        if (command.kind === ZCBattlePopupCommand.OpenSettlement) opened = command.options as unknown as Record<string, unknown>;
    }, source);
    const settlement = new ZCBattleSettlementController(context, {
        results: {
            waitResult: async () => ({
                code: 1, goods: [], treasureId: 0,
                rankMatch: { newPoint: 144, scoreDelta: 36, newRank: 2000, rankChange: 1, newGradeId: 1001, isPromote: false },
            }),
            finish: async () => {},
            cancelRequests: () => {},
        },
        rewards: { loadRewards: async () => [] },
        rank: { present: async () => {}, cancel: () => {} },
        flow: { watchSwitch: () => () => {} },
        failed: error => { failures.push(error); },
    }, { hasPveContext: false });
    try {
        settlement.start({
            localVictory: true, elapsedSeconds: 30, commands: [], statistics: [],
            battleType: ZC_BATTLE_TYPE_RANK_MATCH, rank: null,
        });
        await flush();
        await flush();
        assert.deepEqual(failures, []);
        assert.ok(opened, '应发出结算页打开命令');
        const options = opened as unknown as Record<string, unknown>;
        assert.equal(options.scoreText, '144');
        assert.equal(options.rankScoreFrom, 108);
        assert.equal(options.rankScoreTo, 144);
        assert.ok(Math.abs(Number(options.rankProgressFrom) - 0.54) < 1e-9);
        assert.ok(Math.abs(Number(options.rankProgress) - 0.72) < 1e-9);
        assert.equal(options.rankHint, '当前排名 2000');
    } finally {
        settlement.dispose();
        EventMgr.instance.offTarget(source);
    }
});

test('SLG awaits its own result before report and uses server defeat and war score', async () => {
    for (const type of [1003, 1004] as const) {
        const pending = deferred<IZCChapterBattleOutcome | null>();
        const h = runtimeFixture({ waitResult: battleType => { h.calls.push(`wait:${battleType}`); return pending.promise; } }, false, type);
        try {
            EventMgr.instance.emit(ZCGameUiEvent.Retreat);
            await flush();   // 两次确认之后才开始等广播
            assert.ok(h.calls.indexOf(`wait:${type}`) < h.calls.indexOf('finish'));
            pending.resolve({ code: 2, goods: [], treasureId: 0, warScore: 27 }); await flush();
            assert.equal((h.pages[0] as { victory: boolean }).victory, false);
            assert.equal((h.pages[0] as { scoreText: string }).scoreText, '27');
        } finally { h.dispose(); }
    }
});

test('exiting during reward loading prevents a late settlement popup', async () => {
    const rewards = deferred<[]>();
    const h = runtimeFixture({ waitResult: async () => ({ code: 1, goods: [], treasureId: 0 }), loadRewards: () => rewards.promise }, false, 1004);
    EventMgr.instance.emit(ZCGameUiEvent.Retreat); await flush();
    h.dispose(); rewards.resolve([]); await flush();
    assert.equal(h.pages.length, 0);
    assert.equal(h.calls.filter(call => call === 'cancel').length, 1);
});

test('settlement reports request and popup failures without opening twice', async () => {
    const h = runtimeFixture({
        finish: async () => { throw new Error('report failed'); },
        open: async () => { throw new Error('popup failed'); },
    });
    try {
        EventMgr.instance.emit(ZCGameUiEvent.Retreat); await flush();
        EventMgr.instance.emit(ZCGameUiEvent.Retreat); await flush();
        assert.equal(h.calls.filter(call => call === 'failed').length, 2);
    } finally { h.dispose(); }
});

test('exiting selection cancels its showcase timer and ignores a late timer callback', () => {
    let callback = () => {}, cancellations = 0;
    const h = runtimeFixture({}, true, undefined, {
        schedule: next => { callback = next; return () => { cancellations++; }; },
    });
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 20 });
    h.dispose(); callback();
    assert.equal(cancellations, 1);
    assert.equal(h.runtime.currentModel, null);
    assert.equal(h.calls.includes('startPlaying'), false);
});

test('runtime disposal closes settlement and auxiliary popups even if request cancellation throws', async () => {
    const calls: string[] = [];
    const failure = new Error('cancel failed');
    const h = runtimeFixture({
        cancelRequests: () => { calls.push('cancel'); throw failure; },
        open: async () => ({ close: () => calls.push('settlementClose') }),
    }, false, undefined, {
        openGuide: async () => ({ close: () => calls.push('guideClose') }),
        openRank: async () => ({ close: () => calls.push('rankClose') }),
    });
    h.runtime.scope.defer(() => calls.push('runtimeRelease'));
    EventMgr.instance.emit(ZCGameUiEvent.OpenGuide);
    EventMgr.instance.emit(ZCGameUiEvent.OpenRank);
    await flush();
    EventMgr.instance.emit(ZCGameUiEvent.Retreat);
    await flush();
    try {
        assert.throws(() => h.runtime.dispose(), error => error === failure);
        assert.deepEqual(calls, ['rankClose', 'guideClose', 'cancel', 'settlementClose', 'runtimeRelease']);
        assert.equal(h.runtime.currentModel, null);
        assert.equal(h.settlement.scope.disposed, true);
        h.runtime.dispose();
        assert.equal(calls.filter(call => call === 'cancel').length, 1);
    } finally { h.dispose(); }
});

test('one auxiliary popup close failure does not retain other popups or runtime resources', async () => {
    const calls: string[] = [];
    const failure = new Error('popup close failed');
    const h = runtimeFixture({}, false, undefined, {
        openRank: async () => ({ close: () => { calls.push('rankClose'); throw failure; } }),
        openGuide: async () => ({ close: () => calls.push('guideClose') }),
    });
    h.runtime.scope.defer(() => calls.push('release'));
    EventMgr.instance.emit(ZCGameUiEvent.OpenRank);
    EventMgr.instance.emit(ZCGameUiEvent.OpenGuide);
    await flush();
    try {
        assert.throws(() => h.runtime.dispose(), error => error === failure);
        assert.deepEqual(calls, ['rankClose', 'guideClose', 'release']);
        assert.equal(h.runtime.currentModel, null);
    } finally { h.dispose(); }
});

test('settlement double disposal releases scope even on failure and cancels active requests and rank only once', async () => {
    const calls: string[] = [];
    const failure = new Error('settlement cancel failed');
    const commands: ZCBattlePopupCommand[] = [];
    const target = {};
    EventMgr.instance.on(ZC_BATTLE_EVENTS.POPUP_COMMAND, (command: { kind: ZCBattlePopupCommand }) => {
        commands.push(command.kind);
    }, target);
    const controller = new ZCBattleSettlementController(createControllerContext(), {
        results: {
            waitResult: async () => null,
            finish: async () => {},
            cancelRequests: () => { calls.push('cancelRequests'); throw failure; },
        },
        rewards: { loadRewards: async () => [] },
        rank: {
            present: () => new Promise<void>(() => {}),
            cancel: () => calls.push('rankCancel'),
        },
        flow: { watchSwitch: () => () => {} },
        failed: () => calls.push('failed'),
    }, { hasPveContext: false });
    controller.scope.defer(() => calls.push('releaseScope'));
    try {
        controller.start({
            localVictory: true,
            elapsedSeconds: 1,
            commands: [],
            statistics: [],
            battleType: 1004,
            rank: {
                seats: [
                    { owner: ZCOwner.Player, name: 'p', headKey: '', territoryCount: 1, rank: 1, finished: true },
                    { owner: ZCOwner.Enemy, name: 'e1', headKey: '', territoryCount: 1, rank: 2, finished: true },
                    { owner: ZCOwner.Enemy2, name: 'e2', headKey: '', territoryCount: 1, rank: 3, finished: true },
                ],
                profiles: new Map(),
            },
        });
        await flush();
        assert.throws(() => controller.dispose(), error => error === failure);
        assert.deepEqual(calls, ['cancelRequests', 'rankCancel', 'releaseScope']);
        assert.deepEqual(commands, ['closeSettlementPopups']);
        assert.equal(controller.isDisposed, true);
        assert.equal(controller.scope.disposed, true);
        controller.dispose();
        assert.deepEqual(calls, ['cancelRequests', 'rankCancel', 'releaseScope']);
    } finally {
        EventMgr.instance.offTarget(target);
        controller.dispose();
    }
});

test('runtime double disposal cancels pending tutorial wait and ignores late tutorial readiness', async () => {
    const h = runtimeFixture();
    const pendingTutorial = deferred<boolean>();
    try {
        h.calls.length = 0;
        h.runtime.expectBattleTutorial(pendingTutorial.promise);
        h.runtime.dispose();
        h.runtime.dispose();
        assert.equal(h.runtime.isDisposed, true);
        assert.equal(h.runtime.scope.disposed, true);
        assert.equal(h.phase.currentPhase, 'leaving');
        pendingTutorial.resolve(false);
        await flush();
        assert.equal(h.calls.includes('tutorial:release'), false);
    } finally {
        h.dispose();
    }
});

test('runtime publishes return and tip notifications without view source and stops after disposal', async t => {
    const h = runtimeFixture();
    const notifications: unknown[] = [], target = {};
    t.after(() => { EventMgr.instance.offTarget(target); h.dispose(); });
    EventMgr.instance.on(ZC_BATTLE_EVENTS.SHOW_TIP, (payload, source) => notifications.push({ payload, source }), target);
    EventMgr.instance.on(ZC_BATTLE_EVENTS.RETURN_TO_MAIN, (payload, source) => notifications.push({ payload, source }), target);
    h.runtime.currentModel.useArtifact = () => ({ ok: true, message: 'artifact tip' });
    EventMgr.instance.emit(ZCGameUiEvent.UseArtifact);
    EventMgr.instance.emit(ZCGameUiEvent.ReturnToMain);
    assert.deepEqual(notifications, [
        { payload: { message: 'artifact tip' }, source: undefined },
        { payload: undefined, source: undefined },
    ]);
    h.dispose();
    EventMgr.instance.emit(ZCGameUiEvent.ReturnToMain);
    assert.equal(notifications.length, 2);
});

test('≥3 人局结算先弹排行榜，关掉之后才出奖励页；2 人局不弹', async () => {
    const rankOpens: number[] = [];
    let resolveClosed: () => void = () => {};
    const whenClosed = new Promise<void>(resolve => { resolveClosed = resolve; });
    const h = runtimeFixture({
        openRank: async seats => { rankOpens.push(seats.length); return { close() {}, whenClosed }; },
    });
    try {
        // standard_3 是三人图；这里显式钉住席位，免得换地图后用例失效。
        Object.defineProperty(h.runtime.currentModel, 'owners', { get: () => ['player', 'enemy', 'enemy2'] });
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.deepEqual(rankOpens, [3], '≥3 人局必须先弹排行榜');
        assert.equal(h.pages.length, 0, '排行榜没关之前不能弹结算页（否则两页叠在一起）');
        assert.equal(h.calls.filter(call => call === 'finish').length, 1, '上报不受排行榜阻塞');
        resolveClosed();
        await flush();
        assert.equal(h.pages.length, 1, '玩家关掉排行榜后补上结算页');
    } finally { h.dispose(); }
});

test('2 人局不弹排行榜，直接结算', async () => {
    const rankOpens: number[] = [];
    const h = runtimeFixture({ openRank: async seats => { rankOpens.push(seats.length); return null; } });
    try {
        Object.defineProperty(h.runtime.currentModel, 'owners', { get: () => ['player', 'enemy'] });
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.deepEqual(rankOpens, [], '2 人局没有排行榜这一步');
        assert.equal(h.pages.length, 1);
    } finally { h.dispose(); }
});

test('排行榜还开着就退局：结算流程落定，不悬挂也不报错', async () => {
    let closes = 0;
    const h = runtimeFixture({
        // 永不 resolve 的 whenClosed：只有 dispose 能把它放出来，正好验关停信号。
        openRank: async () => ({ close() { closes += 1; }, whenClosed: new Promise<void>(() => {}) }),
    });
    Object.defineProperty(h.runtime.currentModel, 'owners', { get: () => ['player', 'enemy', 'enemy2'] });
    EventMgr.instance.emit(ZCGameUiEvent.Retreat);
    await flush();
    assert.equal(h.pages.length, 0);
    h.dispose();
    await flush();
    assert.ok(closes >= 1, '退局必须把排行榜关掉');
    assert.equal(h.calls.includes('failed'), false, '关停是正常路径，不能报失败');
});

test('投降只弹一个确认框，点一次确定就结算：取消不结算，确定按失败退', async () => {
    const asks: string[] = [], carryAgain: boolean[] = [];
    let answers: boolean[] = [];
    const h = runtimeFixture({}, false, undefined, {
        confirm: async options => {
            asks.push(options.content);
            carryAgain.push(Object.prototype.hasOwnProperty.call(options, 'confirmAgainText'));
            return { answered: Promise.resolve(answers.shift() ?? false), close() {} };
        },
    });
    try {
        answers = [false];
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.equal(asks.length, 1, '投降只开一个确认框');
        assert.equal(asks[0], '你确定放弃当前对局，提前退出嘛？', '文案是策划原文');
        assert.equal(carryAgain[0], false, '不再配置「再次确认」：点一次「确定」即确认');
        assert.equal(h.requests.length, 0, '取消不能结算');

        answers = [true];
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.equal(asks.length, 2, '每次投降只开一个确认框');
        assert.equal(h.requests.length, 1, '确认后上报一次');
        assert.equal(h.requests[0].localVictory, false, '投降按失败结算');
    } finally { h.dispose(); }
});

test('投降确认框还开着就退局：弹窗被关掉，也不会补一次结算', async () => {
    let closes = 0;
    let answer: (value: boolean) => void = () => {};
    const h = runtimeFixture({}, false, undefined, {
        // 模拟真实 CommonTips：`close()` 会走到 onClose ⇒ answered 兑现 false。
        confirm: async () => ({ answered: new Promise<boolean>(resolve => { answer = resolve; }), close() { closes += 1; answer(false); } }),
    });
    EventMgr.instance.emit(ZCGameUiEvent.Retreat);
    await flush();
    assert.equal(closes, 0, '确认框还开着，不该被提前关');
    assert.equal(h.requests.length, 0);
    h.dispose();
    await flush();
    assert.ok(closes >= 1, '退局必须把确认框关掉，不能留在别的界面上');
    assert.equal(h.requests.length, 0, '关窗口不等于确认，不能补结算');
});

test('局内开着排行榜时进入结算（≥3 人局），先关闭局内排行榜再弹出结算排行榜', async () => {
    const events: string[] = [];
    let resolveClosed: () => void = () => {};
    const whenClosed = new Promise<void>(resolve => { resolveClosed = resolve; });
    const h = runtimeFixture({
        openRank: async () => {
            events.push('settlementRankOpen');
            return { close() { events.push('settlementRankClose'); }, whenClosed };
        },
        open: async () => {
            events.push('settlementPageOpen');
            return { close() {} };
        },
    }, false, undefined, {
        openRank: async () => {
            events.push('runtimeRankOpen');
            return { close() { events.push('runtimeRankClose'); } };
        },
    });
    try {
        Object.defineProperty(h.runtime.currentModel, 'owners', { get: () => ['player', 'enemy', 'enemy2'] });
        EventMgr.instance.emit(ZCGameUiEvent.OpenRank);
        await flush();
        assert.deepEqual(events, ['runtimeRankOpen']);

        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.deepEqual(events, ['runtimeRankOpen', 'runtimeRankClose', 'settlementRankOpen']);

        // 结算态再发局内排行榜意图必须被忽略。
        EventMgr.instance.emit(ZCGameUiEvent.OpenRank);
        await flush();
        assert.deepEqual(events, ['runtimeRankOpen', 'runtimeRankClose', 'settlementRankOpen']);

        resolveClosed();
        await flush();
        assert.deepEqual(events, ['runtimeRankOpen', 'runtimeRankClose', 'settlementRankOpen', 'settlementPageOpen']);
    } finally { h.dispose(); }
});

test('结算页「查看完整队伍」在途期间连点被拦截，关闭后可再次打开', async () => {
    const pending = deferred<ITestDamageStatsPopup | null>();
    let opens = 0;
    let closeTeam!: () => void;
    const h = runtimeFixture({
        openDamage: () => {
            opens++;
            if (opens === 1) return pending.promise;
            return Promise.resolve({ isOpen: true, refresh() {}, close() {} });
        },
    });
    try {
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
        assert.equal(opens, 1, '在途期间连点只发一次打开请求');

        let teamOpen = true;
        const teamPopup: ITestDamageStatsPopup = {
            get isOpen() { return teamOpen; },
            refresh() {},
            close() { teamOpen = false; },
        };
        closeTeam = () => {
            teamOpen = false;
            EventMgr.instance.emit(ZC_BATTLE_EVENTS.DAMAGE_POPUP_STATE, { phase: 'settlement', open: false }, h.view);
        };
        pending.resolve(teamPopup);
        await flush();
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
        assert.equal(opens, 1, '已展开期间再次点击不重复打开');

        closeTeam();
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
        await flush();
        assert.equal(opens, 2, '用户关闭后允许再次打开');
    } finally { h.dispose(); }
});

test('结算演出期无法触发撤退，且在途确认框在进入演出时被取消，不会覆盖获胜结果', async () => {
    const pendingConfirm = deferred<boolean>();
    let confirmCalls = 0;
    let cancelCalls = 0;
    const h = runtimeFixture({}, false, undefined, {
        confirm: async () => {
            confirmCalls++;
            return {
                answered: pendingConfirm.promise,
                close() { cancelCalls++; },
            };
        },
    });
    try {
        // 1. 游戏中发起撤退，确认框处于等待中
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.equal(confirmCalls, 1, '游戏中发起撤退触发确认框');
        assert.equal(cancelCalls, 0);

        // 2. 在确认前，对局自然分出胜负（获胜），切入结算演出
        h.forceStatus('victory');
        h.holdSweep(true);
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
        assert.equal(h.phase.currentPhase, 'settlement-presentation');
        assert.equal(cancelCalls, 1, '进入结算演出瞬间应主动取消在途确认框');

        // 3. 在途确认框即使延迟兑现为 true，也不得触发投降结算覆盖胜利
        pendingConfirm.resolve(true);
        await flush();
        assert.equal(h.requests.length, 0, '演出阶段不应被在途确认抢跑投降');

        // 4. 演出期间再次点击投降直接被拒
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.equal(confirmCalls, 1, '演出阶段不可再次发起撤退');

        // 5. 演出结束，正常结算上报本地胜利
        h.holdSweep(false);
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
        await flush();
        assert.equal(h.phase.currentPhase, 'settlement');
        assert.equal(h.requests.length, 1);
        assert.equal(h.requests[0].localVictory, true, '胜利结果未被撤退覆盖');
    } finally { h.dispose(); }
});

test('自选出生点阶段不可触发撤退', async () => {
    let confirmCalls = 0;
    const h = runtimeFixture({}, true, undefined, {
        confirm: async () => {
            confirmCalls++;
            return { answered: Promise.resolve(true), close() {} };
        },
    });
    try {
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
        await flush();
        assert.equal(confirmCalls, 0, '选点阶段不可触发撤退');
        assert.equal(h.requests.length, 0);
    } finally { h.dispose(); }
});

test('实时伤害统计面板只补齐单位卡，纯建筑卡不混入统计行', async () => {
    let openedUnits: readonly IZCDamageStatsUnit[] = [];
    const h = runtimeFixture({}, false, undefined, {
        openDamage: async (units) => {
            openedUnits = units;
            return { isOpen: true, refresh() {}, close() {} };
        },
    });
    try {
        const config = h.entry.matchConfig;
        const playerDeck = config.playerDeck as ZCDeckCard[];
        const buildingCard = playerDeck.find(card => !card.unitId);
        assert.ok(buildingCard, '测试卡组必须存在无 unitId 的纯建筑卡');

        EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
        await flush();

        assert.ok(openedUnits.length > 0);
        const buildingInStats = openedUnits.find(unit => unit.cardId === buildingCard.id);
        assert.equal(buildingInStats, undefined, '未出击补齐的统计行不应包含纯建筑卡');
    } finally { h.dispose(); }
});

test('主角只有单位定义、没有卡目录行时，统计行仍带出表里的头像与品级', async () => {
    let openedUnits: readonly IZCDamageStatsUnit[] = [];
    const h = runtimeFixture({}, false, undefined, {
        openDamage: async (units) => {
            openedUnits = units;
            return { isOpen: true, refresh() {}, close() {} };
        },
    });
    try {
        const definition = h.entry.matchConfig.units.find(unit => unit.unitId === '1001');
        assert.ok(definition, '单位目录要能建出主角');
        assert.match(definition.headIcon ?? '', /^icons\/cardHead\//,
            'parseUnits 要把表里的 headIcon 带进单位定义（旧实现只有卡目录，主角这列拿不到）');
        assert.ok(definition.rarity, '品级也随单位定义带出');

        const model = h.runtime.currentModel;
        assert.ok(model);
        // 主角是 unit-only 行：cardId=1001 不在卡组、也不在 cardCatalog（编译期被过滤）。
        // 旧实现只认卡目录 ⇒ iconKey 空串、品级落绿色兜底 ⇒ 统计里只剩一块空白底框。
        Object.defineProperty(model, 'damageCards', {
            get: () => [{ owner: 'player', cardId: '1001', unitId: '1001', damage: 473, damageTaken: 0 }],
        });
        model.tick = () => {};
        EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
        await flush();

        const captain = openedUnits.find(unit => unit.cardId === '1001');
        assert.ok(captain, '主角要有统计行');
        assert.equal(captain.iconKey, definition.headIcon, '头像回落到单位定义，不再留空');
        assert.equal(captain.rarity, definition.rarity, '品级同样取单位定义，不再一律绿色兜底');
    } finally { h.dispose(); }
});

test('点击野怪格或进入结算演出时收起兵营面板', () => {
    const h = runtimeFixture();
    try {
        const model = h.runtime.currentModel;
        assert.ok(model);
        const hex = model.snapshot.hexes[0];
        const raw = hex as unknown as { building: string; cardId: string | null; owner: string };
        raw.building = 'barracks';
        raw.cardId = '68029';
        raw.owner = 'player';

        // 1. 打开兵营信息
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.ok(h.calls.includes('barracks:68029'));

        // 2. 模拟野怪格集火，应收起兵营面板
        h.calls.length = 0;
        EventMgr.instance.emit(ZCGameUiEvent.MonsterFocus, 999);
        assert.ok(h.calls.includes('barracks:hide'), '集火野怪时应收起兵营面板');

        // 3. 重新打开兵营信息，进入结算演出时应收起
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, hex.id, h.view);
        assert.ok(h.calls.includes('barracks:68029'));
        h.calls.length = 0;
        h.forceStatus('victory');
        h.holdSweep(true);
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.FRAME, { dt: 0.1 });
        assert.ok(h.calls.includes('barracks:hide'), '切入结算演出时应收起兵营面板');
    } finally { h.dispose(); }
});

test('点击未解锁或未邻接的防御塔点位弹出提示文案，且不误建塔或扣费', () => {
    const source = JSON.parse(readFileSync('assets/remoteRef/neutralResourceGroup.json', 'utf8')) as {
        k: string[];
        v: unknown[][];
    };
    const neutralRows = source.v
        .map(values => Object.fromEntries(source.k.map((key, index) => [key, values[index]])))
        .filter(row => row.groupId === 20001);
    const h = runtimeFixture();
    const prior = ZC_RUNTIME_CONFIG.snapshot.neutralResources;
    ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: compileZCNeutralResourceCatalog(neutralRows, new Map()) });
    const tips: string[] = [];
    const target = {};
    EventMgr.instance.on(ZC_BATTLE_EVENTS.SHOW_TIP, (payload: { message: string }) => {
        tips.push(payload.message);
    }, target);
    try {
        const model = h.runtime.currentModel!;
        const home = model.snapshot.hexes.find(hex => hex.owner === ZCOwner.Player && hex.building === 'hq')!;
        const farHex = model.snapshot.hexes.find(hex =>
            model.mapConfig.hexes[hex.id].playable
            && hex.owner === 'neutral'
            && hex.building === 'none'
            && !model.mapConfig.hexes[home.id].neighbors.includes(hex.id))!;
        const rawHex = farHex as unknown as { neutralResourceId: number | null };
        rawHex.neutralResourceId = 2000101;
        const goldBefore = model.snapshot.goldByOwner![ZCOwner.Player];

        // 1. 未到 35s 解锁时间点击，弹出未解锁提示
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, farHex.id, h.view);
        assert.equal(tips.length, 1);
        assert.match(tips[0], /解锁/);
        assert.equal(farHex.building, 'none');
        assert.equal(model.snapshot.goldByOwner![ZCOwner.Player], goldBefore);

        // 2. 推进到 35s 后但未与己方领地相邻点击，弹出需相邻提示
        for (let i = 0; i < 350; i += 1) model.tick(0.1);
        EventMgr.instance.emit(ZCGameUiEvent.HexClick, farHex.id, h.view);
        assert.equal(tips.length, 2);
        assert.match(tips[1], /相邻/);
        assert.equal(farHex.building, 'none');
    } finally {
        EventMgr.instance.offTarget(target);
        h.dispose();
        ZC_RUNTIME_CONFIG.updateCatalogs({ neutralResources: prior });
    }
});

test('集结仅服务端确认胜利后提示邮件，失败及待确认不显示已发奖', async () => {
    for (const code of [1, 2, null]) {
        const h = runtimeFixture({
            waitResult: async () => code === null ? null : { code, goods: [], treasureId: 0 },
        }, false, 1003);
        try {
            Object.assign(h.entry, { rallyBattle: true });
            EventMgr.instance.emit(ZCGameUiEvent.Retreat);
            await flush();
            const page = h.pages[0] as { rankHint?: string };
            assert.equal(page.rankHint, code === 1 ? '奖励已通过邮件发放' : '');
        } finally { h.dispose(); }
    }
});
