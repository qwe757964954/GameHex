import { qualityNameOf } from '../itemdetail/ItemDetailTable';
import type { IGemBoxRewardRow } from './StoreCostTable';
import { STORE_CHEST_PITY_REST, storeChestPityTitle } from './StoreShopTable';
import { STORE_TEXTS, formatProbabilityPercent } from './StoreTexts';

export interface IStoreProbabilityItemMeta {
    readonly name: string;
    readonly iconPath: string;
    readonly quality: number;
}

export interface IStoreProbabilityGemMeta {
    readonly name: string;
    readonly iconPath: string;
}

export interface IStoreProbabilityRowView {
    readonly resId: number;
    readonly nameText: string;
    readonly iconPath: string;
    readonly quality: number;
    readonly tag: string;
    readonly showPercent: boolean;
    readonly percentText: string;
}

interface IStoreProbabilitySectionView {
    readonly heading: string;
    readonly rows: readonly IStoreProbabilityRowView[];
}

export interface IStoreProbabilityView {
    readonly must: IStoreProbabilitySectionView | null;
    readonly rare: IStoreProbabilitySectionView | null;
    readonly guarantee: IStoreProbabilitySectionView | null;
}

interface IStoreProbabilityBox {
    readonly rewards: readonly IGemBoxRewardRow[];
    readonly rareRewards: readonly IGemBoxRewardRow[];
    readonly quality: number;
}

interface IWeightedReward {
    readonly reward: IGemBoxRewardRow;
    readonly index: number;
    readonly weight: number;
}

function rewardNameText(reward: IGemBoxRewardRow, itemOf: (resId: number) => IStoreProbabilityItemMeta | null): string {
    const meta = itemOf(reward.resId);
    const name = meta && meta.name.length > 0 ? meta.name : `物品${reward.resId}`;
    return reward.number > 0 ? `${name} x${reward.number}` : name;
}

function mustRowOf(reward: IGemBoxRewardRow, itemOf: (resId: number) => IStoreProbabilityItemMeta | null): IStoreProbabilityRowView {
    const meta = itemOf(reward.resId);
    return {
        resId: reward.resId,
        nameText: rewardNameText(reward, itemOf),
        iconPath: meta ? meta.iconPath : '',
        quality: meta ? meta.quality : 0,
        tag: '',
        showPercent: true,
        percentText: formatProbabilityPercent(1),
    };
}

function weightOf(reward: IGemBoxRewardRow): number {
    const pro = reward.pro;
    return pro !== undefined && Number.isFinite(pro) && pro > 0 ? pro : 0;
}

function rareRowOf(entry: IWeightedReward, total: number, itemOf: (resId: number) => IStoreProbabilityItemMeta | null): IStoreProbabilityRowView {
    const meta = itemOf(entry.reward.resId);
    const quality = meta ? meta.quality : 0;
    const share = total > 0 ? entry.weight / total : 0;
    return {
        resId: entry.reward.resId,
        nameText: rewardNameText(entry.reward, itemOf),
        iconPath: meta ? meta.iconPath : '',
        quality,
        tag: quality > 0 ? qualityNameOf(null, quality) : '',
        showPercent: true,
        percentText: formatProbabilityPercent(share),
    };
}

function buildRareRows(
    rareRewards: readonly IGemBoxRewardRow[],
    itemOf: (resId: number) => IStoreProbabilityItemMeta | null,
): IStoreProbabilityRowView[] {
    const entries: IWeightedReward[] = rareRewards.map((reward, index) => ({ reward, index, weight: weightOf(reward) }));
    const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
    entries.sort((left, right) => right.weight - left.weight || left.index - right.index);
    return entries.map((entry) => rareRowOf(entry, total, itemOf));
}

function buildGuaranteeSection(
    quality: number,
    gemQualityOf: (quality: number) => IStoreProbabilityGemMeta | null,
    rest: number,
): IStoreProbabilitySectionView | null {
    const count = Math.max(0, Math.floor(Number(rest) || 0));
    if (count <= 0) return null;
    const meta = gemQualityOf(quality);
    if (!meta || meta.name.length === 0) return null;
    return {
        heading: STORE_TEXTS.probabilityGuaranteeHeading,
        rows: [{
            resId: 0,
            nameText: storeChestPityTitle(count, meta.name),
            iconPath: meta.iconPath,
            quality,
            tag: '',
            showPercent: false,
            percentText: '',
        }],
    };
}

export function buildStoreProbabilityView(
    box: IStoreProbabilityBox,
    itemOf: (resId: number) => IStoreProbabilityItemMeta | null,
    gemQualityOf: (quality: number) => IStoreProbabilityGemMeta | null,
    guaranteeRest: number = STORE_CHEST_PITY_REST,
): IStoreProbabilityView {
    const mustRows = box.rewards.map((reward) => mustRowOf(reward, itemOf));
    const rareRows = buildRareRows(box.rareRewards, itemOf);
    return {
        must: mustRows.length > 0
            ? { heading: STORE_TEXTS.probabilityMustHeading, rows: mustRows }
            : null,
        rare: rareRows.length > 0
            ? { heading: STORE_TEXTS.probabilityRareHeading, rows: rareRows }
            : null,
        guarantee: buildGuaranteeSection(box.quality, gemQualityOf, guaranteeRest),
    };
}