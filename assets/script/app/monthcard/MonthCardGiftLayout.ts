import { MONTH_CARD_TYPE_PREMIUM, MONTH_CARD_TYPE_WELFARE } from './MonthCardGiftTable';

const ENTRY_HEIGHT = 380;
const LIST_HEIGHT = 756;

export interface ILayoutPoint {
    readonly x: number;
    readonly y: number;
}

export const MONTHCARD_ENTRY_LAYOUT = {
    buyPos: { x: 168.5, y: -99.5 },
    renewPos: { x: 172.5, y: -132.5 },
    boughtTagPos: { x: -280, y: 139 },
    timePos: { x: 166.5, y: -73 },
    descPos: { x: 167.5, y: -41.5 },
    titlePos: {
        [MONTH_CARD_TYPE_WELFARE]: { x: -4, y: 153 },
        [MONTH_CARD_TYPE_PREMIUM]: { x: -1, y: 147 },
    } as Readonly<Record<number, ILayoutPoint>>,
} as const;

export function entryPosition(index: number): ILayoutPoint {
    return {
        x: 0,
        y: LIST_HEIGHT / 2 - ENTRY_HEIGHT / 2 - index * ENTRY_HEIGHT,
    };
}
