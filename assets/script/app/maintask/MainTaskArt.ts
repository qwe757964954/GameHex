export const MT_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    valueBg: 'maintask/mt_value_bg',
    pic02: 'maintask/mt_jllq_pic02',
    pic03: 'maintask/mt_jllq_pic03',
    pic04: 'maintask/mt_jllq_pic04',

    panelWindow: 'common/ui/panel/bg',
    titleWood: 'common/ui/panel/title',
    btnClose: 'common/ui/close/btn_close_red',
    detailFrame: 'common/ui/panel/chip_cream',
    btnGo: 'common/ui/button/btn_cancel_blue',

    entryBg: 'maintask/mt_entry_tab',
    entryIcon: 'main/hud/hud_task_icon',
    chest: 'maintask/mt_chest',
});

export const MT_ART_SLICED: ReadonlySet<string> = new Set<string>([
    'valueBg',
    'panelWindow',
    'detailFrame',
    'btnGo',
]);

export const MT_ART_TILED: ReadonlySet<string> = new Set<string>([]);
