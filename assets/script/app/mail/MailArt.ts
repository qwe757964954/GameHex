import { ART_ROOT, COMMON_ART_ROOT, spriteFramePath } from '../ArtPaths';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { rewardGoodsOf, type IResGoodsInfo as IActivityGoodsInfo } from '../common/ResTypes';
import { MAIL_STATE_TAKEN, MAIL_STATE_UNREAD } from './MailTable';

export const MAIL_ART_ROOT = `${ART_ROOT}/mail`;

export const MAIL_ROW_ICON_UNREAD_NAME = 'icon_mail_unread';
export const MAIL_ROW_ICON_READ_NAME = 'icon_mail_read';

export const MAIL_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    popupFrame: 'bg_popup_frame',
    headerWood: 'bg_header_wood',
    banner: 'banner_mail_inbox',
    listContent: 'bg_list_content',
    itemCard: 'bg_item_card',
    divider: 'divider_ornament',
    tagUnread: 'tag_unread_red',
    iconUnread: MAIL_ROW_ICON_UNREAD_NAME,
    iconRead: MAIL_ROW_ICON_READ_NAME,
    unreadBadge: 'badge_alert_exclaim',
    letterPaper: 'bg_letter_paper',
    slotFrame: 'slot_item_blue',
    slotIconSample: 'icon_stamina_bolt',
    btnBlue: 'btn_blue_primary',
    btnYellow: 'btn_yellow_primary',
    btnGreen: 'btn_green_primary',
    btnTan: 'btn_tan_secondary',
    takenStamp: 'act_taken_stamp',
});

export function mailArtPath(key: string): string | null {
    if (key === 'takenStamp') return spriteFramePath(COMMON_ART_ROOT, 'act_taken_stamp');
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

export function mailRewardIconRef(
    resId: number,
    items: ReadonlyMap<number, IActivityGoodsInfo>,
    resources: ReadonlyMap<number, IActivityGoodsInfo>,
): { root: string; name: string } | null {
    return resolveRewardIconRef(rewardGoodsOf(resId, items, resources));
}

export type { IActivityGoodsInfo };