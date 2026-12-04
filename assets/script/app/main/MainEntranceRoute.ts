/** 主界面入口 open.url → 要打开的界面；只登记已落地界面的白名单，未登记返回 none。 */

// 这个联合必须写成单行：`tests/seven-day.test.ts` 用字面正则钉住它，改多行前先同步守卫。
export type EntrancePopupKey = 'firstRecharge' | 'sevenDay' | 'monthCardGift' | 'gift' | 'activity' | 'battleToken' | 'friend' | 'mail' | 'chat' | 'role' | 'limitTimeBuy' | 'wall';
/** EntranceRoute 的 kind 取值。 */
export enum EntranceRoute {
    Popup = 'popup',
    None = 'none',
}



export type EntranceRouteEvent =
    | { readonly kind: EntranceRoute.Popup; readonly key: EntrancePopupKey }
    | { readonly kind: EntranceRoute.None };

/** 已接线弹窗：open.url → 弹窗 key。逐字匹配，键与策划表一致。 */
export const WALL_ENTRANCE_URL = 'TabWalls';

const POPUP_URLS: Readonly<Record<string, EntrancePopupKey>> = {
    LayerFirstRecharge: 'firstRecharge',
    LayerSevenDay: 'sevenDay',
    LayerGiftMonth: 'monthCardGift',
    // 礼包（open refId=103，条件 battleLevel>=1 + notTiShen）。
    LayerGift: 'gift',
    // 活动（open refId=102，右侧 order=2）。
    LayerActivity: 'activity',
    // 战令（open refId=104，左列 order=3，通关第 1 关解锁）。
    LayerBattleToken: 'battleToken',
    // 好友（open refId=206，无条件）。
    LayerFriend: 'friend',
    // 邮件（open refId=301，红点 RDMail，无条件）。
    LayerMail: 'mail',
    // 聊天（open refId=13，belond=0 不在左右列，实际入口在 BottomHud/ChatBar；这里只守白名单）。
    LayerChat: 'chat',
    // 角色主界面（open refId=2，通关第 1 关解锁）。
    TabRoleMain: 'role',
    // 限时礼包（open refId=421）→ 限时活动三页签。
    LayerLimitTimeBuy: 'limitTimeBuy',
    [WALL_ENTRANCE_URL]: 'wall',
};

/** url → 路由。未登记 / 空值返回 none，不抛。 */
export function resolveEntranceRoute(url: string | null | undefined): EntranceRouteEvent {
    const key = typeof url === 'string' ? url.trim() : '';
    if (key.length > 0) {
        const popupKey = POPUP_URLS[key];
        if (popupKey) return { kind: EntranceRoute.Popup, key: popupKey };
    }
    return { kind: EntranceRoute.None };
}

export function isEntranceUrlRouted(url: string | null | undefined): boolean {
    return resolveEntranceRoute(url).kind !== EntranceRoute.None;
}

export function routedEntranceUrls(): readonly string[] {
    return Object.keys(POPUP_URLS);
}
