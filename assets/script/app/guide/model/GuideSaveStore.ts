import { GuideProgress, type GuideDialogProgress, type GuideProgressData } from './GuideProgress';
import { GUIDE_STEP_END, resolveGuideMainChain, type GuideStep } from './GuideStepConfig';

export const GUIDE_SAVE_VERSION = 1;

export const GUIDE_SAVE_KEY_PREFIX = 'guide.progress.v1';

export interface IGuideStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface IGuideSaveOwner {
    readonly roleId: string;
    readonly serverId: string;
}

export interface IGuideRemoteCursor {
    readonly funcId: number;
    readonly step1: number;
    readonly step2: number;
}

export function guideOwnerKeySuffix(owner: IGuideSaveOwner): string {
    return `server:${encodeURIComponent(owner.serverId)}:role:${encodeURIComponent(owner.roleId)}`;
}

export interface GuideSaveData {
    readonly version: number;
    readonly currentStepId: string;
    readonly completedSteps: readonly string[];
    readonly grantedSteps: readonly string[];
    readonly skipped: boolean;
    readonly playedEventSteps: readonly string[];
    readonly dialogProgress: readonly GuideDialogProgress[];
    readonly pendingEventStepId: string;
    readonly startedAt: number;
    readonly updatedAt: number;
    readonly introVideoSeen: boolean;
}

export function createMemoryGuideStorage(seed: Record<string, string> = {}): IGuideStorage {
    const map = new Map<string, string>(Object.entries(seed));
    return {
        getItem: (key) => map.get(key) ?? null,
        setItem: (key, value) => { map.set(key, value); },
    };
}

export class GuideSaveStore {
    private readonly key: string;
    private readonly storage: IGuideStorage | null;
    private memoryRaw: string | null = null;
    private memoryOnly = false;

    constructor(owner: IGuideSaveOwner | null, storage: IGuideStorage | null = null) {
        if (owner && (!owner.roleId.trim() || !owner.serverId.trim())) {
            throw new Error('引导存档缺少角色或区服身份');
        }
        this.key = owner
            ? `${GUIDE_SAVE_KEY_PREFIX}.${guideOwnerKeySuffix(owner)}`
            : `${GUIDE_SAVE_KEY_PREFIX}.preview`;
        this.storage = owner ? storage : null;
    }

    get storageKey(): string {
        return this.key;
    }

    load(): GuideSaveData | null {
        const raw = this.readRaw();
        if (!raw) return null;

        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch (error) {
            console.warn('[GuideSaveStore] 存档 JSON 损坏，按未开始处理', error);
            this.writeRaw('');
            return null;
        }
        return normalizeSave(parsed);
    }

    save(data: GuideProgressData, now: number = Date.now()): boolean {
        const existing = this.load();
        const merged = mergeSave(existing, data, now);
        const raw = JSON.stringify(merged);
        if (this.readRaw() === raw) return false;
        this.writeRaw(raw);
        return true;
    }

    applyRemoteCursor(cursor: IGuideRemoteCursor | null, steps: readonly GuideStep[], now: number = Date.now()): boolean {
        const remote = remoteCursorToData(cursor, steps);
        if (!remote) return false;
        const existing = this.load();
        const merged = mergeSave(existing, remote, now);
        if (existing && hasSameProgress(existing, merged)) return false;
        this.writeRaw(JSON.stringify(merged));
        return true;
    }

    markIntroVideoSeen(now: number = Date.now()): boolean {
        const existing = this.load();
        if (existing?.introVideoSeen === true) return false;
        const base: GuideSaveData = existing ?? {
            version: GUIDE_SAVE_VERSION,
            currentStepId: '',
            completedSteps: [],
            grantedSteps: [],
            skipped: false,
            playedEventSteps: [],
            pendingEventStepId: '',
            dialogProgress: [],
            startedAt: now,
            updatedAt: now,
            introVideoSeen: false,
        };
        this.writeRaw(JSON.stringify({ ...base, introVideoSeen: true, updatedAt: now }));
        return true;
    }

    private readRaw(): string | null {
        if (!this.storage) return this.memoryRaw;
        if (this.memoryOnly) return this.memoryRaw;
        try {
            const raw = this.storage.getItem(this.key);
            return raw && raw.length > 0 ? raw : null;
        } catch (error) {
            this.memoryOnly = true;
            console.warn('[GuideSaveStore] 读取存储失败，本次会话改用内存', error);
            return this.memoryRaw;
        }
    }

    private writeRaw(raw: string): void {
        this.memoryRaw = raw || null;
        if (!this.storage) return;
        try {
            this.storage.setItem(this.key, raw);
        } catch (error) {
            this.memoryOnly = true;
            console.warn('[GuideSaveStore] 写入存储失败，本次会话改用内存', error);
        }
    }
}

export function restoreGuideProgress(
    store: Pick<GuideSaveStore, 'load'>,
    steps: readonly GuideStep[],
    saved: GuideSaveData | null = store.load(),
): GuideProgress | null {
    try {
        return new GuideProgress(steps, saved
            ? {
                currentStepId: saved.currentStepId,
                completedSteps: saved.completedSteps,
                grantedSteps: saved.grantedSteps,
                skipped: saved.skipped,
                playedEventSteps: saved.playedEventSteps,
                dialogProgress: saved.dialogProgress,
                pendingEventStepId: saved.pendingEventStepId,
            }
            : undefined);
    } catch (error) {
        console.error('[GuideSaveStore] 引导配置不可用，本次跳过引导', error);
        return null;
    }
}

export function remoteCursorToData(
    cursor: IGuideRemoteCursor | null,
    steps: readonly GuideStep[],
): GuideProgressData | null {
    if (!cursor || (cursor.step1 === 0 && cursor.step2 === 0)) return null;
    let mainChain: readonly GuideStep[];
    try {
        mainChain = resolveGuideMainChain(steps);
    } catch {
        return null;
    }
    const stepId = `${cursor.step1}-${cursor.step2}`;
    const index = mainChain.findIndex((step) => step.stepId === stepId);
    if (index < 0) return null;

    const next = mainChain[index].nextStep;
    return {
        currentStepId: next === GUIDE_STEP_END ? '' : next,
        completedSteps: mainChain.slice(0, index + 1).map((step) => step.stepId),
        grantedSteps: [],
        skipped: false,
    };
}

function isStepId(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

function toStepIds(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
        if (!isStepId(item) || seen.has(item)) continue;
        seen.add(item);
        out.push(item);
    }
    return out;
}

function toTimestamp(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function normalizeSave(value: unknown): GuideSaveData | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    if (toTimestamp(raw.version) !== GUIDE_SAVE_VERSION) {
        console.warn(`[GuideSaveStore] 存档版本不符（${String(raw.version)}≠${GUIDE_SAVE_VERSION}），按未开始处理`);
        return null;
    }
    return {
        version: GUIDE_SAVE_VERSION,
        currentStepId: isStepId(raw.currentStepId) ? raw.currentStepId : '',
        completedSteps: toStepIds(raw.completedSteps),
        grantedSteps: toStepIds(raw.grantedSteps),
        skipped: raw.skipped === true,
        playedEventSteps: toStepIds(raw.playedEventSteps),
        pendingEventStepId: isStepId(raw.pendingEventStepId) ? raw.pendingEventStepId : '',
        dialogProgress: toDialogProgress(raw.dialogProgress),
        startedAt: toTimestamp(raw.startedAt),
        updatedAt: toTimestamp(raw.updatedAt),
        introVideoSeen: raw.introVideoSeen === true,
    };
}

function mergeSave(
    existing: GuideSaveData | null,
    data: GuideProgressData,
    now: number,
): GuideSaveData {
    const completed = new Set<string>([
        ...(existing?.completedSteps ?? []),
        ...toStepIds(data.completedSteps),
    ]);
    const granted = new Set<string>([
        ...(existing?.grantedSteps ?? []),
        ...toStepIds(data.grantedSteps),
    ]);
    const played = new Set<string>([
        ...(existing?.playedEventSteps ?? []),
        ...toStepIds(data.playedEventSteps),
    ]);
    const dialogMap = new Map<string, GuideDialogProgress>();
    for (const item of existing?.dialogProgress ?? []) dialogMap.set(item.stepId, item);
    for (const item of toDialogProgress(data.dialogProgress)) dialogMap.set(item.stepId, item);

    const incomingPending = data.pendingEventStepId;
    const pendingEventStepId = incomingPending === undefined
        ? (existing?.pendingEventStepId ?? '')
        : (isStepId(incomingPending) && !played.has(incomingPending) ? incomingPending : '');

    const incomingCursor = isStepId(data.currentStepId) ? data.currentStepId : '';
    const existingCursor = existing?.currentStepId ?? '';
    const preferIncoming = incomingCursor.length > 0 && !completed.has(incomingCursor);
    let cursor = preferIncoming ? incomingCursor : existingCursor;
    if (cursor && completed.has(cursor)) cursor = '';

    return {
        version: GUIDE_SAVE_VERSION,
        currentStepId: cursor,
        completedSteps: [...completed],
        grantedSteps: [...granted],
        skipped: (existing?.skipped ?? false) || data.skipped === true,
        playedEventSteps: [...played],
        pendingEventStepId,
        dialogProgress: Array.from(dialogMap.values()),
        startedAt: existing?.startedAt && existing.startedAt > 0 ? existing.startedAt : now,
        updatedAt: now,
        introVideoSeen: existing?.introVideoSeen ?? false,
    };
}

function hasSameProgress(a: GuideSaveData, b: GuideSaveData): boolean {
    return a.currentStepId === b.currentStepId
        && a.skipped === b.skipped
        && a.introVideoSeen === b.introVideoSeen
        && sameIds(a.completedSteps, b.completedSteps)
        && sameIds(a.grantedSteps, b.grantedSteps)
        && sameIds(a.playedEventSteps, b.playedEventSteps)
        && a.pendingEventStepId === b.pendingEventStepId
        && sameDialogProgress(a.dialogProgress, b.dialogProgress);
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    const known = new Set(a);
    return b.every((id) => known.has(id));
}

function toDialogProgress(value: unknown): GuideDialogProgress[] {
    if (!Array.isArray(value)) return [];
    const map = new Map<string, GuideDialogProgress>();
    for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        const raw = item as Record<string, unknown>;
        if (!isStepId(raw.stepId)) continue;
        const n = Number(raw.index);
        map.delete(raw.stepId);
        map.set(raw.stepId, {
            stepId: raw.stepId,
            index: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0,
            dialogClosed: raw.dialogClosed === true,
        });
    }
    return Array.from(map.values());
}

function sameDialogProgress(a: readonly GuideDialogProgress[] = [], b: readonly GuideDialogProgress[] = []): boolean {
    if (a.length !== b.length) return false;
    const known = new Map(a.map((item) => [item.stepId, item]));
    return b.every((item) => {
        const old = known.get(item.stepId);
        return !!old && old.index === item.index && old.dialogClosed === item.dialogClosed;
    });
}
