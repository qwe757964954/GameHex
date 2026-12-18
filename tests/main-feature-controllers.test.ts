import { cardArtConfig } from './helpers/card-art-config';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { StoreController } from '../assets/script/app/store/StoreController';
import { StoreEvent, type StoreOutput } from '../assets/script/app/store/StoreEvents';
import { RoleController } from '../assets/script/app/role/RoleController';
import { FEATURE_LOCKED_TIP } from '../assets/script/app/main/MainFeatureKeys';
import { RoleEvent, type RoleOutput } from '../assets/script/app/role/RoleEvents';
import { LeagueTabController } from '../assets/script/app/league/LeagueTabController';
import { LeagueTabEvent, type LeagueTabOutput } from '../assets/script/app/league/LeagueTabEvents';
import { CardLineupController } from '../assets/script/app/card/CardLineupController';
import { CardLineupEvent, CardLineupUiEvent, type CardLineupOutput, type ICardLineupRender } from '../assets/script/app/card/CardLineupEvents';
import { ZCCardType, type ZCDeckCard } from '../assets/script/app/card/CardLineupTypes';
import { evaluateUpgrade, type ZCUpgradeStatus } from '../assets/script/app/card/CardUpgradeCost';
import type { CardLineupData } from '../assets/script/app/card/CardRepository';
import { createControllerContext } from './helpers/controller-context';

function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}
function lineupData(known: boolean): CardLineupData {
    return { art: cardArtConfig, deck: [], catalog: [], heroLevels: new Map(), heroLevelCaps: new Map(), heroListKnown: known,
        formationsKnown: known, bonuses: { activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1,
            moveSpeedMultiplier: 1, towerAttackMultiplier: 1, incomeBonus: 0, spawnIntervalMultiplier: 1 } };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('store prevents repeated purchases while pending and detaches on exit', async () => {
    const observer = {}, gate = deferred<void>(); let actions = 0;
    const controller = new StoreController(createControllerContext(), {
        action: async () => { actions++; await gate.promise; },
    });
    // 单实例输出事件：只有一个订阅方，订阅方不按 source 过滤。
    EventMgr.instance.on(StoreEvent.Output, (output: StoreOutput) => {
        if (output.kind === 'failed') assert.fail(String(output.error));
    }, observer);
    try {
        controller.start();
        const action = { kind: 'buyGoods', context: { section: 'goods', rowId: 1 } };
        EventMgr.instance.emit(StoreEvent.Action, action); EventMgr.instance.emit(StoreEvent.Action, action);
        assert.equal(actions, 1);
        gate.resolve(); await tick();
        EventMgr.instance.emit(StoreEvent.Action, action); assert.equal(actions, 2);
        controller.dispose(); EventMgr.instance.emit(StoreEvent.Action, action); assert.equal(actions, 2);
    } finally { EventMgr.instance.offTarget(observer); controller.dispose(); }
});

test('role default loading does not override a bag chosen while loading; cancellation ignores stale render', async () => {
    const observer = {}, gate = deferred<number>(), shown: number[] = [], rendered: number[] = [];
    const controller = new RoleController(createControllerContext(), {
        repository: {
            load: () => gate.promise
        },
    });
    EventMgr.instance.on(RoleEvent.Output, (output: RoleOutput<number>) => {
        if (output.kind === 'render') rendered.push(output.snapshot);
        else if (output.kind === 'selectBag') shown.push(output.tab);
        else if (output.kind === 'failed') assert.fail(String(output.error));
    }, observer);
    try {
        controller.start(); const loading = controller.refresh();
        EventMgr.instance.emit(RoleEvent.Intent, { kind: 'bag', tab: 2 });
        gate.resolve(12); await loading;
        assert.deepEqual(shown, [2]); assert.deepEqual(rendered, [12]);
        const late = controller.refresh(); controller.cancel(); await late;
        assert.deepEqual(rendered, [12]);
        controller.dispose(); EventMgr.instance.emit(RoleEvent.Intent, { kind: 'bag', tab: 1 });
        assert.deepEqual(shown, [2]);
    } finally { EventMgr.instance.offTarget(observer); controller.dispose(); }
});

test('RoleController dispose 释放端口缓存：调用注入仓库的 reset', () => {
    let resets = 0;
    const controller = new RoleController(createControllerContext(), {
        repository: { load: async () => 0, reset: () => { resets += 1; } },
    });
    controller.dispose();
    assert.equal(resets, 1);
});

test('role wall button requests the wall popup through the production nav binding', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Role/Role.prefab', 'utf8'));
    const label = prefab.find(entry => entry._string === '城墙');
    const button = prefab[prefab[label.node.__id__]._parent.__id__];
    const nav = button._components.map(ref => prefab[ref.__id__]).find(entry => entry.navId !== undefined);
    const controller = new RoleController(createControllerContext(), { repository: { load: async () => 0 } });
    const observer = {};
    const outputs: RoleOutput<number>[] = [];
    EventMgr.instance.on(RoleEvent.Output, (output: RoleOutput<number>) => outputs.push(output), observer);
    try {
        controller.start();
        EventMgr.instance.emit(RoleEvent.Intent, { kind: 'nav', navId: nav.navId });
        assert.deepEqual(outputs, [{ kind: 'openWall' }]);
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(observer);
    }
});

test('角色页导航：open 表判锁时只弹解锁条件，不派发入口意图', () => {
    const controller = new RoleController(createControllerContext(), { repository: { load: async () => 0 } });
    const observer = {};
    const outputs: RoleOutput<number>[] = [];
    EventMgr.instance.on(RoleEvent.Output, (output: RoleOutput<number>) => outputs.push(output), observer);
    const navIntent = { kind: 'nav' as const, navId: 4 };
    try {
        controller.start();
        controller.setNavFeatureLocks(new Map([[4, { locked: true, tip: '通关第 10 关解锁' }]]));
        EventMgr.instance.emit(RoleEvent.Intent, navIntent);
        assert.deepEqual(outputs, [{ kind: 'tip', text: '通关第 10 关解锁' }], '锁着的导航只弹提示，不进城墙页');

        // 提示没配 ⇒ 兜底文案（点了不能毫无反应）
        controller.setNavFeatureLocks(new Map([[4, { locked: true, tip: '' }]]));
        outputs.length = 0;
        EventMgr.instance.emit(RoleEvent.Intent, navIntent);
        assert.deepEqual(outputs, [{ kind: 'tip', text: FEATURE_LOCKED_TIP }]);

        // 通关后表放开 ⇒ 恢复原本的入口意图
        controller.setNavFeatureLocks(new Map([[4, { locked: false, tip: '' }]]));
        outputs.length = 0;
        EventMgr.instance.emit(RoleEvent.Intent, navIntent);
        assert.deepEqual(outputs, [{ kind: 'openWall' }]);
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(observer);
    }
});

test('league join event rechecks membership for the active container and ignores stale results', async () => {
    const observer = {}, requests: ReturnType<typeof deferred<{ joined: boolean }>>[] = [], shown: boolean[] = [];
    const controller = new LeagueTabController(createControllerContext(), {
        repository: {
            load: () => { const gate = deferred<{ joined: boolean }>(); requests.push(gate); return gate.promise; }
        },
    });
    EventMgr.instance.on(LeagueTabEvent.Output, (output: LeagueTabOutput) => {
        if (output.kind === 'page') shown.push(output.joined);
        else if (output.kind === 'failed') assert.fail(String(output.error));
    }, observer);
    try {
        controller.start();
        assert.equal(requests.length, 1);
        EventMgr.instance.emit(LeagueTabEvent.Joined);
        assert.equal(requests.length, 2);
        requests[1].resolve({ joined: true }); await tick();
        requests[0].resolve({ joined: false }); await tick(); assert.deepEqual(shown, [true]);
        const late = controller.refresh(true); controller.dispose(); requests[2].resolve({ joined: false }); await late;
        assert.deepEqual(shown, [true]);
    } finally { EventMgr.instance.offTarget(observer); controller.dispose(); }
});

test('hero snapshot publishes before authority and only latest refresh survives; exit detaches business events', async () => {
    const requests: ReturnType<typeof deferred<CardLineupData>>[] = [], seen: CardLineupData[] = [];
    const snapshot = lineupData(false);
    const authority = lineupData(true);
    const observer = {};
    EventMgr.instance.on(CardLineupUiEvent.Render, event => { seen.push(event.data); }, observer);
    const controller = new CardLineupController(createControllerContext(), {
        autoLoadDecks: true,
        fallbackLevel: 3,
        repository: {
            loadArtConfig: async () => cardArtConfig,
            loadLineupSnapshot: () => snapshot,
            loadUpgradeStatus: async () => assert.fail('空目录无需读取升级状态'),
            loadLineup: () => {
                const gate = deferred<CardLineupData>();
                requests.push(gate);
                return gate.promise;
            },
        },
    });
    controller.start(); EventMgr.instance.emit(CardLineupEvent.DeckSaved);
    requests[1].resolve(authority); await tick(); requests[0].resolve(snapshot); await tick();
    assert.deepEqual(seen, [snapshot, authority]);
    controller.dispose(); EventMgr.instance.emit(CardLineupEvent.DeckSaved); assert.equal(requests.length, 2);
    EventMgr.instance.offTarget(observer);
});

test('卡库进度备齐后按同一轮阵容排序再发布，新刷新或销毁丢弃旧结果', async () => {
    const deployed: ZCDeckCard = { id: '1', name: '上阵', type: ZCCardType.Barracks, rarity: 1 };
    const mine: ZCDeckCard = { id: '2', name: '金矿', type: ZCCardType.Mine, rarity: 1 };
    const locked: ZCDeckCard = { ...deployed, id: '3', name: '未拥有' };
    const snapshot = { ...lineupData(true), deck: [deployed] };
    const authority = { ...snapshot, deck: [mine, deployed], catalog: [locked, mine, deployed] };
    const status = (id: string, level: number): ZCUpgradeStatus => ({
        ...evaluateUpgrade(new Map(), id, level, () => 0),
        configured: true,
        requirements: [
            { key: 'exp', itemId: '16000', name: '', owned: 5, need: 10, enough: false },
            { key: 'card', itemId: id, name: '', owned: 1, need: 2, enough: false },
        ],
    });

    for (const exit of ['refresh', 'dispose'] as const) {
        const pending = deferred<ZCUpgradeStatus>();
        const seen: ICardLineupRender[] = [];
        const requested: Array<[string, number]> = [];
        const observer = {};
        let level = 1;
        const controller = new CardLineupController(createControllerContext(), {
            autoLoadDecks: true,
            fallbackLevel: 3,
            repository: {
                loadArtConfig: async () => cardArtConfig,
                loadLineupSnapshot: () => snapshot,
                loadLineup: async () => ({ ...authority, heroLevels: new Map([[deployed.id, level]]) }),
                loadUpgradeStatus: async (id, level) => {
                    requested.push([id, level]);
                    return id === deployed.id && level === 1 ? pending.promise : status(id, level);
                },
            },
        });
        EventMgr.instance.on(CardLineupUiEvent.Render, (event: ICardLineupRender) => { seen.push(event); }, observer);
        try {
            controller.start();
            assert.deepEqual(seen, [{ data: snapshot, pool: null }]);
            await tick();
            assert.deepEqual(requested, [[locked.id, 0], [mine.id, 0], [deployed.id, 1]]);
            assert.equal(seen.length, 1);
            if (exit === 'refresh') {
                level = 2;
                await controller.refresh();
                assert.equal(seen[1]?.data.heroLevels.get(deployed.id), 2);
                assert.deepEqual(seen[1]?.pool?.cards, [deployed, locked, mine]);
                assert.deepEqual(seen[1]?.pool?.deployedIds, new Set([deployed.id]));
                assert.deepEqual(seen[1]?.pool?.fragments.get(mine.id), {
                    owned: 1, need: 2, maxed: false, upgradeable: false, unlockReady: false,
                });
            } else {
                controller.dispose();
            }
            pending.resolve(status(deployed.id, 1));
            await tick();
            assert.equal(seen.length, exit === 'refresh' ? 2 : 1);
        } finally {
            EventMgr.instance.offTarget(observer);
            controller.dispose();
        }
    }
});

test('hero upgrade immediately updates reopening level while authoritative refresh is pending', () => {
    const observer = {}, levels: number[] = [];
    const controller = new CardLineupController(createControllerContext(), {
        autoLoadDecks: true,
        fallbackLevel: 3,
        repository: {
            loadArtConfig: async () => cardArtConfig,
            loadUpgradeStatus: async () => assert.fail('空目录无需读取升级状态'),
            loadLineupSnapshot: () => ({ ...lineupData(true), heroLevels: new Map([['101', 3]]) }),
            loadLineup: () => new Promise(() => {}),
        },
    });
    EventMgr.instance.on(CardLineupUiEvent.Output, (output: CardLineupOutput) => {
        if (output.kind === 'openUpgrade') levels.push(output.level);
    }, observer);
    try {
        controller.start();
        EventMgr.instance.emit(CardLineupEvent.HeroUpgraded, { heroId: 101, level: 4 });
        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: 'upgrade', card: { id: '101' } });
        assert.deepEqual(levels, [4]);
    } finally { EventMgr.instance.offTarget(observer); controller.dispose(); }
});

test('冷配置就绪后先发布完整快照；迟到快照不能覆盖权威数据或已关闭页面', async () => {
    for (const order of ['snapshot', 'authority', 'dispose']) {
        const art = deferred<typeof cardArtConfig>(), live = deferred<CardLineupData>();
        const snapshot = lineupData(false), authority = lineupData(true);
        const observer = {}, seen: CardLineupData[] = [];
        let ready = false;
        EventMgr.instance.on(CardLineupUiEvent.Render, event => { seen.push(event.data); }, observer);
        const controller = new CardLineupController(createControllerContext(), {
            autoLoadDecks: true, fallbackLevel: 1,
            repository: {
                loadArtConfig: () => art.promise.then(value => { ready = true; return value; }),
                loadUpgradeStatus: async () => assert.fail('空目录无需读取升级状态'),
                loadLineupSnapshot: () => ready ? snapshot : null,
                loadLineup: () => live.promise,
            },
        });
        try {
            controller.start();
            assert.equal(seen.length, 0);
            if (order === 'authority') { live.resolve(authority); await tick(); }
            if (order === 'dispose') controller.dispose();
            art.resolve(cardArtConfig); await tick();
            if (order === 'snapshot') {
                assert.deepEqual(seen, [snapshot]);
                live.resolve(authority); await tick();
                assert.deepEqual(seen, [snapshot, authority]);
            } else assert.deepEqual(seen, order === 'authority' ? [authority] : []);
        } finally { controller.dispose(); EventMgr.instance.offTarget(observer); }
    }
});
