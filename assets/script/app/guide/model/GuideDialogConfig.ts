import { spriteFramePathOf } from '../../ArtPaths';

export interface GuideDialogLine {
    readonly id: number;
    readonly group: string;
    readonly order: number;
    readonly speaker: string;
    readonly content: string;
    readonly optionKey: string;
    readonly replyId: number;
    readonly focusNode: string;
}

export const GUIDE_OPTION_BUTTON_FRAME = 'image/common/ui/button/btn_primary_yellow';

export type GuidePortraitAlign = 'foot' | 'center';

export interface GuidePortraitAsset {
    readonly kind: 'sprite' | 'prefab';
    readonly asset: string;
    readonly side: 1 | -1;
    /** 适配到立绘盒后的额外显示倍率（默认 1）。2026-12-22：男女主半身像统一放大 1.8 倍。 */
    readonly scale?: number;
    /** 纵向对齐：`foot`（默认）脚点沉入对话框 1/4；`center` 图片中心对齐对话框上边沿（半身像腰部压框沿）。 */
    readonly align?: GuidePortraitAlign;
}

/**
 * 对话立绘映射（2026-12-22 替换为男女主 / 篮球少年设定图）：
 * - 艾莉丝 / 埃莉斯 → 女主半身像 `guide_heroine`（左，1.8 倍、腰线对齐对话框上沿）
 * - 冒险家 → 男主半身像 `guide_hero`（右，1.8 倍、腰线对齐对话框上沿）
 * - 篮球少年（2026-12-22 新版 PVP-新手引导表的说话人）/ 豌豆游侠 / 卡牌系统 → 篮球少年 `guide_basketball`（左）
 * 旧资源 `guide_elis` / `guide_adventurer` 与骨骼 `skel/豌豆射手/豌豆射手` 均保留未删，
 * 回退步骤见 `docs/agent/新手引导立绘替换记录.md`。
 */
const GUIDE_PORTRAITS = {
    艾莉丝: { kind: 'sprite', asset: 'image/guide/guide_heroine', side: -1, scale: 1.8, align: 'center' },
    埃莉斯: { kind: 'sprite', asset: 'image/guide/guide_heroine', side: -1, scale: 1.8, align: 'center' },
    冒险家: { kind: 'sprite', asset: 'image/guide/guide_hero', side: 1, scale: 1.8, align: 'center' },
    卡牌系统: { kind: 'sprite', asset: 'image/guide/guide_basketball', side: -1 },
    豌豆游侠: { kind: 'sprite', asset: 'image/guide/guide_basketball', side: -1 },
    篮球少年: { kind: 'sprite', asset: 'image/guide/guide_basketball', side: -1 },
} as const satisfies Record<string, GuidePortraitAsset>;

export type GuidePortraitSpeaker = keyof typeof GUIDE_PORTRAITS;

export const GUIDE_PORTRAIT_ENTRIES: readonly ({ readonly speaker: string } & GuidePortraitAsset)[] =
    (Object.keys(GUIDE_PORTRAITS) as GuidePortraitSpeaker[]).map((speaker) => ({
        speaker,
        ...GUIDE_PORTRAITS[speaker],
    }));

export function getGuidePortraitAsset(speaker: string): GuidePortraitAsset | null {
    return Object.prototype.hasOwnProperty.call(GUIDE_PORTRAITS, speaker)
        ? GUIDE_PORTRAITS[speaker as GuidePortraitSpeaker]
        : null;
}

export function getGuidePortraitSide(speaker: string): 1 | -1 {
    return getGuidePortraitAsset(speaker)?.side ?? -1;
}

export function getGuidePortraitLoadPath(speaker: string): string | null {
    const portrait = getGuidePortraitAsset(speaker);
    if (!portrait) return null;
    return portrait.kind === 'sprite' ? spriteFramePathOf(portrait.asset) : portrait.asset;
}

export function parseGuideDialogLines(rows: readonly unknown[]): GuideDialogLine[] {
    const out: GuideDialogLine[] = [];
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const raw = row as Record<string, unknown>;
        const id = Number(raw.id);
        const content = typeof raw.content === 'string' ? raw.content : '';
        if (!Number.isSafeInteger(id) || id <= 0 || !content) continue;
        const order = Number(raw.order);
        const replyId = Number(raw.replyId);
        out.push({
            id,
            group: typeof raw.group === 'string' && raw.group
                ? raw.group
                : `D${String(Math.floor(id / 100)).padStart(2, '0')}`,
            order: Number.isFinite(order) ? order : 0,
            speaker: typeof raw.speaker === 'string' ? raw.speaker : '',
            content,
            optionKey: typeof raw.optionKey === 'string' ? raw.optionKey : '',
            replyId: Number.isSafeInteger(replyId) && replyId > 0 ? replyId : 0,
            focusNode: typeof raw.focusNode === 'string' ? raw.focusNode.trim() : '',
        });
    }
    return out;
}

export interface GuideDialogChoice {
    readonly key: string;
    readonly line: GuideDialogLine;
    readonly reply: GuideDialogLine | null;
}

export type GuideDialogBeat =
    | { readonly kind: 'line'; readonly line: GuideDialogLine }
    | { readonly kind: 'choice'; readonly options: readonly GuideDialogChoice[] };

export function buildGuideDialogScript(lines: readonly GuideDialogLine[]): GuideDialogBeat[] {
    const byId = new Map<number, GuideDialogLine>();
    const replies = new Set<number>();
    for (const line of lines) {
        byId.set(line.id, line);
        if (line.replyId) replies.add(line.replyId);
    }
    const beats: GuideDialogBeat[] = [];
    let pending: GuideDialogChoice[] = [];
    const flush = (): void => {
        if (!pending.length) return;
        beats.push({ kind: 'choice', options: pending });
        pending = [];
    };
    for (const line of lines) {
        if (line.optionKey) {
            pending.push({ key: line.optionKey, line, reply: byId.get(line.replyId) ?? null });
            continue;
        }
        flush();
        if (replies.has(line.id)) continue;
        beats.push({ kind: 'line', line });
    }
    flush();
    return beats;
}

export function groupGuideDialogLines(
    lines: readonly GuideDialogLine[],
): Map<string, readonly GuideDialogLine[]> {
    const groups = new Map<string, GuideDialogLine[]>();
    for (const line of lines) {
        const bucket = groups.get(line.group);
        if (bucket) bucket.push(line);
        else groups.set(line.group, [line]);
    }
    for (const bucket of groups.values()) {
        bucket.sort((a, b) => a.order - b.order || a.id - b.id);
    }
    return groups;
}
