/** MonthCardGift 静态/测试对齐用版面真源与逐格摆位夹具（生产侧仅消费 MONTHCARD_ENTRY_LAYOUT 与 entryPosition）。 */
import { fguiAnchorToCocos, fguiTopLeftToCocos } from '../../assets/script/core/layout/FguiLayout';
import type { ILayoutPoint } from '../../assets/script/app/monthcard/MonthCardGiftLayout';

export { fguiAnchorToCocos, fguiTopLeftToCocos };

export const MONTHCARD_ENTRY_WIDTH = 633;
export const MONTHCARD_ENTRY_HEIGHT = 380;
export const MONTHCARD_LIST_WIDTH = 711;
export const MONTHCARD_LIST_HEIGHT = 756;
export const MONTHCARD_ENTRY_STRIDE = MONTHCARD_ENTRY_HEIGHT;
export const MONTHCARD_MAX_PRIVILEGE_ROWS = 5;
export const MONTHCARD_MAX_DAY_REWARD_SLOTS = 4;

export const MONTHCARD_SP_SIZE = { width: 172, height: 127 } as const;
export const MONTHCARD_SP_SCALE = 1;
export const MONTHCARD_SP_BBOX = 1238.4;

export const MONTHCARD_PRIVILEGE_LIST_SIZE = { width: 300, height: 155 } as const;
export const MONTHCARD_PRIVILEGE_ROW_SIZE = { width: 240, height: 34 } as const;
export const MONTHCARD_DAY_LIST_SIZE = { width: 350, height: 80 } as const;

export const MONTHCARD_SLOT_WIDTH = 80;
export const MONTHCARD_SLOT_HEIGHT = 80;
export const MONTHCARD_SLOT_STRIDE = MONTHCARD_SLOT_WIDTH + 10;
export const MONTHCARD_PRIVILEGE_ROW_HEIGHT = 34;
export const MONTHCARD_PRIVILEGE_STRIDE = MONTHCARD_PRIVILEGE_ROW_HEIGHT + 6;

export function dayRewardSlotPosition(index: number): ILayoutPoint {
    return {
        x: index * MONTHCARD_SLOT_STRIDE + MONTHCARD_SLOT_WIDTH / 2 - MONTHCARD_DAY_LIST_SIZE.width / 2,
        y: 0,
    };
}

export function privilegeRowPosition(index: number): ILayoutPoint {
    return {
        x: MONTHCARD_PRIVILEGE_ROW_SIZE.width / 2 - MONTHCARD_PRIVILEGE_LIST_SIZE.width / 2,
        y: MONTHCARD_PRIVILEGE_LIST_SIZE.height / 2
            - MONTHCARD_PRIVILEGE_ROW_HEIGHT / 2
            - index * MONTHCARD_PRIVILEGE_STRIDE,
    };
}
