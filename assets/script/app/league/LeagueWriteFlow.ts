import { FW } from '../../framework/FW';
import type { LeagueRequestResult } from './LeagueRepository';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { NetRequestStatus } from '../net/RequestGuard';

export async function settleLeagueWrite(
    result: LeagueRequestResult,
    alive: boolean,
    reload: () => Promise<void>,
): Promise<LeagueRequestResult> {
    if (!alive) return result;
    if (result === NetRequestStatus.Ok) {
        await reload();
    } else {
        FW.showTip(result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
    }
    return result;
}
