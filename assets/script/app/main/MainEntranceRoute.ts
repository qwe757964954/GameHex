export enum EntrancePopupKey {
    FirstRecharge = 'firstRecharge',
    SevenDay = 'sevenDay',
    MonthCardGift = 'monthCardGift',
    Gift = 'gift',
    Activity = 'activity',
    BattleToken = 'battleToken',
    Friend = 'friend',
    Mail = 'mail',
    Chat = 'chat',
    Role = 'role',
    LimitTimeBuy = 'limitTimeBuy',
    Wall = 'wall',
    TowerRecruit = 'towerRecruit',
}
export enum EntranceRoute {
    Popup = 'popup',
    None = 'none',
}

export type EntranceRouteEvent =
    | { readonly kind: EntranceRoute.Popup; readonly key: EntrancePopupKey }
    | { readonly kind: EntranceRoute.None };

export const WALL_ENTRANCE_URL = 'TabWalls';

const POPUP_URLS: Readonly<Record<string, EntrancePopupKey>> = {
    LayerFirstRecharge: EntrancePopupKey.FirstRecharge,
    LayerSevenDay: EntrancePopupKey.SevenDay,
    LayerGiftMonth: EntrancePopupKey.MonthCardGift,
    LayerGift: EntrancePopupKey.Gift,
    LayerActivity: EntrancePopupKey.Activity,
    LayerBattleToken: EntrancePopupKey.BattleToken,
    LayerFriend: EntrancePopupKey.Friend,
    LayerMail: EntrancePopupKey.Mail,
    LayerChat: EntrancePopupKey.Chat,
    TabRoleMain: EntrancePopupKey.Role,
    LayerLimitTimeBuy: EntrancePopupKey.LimitTimeBuy,
    [WALL_ENTRANCE_URL]: EntrancePopupKey.Wall,
    LayerTowerRecruit: EntrancePopupKey.TowerRecruit,
};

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
