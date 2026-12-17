/**
 * 巡逻野怪宝箱「胜利结算」回主页那一次：开箱 + 读条。
 *
 * 用户口径（2026-11-30）：
 * > 巡逻野怪的宝箱奖励胜利结算动画，回到主页播放一次、动画和固定格奖励一致；
 * > 额外增加一个进度条读条（样式用战斗掉落宝箱的绿色进度）。
 *
 * 本文件只钉**链路**：战斗存档 → Model 认出「这格是 patrolChest + 赢了 + 回包有物品」
 * → 发一条 `rewards` 输出（带 `monsterBoxSettle` 读条）。比例 / 档位的算法本身在
 * `territory-monster-box-settle.test.ts` 里逐条钉过。页面怎么画（`TerritoryChestView`）
 * 不在 Node 里跑。
 */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
    bundle,
    createFakeGateway,
    createFakeStore,
    createHarness,
    createFakeLoader,
    flush,
    mapJson,
    stage,
} from './helpers/territory-presenter-fixture';
import { readTerritoryMonsterBoxGroups, gradeByLevelIdOf } from '../assets/script/app/territory/model/TerritoryMonsterBoxConfig';

/** 巡逻宝箱格（`battleId` = 宝箱组 id，`patrolLevelId` = 打哪一关）。 */
const PATROL_CELL = 2;
const BOX_GROUP_ID = 1001;
const PATROL_LEVEL_ID = 60001;

/** 一局巡逻宝箱：打赢 + 服务端回包里的物品。 */
function patrolBattle(goods: { resId: number; number: number }[]) {
    return {
        chapterId: 1,
        cellId: PATROL_CELL,
        levelId: PATROL_LEVEL_ID,
        status: 'victory' as const,
        startedAt: Date.now() - 1000,
        resolvedAt: Date.now(),
        goods,
    };
}

/** 巡逻宝箱地图 + 带奖励池的 campaign（`rewards` 直接写 `monsterBoxVictoryRwrad` 的原始行）。 */
function patrolLoader(options: {
    rewards?: { resId: number; number: number; pro: number }[];
    itemBoxItemCounts?: ReadonlyMap<number, number>;
    cellType?: 'patrolChest' | 'stage';
} = {}) {
    const groups = readTerritoryMonsterBoxGroups([{
        monsterBoxId: BOX_GROUP_ID,
        monsterBoxGrade: 1,
        monsterBoxLevel: PATROL_LEVEL_ID,
        monsterBoxVictoryRwrad: options.rewards ?? [
            // 保底档 + 第二档各一条：分母 = 100 + 100 = 200。
            { resId: 7, number: 100, pro: 10000 },
            { resId: 7, number: 100, pro: 5000 },
            // 低档不参与分母（只算「保底 + 第二档」）。
            { resId: 16003, number: 3, pro: 500 },
        ],
    }]);
    const cellType = options.cellType ?? 'patrolChest';
    return createFakeLoader({
        ...bundle,
        mapJson: {
            ...mapJson,
            sites: [{
                id: cellType === 'patrolChest' ? 'patrolChest_1' : 'stage_1',
                type: cellType,
                cellId: PATROL_CELL,
                ...(cellType === 'patrolChest'
                    ? { battleId: BOX_GROUP_ID, patrolLevelId: PATROL_LEVEL_ID }
                    : { configId: '1001', footprint: [PATROL_CELL] }),
            }],
        },
        campaign: {
            ...bundle.campaign,
            stages: [{ ...stage, levelId: PATROL_LEVEL_ID, mode: 'defence' }],
            monsterBoxGroups: groups,
            ...(options.itemBoxItemCounts ? { itemBoxItemCounts: options.itemBoxItemCounts } : {}),
        },
    });
}

function harnessWith(battle: ReturnType<typeof patrolBattle>, loader = patrolLoader()) {
    return createHarness({
        loader,
        gateway: createFakeGateway({ fetch: {
            ok: true,
            state: {
                levelChapter: 1,
                rewardState: 0,
                unlockCells: [PATROL_CELL],
                passCells: [PATROL_CELL],
            },
        } }),
        store: createFakeStore({ battle }),
    });
}

test('★巡逻宝箱打赢回图：发一条带读条的 rewards 输出（只吃保底 = 50%）', async () => {
    const h = harnessWith(patrolBattle([{ resId: 7, number: 100 }]));
    h.presenter.start();
    await flush();

    assert.equal(h.rewards.length, 1, '★必须恰好发一次 —— 多一次就是重复弹奖励');
    assert.equal(h.rewardOrigins[0], PATROL_CELL, '落点必须是那一格（开箱演在格子上）');
    assert.equal(h.rewards[0].length, 1);
    const readout = h.rewardOptions[0]?.monsterBoxSettle;
    assert.ok(readout, '★ patrolChest + 赢了 + 回包有物品 ⇒ 必须带读条数据');
    assert.equal(readout.percent, 50, '只吃到保底档 = 100 ÷ (100+100) = 50%');
    assert.equal(readout.tier, 'good');
    assert.equal(readout.label, '不错');
    assert.equal(h.storeCalls.clearBattle, 1, '战斗存档用完必须清掉（天然只播一次）');
});

test('★巡逻宝箱：保底 + 第二档都吃到 ⇒ 100%「运气爆棚」', async () => {
    const h = harnessWith(patrolBattle([
        { resId: 7, number: 100 },
        { resId: 7, number: 100 },
    ]));
    h.presenter.start();
    await flush();

    const readout = h.rewardOptions[0]?.monsterBoxSettle;
    assert.ok(readout);
    assert.equal(readout.percent, 100);
    assert.equal(readout.tier, 'lucky');
    assert.equal(readout.label, '运气爆棚');
});

test('★分母要乘「箱子道具条数」：itemBoxPro 里 4 行 ⇒ 100% 值 ×4', async () => {
    // 池子给的是道具箱 10010（一箱 4 件），这一局只吃到保底那 100 箱。
    const h = harnessWith(
        patrolBattle([{ resId: 10010, number: 100 }]),
        patrolLoader({
            rewards: [
                { resId: 10010, number: 100, pro: 10000 },
                { resId: 10010, number: 100, pro: 5000 },
            ],
            itemBoxItemCounts: new Map([[10010, 4]]),
        }),
    );
    h.presenter.start();
    await flush();

    const readout = h.rewardOptions[0]?.monsterBoxSettle;
    assert.ok(readout);
    // 分子 100×4 = 400，分母 (100+100)×4 = 800 ⇒ 50%（**没乘条数**会算成 100%）。
    assert.equal(readout.percent, 50, '★道具箱不折成件数 ⇒ 比例整体失真');
});

test('★池子缺失：读条给 null，但奖励输出照发（不许吞奖励）', async () => {
    const h = harnessWith(patrolBattle([{ resId: 7, number: 100 }]), patrolLoader({ rewards: [] }));
    h.presenter.start();
    await flush();

    assert.equal(h.rewards.length, 1, '读条算不出来 ≠ 不发奖励');
    assert.equal(h.rewardOptions[0]?.monsterBoxSettle, null,
        '分母未知 ⇒ null（页面只播开箱、不建条），绝不能让缺失变成 0% 的红色「超级大奖」');
});

test('★普通关卡格即便回包带物品也不播读条（只认 patrolChest）', async () => {
    const h = harnessWith(patrolBattle([{ resId: 7, number: 100 }]), patrolLoader({ cellType: 'stage' }));
    h.presenter.start();
    await flush();

    assert.equal(h.rewards.length, 0, '★关卡格没有宝箱可开 —— 不能凭空弹一次开箱');
});

test('★回包没带物品（老协议 / 广播丢字段）：不播、不报错', async () => {
    const h = harnessWith(patrolBattle([]));
    h.presenter.start();
    await flush();

    assert.equal(h.rewards.length, 0);
    assert.equal(h.storeCalls.clearBattle, 1, '战斗存档照样清掉');
});

test('gradeByLevelIdOf：按「打的是哪一关」反查奖励池，不是想当然取最低级', () => {
    const groups = readTerritoryMonsterBoxGroups([
        { monsterBoxId: 7, monsterBoxGrade: 1, monsterBoxLevel: 60001 },
        { monsterBoxId: 7, monsterBoxGrade: 2, monsterBoxLevel: 60002 },
    ]);
    const group = groups.get(7);
    assert.equal(gradeByLevelIdOf(group, 60002)?.grade, 2);
    assert.equal(gradeByLevelIdOf(group, 60001)?.grade, 1);
    assert.equal(gradeByLevelIdOf(group, 99999), null, '查不到就是 null（调用方退回最低级）');
    assert.equal(gradeByLevelIdOf(undefined, 60001), null);
    assert.equal(gradeByLevelIdOf(group, 0), null, '非法关卡 id 不猜');
});

/**
 * 打赢这一拍就把「这一关」记进账号级已通关 —— 不能等收地。
 *
 * 巡逻宝箱的格子**只进 `unlockCells`、不进 `passCells`**，收地走本地 `startExplore`；
 * 那条路一旦被前置 / 服务端快照挡掉，格子就永远不是 owned ⇒ `isAreaPassed` 恒 false ⇒
 * 绑在这一格的关卡（60001 这类巡逻关）永远算不上通关。表现就是「打赢 1-1 宝箱，
 * 角色页签还锁着」（用户 2026-12-09 报的那条）。
 */
test('★打赢就把关卡号记成已通关（与收地结果脱钩）', async () => {
    const recorded: number[][] = [];
    const fake = createFakeStore({ battle: patrolBattle([{ resId: 7, number: 100 }]) });
    const store = {
        ...fake,
        store: { ...fake.store, markLevelsPassed: (ids: readonly number[]) => { recorded.push([...ids]); } },
    };
    const h = createHarness({
        loader: patrolLoader(),
        // 服务端一个 `passCells` 都不给：本地收地被 `checkUnlock` 挡掉也照样要记。
        gateway: createFakeGateway({ fetch: {
            ok: true,
            state: { levelChapter: 1, rewardState: 0, unlockCells: [PATROL_CELL], passCells: [] },
        } }),
        store,
    });
    h.presenter.start();
    await flush();

    assert.deepEqual(recorded, [[PATROL_LEVEL_ID]], '★胜利那一拍记 60001（清战斗存档不重复落账）');
});

test('打输不记通关（只有胜利才落账）', async () => {
    const recorded: number[][] = [];
    const fake = createFakeStore({ battle: { ...patrolBattle([{ resId: 7, number: 100 }]), status: 'defeat' as const } });
    const h = createHarness({
        loader: patrolLoader(),
        gateway: createFakeGateway({ fetch: { ok: true, state: { levelChapter: 1, rewardState: 0, unlockCells: [PATROL_CELL], passCells: [] } } }),
        store: { ...fake, store: { ...fake.store, markLevelsPassed: (ids: readonly number[]) => { recorded.push([...ids]); } } },
    });
    h.presenter.start();
    await flush();

    assert.deepEqual(recorded, [], '打输 / 没结果都不能记成通关');
});

test('★巡逻宝箱胜利上报 patrolChestWon（6-1 判据）；普通关卡胜利不上报', async () => {
    // 2026-12-14 第 223 批：「巡逻宝箱的引导要检测下关卡 1-1 是否胜利通过」——
    // `6-1` 从 `battleStarted`（对所有开战都上报，打 1-1 也上报）改成 `patrolChestWon`，
    // 只在「这一格确实是 patrolChest」的胜利结算上报一次（`applyStoredBattleResult`）。
    const { EventMgr } = await import('../assets/script/framework/event/EventMgr');
    const { GuideEvent } = await import('../assets/script/app/guide/application/GuideEvents');
    const owner = {};
    const conds: string[] = [];
    EventMgr.instance.on(GuideEvent.Complete, (payload: { cond: string }) => { conds.push(payload.cond); }, owner);
    try {
        const win = harnessWith(patrolBattle([{ resId: 7, number: 100 }]));
        win.presenter.start();
        await flush();
        assert.ok(conds.includes('patrolChestWon'), '巡逻宝箱打赢必须上报 patrolChestWon');

        conds.length = 0;
        const stageWin = harnessWith(
            patrolBattle([{ resId: 7, number: 100 }]),
            patrolLoader({ cellType: 'stage' }),
        );
        stageWin.presenter.start();
        await flush();
        assert.equal(conds.includes('patrolChestWon'), false, '普通关卡胜利不许报成巡逻宝箱胜利（否则 6-1 提前完成）');

        // 打输：即便这一格是 patrolChest 也不上报
        conds.length = 0;
        const lose = harnessWith(
            { ...patrolBattle([{ resId: 7, number: 100 }]), status: 'defeat' as const },
        );
        lose.presenter.start();
        await flush();
        assert.equal(conds.includes('patrolChestWon'), false, '打输不算胜利通过');
    } finally {
        EventMgr.instance.offTarget(owner);
    }
});
