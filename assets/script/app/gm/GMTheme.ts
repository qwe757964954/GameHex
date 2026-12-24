import { Color } from 'cc';
import { GMCommandIcon } from './GMCommandTable';

/** GM 调试台视觉色板（来源：720×1280 掌机开发盒微拟物切图规范）。 */
export const GM_THEME_COLORS = Object.freeze({
    tabActiveText: Object.freeze(new Color(0x4a, 0x3a, 0x18, 0xff)),
    tabNormalText: Object.freeze(new Color(0x4d, 0x63, 0x5d, 0xff)),
    statusOnline: Object.freeze(new Color(0x24, 0xa8, 0x5b, 0xff)),
    statusOffline: Object.freeze(new Color(0x85, 0x99, 0x93, 0xff)),
    historyActiveText: Object.freeze(new Color(0x24, 0x42, 0x3c, 0xff)),
    historyNormalText: Object.freeze(new Color(0x4d, 0x63, 0x5d, 0xff)),
});

/** 指令行左侧图标圆角底框的按类染色。 */
export const GM_ROW_ICON_TINTS: Readonly<Record<GMCommandIcon, Readonly<Color>>> = Object.freeze({
    [GMCommandIcon.GoldBag]: Object.freeze(new Color(0xff, 0xf4, 0xd6, 0xff)),
    [GMCommandIcon.FlipCard]: Object.freeze(new Color(0xee, 0xe9, 0xff, 0xff)),
    [GMCommandIcon.HeroCrown]: Object.freeze(new Color(0xff, 0xf6, 0xd9, 0xff)),
    [GMCommandIcon.ItemPouch]: Object.freeze(new Color(0xe6, 0xf5, 0xec, 0xff)),
    [GMCommandIcon.RubyGem]: Object.freeze(new Color(0xff, 0xe8, 0xee, 0xff)),
    [GMCommandIcon.Diamond]: Object.freeze(new Color(0xe6, 0xf5, 0xff, 0xff)),
});
