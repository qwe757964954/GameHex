export const CHEST_SLOT_COUNT = 4;
export const CHEST_EMPTY_SLOT_STAMINA_COST = 50;

export enum ChestSlotState {
    Empty = 'empty',
    Counting = 'counting',
    Ready = 'ready',
    Locked = 'locked',
}

export enum ChestSlotAction {
    Activate = 'activate',
    Open = 'open',
    Battle = 'battle',
    SpeedUp = 'speedUp',
}

export interface IChestSlotData {
    index: number;
    state: ChestSlotState;
    name: string;
    remainSeconds: number;
    totalSeconds: number;
    action: ChestSlotAction;
    readonly canActivate: boolean;
    cost: number;
}

export function chestEntryIdleShakeHinted(slots: readonly { readonly state: ChestSlotState }[]): boolean {
    return slots.some((slot) => slot.state === ChestSlotState.Ready);
}

export const CHEST_ENTRY_EMPTY_SHAKE_COUNT = 2;

export function chestEntryEmptySlotsHinted(
    slots: readonly { readonly state: ChestSlotState }[],
    threshold = CHEST_ENTRY_EMPTY_SHAKE_COUNT,
): boolean {
    let empties = 0;
    for (const slot of slots) {
        if (slot.state === ChestSlotState.Empty) empties += 1;
    }
    return empties >= Math.max(1, threshold);
}

export function withChestActivationAvailability(
    slots: readonly Omit<IChestSlotData, 'canActivate'>[],
): readonly IChestSlotData[] {
    const hasActiveUnlock = slots.some((slot) => slot.state === ChestSlotState.Counting);
    return slots.map((slot) => ({
        ...slot,
        canActivate: slot.action === ChestSlotAction.Activate && !hasActiveUnlock,
    }));
}

export const CHEST_DETAIL_REWARD_SLOTS = 5;

export interface IChestDetailRewardData {
    readonly resId: number;
    readonly amount: number;
    readonly ratePercent: number;
    readonly icon: string;
    readonly quality: number;
}

export interface IChestDetailData {
    readonly index: number;
    readonly cardBoxId: number;
    readonly name: string;
    readonly quality: number;
    readonly icon: string;
    readonly rewards: readonly IChestDetailRewardData[];
    readonly fastOpenCost: number;
    readonly remainSeconds: number;
    readonly state: ChestSlotState;
    readonly action: ChestSlotAction;
    readonly canActivate: boolean;
}

export function formatChestCountdown(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    return [hours, minutes, rest].map((value) => String(value).padStart(2, '0')).join(':');
}

export function chestActionCaption(action: ChestSlotAction, canActivate = true): string {
    if (action === ChestSlotAction.Battle) return '开始战斗';
    if (action === ChestSlotAction.SpeedUp) return '加速';
    if (action === ChestSlotAction.Activate) return canActivate ? '解锁' : '等待解锁';
    return '开启';
}

export enum ChestActionRoute {
    Battle = 'battle',
    Blocked = 'blocked',
    OpenDirect = 'open-direct',
    Detail = 'detail',
}

export function chestActionRoute(action: ChestSlotAction, canActivate: boolean): ChestActionRoute {
    if (action === ChestSlotAction.Battle) return ChestActionRoute.Battle;
    if (action === ChestSlotAction.Activate && !canActivate) return ChestActionRoute.Blocked;
    if (action === ChestSlotAction.Open) return ChestActionRoute.OpenDirect;
    return ChestActionRoute.Detail;
}
