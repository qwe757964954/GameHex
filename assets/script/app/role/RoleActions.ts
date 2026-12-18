import type { ProtoInput } from '../../framework/net/RequestMsg';
import { NetRequestStatus, type GameRequestStatus } from '../net/RequestGuard';
import { ROLE_TEXTS } from './RoleTexts';
import { RoleGemChange, type IRoleGrowthProtocol, type RoleGemChangeEvent } from './RoleTypes';

export interface IRoleGrowthRequester {
    request<K extends keyof IRoleGrowthProtocol>(
        proto: K,
        payload: ProtoInput<IRoleGrowthProtocol[K][0]>,
        caller: object,
        apply?: (response: IRoleGrowthProtocol[K][1]) => void,
    ): Promise<GameRequestStatus>;
}

export interface IGemLockTransition {
    readonly locked: boolean;
    readonly worn: boolean;
    readonly targetLock: number;
    readonly confirmWorn: boolean;
}

export function gemLockTransition(lock: number): IGemLockTransition {
    const value = Math.max(0, Math.floor(Number(lock) || 0));
    if (value >= 2) return { locked: true, worn: true, targetLock: 2, confirmWorn: true };
    if (value === 1) return { locked: true, worn: false, targetLock: 0, confirmWorn: false };
    return { locked: false, worn: false, targetLock: 1, confirmWorn: false };
}

export function roleRequestTip(status: GameRequestStatus): string {
    return status === NetRequestStatus.Offline ? ROLE_TEXTS.offline : ROLE_TEXTS.failed;
}

export function isGemInlaySuccess(change: RoleGemChangeEvent): boolean {
    return change.kind !== RoleGemChange.Down;
}

export function requestGemLock(
    growth: IRoleGrowthRequester,
    gemId: string,
    lock: number,
    caller: object,
): Promise<GameRequestStatus> {
    return growth.request('CmdGemLockReqMsg', { id: gemId, lock }, caller);
}

export function requestEquipLevel(
    growth: IRoleGrowthRequester,
    baseId: number,
    caller: object,
): Promise<GameRequestStatus> {
    return growth.request('CmdEquipUpLevelReqMsg', { id: baseId, type: 0 }, caller);
}

export function requestEquipLevelAll(
    growth: IRoleGrowthRequester,
    caller: object,
): Promise<GameRequestStatus> {
    return growth.request('CmdEquipUpLevelAllReqMsg', {}, caller);
}

export function requestEquipQuality(
    growth: IRoleGrowthRequester,
    baseId: number,
    caller: object,
): Promise<GameRequestStatus> {
    return growth.request('CmdEquipUpQualityReqMsg', { equipId: baseId }, caller);
}

export function requestEquipWashPreview(
    growth: IRoleGrowthRequester,
    baseId: number,
    caller: object,
    apply: (response: CmdEquipWashRspMsg) => void,
): Promise<GameRequestStatus> {
    return growth.request('CmdEquipWashReqMsg', { equipId: baseId }, caller, apply);
}

export function confirmEquipWash(
    growth: IRoleGrowthRequester,
    equipId: number,
    change: boolean,
    caller: object,
): Promise<GameRequestStatus> {
    return growth.request('CmdEquipWashConformReqMsg', { equipId, change }, caller);
}