import { DEBUG } from 'cc/env';
import { AdType } from '../generated/refGen/RefEnum';
import { CacheMgr } from '../cache/CacheMgr';

export const LEAGUE_AD_TYPE_UNION_TASK = AdType.unionTask;
export const LEAGUE_AD_TYPE_UNION_DONATE = AdType.unionDonate;

const MOCK_AD_PLAY_MS = 800;
export const LEAGUE_AD_MOCK_ENABLED = DEBUG === true;
export const leagueAdPlaybackAvailable = LEAGUE_AD_MOCK_ENABLED;

export async function playLeagueAd(): Promise<boolean> {
    if (!LEAGUE_AD_MOCK_ENABLED) return false;
    await new Promise<void>((resolve) => {
        setTimeout(resolve, MOCK_AD_PLAY_MS);
    });
    return true;
}

export function leagueAdLimit(adRows: readonly unknown[], type: number): number {
    for (const raw of adRows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        if (Number(r.type) !== type) continue;
        const limit = Number(r.limit);
        return Number.isFinite(limit) && limit > 0 ? limit : 1;
    }
    return 1;
}

export function leagueAdUsed(type: number): number {
    try {
        const rows = CacheMgr.instance.getTlCmdRole() ?? [];
        for (const row of rows) {
            const list = row.tlCmdAdvert;
            if (!list) return 0;
            for (const entry of list) {
                if (entry.type === type) return Number(entry.num) || 0;
            }
            return 0;
        }
    } catch (error) {
        console.warn('[League] 读 CmdAdvert 缓存失败', error);
    }
    return 0;
}

export function leagueAdRest(adRows: readonly unknown[], type: number): number {
    return Math.max(0, leagueAdLimit(adRows, type) - leagueAdUsed(type));
}
