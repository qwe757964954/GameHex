import { guideOwnerKeySuffix, type IGuideSaveOwner, type IGuideStorage } from './GuideSaveStore';

export const GUIDE_OUTBOX_KEY_PREFIX = 'guide.outbox.v1';

const OUTBOX_VERSION = 1;

export interface IGuideOutboxItem {
    readonly stepId: string;
    readonly at: number;
}

interface GuideOutboxFile {
    readonly version: number;
    readonly items: readonly IGuideOutboxItem[];
}

export class GuideSyncOutbox {
    private static readonly memoryFallback = new Map<string, string>();
    private static readonly revisions = new Map<string, number>();

    private readonly key: string;
    private readonly storage: IGuideStorage | null;
    private items: IGuideOutboxItem[] | null = null;
    private revision = -1;

    constructor(owner: IGuideSaveOwner | null, storage: IGuideStorage | null = null) {
        if (owner && (!owner.roleId.trim() || !owner.serverId.trim())) {
            throw new Error('引导待发队列缺少角色或区服身份');
        }
        this.key = owner
            ? `${GUIDE_OUTBOX_KEY_PREFIX}.${guideOwnerKeySuffix(owner)}`
            : `${GUIDE_OUTBOX_KEY_PREFIX}.preview`;
        this.storage = owner ? storage : null;
    }

    get storageKey(): string {
        return this.key;
    }

    get size(): number {
        return this.load().length;
    }

    head(): IGuideOutboxItem | null {
        return this.load()[0] ?? null;
    }

    push(stepId: string, now: number = Date.now()): boolean {
        if (!stepId) return false;
        const items = this.load();
        if (items.some((item) => item.stepId === stepId)) return false;
        items.push({ stepId, at: now });
        this.persist(items);
        return true;
    }

    ack(stepId: string): void {
        const items = this.load();
        const next = items.filter((item) => item.stepId !== stepId);
        if (next.length === items.length) return;
        this.persist(next);
    }

    prune(completedStepIds: readonly string[]): void {
        const items = this.load();
        const completed = new Set(completedStepIds);
        const next = items.filter((item) => !completed.has(item.stepId));
        if (next.length === items.length) return;
        this.persist(next);
    }

    clear(): void {
        this.persist([]);
    }

    private load(): IGuideOutboxItem[] {
        const revision = GuideSyncOutbox.revisions.get(this.key) ?? 0;
        if (this.items && revision === this.revision) return this.items;
        this.items = parseOutbox(this.readRaw());
        this.revision = revision;
        return this.items;
    }

    private persist(items: IGuideOutboxItem[]): void {
        this.items = items;
        const raw = JSON.stringify({ version: OUTBOX_VERSION, items } satisfies GuideOutboxFile);
        this.writeRaw(raw);
        this.revision = GuideSyncOutbox.revisions.get(this.key) ?? 0;
    }

    private readRaw(): string | null {
        const cached = GuideSyncOutbox.memoryFallback.get(this.key);
        if (cached !== undefined) return cached || null;
        try {
            const raw = this.storage?.getItem(this.key) ?? null;
            return raw && raw.length > 0 ? raw : null;
        } catch (error) {
            console.warn('[GuideSyncOutbox] 读取存储失败，本次会话改用内存', error);
            return null;
        }
    }

    private writeRaw(raw: string): void {
        GuideSyncOutbox.memoryFallback.set(this.key, raw);
        GuideSyncOutbox.revisions.set(this.key, (GuideSyncOutbox.revisions.get(this.key) ?? 0) + 1);
        try {
            this.storage?.setItem(this.key, raw);
        } catch (error) {
            console.warn('[GuideSyncOutbox] 写入存储失败，本次会话改用内存', error);
        }
    }
}

function parseOutbox(raw: string | null): IGuideOutboxItem[] {
    if (!raw) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        console.warn('[GuideSyncOutbox] 队列 JSON 损坏，按空队列处理', error);
        return [];
    }
    if (!parsed || typeof parsed !== 'object') return [];
    const file = parsed as Record<string, unknown>;
    if (Number(file.version) !== OUTBOX_VERSION || !Array.isArray(file.items)) return [];

    const items: IGuideOutboxItem[] = [];
    for (const value of file.items) {
        if (!value || typeof value !== 'object') continue;
        const item = value as Record<string, unknown>;
        if (typeof item.stepId !== 'string' || !item.stepId) continue;
        const at = Number(item.at);
        items.push({ stepId: item.stepId, at: Number.isFinite(at) && at > 0 ? Math.floor(at) : 0 });
    }
    return items;
}
