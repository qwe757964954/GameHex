/**
 * `open` 表「解锁条件」的**同步**查询入口。
 *
 * 与 `FeatureUnlock`（纯判定）分开：这一层碰全局 ref 缓存、`CmdBattleLevel` 与领地存档，
 * 给「不允许 await」的场合用（战斗内 HUD 建屏是同步的，见 `ZCGame.createGame`）。
 *
 * 关卡进度是**双口径**（主线 ∪ 领地），见 `featurePlayerState`：玩家实际在领地地图上推关，
 * 只认主线 `CmdBattleLevel` 会让打过的功能永远锁着。
 *
 * 读不到表 / 读坏了 ⇒ 一律当「已解锁」：多显示一个按钮只是多一个不可用的东西，
 * 少显示会把玩家氪出来的功能藏掉，后者是真事故。
 */

import { LEVEL_INFO_TABLE, OPEN_TABLE } from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { createTerritorySaveStore, readTerritorySaveOwner } from '../territory/application/TerritorySaveStoreAdapter';
import { CacheMgr } from '../cache/CacheMgr';
import { isLevelPassed } from './BattleLevelPassed';
import { isChapterEntryVisible } from './ChapterEntryGate';
import {
    findOpenRowByUrl,
    isLevelPassedAnywhere,
    resolveFeatureLock,
    TERRITORY_LEVEL_ID_BASE,
    type FeatureLockState,
    type FeatureOpenRow,
    type LevelStageLookup,
    type LevelStagePos,
} from './FeatureUnlock';
import { FEATURE_URL } from './MainFeatureKeys';
import { EMPTY_ENTRANCE_PLAYER_STATE, indexOpenRowsByRefId, type EntrancePlayerState } from './MainEntranceVisible';
import {
    planFeatureUnlockPopups,
    type FeatureUnlockPopupContent,
    type FeatureUnlockPopupRow,
} from './FeatureUnlockPopup';
import { readRoleRow } from './MainRoleRow';
import { toCount } from '../net/RequestGuard';

/**
 * 领地存档里的两份账号级进度：**已通关**与**已激活**的关卡（跨章节）。
 *
 * 这是玩家在 Demo3.8 里**真正推关**留下的记录：章节地图的 `stage`/`boss` 格打完就占领，
 * `MainPage` 每帧把 `isAreaPassed` 的关卡 id 落盘到这里。服务端对据点不写 `CmdBattleLevel`，
 * 所以只看主线表永远看不到这批进度（见 `isLevelPassedAnywhere`）。
 *
 * 「激活」比「通关」早一整场战斗（花银币翻开地块就算），`territoryLevelActivated` 条件走它；
 * 两个集合不互相推导 —— 激活了没打过的格子不能算通关。
 *
 * 读盘失败按空集合：宁可回到「只认主线」的老口径，也别让登录半途的异常炸掉整条查询。
 */
interface ITerritoryLevelArchive {
    readonly passed: ReadonlySet<number>;
    readonly activated: ReadonlySet<number>;
}

const EMPTY_TERRITORY_ARCHIVE: ITerritoryLevelArchive = Object.freeze({
    passed: new Set<number>(),
    activated: new Set<number>(),
});

function territoryLevelArchive(): ITerritoryLevelArchive {
    try {
        const store = createTerritorySaveStore(readTerritorySaveOwner());
        return {
            passed: new Set(store.loadPassedLevels()),
            activated: new Set(store.loadActivatedLevels()),
        };
    } catch (error) {
        console.warn('[MainFeatureAccess] 读领地关卡进度失败', error);
        return EMPTY_TERRITORY_ARCHIVE;
    }
}

/**
 * 判锁用的最小状态：关卡进度（主线 ∪ 领地）+ 角色等级。
 *
 * `battleLevel` 类条件走的是 `isLevelPassedAnywhere` —— 表里那一列写的是「第 N 关」，
 * 而玩家可能是在领地地图上推过去的，两个数据源取或才不会把打过的功能锁住。
 */
export function featurePlayerState(): EntrancePlayerState {
    const role = readRoleRow();
    const archive = territoryLevelArchive();
    return {
        ...EMPTY_ENTRANCE_PLAYER_STATE,
        hasRole: role != null,
        roleLevel: toCount(role?.lv),
        isLevelPassed: (level: number) => isLevelPassedAnywhere(level, isLevelPassed, (levelId) => archive.passed.has(levelId)),
        isTerritoryLevelPassed: (levelId: number) => archive.passed.has(levelId),
        // 「激活第 1-7 关地块就开功能」（挑战页签 / 体力领取）走这条：用通关会晚一整场战斗。
        isTerritoryLevelActivated: (levelId: number) => archive.activated.has(levelId),
    };
}

/** 表还在缓存里吗；不在返回 null（不是「空表」—— 空表和没缓存必须分开）。 */
function cachedRows(): readonly FeatureOpenRow[] | null {
    try {
        return (RefUtil.instance.getRefAll(OPEN_TABLE) ?? null) as readonly FeatureOpenRow[] | null;
    } catch (error) {
        console.warn('[MainFeatureAccess] 读 open 表缓存失败', error);
        return null;
    }
}

/** `levelInfo` 里判「第几章第几关」只要三列。 */
interface ILevelStageRefRow {
    readonly levelId?: unknown;
    readonly levelChapter?: unknown;
    readonly chapterStage?: unknown;
}

/** 上一次建好的换算表 + 它对应的 `levelInfo` 数组（表换了就重建，不每拍重扫）。 */
let stageLookupRows: readonly ILevelStageRefRow[] | null = null;
let stageLookup: LevelStageLookup | null = null;

/**
 * 全局关号 → 「第几章第几关」的换算表，供提示文案用（见 `formatStageLevelTip`）。
 *
 * 真源是 `levelInfo`：`levelId = 10000 + 关号`、`levelChapter` / `chapterStage` 是它在章节地图上的位置。
 * 表没热 ⇒ 返回 null，提示保持表里的原样（宁可显示旧格式，也别把门槛写成错的章节号）。
 */
export function featureLevelStageLookup(): LevelStageLookup | null {
    let rows: readonly ILevelStageRefRow[] | null = null;
    try {
        // `tryGetRefAll`：表没热是正常时序，不能按配置错误上报。
        rows = (RefUtil.instance.tryGetRefAll(LEVEL_INFO_TABLE) ?? null) as readonly ILevelStageRefRow[] | null;
    } catch (error) {
        console.warn('[MainFeatureAccess] 读 levelInfo 表失败，解锁提示保持原格式', error);
        return null;
    }
    if (!rows || !rows.length) return null;
    if (rows === stageLookupRows) return stageLookup;

    const byLevel = new Map<number, LevelStagePos>();
    for (const row of rows) {
        const levelId = Number(row?.levelId);
        const chapter = Number(row?.levelChapter);
        const stage = Number(row?.chapterStage);
        if (!Number.isFinite(levelId) || !Number.isFinite(chapter) || !Number.isFinite(stage)) continue;
        // 非主线行（`levelChapter = 0`，如 20001 / 60001）不进表：留着只会把提示改成「第0-0关」。
        if (!(chapter > 0) || !(stage > 0)) continue;
        byLevel.set(levelId - TERRITORY_LEVEL_ID_BASE, { chapter, stage });
    }
    stageLookupRows = rows;
    stageLookup = (level) => byLevel.get(level) ?? null;
    return stageLookup;
}

/**
 * 按 `url` 同步查一个功能锁。
 * 表没缓存 / 表里没有这一行 ⇒ **未锁**（见文件头的「宁多显示」口径）。
 */
export function queryFeatureLockSync(url: string): FeatureLockState {
    const rows = cachedRows();
    if (!rows) return { locked: false, tip: '' };
    return resolveFeatureLock(
        findOpenRowByUrl(rows, url), indexOpenRowsByRefId(rows), featurePlayerState(), featureLevelStageLookup());
}

/** 神器是否已开放（战斗内 HUD 按钮显隐的唯一判据）。 */
export function isArtifactFeatureUnlocked(): boolean {
    return !queryFeatureLockSync(FEATURE_URL.Artifact).locked;
}

/**
 * 领地起始格「章节」气泡该不该出现（open 表 refId=712 的 **显示条件**）。
 *
 * 与 `queryFeatureLockSync` 分开：那条判的是 `condition`（显示但上锁），
 * 气泡要的是「没到门槛就整个不出现」⇒ 走 `visibleCondition`（`ChapterEntryGate`）。
 *
 * 表还没进缓存 ⇒ **null**，调用方保持现状（别拿"表没热"当成"未解锁"把气泡压掉）；
 * 表里没这一行 ⇒ true（没配 = 不隐藏）。
 */
export function queryChapterEntryVisibleSync(): boolean | null {
    const rows = cachedRows();
    if (!rows) return null;
    return isChapterEntryVisible(rows, featurePlayerState());
}

/** `open` 表名：给「先等表就绪、再同步判一组」的组合层用（`TableNames` 只在这里出一次门）。 */
export const FEATURE_OPEN_TABLE = OPEN_TABLE;

/**
 * 一次判一组「键 → 表里 url」（底栏页签 / 角色页导航这种格子成排的场合）。
 *
 * 表还没进缓存 ⇒ 返回 **null**，调用方保持上一份锁态 —— 第一帧表没热就锁光，
 * 玩家会看到整排功能都点不动，比「晚一拍上锁」严重得多。
 */
export function queryFeatureLocksSync(urls: Readonly<Record<string, string>>): Map<string, FeatureLockState> | null {
    const rows = cachedRows();
    if (!rows) return null;
    const state = featurePlayerState();
    const byRefId = indexOpenRowsByRefId(rows);
    const levelStage = featureLevelStageLookup();
    const out = new Map<string, FeatureLockState>();
    for (const key of Object.keys(urls)) {
        out.set(key, resolveFeatureLock(findOpenRowByUrl(rows, urls[key]), byRefId, state, levelStage));
    }
    return out;
}

/**
 * 解锁弹窗：`locksByUrl` 里刚解锁、且 `open` 表 `isShowOpen=1`、且还没播过（`announced`）的行。
 * 表没进缓存 ⇒ null（调用方保持现状，下一拍再算）。
 */
export function queryFeatureUnlockPopupsSync(
    locksByUrl: ReadonlyMap<string, FeatureLockState>,
    announced: ReadonlySet<number>,
): FeatureUnlockPopupContent[] | null {
    const rows = cachedRows();
    if (!rows) return null;
    return planFeatureUnlockPopups(rows as readonly FeatureUnlockPopupRow[], locksByUrl, announced);
}

/**
 * 关卡进度变化时回调（打完一关，锁着的功能要当场放开）。
 * 返回解除函数，调用方在 `own()` 里收口。
 */
export function watchBattleLevel(owner: object, callback: () => void): () => void {
    CacheMgr.instance.setEventUpdate('CmdBattleLevel', owner, callback);
    return () => CacheMgr.instance.removeEventUpdate('CmdBattleLevel', owner, callback);
}
