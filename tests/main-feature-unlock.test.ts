/**
 * `open` 表「解锁条件」判定的单测。
 *
 * 钉住的是**两条闸别混用**：
 *  · `visibleCondition` 不满足 ⇒ 入口不出现（`MainEntranceVisible`，另有用例）；
 *  · `condition` 不满足 ⇒ 入口照常显示、压暗挂锁、点击弹提示（本文件）。
 *
 * 用真实 `open.json` 跑，防止「表里配了但解析不出来」这类静默失配。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    findOpenRowByUrl,
    formatStageLevelTip,
    isLevelPassedAnywhere,
    resolveFeatureLock,
    resolveFeatureLocks,
    territoryLevelIdOf,
    type FeatureOpenRow,
    type LevelStageLookup,
    type LevelStagePos,
} from '../assets/script/app/main/FeatureUnlock';
import {
    EMPTY_ENTRANCE_PLAYER_STATE,
    indexOpenRowsByRefId,
    isEntranceRowVisible,
    type EntrancePlayerState,
} from '../assets/script/app/main/MainEntranceVisible';
import { FEATURE_URL, ROLE_NAV_FEATURE_URL } from '../assets/script/app/main/MainFeatureKeys';
import { MainTab, mainTabFeatureUrl } from '../assets/script/app/main/MainTabModel';

const SMALL_TABLE = 'assets/remoteRef/refSmallAll.json';

/**
 * 读真实的 `open` 表。⚠️ 运行时只认 `refSmallAll.json` 的 `open` 块 ——
 * 同目录 `open.json` 是死文件（`ChestEntryGate` 头注释也写了），读它等于测旧数据。
 * `refSmallAll` 是列压缩格式 `{k, v, c}`，这里还原成行对象。
 */
function readOpenRows(): FeatureOpenRow[] {
    const raw = JSON.parse(readFileSync(SMALL_TABLE, 'utf8')) as {
        open?: { k: string[]; v: unknown[][] };
    };
    const block = raw.open;
    if (!block) throw new Error('refSmallAll.json 里没有 open 块');
    return block.v.map((values) => {
        const row: Record<string, unknown> = {};
        block.k.forEach((key, index) => { row[key] = values[index]; });
        return row as unknown as FeatureOpenRow;
    });
}

const OPEN_ROWS: FeatureOpenRow[] = readOpenRows();
const OPEN_BY_REF = indexOpenRowsByRefId(OPEN_ROWS);

const CHAPTER_ONE_MAP_FILE = 'assets/resources/config/territory-maps/chapter_01.json';

/**
 * 第 1 章第一个巡逻宝箱绑到的**格子**（角色系统的新门槛：`passCell(1, 247)`，2026-12-21 起宝箱在 247）。
 *
 * 不写死数字：这两段是连着的，中间任何一跳改了，「打赢第一个巡逻宝箱」就会静默变成
 * 「通过某个别的格子」——
 *   ① 地图上第一个巡逻宝箱组（`patrolChest` 中 `battleId` 最小的一组，当前是救援宝箱 1001；
 *      不按 `site.id` 尾号判，12-14 起 `patrolChest_155` 与 `patrolChest_200` 的 `battleId` 已对调）；
 *   ② 组内带 `patrolId` 的锚点格（没有锚点则取组内最小 cellId）才是节点代表格；
 * 与 `apply_open_cell_conditions.py` 的 `patrol_anchors`、`TerritoryNodeUI.territoryNodeStateCellByCell` 同口径。
 */
function readFirstPatrolChestCell(): { chapter: number; cellId: number } {
    const map = JSON.parse(readFileSync(CHAPTER_ONE_MAP_FILE, 'utf8')) as {
        sites?: { id?: string; type?: string; cellId?: number; battleId?: number; patrolId?: number }[];
    };
    let battleId = Number.POSITIVE_INFINITY;
    for (const site of map.sites ?? []) {
        if (site.type !== 'patrolChest' || !(Number(site.battleId) > 0)) continue;
        battleId = Math.min(battleId, Number(site.battleId));
    }
    if (!Number.isFinite(battleId)) throw new Error('第一章地图里没有巡逻宝箱');
    const members = (map.sites ?? []).filter((site) => site.type === 'patrolChest'
        && Number(site.battleId) === battleId && Number(site.cellId) > 0);
    if (!members.length) throw new Error(`第一章地图里找不到宝箱组 ${battleId} 的格子`);
    const anchored = members.filter((site) => site.patrolId).map((site) => Number(site.cellId));
    return {
        chapter: 1,
        cellId: anchored.length ? Math.min(...anchored) : Math.min(...members.map((site) => Number(site.cellId))),
    };
}

const FIRST_PATROL_CHEST_CELL = readFirstPatrolChestCell();

const LEVEL_INFO_TABLE_FILE = 'assets/remoteRef/levelInfo.json';

/**
 * 真实 `levelInfo` 的「全局关号 → 第几章第几关」换算表（运行时由
 * `MainFeatureAccess.featureLevelStageLookup()` 从同一张表建出来）。
 * 提示文案从「第 3 关」改成「第 1-3 关」靠的就是它，所以测试也读真表，不抄一份映射。
 */
function readLevelStageLookup(): LevelStageLookup {
    const raw = JSON.parse(readFileSync(LEVEL_INFO_TABLE_FILE, 'utf8')) as {
        k?: string[]; v?: unknown[][];
    };
    if (!raw.k || !raw.v) throw new Error('levelInfo.json 不是列压缩格式');
    const byLevel = new Map<number, LevelStagePos>();
    const at = (row: unknown[], key: string) => row[raw.k!.indexOf(key)];
    for (const values of raw.v) {
        const levelId = Number(at(values, 'levelId'));
        const chapter = Number(at(values, 'levelChapter'));
        const stage = Number(at(values, 'chapterStage'));
        if (!Number.isFinite(levelId) || !(chapter > 0) || !(stage > 0)) continue;
        byLevel.set(levelId - 10000, { chapter, stage });
    }
    return (level) => byLevel.get(level) ?? null;
}

const LEVEL_STAGE = readLevelStageLookup();

function stateWith(patch: Partial<EntrancePlayerState>): EntrancePlayerState {
    return { ...EMPTY_ENTRANCE_PLAYER_STATE, hasRole: true, ...patch };
}

/** 一关没过的 1 级新手。 */
const NEWBIE = stateWith({ roleLevel: 1, isLevelPassed: () => false });
/** 前 40 关全通。 */
const VETERAN = stateWith({ roleLevel: 99, isLevelPassed: (level) => level >= 1 && level <= 40 });

/** 一条只关心解锁条件的假行（不落表，专测判定分支）。 */
function rowOf(condition?: FeatureOpenRow['condition'], tipShow?: string): FeatureOpenRow {
    return { refId: 9001, url: 'FakeFeature', condition, tipShow };
}

/**
 * 「只在章节格子上推过进度」的 state：主线 `CmdBattleLevel` 一条记录都没有。
 *
 * 参数是 `"chapter:cellId"` 键：`passed` 进了通关位图，`unlocked` 只进解锁位图。
 * 通关格视为已解锁（`TerritoryChapterCellProgress.isCellUnlocked = unlocked || passed`），
 * 与领地存档口径一致。
 */
function cellState(
    passed: readonly string[] = [],
    unlocked: readonly string[] = [],
    patch: Partial<EntrancePlayerState> = {},
): EntrancePlayerState {
    const passedSet = new Set(passed);
    const unlockedSet = new Set(unlocked);
    const key = (chapter: number, cellId: number) => `${chapter}:${cellId}`;
    return stateWith({
        isChapterCellPassed: (chapter, cellId) => passedSet.has(key(chapter, cellId)),
        isChapterCellUnlocked: (chapter, cellId) => passedSet.has(key(chapter, cellId))
            || unlockedSet.has(key(chapter, cellId)),
        ...patch,
    });
}

/** 全通的老号（所有章节格子都通过）。 */
const VETERAN_CELLS = stateWith({
    roleLevel: 99,
    isChapterCellPassed: () => true,
    isChapterCellUnlocked: () => true,
});

test('★真实表 · 打赢第一个巡逻宝箱：角色页签解锁（任意难度，不再看 1-2）', () => {
    const row = findOpenRowByUrl(OPEN_ROWS, FEATURE_URL.RoleMain);
    assert.ok(row, 'open 表里应有角色主界面那一行');
    assert.deepEqual(row!.condition, [
        {
            param: { chapter: FIRST_PATROL_CHEST_CELL.chapter, cellId: FIRST_PATROL_CHEST_CELL.cellId },
            tip: '打赢巡逻宝箱解锁',
            type: 'passCell',
        },
    ], '角色系统的门槛是「通过第一个巡逻宝箱所在格子」；配回 battleLevel 2（1-2）就是把需求改回去了');
    assert.equal(
        resolveFeatureLock(row, OPEN_BY_REF, cellState([`${FIRST_PATROL_CHEST_CELL.chapter}:${FIRST_PATROL_CHEST_CELL.cellId}`])).locked,
        false,
        '通关了第一个巡逻宝箱的格子（1:247） ⇒ 角色应解锁',
    );
    assert.equal(
        resolveFeatureLock(row, OPEN_BY_REF, cellState(['1:328', '1:270'])).locked, true,
        '只通了 1-1 / 1-3 的格子还不该开角色 —— 得真打赢那只宝箱',
    );
    assert.equal(
        resolveFeatureLock(row, OPEN_BY_REF, cellState([], [`${FIRST_PATROL_CHEST_CELL.chapter}:${FIRST_PATROL_CHEST_CELL.cellId}`])).locked,
        true,
        '只解锁格子（unlockCell）不算通关（passCell）',
    );
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, cellState()).locked, true);
    assert.equal(
        resolveFeatureLock(row, OPEN_BY_REF, cellState()).tip, '打赢巡逻宝箱解锁',
        '锁着时说的应当是宝箱，不是关卡',
    );
});

test('双口径映射：关序号 + 10000 = 领地关卡 id（1-2 ⇒ 10002 / 第 30 关 ⇒ 10030）', () => {
    assert.equal(territoryLevelIdOf(2), 10002);
    assert.equal(territoryLevelIdOf(30), 10030);
    assert.equal(isLevelPassedAnywhere(2, () => true, () => false), true, '主线记了也算过');
    assert.equal(isLevelPassedAnywhere(2, () => false, (id) => id === 10002), true, '领地记了也算过');
    assert.equal(isLevelPassedAnywhere(2, () => false, () => false), false);
    assert.equal(isLevelPassedAnywhere(0, () => true, () => true), false, '关号非法直接判不过');
});

test('没配解锁条件 = 直接开放（老功能表大量只是登记的行，不能因此锁死）', () => {
    assert.equal(resolveFeatureLock(rowOf(), OPEN_BY_REF, NEWBIE).locked, false);
    assert.equal(resolveFeatureLock(rowOf([]), OPEN_BY_REF, NEWBIE).locked, false);
});

test('表里根本没有这一行 = 不锁（缺行不是「锁」，是「没接功能解锁」）', () => {
    assert.equal(resolveFeatureLock(null, OPEN_BY_REF, NEWBIE).locked, false);
    assert.equal(findOpenRowByUrl(OPEN_ROWS, 'NotExistsFeature'), null);
});

test('解锁条件不满足 ⇒ 上锁，并带上该条件的提示', () => {
    const row = rowOf([{ type: 'battleLevel', param: { resId: 3 }, tip: '通关第3关解锁' }]);
    const lock = resolveFeatureLock(row, OPEN_BY_REF, NEWBIE);
    assert.equal(lock.locked, true);
    assert.equal(lock.tip, '通关第3关解锁', '不传换算表 ⇒ 原样输出表里的文案');
    assert.equal(lock.blocking?.type, 'battleLevel');
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, VETERAN).locked, false);
});

test('★提示统一成「第X-X关」：同一个关号，配了 levelInfo 就换成章节-关卡', () => {
    const row = rowOf([{ type: 'battleLevel', param: { resId: 3 }, tip: '通关第3关解锁' }]);
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, NEWBIE, LEVEL_STAGE).tip, '通关第1-3关解锁');
    assert.equal(
        resolveFeatureLock(
            rowOf([{ type: 'battleLevel', param: { resId: 15 }, tip: '通关第15关解锁' }]),
            OPEN_BY_REF, NEWBIE, LEVEL_STAGE,
        ).tip,
        '通关第2-5关解锁',
        '第 15 关是第 2 章第 5 关（每章 10 关）',
    );
});

test('提示换算的边界：查不到关号 / 没配表 / 非关卡文案都原样保留', () => {
    assert.equal(formatStageLevelTip('通关第3关解锁', LEVEL_STAGE), '通关第1-3关解锁');
    assert.equal(formatStageLevelTip('通关第 30 关解锁', LEVEL_STAGE), '通关第3-10关解锁', '表里有带空格的老写法');
    assert.equal(formatStageLevelTip('通关第9999关解锁', LEVEL_STAGE), '通关第9999关解锁', '查不到 ⇒ 不编个章节号');
    assert.equal(formatStageLevelTip('通关第3关解锁', null), '通关第3关解锁', '表没热 ⇒ 保持原格式');
    assert.equal(formatStageLevelTip('5级解锁', LEVEL_STAGE), '5级解锁', '非关卡文案不碰');
    assert.equal(formatStageLevelTip('', LEVEL_STAGE), '');
    // 非主线行（`levelChapter = 0`）不进换算表，不能被写成「第0-0关」。
    assert.equal(LEVEL_STAGE(9999), null);
    assert.equal(LEVEL_STAGE(0), null);
});

test('条件上没写提示 ⇒ 退回行级 tipShow；都没有 ⇒ 空串交调用方兜底', () => {
    assert.equal(
        resolveFeatureLock(rowOf([{ type: 'roleLevel', param: { value: 30 } }], '30级解锁'), OPEN_BY_REF, NEWBIE).tip,
        '30级解锁',
    );
    assert.equal(resolveFeatureLock(rowOf([{ type: 'roleLevel', param: { value: 30 } }]), OPEN_BY_REF, NEWBIE).tip, '');
});

test('多条条件取与关系（任一不满足即锁），提示取不满足那条的', () => {
    const row = rowOf([
        { type: 'battleLevel', param: { resId: 1 }, tip: '通关第1关解锁' },
        { type: 'battleLevel', param: { resId: 20 }, tip: '通关第20关解锁' },
    ]);
    const lock = resolveFeatureLock(row, OPEN_BY_REF, NEWBIE);
    assert.equal(lock.locked, true);
    assert.equal(lock.tip, '通关第1关解锁');
    // 只满足第一条仍然锁，提示换成第二条。
    const half = stateWith({ roleLevel: 1, isLevelPassed: (level) => level === 1 });
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, half).tip, '通关第20关解锁');
});

test('`close` 条件 = 关掉功能（老表用 type=close 下架入口）', () => {
    assert.equal(resolveFeatureLock(rowOf([{ type: 'close' }]), OPEN_BY_REF, VETERAN).locked, true);
});

test('★两条闸分离：显示条件不过时，解锁判定仍然是「未锁」（不出现≠锁）', () => {
    const row = rowOf([], '通关第1关解锁');
    (row as { visibleCondition?: unknown }).visibleCondition = [
        { type: 'battleLevel', param: { resId: 99 } },
    ];
    assert.equal(isEntranceRowVisible(row, OPEN_BY_REF, NEWBIE), false, '显示条件不过 ⇒ 不出现');
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, NEWBIE).locked, false, '解锁条件没配 ⇒ 不锁');
});

test('按功能键一次判一组；没配的功能键回落「未锁」', () => {
    const locks = resolveFeatureLocks(
        OPEN_ROWS,
        { Shop: FEATURE_URL.Shop, GuardTower: FEATURE_URL.Guards, Missing: 'NotExistsFeature' },
        NEWBIE,
    );
    assert.equal(locks.size, 3);
    assert.equal(locks.get('Missing')?.locked, false);
});

test('真实表：功能键都能在 open 表里找到对应的行（配错 url 会静默「永远不锁」）', () => {
    for (const [key, url] of Object.entries(FEATURE_URL)) {
        const row = findOpenRowByUrl(OPEN_ROWS, url);
        assert.ok(row, `功能键 ${key} 的 url「${url}」在 open.json 里没有对应行`);
    }
});

/**
 * 本轮按**关卡进度**上锁、提示也念关卡的功能键（`open.condition = battleLevel`）。
 * 没列进来的两个（城墙 / 主公技）本来就有自己的闸，见下面那条用例。
 *
 * ⚠️ 角色主界面（`RoleMain`）2026-12-08 起改成「打赢第一个巡逻宝箱」，**不在这一组** ——
 * 它的提示不该出现「第X-X关」，见本文件开头那条用例。
 */
const LEVEL_GATED_KEYS = [
    'Shop', 'GuildMain', 'League', 'World',
    'MilitiaTalent', 'Gem', 'Guards', 'Mine', 'Treasure', 'Artifact',
] as const;

/** 一关没过的 1 级新手：真实表里该锁的每一格都要锁，且提示写清关卡。 */
test('★真实表 · 新手：底栏 / 角色页的功能键全部上锁，提示与关卡同口径', () => {
    const locks = resolveFeatureLocks(OPEN_ROWS, FEATURE_URL, NEWBIE, LEVEL_STAGE);
    for (const key of LEVEL_GATED_KEYS) {
        const lock = locks.get(key);
        assert.ok(lock?.locked, `新手（一关没过）时「${key}(${FEATURE_URL[key]})」应当仍然上锁`);
        assert.match(lock!.tip, /^通关第\d+-\d+关解锁$/, `「${key}」的提示要念「第X-X关」（点了要说话）`);
    }
    // 角色页签：门槛是宝箱不是关卡，所以提示里不许出现关卡。
    const roleLock = locks.get('RoleMain');
    assert.ok(roleLock?.locked, '新手还没打赢巡逻宝箱 ⇒ 角色仍然上锁');
    assert.equal(roleLock!.tip, '打赢巡逻宝箱解锁', '这一格念宝箱，不念关卡');
});

/** 真实表里所有关卡锁的提示都换成了「第X-X关」—— 留着全局关号就是没统一。 */
test('★真实表 · 关卡类解锁提示全部是「第X-X关」，没有漏网的「第 N 关」', () => {
    const locks = resolveFeatureLocks(OPEN_ROWS, FEATURE_URL, NEWBIE, LEVEL_STAGE);
    for (const [key, lock] of locks) {
        if (!lock.locked) continue;
        assert.doesNotMatch(lock.tip, /第\s*\d+\s*关/, `「${key}」的提示还在念全局关号：${lock.tip}`);
    }
});

test('城墙 / 主公技用自己的闸（visibleCondition 的角色等级），表里不受关卡锁控制', () => {
    for (const key of ['Wall', 'LeaderSkill'] as const) {
        const row = findOpenRowByUrl(OPEN_ROWS, FEATURE_URL[key]);
        assert.ok(row, `${key} 的行必须还在（入口靠它出）`);
        // 再加一层关卡锁就是两道门，提示还会互相打架。
        assert.equal(resolveFeatureLock(row, OPEN_BY_REF, NEWBIE).locked, false, `${key} 不该被关卡锁挂住`);
        assert.equal(row!.visibleCondition?.[0]?.type, 'roleLevel', `${key} 的闸应当是角色等级`);
    }
});

/** 只通过了 1-1 / 1-3 的格子：解开的应当是「第 1-3 关」那几行，其它仍锁。 */
test('★真实表 · 通关进度与锁态对得上（通过 1-1/1-3 格子 vs 全通）', () => {
    const early = cellState(['1:328', '1:270']);
    const locks = resolveFeatureLocks(OPEN_ROWS, FEATURE_URL, early);
    for (const key of ['Shop', 'MilitiaTalent']) {
        assert.equal(locks.get(key)?.locked, false, `通过 1-3 格子后「${key}」应当已解锁`);
    }
    // 角色页签不吃关卡进度：只通过 1-1/1-3 的格子也还锁着 —— 得通过巡逻宝箱那一格。
    assert.ok(locks.get('RoleMain')?.locked, '通过 1-3 ≠ 打赢巡逻宝箱，角色页签仍要锁');
    for (const key of ['Mine', 'Treasure', 'Artifact', 'League', 'World']) {
        assert.ok(locks.get(key)?.locked, `只通过 1-3 格子时「${key}」不该解锁`);
    }
    const late = resolveFeatureLocks(OPEN_ROWS, FEATURE_URL, VETERAN_CELLS);
    for (const key of ['Mine', 'Treasure', 'Artifact', 'League', 'World']) {
        assert.equal(late.get(key)?.locked, false, `全通章节格子后「${key}」应当已解锁`);
    }
});

test('★角色页 navId → 功能键：只登记已接通的 2~6（皮肤 / 神器入口还没接，别硬加锁）', () => {
    for (const navId of [2, 3, 4, 5, 6]) {
        const url = ROLE_NAV_FEATURE_URL[navId];
        assert.ok(url, `角色页 navId=${navId} 应当有功能键（否则该格永不压暗）`);
        assert.ok(findOpenRowByUrl(OPEN_ROWS, url), `navId=${navId} 的 url「${url}」在 open 表里没有行`);
    }
    assert.equal(ROLE_NAV_FEATURE_URL[1], undefined, '皮肤（navId=1）本轮不纳入功能解锁');
    assert.equal(
        ROLE_NAV_FEATURE_URL[7], undefined,
        '神器那格（navId=7）控制器还没接（ROLE_NAV_READY 只到 6），加锁只会给出误导提示',
    );
});

test('★底栏页签 → 功能键：五格受表控制，英雄 / 领地不受表控制（召唤无承载格）', () => {
    assert.equal(mainTabFeatureUrl(MainTab.Shop), FEATURE_URL.Shop);
    assert.equal(mainTabFeatureUrl(MainTab.Role), FEATURE_URL.RoleMain);
    // 挑战：激活第 1-7 关地块开放（refId 5），底栏压暗挂锁。
    assert.equal(mainTabFeatureUrl(MainTab.Challenge), FEATURE_URL.Challenge);
    assert.equal(mainTabFeatureUrl(MainTab.Alliance), FEATURE_URL.League);
    assert.equal(mainTabFeatureUrl(MainTab.World), FEATURE_URL.World);
    for (const tab of [MainTab.Hero, MainTab.Territory]) {
        assert.equal(mainTabFeatureUrl(tab), null, `页签 ${tab} 不该受 open 表控制`);
    }
});

test('★神器：解锁前战斗内隐藏，通过 4-10 格子（第 40 关）后才出现', () => {
    const row = findOpenRowByUrl(OPEN_ROWS, FEATURE_URL.Artifact);
    const before = cellState(['4:107']);
    const after = cellState(['4:293']);
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, before).locked, true);
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, cellState([], ['4:293'])).locked, true,
        '只解锁 4-293 不算通关');
    assert.equal(resolveFeatureLock(row, OPEN_BY_REF, after).locked, false);
});

/**
 * 战斗内神器按钮的解锁条件已改由后端处理：客户端建屏只根据服务端是否下发本方 `artifactId` 决定显隐。
 * 这条接线掉了不会有任何报错，只表现为「神器按钮永远在」或「带了神器也不出现」，所以用守卫钉住。
 */
test('★神器显隐接线：战斗建屏只按服务端 artifactId 判定，不再叠加 open 表解锁，HUD 只写 active', () => {
    const strip = (path: string) => readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
    const game = strip('assets/script/app/zcds/ZCGame.ts');
    assert.match(game, /this\.hudView\.setArtifactVisible\(this\.isPlayerArtifactUsable\(\)\)/,
        '战斗建屏必须直接用 `this.isPlayerArtifactUsable()` 灌进 HUD');
    assert.doesNotMatch(game, /isArtifactFeatureUnlocked|isArtifactUnlocked/,
        '战斗内神器解锁由后端处理，ZCGame 不应再按 open 表拦截神器显示');
    assert.match(game, /const id = this\.matchConfig\?\.playerArtifactId;[\s\S]*?if \(id === undefined\) return true;[\s\S]*?return id > 0;/,
        '`playerArtifactId === undefined`（单机/自选局）默认显示；其余只按 `id > 0` 判定');
    const hud = strip('assets/script/app/zcds/view/ZCGameHUDView.ts');
    assert.match(hud, /this\.artifactButton\.node\.active = visible/,
        'HUD 侧只写 active，不做第二套判定');
});
