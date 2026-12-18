export const RED_DOT_TYPE_PAGES: readonly string[] = Object.freeze(['普通红点', '数字红点', '新红点']);

export type RedDotType = 0 | 1 | 2;

export const RED_DOT_TYPE_ORDINARY: RedDotType = 0;
export const RED_DOT_TYPE_NUMBER: RedDotType = 1;
export const RED_DOT_TYPE_NEW: RedDotType = 2;
export const RED_DOT_TYPE_DEFAULT: RedDotType = RED_DOT_TYPE_ORDINARY;

export enum RedDotArtKey {
    Ordinary = 'ordinary',
    Number = 'number',
    New = 'new',
}

export interface IRedDotState {
    readonly visible: boolean;
    readonly artKey: RedDotArtKey | null;
    readonly showSpine: boolean;
    readonly text: string;
}

const HIDDEN: IRedDotState = { visible: false, artKey: null, showSpine: false, text: '' };

export function normalizeRedDotCount(count: number | boolean | null | undefined): number {
    if (count === null || count === undefined) return 0;
    if (typeof count === 'boolean') return count ? 1 : 0;
    if (!Number.isFinite(count)) return 0;
    return Math.floor(count);
}

export function normalizeRedDotType(type: number | null | undefined): RedDotType {
    if (type === RED_DOT_TYPE_NUMBER) return RED_DOT_TYPE_NUMBER;
    if (type === RED_DOT_TYPE_NEW) return RED_DOT_TYPE_NEW;
    return RED_DOT_TYPE_ORDINARY;
}

export function redDotTypePageName(type: RedDotType): string {
    return RED_DOT_TYPE_PAGES[type] ?? RED_DOT_TYPE_PAGES[0];
}

export function resolveRedDotState(
    count: number | boolean | null | undefined,
    type: RedDotType | null | undefined = RED_DOT_TYPE_DEFAULT,
): IRedDotState {
    const amount = normalizeRedDotCount(count);
    if (amount <= 0) return HIDDEN;
    const kind = normalizeRedDotType(type);
    if (kind === RED_DOT_TYPE_NUMBER) {
        return { visible: true, artKey: RedDotArtKey.Number, showSpine: false, text: String(amount) };
    }
    if (kind === RED_DOT_TYPE_NEW) {
        return { visible: true, artKey: RedDotArtKey.New, showSpine: false, text: '' };
    }
    return { visible: true, artKey: RedDotArtKey.Ordinary, showSpine: true, text: '' };
}
