import type { GameRequestStatus } from '../net/RequestGuard';

export const ROLE_NAV_IDS = [1, 2, 3, 4, 5, 6, 7] as const;

export const ROLE_BAG_TAB_IDS = [1, 2, 3] as const;

export type RoleNavId = (typeof ROLE_NAV_IDS)[number];
export type RoleBagTabId = (typeof ROLE_BAG_TAB_IDS)[number];

export enum RoleBagKind {
    Gem = 'gem',
    Equip = 'equip',
    Item = 'item',
}

export interface IRoleNavEntry {
    readonly id: RoleNavId;
    readonly name: string;
    readonly ready: boolean;
}

export interface IRoleBagEntry<K extends RoleBagKind = RoleBagKind> {
    readonly id: number;
    readonly uniqueId?: string;
    readonly resId: number;
    readonly kind: K;
    readonly iconKey: string;
    readonly iconPath: string;
    readonly name: string;
    readonly desc: string;
    readonly quality: number;
    readonly rank: number;
    readonly decompose?: number;
    readonly count: number;
    readonly equipped: boolean;
    readonly upMark: boolean;
}

export const ROLE_EQUIP_PART_COUNT = 6;
export const ROLE_GEM_SOCKET_COUNT = 5;

export const ROLE_EQUIP_ICON_SCALE = 0.9;

export const ROLE_EQUIP_ICON_SAFE_BOX = 92;

export const ROLE_EQUIP_ICON_SCALE_OVERRIDES: Readonly<Record<string, number>> = Object.freeze({
    '图标_装备_靴子6': 0.79,
});

export function roleEquipIconScale(iconKey: string): number {
    return ROLE_EQUIP_ICON_SCALE_OVERRIDES[iconKey] ?? ROLE_EQUIP_ICON_SCALE;
}

export interface IRoleBagIconBox {
    readonly width: number;
    readonly height: number;
}

export const ROLE_BAG_ICON_BOX = 84;

export const ROLE_BAG_ICON_SAFE_BOX = 76;

export const ROLE_BAG_ICON_FULL_BOX: IRoleBagIconBox = Object.freeze({
    width: ROLE_BAG_ICON_BOX,
    height: ROLE_BAG_ICON_BOX,
});

export const ROLE_BAG_RESOURCE_ITEM_IDS: readonly number[] = Object.freeze([18501, 18502, 18503, 18504, 18505]);

export function roleBagIconBox(
    resId: number,
    frameSize: { readonly width: number; readonly height: number } | null | undefined,
): IRoleBagIconBox {
    if (!ROLE_BAG_RESOURCE_ITEM_IDS.includes(resId) || !frameSize) return ROLE_BAG_ICON_FULL_BOX;
    const width = Number(frameSize.width);
    const height = Number(frameSize.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return ROLE_BAG_ICON_FULL_BOX;
    const scale = ROLE_BAG_ICON_SAFE_BOX / Math.max(width, height);
    return { width: width * scale, height: height * scale };
}

export enum EquipEvolveTab {
    Strengthen = 'strengthen',
    Upgrade = 'upgrade',
}
export interface IRoleGemEntry extends IRoleBagEntry<RoleBagKind.Gem> {
    readonly gemId: string;
    readonly equipId: number;
    readonly attrType?: number;
    readonly skillId?: number;
    readonly masked: boolean;
}

export interface IRoleEquipCostFact {
    readonly name: string;
    readonly need: number;
    readonly owned: number;
    readonly iconPath: string;
}

export interface IRoleEquipEffectRow {
    readonly name: string;
    readonly cur: string;
    readonly next: string;
}

export interface IRoleEquipGrowth {
    readonly id: string;
    readonly baseId: number;
    readonly name: string;
    readonly level: number;
    readonly rank: number;
    readonly worn: boolean;
    readonly attack: number;
    readonly hpPercent: number;
    readonly nextAttack?: number;
    readonly nextHpPercent?: number;
    readonly nextRankAttack?: number;
    readonly nextRankHpPercent?: number;
    readonly effects: readonly string[];
    readonly gemEffects: readonly string[];
    readonly washValues: readonly number[];
    readonly levelCost: readonly string[];
    readonly qualityCost: string | null;
    readonly washCost: string | null;
    readonly rarityName: string;
    readonly nextRarityName: string | null;
    readonly effectRows: readonly IRoleEquipEffectRow[];
    readonly levelCostFacts: readonly IRoleEquipCostFact[];
    readonly qualityCostFact: IRoleEquipCostFact | null;
    readonly washCostFact: IRoleEquipCostFact | null;
}

export interface IRoleEquipActionView {
    readonly name: string;
    readonly partId: number;
    readonly iconKey: string;
    readonly quality: number;
    readonly rank: number;
    readonly attack: number;
    readonly hpPercent: number;
    readonly effects: readonly string[];
}

export interface IRoleEquipPlan {
    readonly page: number;
    readonly name: string;
    readonly selected: boolean;
    readonly lockedUntil: number;
}

export interface IRoleGemGrowth {
    readonly lock: number;
    readonly refineCost: number;
    readonly pendingAttribute: string;
}

export interface IRoleGrowthProtocol {
    CmdEquipSelectPageReqMsg: [CmdEquipSelectPageReqMsg, CmdEquipSelectPageRspMsg];
    CmdEquipReplaceReqMsg: [CmdEquipReplaceReqMsg, CmdEquipReplaceRspMsg];
    CmdEquipDecomposeReqMsg: [CmdEquipDecomposeReqMsg, CmdEquipDecomposeRspMsg];
    CmdEquipUpLevelReqMsg: [CmdEquipUpLevelReqMsg, CmdEquipUpLevelRspMsg];
    CmdEquipUpLevelAllReqMsg: [CmdEquipUpLevelAllReqMsg, CmdEquipUpLevelAllRspMsg];
    CmdEquipUpQualityReqMsg: [CmdEquipUpQualityReqMsg, CmdEquipUpQualityRspMsg];
    CmdEquipWashReqMsg: [CmdEquipWashReqMsg, CmdEquipWashRspMsg];
    CmdEquipWashConformReqMsg: [CmdEquipWashConformReqMsg, CmdEquipWashConformRspMsg];
    CmdGemLockReqMsg: [CmdGemLockReqMsg, CmdGemLockRspMsg];
    CmdGemRefineReqMsg: [CmdGemRefineReqMsg, CmdGemRefineRspMsg];
    CmdGemRefineSaveReqMsg: [CmdGemRefineSaveReqMsg, CmdGemRefineSaveRspMsg];
    CmdLeadInfoReqMsg: [CmdLeadInfoReqMsg, CmdLeadInfoRspMsg];
    CmdLeadSkinAddStarReqMsg: [CmdLeadSkinAddStarReqMsg, CmdLeadSkinAddStarRspMsg];
    CmdLeadSelectSkinReqMsg: [CmdLeadSelectSkinReqMsg, CmdLeadSelectSkinRspMsg];
    CmdTowerDefenceInfoListReqMsg: [CmdTowerDefenceInfoListReqMsg, CmdTowerDefenceInfoListRspMsg];
    CmdTowerDefenceActiveReqMsg: [CmdTowerDefenceActiveReqMsg, CmdTowerDefenceActiveRspMsg];
    CmdTowerDefenceLevelUpReqMsg: [CmdTowerDefenceLevelUpReqMsg, CmdTowerDefenceLevelUpRspMsg];
    CmdTowerDefenceGradeUpReqMsg: [CmdTowerDefenceGradeUpReqMsg, CmdTowerDefenceGradeUpRspMsg];
    CmdTowerDefenceUpReqMsg: [CmdTowerDefenceUpReqMsg, CmdTowerDefenceUpRspMsg];
}

export interface IRoleGemSocket {
    readonly page: number;
    readonly equipId: number;
    readonly order: number;
    readonly gemId: string;
}
export enum RoleGemChange {
    On = 'on',
    Replace = 'replace',
    Down = 'down',
}

export type RoleGemChangeEvent =
    | { readonly kind: RoleGemChange.On; readonly payload: { equipId: number; page: number; id: string } }
    | { readonly kind: RoleGemChange.Replace; readonly payload: { equipId: number; page: number; order: number; id: string } }
    | { readonly kind: RoleGemChange.Down; readonly payload: { equipId: number; page: number; order: number } };

export interface IRoleEquipSlotData {
    readonly partId: number;
    readonly entry: IRoleBagEntry | null;
    readonly level: number;
    readonly sockets: readonly IRoleGemSocket[];
}

export interface IRoleSnapshot {
    readonly leadInfo?: Readonly<CmdLeadInfoRspMsg>;
    readonly towers?: readonly Readonly<CmdTowerDefence>[];
    readonly power: number;
    readonly navs: readonly IRoleNavEntry[];
    readonly bagCounts: Readonly<Record<RoleBagTabId, number>>;
}

export interface IEquipPartRedDots {
    readonly partId: number;
    readonly strengthen: boolean;
    readonly upgrade: boolean;
    readonly wash: boolean;
    readonly any: boolean;
}

export interface IEquipRedDots {
    readonly parts: readonly IEquipPartRedDots[];
    readonly strengthen: boolean;
    readonly upgrade: boolean;
    readonly wash: boolean;
    readonly any: boolean;
}

export interface IEquipPartInfo {
    readonly equipId: number;
    readonly type: number;
    readonly icon: string;
    readonly quality: number;
    readonly gemCount: number;
}

export interface IRoleDecomposeResult {
    readonly status: GameRequestStatus;
    readonly removedIds: readonly string[];
    readonly rewards: readonly CmdGoods[];
}

export interface IRoleDecomposeOptions {
    readonly mode?: 'batch' | 'sequential';
    readonly onProgress?: (completed: number, total: number) => void;
}
