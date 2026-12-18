import { ART_ROOT, COMMON_ART_ROOT, spriteFramePath } from '../ArtPaths';
import {
    QUALITY_FRAME_ROOT,
    qualityFrameName,
} from '../common/QualityFrameArt';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { rewardGoodsOf, type IResGoodsInfo as IActivityGoodsInfo } from '../common/ResTypes';
import { MAIL_STATE_READ, MAIL_STATE_TAKEN, MAIL_STATE_UNREAD } from './MailTable';

export const MAIL_ART_ROOT = `${ART_ROOT}/mail`;

export const MAIL_ROW_BG_UNREAD_NAME = 'ml_row_v2';
export const MAIL_ROW_BG_READ_NAME = 'ml_row_v2_read';

export const MAIL_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    rowBgRead: 'ml_row_v2_read',
    splitLine: 'ml_split_line',
    contentBox: 'ml_content_box',
    mailDeco: 'ml_mail_deco',
    takenStamp: 'act_taken_stamp',
    mailIcon: 'ml_mail_icon',
});

export function mailArtPath(key: string): string | null {
    if (key === 'takenStamp') return spriteFramePath(COMMON_ART_ROOT, 'act_taken_stamp');
    const name = MAIL_ART_NAMES[key];
    return name ? spriteFramePath(MAIL_ART_ROOT, name) : null;
}

const MAIL_SHARED_ROW_BG_UNREAD = { root: MAIL_ART_ROOT, name: MAIL_ROW_BG_UNREAD_NAME } as const;

const MAIL_ROW_BG_READ = { root: MAIL_ART_ROOT, name: MAIL_ROW_BG_READ_NAME } as const;

export function mailRowArt(state: number): { root: string; name: string } {
    return state === MAIL_STATE_UNREAD ? MAIL_SHARED_ROW_BG_UNREAD : MAIL_ROW_BG_READ;
}

export function mailStateTextVisible(state: number): boolean {
    return state === MAIL_STATE_READ;
}

export function mailStampVisible(state: number): boolean {
    return state === MAIL_STATE_TAKEN;
}

export const MAIL_QUALITY_FRAME_ROOT = QUALITY_FRAME_ROOT;

export { qualityFrameName };

export function mailRewardIconRef(
    resId: number,
    items: ReadonlyMap<number, IActivityGoodsInfo>,
    resources: ReadonlyMap<number, IActivityGoodsInfo>,
): { root: string; name: string } | null {
    return resolveRewardIconRef(rewardGoodsOf(resId, items, resources));
}

export type { IActivityGoodsInfo };
