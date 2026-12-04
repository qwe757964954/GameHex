/**
 * 「获得英雄」页的展示数据解析：heroId 转名字、立绘和职业徽标。
 * 只读表归一，不碰节点；卡数据与阵容页共用同一入口。
 *
 * 立绘 / 徽标统一走 `ICardArtConfig` 的 `heroIcons` / `paths`，
 * 不在这里二次读 `icon` / `cardUiArtClass` 表 —— 那会绕过 Repository 的路径校验。
 *
 * 设计稿里椰蛋战士的职业徽标画的是射手，但 pvpCard 里它是战士，
 * 徽标按数据走，不能按设计稿写死。
 */
import type { ICardArtConfig } from './CardArtConfig';
import { loadPvpCardRawRow, parseCardCatalogRow } from './CardLineupDecks';
import { cardClassOfTrait, type ZCCardClass } from './CardLineupTypes';

export interface IHeroObtainUserData {
    /** `pvpCard.id`（如 68005 椰蛋战士）；给了才会读表补名字 / 立绘 / 徽标。 */
    readonly heroId?: number | string;
    /** 覆盖表里的名字。 */
    readonly name?: string;
    /** 覆盖头图（`icons/cardHead/*` 这类 resources 路径，不含 `spriteFrame` 后缀）。 */
    readonly headIconPath?: string;
    /** 覆盖兵种预制体路径（`skel/<英雄>/<英雄>`）。 */
    readonly unitPrefabPath?: string;
    /** 覆盖职业徽标（`icons/card/yx_zhiye_*`）。 */
    readonly badgePath?: string;
    /** 碎片进度（缺省则不展示进度条）。 */
    readonly progressCurrent?: number;
    readonly progressMax?: number;
}

export interface IHeroObtainProgress {
    readonly current: number;
    readonly max: number;
}

export interface IHeroObtainData {
    readonly name: string;
    readonly headIconPath: string | null;
    readonly unitPrefabPath: string | null;
    readonly badgePath: string | null;
    readonly progress: IHeroObtainProgress | null;
}

/** 设计稿模特（预览 / GM 调试用）。 */
export const HERO_OBTAIN_DEMO_USER_DATA: IHeroObtainUserData = Object.freeze({
    heroId: 68005,
    progressCurrent: 53,
    progressMax: 53,
});

function textOf(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/** `headIcon` 支持 icon 表键和资源直路径，交给统一解析器；解析不到返回 null。 */
function headIconPathOf(art: ICardArtConfig, headIcon: string | undefined): string | null {
    if (!headIcon) return null;
    const target = art.heroIcons.resolve(headIcon);
    return target ? `${target.root}/${target.art}` : null;
}

/** 职业美术键 → 表校验过的 badge 路径；无职业返回 null。 */
function badgePathOf(art: ICardArtConfig, cardClass: ZCCardClass | null): string | null {
    return cardClass ? art.paths.get(`badge.${cardClass}`) ?? null : null;
}

function progressOf(userData: IHeroObtainUserData): IHeroObtainProgress | null {
    const current = userData.progressCurrent;
    const max = userData.progressMax;
    if (typeof current !== 'number' || typeof max !== 'number') return null;
    if (!(max > 0)) return null;
    return { current: Math.min(max, Math.max(0, Math.floor(current))), max: Math.floor(max) };
}

/**
 * `pvpCard.id` → 展示数据。表里查不到 / 解析失败时退回入参覆盖值，页面照样能开。
 */
export async function resolveHeroObtainData(
    userData: IHeroObtainUserData,
    art: ICardArtConfig,
): Promise<IHeroObtainData> {
    let name = textOf(userData.name);
    let headIconPath = userData.headIconPath ? textOf(userData.headIconPath) : null;
    let unitPrefabPath = userData.unitPrefabPath ? textOf(userData.unitPrefabPath) : null;
    let badgePath = userData.badgePath ? textOf(userData.badgePath) : null;

    const heroId = userData.heroId === undefined || userData.heroId === null ? '' : String(userData.heroId);
    if (heroId) {
        const row = await loadPvpCardRawRow(heroId);
        if (row) {
            const card = parseCardCatalogRow(row);
            name = name || card.name;
            unitPrefabPath = unitPrefabPath || card.unitPrefabPath || null;
            headIconPath = headIconPath || headIconPathOf(art, card.headIcon);
            badgePath = badgePath || badgePathOf(art, cardClassOfTrait(card.traits?.attack));
        }
    }

    return {
        name: name || '英雄',
        headIconPath,
        unitPrefabPath,
        badgePath,
        progress: progressOf(userData),
    };
}
