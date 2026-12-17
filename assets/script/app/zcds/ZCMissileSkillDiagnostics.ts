import { ZCDC_LOG_MISSILE } from './ZCDCLogSwitch';

const ZC_MISSILE_WATCH_UNIT_IDS: readonly string[] = ['68010'];

export function zcIsMissileWatchUnit(unitId: string | number | null | undefined): boolean {
    if (unitId == null) return false;
    return ZC_MISSILE_WATCH_UNIT_IDS.includes(String(unitId));
}

const onceKeys = new Set<string>();
const lastMessage = new Map<string, string>();

export function missileLog(scope: string, message: string, detail?: unknown): void {
    if (!ZCDC_LOG_MISSILE) return;
    if (detail === undefined) console.info(`[导弹诊断][${scope}] ${message}`);
    else console.info(`[导弹诊断][${scope}] ${message}`, detail);
}

export function missileLogOnce(key: string, scope: string, message: string, detail?: unknown): void {
    if (!ZCDC_LOG_MISSILE) return;
    if (onceKeys.has(key)) return;
    onceKeys.add(key);
    if (detail === undefined) console.info(`[导弹诊断][${scope}] ${message}`);
    else console.info(`[导弹诊断][${scope}] ${message}`, detail);
}

export function missileLogChanging(key: string, scope: string, message: string): void {
    if (!ZCDC_LOG_MISSILE) return;
    if (lastMessage.get(key) === message) return;
    lastMessage.set(key, message);
    console.info(`[导弹诊断][${scope}] ${message}`);
}
