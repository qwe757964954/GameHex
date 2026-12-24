/**
 * 征收（挂机，老端 `LayerHang` / FGUI 包「挂机」）移植的回归网。
 *
 * 分六段，各守一件事：
 *
 *   A. **判定口径**（`HangTable`，纯 core 依赖的纯函数）—— 老端这些判定散在
 *      `ModelChapterNew` / `ModelHang` / `ModelRole` / `LayerHangUI` 里（依赖 DI 容器 +
 *      FGUI 控制器），没法单测；移植时全收敛成传参纯函数，本段是唯一回归网。
 *      ⚠️ 快照级查询（`freePageOf` / `adCountBranchOf` / `progressOf` …）也在这里，
 *      不是随手放 —— 见下面「为什么判定必须在 Table 里」。
 *   B. **资源口径**（`HangArt`）—— 目录只剩蓝湖稿切图 + 3 张仍被 prefab 引用的旧图；
 *      旧 FGUI 切图删掉后不许回流，`resources.load` 路径必须带 `/spriteFrame`。
 *   C. **prefab 结构 + 几何** —— 脚本组件的 `__type__` 必须能从 `*.ts.meta` 反解（防 cid 抄错
 *      成 `MissingScript`）；节点位置必须与 FGUI XML 反解出的画布像素一致。
 *   D. **数据管道接线**（源码文本）—— 四条协议名 + `MessageId`、缓存读法、超时兜底、
 *      入口 / 弹窗口径、`CacheMgr` 生成的 `getTl*` 方法名。
 *   E. **文案表**。
 *   F. **主界面「征收」入口（HUD）** —— 挂在 `ui/main/ArenaRoot.prefab` 上、**不**走
 *      `open.url` 白名单。守三件「改错了不报错」的事：`_active` 必须烘 `true`（否则
 *      `onLoad` 死锁）、`_children` 序 = FGUI displayList 序、`Btn` 是 `scaleFree`
 *      缩出来的 100×90.27（不是 100×100）。
 *
 * ## ⚠️ 为什么判定必须在 `HangTable` 里（而不是 `HangRepository`）
 *
 * 家族约定（`BattleTokenTable` / `GiftTable` / `MonthCardGiftTable` 同）：**Table 层零引擎依赖**
 * ——不 import `cc`、不 import `RefUtil` / `CacheMgr`，所以能在 Node 里直接跑。
 * `HangRepository` 拖进 `CacheMgr`（→ `GameNet` → `cc`）就再也跑不了单测，
 * 于是「只读源码文本」是它的唯一测法。
 * 本文件第一行断言 `HangTable.ts` **只允许纯 core import**，就是在守这条约定 ——
 * 谁往 Table 里加一个 import，判定逻辑就整体失去回归网。
 *
 * ## ⚠️ 两层「表」都要解压（本文件最大的坑）
 *
 * `assets/remoteRef/*.json` 有**两种形状**：
 *
 * | 形状 | 例 | 行是什么 |
 * |---|---|---|
 * | 普通数组 | `gameConfig` / `ad` / `item` / `roleProperty` / `monthCardActPlan` / `payChannel` | 对象 |
 * | **压缩表** `{k,v,c}`（`c === 1`） | `guankaReward` / `interactReward` | **数组** |
 *
 * 压缩表的行是数组，`row.id` / `row.level` 一律 `undefined` —— 不解压直接断言
 * **判据恒空但测试照样绿**（`assert.equal(rows.length, 0)` 也会过）。
 * 运行时由 `RefUtil.compressKeyRefDataFix()` 按 `k` 展成对象，本文件的 `readRefRows()`
 * 是它的逐字复刻。两张压缩表都**没有** `vk` / `sv`（共享值与二级键映射），
 * 所以只需要「`k[i] → row[i]`」这一步。
 *
 * ## ⚠️ `CmdBattleLevel.star` 是**位掩码**
 *
 * 不是星数。`0b011` = 1 星 + 2 星。老端 `GetStageIsPerfectClean()` 写的
 * `mask >= StageProgress.threeStar(3)` 实际含义是「**2 星及以上**」，与 FGUI 文案一致。
 * 本文件 A 段把这个口径两侧都钉住（`levelStarCount` 与 `deriveSweetLevel`）。
 *
 * 口径真源：
 *   - 配置：`assets/remoteRef/{guankaReward,interactReward,gameConfig,ad,item,roleProperty,monthCardActPlan,payChannel}.json`
 *   - 老端：`client/assets/script/app/game/{ctrl/hang,model/hang,model/chapter,model/vo/Other}/**`
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/挂机/**`（720×1280）
 *   - 缓存：assetPath(`config/protoCache.json`)
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { FRAME_ART_ROOT, spriteFramePath } from '../assets/script/app/ArtPaths';
import {
    HJ_ART_NAMES,
    HJ_ART_ROOT,
    HJ_COST_ICON_NAME,
    HJ_COST_ICON_PATH,
    HJ_RESOURCE_ICON_ROOT,
    HJ_SHARED_BTN_DARK,
    HJ_SHARED_BTN_GOLD,
    HJ_SHARED_BTN_SWEEP,
    HJ_SHARED_CLOSE,
    HJ_SHARED_PANEL_BG,
    HJ_SHARED_PANEL_TITLE,
    HJ_SHARED_RED_DOT,
    HJ_SHARED_RED_DOT_NUM,
    QUALITY_FRAME_NAMES,
    hjArtPath,
    hjArtRef,
    hjSharedPath,
    qualityFrameLevel,
    qualityFrameName,
    qualityFramePath,
} from '../assets/script/app/hang/HangArt';
import {
    HJ_CFG_SWEEP_FREE_TIMES,
    HJ_DEFAULT_GEAR_INDEX,
    HJ_END_RES_ID,
    HJ_FALLBACK_INCOME_LEVEL,
    HJ_FALLBACK_SWEEP_FREE_TIMES,
    HJ_INSTANCE_TYPE_NORMAL,
    HJ_INTERACT_STATE_DONE,
    HJ_INTERACT_TYPE_AFK_BLDG,
    HJ_IDLE_UNIT_MS,
    HJ_MAX_IDLE_MS,
    HJ_MIN_CHALLENGE_LEVEL,
    HJ_MIN_CLAIM_MS,
    HJ_PASSED_STAR,
    HJ_PERFECT_STAR,
    HJ_STAR_BITS,
    HJ_SWEEP_GEARS,
    HJ_SWEEP_TYPE_CHAPTER,
    adCountBranchOf,
    adLeftOf,
    canClaim,
    cappedElapsedMsOf,
    claimableOf,
    collectInteractTaxRewards,
    contentCenterOffsetY,
    costTextOf,
    deriveMaxChallengeLevel,
    deriveSweetLevel,
    elapsedMsOf,
    formatHms,
    freePageOf,
    gearLabel,
    guankaRowOf,
    idleCappedMs,
    idleElapsedMs,
    idleProgress01,
    idleReachedMax,
    incomeLevelOf,
    levelStarCount,
    mergeRewards,
    monthCardBarVisibleOf,
    nextGearIndex,
    normalizeRewards,
    parseGameConfigRows,
    parseGuankaRow,
    parseGuankaRows,
    parseInteractRows,
    perHourText,
    progressOf,
    reachedMaxOf,
    rewardAt,
    shouldTick,
    sweepCostText,
    sweepFreeTimesOf,
    sweepLevelOf,
    sweepTimesOf,
    sweepUsedOf,
} from '../assets/script/app/hang/HangTable';
import type { IHjGuankaRow, IHjInteractRow, IHjReward, IHjSnapshotView } from '../assets/script/app/hang/HangTable';
import { HJ_TEXTS, hjFormat, hjFormatPercent } from '../assets/script/app/hang/HangTexts';
// ⚠️ 主界面入口（`EntranceLayer`）那两张表是**纯数据 + 纯函数**，Node 里能直接 import。
// 征收**不**在里面（见 F 段最后一条用例）—— 这里 import 是为了从**函数口径**反向钉住它。
import {
    isEntranceUrlRouted,
    resolveEntranceRoute,
    routedEntranceUrls,
} from '../assets/script/app/main/MainEntranceRoute';
import { assetDirNames, assetExists, assetPath } from './helpers/asset-paths';

// ============================================================
// 共用夹具
// ============================================================

/**
 * 读一张 `remoteRef` 表 → 行对象数组。
 *
 * ⚠️ 两形状都要认（见文件头）：`c === 1` 的压缩表按 `k` 展列，业务侧由
 * `RefUtil.compressKeyRefDataFix()` 做同一件事。**别写成只认数组**。
 */
function readRefRows(name: string): Array<Record<string, unknown>> {
    const file = `assets/remoteRef/${name}.json`;
    const payload = existsSync(file)
        ? JSON.parse(readFileSync(file, 'utf8'))
        : (JSON.parse(readFileSync('assets/remoteRef/refSmallAll.json', 'utf8')) as Record<string, unknown>)[name];
    const raw = payload as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][]; c?: number };
    if (Array.isArray(raw)) return raw;
    return raw.v.map((row) => {
        const entry: Record<string, unknown> = {};
        raw.k.forEach((key, index) => { entry[key] = row[index]; });
        return entry;
    });
}

function src(file: string): string {
    return readFileSync(`assets/script/app/hang/${file}`, 'utf8');
}

/** 造一行关卡。 */
function guanka(level: number, instanceType: number = HJ_INSTANCE_TYPE_NORMAL, chapter?: number): IHjGuankaRow {
    return {
        level,
        instanceType,
        chapter: chapter ?? level,
        stage: 1,
        end: 5,
        idleRewards: [],
    };
}

/** 造一条最小快照（只给 `IHjSnapshotView` 要的字段）。 */
function snapshot(patch: Partial<IHjSnapshotView> = {}): IHjSnapshotView {
    return {
        hasUnlimited: false,
        sweepFreeTimes: HJ_FALLBACK_SWEEP_FREE_TIMES,
        sweepEnd: 5,
        now: 0,
        role: null,
        monthCard: null,
        ...patch,
    };
}

/** 一张「所有章节都存在」的查询器。 */
const allChapters = (): boolean => true;

const GUANKA_ROWS_RAW = readRefRows('guankaReward');
const INTERACT_ROWS_RAW = readRefRows('interactReward');
const GUANKA_ROWS = parseGuankaRows(GUANKA_ROWS_RAW);
const INTERACT_ROWS = parseInteractRows(INTERACT_ROWS_RAW);
const CONFIG = parseGameConfigRows(readRefRows('gameConfig'));

// ============================================================
// A. 判定口径（HangTable）
// ============================================================

test('⚠️ `HangTable.ts` 只允许纯 core import —— 保住 Node 单测能力，禁止 cc / framework / feature', () => {
    const table = src('HangTable.ts');
    const importPaths = [...table.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    assert.ok(importPaths.length > 0, 'HangTable 至少应复用 core 的时间/奖励类型');
    for (const path of importPaths) {
        assert.match(path, /^\.\.\/\.\.\/core\//, `HangTable 出现了非 core import：${path}`);
    }
    assert.doesNotMatch(table, /\brequire\(/, 'HangTable 不能使用 require');
    // 兜底：确认读到的是真文件（不然「没匹配上」会假绿）
    assert.ok(table.includes('export function deriveMaxChallengeLevel'));
});

test('常量口径与老端逐条一致', () => {
    assert.equal(HJ_MAX_IDLE_MS, 8 * 60 * 60 * 1000, '老端 `maxIdleTime = 8 * 60 * 60 * 1000`');
    assert.equal(HJ_MIN_CLAIM_MS, 60 * 60 * 1000, '老端 `onClickReceive` 的 `diffTime < 3600000`');
    assert.deepEqual([...HJ_SWEEP_GEARS], [1, 5, 10, 20, 50], '老端 `SWEEP_GEARS` 写死');
    assert.equal(HJ_DEFAULT_GEAR_INDEX, 0);
    assert.equal(HJ_CFG_SWEEP_FREE_TIMES, 'sweepFreeTimes');
    assert.equal(HJ_FALLBACK_SWEEP_FREE_TIMES, 3);
    assert.equal(HJ_INTERACT_TYPE_AFK_BLDG, 3, '老端 `ModelHang.AFK_BLDG_TYPE`');
    assert.equal(HJ_INTERACT_STATE_DONE, 1, '老端 `vo.GetState() === 1`');
    assert.equal(HJ_INSTANCE_TYPE_NORMAL, 0, '老端 `InstanceType.Normal`');
    assert.equal(HJ_MIN_CHALLENGE_LEVEL, 1, '老端 `let maxLevel = 1`');
    assert.equal(HJ_FALLBACK_INCOME_LEVEL, 1);
    assert.equal(HJ_SWEEP_TYPE_CHAPTER, 1, '`CmdBattleType.CHAPTER`');
    assert.equal(HJ_STAR_BITS, 3, '星级掩码只有低 3 位');
});

test('`HJ_END_RES_ID = 9` 对应 `roleProperty.json` 的体力行', () => {
    assert.equal(HJ_END_RES_ID, 9);
    // `roleProperty.json` **没有** `end` 列 —— 老端的 `roleProperty.end` 是代码枚举，不是表列
    const props = readRefRows('roleProperty');
    assert.ok(props.length > 0);
    const columns = Object.keys(props[0]!);
    assert.equal(columns.includes('end'), false, `roleProperty.json 不该有 end 列，实际列：${columns.join('/')}`);
    // 表里 `resId = 9` 那行就是体力 —— 图标 / 品质都据此
    const end = props.find((row) => Number(row.resId) === HJ_END_RES_ID);
    assert.ok(end, 'roleProperty 里应有 resId=9 的行');
    assert.equal(end!.name, '体力');
    assert.equal(end!.icon, HJ_COST_ICON_NAME);
    assert.equal(end!.quality, 3);
});

test('⚠️ 星级是**位掩码**：`levelStarCount` 才是星数（老端 `VOBattleChapter.ToLocalStar`）', () => {
    assert.equal(levelStarCount(0), 0);
    assert.equal(levelStarCount(1), 1, '0b001 = 1 星');
    assert.equal(levelStarCount(3), 2, '0b011 = 1 星 + 2 星');
    assert.equal(levelStarCount(7), 3, '0b111 = 满星');
    // 非法输入不抛
    assert.equal(levelStarCount(Number.NaN), 0);
    assert.equal(levelStarCount(-1), 0);
    // 老端实现：`(s&1) + ((s>>1)&1) + ((s>>2)&1)`，只取低 3 位
    for (const mask of [0, 1, 2, 3, 4, 5, 6, 7]) {
        assert.equal(levelStarCount(mask), (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1), `mask=${mask}`);
    }
});

test('⚠️ `HJ_PERFECT_STAR = 3` 是**掩码**门槛 ⇒ 实际语义「2 星及以上」，与 FGUI 文案一致', () => {
    assert.equal(HJ_PERFECT_STAR, 3);
    // 2 星（mask=3）应当「达标」—— 如果谁把它改成「星数 >= 3」，这条立刻红
    assert.ok(3 >= HJ_PERFECT_STAR, 'mask=3（2 星）必须算达标');
    assert.ok(levelStarCount(3) < 3, 'mask=3 的星数只有 2 —— 门槛比的不是星数');
});

test('normalizeRewards：坏条目直接丢（表里 `idleRewards` 允许为空数组）', () => {
    assert.deepEqual(normalizeRewards(null), []);
    assert.deepEqual(normalizeRewards(undefined), []);
    assert.deepEqual(normalizeRewards({}), []);
    assert.deepEqual(normalizeRewards('x'), []);
    assert.deepEqual(normalizeRewards([]), []);
    assert.deepEqual(
        normalizeRewards([
            { resId: 7, number: 16 },
            { resId: 0, number: 1 },        // resId 非法
            { resId: -3, number: 1 },       // resId 非法
            { resId: 8, number: 0 },        // number 非法
            { resId: 8, number: -1 },       // number 非法
            { resId: 8 },                   // number 缺失
            { number: 3 },                  // resId 缺失
            [1, 2],                         // 数组
            null,
            7,
            { resId: '9', number: '2' },    // 数字串认（列存表里可能是字符串）
        ]),
        [{ resId: 7, number: 16 }, { resId: 9, number: 2 }],
    );
    // `pro` 等下发表里的额外字段被丢掉，只留 `{resId, number}`
    assert.deepEqual(normalizeRewards([{ resId: 7, number: 16, pro: 10000 }]), [{ resId: 7, number: 16 }]);
});

test('mergeRewards：同 resId 相加、新 resId 追加到末尾、base 顺序不变（顺序有语义！）', () => {
    const base: IHjReward[] = [{ resId: 7, number: 16 }, { resId: 16014, number: 1 }];
    const extra: IHjReward[] = [{ resId: 16014, number: 4 }, { resId: 10013, number: 2 }];
    assert.deepEqual(mergeRewards(base, extra), [
        { resId: 7, number: 16 },
        { resId: 16014, number: 5 },
        { resId: 10013, number: 2 },
    ]);
    // 不改入参（`_mergeTaxRewards` 的 `map` 拷贝就是为了这个）
    assert.deepEqual(base, [{ resId: 7, number: 16 }, { resId: 16014, number: 1 }]);
    assert.deepEqual(mergeRewards([], extra), extra);
    assert.deepEqual(mergeRewards(base, []), base);
});

test('⚠️ 真表 `guankaReward` lv1：merged 顺序与数值 = 截图上的「16/小时」「1/小时」', () => {
    const lv1 = GUANKA_ROWS.find((row) => row.level === 1);
    assert.ok(lv1, 'guankaReward 应当有 level=1 的行');
    // ⚠️ 原始 6 条里有两条 `resId=10012`（number 2 与 3），**老端不去重**：
    //    `_mergeTaxRewards` 第一句是 `baseRewards.map(...)` —— 原样拷贝，只在合并「互动建筑
    //    加成」时才做同 resId 相加。所以这里必须得到 6 条、第 3/4 条都是 10012。
    //    （曾经误以为会去重成 5 条 —— 去重后的条数分布是 `{0:200, 5:1432}`，但那是 resId 的
    //      **唯一值**个数，不是列表条数，见 C 段那个网格用例。）
    assert.equal(lv1!.idleRewards.length, 6, 'lv1 原始 6 条（含一对重复 resId=10012）');
    const merged = mergeRewards(lv1!.idleRewards, []);
    assert.deepEqual(merged, [
        { resId: 7, number: 16 },
        { resId: 18001, number: 1 },
        { resId: 10012, number: 2 },
        { resId: 10012, number: 3 },
        { resId: 10011, number: 1 },
        { resId: 10013, number: 1 },
    ]);
    // 右侧两个展示位用的是 `merged[0]` / `merged[1]`（顺序有语义）⇒ 截图上的「16/小时」「1/小时」
    assert.equal(perHourText(rewardAt(merged, 0)), '16/小时');
    assert.equal(perHourText(rewardAt(merged, 1)), '1/小时');
    // 反向：把「互动建筑加成」合进来时，第 1 条的银币要涨、且**条数不变**（resId 7 已存在）
    const withTax = mergeRewards(lv1!.idleRewards, collectInteractTaxRewards(INTERACT_ROWS, new Set([2630001])));
    assert.equal(withTax.length, 6, '互动加成只加数值，不新增条目（`resId=7` 本来就有）');
    assert.equal(rewardAt(withTax, 0)!.number, 16 + 5, '产税建筑（type=3）每座 +5 银币/h');
    assert.equal(lv1!.end, 5, 'lv1 快速征收一次扣 5 体力');
});

test('rewardAt / perHourText：越界返回 null 且文案为空串（老端这里会直接崩）', () => {
    const list: IHjReward[] = [{ resId: 7, number: 16 }];
    assert.deepEqual(rewardAt(list, 0), { resId: 7, number: 16 });
    assert.equal(rewardAt(list, 1), null);
    assert.equal(rewardAt([], 0), null);
    assert.equal(perHourText(null), '');
    assert.equal(perHourText({ resId: 7, number: 16 }), '16/小时');
});

test('parseGuankaRow / parseGuankaRows / guankaRowOf', () => {
    assert.equal(parseGuankaRow(null), null);
    assert.equal(parseGuankaRow([]), null);
    assert.equal(parseGuankaRow({ level: 0 }), null, 'level 必须为正整数');
    assert.equal(parseGuankaRow({ level: -1 }), null);
    assert.deepEqual(parseGuankaRow({ level: 3 }), {
        level: 3, instanceType: 0, chapter: 0, stage: 0, end: 0, idleRewards: [],
    });
    assert.deepEqual(parseGuankaRow({ level: '7', instanceType: '0', chapter: '2', stage: '3', end: '5' }), {
        level: 7, instanceType: 0, chapter: 2, stage: 3, end: 5, idleRewards: [],
    });
    assert.deepEqual(parseGuankaRows([{ level: 1 }, null, { level: 2 }]).map((r) => r.level), [1, 2]);
    assert.deepEqual(parseGuankaRows('nope'), []);
    // 真表
    assert.equal(GUANKA_ROWS.length, 1632, 'guankaReward 1632 行（压缩表 v 的长度）');
    assert.deepEqual(
        guankaRowOf(GUANKA_ROWS, 2)!.idleRewards.map((r) => r.number),
        [17, 1, 2, 3, 1, 1],
        '第 2 关的产出（银币 17/h）',
    );
    assert.equal(guankaRowOf(GUANKA_ROWS, 99999), null);
});

test('parseInteractRows / collectInteractTaxRewards：只算 `type === 3` 且 `state === 1`', () => {
    const rows: IHjInteractRow[] = [
        { id: 100, type: HJ_INTERACT_TYPE_AFK_BLDG, rewards: [{ resId: 7, number: 5 }] },
        { id: 200, type: 1, rewards: [{ resId: 7, number: 100 }] },       // 非产税建筑
        { id: 300, type: HJ_INTERACT_TYPE_AFK_BLDG, rewards: [{ resId: 7, number: 2 }, { resId: 9, number: 3 }] },
    ];
    assert.deepEqual(collectInteractTaxRewards(rows, new Set([100])), [{ resId: 7, number: 5 }]);
    assert.deepEqual(collectInteractTaxRewards(rows, new Set([100, 200])), [{ resId: 7, number: 5 }], 'type=1 不算');
    assert.deepEqual(collectInteractTaxRewards(rows, new Set([100, 300])), [
        { resId: 7, number: 7 },
        { resId: 9, number: 3 },
    ], '同 resId 汇总、新 resId 追加');
    assert.deepEqual(collectInteractTaxRewards(rows, new Set()), [], '一个都没互动 ⇒ 空');
    // 真表
    assert.equal(INTERACT_ROWS.length, 199);
    const tax = INTERACT_ROWS.filter((r) => r.type === HJ_INTERACT_TYPE_AFK_BLDG);
    assert.equal(tax.length, 9, 'type=3 只有 9 行（battlelevel 26/46/66/… 每 20 关一个）');
    assert.deepEqual(tax.map((r) => r.id), [2630001, 4630001, 6630001, 8630001, 10630001, 12630001, 14630001, 16630001, 18630001]);
    for (const row of tax) assert.deepEqual(row.rewards, [{ resId: 7, number: 5 }], '每个产税建筑都是 +5 银币/h');
    // 全互动 ⇒ 9 × 5 = 45，而不是 45 条独立条目
    assert.deepEqual(collectInteractTaxRewards(INTERACT_ROWS, new Set(tax.map((r) => r.id))), [{ resId: 7, number: 45 }]);
});

test('parseGameConfigRows / sweepFreeTimesOf：读不到退 3（老端同值）', () => {
    const map = parseGameConfigRows([{ key: 'a', value: 1 }, { key: ' b ', value: '2' }, { value: 3 }, null, 'x']);
    assert.equal(map.size, 2);
    assert.equal(map.get('a'), 1);
    assert.equal(map.get('b'), '2');
    assert.equal(sweepFreeTimesOf(map), HJ_FALLBACK_SWEEP_FREE_TIMES, 'map 里没有这一项 ⇒ 退 3');
    assert.equal(sweepFreeTimesOf(parseGameConfigRows([])), HJ_FALLBACK_SWEEP_FREE_TIMES);
    assert.equal(sweepFreeTimesOf(parseGameConfigRows([{ key: HJ_CFG_SWEEP_FREE_TIMES, value: 5 }])), 5);
    assert.equal(sweepFreeTimesOf(parseGameConfigRows([{ key: HJ_CFG_SWEEP_FREE_TIMES, value: '5' }])), 5, '数字串认');
    assert.equal(sweepFreeTimesOf(parseGameConfigRows([{ key: HJ_CFG_SWEEP_FREE_TIMES, value: 0 }])), HJ_FALLBACK_SWEEP_FREE_TIMES, '0 视为无效');
    assert.equal(sweepFreeTimesOf(parseGameConfigRows([{ key: HJ_CFG_SWEEP_FREE_TIMES, value: 2.7 }])), 2, '取整');
    // 真表
    assert.equal(sweepFreeTimesOf(CONFIG), 3, 'gameConfig.sweepFreeTimes = 3');
    assert.equal(HJ_CFG_SWEEP_FREE_TIMES, 'sweepFreeTimes', 'key 名就是老端 `GetGameConfigValueByKey` 传的那个');
});

test('时长口径：idleElapsedMs / idleCappedMs / idleProgress01 / idleReachedMax / canClaim / shouldTick', () => {
    assert.equal(idleElapsedMs(1000, 5000), 4000);
    assert.equal(idleElapsedMs(5000, 1000), 0, '负数归零');
    assert.equal(idleElapsedMs(Number.NaN, 1000), 1000, 'NaN 起点按 0');
    assert.equal(idleElapsedMs(1000, Number.NaN), 0);

    assert.equal(idleCappedMs(-1), 0);
    assert.equal(idleCappedMs(HJ_MAX_IDLE_MS + 1), HJ_MAX_IDLE_MS, '封顶 8h');
    assert.equal(idleProgress01(0), 0);
    assert.equal(idleProgress01(HJ_MAX_IDLE_MS), 1);
    assert.equal(idleProgress01(HJ_MAX_IDLE_MS * 2), 1, '封顶后不越界');

    // 🔴 2026-12-15：读条单位 = **一小时**（满格 = 攒够一小时、可领取），不是「当天最长的 8 小时」。
    //    实机截图里挂 1 分 06 秒条就走了 2/3 —— 那是 prefab `_totalLength` 填成像素宽 289 的锅
    //    （FILLED 模式 `fillRange = _totalLength × progress`，`1/289` 的进度 = 满格 ≈ 1 分 40 秒）。
    assert.equal(HJ_IDLE_UNIT_MS, 60 * 60 * 1000, '单位就是一小时');
    assert.equal(idleProgress01(HJ_IDLE_UNIT_MS / 2), 0.5, '半小时 = 半条');
    assert.equal(idleProgress01(HJ_IDLE_UNIT_MS - 1), 1 - 1 / HJ_IDLE_UNIT_MS, '一小时前最后一毫秒几乎满格');
    assert.equal(idleProgress01(HJ_IDLE_UNIT_MS), 1, '满一小时整条 = 可领取');
    assert.equal(idleProgress01(2 * HJ_IDLE_UNIT_MS), 1, '满一小时之后保持满格，不清零');
    assert.equal(idleProgress01(HJ_MAX_IDLE_MS), 1, '8h 也是满格（再叠 MAX 角标）');

    assert.equal(idleReachedMax(HJ_MAX_IDLE_MS - 1), false);
    assert.equal(idleReachedMax(HJ_MAX_IDLE_MS), true, '等于即到顶');
    const tenHours = 10 * 60 * 60 * 1000;
    assert.equal(idleCappedMs(tenHours + 1, tenHours), tenHours, '自定义上限生效');
    assert.equal(idleProgress01(2 * 60 * 60 * 1000, tenHours), 1);
    assert.equal(idleReachedMax(tenHours - 1, tenHours), false);
    assert.equal(idleReachedMax(tenHours, tenHours), true);
    assert.equal(idleCappedMs(HJ_MAX_IDLE_MS + 1, Number.NaN), HJ_MAX_IDLE_MS, '非法上限退回 8h');
    assert.equal(shouldTick(HJ_MAX_IDLE_MS), false, '到顶就停表（老端 `timer.stop()`）');
    assert.equal(shouldTick(HJ_MAX_IDLE_MS - 1), true);

    assert.equal(canClaim(HJ_MIN_CLAIM_MS - 1), false);
    assert.equal(canClaim(HJ_MIN_CLAIM_MS), true);
});

test('⚠️ formatHms 是 `08:00:00` 形态，**不是**战令那个带「N天」前缀的（别复用）', () => {
    assert.equal(formatHms(0), '00:00:00');
    assert.equal(formatHms(1000), '00:00:01');
    assert.equal(formatHms(60_000), '00:01:00');
    assert.equal(formatHms(3_600_000), '01:00:00');
    assert.equal(formatHms(27 * 60_000 + 6_000), '00:27:06');
    assert.equal(formatHms(HJ_MAX_IDLE_MS), '08:00:00', '封顶恰好 8h 整');
    assert.equal(formatHms(-1), '00:00:00');
    // ⚠️ 老端 `timeMillisecond2HMSStr` = `timeSec2HMSStr(Math.ceil(time * 0.001))` —— 是**进位**
    assert.equal(formatHms(1999), '00:00:02', '进位到 2 秒，不是截断成 1 秒');
    assert.equal(formatHms(3_599_999), '01:00:00', '差 1ms 也进位到整点');
    // ⚠️ **封顶不在这里** —— 老端是在 `refreshTime()` 里先钳到 `maxIdleTime` 再格式化。
    //    直接喂超量值会如实列出 >8h（这不是 bug，是「本函数不管封顶」的证明）；
    //    要走封顶必须先过 `idleCappedMs` / `cappedElapsedMsOf`。
    assert.equal(formatHms(HJ_MAX_IDLE_MS + 60_000), '08:01:00', '本函数不封顶');
    assert.equal(formatHms(idleCappedMs(HJ_MAX_IDLE_MS + 60_000)), '08:00:00', '封顶后恰好 8h');
    // 快照口径也要封顶（⚠️ 起点 <= 0 是「服务端还没推 / 离线」⇒ 归 0，不是从 1970 年算）
    const hung24h = snapshot({ now: 1_000 + HJ_MAX_IDLE_MS * 3, role: { lastIdleRewardTimeMs: 1_000, sweepTimes: 0 } });
    assert.equal(cappedElapsedMsOf(hung24h), HJ_MAX_IDLE_MS, '挂了 24h 也只算 8h');
    assert.equal(formatHms(cappedElapsedMsOf(hung24h)), '08:00:00', '快照口径封顶');
    assert.equal(formatHms(cappedElapsedMsOf(snapshot({ now: 99_999, role: { lastIdleRewardTimeMs: 0, sweepTimes: 0 } }))), '00:00:00', '起点 0 = 离线 ⇒ 归 0');
    assert.equal(formatHms(27 * 3_600_000), '27:00:00', '不带「N天」前缀（与战令那个刻意不同）');
});

test('倍率口径：档位 1/5/10/20/50，**不再受月卡限制**；`nextGearIndex` 环绕；角标 / 花费文案', () => {
    // 2026-11-11 变更：协议 `CmdCityChapterSweepReqMsg` 新增 `optional uint32 times = 3`
    // ⇒ 倍率对所有玩家开放，档位只由 `gearIndex` 决定（老端「无月卡恒 1 倍」作废）。
    assert.equal(sweepTimesOf(0), 1);
    assert.equal(sweepTimesOf(1), 5);
    assert.equal(sweepTimesOf(2), 10);
    assert.equal(sweepTimesOf(3), 20);
    assert.equal(sweepTimesOf(4), 50);
    assert.equal(sweepTimesOf(9), 1, '越界退默认档');
    assert.equal(sweepTimesOf(-1), 1, '负数退默认档');
    assert.equal(sweepTimesOf(1.5), 1, '非整数退默认档');
    assert.equal(sweepTimesOf(), 1, '缺省档 = 1 倍');

    assert.deepEqual([0, 1, 2, 3, 4].map(nextGearIndex), [1, 2, 3, 4, 0], '1→5→10→20→50→1');
    assert.equal(nextGearIndex(99), HJ_DEFAULT_GEAR_INDEX, '非法下标 → 默认档（0）');

    assert.equal(gearLabel(1), 'x1');
    assert.equal(gearLabel(50), 'x50');

    // ⚠️ 服务端按 `end × times` 扣体力（`BattleSweepHandler` 第 3 步）
    assert.equal(sweepCostText(5, 1), 'x5');
    assert.equal(sweepCostText(5, 10), 'x50');
    assert.equal(sweepCostText(0, 5), 'x0', '`end` 查不到就是 0（不是 5）');
    assert.equal(sweepCostText(5, 0), 'x5', 'times 非法按 1');
});

test('★ `contentCenterOffsetY`：内容块的竖直中心（用于把整块移到屏幕中心）', () => {
    // 老端：`LayerHangUI.init()` 第一行 `com.toFullCenterParent(container)` + FGUI 组 n78 的
    // `relation center-center,middle-middle` ⇒ 内容块**恒居中于屏幕**。
    // 新端只搬了静态坐标 ⇒ 偏下，运行时用这个函数求补偿量（取负 = 上移量）。
    assert.equal(contentCenterOffsetY([]), 0, '空集合不补偿（别返回 −Infinity/NaN）');
    assert.equal(contentCenterOffsetY([{ bottom: -50, top: 50 }]), 0, '单块已居中 ⇒ 0');
    // 单块居中偏移：中心就是 (top+bottom)/2
    assert.equal(contentCenterOffsetY([{ bottom: -10, top: 90 }]), 40);
    // 多块取并集（对应 FGUI 组的 AABB：顶取最大值、底取最小值）
    assert.equal(contentCenterOffsetY([
        { bottom: -655, top: -514 },   // 月卡条
        { bottom: -504, top: 399 },    // 弹窗底板
    ]), -128);
    // 顺序无关（AABB 是集合运算）
    assert.equal(contentCenterOffsetY([
        { bottom: -504, top: 399 },
        { bottom: -655, top: -514 },
    ]), -128);
    // 月卡条隐藏 ⇒ 只剩底板 ⇒ 偏移变成 −52.5（居中量随显隐变，写死常数会错）
    assert.equal(contentCenterOffsetY([{ bottom: -504, top: 399 }]), -52.5);
});

test('⚠️ deriveMaxChallengeLevel：上界 = **普通关总数**，空表返回 **0**（别钳到 1）', () => {
    const rows = [guanka(1), guanka(2), guanka(3), { ...guanka(4, 9) }];
    assert.equal(deriveMaxChallengeLevel(rows, () => false), 1, '一关没过 ⇒ 1');
    assert.equal(deriveMaxChallengeLevel(rows, (lv) => lv <= 1), 2);
    assert.equal(deriveMaxChallengeLevel(rows, (lv) => lv <= 2), 3);
    assert.equal(deriveMaxChallengeLevel(rows, () => true), 3, 'clamp 到普通关数（3），不是 4');
    assert.equal(deriveMaxChallengeLevel([], () => true), 0, '空表 0 —— 与 FirstRechargeAutoOpen 同口径');
    // 断档：第 2 关没过就停，后面的第 3 关过了也不算
    assert.equal(deriveMaxChallengeLevel(rows, (lv) => lv === 1 || lv === 3), 2);
    // 非普通关（instanceType 9）被过滤掉，不进 clamp 的分母
    assert.equal(deriveMaxChallengeLevel([{ ...guanka(1, 9) }], () => true), 0);
});

test('⚠️ deriveSweetLevel：比的是**掩码**（>= 3 ⇔ 2 星），且 `hasChapter` 为假时 **break**', () => {
    const rows = [guanka(1), guanka(2), guanka(3), guanka(4)];
    // 掩码语义：3（2 星）算达标
    assert.equal(deriveSweetLevel(rows, (lv) => (lv === 2 ? 3 : 0), allChapters), 2, 'mask=3（2 星）必须算达标');
    assert.equal(deriveSweetLevel(rows, (lv) => (lv === 1 ? 2 : 0), allChapters), null, 'mask=2（只有 1 星）不算');
    assert.equal(deriveSweetLevel(rows, (lv) => (lv === 1 ? 1 : 0), allChapters), null, 'mask=1 不算');
    assert.equal(deriveSweetLevel(rows, (lv) => (lv === 3 ? 7 : 0), allChapters), 3, '满星算');
    // 取「最后一个」达标的
    assert.equal(deriveSweetLevel(rows, () => 7, allChapters), 4);
    assert.equal(deriveSweetLevel([], () => 7, allChapters), null);

    // ⚠️ 老端 `VOBattleChapterBag.Get(ref.chapter) == null` ⇒ break（整段停止扫描）
    const missingAt3 = (chapter: number): boolean => chapter < 3;
    assert.equal(
        deriveSweetLevel(rows, () => 7, missingAt3),
        2,
        '第 3 章没数据 ⇒ 第 4 章也不再看（break 而不是 continue）',
    );
    // 若写成 continue，这条会变 4 —— 正是这条断言在守
    assert.notEqual(deriveSweetLevel(rows, () => 7, () => true), 2);
});

test('incomeLevelOf / sweepLevelOf：收益与消耗可以不是同一关，**只有展示那侧兜底**', () => {
    // 展示侧（`incomeLevelOf`）：有意偏差 —— 老端查 `level = 0` 得空、界面全空；
    // Demo3.8 退到第 1 关，让离线预览 / 新号看得见「产出奖励」区。**纯展示，不参与请求。**
    assert.equal(incomeLevelOf(1), 1, '一关没过时老端查 level=0（表里没有）⇒ Demo3.8 退到第 1 关');
    assert.equal(incomeLevelOf(2), 1);
    assert.equal(incomeLevelOf(3), 2);
    assert.equal(incomeLevelOf(0), 1);
    assert.equal(incomeLevelOf(-5), 1);
    assert.equal(incomeLevelOf(Number.NaN), 1);

    // 请求侧（`sweepLevelOf`）：**与老端一致，不兜底** —— 没满星关 ⇒ 0
    //   （老端 `ref == null` ⇒ 不写花费文案 + `onClickLevy` 第一句 return，一个请求都不发）
    assert.equal(sweepLevelOf(7), 7, '有满星关 ⇒ 用 `GetSweetLevel()`');
    assert.equal(sweepLevelOf(null), 0, '没满星关 ⇒ 0（**不许**退到第 1 关，否则新号会发老端从不发的请求）');
    assert.equal(sweepLevelOf(0), 0);
    assert.equal(sweepLevelOf(-1), 0);
    assert.equal(sweepLevelOf(Number.NaN), 0);
    // 反向：签名只有一个参数（多一个 `maxChallengeLevel` 就是又埋了兜底）
    assert.match(src('HangTable.ts'), /export function sweepLevelOf\(sweetLevel: number \| null\): number \{/);
    assert.equal(/export function sweepLevelOf\([^)]*maxChallengeLevel/.test(src('HangTable.ts')), false);
});

test('快照查询：起点为 0（离线）时进度归 0，**不是**从 1970 年算起', () => {
    const now = 1_700_000_000_000;
    const offline = snapshot({ now });
    assert.equal(elapsedMsOf(offline), now, '裸 `elapsedMsOf` 会算出巨大值 —— 所以页面不许直接用它');
    assert.equal(cappedElapsedMsOf(offline), 0, '起点 0 ⇒ 归 0');
    assert.equal(progressOf(offline), 0);
    assert.equal(reachedMaxOf(offline), false);
    assert.equal(claimableOf(offline), false);

    const half = snapshot({ now, role: { lastIdleRewardTimeMs: now - HJ_IDLE_UNIT_MS / 2, sweepTimes: 0 } });
    assert.equal(cappedElapsedMsOf(half), HJ_IDLE_UNIT_MS / 2);
    // 读条单位是一小时（2026-12-15）：半小时 = 半条
    assert.equal(progressOf(half), 0.5);
    assert.equal(reachedMaxOf(half), false);
    assert.equal(claimableOf(half), false, '不满一小时不能领');
    assert.equal(progressOf(snapshot({ now, role: { lastIdleRewardTimeMs: now - HJ_MAX_IDLE_MS / 2, sweepTimes: 0 } })), 1,
        '满 1 小时之后条保持满格（4h 也是满条，只是还不能到顶）');

    const full = snapshot({ now, role: { lastIdleRewardTimeMs: now - HJ_MAX_IDLE_MS * 3, sweepTimes: 0 } });
    assert.equal(cappedElapsedMsOf(full), HJ_MAX_IDLE_MS, '封顶');
    assert.equal(progressOf(full), 1);
    assert.equal(reachedMaxOf(full), true);
});

test('快照查询：花费文案 = `sweepEnd × 档位倍率`（倍率跟档位，不跟月卡）', () => {
    const s = snapshot({ sweepEnd: 5 });
    assert.equal(sweepTimesOf(), 1);
    assert.equal(sweepTimesOf(4), 50, '满档 50 倍');
    assert.equal(costTextOf(s), 'x5');
    assert.equal(costTextOf(s, 4), 'x250', '满档 50 倍 ⇒ 5×50');
    assert.equal(costTextOf(s, 2), 'x50', '10 倍 ⇒ 5×10');
    assert.equal(costTextOf(snapshot({ sweepEnd: 0 }), 4), 'x0', '`end` 查不到就是 0');
});

test('⚠️ `freePageOf`：语义反直觉 —— **「免费=是」(1) 才是「还有免费次数」**', () => {
    // 老端 `btn.setSelectedIndex("免费", sweepTimes >= sweepFreeTimes ? 0 : 1)`
    assert.equal(freePageOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 0 } })), 1);
    assert.equal(freePageOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 2 } })), 1);
    assert.equal(freePageOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 3 } })), 0, '用完了 ⇒ 0（显示看视频图标）');
    assert.equal(freePageOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 99 } })), 0);
    assert.equal(freePageOf(snapshot({ sweepFreeTimes: 3 })), 1, '`sweepTimes` 读不到按 0 ⇒ 还有免费次数');
    assert.equal(freePageOf(snapshot({ hasUnlimited: true, role: { lastIdleRewardTimeMs: 1, sweepTimes: 99 } })), 1, '有月卡恒「是」');
});

test('`adCountBranchOf` / `adLeftOf` / `sweepUsedOf`：三个互斥分支', () => {
    assert.equal(adCountBranchOf(snapshot()), 'left');
    assert.equal(adCountBranchOf(snapshot({ hasUnlimited: true })), 'unlimited', '有月卡优先');
    assert.equal(
        adCountBranchOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 3 } })),
        'watch',
    );
    assert.equal(adLeftOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 1 } })), 2);
    assert.equal(adLeftOf(snapshot({ sweepFreeTimes: 3, role: { lastIdleRewardTimeMs: 1, sweepTimes: 99 } })), 0, '不为负');
    assert.equal(sweepUsedOf(snapshot()), 0);
    assert.equal(monthCardBarVisibleOf(snapshot()), true, '无月卡 ⇒ 显示销售条');
    assert.equal(monthCardBarVisibleOf(snapshot({ hasUnlimited: true })), false);
});

test('⚠️ 真表：列表条数**恒为 6**（两条同 resId），虚拟列表不再有 6 格上限', () => {
    // 两种口径都要看，别混：
    //   ① **列表条数** = `mergeRewards(idleRewards, [])` 的长度（老端 `list.update(result)` 用这个）
    //      ⇒ 直方图 `{0: 200, 6: 1432}`，**永远是 6**（`idleRewards` 里本来就有一对重复 resId）
    //   ② **唯一 resId 个数** ⇒ `{0: 200, 5: 1432}`
    // 现在奖励区是 VirtualScrollView（4 列、可滚动），条数超过 8 也只是滚动，不再静默丢格。
    const listSizes = new Map<number, number>();
    const uniqueSizes = new Map<number, number>();
    for (const row of GUANKA_ROWS) {
        const rows = mergeRewards(row.idleRewards, []);
        listSizes.set(rows.length, (listSizes.get(rows.length) ?? 0) + 1);
        const unique = new Set(rows.map((r) => r.resId)).size;
        uniqueSizes.set(unique, (uniqueSizes.get(unique) ?? 0) + 1);
    }
    assert.deepEqual([...listSizes].sort((a, b) => a[0] - b[0]), [[0, 200], [6, 1432]], `列表条数分布 ${JSON.stringify([...listSizes])}`);
    assert.deepEqual([...uniqueSizes].sort((a, b) => a[0] - b[0]), [[0, 200], [5, 1432]], `唯一 resId 分布 ${JSON.stringify([...uniqueSizes])}`);
    assert.equal(listSizes.get(0), 200, '200 行是空数组（= 普通关总数）');
    // 虚拟列表没有「只有 6 格」的上限：条数多了在网格内滚动，不再静默丢弃第 7 条
    assert.equal(listSizes.get(6), 1432, '当前真表所有非空关卡都是 6 条');
});

test('真表：普通关 200 关（level 1..200 连续），非普通关也在同表里', () => {
    const normal = GUANKA_ROWS.filter((row) => row.instanceType === HJ_INSTANCE_TYPE_NORMAL);
    assert.equal(normal.length, 200);
    assert.equal(normal[0]!.level, 1);
    assert.equal(normal[normal.length - 1]!.level, 200);
    for (let i = 1; i < normal.length; i++) {
        assert.ok(normal[i]!.level > normal[i - 1]!.level, '普通关 level 必须严格递增（`derive*` 依赖顺序）');
    }
    const types = [...new Set(GUANKA_ROWS.map((row) => row.instanceType))].sort((a, b) => a - b);
    assert.deepEqual(types, [0, 1, 2, 3, 4, 9, 10], '`instanceType` 取值集合（`0` 才是普通关）');
});

test('真表：`ad` 表 `type=11` 就是扫荡，`limit=5`；`monthCardActPlan` plan1 的真实金额是 ￥30', () => {
    const ad = readRefRows('ad');
    assert.equal(ad.length, 15);
    const sweep = ad.filter((row) => Number(row.type) === 11);
    assert.equal(sweep.length, 1, '`type=11` 只有一行');
    assert.equal(sweep[0]!.key, 'sweep', '`AdType.sweep` 与表里 key 对得上');
    assert.equal(sweep[0]!.limit, 5);

    const plans = readRefRows('monthCardActPlan');
    assert.equal(plans.length, 2);
    const welfare = plans.find((row) =>
        Array.isArray(row.privilege) && row.privilege.some((p) => Number((p as Record<string, unknown>).type) === 4),
    );
    assert.ok(welfare, 'plan1「福利月卡」的 `privilege` 里应有 `type: 4`（无限次快速扫荡）');
    assert.equal(welfare!.plan, 1);
    assert.equal(welfare!.desc, '福利月卡');
    assert.equal(welfare!.type, 1);
    // ⚠️ `monthCardActPlan.rmb` 是 `payChannel.id`，不是钱数
    assert.equal(welfare!.rmb, 9);
    const pay = readRefRows('payChannel').find((row) => Number(row.id) === 9);
    assert.ok(pay, 'payChannel id=9 应当存在');
    assert.equal(pay!.rmb, 30, '真实金额 —— 截图上的 ￥30');
    assert.equal(pay!.name, '福利月卡');
    // 反向：plan2「超值月卡」也有征收相关特权（type 8/9），但**老端征收界面不用它**
    const valuable = plans.find((row) => Number(row.plan) === 2)!;
    const types = (valuable.privilege as Array<Record<string, unknown>>).map((p) => Number(p.type));
    assert.deepEqual(types, [6, 5, 8, 9], 'plan2 的特权（8=征收收益+30% / 9=税收上限+50%）—— 老端 LayerHang 没读');
});

// ============================================================
// B. 资源口径（HangArt）
// ============================================================

const HJ_ART_DIR = assetPath('image/hang');

/**
 * 读一张图的 **spriteFrame** subMeta（`uuid/width/height/border*`）。
 *
 * ⚠️ `dir` 是**相对工程根**的目录（assetPath(`image/hang`)），不是相对 `resources`。
 * ⚠️ 返回的 `uuid` 是 `subMetas.f9941.uuid`（**带 `@f9941`**），不是顶层 `meta.uuid` ——
 *    prefab 的 `cc.Sprite._spriteFrame.__uuid__` 存的也是带 `@f9941` 的那个（规则 64）。
 *    拿顶层 uuid 去比会「看起来差一点点」然后被当成抄错。
 */
function spriteMeta(dir: string, name: string): {
    uuid: string;
    width: number;
    height: number;
    border: number[];
    trimType: string;
} {
    const metaPath = `${dir}/${name}.png.meta`;
    assert.ok(existsSync(metaPath), `缺 .meta：${metaPath}`);
    const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
        uuid: string;
        subMetas: Record<string, {
            uuid: string;
            userData: {
                width: number;
                height: number;
                borderLeft: number;
                borderTop: number;
                borderRight: number;
                borderBottom: number;
                trimType: string;
            };
        }>;
    };
    const sub = meta.subMetas.f9941!;
    assert.equal(sub.uuid, `${meta.uuid}@f9941`, '`subMetas.f9941.uuid` 必须是顶层 uuid + `@f9941`');
    const userData = sub.userData;
    return {
        uuid: sub.uuid,
        width: userData.width,
        height: userData.height,
        border: [userData.borderLeft, userData.borderTop, userData.borderRight, userData.borderBottom],
        trimType: userData.trimType,
    };
}

test('`HJ_ART_NAMES` 只保留仍被 prefab 引用的 3 张旧图（其余 FGUI 切图已删除）', () => {
    // 蓝湖稿把弹窗整套切图（`hj_ui_*`）按设计尺寸烘进 `Hang.prefab`，运行时不再按名加载；
    // 旧 FGUI 的头部底图 / 进度条 / 月卡条 / 奖励区 / 入口图已随改版下线。
    assert.deepEqual(Object.keys(HJ_ART_NAMES).sort(), ['ad', 'gearIcon', 'tagMax']);
    for (const name of Object.values(HJ_ART_NAMES)) {
        assert.ok(existsSync(`${HJ_ART_DIR}/${name}.png`), `缺图：${HJ_ART_DIR}/${name}.png`);
        assert.equal(spriteMeta(HJ_ART_DIR, name).trimType, 'auto', `${name} 应当是 trimType:auto`);
    }
    assert.equal(HJ_ART_ROOT, 'image/hang');
});

test('`image/hang` 目录只留蓝湖稿切图 + 3 张旧图（旧 FGUI 切图删掉后不许回流）', () => {
    // 判据是**目录实况**，不是某张表：谁把旧图重新拷回来、或偷偷塞进别的切图都会红。
    const uiArt = [
        'hj_ui_hero', 'hj_ui_progress_track',
        'hj_ui_progress_fill', 'hj_ui_reward_panel', 'hj_ui_divider', 'hj_ui_chip',
        'hj_ui_month_panel', 'hj_ui_month_card',
        'hj_ui_rope',
    ];
    const expected = [...uiArt, 'hj_ad', 'hj_gear_icon', 'hj_tag_max'].sort();
    const onDisk = readdirSync(HJ_ART_DIR)
        .filter((fileName) => fileName.endsWith('.png'))
        .map((fileName) => fileName.replace(/\.png$/, ''));
    assert.deepEqual(onDisk.sort(), expected);
});

test('跨模块复用的 8 张全部落盘（不另存第二份，md5 同源）', () => {
    const shared: ReadonlyArray<readonly [{ root: string; name: string }, string]> = [
        [HJ_SHARED_PANEL_BG, '弹窗底板（公共九宫 bg）'],
        [HJ_SHARED_PANEL_TITLE, '弹窗标题木牌（公共 title）'],
        [HJ_SHARED_BTN_SWEEP, '快速征收底图（公共九宫按钮 btn_secondary_green）'],
        [HJ_SHARED_BTN_GOLD, '领取按钮底图（公共九宫按钮 btn_primary_yellow）'],
        [HJ_SHARED_BTN_DARK, '领取按钮底图（颜色=0 蓝，本轮备用）'],
        [HJ_SHARED_CLOSE, '弹窗关闭键（公共红色圆 X btn_close_red）'],
        [HJ_SHARED_RED_DOT, '普通红点'],
        [HJ_SHARED_RED_DOT_NUM, '数字红点'],
    ];
    for (const [ref, why] of shared) {
        assert.ok(
            existsSync(assetPath(`${ref.root}/${ref.name}.png`)),
            `缺复用图：${ref.root}/${ref.name}（${why}）`,
        );
    }
    // 公共三色按钮为极简九宫母图：24/20/40/44 四边 border 必须保持
    assert.deepEqual(spriteMeta(assetPath('image/common'), 'ui/button/btn_secondary_green').border, [40, 24, 44, 20]);
    assert.deepEqual(spriteMeta(assetPath('image/common'), 'ui/button/btn_primary_yellow').border, [40, 24, 44, 20]);
    // 新公共面板母图：`bg` 九宫 48/73/49/49、`frame_tan` 九宫 18/16/18/18
    assert.deepEqual(spriteMeta(assetPath('image/common'), 'ui/panel/bg').border, [48, 73, 49, 49]);
    assert.deepEqual(spriteMeta(assetPath('image/common'), 'ui/panel/frame_tan').border, [18, 16, 18, 18]);
});

test('品质框：7 档颜色映射，**预加载集合与七日 / 礼包 / 活动 / 首充 / 战令同源**（跨 5 个模块的约定）', () => {
    assert.equal(FRAME_ART_ROOT, 'image/frame');
    assert.deepEqual([...QUALITY_FRAME_NAMES], [
        'common_img_pzk_01', 'common_img_pzk_02', 'common_img_pzk_03', 'common_img_pzk_04',
        'common_img_pzk_05', 'common_img_pzk_06', 'common_img_pzk_07',
    ]);
    for (const name of QUALITY_FRAME_NAMES) {
        // ⚠️ `FRAME_ART_ROOT` 是相对 `resources` 的（`image/frame`），落盘检查要补 `assets/resources/`
        assert.ok(existsSync(assetPath(`${FRAME_ART_ROOT}/${name}.png`)), `缺品质框：${name}`);
    }
    assert.equal(qualityFrameLevel(1), 1);
    assert.equal(qualityFrameLevel(3), 3);
    assert.equal(qualityFrameLevel(4), 4);
    assert.equal(qualityFrameLevel(6), 6);
    assert.equal(qualityFrameName(3), 'common_img_pzk_04');
    // ⚠️ 征收的 5 条产出：前 4 条品质 3（蓝框 04）、第 5 条品质 1（灰白框 05）⇒ 设计图上「4 蓝 + 1 灰」
    assert.equal(qualityFrameLevel(3), 3);
    assert.equal(qualityFrameLevel(1), 1);
    assert.equal(qualityFramePath(1), 'image/frame/common_img_pzk_05/spriteFrame');
});

test('⚠️ 体力图标（`roleProperty.resId = 9` 的 `图标_体力`）必须落盘 —— 整条链上没有第二处守卫', () => {
    assert.equal(HJ_RESOURCE_ICON_ROOT, 'icons/resource');
    assert.equal(HJ_COST_ICON_NAME, '图标_体力');
    assert.equal(HJ_COST_ICON_PATH, 'icons/resource/图标_体力/spriteFrame');
    assert.ok(existsSync(assetPath(`${HJ_RESOURCE_ICON_ROOT}/${HJ_COST_ICON_NAME}.png`)), '漏了不报错、按钮上永远留一块白');
});

test('所有装配路径都必须带 `/spriteFrame`（漏了只是静默留白 + 一条 warn）', () => {
    for (const key of Object.keys(HJ_ART_NAMES) as Array<keyof typeof HJ_ART_NAMES>) {
        const path = hjArtPath(key);
        assert.ok(path.endsWith('/spriteFrame'), `${key} 的路径少了 /spriteFrame：${path}`);
        assert.ok(path.startsWith(`${HJ_ART_ROOT}/`));
        assert.deepEqual(hjArtRef(key), { root: HJ_ART_ROOT, name: HJ_ART_NAMES[key] });
    }
    for (const ref of [HJ_SHARED_PANEL_BG, HJ_SHARED_BTN_SWEEP, HJ_SHARED_CLOSE, HJ_SHARED_RED_DOT]) {
        assert.ok(hjSharedPath(ref).endsWith('/spriteFrame'));
        assert.equal(hjSharedPath(ref), spriteFramePath(ref.root, ref.name));
    }
});

// ============================================================
// C. prefab 结构 + 几何
// ============================================================

const PREFAB_PATH = assetPath('ui/Hang/Hang.prefab');
/** 全工程统一奖励格（品质框 + 图标 + 数量）。 */
const REWARD_ITEM_PREFAB_PATH = 'assets/resources/ui/common/RewardItem.prefab';
const CANVAS_W = 720;
const CANVAS_H = 1280;

/** 编辑器压缩 uuid：前 5 个 hex 原样 + 其余 27 个 hex 每 3 个编 2 个 base64 字符 = 23 位。 */
function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += KEYS[value >> 6] + KEYS[value & 63];
    }
    return out;
}

const PREFAB = JSON.parse(readFileSync(PREFAB_PATH, 'utf8')) as Array<Record<string, unknown>>;
const PREFAB_NODES = PREFAB.filter((entry) => entry && entry.__type__ === 'cc.Node');

/** 脚本类名 → 源文件。 */
const SCRIPT_FILES: Readonly<Record<string, string>> = {
    HangPage: 'assets/script/app/hang/HangPage.ts',
    PanelHeader: 'assets/script/app/common/PanelHeader.ts',
    HangGainItem: 'assets/script/app/hang/HangGainItem.ts',
    HangGearSwitch: 'assets/script/app/hang/HangGearSwitch.ts',
    HangSweepButton: 'assets/script/app/hang/HangSweepButton.ts',
    VirtualScrollView: 'assets/script/vscrollview/VScrollView.ts',
};

/**
 * 节点路径 → 节点对象。
 *
 * ⚠️ 一律**按路径（= 节点名）**查，绝不写死 `__id__`：编辑器 `enter → save → exit`
 * 往返会把「节点连续、组件后置」的对象顺序**整体重排**（实测 365 个对象里 354 个下标变了），
 * 但节点名与字段值稳定。断言下标 = 下次在编辑器里存一次盘就全红。
 */
const NODE_BY_PATH = new Map<string, Record<string, unknown>>();
{
    const byId = new Map<number, Record<string, unknown>>();
    PREFAB.forEach((entry, index) => {
        if (entry && entry.__type__ === 'cc.Node') byId.set(index, entry);
    });
    for (const node of byId.values()) {
        const parts: string[] = [];
        let cursor: Record<string, unknown> | undefined = node;
        while (cursor) {
            parts.unshift(String(cursor._name));
            const parent = cursor._parent as { __id__: number } | null;
            cursor = parent ? byId.get(parent.__id__) : undefined;
        }
        NODE_BY_PATH.set(parts.join('/'), node);
    }
}

function node(path: string): Record<string, unknown> {
    const hit = NODE_BY_PATH.get(path);
    assert.ok(hit, `prefab 里没有节点 ${path}`);
    return hit!;
}

function compsOf(path: string): Array<Record<string, unknown>> {
    const target = node(path);
    return ((target._components as Array<{ __id__: number }>) ?? []).map((ref) => PREFAB[ref.__id__]!);
}

function compOfType<T extends string>(path: string, type: T): Record<string, unknown> {
    const hit = compsOf(path).find((comp) => comp && comp.__type__ === type);
    assert.ok(hit, `${path} 上没挂 ${type}`);
    return hit!;
}

function hasCompType(path: string, type: string): boolean {
    return compsOf(path).some((comp) => comp && comp.__type__ === type);
}

function transformOf(path: string): { w: number; h: number; ax: number; ay: number } {
    const ut = compOfType(path, 'cc.UITransform');
    const size = ut._contentSize as { width: number; height: number };
    const anchor = ut._anchorPoint as { x: number; y: number };
    return { w: size.width, h: size.height, ax: anchor.x, ay: anchor.y };
}

/**
 * 反解出节点在**画布坐标系**里的「左 / 上边缘 + 尺寸」（画布 720×1280，左上角为原点、y 向下）。
 *
 * ⚠️ 三个易错点：
 *   ① `_lpos` 累加出来的是**锚点**位置，不是中心 —— 必须按 `anchor` 展开成矩形；
 *   ② 画布 y 向下、Cocos 局部 y 向上，所以 `top` 是减出来的；
 *   ③ **根节点的 `_lpos` 是相对画布中心的**，所以累加起点是 `(0,0)` 的根、公式里补 `±半个画布`。
 *      （`scale` 不参与 —— 本函数量的是**布局框**，与 FGUI 的 `xy/size` 同一个口径。）
 */
function canvasBox(path: string): { left: number; top: number; w: number; h: number } {
    const parts = path.split('/');
    let accX = 0;
    let accY = 0;
    for (let i = 1; i <= parts.length; i++) {
        const own = node(parts.slice(0, i).join('/'));
        const pos = own._lpos as { x: number; y: number };
        accX += pos.x;
        accY += pos.y;
    }
    const t = transformOf(path);
    return {
        left: CANVAS_W / 2 + accX - t.ax * t.w,
        top: CANVAS_H / 2 - accY - (1 - t.ay) * t.h,
        w: t.w,
        h: t.h,
    };
}

test('prefab 存在，根节点是第一个 `cc.Node` 且 `cc.Prefab.data` 指向它（排错会让整棵子树消失）', () => {
    assert.ok(existsSync(PREFAB_PATH), `prefab 不存在：${PREFAB_PATH}`);
    const data = (PREFAB[0] as { data: { __id__: number } }).data;
    const firstNodeIndex = PREFAB.findIndex((entry) => entry && entry.__type__ === 'cc.Node');
    assert.equal(data.__id__, firstNodeIndex, '`cc.Prefab.data` 必须指向第一个 `cc.Node`');
    assert.equal(PREFAB_NODES[0]!._name, 'Hang');
    assert.equal(PREFAB_NODES[0]!._parent as unknown, null, '根节点没有父节点');
    assert.deepEqual(transformOf('Hang'), { w: 720, h: 1280, ax: 0.5, ay: 0.5 });
    // 60 = 原蓝湖稿 57 个视觉节点 + 快速征收 / 领取 / 倍率 / 月卡购买各 1 个独立点击热区（LevelHint 已删除）
    assert.equal(PREFAB_NODES.length, 60, '节点数变了先确认结构（编辑器往返不会改数量）');
});

test('hang › ⚠️ 所有节点的 `_layer` 都是 UI_2D（落在 DEFAULT 会让整棵子树不渲染）', () => {
    const layers = new Set(PREFAB_NODES.map((n) => n._layer));
    assert.deepEqual([...layers], [33554432], `出现非 UI_2D 的 layer：${[...layers].join(', ')}`);
});

test('⚠️ 每个脚本组件的 `__type__` 都能从对应 `.ts.meta` 的 uuid 反解出来（防 cid 抄错成 MissingScript）', () => {
    const expected = new Map<string, string>();
    for (const [className, file] of Object.entries(SCRIPT_FILES)) {
        const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as { uuid: string };
        expected.set(compressUuid(meta.uuid), className);
    }
    const ENGINE_TYPE_PREFIXES = ['cc.', 'sp.'];
    const SHARED_CIDS = new Set(['5fa5aSCCTRI/Y8zkguS79+z']); // 工程通用 RedDot（跨模块共用）
    const used = new Set(
        PREFAB
            .filter((entry) => entry && typeof entry.__type__ === 'string'
                && !ENGINE_TYPE_PREFIXES.some((p) => entry.__type__.startsWith(p))
                && !SHARED_CIDS.has(entry.__type__))
            .map((entry) => entry.__type__ as string),
    );
    for (const cid of used) {
        assert.equal(cid.length, 23, `cid 长度必须是 23 位：${cid}`);
        assert.ok(expected.has(cid), `prefab 里的 cid ${cid} 反解不出任何脚本（抄错了？）`);
    }
    for (const [cid, className] of expected) {
        assert.ok(used.has(cid), `${className} 的组件没出现在 prefab 里`);
    }
    assert.equal(used.size, Object.keys(SCRIPT_FILES).length, '6 种脚本组件都该出现（含标题栏与虚拟列表）');
});

test('prefab 无空洞、无越界 `__id__`、`fileId` 长度统一 22', () => {
    const holes = PREFAB.map((entry, index) => (entry ? -1 : index)).filter((index) => index >= 0);
    assert.deepEqual(holes, [], `有空洞：${holes.join(', ')}`);

    const REF_KEYS = ['_parent', '_children', '_components', '_prefab', 'node', 'data', '__prefab'];
    let refs = 0;
    const check = (value: unknown, where: string): void => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            value.forEach((item, index) => check(item, `${where}[${index}]`));
            return;
        }
        const record = value as Record<string, unknown>;
        const id = record.__id__;
        if (typeof id === 'number') {
            refs++;
            assert.ok(id >= 0 && id < PREFAB.length, `${where} 的 __id__ ${id} 越界`);
            assert.ok(PREFAB[id], `${where} 的 __id__ ${id} 指向空洞`);
            return;
        }
        for (const key of Object.keys(record)) {
            if (key.startsWith('__') && key !== '__prefab') continue;
            check(record[key], `${where}.${key}`);
        }
    };
    PREFAB.forEach((entry, index) => {
        for (const key of REF_KEYS) check((entry ?? {})[key], `#${index}.${key}`);
    });
    assert.ok(refs > 400, `引用数太少（${refs}），说明没走全`);

    const infos = PREFAB.filter((e) => e && e.__type__ === 'cc.PrefabInfo');
    const fids = infos.map((e) => e.fileId);
    assert.equal(new Set(fids).size, fids.length, '`PrefabInfo.fileId` 有重复');
    assert.equal(fids.length, PREFAB_NODES.length, '每个节点一个 `cc.PrefabInfo`');
    // 规则 11：`cc.CompPrefabInfo.fileId` 必须 22 位（LCG 取低位会周期重复）
    for (const info of PREFAB.filter((e) => e && e.__type__ === 'cc.CompPrefabInfo')) {
        assert.equal(typeof info.fileId, 'string');
        assert.equal((info.fileId as string).length, 22, `CompPrefabInfo.fileId 长度异常：${String(info.fileId)}`);
    }
    // z 分量恒 0（生成器笔误会让节点飞出画布）
    for (const n of PREFAB_NODES) {
        const pos = n._lpos as { x: number; y: number; z: number };
        assert.equal(pos.z, 0, `${String(n._name)} 的 _lpos.z 不为 0`);
        assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.y), `${String(n._name)} 的 _lpos 不是有限数`);
    }
});

test('⚠️ 层序铁律：`Dim` 压底、`PopBg` 紧随其后（弹窗底板），连接扣压在最上层', () => {
    // 2026-12 按蓝湖稿补 `Dim`（全屏半透明黑底）⇒ 它必须排在最底层，`PopBg` 顺延到第 1 位。
    // 2026-11 按蓝湖稿重排：标题牌从底板里提到根层（要参与 `_fitContentCenter` 的包围盒），
    // 月卡条上沿的两个金属扣 `RopeL/R` 必须排在月卡条之后，才能盖住接缝。
    const order = ((node('Hang')._children as Array<{ __id__: number }>) ?? []).map(
        (ref) => String(PREFAB[ref.__id__]!._name),
    );
    assert.deepEqual(order, [
        'Dim',
        'PopBg',
        'TitleBg',
        'CloseBtn',
        'Title',
        'HeadBg',
        'SweepBar',
        'MaxBadge',
        'BarLabel',
        'TimeText',
        'RewardFrame',
        'DividerL',
        'DividerR',
        'RewardTitle',
        'MaxTimeText',
        'RewardGrid',
        'Gain1',
        'Gain2',
        'SweepBtn',
        'SweepHitArea',
        'ClaimBtn',
        'ClaimHitArea',
        'AdCountText',
        'GearSwitch',
        'GearSwitchHitArea',
        'MonthCardBar',
        'RopeL',
        'RopeR',
    ]);
    assert.equal(order[0], 'Dim', '半透明底板必须最先画（压住下层界面）');
    assert.equal(order[1], 'PopBg', '弹窗底板紧随 Dim');
    assert.equal(order[order.length - 1], 'RopeR', '连接扣要压在月卡条上沿');
    assert.ok(order.indexOf('MonthCardBar') > order.indexOf('GearSwitch'), '月卡条在按钮区之后');
    assert.ok(order.indexOf('RopeL') > order.indexOf('MonthCardBar'), '连接扣必须盖住月卡条');
    // ⚠️ `MAX` 角标要压在 `SweepBar` 上 ⇒ 排在它之后
    assert.ok(order.indexOf('MaxBadge') > order.indexOf('SweepBar'));
    // 弹窗底板内部只剩 `Bg`：标题牌 / 关闭键 / 标题都已提到根层
    const popOrder = ((node('Hang/PopBg')._children as Array<{ __id__: number }>) ?? []).map(
        (ref) => String(PREFAB[ref.__id__]!._name),
    );
    assert.deepEqual(popOrder, ['Bg']);
    for (const name of ['TitleBg', 'CloseBtn', 'Title']) {
        assert.equal(popOrder.includes(name), false, `${name} 不该再嵌在 PopBg 里`);
    }
});

test('⚠️ 几何逐条对蓝湖设计稿（720×1280，localY = 773.5 − designY）', () => {
    // 左边是节点路径，右边是设计稿 720×1610 换算到 720×1280 后的画布矩形（左上角原点、y 向下）。
    // 关键容器逐个核；叶子节点由 `canvasBox` 按 `_lpos` + `_contentSize` + `_anchorPoint` 反解。
    const boxes: ReadonlyArray<readonly [string, number, number, number, number]> = [
        // —— 半透明底板（720×1610，超设计高、故意越界盖满屏）——
        ['Hang/Dim', 0, -165, 720, 1610],
        // —— 底板 / 标题牌（标题牌骑在底板上沿）——
        ['Hang/PopBg', 35, 95.5, 651, 980],
        ['Hang/PopBg/Bg', 35, 95.5, 651, 980],
        ['Hang/TitleBg', 148, 37.5, 420, 122],
        // 关闭按钮 2026-12-14 起统一成红色圆 X 64x64、贴面板底边下方居中（规范 §187），不再对蓝湖稿右上角
        ['Hang/Title', 249, 77.5, 220, 50],
        // —— 大插画 / 进度条 ——
        ['Hang/HeadBg', 84, 169.5, 553, 282],
        ['Hang/SweepBar', 212, 414.5, 297, 28],
        ['Hang/SweepBar/Bg', 212, 414.5, 297, 28],
        ['Hang/SweepBar/Fill', 216, 418.5, 289, 20],
        ['Hang/BarLabel', 258.5, 413.5, 74, 29],
        ['Hang/TimeText', 363.5, 414.5, 100, 27],
        // —— 产出 chip / 奖励区 ——
        ['Hang/Gain1', 118, 470.5, 229, 42],
        ['Hang/Gain1/Icon', 103, 470.5, 42, 42],
        ['Hang/Gain1/Text', 180.5, 476.5, 120, 30],
        ['Hang/Gain2', 389, 470.5, 229, 42],
        ['Hang/Gain2/Icon', 374, 470.5, 42, 42],
        ['Hang/Gain2/Text', 451.5, 476.5, 120, 30],
        ['Hang/DividerL', 79, 540.5, 216, 12],
        ['Hang/DividerR', 425, 540.5, 216, 12],
        ['Hang/RewardTitle', 297.5, 532.5, 126, 34],
        ['Hang/RewardFrame', 79, 568.5, 563, 260],
        ['Hang/RewardGrid', 113, 584.5, 495, 228],
        ['Hang/RewardGrid/Content', 113, 584.5, 495, 228],
        ['Hang/MaxTimeText', 228.5, 838.5, 300, 31],
        // —— 两个大按钮 ——
        ['Hang/SweepBtn', 117, 881.5, 218, 90],
        ['Hang/SweepBtn/Title', 180, 907, 150, 41],
        ['Hang/ClaimBtn', 387, 881.5, 218, 90],
        ['Hang/ClaimBtn/Title', 446, 905.5, 100, 42],
        ['Hang/GearSwitch', 128, 905.5, 42, 42],
        ['Hang/GearSwitch/Bg', 128, 905.5, 42, 42],
        ['Hang/GearSwitch/TimesText', 152, 922.5, 42, 24],
        ['Hang/AdCountText', 133, 982.5, 180, 26],
        // —— 月卡条 / 连接扣 ——
        ['Hang/MonthCardBar', 35, 1084.5, 651, 158],
        ['Hang/MonthCardBar/Bg', 35, 1084.5, 651, 158],
        ['Hang/MonthCardBar/Entry', 74, 1121.5, 99, 93],
        ['Hang/MonthCardBar/Deco', 74, 1121.5, 99, 93],
        ['Hang/MonthCardBar/MonthTitle', 185, 1126.5, 160, 40],
        ['Hang/MonthCardBar/Hint', 197, 1172, 235, 34],
        ['Hang/MonthCardBar/BuyBtn', 504, 1135.5, 153, 63],
        ['Hang/MonthCardBar/BuyBtn/Price', 540.5, 1150.5, 80, 33],
        ['Hang/RopeL', 96, 1056.5, 22, 52],
        ['Hang/RopeR', 589, 1056.5, 22, 52],
    ];
    for (const [path, left, top, w, h] of boxes) {
        assert.deepEqual(canvasBox(path), { left, top, w, h }, `${path} 的几何与蓝湖稿对不上`);
    }
    // 每个节点都要有 UITransform：`_fitContentCenter` 用声明盒算包围盒，漏一个就会少算边界
    for (const path of NODE_BY_PATH.keys()) {
        if (path === 'Hang') continue;
        assert.ok(hasCompType(path, 'cc.UITransform'), `${path} 上没有 cc.UITransform`);
    }
});

test('★ 内容块竖直居中：标题牌顶到月卡条底，中心 **0**（无需运行时补偏移）', () => {
    // 设计稿 720×1610：内容块从标题牌顶 171 到月卡条底 1376 ⇒ 中心 773.5。
    // 新端画布 720×1280、原点在中心 ⇒ 标题牌顶 = 640 − 171 + 0 = **602.5**（局部），
    // 月卡条底 = −602.5 ⇒ 内容块中心 **0**，`_fitContentCenter` 算出来应当不移动根节点。
    const boxOf = (path: string) => {
        const n = node(path);
        const pos = n._lpos as { x: number; y: number };
        const comps = ((n._components as Array<{ __id__: number }>) ?? []).map((r) => PREFAB[r.__id__]!);
        const ui = comps.find((c) => c && c.__type__ === 'cc.UITransform')!;
        assert.ok(ui, `${path} 上没有 cc.UITransform`);
        const size = ui._contentSize as { width: number; height: number };
        const ap = ui._anchorPoint as { x: number; y: number };
        return {
            bottom: pos.y - size.height * ap.y,
            top: pos.y + size.height * (1 - ap.y),
            height: size.height,
            active: n._active !== false,
        };
    };

    const popBg = boxOf('Hang/PopBg');
    const title = boxOf('Hang/TitleBg');
    const bar = boxOf('Hang/MonthCardBar');
    assert.equal(bar.active, true, '月卡条静态必须可见（无月卡时显示购买入口）');
    assert.equal(title.top, 602.5, '标题牌顶（= 640 − 171 + 133.5? 见设计稿换算）');
    assert.equal(bar.bottom, -602.5, '月卡条底（= −(1242.5) + 640）');

    const boxes = [{ bottom: bar.bottom, top: bar.top }, { bottom: popBg.bottom, top: popBg.top }, title];
    assert.equal(Math.max(...boxes.map((b) => b.top)), 602.5, '内容块上边界 = 标题牌顶');
    assert.equal(Math.min(...boxes.map((b) => b.bottom)), -602.5, '内容块下边界 = 月卡条底');
    assert.equal(contentCenterOffsetY(boxes), 0, '设计稿里内容块本就居中，运行时偏移必须是 0');

    // 月卡条隐藏（已购月卡）⇒ 下边界回到 PopBg 底（−435.5），中心 83.5 ⇒ 根节点要上移 83.5
    assert.equal(contentCenterOffsetY([{ bottom: popBg.bottom, top: popBg.top }, title]), 83.5);
});

test('`Dim` 半透明底板：720×1610 黑 a=160，不参与居中包围盒，且随根节点位移回正', () => {
    const sprite = compOfType('Hang/Dim', 'cc.Sprite');
    assert.deepEqual(sprite._color, { __type__: 'cc.Color', r: 0, g: 0, b: 0, a: 160 }, '黑底 62.7% 不透明度（与 CommonDialog / 章节面板同口径）');
    assert.equal(
        (sprite._spriteFrame as { __uuid__: string }).__uuid__,
        'fbe1f245-51ca-46cb-a726-e3bda54f8dd6@f9941',
        '用公共 white.png 的 spriteFrame + 顶点色压暗，不额外切图',
    );
    // 超设计高（1610 > 1280）⇒ 按 `popup-fullscreen-widget` D1 的既有口径：装饰底图故意越界，不要求 Widget
    assert.deepEqual(transformOf('Hang/Dim'), { w: 720, h: 1610, ax: 0.5, ay: 0.5 });
    assert.equal(hasCompType('Hang/Dim', 'cc.Widget'), false, '越界底图不挂 Widget（挂上会被拉伸回 1280 高、盖不满屏）');
    // 运行时：全屏底图算进包围盒会把上下边界钉死，月卡条隐藏时的 83.5 位移永远算不出来
    const page = src('HangPage.ts');
    assert.match(page, /if \(PopupBase\.isBlankBackdrop\(child\)\) continue;/);
    // 根节点被居中位移后，底板要反向补回来，否则边缘会露出没压暗的一条
    assert.match(page, /this\.node\.setPosition\(0, -offset, 0\);/);
    assert.match(page, /this\._keepDimCentered\(offset\);/);
});

test('⚠️ 奖励网格：四列虚拟列表，单格用公共 RewardItem（96×96，运行时放大到 102）', () => {
    const grid = canvasBox('Hang/RewardGrid');
    assert.deepEqual(grid, { left: 113, top: 584.5, w: 495, h: 228 });
    const frame = canvasBox('Hang/RewardFrame');
    assert.deepEqual(frame, { left: 79, top: 568.5, w: 563, h: 260 });
    assert.deepEqual(canvasBox('Hang/RewardGrid/Content'), grid, 'Content 与视口同尺寸');
    assert.deepEqual(
        (node('Hang/RewardGrid/Content')._children as Array<{ __id__: number }>) ?? [],
        [],
        'Content 不再烘单格模板，运行时由 itemPrefab 实例化',
    );
    assert.equal(NODE_BY_PATH.has('Hang/RewardGrid/Content/Slot1'), false, '旧的 Slot1 模板已从 prefab 删除');
    assert.equal(NODE_BY_PATH.has('Hang/RewardGrid/Slot2'), false, '旧的多格 Slot2 已从 prefab 删除');

    // Content 顶边必须与视口顶边在 pos=0 重合：VirtualScrollView 把 content.position 当滚动偏移。
    // RewardGrid 的锚点因此从 (0.5,0.5) 收到 (0.5,1)，矩形位置不变。
    assert.deepEqual(transformOf('Hang/RewardGrid'), { w: 495, h: 228, ax: 0.5, ay: 1 });
    assert.deepEqual(transformOf('Hang/RewardGrid/Content'), { w: 495, h: 228, ax: 0.5, ay: 1 });
    assert.equal((node('Hang/RewardGrid/Content')._lpos as { y: number }).y, 0);

    // 4 列 / 列距 15 / 行距 18 ⇒ 列心距 111、行心距 114；autoCenter 让 6 条时末行 2 格居中。
    const list = compOfType('Hang/RewardGrid', '544earF5qRLB4JTuTnSr11+');
    assert.equal(list.gridCount, 4);
    assert.equal(list.gridSpacing, 15);
    assert.equal(list.spacing, 18);
    assert.equal(list.autoCenter, true);
    assert.equal(list.itemCreationMode, 1, 'Prefab 模式');
    assert.equal(list.itemNode, null, '不再引用内联模板');
    assert.deepEqual(list.itemPrefab, {
        __uuid__: '375dbd89-8396-4fe8-95e0-3871cf334c43',
        __expectedType__: 'cc.Prefab',
    }, 'itemPrefab 必须指向公共 ui/common/RewardItem.prefab');
});

test('⚠️ 进度条：`Fill` 必须是 FILLED 条图（裁切）+ `_totalLength = 1`（`cc.ProgressBar` 的硬约束）', () => {
    // FILLED 模式不改宽高，只写 `fillRange = _totalLength × progress` 做裁切；
    // 所以 `Fill` 保留设计稿的 289×20 / anchor (0,0.5) / x=−144.5 只作美术排版，
    // `_totalLength` 必须是 1（比例），否则 `1/289` 的进度就是满格（挂 1 分 40 秒条就满）。
    const ut = compOfType('Hang/SweepBar/Fill', 'cc.UITransform');
    assert.deepEqual(ut._anchorPoint, { __type__: 'cc.Vec2', x: 0, y: 0.5 });
    assert.deepEqual(ut._contentSize, { __type__: 'cc.Size', width: 289, height: 20 });
    assert.equal((node('Hang/SweepBar/Fill')._lpos as { x: number }).x, -144.5, '−289/2');

    const bar = compOfType('Hang/SweepBar', 'cc.ProgressBar');
    assert.equal(bar._mode, 2, 'FILLED（条图左边裁切，设计稿是渐变填充）');
    // 🔴 FILLED 模式下引擎 `_updateBarStatus()` 算的是 `fillRange = _totalLength × progress`
    //    （3.8.8 `cocos/ui/progress-bar.ts:297/334`）⇒ `_totalLength` 必须是 0..1 的满格比例。
    //    填成像素宽 289 时，`1/289` 的进度就等于满格：8h 的条挂 1 分 40 秒就满了。
    assert.equal(bar._totalLength, 1, 'FILLED 模式的 totalLength 是 0..1 比例，不是像素宽');
    assert.equal(bar._progress, 0.5, '设计稿约一半（运行时会被页面改写）');
    const fillIndex = (bar._barSprite as { __id__: number }).__id__;
    assert.equal((PREFAB[fillIndex] as Record<string, unknown>).__type__, 'cc.Sprite');
    assert.equal(String((PREFAB[fillIndex] as Record<string, unknown>)._name), '', 'Fill 只有一个 Sprite 组件');
    assert.equal(
        (PREFAB[fillIndex] as Record<string, unknown>).node && ((PREFAB[fillIndex] as Record<string, unknown>).node as { __id__: number }).__id__,
        PREFAB.indexOf(node('Hang/SweepBar/Fill')),
        '`_barSprite` 必须指向 `Fill` 节点上的那个 Sprite',
    );
});

test('⚠️ 新设计切图：业务专图 SIMPLE、公共底板/主次按钮/面板底图 SLICED、只有 `Fill` 是 FILLED', () => {
    const commonPanelDir = assetPath('image/common/ui/panel');
    const commonBtnDir = assetPath('image/common/ui/button');
    const artOf: ReadonlyArray<readonly [string, string, string, number]> = [
        ['Hang/PopBg/Bg', commonPanelDir, 'bg', 1],
        // 标题木牌 2026-12-17 与公共 `common/ui/panel/title` 像素一致，统一引用公共 420×122 图
        ['Hang/TitleBg', commonPanelDir, 'title', 0],
        // 关闭按钮 2026-12-14 起统一用 `btn_close_red`（规范 §187），不再用 `hj_ui_close`
        ['Hang/HeadBg', HJ_ART_DIR, 'hj_ui_hero', 0],
        ['Hang/SweepBar/Bg', HJ_ART_DIR, 'hj_ui_progress_track', 0],
        ['Hang/SweepBar/Fill', HJ_ART_DIR, 'hj_ui_progress_fill', 3],
        // 两张纯色圆角面板底图 2026-12-24 起改九宫格母图（不再按设计整图尺寸进包）
        ['Hang/RewardFrame', HJ_ART_DIR, 'hj_ui_reward_panel', 1],
        ['Hang/DividerL', HJ_ART_DIR, 'hj_ui_divider', 0],
        ['Hang/DividerR', HJ_ART_DIR, 'hj_ui_divider', 0],
        ['Hang/Gain1/ChipBg', HJ_ART_DIR, 'hj_ui_chip', 0],
        ['Hang/Gain2/ChipBg', HJ_ART_DIR, 'hj_ui_chip', 0],
        ['Hang/SweepBtn', commonBtnDir, 'btn_secondary_green', 1],
        ['Hang/ClaimBtn', commonBtnDir, 'btn_primary_yellow', 1],
        ['Hang/MonthCardBar/Bg', HJ_ART_DIR, 'hj_ui_month_panel', 1],
        ['Hang/MonthCardBar/Deco', HJ_ART_DIR, 'hj_ui_month_card', 0],
        ['Hang/MonthCardBar/BuyBtn', commonBtnDir, 'btn_primary_yellow', 1],
        ['Hang/GearSwitch/Bg', assetPath('icons/resource'), '图标_联盟金币', 0],
        ['Hang/RopeL', HJ_ART_DIR, 'hj_ui_rope', 0],
        ['Hang/RopeR', HJ_ART_DIR, 'hj_ui_rope', 0],
    ];
    for (const [path, dir, name, expectedType] of artOf) {
        const expected = spriteMeta(dir, name).uuid;
        const sprite = compOfType(path, 'cc.Sprite');
        const actual = (sprite._spriteFrame as { __uuid__?: string } | null)?.__uuid__;
        assert.equal(actual, expected, `${path} 应当用 ${name}`);
        assert.equal(sprite._type, expectedType, `${path} 的 Sprite 类型不对`);
    }
    // 只有收敛到 common/ui 的底板/三色按钮与两张面板底图走九宫（`_type = 1`），其余业务专图保持非九宫
    const slicedNodes = [...NODE_BY_PATH.keys()].filter((path) => {
        if (path === 'Hang') return false;
        return hasCompType(path, 'cc.Sprite') && compOfType(path, 'cc.Sprite')._type === 1;
    }).sort();
    assert.deepEqual(slicedNodes, [
        'Hang/ClaimBtn', 'Hang/MonthCardBar/Bg', 'Hang/MonthCardBar/BuyBtn',
        'Hang/PopBg/Bg', 'Hang/RewardFrame', 'Hang/SweepBtn',
    ], `非预期节点被设成九宫了：${slicedNodes.join(', ')}`);
});

test('面板底图九宫格母图已缩到最小（56×56/38×38），border 覆盖圆角与描边', () => {
    const month = spriteMeta(HJ_ART_DIR, 'hj_ui_month_panel');
    assert.deepEqual([month.width, month.height], [56, 56], '月卡底图母图缩到 56×56（原 651×158）');
    assert.deepEqual(month.border, [26, 26, 26, 26], '26px 四边覆盖外描边 + 圆角');
    const reward = spriteMeta(HJ_ART_DIR, 'hj_ui_reward_panel');
    assert.deepEqual([reward.width, reward.height], [38, 38], '奖励区底图母图缩到 38×38（原 563×260）');
    assert.deepEqual(reward.border, [17, 17, 17, 17], '17px 四边覆盖 2px 透明边 + 描边 + 圆角');
});

test('★ RewardGrid 是四列 VirtualScrollView（Mask + 公共 RewardItem 预制体），不是 8 格静态数组', () => {
    const grid = node('Hang/RewardGrid');
    const comp = compOfType('Hang/RewardGrid', '544earF5qRLB4JTuTnSr11+');
    assert.ok(hasCompType('Hang/RewardGrid', 'cc.Mask'), '虚拟列表视口必须挂 Mask');
    assert.equal(comp.useVirtualList, true);
    assert.equal(comp.direction, 0, '纵向列表');
    assert.equal(comp.itemCreationMode, 1, '公共 RewardItem 预制体模式');
    assert.equal(comp.itemNode, null, '不再使用内联模板');
    assert.equal((comp.itemPrefab as { __uuid__: string }).__uuid__, '375dbd89-8396-4fe8-95e0-3871cf334c43');
    assert.equal(comp.nativeScrollView, null, '不依赖原生 ScrollView，手势由虚拟列表自己处理');
    assert.equal((comp.content as { __id__: number }).__id__, PREFAB.indexOf(node('Hang/RewardGrid/Content')));
    assert.equal(comp.gridCount, 4);
    assert.equal(comp.gridSpacing, 15);
    assert.equal(comp.spacing, 18);
    assert.equal(comp.autoCenter, true, '6 条时末行 2 格居中');
    assert.equal(comp.enableItemClickEffect, false, '奖励格不可点，不要点击缩放');
    assert.deepEqual((grid._children as Array<{ __id__: number }>).map((ref) => PREFAB[ref.__id__]!._name), ['Content']);
});

test('★ 页面：只给虚拟列表条数，`renderItemFn` 用公共 RewardItemView 按当前 index 重铺', () => {
    const page = src('HangPage.ts');
    assert.match(page, /import \{ VirtualScrollView \} from '\.\.\/\.\.\/vscrollview\/VScrollView';/);
    assert.match(page, /import \{ RewardItemView \} from '\.\.\/common\/RewardItemView';/);
    assert.match(page, /@property\(\{ type: VirtualScrollView, tooltip: '产出奖励网格（4 列虚拟列表，公共 RewardItem 预制体）' \}\)/);
    assert.match(page, /this\.rewardList\.renderItemFn = \(node: Node, index: number\) => this\._renderRewardItem\(node, index\);/);
    assert.match(page, /this\.rewardList\.setTotalCount\(this\._displayRewards\(snapshot\)\.length\);[\s\S]{0,500}?private _renderRewardItem/);
    assert.match(page, /private _renderRewardItem\(node: Node, index: number\): void \{[\s\S]{0,240}?const item = node\.getComponent\(RewardItemView\);/);
    assert.match(page, /const reward = rewardAt\(this\._displayRewards\(snapshot\), index\);[\s\S]{0,500}?item\.render\(\{ resId: reward\.resId, amount: reward\.number \}\);/);
    assert.doesNotMatch(page, /HangRewardSlot|hjQualityFramePath\(|rewardQualityOf\(|rewardSlots/);
});

test('★ 奖励格统一使用公共 RewardItem.prefab（96×96，品质框/图标/数量由 RewardItemView 解析）', () => {
    assert.ok(existsSync(REWARD_ITEM_PREFAB_PATH), `公共奖励格不存在：${REWARD_ITEM_PREFAB_PATH}`);
    const meta = JSON.parse(readFileSync(`${REWARD_ITEM_PREFAB_PATH}.meta`, 'utf8')) as { uuid: string };
    const common = JSON.parse(readFileSync(REWARD_ITEM_PREFAB_PATH, 'utf8')) as Array<Record<string, unknown>>;
    const root = common.find((entry) => entry.__type__ === 'cc.Node' && entry._name === 'RewardItem');
    assert.ok(root, '公共奖励格根节点必须叫 RewardItem');
    const components = ((root!._components as Array<{ __id__: number }>) ?? []).map((ref) => common[ref.__id__]!);
    const ui = components.find((comp) => comp.__type__ === 'cc.UITransform')!;
    assert.deepEqual(ui._contentSize, { __type__: 'cc.Size', width: 96, height: 96 }, '公共格原尺寸 96×96');

    const viewCid = compressUuid(
        (JSON.parse(readFileSync('assets/script/app/common/RewardItemView.ts.meta', 'utf8')) as { uuid: string }).uuid,
    );
    const view = components.find((comp) => comp.__type__ === viewCid);
    assert.ok(view, '公共格必须挂 RewardItemView');
    for (const key of ['frame', 'icon', 'num', 'rate']) {
        assert.ok(view![key], `RewardItemView.${key} 必须接线`);
    }
    const page = src('HangPage.ts');
    assert.match(page, /const REWARD_ITEM_SCALE = 102 \/ 96;/);
    assert.match(page, /node\.setScale\(REWARD_ITEM_SCALE, REWARD_ITEM_SCALE, 1\);/, '运行时把 96 放大到 102');
    assert.match(page, /item\.render\(\{ resId: reward\.resId, amount: reward\.number \}\);/, '只喂 resId + amount');
    // 公共格自带 Button；征收原本不可点，必须关掉，避免打开道具详情。
    assert.match(page, /if \(button\) button\.interactable = false;/);
});

test('⚠️ 品质 → 框的**真实**映射：lv1 六条产出算出来是 `[3,1,3,3,3,1]`', () => {
    // 判据全部来自真表（`item` / `roleProperty` 两支分流 + `qualityFrameLevel`），不是烘焙值：
    //   resId 7    → roleProperty，quality 3 ⇒ 档 3
    //   resId 18001 → item，quality 1 ⇒ 档 1
    //   resId 10012/10011 → item，quality 3 ⇒ 档 3
    //   resId 10013 → item，quality **1** ⇒ 档 1
    const itemRows = readRefRows('item');
    const roleRows = readRefRows('roleProperty');
    const qualityOf = (resId: number): number => {
        const it = itemRows.find((r) => Number(r.resId) === resId);
        const rp = roleRows.find((r) => Number(r.resId) === resId);
        const hit = it ?? rp;
        assert.ok(hit, `resId ${resId} 在 item / roleProperty 里都查不到 —— 图标与品质框会静默留白`);
        return Number(hit!.quality) || 1;
    };
    const lv1 = GUANKA_ROWS.find((row) => row.level === 1)!;
    assert.deepEqual(
        lv1.idleRewards.map((r) => qualityOf(r.resId)),
        [3, 1, 3, 3, 3, 1],
        'lv1 六条产出的品质',
    );
    assert.deepEqual(
        lv1.idleRewards.map((r) => qualityFrameLevel(qualityOf(r.resId))),
        [3, 1, 3, 3, 3, 1],
        '公共 RewardItemView 按 itemQualityFrameOf 选帧；这条钉住真实品质序列',
    );
    // 两支分流都要有（全落 `item` 或全落 `roleProperty` 都说明分流写错了）
    assert.equal(itemRows.some((r) => Number(r.resId) === 7), false, '银币 7 只在 `roleProperty` 里');
    assert.equal(roleRows.some((r) => Number(r.resId) === 10012), false, '道具只在 `item` 里');
});

test('⚠️ 节点缩放：只允许 `AdIcon` 0.5（隐藏的旧广告角标）；主界面节点都 1', () => {
    // 2026-11 改稿后 `GearSwitch` 是按钮左侧的 x5 角标（80×44），按设计尺寸直出，不再 0.8。
    assert.deepEqual(node('Hang/GearSwitch')._lscale, { __type__: 'cc.Vec3', x: 1, y: 1, z: 1 }, 'GearSwitch 不再缩放');
    assert.deepEqual(node('Hang/SweepBtn/AdIcon')._lscale, { __type__: 'cc.Vec3', x: 0.5, y: 0.5, z: 1 }, '旧广告角标保持 0.5（恒隐藏）');
    for (const path of ['Hang', 'Hang/PopBg', 'Hang/HeadBg', 'Hang/SweepBtn', 'Hang/ClaimBtn', 'Hang/MonthCardBar']) {
        assert.deepEqual(node(path)._lscale, { __type__: 'cc.Vec3', x: 1, y: 1, z: 1 }, `${path} 不该有缩放`);
    }
    // ⚠️ 缩放节点**不能**带 `cc.Widget`（缩放 + 对齐会互相打架，且 `ProgressBar` 会回写尺寸）
    for (const path of [...NODE_BY_PATH.keys()]) {
        if (path === 'Hang') continue;
        const scale = (node(path)._lscale as { x: number }).x;
        if (scale !== 1) {
            assert.equal(hasCompType(path, 'cc.Widget'), false, `${path} 有缩放又挂了 cc.Widget`);
        }
    }
});

test('`_sizeMode` 恒为 CUSTOM(0)：`contentSize` 会被渲染组件回写，别让它自动量（规则 7）', () => {
    for (const path of NODE_BY_PATH.keys()) {
        if (!hasCompType(path, 'cc.Sprite')) continue;
        assert.equal(compOfType(path, 'cc.Sprite')._sizeMode, 0, `${path} 的 _sizeMode 不是 CUSTOM`);
    }
    // `_isTrimmedMode` 必须 false（近亲坑：trim 会改回解尺寸，让九宫 border 偏）
    for (const path of NODE_BY_PATH.keys()) {
        if (!hasCompType(path, 'cc.Sprite')) continue;
        assert.equal(compOfType(path, 'cc.Sprite')._isTrimmedMode, false, `${path} 开了 trim`);
    }
});

test('⚠️ 脚本属性接线：每个 `@property` 都指向正确的节点 / 组件（错位 = 静默不动）', () => {
    // ⚠️ `.meta` 是挂在 **`Xxx.ts`** 上的（`Xxx.ts.meta`），不是 `Xxx.meta`
    const cidOf = (file: string): string =>
        compressUuid(
            (JSON.parse(readFileSync(`assets/script/app/hang/${file}.ts.meta`, 'utf8')) as { uuid: string }).uuid,
        );

    const page = PREFAB.find((entry) => entry && entry.__type__ === cidOf('HangPage'));
    assert.ok(page, 'prefab 里没有 HangPage 组件');

    /** 引用 → 它所属节点的名字（组件引用要再往上一层找 `node`）。 */
    const nameOfRef = (value: unknown): string => {
        const id = (value as { __id__: number }).__id__;
        let cursor: Record<string, unknown> | undefined = PREFAB[id];
        if (cursor && cursor.__type__ !== 'cc.Node') cursor = PREFAB[(cursor.node as { __id__: number }).__id__];
        return String((cursor as Record<string, unknown>)._name);
    };

    assert.equal(nameOfRef(page!.header), 'TitleBg');
    assert.equal(nameOfRef(page!.claimButton), 'ClaimHitArea');
    assert.equal(nameOfRef(page!.progressBar), 'SweepBar');
    assert.equal(nameOfRef(page!.timeLabel), 'TimeText');
    assert.equal(nameOfRef(page!.maxBadge), 'MaxBadge');
    assert.equal(nameOfRef(page!.gain1), 'Gain1');
    assert.equal(nameOfRef(page!.gain2), 'Gain2');
    assert.equal(nameOfRef(page!.sweepButton), 'SweepBtn');
    assert.equal(nameOfRef(page!.adCountLabel), 'AdCountText');
    assert.equal(nameOfRef(page!.gearSwitch), 'GearSwitch');
    assert.equal(nameOfRef(page!.monthCardBar), 'MonthCardBar');
    assert.equal(nameOfRef(page!.monthCardEntry), 'Entry');
    assert.equal(nameOfRef(page!.monthCardBuy), 'BuyHitArea');
    assert.equal(nameOfRef(page!.monthCardPriceLabel), 'Price');
    // 组件引用要指向**组件**本身，不是节点（指向节点时 tsc 会红，但手改 JSON 就会静默失效）
    assert.equal((PREFAB[(page!.progressBar as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.ProgressBar');
    assert.equal((PREFAB[(page!.timeLabel as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Label');
    assert.equal((PREFAB[(page!.adCountLabel as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Label');
    assert.equal((PREFAB[(page!.monthCardPriceLabel as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Label');
    assert.equal((PREFAB[(page!.gain1 as { __id__: number }).__id__] as Record<string, unknown>).__type__, cidOf('HangGainItem'));
    assert.equal((PREFAB[(page!.sweepButton as { __id__: number }).__id__] as Record<string, unknown>).__type__, cidOf('HangSweepButton'));
    assert.equal((PREFAB[(page!.gearSwitch as { __id__: number }).__id__] as Record<string, unknown>).__type__, cidOf('HangGearSwitch'));

    assert.equal((PREFAB[(page!.rewardList as { __id__: number }).__id__] as Record<string, unknown>).__type__, '544earF5qRLB4JTuTnSr11+');
    assert.equal(page!.rewardSlots, undefined, '旧的 8 格数组已退场');
    assert.equal(nameOfRef(page!.rewardList), 'RewardGrid', 'rewardList 指向 RewardGrid 的虚拟列表组件');

    // 子组件内部接线
    const firstOf = (file: string): Record<string, unknown> => {
        const hit = PREFAB.find((entry) => entry && entry.__type__ === cidOf(file));
        assert.ok(hit, `prefab 里没有 ${file} 组件`);
        return hit!;
    };

    const gainComp = firstOf('HangGainItem');
    assert.equal((PREFAB[(gainComp.icon as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Sprite');
    assert.equal((PREFAB[(gainComp.text as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Label');
    assert.equal(nameOfRef(gainComp.text), 'Text');

    const sweepComp = firstOf('HangSweepButton');
    assert.equal((PREFAB[(sweepComp.button as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Button');
    assert.equal(nameOfRef(sweepComp.title), 'Title');
    assert.equal(nameOfRef(sweepComp.adIcon), 'AdIcon');
    assert.equal(nameOfRef(sweepComp.costIcon), 'CostIcon');
    assert.equal(nameOfRef(sweepComp.cost), 'Cost');
    assert.equal(nameOfRef(sweepComp.redDot), 'RedDot');

    const gearComp = firstOf('HangGearSwitch');
    assert.equal((PREFAB[(gearComp.button as { __id__: number }).__id__] as Record<string, unknown>).__type__, 'cc.Button');
    assert.equal(nameOfRef(gearComp.timesText), 'TimesText');
    assert.equal(nameOfRef(gearComp.arrow), 'Arrow');
});

test('HangGainItem 的 Inspector 引用是必填，render 不再写空判/冗余显隐', () => {
    const gain = src('HangGainItem.ts');
    assert.match(gain, /icon: Sprite = null!;/);
    assert.match(gain, /text: Label = null!;/);
    assert.match(gain, /this\.node\.active = iconFrame !== null;/);
    assert.match(gain, /this\.icon\.spriteFrame = iconFrame;/);
    assert.match(gain, /this\.text\.string = perHour;/);
    assert.doesNotMatch(gain, /if \(this\.icon\)|if \(this\.text\)|const usable|icon\.node\.active|text\.node\.active/);
});

test('⚠️ 三个按钮的文案都落在**子 Label** 上（FGUI 的 `icon` 与 `title` 是两回事）', () => {
    // 从 FairyGUI 搬按钮：底图是纯色块时忘了补 Label 子节点 ⇒ **不报任何错**，界面上是空按钮
    const needsLabel: ReadonlyArray<readonly [string, string]> = [
        ['Hang/SweepBtn', '快速征收'],
        ['Hang/ClaimBtn', '领取'],
    ];
    for (const [path, text] of needsLabel) {
        const label = compOfType(`${path}/Title`, 'cc.Label');
        assert.equal(label._string, text, `${path} 的文案应当落在子节点 Title 上`);
    }
    // 弹窗标题 / 月卡价格 / 底部小字也要有字
    assert.equal(compOfType('Hang/Title', 'cc.Label')._string, '征收奖励');
    assert.equal(compOfType('Hang/MonthCardBar/MonthTitle', 'cc.Label')._string, '福利月卡');
    assert.equal(compOfType('Hang/MonthCardBar/BuyBtn/Price', 'cc.Label')._string, '30元');
    assert.equal(compOfType('Hang/MonthCardBar/Hint', 'cc.Label')._string, '购买后征收不限次数');
    assert.equal(compOfType('Hang/MaxTimeText', 'cc.Label')._string, '当天最长征收8个小时');
    assert.equal(compOfType('Hang/RewardTitle', 'cc.Label')._string, '征收奖励');
    assert.equal(compOfType('Hang/BarLabel', 'cc.Label')._string, '已征收');
    assert.equal(compOfType('Hang/AdCountText', 'cc.Label')._string, '今日剩余 (3/3)');
    // `GearSwitch/TimesText` 的初值与 `gearLabel()` 同口径（小写 `x5`）
    assert.equal(compOfType('Hang/GearSwitch/TimesText', 'cc.Label')._string, 'x5');
    assert.equal(gearLabel(5), 'x5');
});

test('⚠️ 按钮的缩放反馈：`cc.Button._transition = 3(SCALE)` + `_zoomScale`（照抄 FGUI 的 `downEffect`）', () => {
    // FGUI `按钮_公用_9Gone` / `按钮_快速征收` / `按钮_切换` 都是 `downEffect="scale" downEffectValue="0.8"`
    for (const path of ['Hang/CloseBtn', 'Hang/SweepHitArea', 'Hang/ClaimHitArea', 'Hang/GearSwitchHitArea']) {
        const btn = compOfType(path, 'cc.Button');
        assert.equal(btn._transition, 3, `${path} 应当是 SCALE 过渡`);
        assert.equal(btn._zoomScale, 0.8, `${path} 的缩放 0.8`);
    }
    // ⚠️ 例外：`按钮_公共_通用` 的 `downEffectValue="0.9"`（小箭头）
    assert.equal(compOfType('Hang/GearSwitch/Arrow', 'cc.Button')._zoomScale, 0.9);
    // ⚠️ 再一个例外：`按钮_月卡` 组件**没有** `downEffect` ⇒ 走 `buttonPayload` 的默认 0.94
    assert.equal(compOfType('Hang/MonthCardBar/BuyHitArea', 'cc.Button')._zoomScale, 0.94);
});

test('⚠️ 按钮热区与视觉缩放分离：底图、图标和文字随原按钮整体缩放', () => {
    for (const [visualPath, hitPath] of [
        ['Hang/SweepBtn', 'Hang/SweepHitArea'],
        ['Hang/ClaimBtn', 'Hang/ClaimHitArea'],
        ['Hang/GearSwitch', 'Hang/GearSwitchHitArea'],
        ['Hang/MonthCardBar/BuyBtn', 'Hang/MonthCardBar/BuyHitArea'],
    ] as const) {
        const visual = node(visualPath);
        const hit = node(hitPath);
        const button = compOfType(hitPath, 'cc.Button');
        assert.equal(hasCompType(visualPath, 'cc.Button'), false, `${visualPath} 不再承担点击热区`);
        assert.equal((button._target as { __id__: number }).__id__, PREFAB.indexOf(visual), `${hitPath} 必须缩放 ${visualPath}`);
        assert.equal((hit._parent as { __id__: number }).__id__, (visual._parent as { __id__: number }).__id__,
            `${hitPath} 不能继承视觉节点的缩放`);
        assert.deepEqual(hit._lpos, visual._lpos, `${hitPath} 与原按钮位置一致`);
        assert.deepEqual(compOfType(hitPath, 'cc.UITransform')._contentSize,
            compOfType(visualPath, 'cc.UITransform')._contentSize, `${hitPath} 与原按钮尺寸一致`);
    }
});

test('⚠️ 动态图必须在 prefab 里留空（`null` 是「运行时填」的标记，不是漏图）', () => {
    // 这三处都是运行时 `resources.load` 装的：体力图标、两个收益条图标、月卡入口图标
    for (const path of [
        'Hang/SweepBtn/CostIcon',
        'Hang/Gain1/Icon',
        'Hang/Gain2/Icon',
        'Hang/MonthCardBar/Entry',
    ]) {
        const sprite = compOfType(path, 'cc.Sprite');
        assert.equal(sprite._spriteFrame, null, `${path} 的 _spriteFrame 应当留空`);
    }
});

test('`cc.PrefabInfo.asset` 恒指向 `obj[0]`（写别的值会让层级管理器里除根节点外全变红）', () => {
    for (const info of PREFAB.filter((e) => e && e.__type__ === 'cc.PrefabInfo')) {
        assert.deepEqual(info.asset, { __id__: 0 }, '`PrefabInfo.asset` 必须是 `{__id__: 0}`（= `cc.Prefab` 自己）');
        assert.equal(info.instance, null);
        assert.equal(info.targetOverrides, null);
    }
});

// ============================================================
// D. 数据管道接线（源码文本）
// ============================================================

test('四条请求的 proto 名与 `MessageId` 登记一致（写错 = 请求发不出去）', () => {
    const request = src('RequestHangMsg.ts');
    assert.match(request, /return 'CmdHangGetRewardReqMsg';/);
    assert.match(request, /return 'CmdHangQuickReqMsg';/);
    assert.match(request, /return 'CmdHangTimeReqMsg';/);
    assert.match(request, /return 'CmdBattleSweepReqMsg';/);
    // 成对声明 Req/Rsp 泛型
    assert.match(request, /class RequestHangGetReward extends RequestMsg<\s*CmdHangGetRewardReqMsg,\s*CmdHangGetRewardRspMsg\s*>/);
    assert.match(request, /class RequestHangQuick extends RequestMsg<CmdHangQuickReqMsg, CmdHangQuickRspMsg>/);
    assert.match(request, /class RequestHangTime extends RequestMsg<CmdHangTimeReqMsg, CmdHangTimeRspMsg>/);
    assert.match(request, /class RequestBattleSweep extends RequestMsg<CmdBattleSweepReqMsg, CmdBattleSweepRspMsg>/);

    const cmd = readFileSync('assets/script/app/generated/netProto/Cmd.d.ts', 'utf8');
    for (const name of ['CmdHangGetRewardReqMsg', 'CmdHangQuickReqMsg', 'CmdHangTimeReqMsg', 'CmdBattleSweepReqMsg', 'CmdRoleWatchAdvertReqMsg']) {
        assert.ok(cmd.includes(name), `Cmd.d.ts 里没有 ${name}`);
    }
    // `MessageId` 登记（规则 20：只看 Rsp 有没有登记，没登记就发不出去）
    for (const [name, id] of [
        ['CmdHangGetRewardRspMsg', 1443586620],
        ['CmdHangQuickRspMsg', 1023337980],
        ['CmdHangTimeRspMsg', 20353276],
        ['CmdBattleSweepRspMsg', 70842819],
    ] as const) {
        assert.ok(cmd.includes(`${name} = ${id},`), `MessageId 登记变了：${name} 应为 ${id}`);
    }
});

test('⚠️ `CmdBattleSweepReqMsg` 在 proto 源里**没有 `times`** ⇒ 请求体只写 `{ level, type }`', () => {
    // 老端 `.d.ts` 里的 `times?` 是过期产物；写出 `{ level, type, times }` 反而会 `TS2353`
    const proto = readFileSync('client_proto/protoCompiled.proto', 'utf8');
    const block = /message CmdBattleSweepReqMsg \{([\s\S]*?)\}/.exec(proto);
    assert.ok(block, 'proto 源里找不到 `CmdBattleSweepReqMsg`');
    assert.match(block![1]!, /required sint32 level = 2;/);
    assert.match(block![1]!, /required sint32 type = 1;/);
    assert.equal(/times/.test(block![1]!), false, 'proto 里出现了 `times` —— 处置口径要重核');

    const repository = src('HangRepository.ts');
    assert.match(repository, /new RequestBattleSweep\(\{ level, type \}, caller, callback\)/);
});

test('Repository：8 张表一次读完，状态读 `CacheMgr`（**不自存快照**）', () => {
    const repository = src('HangRepository.ts');
    for (const table of [
        'GUANKA_REWARD_TABLE',
        "'interactReward'",
        "'gameConfig'",
        'ITEM_TABLE',
        'ROLE_PROPERTY_TABLE',
        "'monthCardActPlan'",
        'PAY_CHANNEL_TABLE',
        "'ad'",
    ]) {
        assert.match(repository, new RegExp(`readRows\\(${table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`), `没读 ${table} 表`);
    }
    assert.match(repository, /CacheMgr\.instance\.getTlCmdRole\(\)/);
    assert.match(repository, /CacheMgr\.instance\.getTlCmdRoleInteractInfo\(\)/);
    assert.match(repository, /getCmdBattleLevel\(level\)/);
    assert.match(repository, /getCmdBattleChapter\(chapter\)/);
    // 缓存读法必须走生成的 `getTl*`（方法名写错 = 编译不过，但改成手写字典就是另一回事了）
    const gen = readFileSync('assets/script/app/generated/netProto/CacheMgrGen.ts', 'utf8');
    for (const method of ['getTlCmdRole()', 'getTlCmdRoleInteractInfo()', 'getCmdBattleLevel(level: number)', 'getCmdBattleChapter(chapterId: number)']) {
        assert.ok(gen.includes(method), `CacheMgrGen 里没有 ${method}`);
    }
    // ⚠️ `CmdAdvert` **不是**独立的缓存表（protoCache.json 里没有）—— 它是 `CmdRole.tlCmdAdvert`
    assert.equal(gen.includes('getTlCmdAdvert'), false, '`CmdAdvert` 不该有独立缓存入口');
    const protoCache = JSON.parse(readFileSync(assetPath('config/protoCache.json'), 'utf8')) as Record<string, unknown>;
    assert.ok(protoCache.CmdRole, 'protoCache 应有 CmdRole');
    assert.equal(protoCache.CmdAdvert, undefined, 'protoCache 里没有 CmdAdvert（只能从 CmdRole.tlCmdAdvert 读）');
    assert.match(repository, /tlCmdAdvert/);
});

test('⚠️ 三条请求都必须走 `GameNet.sendRequest`（超时 / 离线 / catch 统一收口）', () => {
    const repository = src('HangRepository.ts');
    // 三条：claimReward / sweep / watchAd（+ import 一次）
    const sends = repository.match(/GameNet\.sendRequest\(/g) ?? [];
    assert.equal(sends.length, 3, '三条请求都要走公共发包壳');
    assert.match(repository, /tag: 'Hang'/);
    assert.match(repository, /HJ_READ_TIMEOUT_MS = READ_TIMEOUT_MS/);
    assert.match(repository, /import \{ READ_TIMEOUT_MS, WRITE_TIMEOUT_MS \} from '\.\.\/net\/Timeouts';/);
    // watchAd 走 `RequestRoleWatchAdvert`（不是本模块的 RequestHangMsg）
    assert.match(repository, /new RequestRoleWatchAdvert\(\{ type \}, caller, callback\)/);
    assert.match(repository, /import \{ RequestRoleWatchAdvert \} from '\.\.\/generated\/requestMsg\/RequestRoleMsg';/);
});

test('⚠️ 领取成功要 `FW.ShowReward(rsp.tlCmdGoods)`（对齐老端 `ModelHang` + Celebration 口径）', () => {
    const repository = src('HangRepository.ts');
    // 老端 `ModelHang.requestHangGetReward` 在响应里 `FW.ShowReward(rsp.tlCmdGoods)` + `FW.showTip(ModelWorkShop_1)`；
    // 这里与 `CelebrationRepository.claimTargetReward` 同一条路：FW.ShowReward 是可注入的全局出口
    // （Repository 不 import 视图类、不 import cc），空数组时 ShowRewardPage 自己 close()。
    assert.match(repository, /FW\.ShowReward\(rsp\?\.tlCmdGoods \?\? \[\]\);/);
    assert.match(repository, /import \{ FW \} from '\.\.\/\.\.\/framework\/FW';/);
});

test('⚠️ 广告位类型 `HJ_AD_TYPE_SWEEP = 11` 有表口径兜住（不 import `RefEnum` 是为了纯 Node 单测）', () => {
    const repository = src('HangRepository.ts');
    assert.match(repository, /export const HJ_AD_TYPE_SWEEP = 11;/);
    assert.equal(/import .*RefEnum/.test(repository), false, '别 import RefEnum（会拖进生成目录）');
    const ad = readRefRows('ad');
    assert.equal(ad.find((row) => Number(row.type) === 11)!.key, 'sweep', '表口径：type=11 的 key 就是 sweep');
});

test('⚠️ `readAdLimit` / `readAdUsed` 的方向：`num` 是**已用**次数，`adRest = limit − num`', () => {
    const repository = src('HangRepository.ts');
    assert.match(repository, /const adRest = Math\.max\(0, adLimit - readAdUsed\(\)\);/);
    // 表缺失时的兜底是 **1**（老端 `|| 1`），不是 0 —— 0 会让文案变成 1/0
    assert.match(repository, /return Number\.isFinite\(limit\) && limit > 0 \? limit : 1;/);
    assert.match(repository, /^    return 1;$/m);
});

test('页面：`static prefabPath` 指向新 prefab，且路径真的存在（大小写也必须一致）', () => {
    const page = src('HangPage.ts');
    assert.match(page, /static prefabPath = 'ui\/Hang\/Hang';/);
    assert.ok(assetExists('ui/Hang/Hang.prefab'), '`ui/Hang/Hang` 对应的 prefab 不存在');
    // Android / iOS 热更新 zip 内路径大小写敏感 ⇒ 别写成 ui/hang。
    // ⚠️ **不能**用 `existsSync('assets/resources/ui/hang/…') === false` 来守：Windows 文件系统
    //    大小写不敏感，那个断言在开发机上永远失败（而在 Linux 构建机上才有效）。
    //    改守「目录列举里必须是 `Hang`、且没有第二个 `hang`」—— 这才是真判据。
    const uiDirs = assetDirNames('ui');
    assert.ok(uiDirs.includes('Hang'), 'assetPath(`ui/`) 下应有 `Hang` 目录');
    assert.equal(uiDirs.includes('hang'), false, 'ui/ 下不要另建一个 `hang`（大小写不一致 = 热更新包里找不到）');
    assert.equal(readdirSync(assetPath('ui/Hang')).includes('Hang.prefab'), true);
});

test('页面继承 `PopupBase`（入口要按弹窗打开它，不是自己 instantiate）', () => {
    const page = src('HangPage.ts');
    assert.match(page, /export class HangPage extends PopupBase/);
    assert.match(page, /import \{ POPUP_BLANK_CATCHER, PopupBase \} from '\.\.\/\.\.\/framework\/ui\/PopupBase';/);
    assert.match(page, /import \{ MonthCardGiftPage \} from '\.\.\/monthcard\/MonthCardGiftPage';/);
    assert.match(page, /void MonthCardGiftPage\.open\(\{\}\);/);
});

test('⚠️ 空白关闭口径：**不覆写** `canCloseOnBlank()`（老端 `init` 里 `this.enableBlackClick()`）', () => {
    const page = src('HangPage.ts');
    assert.equal(
        /canCloseOnBlank\s*\(/.test(page.replace(/\/\/[^\n]*/g, '')),
        false,
        '覆写 `canCloseOnBlank()` 会与 prefab 的 `closeOnBlank: true` 打架',
    );
    // prefab 侧也必须是 true（与礼包 / 邮件 / 活动 / 七日 同一个口径）
    const pageComp = PREFAB.find((entry) => entry && typeof entry.closeOnBlank === 'boolean');
    assert.ok(pageComp, 'prefab 的 HangPage 组件应当序列化 `closeOnBlank`');
    assert.equal(pageComp!.closeOnBlank, true);
});

test('★ 居中接线：`_fitContentCenter` 必须在 `_renderMonthCard` 之后调用，且三处口径不能改', () => {
    const raw = src('HangPage.ts');
    const page = raw.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

    // ① 顺序：月卡条显隐（`_renderMonthCard`）先确定，居中量再算
    assert.match(
        page,
        /this\._renderMonthCard\(snapshot\);[\s\S]{0,400}?this\._fitContentCenter\(\);[\s\S]{0,120}?this\._restartTimer\(\);/,
        '`_fitContentCenter()` 必须排在 `_renderMonthCard()` 之后、`_restartTimer()` 之前',
    );

    // ② 排除运行时补的全屏空白层 —— 不排 ⇒ 包围盒恒等于屏幕 ⇒ 偏移恒 0（看起来没问题，实际没生效）
    assert.match(page, /if \(child\.name === POPUP_BLANK_CATCHER\) continue;/);
    assert.match(page, /import \{ POPUP_BLANK_CATCHER, PopupBase \} from/, '常量必须从 PopupBase 引，别自己写字符串');

    // ③ 只统计可见节点（月卡条隐藏时内容块 1054 → 903）
    assert.match(page, /if \(!child\.activeInHierarchy\) continue;/);

    // ④ 用**声明矩形**（position + contentSize + anchorPoint），与老端 FGUI 组 AABB 同口径；
    //    `getBoundingBoxToWorld()` 会把标题横幅骑出底板的 28px 算进来 ⇒ 与老端差 14px
    assert.equal(/getBoundingBoxToWorld/.test(page), false, '别用渲染包围盒算内容块（口径与老端不一致）');
    assert.match(page, /bottom: pos\.y - h \* ui\.anchorPoint\.y,/);
    assert.match(page, /top: pos\.y \+ h \* \(1 - ui\.anchorPoint\.y\),/);

    // ⑤ 补偿取负 = 把整块**上移**（内容块中心 −128 ⇒ 根节点 +128）
    assert.match(page, /const offset = contentCenterOffsetY\(boxes\);/);
    assert.match(page, /this\.node\.setPosition\(0, -offset, 0\);/);

    // ⑥ 半透明底板反向补回同样的量，否则整块位移时边缘会露出没压暗的一条
    assert.match(page, /this\._keepDimCentered\(offset\);/);
});

test('⚠️ 预加载集合 = 「页面自己 `_setFrame()` 的每一处」；奖励格交给 RewardItemView', () => {
    const page = src('HangPage.ts');
    // 体力图标恒在集合里
    assert.match(page, /new Set<string>\(\[HJ_COST_ICON_PATH\]\)/);
    // 收益条只取前两条：`rewardAt(rewards, 0/1)` + `hjSharedPath`
    assert.match(page, /for \(const reward of \[rewardAt\(rewards, 0\), rewardAt\(rewards, 1\)\]\) \{/);
    assert.match(page, /if \(ref\) paths\.add\(hjSharedPath\(ref\)\);/);
    // 奖励格统一由公共 RewardItemView 自己加载，页面不再预加载品质框 / 奖励图标
    assert.doesNotMatch(page, /hjQualityFramePath\(|rewardQualityOf\(/);
    assert.match(page, /import \{ RewardItemView \} from '\.\.\/common\/RewardItemView';/);
    assert.match(page, /item\.render\(\{ resId: reward\.resId, amount: reward\.number \}\);/);
    // 预加载的每一处都能在 `_setFrame` 侧找到消费者
    assert.match(page, /this\.sweepButton\.renderCostIcon\(this\._frameOf\(HJ_COST_ICON_PATH\)\);/);
    assert.match(page, /this\.gain1\.render\(this\._iconFrameOf\(snapshot, first \? first\.resId : 0\), perHourText\(first\)\);/);
});

test('⚠️ 奖励图标两支分流必须 direct import `common/RewardIcon`，**不许自己判** `item` / `roleProperty`', () => {
    const art = src('HangArt.ts');
    assert.doesNotMatch(art, /hjResolveRewardIconRef|resolveRewardIconRef/);
    const repository = src('HangRepository.ts');
    assert.match(repository, /import \{ resolveRewardIconRef \} from '\.\.\/common\/RewardIcon';/);
    assert.match(repository, /return resolveRewardIconRef\(goodsOf\(snapshot, resId\)\);/);
    // 唯一入口在 `common/RewardIcon.ts`；activity 不再转发图标解析。
    const layerArt = readFileSync('assets/script/app/activity/LayerActivityArt.ts', 'utf8');
    assert.doesNotMatch(layerArt, /from '\.\.\/common\/RewardIcon'|from '\.\.\/common\/ResTypes'|export const RESOURCE_ICON_ART_ROOT/);
});

test('页面：切页只换图 / 换数据，**不重建节点**；到 MAX 就停表', () => {
    const page = src('HangPage.ts');
    // 1s 心跳只刷进度条 + 时间
    assert.match(page, /private _tick\(\): void \{\s*this\._refreshTime\(\);\s*if \(this\._atMax\) this\.unschedule\(this\._tick\);/);
    assert.match(page, /if \(!this\._atMax\) this\.schedule\(this\._tick, TICK_SECONDS\);/);
    assert.match(page, /import \{ TICK_SECONDS \} from '..\/..\/core\/time\/TimeMs';/);
    // 🔴 `MAX` 角标必须**无条件写**，不许写成「只在翻转时写 `active`」：
    //    prefab 里 `MaxBadge._active` 烘的是 `true`（FGUI 原稿没写 `visible="false"`），
    //    首次 `_refreshTime()` 时 `atMax === _atMax === false` ⇒ 「只在翻转时写」会短路不写，
    //    于是**面板刚打开 MAX 就一直亮**（探针实测逮到，`maxBadgeActive === true` / `00:00:02`）。
    //    老端 `LayerHang.refreshTime()` 是每秒无条件 `tm("maxImg").visible = …`。
    assert.match(page, /this\._atMax = atMax;\s*this\.maxBadge\.active = atMax;/);
    assert.equal(/if \(atMax !== this\._atMax\)/.test(page), false,
        '`maxBadge.active` 不许写成「只在翻转时写」—— prefab 默认 `_active = true`，会短路成常亮');
    // 页面里不许 `instantiate`（节点全是 prefab 烘死的）
    assert.equal(/instantiate\(/.test(page), false, '页面不该自己造节点');
    // 关面板要停表
    assert.match(page, /protected onClose\(\): void \{\s*this\.unscheduleAllCallbacks\(\);/);
});

test('页面：事件订阅在 onInit 绑一次、onDestroy 解绑，不在 onOpen / onClose 反复处理', () => {
    const page = src('HangPage.ts');
    const initBody = /protected onInit\(\): void \{([\s\S]*?)\n    \}/.exec(page)?.[1] ?? '';
    const openBody = /protected async onOpen\(\): Promise<void> \{([\s\S]*?)\n    \}/.exec(page)?.[1] ?? '';
    const closeBody = /protected onClose\(\): void \{([\s\S]*?)\n    \}/.exec(page)?.[1] ?? '';
    const destroyBody = /onDestroy\(\): void \{([\s\S]*?)\n    \}/.exec(page)?.[1] ?? '';
    assert.ok(initBody && openBody && closeBody && destroyBody, '生命周期方法缺失');
    assert.match(initBody, /EventMgr\.instance\.on\(TerritoryViewEvent\.Command, this\._onTerritoryCommand, this\);/);
    assert.match(initBody, /EventMgr\.instance\.on\(TerritoryViewEvent\.Render, this\._onTerritoryRender, this\);/);
    assert.match(initBody, /this\._unsubscribeRole = subscribeRoleChange\(this, \(\) => \{ this\._refreshRoleState\(\); \}\);/);
    assert.equal(/offTarget|EventMgr\.instance\.on\(|subscribeRoleChange/.test(openBody), false,
        'onOpen 每次打开都会跑，订阅必须放 onInit');
    assert.equal(/offTarget|_unsubscribeRole/.test(closeBody), false,
        'onClose 不摘全局订阅，实例销毁时统一释放');
    assert.match(destroyBody, /this\._unsubscribeRole\?\.\(\);/);
    assert.match(destroyBody, /EventMgr\.instance\.offTarget\(this\);/);
    assert.match(destroyBody, /super\.onDestroy\(\);/);
});

test('🔴 `MAX` 角标：新稿无此元素 ⇒ prefab 默认隐藏，运行时由 `_refreshTime()` 无条件写', () => {
    // 2026-11 蓝湖稿没有 MAX 角标，节点保留但静态隐藏；`_refreshTime()` 仍无条件写 `active`，
    // 这样到 MAX 时还能按逻辑显示（要彻底删就同步删 `maxBadge` 属性）。
    assert.equal(node('Hang/MaxBadge')._active, false, '`MaxBadge` 新稿默认隐藏');
    const page = src('HangPage.ts');
    // `reload()` 里**不许**预置 `_atMax = false` 来掩盖：真正的修法是让 `_refreshTime()` 自己无条件写
    assert.equal(/this\._atMax = false;\s*this\._refreshTime\(\);/.test(page), false,
        '`reload()` 里不许靠预置 `_atMax = false` 掩盖 —— `_refreshTime()` 必须自己无条件写节点');
});

test('🔴 click 监听必须挂在**真挂了 `cc.Button` 的节点**上（挂错 = 死按钮，且一条错都不报）', () => {
    const page = src('HangPage.ts');
    const CLICK_BOUND: Readonly<Record<string, string>> = {
        claimButton: 'Hang/ClaimHitArea',
        monthCardBuy: 'Hang/MonthCardBar/BuyHitArea',
    };
    assert.match(page, /this\.header\.bindClose\(\(\) => this\._onTapClose\(\)\);/);
    assert.equal(hasCompType('Hang/TitleBg', 'cc.Sprite'), true, '`TitleBg` 上必须有木牌 Sprite');
    for (const [prop, path] of Object.entries(CLICK_BOUND)) {
        assert.match(page, new RegExp(`this\\.${prop}\\.on\\(Button\\.EventType\\.CLICK, this\\._onTap`),
            `${prop} 应当走 Button CLICK`);
        assert.equal(hasCompType(path, 'cc.Button'), true,
            `${path} 上必须有 cc.Button，否则 CLICK 永远不触发（静默死按钮）`);
    }
    // 两个子件也监听各自独立热区的 `Button.EventType.CLICK`
    for (const [path, script] of [
        ['Hang/SweepHitArea', 'HangSweepButton.ts'],
        ['Hang/GearSwitchHitArea', 'HangGearSwitch.ts'],
    ] as const) {
        assert.equal(hasCompType(path, 'cc.Button'), true, `${path} 上必须有 cc.Button`);
        assert.match(src(script), /this\.button\.node\.on\(Button\.EventType\.CLICK, this\._handleClick, this\);/);
    }
    // ⚠️ 例外（踩过）：月卡入口在 FGUI 原稿里是 `<loader id="n77_" name="taskBtn" …>` ——
    //    **不是按钮**，迁过来只有 `cc.Sprite`。老端也是手动开的触摸
    //    （`taskBtn.touchable = true; taskBtn.setClick(this.onClickMonthCard, this);`）
    //    ⇒ 必须走节点级 `Node.EventType.TOUCH_END`。写成 `Button.EventType.CLICK` 就是个死按钮：
    //    不报错、不弹窗、探针里表现为 `mcFound:false`。
    assert.equal(hasCompType('Hang/MonthCardBar/Entry', 'cc.Button'), false,
        '`Entry` 在 FGUI 里是 loader，prefab 里不该有 cc.Button（有了说明有人绕过生成器手改过）');
    assert.match(page, /this\.monthCardEntry\.on\(Node\.EventType\.TOUCH_END, this\._onTapMonthCard, this\);/);
    assert.equal(/this\.monthCardEntry\.on\(Button\.EventType\.CLICK/.test(page), false,
        '`Entry` 上没有 cc.Button，写成 Button CLICK 会静默失效');
});

test('⚠️ 征收不再走广告分支（占城协议没有「看广告换次数」）', () => {
    const page = src('HangPage.ts');
    // 常量保留：主线挂机（`BattleSweep`）那条链路后续还要用，别跟着删
    assert.match(page, /export const HJ_AD_PLAYBACK_AVAILABLE = false;/);
    // 占城征收 2026-11-09：领奖 / 扫荡都由服务端结算，客户端不再弹「免费次数用完，看广告 +1 次」
    assert.equal(/CommonTips\.open\(/.test(page), false, '征收页面不该再弹看广告二次确认');
    assert.equal(/_watchAdThenSweep|_confirmWatchAd/.test(page), false, '广告换次数链路已下线');
    assert.equal(/snapshot\.adRest > 0/.test(page), false, '广告次数分支已下线');
});

test('页面：领取 / 扫荡都发意图给领地 Controller，客户端不再自己判体力与时长', () => {
    const page = src('HangPage.ts');
    // 扫荡：500ms 防抖后发 `sweepChapter`
    assert.match(page, /const SWEEP_DEBOUNCE_MS = 500;/);
    assert.match(page, /if \(this\._lastSweepMs > 0 && now - this\._lastSweepMs < SWEEP_DEBOUNCE_MS\) return;/);
    // 🔴 倍率必须随意图带走（协议 `optional uint32 times = 3`）：
    //    只改角标文案、请求仍发 1 倍，是「界面变了但没生效」里最难发现的一种（零报错）。
    //    ⚠️ 意图 kind 统一走 `TerritoryIntent` 枚举（本文件曾按字面量 'sweepChapter' 断言，枚举化后一直红）。
    assert.match(page, /intent: \{ kind: TerritoryIntent\.SweepChapter, times: sweepTimesOf\(this\._gearIndex\) \}/);
    // 领取：发 `claimIdleRewards`，奖励由服务端 `tlCmdGoods` 决定
    assert.match(page, /EventMgr\.instance\.emit\(TerritoryUiEvent\.Intent, \{ intent: \{ kind: TerritoryIntent\.ClaimIdleRewards \} \}\);/);
    // 体力校验 / 「满 1 小时」本地判据全部下线（结算口径在服务端）
    assert.equal(/_hasEnoughEnd/.test(page), false, '体力校验属主线挂机，占城扫荡由服务端扣');
    assert.equal(/canClaim\(this\._elapsed\(\)\)/.test(page), false, '本地不再拦「不满 1 小时」');
    // 2026-11-11 口径变更：倍率对所有玩家开放 ⇒ 不再有「激活月卡后解锁功能」这道拦截
    assert.equal(/monthCardLockTip/.test(page), false, '倍率切换不再受月卡限制（协议已带 times）');
    assert.equal(/hasUnlimited\) this\._gearIndex/.test(page), false, 'reload 不再把档位复位成 1 倍');
});

test('⚠️ AdCountText 吃的是 `CmdRole.sweepTimes`，扫荡成功后必须重读（回包不带次数）', () => {
    const repository = src('HangRepository.ts');
    // 读：CmdRole 第一行的 sweepTimes（今日已用次数）
    assert.match(repository, /export function readRoleState\(\): IHangRoleState \| null/);
    assert.match(repository, /sweepTimes: row\.sweepTimes/);
    // 用：三个分支（无限 / 看广告 / 剩余）都由它决定，剩余是 `freeTimes - sweepTimes`
    assert.match(repository, /switch \(adCountBranchOf\(snapshot\)\)/);
    assert.match(repository, /adLeftOf\(snapshot\), snapshot\.sweepFreeTimes/);

    const page = src('HangPage.ts');
    assert.match(page, /this\.adCountLabel\.string = adCountTextOf\(snapshot, snapshot\.adRest, snapshot\.adLimit\);/);
    // 🔴 刷新源①：订阅 `CmdRole` 缓存推送（服务端一推就到），`onInit` 订阅 / `onDestroy` 退订
    assert.match(repository, /CacheMgr\.instance\.setEventUpdate\('CmdRole', caller, callback\)/);
    assert.match(repository, /removeEventCaller\('CmdRole', caller\)/);
    assert.match(page, /this\._unsubscribeRole = subscribeRoleChange\(this, \(\) => \{ this\._refreshRoleState\(\); \}\);/);
    assert.match(page, /this\._unsubscribeRole\?\.\(\);/);
    // 🔴 刷新源②：扫荡 rsp 只有 `succ` + `tlCmdGoods`，次数只能靠推送 ⇒ 收到 rewards 再重读一次兜底
    assert.match(page, /this\._refreshRoleState\(\);/);
    assert.match(page, /const role = readRoleState\(\);/);
    // 读不到（离线）保留旧值，绝不把次数写成 0（会让「今日剩余」跳回满、免费角标重新亮）
    assert.match(page, /if \(!role\) return;/);
    // ⚠️ 曾经写成「起点没变 ⇒ 整个回调早退」，把次数刷新一起跳掉了
    assert.equal(
        /if \(next === null \|\| next === this\._startMs\) return;/.test(page),
        false,
        '`_onTerritoryCommand` 不能因为 `idleTime` 没变就整段返回（会跳过次数刷新）',
    );
});

test('产出奖励区用 levelInfo.idleReward（已通关最高关卡），不是老 guankaReward', () => {
    const page = src('HangPage.ts');
    // 数据源：与扫荡同一个纯函数（`findHighestPassedTerritoryLevel`）
    assert.match(page, /import \{ findHighestPassedTerritoryLevel \} from '\.\.\/territory\/model\/TerritoryStageBinding';/);
    assert.match(page, /findHighestPassedTerritoryLevel\(map\.sites, stageByCell, progress\)/);
    assert.match(page, /target\.stage\.idleRewards/);
    assert.match(page, /private _displayRewards\(snapshot: IHangSnapshot\): readonly IHjReward\[\]/);

    // 🔴 收益条 / 网格 / 预加载三处都必须走 `_displayRewards`：
    //    `mergedRewards`（老表 guankaReward）只允许当**回落分支**出现一次。
    //    直接读它的次数 > 1 ⇒ 有一处没换源，界面会出现「收益条说 16/h、格子却是另一关的图」。
    // 先剥注释：字段说明里会提到 `snapshot.mergedRewards`，那是文档不是代码
    const code = page
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\/\/[^\n]*$/gm, '');
    const direct = code.match(/snapshot\.mergedRewards/g) ?? [];
    assert.equal(direct.length, 1,
        `只允许 _displayRewards 的回落分支读 mergedRewards，实际 ${direct.length} 处`);
    assert.match(page, /const rewards = this\._displayRewards\(snapshot\);/);
    assert.match(page, /for \(const reward of \[rewardAt\(rewards, 0\), rewardAt\(rewards, 1\)\]\)/);

    // Render 订阅（数据随领地状态变化）+ 打开时补一帧
    assert.match(page, /EventMgr\.instance\.on\(TerritoryViewEvent\.Command, this\._onTerritoryCommand, this\);/);
    assert.match(page, /EventMgr\.instance\.on\(TerritoryViewEvent\.Render, this\._onTerritoryRender, this\);/);
    assert.match(page, /EventMgr\.instance\.emit\(TerritoryUiEvent\.Ready\);/);

    // 奖励缓存键必须包含数量：连续关卡的 resId 顺序相同、数量递增
    assert.match(page, /\$\{reward\.resId\}:\$\{reward\.number\}/);
    // 挂机起点与上限统一吃领地 Render 快照，与 HUD 同源
    assert.match(page, /const \{ map, progress, stageByCell, idleRewardStartedAt, idleRewardMaxHours \} = event\.state;/);
    assert.match(page, /this\._syncTerritoryIdle\(idleRewardStartedAt, idleRewardMaxHours\);/);
    assert.match(page, /maxHours \* TERRITORY_IDLE_REWARD_INTERVAL_MS/);
    assert.match(page, /this\.progressBar\.progress = idleProgress01\(elapsed, this\._idleMaxMs\);/);
    assert.match(page, /this\.timeLabel\.string = formatHms\(idleCappedMs\(elapsed, this\._idleMaxMs\)\);/);
    assert.match(page, /const atMax = idleReachedMax\(elapsed, this\._idleMaxMs\);/);
    assert.match(page, /private _isActiveContext\(context: PopupOpenContext \| null\): boolean/);
    assert.match(page, /if \(!this\._isActiveContext\(context\)\) return;/);
});

test('⚠️ 界面文案的唯一入口是 `HJ_TEXTS`（页面里不许再写中文字面量）', () => {
    const page = src('HangPage.ts');
    // 2026-11-11：倍率不再受月卡限制 ⇒ 页面里最后一句中文提示（`monthCardLockTip`）随之下线，
    // 页面已经**不需要** `HJ_TEXTS / hjFormat`。所以不再要求这两行 import 存在；
    // 真正的守卫是下面那条「代码里不许出现中文界面文案字面量」——它一条都没放松。
    // 2026-12-15：条读「本小时」、字读「累计」——`progress` 走 `idleProgress01`，时间仍是 `formatHms`
    assert.match(page, /this\.timeLabel\.string = formatHms\(idleCappedMs\(elapsed, this\._idleMaxMs\)\);/);
    assert.match(page, /this\.adCountLabel\.string = adCountTextOf\(snapshot, snapshot\.adRest, snapshot\.adLimit\);/);
    assert.match(page, /this\.monthCardPriceLabel\.string = monthCardPriceTextOf\(snapshot\);/);
    // 去掉注释与 `@property({ tooltip: '…' })` 后再粗筛中文字面量（tooltip 是编辑器里看的，不算界面文案）
    const codeOnly = page
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\/\/[^\n]*$/gm, '')
        .replace(/@property\(\{[\s\S]*?\}\)/g, '');
    const chineseLiterals = (codeOnly.match(/'[^'\n]*[\u4e00-\u9fa5][^'\n]*'/g) ?? [])
        .filter((literal) => !literal.startsWith("'[Hang]"));
    assert.deepEqual(
        chineseLiterals,
        [],
        `页面里出现了中文界面文案字面量 —— 应当收敛进 HJ_TEXTS：${chineseLiterals.join(', ')}`,
    );
    assert.ok(codeOnly.includes('adCountTextOf'), '去掉注释后应当还剩下代码文本');
});

test('⚠️ 入口：征收**不走** open.url 路由（老端走跳转 `JUMP_TYPE.HANG = 9`），别往白名单里塞', () => {
    // 路径口径：单测一律从工程根跑 ⇒ 隔壁的 `doc/`（策划表）与 `client/`（老端）都是 `../`。
    // `../doc/…` 在本仓已有先例（`tests/zcds-model.test.ts` 的 `readPvpRef`）；`../client/…`
    // 同理 —— 两者都在 `D:/City1001/` 这一级，读不到就应当**响亮地失败**（而不是静默跳过）。
    // ── 正向：老端出处逐条对源文件，不是靠印象 ─────────────────────────────
    const modelJump = readFileSync('../client/assets/script/app/game/model/jump/ModelJump.ts', 'utf8');
    const old = /HANG = (\d+),/.exec(modelJump);
    assert.ok(old, '老端 `ModelJump.ts` 里应有 `HANG = <n>,`');
    assert.equal(Number(old![1]), 9, '老端 `JUMP_TYPE.HANG = 9`');
    assert.match(modelJump, /\/\/征收/, '老端这两行是有 `//征收` 注释的');
    const viewJump = readFileSync('../client/assets/script/app/game/ctrl/jump/ViewJump.ts', 'utf8');
    assert.match(viewJump, /case JUMP_TYPE\.HANG:[\s\S]{0,80}CtrlMgr\.CtrlHang\.openLayerHang\(\)/);
    const ctrlHang = readFileSync('../client/assets/script/app/game/ctrl/hang/CtrlHang.ts', 'utf8');
    assert.match(ctrlHang, /openLayerHang\(\)/);
    assert.match(ctrlHang, /this\.LayerHang\.load\(\);/);
    // 另一处老端入口：战斗选关面板上的按钮
    assert.match(
        readFileSync('../client/assets/script/app/game/fguiExtend/GObjChapterSelect.ts', 'utf8'),
        /CtrlHang\.openLayerHang\(\)/,
    );

    // ── 常量：⚠️ **不能 import**（`HangRepository` 拖进 `CacheMgr` → `cc`，Node 里跑不了）
    //    所以既能读源码、又能和老端源文件交叉验证：本工程的值必须 == `ModelJump` 里的值。
    const own = /export const HJ_JUMP_TYPE_HANG = (\d+);/.exec(src('HangRepository.ts'));
    assert.ok(own, '`HangRepository` 里应有 `export const HJ_JUMP_TYPE_HANG = <n>;`');
    assert.equal(Number(own![1]), Number(old![1]), '本工程常量必须等于老端 `JUMP_TYPE.HANG`');
    assert.equal(Number(own![1]), 9);

    // ── 反向：策划源表与工程表里都没有 `LayerHang` 行（这是「不登记」的硬依据）──
    const sourceOpen = readFileSync('../doc/塔防数据配置/json/client/open.json', 'utf8');
    assert.equal(/LayerHang/.test(sourceOpen), false, '策划源表 open.json 里出现了 LayerHang —— 结论要重核，可以登记了');
    const engineOpen = readFileSync('assets/remoteRef/open.json', 'utf8');
    assert.equal(/LayerHang/.test(engineOpen), false, '工程 open.json 里出现了 LayerHang —— 结论要重核');

    // ── 反向：两张路由表都不许出现 hang（登记了会打破「白名单 ⊆ open.json」守卫）──
    const route = readFileSync('assets/script/app/main/MainEntranceRoute.ts', 'utf8');
    const list = readFileSync('assets/script/app/main/MainEntranceList.ts', 'utf8');
    assert.equal(/hang/i.test(route), false, '征收不是 open.url 入口 ⇒ 路由白名单不该出现 hang');
    assert.equal(/HangPage/.test(list), false, '征收不是 open.url 入口 ⇒ 类映射不该出现 HangPage');
    // 反向的守卫本身必须在（它才是「有人顺手登记」的报警器）
    const routeTest = readFileSync('tests/main-entrance-route.test.ts', 'utf8');
    assert.match(routeTest, /白名单里每个 url 都必须真的出现在 open\.json 里/);
    assert.match(routeTest, /routedEntranceUrls\(\)\.filter\(\(url\) => !allUrls\.has\(url\)\)/);
});

// ============================================================
// E. 文案表
// ============================================================

test('`HJ_TEXTS`：蓝湖稿静态文案与 `mL.json` 原文逐条对上', () => {
    // FGUI `组件_挂机_界面.xml` / 子组件 XML 的 `text` 属性（静态文案的权威）
    assert.equal(HJ_TEXTS.title, '征收奖励');
    assert.equal(HJ_TEXTS.barLabel, '已征收');
    assert.equal(HJ_TEXTS.rewardTitle, '征收奖励');
    assert.equal(HJ_TEXTS.quickTitle, '快速征收');
    assert.equal(HJ_TEXTS.claimTitle, '领取');
    assert.equal(HJ_TEXTS.monthCardPriceFallback, '30元');
    assert.equal(HJ_TEXTS.monthCardHint, '购买后征收不限次数');
    assert.equal(HJ_TEXTS.maxTimeHint, '当天最长征收8个小时');
    assert.equal(HJ_TEXTS.monthCardLabel, '月卡');
    assert.equal(HJ_TEXTS.monthCardTitle, '福利月卡');

    // `mL.json`（新工程 `assets/remoteRef/mL.json`）
    assert.equal(HJ_TEXTS.dayLeftTime, '今日剩余 ({0}/{1})');
    assert.equal(HJ_TEXTS.dayWatchTime, '今日看广告次数:{0}/{1}');
    assert.equal(HJ_TEXTS.unlimitedTime, '无限征收');
    assert.equal(HJ_TEXTS.fullOneHour, '挂机满一小时可领取');
    assert.equal(HJ_TEXTS.claimSuccess, '领取成功');
    assert.equal(HJ_TEXTS.monthCardInEffect, '月卡还在有效期内，暂不可重复购买');
    assert.equal(HJ_TEXTS.adConfirmContent, '免费扫荡次数已用完，是否观看广告增加1次扫荡机会？(每日最多加{0}/{1}次)');
    assert.equal(HJ_TEXTS.adConfirmWatch, '立即观看');
    assert.equal(HJ_TEXTS.sweepError, '当前关卡不能扫荡');
    assert.equal(HJ_TEXTS.sweepTimesEnough, '每天只能扫荡%s次', '⚠️ 占位是 %s 不是 {0}');

    // Demo3.8 自备
    assert.equal(HJ_TEXTS.offlineTip, '网络未连接');
    assert.equal(HJ_TEXTS.failedTip, '操作失败，请稍后再试');
    assert.equal(HJ_TEXTS.adUnavailable, '广告暂未接入');
    // ⚠️ `TabGiftMonth_Lock` 新工程 mL.json 里**没有**（老端 id=601）⇒ 只能作为常量新增
    assert.equal(HJ_TEXTS.monthCardLockTip, '激活月卡后解锁功能');
    const ml = readFileSync('assets/remoteRef/mL.json', 'utf8');
    assert.equal(ml.includes('激活月卡后解锁功能'), false, '新工程 mL.json 不该有这条 —— 有的化就该改成读表');
});

test('两套占位符口径：`hjFormat` 认 `{n}`、`hjFormatPercent` 认 `%s`', () => {
    assert.equal(hjFormat(HJ_TEXTS.dayLeftTime, 2, 3), '今日剩余 (2/3)');
    assert.equal(hjFormat(HJ_TEXTS.priceTemplate, 30), '30元');
    assert.equal(hjFormat('a{0}b{1}c', 1, 2), 'a1b2c');
    // 越界的占位符原样保留（不是空串）
    assert.equal(hjFormat('a{0}b{5}', 1), 'a1b{5}');
    assert.equal(hjFormat('no placeholder', 1), 'no placeholder');
    // `%s` 一套（从前往后逐个吃参数）
    assert.equal(hjFormatPercent(HJ_TEXTS.sweepTimesEnough, 5), '每天只能扫荡5次');
    assert.equal(hjFormatPercent('a%sb%sc', 1, 2), 'a1b2c');
    assert.equal(hjFormatPercent('a%sb%sc', 1), 'a1b%sc');
    assert.equal(hjFormatPercent('no placeholder', 1), 'no placeholder');
    // 两套互不干扰
    assert.equal(hjFormat(HJ_TEXTS.sweepTimesEnough, 5), HJ_TEXTS.sweepTimesEnough);
    assert.equal(hjFormatPercent(HJ_TEXTS.dayLeftTime, 2, 3), HJ_TEXTS.dayLeftTime);
});

test('文案表的键集合稳定（增删键要让每条用途都还有人用）', () => {
    const keys = Object.keys(HJ_TEXTS);
    // 至少覆盖这些用途
    for (const key of [
        'title', 'barLabel', 'rewardTitle', 'maxTimeHint', 'monthCardHint',
        'quickTitle', 'claimTitle', 'monthCardPriceFallback', 'priceTemplate',
        'dayLeftTime', 'dayWatchTime', 'unlimitedTime', 'fullOneHour', 'claimSuccess',
        'monthCardInEffect', 'monthCardLockTip', 'adConfirmContent', 'adConfirmWatch',
        'sweepError', 'sweepTimesEnough', 'offlineTip', 'failedTip', 'adUnavailable',
    ]) {
        assert.ok(keys.includes(key), `HJ_TEXTS 缺 ${key}`);
    }
    // 页面 / 仓库引用到的键都必须存在（防改名漏改）
    const page = src('HangPage.ts');
    for (const match of page.matchAll(/HJ_TEXTS\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        assert.ok(keys.includes(match[1]!), `HangPage 引用了不存在的 HJ_TEXTS.${match[1]}`);
    }
    const repository = src('HangRepository.ts');
    for (const match of repository.matchAll(/HJ_TEXTS\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        assert.ok(keys.includes(match[1]!), `HangRepository 引用了不存在的 HJ_TEXTS.${match[1]}`);
    }
    // 字面量联合类型
    const texts = src('HangTexts.ts');
    assert.match(texts, /export type HangTextKey = keyof typeof HJ_TEXTS;/);
});

// ============================================================
// F. 主界面「征收」入口（HUD，**不是** open.json 入口）
// ============================================================
//
// 主城 BottomHud 左下角金币车复用原挂机入口组件。
// 此处守卫打开接线、整体命中区、原视觉位置、累计时长，以及旧节点确实被删除。

const ARENA_PATH = assetPath('ui/main/ArenaRoot.prefab');

/** `HangEntryButton.ts.meta` 的 uuid 压缩出来的 cid（`compressUuid` 定义在 C 段）。 */
const ENTRY_CID = '10ef5PuHu1JN556yrBvqD60';

/**
 * 入口子树的根路径。
 *
 * ⚠️ 节点表的 key **带根名**（与 Hang 那边的 `Hang/PopBg` 同一口径）—— 写成裸 `HangEntry`
 * 会「一层都没匹配上」，症状是每条用例都报「里没有节点 HangEntry」。
 */
const ENTRY = 'ArenaRoot/BottomHud/HangRewardEntry';

/** `ENTRY` 下的子节点路径。 */
function entryChild(name: string): string {
    return `${ENTRY}/${name}`;
}

const ARENA = JSON.parse(readFileSync(ARENA_PATH, 'utf8')) as Array<Record<string, unknown>>;

/**
 * ⚠️ 嵌套 prefab 实例在本文件里只是「带 `_parent` + `_prefab` 的**桩**」：**没有 `_children` /
 * `_layer`**（技能 §6.1.1）。把它们算进节点表会连报假警报 ⇒ 判据 = 是否带 `_children` 数组。
 */
const ARENA_NODES = ARENA.filter((entry) => entry && entry.__type__ === 'cc.Node' && Array.isArray(entry._children));

const ARENA_BY_PATH = new Map<string, Record<string, unknown>>();
{
    const byId = new Map<number, Record<string, unknown>>();
    ARENA.forEach((entry, index) => {
        if (entry && entry.__type__ === 'cc.Node') byId.set(index, entry);
    });
    for (const n of ARENA_NODES) {
        const parts: string[] = [];
        let cursor: Record<string, unknown> | undefined = n;
        while (cursor) {
            parts.unshift(String(cursor._name));
            const parent = cursor._parent as { __id__: number } | null;
            cursor = parent ? byId.get(parent.__id__) : undefined;
        }
        ARENA_BY_PATH.set(parts.join('/'), n);
    }
}

function aNode(path: string): Record<string, unknown> {
    const hit = ARENA_BY_PATH.get(path);
    assert.ok(hit, `${ARENA_PATH} 里没有节点 ${path}`);
    return hit!;
}

function aCompsOf(path: string): Array<Record<string, unknown>> {
    return ((aNode(path)._components as Array<{ __id__: number }>) ?? []).map((ref) => ARENA[ref.__id__]!);
}

function aCompOfType(path: string, type: string): Record<string, unknown> {
    const hit = aCompsOf(path).find((comp) => comp && comp.__type__ === type);
    assert.ok(hit, `${path} 上没挂 ${type}`);
    return hit!;
}

function aHasCompType(path: string, type: string): boolean {
    return aCompsOf(path).some((comp) => comp && comp.__type__ === type);
}

function aSizeOf(path: string): { w: number; h: number } {
    const size = aCompOfType(path, 'cc.UITransform')._contentSize as { width: number; height: number };
    return { w: size.width, h: size.height };
}

/** 浮点相等的容差比较（`lpos` 里有 90.26548672566372 这种值）。 */
function sameNum(a: number, b: number): boolean {
    return Math.abs(a - b) < 1e-9;
}

test('金币车接管挂机奖励入口，旧 HangEntry 节点与重复组件被移除', () => {
    assert.equal(ARENA_NODES.some((node) => node._name === 'HangEntry'), false);
    assert.equal(ARENA.filter((entry) => entry.__type__ === ENTRY_CID).length, 1);
    assert.deepEqual(
        ((aNode(ENTRY)._children as Array<{ __id__: number }>)).map((ref) => ARENA[ref.__id__]!._name),
        ['HangIcon', 'HangBg', 'HangTime', 'RedDot'],
    );
    assert.equal(aNode(ENTRY)._active, true, '初始激活才能执行 onLoad 并判断挂机解锁状态');
    assert.equal(aNode(entryChild('RedDot'))._active, false);
});

test('金币车整体有按钮与挂机入口组件，图标和时间共享点击区', () => {
    const meta = JSON.parse(readFileSync('assets/script/app/hang/HangEntryButton.ts.meta', 'utf8')) as { uuid: string };
    assert.equal(compressUuid(meta.uuid), ENTRY_CID);
    assert.deepEqual(aCompsOf(ENTRY).map((component) => component.__type__), [
        'cc.UITransform', 'cc.Button', ENTRY_CID,
    ]);
    assert.deepEqual(aSizeOf(ENTRY), { w: 150, h: 160 });
    assert.equal(aCompOfType(ENTRY, 'cc.Button')._interactable, true);
    for (const name of ['HangIcon', 'HangBg', 'HangTime', 'RedDot']) {
        assert.equal(aNode(entryChild(name))._layer, 33554432);
    }
    assert.equal(aNode(ENTRY)._layer, 33554432);
    assert.equal(ARENA.some((entry) => String(entry.__type__).includes('Missing')), false);
});

test('分组后金币车、底板与时间保持蓝湖位置，并完整落在按钮范围内', () => {
    const root = aNode(ENTRY)._lpos as { x: number; y: number };
    const expected: ReadonlyArray<readonly [string, number, number, number, number]> = [
        ['HangIcon', -279.5, 156.5, 125, 111],
        ['HangBg', -280, 100.5, 122, 23],
        ['HangTime', -281, 104, 110, 30],
    ];
    for (const [name, x, y, width, height] of expected) {
        const position = aNode(entryChild(name))._lpos as { x: number; y: number };
        assert.ok(sameNum(root.x + position.x, x), `${name} 横向位置变化`);
        assert.ok(sameNum(root.y + position.y, y), `${name} 纵向位置变化`);
        assert.deepEqual(aSizeOf(entryChild(name)), { w: width, h: height });
        assert.ok(Math.abs(position.x) + width / 2 <= 75, `${name} 超出横向点击范围`);
        assert.ok(Math.abs(position.y) + height / 2 <= 80, `${name} 超出纵向点击范围`);
    }
    for (const name of ['HangIcon', 'HangBg']) {
        const sprite = aCompOfType(entryChild(name), 'cc.Sprite');
        assert.ok(sprite._spriteFrame, `${name} 必须保留现有主界面美术`);
        assert.equal(sprite._isTrimmedMode, false);
    }
});

test('挂机组件绑定新金币车与计时 Label，红点指向通用 RedDot 组件', () => {
    const script = aCompOfType(ENTRY, ENTRY_CID);
    const deref = (value: unknown): Record<string, unknown> => ARENA[(value as { __id__: number }).__id__]!;
    assert.equal(deref(script.shakeNode), aNode(entryChild('HangIcon')));
    const dot = deref(script.redDot);
    assert.equal(dot.__type__, '5fa5aSCCTRI/Y8zkguS79+z', '红点必须指向通用 RedDot 组件');
    assert.equal(deref(dot.node), aNode(entryChild('RedDot')));
    const label = deref(script.timeLabel);
    assert.equal(label.__type__, 'cc.Label', '必须绑定组件，不能误绑定到节点');
    assert.equal(deref(label.node), aNode(entryChild('HangTime')));
});

test('新入口累计时长使用黄色 24 号字，保持单行并从零初始化', () => {
    const label = aCompOfType(entryChild('HangTime'), 'cc.Label');
    assert.equal(label._string, '00:00:00');
    assert.equal(label._fontSize, 24);
    assert.deepEqual(label._color, { __type__: 'cc.Color', r: 250, g: 184, b: 3, a: 255 });
    assert.equal(label._overflow, 2);
    assert.equal(label._enableWrapText, false);
});

test('⚠️ `HangEntryButton` 源码口径（它 import `cc` ⇒ 只能读文本）', () => {
    // ⚠️ 先剥注释：文件头/函数体注释里**故意**写了反例（如 `if (v !== this._visible)`），
    //    不剥就会把「举的反例」当成「真写了」。
    const code = src('HangEntryButton.ts')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\/\/[^\n]*$/gm, '')
        .replace(/@property\(\{[\s\S]*?\}\)/g, '');
    assert.ok(code.includes('applySnapshot'), '剥完注释应当还剩下代码文本（不然下面的断言全是假绿）');

    // 征收入口不再依赖旧主线通关；计时消费领地快照。
    assert.doesNotMatch(code, /sweetLevel|hangRepository/);
    // 🔴 无条件写（规则 82）：prefab 烘的是 `true`（见上一条），写成「只在翻转时写」就会
    //    因为「新值 === 缓存初值」短路 ⇒ 新号永久停在可见态。
    assert.match(code, /this\.node\.active = true;/);
    assert.equal(/this\._visible\b/.test(code), false, '不许引入「上一次的可见性」缓存字段 —— 那就是「只在翻转时写」');

    // ---- ② 点击：挂在金币车容器的 cc.Button 上，覆盖图标和时间 ----
    assert.match(code, /this\.node\.getComponent\(Button\)/);
    assert.match(code, /this\.node\.on\(Button\.EventType\.CLICK, this\.onClick, this\);/);
    // 2026-11-09：点入口**只开弹窗**，领奖 / 扫荡都在弹窗里按按钮触发
    assert.match(code, /void HangPage\.open\(\{\}\);/);
    assert.equal(/claimIdleRewards/.test(code), false, '入口不许自己发领奖意图（会变成「点一下就静默领掉」）');
    assert.match(code, /EventMgr\.instance\.on\(TerritoryViewEvent\.Render, this\.applySnapshot, this\);/);

    // ---- ③ 规则 71：`onDestroy` 里**禁** `off(`（会抛 TypeError 并中断销毁链）----
    const destroy = /protected onDestroy\(\): void \{([\s\S]*?)\n {4}\}/.exec(code);
    assert.ok(destroy, '没抓到 `onDestroy` 函数体');
    assert.equal(/\.off\(/.test(destroy![1]!), false, '规则 71：`onDestroy` 里 off 会抛 TypeError 并中断销毁链');
    assert.equal(/\.unschedule(?:AllCallbacks)?\(/.test(destroy![1]!), false,
        'Cocos 在 Component._onPreDestroy() 里已统一停表，onDestroy 不需要再手停');
    assert.match(destroy![1]!, /this\._stopShake\(\);/);
    assert.match(destroy![1]!, /EventMgr\.instance\.offTarget\(this\);/);

    // ---- ④ 摇摆：FGUI `t0` = `0 → +8° → −8° → 0`，每段 12 帧 @60fps = 0.2s ----
    assert.match(code, /export const HJ_ENTRY_SHAKE_SEGMENT_SECONDS = 0\.2;/);
    assert.match(code, /export const HJ_ENTRY_SHAKE_DEG = 8;/);
    assert.match(code, /export function hangEntryShakeDegrees\(elapsed: number\): number/);
    assert.match(code, /target\.setRotationFromEuler\(0, 0, hangEntryShakeDegrees\(this\._shakeElapsed\)\);/);
    assert.equal(/\btween\s*\(/.test(code), false, '摇摆走 update(dt) + 纯函数，不再用 tween');
    assert.match(code, /if \(this\._shaking\) return;/, '`_startShake` 必须幂等');
    // ⚠️ `_stopShake` 里必须判 `isValid`：销毁期 `setRotationFromEuler` 抛了会中断销毁链
    const stop = /private _stopShake\(\): void \{([\s\S]*?)\n {4}\}/.exec(code);
    assert.ok(stop, '没抓到 `_stopShake` 函数体');
    assert.match(stop![1]!, /if \(!target\?\.isValid\) return;/);
    assert.match(stop![1]!, /target\.setRotationFromEuler\(0, 0, 0\);/);

    // ---- ⑤ 计时：起点 `lastIdleRewardTimeMs || now`、每秒一跳、到顶停表 ----
    assert.match(code, /this\._startMs = state\.idleRewardStartedAt;/);
    assert.match(code, /state\.idleRewardMaxHours \* TERRITORY_IDLE_REWARD_INTERVAL_MS/);
    assert.match(code, /this\.schedule\(this\._tick, 1\);/);
    assert.match(code, /this\.timeLabel\.string = formatHms\(Math\.min\(elapsed, this\.maxMs\)\);/);
    assert.match(code, /if \(elapsed >= TERRITORY_IDLE_REWARD_INTERVAL_MS\) \{/);
    assert.match(code, /if \(elapsed >= this\.maxMs\) this\.unschedule\(this\._tick\);/);
    // 不可领取时不许留 tween 在跑（否则一直摇）
    assert.match(code, /\} else \{[\s\S]{0,40}this\._stopShake\(\);/);

    // ---- ⑥ 红点：本轮**不**点亮（照老端）----
    assert.match(code, /setRedDot\(visible: boolean\): void \{/);
    assert.equal(/this\.redDot\.active = true/.test(code), false, '老端从不点亮入口红点 ⇒ 不许无条件点亮');
});

test('⚠️ 入口**不**登记路由白名单（HUD ≠ `open.json` 入口行）', () => {
    // D 段那条从**源码文本**钉；这里从**函数口径**再钉一次，
    // 免得有人把它当成 `EntranceLayer` 的一员顺手登记进去
    // （登记了会打破 `tests/main-entrance-route.test.ts` 的「白名单 ⊆ open.json」守卫）。
    assert.equal(resolveEntranceRoute('LayerHang').kind, 'none');
    assert.equal(isEntranceUrlRouted('LayerHang'), false);
    assert.equal(routedEntranceUrls().some((url) => /hang/i.test(url)), false);
});

test('`ArenaRoot.prefab` 无空洞、无越界 `__id__`、`fileId` 长度统一 22', () => {
    const holes = ARENA.map((entry, index) => (entry ? -1 : index)).filter((index) => index >= 0);
    assert.deepEqual(holes, [], `有空洞：${holes.join(', ')}`);

    const REF_KEYS = ['_parent', '_children', '_components', '_prefab', 'node', 'data', '__prefab'];
    let refs = 0;
    const check = (value: unknown, where: string): void => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            value.forEach((item, index) => check(item, `${where}[${index}]`));
            return;
        }
        const record = value as Record<string, unknown>;
        const id = record.__id__;
        if (typeof id === 'number') {
            refs++;
            assert.ok(id >= 0 && id < ARENA.length, `${where} 的 __id__ ${id} 越界`);
            assert.ok(ARENA[id], `${where} 的 __id__ ${id} 指向空洞`);
            return;
        }
        for (const key of Object.keys(record)) {
            if (key.startsWith('__') && key !== '__prefab') continue;
            check(record[key], `${where}.${key}`);
        }
    };
    ARENA.forEach((entry, index) => {
        for (const key of REF_KEYS) check((entry ?? {})[key], `#${index}.${key}`);
    });
    assert.ok(refs > 300, `引用数太少（${refs}），说明没走全`);

    // ⚠️ 嵌套 prefab 实例根有**独立作用域**，它的 `fileId` 与宿主内其它节点可以重复 ⇒ 要跳过
    //    （判据：`cc.PrefabInfo.instance` 非空 = 实例根）
    const infos = ARENA.filter((e) => e && e.__type__ === 'cc.PrefabInfo');
    const own = infos.filter((e) => !e.instance);
    assert.equal(own.length, ARENA_NODES.length, '每个**自有**节点一个 `cc.PrefabInfo`');
    const fids = own.map((e) => String(e.fileId));
    assert.equal(new Set(fids).size, fids.length, '自有节点的 `PrefabInfo.fileId` 有重复');
    // 规则 11：`cc.CompPrefabInfo.fileId` 必须 22 位（LCG 取低位会周期重复）
    for (const info of ARENA.filter((e) => e && e.__type__ === 'cc.CompPrefabInfo')) {
        assert.equal(typeof info.fileId, 'string');
        assert.equal((info.fileId as string).length, 22, `CompPrefabInfo.fileId 长度异常：${String(info.fileId)}`);
    }
});
