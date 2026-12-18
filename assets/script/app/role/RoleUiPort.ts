import type { GameRequestStatus } from '../net/RequestGuard';
import type {
    IEquipRedDots,
    IRoleBagEntry,
    IRoleEquipGrowth,
    IRoleEquipSlotData,
    IRoleGemEntry,
    IRoleGemGrowth,
    IRoleSnapshot,
    RoleBagKind,
    RoleBagTabId,
    RoleGemChangeEvent,
} from './RoleTypes';

export interface IRoleDecomposeSummary {
    readonly ids: readonly string[];
    readonly count: number;
    readonly gain: number;
    readonly resId: number;
}

export interface IRoleUiReader {
    bagEntries(tab: RoleBagTabId): readonly IRoleBagEntry[];
    findBagEntry(kind: RoleBagKind, id: string | number): IRoleBagEntry | null;
    equipRedDots(): Promise<IEquipRedDots>;
    roleLevel(): number;
    gemSkillName(skillId: number): Promise<string>;
    decomposeCandidates(): readonly IRoleBagEntry[];
    decomposeSummary(ids: readonly (string | number)[]): IRoleDecomposeSummary;
}

export interface IRoleUiPort {
    findGem(id: string): IRoleGemEntry | null;
    findBagEntry(kind: RoleBagKind, id: string | number): IRoleBagEntry | null;
    bagEntries(tab: RoleBagTabId): readonly IRoleBagEntry[];
    equipParts(): readonly IRoleEquipSlotData[];
    equipRedDots(): Promise<IEquipRedDots>;
    roleLevel(): number;
    equipmentGrowth(bagId: string | null, partId: number | null): Promise<IRoleEquipGrowth | null>;
    equipmentWashAttributes(ids: readonly number[], values: readonly number[]): Promise<readonly string[]>;
    gemGrowth(id: string): Promise<IRoleGemGrowth | null>;
    gemFilters(): Promise<readonly { id: number; name: string }[]>;
    gemSkillName(skillId: number): Promise<string>;
    decomposeCandidates(): readonly IRoleBagEntry[];
    decomposeSummary(ids: readonly (string | number)[]): IRoleDecomposeSummary;
    requestGemLock(gemId: string, lock: number, caller: object): Promise<GameRequestStatus>;
    changeGem(change: RoleGemChangeEvent, caller: object): Promise<GameRequestStatus>;
    requestEquipLevel(baseId: number, caller: object): Promise<GameRequestStatus>;
    requestEquipLevelAll(caller: object): Promise<GameRequestStatus>;
    requestEquipQuality(baseId: number, caller: object): Promise<GameRequestStatus>;
    requestEquipWashPreview(
        baseId: number,
        caller: object,
        apply: (response: CmdEquipWashRspMsg) => void,
    ): Promise<GameRequestStatus>;
    confirmEquipWash(equipId: number, change: boolean, caller: object): Promise<GameRequestStatus>;
    load(caller?: object): Promise<IRoleSnapshot>;
}