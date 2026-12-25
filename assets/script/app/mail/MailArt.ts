import { ART_ROOT, COMMON_ART_ROOT, UI_BUTTON_ART_ROOT, UI_PANEL_ART_ROOT, spriteFramePath } from '../ArtPaths';
import { MAIL_STATE_TAKEN, MAIL_STATE_UNREAD } from './MailTable';

export const MAIL_ART_ROOT = `${ART_ROOT}/mail`;

export const MAIL_ROW_ICON_UNREAD_NAME = 'icon_mail_unread';
export const MAIL_ROW_ICON_READ_NAME = 'icon_mail_read';

export const MAIL_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    popupFrame: 'bg',
    headerWood: 'title',
    banner: 'banner_mail_inbox',
    listContent: 'bg_list_content',
    itemCard: 'bg_item_card',
    divider: 'divider_ornament',
    tagUnread: 'tag_unread_red',
    iconUnread: MAIL_ROW_ICON_UNREAD_NAME,
    iconRead: MAIL_ROW_ICON_READ_NAME,
    unreadBadge: 'badge_alert_exclaim',
    letterPaper: 'bg_letter_paper',
    btnBlue: 'btn_cancel_blue',
    btnYellow: 'btn_primary_yellow',
    btnGreen: 'btn_secondary_green',
    btnTan: 'btn_tan_secondary',
    takenStamp: 'act_taken_stamp',
});

export function mailArtPath(key: string): string | null {
    if (key === 'takenStamp') return spriteFramePath(COMMON_ART_ROOT, 'act_taken_stamp');
    if (key === 'popupFrame') return spriteFramePath(UI_PANEL_ART_ROOT, MAIL_ART_NAMES.popupFrame);
    if (key === 'headerWood') return spriteFramePath(UI_PANEL_ART_ROOT, MAIL_ART_NAMES.headerWood);
    if (key === 'btnBlue' || key === 'btnYellow' || key === 'btnGreen') {
        return spriteFramePath(UI_BUTTON_ART_ROOT, MAIL_ART_NAMES[key]);
    }
    const name = MAIL_ART_NAMES[key];
    return name ? spriteFramePath(MAIL_ART_ROOT, name) : null;
}

const MAIL_ROW_ICON_UNREAD = { root: MAIL_ART_ROOT, name: MAIL_ROW_ICON_UNREAD_NAME } as const;

const MAIL_ROW_ICON_READ = { root: MAIL_ART_ROOT, name: MAIL_ROW_ICON_READ_NAME } as const;

export function mailRowIconRef(state: number): { root: string; name: string } {
    return state === MAIL_STATE_UNREAD ? MAIL_ROW_ICON_UNREAD : MAIL_ROW_ICON_READ;
}

export function mailUnreadBadgeVisible(state: number): boolean {
    return state === MAIL_STATE_UNREAD;
}

export function mailStampVisible(state: number): boolean {
    return state === MAIL_STATE_TAKEN;
}