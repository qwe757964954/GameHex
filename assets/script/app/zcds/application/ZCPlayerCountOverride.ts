import type { ZCPlayerCount } from '../model/ZCMapConfig';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';

export function getZCLocalPlayerCountOverride(): ZCPlayerCount | null {
    const runtime = globalThis as typeof globalThis & {
        __ZCDS_PLAYER_COUNT__?: unknown;
        localStorage?: { getItem(key: string): string | null };
    };
    let raw = runtime.__ZCDS_PLAYER_COUNT__;
    if (raw === undefined) {
        try {
            raw = runtime.localStorage?.getItem('zcds.playerCount');
        } catch (error) {
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCPlayerCountOverride] 读取本地人数覆盖失败', error);
        }
    }
    const count = Number(raw);
    return count === 2 || count === 3 || count === 4 ? count : null;
}
