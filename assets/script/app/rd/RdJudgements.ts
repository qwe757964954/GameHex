import { canGetEnd, type IFriendRow } from '../friend/FriendTable';
import { BT_DEFAULT_TYPE, buildLevelRows, hasClaimableRedDot, plansOfType, type ILevelRow, type IPlanRow, type IRewardRow } from '../battletoken/BattleTokenTable';

export interface IRdPlanStateLike {
    readonly open?: boolean;
    readonly takenLevels?: readonly number[] | null;
}

export interface IRdTokenStateLike {
    readonly level?: number;
    readonly planStates?: ReadonlyMap<number, IRdPlanStateLike>;
}

export interface IRdBattleTokenInput {
    readonly plans: readonly IPlanRow[] | null | undefined;
    readonly rewards: readonly IRewardRow[] | null | undefined;
    readonly states: ReadonlyMap<number, IRdTokenStateLike> | null | undefined;
    readonly maxLevel: number;
}

export function battleTokenRedDot(
    input: IRdBattleTokenInput | null | undefined,
    type: number = BT_DEFAULT_TYPE,
): boolean {
    if (!input) return false;
    const states = input.states;
    if (!states) return false;

    const state = states.get(type);
    if (!state) return false;

    const plans = plansOfType(input.plans ?? [], type);
    if (plans.length === 0) return false;

    const rows: ILevelRow[] = buildLevelRows(input.plans ?? [], input.rewards ?? [], type, input.maxLevel);
    if (rows.length === 0) return false;

    const opened: boolean[] = [];
    const taken: (readonly number[] | null)[] = [];
    for (const plan of plans) {
        const planState = state.planStates?.get(plan.resId) ?? null;
        opened.push(planState?.open === true);
        taken.push(planState?.takenLevels ?? null);
    }
    return hasClaimableRedDot(rows, state.level ?? 0, opened, taken);
}

export function friendRedDot(
    applyCount: number,
    friendRows: readonly IFriendRow[] | null | undefined,
    maxTakeTimes: number,
): boolean {
    if (applyCount > 0) return true;
    return canGetEnd(friendRows ?? [], maxTakeTimes);
}

export interface ILeagueRedDotLike {
    readonly discount?: boolean;
    readonly task?: boolean;
    readonly north?: boolean;
    readonly donate?: boolean;
}

export function leagueRedDot(input: ILeagueRedDotLike | null | undefined): boolean {
    if (!input) return false;
    return input.discount === true || input.task === true || input.north === true || input.donate === true;
}
