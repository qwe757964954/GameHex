import type { SpriteFrame } from 'cc';
import { CARD_LEVEL_UP_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { itemQualityFrameRelPath } from '../itemdetail/ItemDetailArtLoader';
import { cardItemIdsOf, itemFrameQualityOf } from '../itemdetail/ItemDetailTable';
import {
    GEM_QUALITY_TABLE,
    GEM_TABLE,
    gemRewardOf,
    parseGemQualityRows,
    parseGemRows,
    type IGemTables,
} from './GemReward';
import {
    resBarCellOfRefId,
    resBarIconSpritePath,
    type IItemRefRow,
    type IResPropertyRow,
} from './ResTypes';
import { createSessionSpriteFrameCache } from './SpriteFrameCache';

/** 公共奖励格异步解析后的视觉信息。 */
export interface IRewardItemArt {
    readonly isGem: boolean;
    readonly framePath: string;
    readonly iconPath: string;
}

const EMPTY_GEM_TABLES: IGemTables = { gems: new Map(), qualities: new Map() };

const frameCache = createSessionSpriteFrameCache('RewardItemView');

let propRows: readonly IResPropertyRow[] = [];
let itemRows: readonly IItemRefRow[] = [];
let cardItemIds: ReadonlySet<number> = new Set<number>();
let gemTables: IGemTables = EMPTY_GEM_TABLES;
let tablesLoading: Promise<void> | null = null;
let tableRevision = 0;

async function loadTables(): Promise<void> {
    const revision = tableRevision;
    const [props, items, levelUp, gems, gemQualities] = await Promise.all([
        RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(ITEM_TABLE).catch(() => null),
        // 读不到就空集：底框退回道具品质口径（颜色可能低一档），不阻断整格渲染。
        RefUtil.instance.getRefAllAsync(CARD_LEVEL_UP_TABLE).catch(() => null),
        // 宝石表缺失只影响宝石格，不影响其它奖励。
        RefUtil.instance.getRefAllAsync(GEM_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(GEM_QUALITY_TABLE).catch(() => null),
    ]);
    if (revision !== tableRevision) return;
    // 核心两表缺失/读取失败时（RefUtil 未就绪会返回 undefined）不锁死空表，允许下次渲染重试。
    if (props == null || items == null) {
        tablesLoading = null;
        return;
    }
    propRows = props as IResPropertyRow[];
    itemRows = items as IItemRefRow[];
    cardItemIds = cardItemIdsOf(levelUp as readonly { readonly costCardID?: unknown }[] | null);
    gemTables = {
        gems: parseGemRows(gems as readonly unknown[] | null),
        qualities: parseGemQualityRows(gemQualities as readonly unknown[] | null),
    };
}

function qualityOf(resId: number): number {
    const prop = propRows.find((row) => Number(row.resId) === resId);
    const item = itemRows.find((row) => Number(row.resId) === resId);
    const quality = Number(prop?.quality ?? item?.quality);
    return Number.isFinite(quality) && quality >= 1 ? Math.floor(quality) : 1;
}

/** 同步快判当前 resId 是否是宝石（表未就绪前返回 false，由异步解析补齐）。 */
export function isRewardItemGemSync(resId: number, qualityOverride: number): boolean {
    return gemRewardOf(resId, qualityOverride, gemTables) !== null;
}

/** 解析奖励格的宝石标记、品质框路径与图标路径（共享只读表缓存）。 */
export async function resolveRewardItemArt(
    resId: number,
    qualityOverride: number,
    iconOverride: string,
): Promise<IRewardItemArt> {
    await (tablesLoading ??= loadTables());
    const gem = gemRewardOf(resId, qualityOverride, gemTables);
    const quality = gem ? gem.quality : qualityOverride > 0 ? qualityOverride : qualityOf(resId);
    const frameQuality = itemFrameQualityOf(quality, !gem && cardItemIds.has(resId));
    const iconPath = gem?.iconPath || iconOverride
        || resBarIconSpritePath(resBarCellOfRefId(resId, propRows, itemRows));
    return {
        isGem: gem !== null,
        framePath: itemQualityFrameRelPath(frameQuality),
        iconPath,
    };
}

/** 加载奖励格帧（并发去重，失败自动告警且不缓存）。 */
export function loadRewardItemFrame(path: string): Promise<SpriteFrame | null> {
    return path ? frameCache.load(path) : Promise.resolve(null);
}

/** 退出登录或测试清理时释放奖励格帧引用与表缓存。 */
export function releaseRewardItemArt(): void {
    tableRevision += 1;
    tablesLoading = null;
    propRows = [];
    itemRows = [];
    cardItemIds = new Set<number>();
    gemTables = EMPTY_GEM_TABLES;
    frameCache.clear();
}
