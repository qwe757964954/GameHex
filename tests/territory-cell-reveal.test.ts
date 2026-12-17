import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import { territoryRevealedCells } from '../assets/script/app/territory/model/TerritoryCellReveal';

const map = configureTerritoryMap({
    version: 1, mapKind: 'territoryChapter', id: 'reveal', name: 'reveal',
    chapterId: 1, rows: 4, columns: 4, startCellId: 0, background: '',
    sites: [{ id: 'fixed', type: 'fixedResource', cellId: 4, footprint: [4], rewardId: 1011 }],
    randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [5, 8], maxActive: 1 },
});

test('only opened cells and adjacent target cells are revealed, then the frontier expands', () => {
    const progress = new TerritoryProgress(map);
    // cell 0 的六边邻居 = {1, 4, 5}（(1,1) 斜向也相邻）；5 是候选格 ⇒ 开局即揭示。
    assert.deepEqual(territoryRevealedCells(map, progress), [0, 4, 5]);
    progress.markCellUnlocked(4);
    assert.deepEqual(territoryRevealedCells(map, progress), [0, 4, 5, 8]);
});

test('fixed resource with satisfied prerequisites shows even when not adjacent to opened cells', () => {
    // fixedResource cell 9 前置依赖 stage 1（与起点 0 不相邻）：前置满足即显示，不要求相邻。
    const mapWithGate = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'reveal-gate', name: 'reveal-gate',
        chapterId: 1, rows: 4, columns: 4, startCellId: 0, background: '',
        sites: [
            { id: 'fixed', type: 'fixedResource', cellId: 4, footprint: [4], rewardId: 1011 },
            { id: 'fixed_9', type: 'fixedResource', cellId: 9, footprint: [9], rewardId: 1011,
                unlock: { requiredCells: [1] } },
        ],
        randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [5, 8], maxActive: 1 },
    });
    const progress = new TerritoryProgress(mapWithGate);
    assert.deepEqual(territoryRevealedCells(mapWithGate, progress), [0, 4, 5]);
    progress.markCellPassed(1);
    assert.deepEqual(territoryRevealedCells(mapWithGate, progress), [0, 1, 4, 5, 9]);
});

// 🔴 2026-11-05 山猫：「不该多露空格」。锁标只叠在**本来就会露出来**的格上，
//    绝不能为了放锁把前沿的空格（cell 1）也揭示出来 —— 那会让地图边缘凭空长出一排灰地块。
test('a frontier cell without site or random candidate stays hidden', () => {
    const progress = new TerritoryProgress(map);
    // 1 是起点 0 的邻居，但既不是站点也不是随机候选 ⇒ 必须继续留在云里。
    assert.equal(territoryRevealedCells(map, progress).includes(1), false);
    progress.markCellUnlocked(4);
    assert.equal(territoryRevealedCells(map, progress).includes(1), false);
});

/**
 * 用户 2026-11-06（chapter_02）：
 *   「boss 关卡的解锁关系没有绑定到 2-9 的关卡中，**提前披露了**」。
 *
 * 根因：揭示侧原来判的是「前置格 ∈ `owned ∪ unlocked`」，而点击拦截
 * （`checkUnlock` → `prerequisiteBlockers` → `isPrerequisiteComplete`）判的是
 * 「关卡必须**通关**」。于是只要把 2-9 的格子花银币解锁、一枪不打，2-10 就露出来了。
 * 现在两边同源，下面的用例把这条钉住。
 */
const gateMap = configureTerritoryMap({
    version: 1, mapKind: 'territoryChapter', id: 'reveal-gate-level', name: 'reveal-gate-level',
    chapterId: 2, rows: 4, columns: 4, startCellId: 0, background: '',
    sites: [
        // 2-9：起点解锁，本身是关卡格
        { id: 'stage_8', type: 'stage', cellId: 4, footprint: [4], configId: '10019',
            unlock: { requiredCells: [0] } },
        // 2-10：前置 = 2-9 的格子
        { id: 'boss_2', type: 'boss', cellId: 9, footprint: [9], configId: '10020',
            unlock: { requiredCells: [4] } },
    ],
    randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [5], maxActive: 1 },
});

test('前置关卡只「解锁」没通关时，后继关卡（首领）不许提前揭示', () => {
    const progress = new TerritoryProgress(gateMap);
    // 2-9 已解锁（花银币开格）：自己露出、点得动，但还没打。
    progress.markCellUnlocked(4);
    const revealed = territoryRevealedCells(gateMap, progress);
    assert.equal(revealed.includes(4), true, '自己已解锁的格子当然要露出来');
    assert.equal(revealed.includes(9), false,
        '前置只解锁未通关 ⇒ 2-10 必须留在云里（原来这里会被提前揭示）');

    // 打完 2-9 ⇒ 2-10 才揭示。
    progress.markCellPassed(4);
    assert.equal(territoryRevealedCells(gateMap, progress).includes(9), true,
        '前置通关后，后继首领必须揭示');
});

/**
 * 用户 2026-11-06（chapter_02）：「**尚未通关就已经显示成已通过的蓝色气泡**」。
 *
 * 气泡变蓝 / 地块变草地都判 `isAreaPassed` ⇒ `owned`。而 `markCellsPassed` 原来把
 * 「解锁回包」整批记成通关（回包是**一片区域**的清单，实测请求 327 回 `[327,328]`）。
 * 只要回包里混进一个关卡 / 首领格，玩家没打也变成「已通关」。现在只认随机候选格。
 */
test('markCellsPassed 只把随机候选格记成通关，关卡 / 首领格一律不认', () => {
    const progress = new TerritoryProgress(gateMap);
    const added = progress.markCellsPassed([4, 9, 5]);
    assert.deepEqual(added, [5], '只有 5 是随机候选格');
    assert.equal(progress.isOwned(4), false, '关卡格不许被「解锁即通关」顺手记成通关');
    assert.equal(progress.isOwned(9), false, '首领格同理');
    assert.equal(progress.isOwned(5), true, '随机格解锁即通关，这条规则不能动');
});

test('没配 randomSites 的老地图：markCellsPassed 保持原样全收（兼容）', () => {
    const legacy = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'reveal-legacy', name: 'reveal-legacy',
        chapterId: 1, rows: 4, columns: 4, startCellId: 0, background: '',
        sites: [{ id: 'fixed', type: 'fixedResource', cellId: 4, footprint: [4], rewardId: 1011 }],
    });
    const progress = new TerritoryProgress(legacy);
    assert.deepEqual(progress.markCellsPassed([4]), [4],
        '白名单为空 ⇒ 不做过滤，别把老图整章随机格搞失效');
});

/**
 * 用户 2026-12-14：
 *   「领地的云层遮挡是前置地块**已经通过**之后才展示后续的地块和云层消散，
 *     只是处于激活阶段不展示（……当前置的地块是关卡，消耗了体力不一定通过，
 *     所以要等到通过、回到领地界面，再播后续的地块生成和云层消散动画）」
 *
 * 病根：前沿（frontier）原来是从「已占领 ∪ 已解锁」整批长出来的 —— 花银币把一格
 * **关卡**解锁掉（还没打），它的邻格（随机候选 / 无前置站点）立刻就被算成前沿。
 * 现在前沿只由「已经推进到位」的格长出（`isCellAwaitingBattle` 把"只解锁没通关"的战斗格挡掉）。
 */
const awaitingMap = configureTerritoryMap({
    version: 1, mapKind: 'territoryChapter', id: 'reveal-awaiting', name: 'reveal-awaiting',
    chapterId: 1, rows: 4, columns: 4, startCellId: 0, background: '',
    sites: [
        // 1-1：起点解锁后就能点，本身是关卡（占 1 格）
        { id: 'stage_a', type: 'stage', cellId: 1, footprint: [1], configId: '10001',
            unlock: { requiredCells: [0] } },
        // 斜后方的宝箱：不带战斗，解锁即算推进
        { id: 'chest_b', type: 'fixedResource', cellId: 8, footprint: [8], rewardId: 1011,
            unlock: { requiredCells: [5] } },
    ],
    // 2 只与 1 相邻（与起点 0 隔着两格）⇒ 只能靠 1 推进前沿
    randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [2, 5], maxActive: 1 },
});

test('关卡只「花银币激活」没通关：它自己露出，后面的随机格与云必须继续盖着', () => {
    const progress = new TerritoryProgress(awaitingMap);
    const before = territoryRevealedCells(awaitingMap, progress);
    assert.equal(before.includes(1), true, '1-1 开局就在前沿（点得动）');
    assert.equal(before.includes(2), false, '2 只与 1 相邻 ⇒ 开局不该露');

    progress.markCellUnlocked(1);
    const after = territoryRevealedCells(awaitingMap, progress);
    assert.equal(after.includes(1), true, '自己已解锁当然要露出来（要能点进去开战）');
    assert.equal(after.includes(2), false,
        '🔴 只激活没通关 ⇒ 后续随机格不许露出（原来这里会被前沿提前放出来）');
});

test('这一关打赢（owned）之后，后续随机格才随前沿露出', () => {
    const progress = new TerritoryProgress(awaitingMap);
    progress.markCellUnlocked(1);
    progress.markCellPassed(1);
    const revealed = territoryRevealedCells(awaitingMap, progress);
    assert.equal(revealed.includes(1), true);
    assert.equal(revealed.includes(2), true, '通过后才轮到它');
});

test('宝箱不带战斗：解锁即算推进（别被「只激活不展示」这条闸误伤）', () => {
    const chestMap = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'reveal-chest-chain', name: 'reveal-chest-chain',
        chapterId: 1, rows: 4, columns: 4, startCellId: 0, background: '',
        sites: [
            { id: 'chest_a', type: 'fixedResource', cellId: 1, footprint: [1], rewardId: 1011,
                unlock: { requiredCells: [0] } },
            { id: 'chest_b', type: 'fixedResource', cellId: 8, footprint: [8], rewardId: 1012,
                unlock: { requiredCells: [1] } },
        ],
    });
    const progress = new TerritoryProgress(chestMap);
    assert.equal(territoryRevealedCells(chestMap, progress).includes(8), false, '前置宝箱没开 ⇒ 不露');
    progress.markCellUnlocked(1);
    assert.equal(territoryRevealedCells(chestMap, progress).includes(8), true,
        '宝箱解锁即算完成（`isPrerequisiteComplete` 的固定资源特例）⇒ 后继立刻露出');
});

test('真实图 chapter_01：花银币开 1-1（327）没打过，306/307 两根随机候选留在云里', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const chapter = configureTerritoryMap(raw);
    const progress = new TerritoryProgress(chapter);
    progress.markCellUnlocked(327);
    const revealed = territoryRevealedCells(chapter, progress);
    assert.equal(revealed.includes(327), true);
    assert.equal(revealed.includes(306), false, '306 只挨着 327 ⇒ 没通关不许露');
    assert.equal(revealed.includes(307), false, '307 同理');
    progress.markCellPassed(327);
    const afterPass = territoryRevealedCells(chapter, progress);
    assert.equal(afterPass.includes(306), true, '通关后才露');
    assert.equal(afterPass.includes(307), true);
});

/**
 * 用户 2026-12-14（第二次）：
 *
 *   > 「346 366 368 这批展示的时间不应该是 1001 巡逻关卡已通过才展示吗，怎么他可激活就展示了」
 *
 * 病根：`isPrerequisiteComplete` 把「宝箱」一律按 `unlockable`（花银币解锁 = 完成）算，
 * 可**巡逻宝箱是带战斗的**（`battleId` → `monsterBox` 的巡逻关）。第 1 章买下 287
 * （1-1 组兄弟格）、还没打赢 1001 巡逻关时，1-3 组的 346/366/368/387 与固定资源 326
 * 就从云里冒出来了 —— 玩家读成「可激活就展示了」。
 *
 * 口径：巡逻宝箱「完成」= 同组任一格 `owned`（这一片巡逻打赢了，服务端把胜利记在
 * 点进去的那一格上，可能是锚点也可能是兄弟格）。
 */
test('巡逻宝箱带战斗：只「花银币解锁」不算完成，后继格等这一片打赢才揭示', () => {
    const patrolMap = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'reveal-patrol', name: 'reveal-patrol',
        chapterId: 1, rows: 4, columns: 4, startCellId: 0, background: '',
        sites: [
            { id: 'patrolChest_a', type: 'patrolChest', cellId: 1, footprint: [1], battleId: 1001,
                unlock: { requiredCells: [0] } },
            { id: 'patrolChest_a', type: 'patrolChest', cellId: 2, footprint: [2], battleId: 1001,
                unlock: { requiredCells: [0] } },
            { id: 'stage_b', type: 'stage', cellId: 8, footprint: [8], configId: '10002',
                unlock: { requiredCells: [1] } },
        ],
    });
    const progress = new TerritoryProgress(patrolMap);
    assert.equal(territoryRevealedCells(patrolMap, progress).includes(8), false, '前置宝箱还没解锁 ⇒ 不露');
    progress.markCellUnlocked(1);
    assert.equal(territoryRevealedCells(patrolMap, progress).includes(8), false,
        '🔴 只解锁没打赢 ⇒ 后继关卡留在云里（原来这里「可激活就展示」）');
    // 打赢的是同组的**另一格**：服务端把胜利记在点进去的那一格上。
    progress.markCellPassed(2);
    assert.equal(territoryRevealedCells(patrolMap, progress).includes(8), true,
        '同组任一格占点 = 这一片通过 ⇒ 后继揭示');
});

test('真实图 chapter_01：买下 287 没打赢 1001 巡逻关，1-3 组四格与 326 都留在云里', () => {
    const raw = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8'));
    const chapter = configureTerritoryMap(raw);
    const progress = new TerritoryProgress(chapter);
    progress.markCellUnlocked(287);
    const activated = territoryRevealedCells(chapter, progress);
    for (const cell of [346, 366, 368, 387, 326]) {
        assert.equal(activated.includes(cell), false,
            `${cell} 的前置只是「花银币激活」，还没打赢 1001 巡逻关 ⇒ 不许提前揭示`);
    }
    progress.markCellPassed(287);
    const passed = territoryRevealedCells(chapter, progress);
    for (const cell of [346, 366, 368, 387, 326]) {
        assert.equal(passed.includes(cell), true, `${cell} 等这一片巡逻打赢后才展示`);
    }
});
