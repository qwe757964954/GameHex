import { ZCDC_LOG_SKILL_ANNOUNCE, ZCDC_LOG_SKILL_CAST } from './ZCDCLogSwitch';

export const ZC_SKILL_CAST_WATCH_UNITS: readonly string[] = Object.freeze([]);

export function zcSkillCastWatched(unitId: string | number | null | undefined): boolean {
    if (!ZCDC_LOG_SKILL_CAST || unitId == null) return false;
    if (!ZC_SKILL_CAST_WATCH_UNITS.length) return true;
    return ZC_SKILL_CAST_WATCH_UNITS.includes(String(unitId));
}

const onceKeys = new Set<string>();
const lastMessage = new Map<string, string>();

function write(scope: string, message: string, detail?: unknown): void {

    if (!ZCDC_LOG_SKILL_CAST) return;
    if (detail === undefined) console.info(`[技能诊断][${scope}] ${message}`);
    else console.info(`[技能诊断][${scope}] ${message}`, detail);
}

export function skillCastLog(scope: string, message: string, detail?: unknown): void {
    write(scope, message, detail);
}

export function skillCastLogOnce(key: string, scope: string, message: string, detail?: unknown): void {
    if (!ZCDC_LOG_SKILL_CAST || onceKeys.has(key)) return;
    onceKeys.add(key);
    write(scope, message, detail);
}

export function skillCastLogChanging(key: string, scope: string, message: string): void {
    if (!ZCDC_LOG_SKILL_CAST || lastMessage.get(key) === message) return;
    lastMessage.set(key, message);
    write(scope, message);
}

const announceOnceKeys = new Set<string>();

export function announceLog(message: string, detail?: unknown): void {
    if (!ZCDC_LOG_SKILL_ANNOUNCE) return;
    if (detail === undefined) console.info(`[大招通报] ${message}`);
    else console.info(`[大招通报] ${message}`, detail);
}

export function announceLogOnce(key: string, message: string, detail?: unknown): void {
    if (!ZCDC_LOG_SKILL_ANNOUNCE || announceOnceKeys.has(key)) return;
    announceOnceKeys.add(key);
    announceLog(message, detail);
}
