/**
 * 对局内实时排行榜纯数据层（不依赖引擎组件）。
 * 数据完全由本局模型领地统计与后端席位档案实时投影，按领地数量降序及席位固定顺序排列；进行中的对局行隐藏数字占位，仅提示进行中状态。
 */

import { ZCOwner } from './ZCMapConfig';
import { ownerForSection } from './ZCMapConfig';
import { toCount } from '../../../core/value/Coerce';

/** 一条排行数据。*/
export interface IRankSeat {
    readonly owner: ZCOwner;
    /** 名次，从 1 开始。*/
    readonly rank: number;
    readonly name: string;
    /** 头像资源路径（`icons/head` 下的键；空串 = 还没取到，渲染层留默认）。*/
    readonly headKey: string;
    /** 已占领地块数。 `isPlaying` 为 true 时不要显示它。*/
    readonly territoryCount: number;
    /** 是否是"比赛中"（设计稿的 `di_02` 提示态）。*/
    readonly isPlaying: boolean;
    /**
     * 标识该行是否对应本机玩家席位（owner 等于 ZCOwner.Player）。
     * 视图层仅依据该字段渲染本机高亮底板，确保玩家无论当前排名第几都能准确高亮自己所在行。
     */
    readonly isSelf: boolean;
}

/** 席位档案：名字 + 头像。由 `ZCGame` 持有，本模块只读。*/
export interface IRankSeatProfile {
    readonly name: string;
    readonly headKey: string;
}

/** 一局的席位档案表（键 = `ZCOwner`）。*/
export type RankSeatProfiles = ReadonlyMap<ZCOwner, IRankSeatProfile>;

/** 「比赛中…」提示文案。*/
export const RANK_PLAYING_TEXT = '比赛中…';

/** 兜底席位名（后端没给名字时）。按席位序，与 `ZCOWNER_ORDER` 一致。*/
export const RANK_FALLBACK_NAMES: Readonly<Record<ZCOwner, string>> = Object.freeze({
    player: '我方',
    enemy: '敌方',
    enemy2: '敌方2',
    enemy3: '敌方3',
});

/**
 * 席位排序比较器：按领地数量降序排列，平局按席位固定次序收口以保证列表行顺序稳定不闪烁。
 */
export function compareRankSeats(a: IRankSeat, b: IRankSeat): number {
    if (b.territoryCount !== a.territoryCount) return b.territoryCount - a.territoryCount;
    return RANK_SEAT_ORDER.indexOf(a.owner) - RANK_SEAT_ORDER.indexOf(b.owner);
}

/**
 * 席位序（与 `ZC_OWNER_ORDER` 保持一致）。
 *
 * 自己另存一份而不 import `ZC_OWNER_ORDER`：那个常量在 `ZCMapConfig` 里，
 * 而 `zcds-view-fixtures` 的 `load` 只认 `./X`，跨到 `../model/…` 的值导入会落进
 * 兜底分支报 ENOENT（规则 167）。这里复制一份并在单测里断言两者一致。
*/
export const RANK_SEAT_ORDER: readonly ZCOwner[] = Object.freeze([ZCOwner.Player, ZCOwner.Enemy, ZCOwner.Enemy2, ZCOwner.Enemy3]);

/**
 * 排出本局排行榜。
 *
 * @param owners 本局参赛席位（`model.owners`）
 * @param territoryCountOf 取某方已占领地块数（`model.territoryCountOf`）
 * @param profiles 席位档案；缺项时用 {@link RANK_FALLBACK_NAMES} + 空头像
 * @param finished 对局是否已结束。进行中的席位标 `isPlaying`（设计稿的提示态）。
 * @returns 按名次升序的排行（名次从 1 开始）
*/
export function buildRankSeats(
    owners: readonly ZCOwner[],
    territoryCountOf: (owner: ZCOwner) => number,
    profiles: RankSeatProfiles,
    finished: boolean,
): IRankSeat[] {
    const rows = owners.map((owner) => {
        const profile = profiles.get(owner);
        const count = Math.max(0, Math.floor(Number(territoryCountOf(owner)) || 0));
        return {
            owner,
            name: profile?.name || RANK_FALLBACK_NAMES[owner],
            headKey: profile?.headKey ?? '',
            territoryCount: count,
            //  整局结束后一律给真值 —— 「比赛中」是对局进行中的语义，
            // 结算界面还写「比赛中」是错的。
            isPlaying: !finished && count === 0,
            // 黄色高亮底板标识本机玩家身份，与即时名次无关。
            isSelf: owner === ZCOwner.Player,
        };
    });
    rows.sort(compareRankSeats);
    return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

/**
 * 席位分配的最小输入：只要 `campId`（定席位）和 `roleId`（认自己）。
 * 名字 / 头像 / `unitId` 都是可选，由两个派生函数各取所需。
*/
interface ISeatCandidate {
    readonly campId: number;
    readonly roleId: string;
}

/**
 * 将后端下发对战席位稳定映射到本地 ZCOwner 槽位。
 * 规则为先将与 selfRoleId 匹配的本机席位固定放入 player 槽并从池中摘除，再把其余合法 campId 席位按升序依次填入剩余空槽，保证排行榜头像与战斗伤害统计席位归属一致。
 *
 * @param units 后端下发对战单元列表
 * @param selfRoleId 本机玩家角色编号
 * @returns 键为本地 ZCOwner、值为对应后端席位数据的只读映射
 */
function assignSeatUnits<T extends ISeatCandidate>(
    units: readonly T[],
    selfRoleId: string | null,
): Map<ZCOwner, T> {
    const assigned = new Map<ZCOwner, T>();
    // 先过滤出合法阵营编号并按编号升序排列，再分配本地槽位以保障顺序确定性。
    const sorted = units
        .filter((unit) => ownerForSection(unit.campId) !== null)
        .sort((a, b) => a.campId - b.campId);
    const selfUnit = selfRoleId ? sorted.find((unit) => unit.roleId === selfRoleId) : undefined;
    const rest = selfUnit ? sorted.filter((unit) => unit !== selfUnit) : sorted;
    if (selfUnit) assigned.set(ZCOwner.Player, selfUnit);
    let cursor = 0;
    for (const unit of rest) {
        // 下标 0 为保留给本机玩家的 player 槽，非本机席位从后续空槽依次分配。
        while (cursor < RANK_SEAT_ORDER.length && assigned.has(RANK_SEAT_ORDER[cursor])) cursor += 1;
        const owner = RANK_SEAT_ORDER[cursor];
        if (!owner) continue;
        assigned.set(owner, unit);
    }
    return assigned;
}

/**
 * 由「后端下发的席位」建席位档案表（键 = `ZCOwner`）。
 *
 * 两槽昵称不够承载 3~4 人局的排行榜；完整档案随单局 entry 交接。
 * HUD 顶部与传说卡横幅只显示两栏所以看不出来，但排行榜要按 2~4 席逐行渲染。
 *
 * 席位归属见 {@link assignSeatUnits}（唯一分配逻辑）。
 *
 * @param units 后端席位（已按 campId 排序最佳，函数内也会再排一次保证确定性）
 * @param selfRoleId 自己的 roleId；用来把「我方」标成 `player` 槽（否则第 1 席未必是自己）
 * @returns 键 = `ZCOwner` 的档案表；`campId` 非法的席位跳过（不猜它属于谁）
*/
export function buildSeatProfiles(
    units: readonly { readonly campId: number; readonly roleId: string; readonly name: string; readonly avatarId: string }[],
    selfRoleId: string | null,
): Map<ZCOwner, IRankSeatProfile> {
    const profiles = new Map<ZCOwner, IRankSeatProfile>();
    for (const [owner, unit] of assignSeatUnits(units, selfRoleId)) {
        // SLG 守军仍是完整参战席位，但 showInfo.name 可为空；名称沿用阵营兜底，避免 HUD 出现空行。
        profiles.set(owner, { name: unit.name || RANK_FALLBACK_NAMES[owner], headKey: unit.avatarId || '' });
    }
    return profiles;
}

/**
 * 由「后端下发的席位」建服务端单元 id 表（键 = `ZCOwner`）。
 *
 * 只给战斗统计（`CmdBattleStatisticsInfo.unitId`）用：服务端靠这个 id 把伤害归属到单元，
 * 填 0 就等于把所有人的伤害堆进同一个桶。席位归属与 {@link buildSeatProfiles} 同一份逻辑
 * （{@link assignSeatUnits}），所以两边不会漂。
 *
 * 缺字段（本地局 / 老回包没带 `unitId`）收敛成 0 —— 那是「不知道」，不是「0 号单元」。
*/
export function buildSeatUnitIds(
    units: readonly { readonly campId: number; readonly roleId: string; readonly unitId?: unknown }[],
    selfRoleId: string | null,
): Map<ZCOwner, number> {
    const result = new Map<ZCOwner, number>();
    for (const [owner, unit] of assignSeatUnits(units, selfRoleId)) {
        result.set(owner, toCount(unit.unitId));
    }
    return result;
}

/**
 * 从后端对战席位中提取各阵营卡牌对应的英雄等级映射，供结算 MVP 卡片显示等级；无服务端英雄等级数据时返回空表。
 */
export function buildSeatHeroLevels(
    units: readonly {
        readonly campId: number;
        readonly roleId: string;
        readonly heroes?: readonly { readonly heroId: number; readonly level: number }[];
    }[],
    selfRoleId: string | null,
): Map<ZCOwner, Readonly<Record<string, number>>> {
    const result = new Map<ZCOwner, Readonly<Record<string, number>>>();
    for (const [owner, unit] of assignSeatUnits(units, selfRoleId)) {
        const levels: Record<string, number> = {};
        for (const hero of unit.heroes ?? []) {
            if (!Number.isFinite(hero.level) || hero.level < 1) continue;
            levels[String(hero.heroId)] = Math.floor(hero.level);
        }
        if (Object.keys(levels).length) result.set(owner, levels);
    }
    return result;
}


/**
 * 名次徽章资源键（设计稿的 `icon_01 / icon_02 / icon_03`）。
 *
 * 前三名有专属奖章图，第四名及以后没有图 —— 返回空串，
 * 渲染层要退化成纯数字文本，不能拿第 3 张图糊过去。
*/
export function rankBadgeKeyOf(rank: number): string {
    if (rank === 1) return 'icon_01';
    if (rank === 2) return 'icon_02';
    if (rank === 3) return 'icon_03';
    return '';
}

/**
 * 根据是否为本机玩家席位返回排行榜行底板图片资源键。
 */
export function rowBackgroundKeyOf(isSelf: boolean): string {
    return isSelf ? 'phb_list_01' : 'phb_list_02';
}
