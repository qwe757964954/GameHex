export const RESOURCES_BUNDLE = 'resources';
export const BATTLE_BUNDLE = 'battle';
export const BIGMAP_BUNDLE = 'bigmap';
export const MAIN_PAGES_BUNDLE = 'main-pages';

export const BUNDLE_DIRECTORIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
    [BIGMAP_BUNDLE]: [
        'image/concept',
        'image/design',
        'image/rally',
        'image/bigMapBG',
        'image/baseMapBG',
        'ui/BigMapCityPopup',
        'ui/BigMapInfoPopup',
        'ui/BigMapMonsterPopup',
        'ui/BigMapPage',
        'ui/BigMapPageHost',
        'ui/BigMapWorldTemplates',
        'ui/BigMapWorldView',
        'ui/RallyTeamPopup',
        'ui/RallyListPopup',
        'ui/AutoJoinPopup',
        'ui/RallyInvitePopup',
        'ui/RallyInviteAnswerPopup',
    ],
    [BATTLE_BUNDLE]: [
        'units',
        'ui/*',
        'image/effects',
        'image/barracks',
        'image/map-resource',
        'image/spawn-region',
        'image/gameui',
        'image/settlement',
        'image/projectile-trails',
        'image/bg_01',
    ],
    [MAIN_PAGES_BUNDLE]: [
        'ui/Role', 'ui/League', 'ui/Store', 'ui/card', 'ui/Gift', 'ui/BattleToken', 'ui/Fund', 'ui/Friend',
        'ui/Chat', 'ui/Mail', 'ui/PlayerInfo', 'ui/Hang', 'ui/Activity', 'ui/SevenDay',
        'ui/Celebration', 'ui/FirstRecharge', 'ui/LimitTimeAct', 'ui/MonthCardGift', 'ui/ShowReward',
        'ui/ItemInfo', 'ui/gm', 'ui/vscroll', 'ui/Guide', 'ui/adventure',
        'ui/Tower', 'ui/Wall', 'ui/RoleSkin', 'ui/Treasure',
        'image/role', 'image/league', 'image/store', 'image/card', 'image/card_lineup', 'image/card_board', 'image/card_quality_bonus', 'image/carddetail', 'image/carddetail_bg', 'image/gift', 'image/battletoken',
        'image/friend', 'image/chat', 'image/mail', 'image/playerinfo', 'image/hang', 'image/activity',
        'image/activityIcon', 'image/sevenDay', 'image/celebration', 'image/firstRecharge',
        'image/limitTimeAct', 'image/monthcard', 'image/showReward', 'image/iteminfo', 'image/itemdetail',
        'image/tower', 'image/wall', 'image/roleSkin', 'image/tabbar', 'image/equipdecompose',
        'icons/item', 'icons/equip', 'icons/gem', 'icons/cardHead', 'icons/card', 'icons/skill',
        'icons/militia',
        'image/guide',
        'video/guide',
        'image/role_forge', 'image/adventure', 'image/rankMatch',
        'ui/featureUnlock', 'image/featureUnlock',
    ],
});

interface IBundleRouteTable {
    readonly prefixes: readonly (readonly [string, string])[];
    readonly wildcards: readonly (readonly [string, string])[];
}

function buildBundleRouteTable(): IBundleRouteTable {
    const prefixes: Array<readonly [string, string]> = [];
    const wildcards: Array<readonly [string, string]> = [];
    for (const [bundle, dirs] of Object.entries(BUNDLE_DIRECTORIES)) {
        for (const dir of dirs) {
            if (dir.endsWith('/*')) wildcards.push([dir.slice(0, -1), bundle]);
            else prefixes.push([dir, bundle]);
        }
    }
    return { prefixes, wildcards };
}

const BUNDLE_ROUTES = buildBundleRouteTable();
const SLASH_CODE = 47;

export function bundleForPath(path: string): string | undefined {
    const { prefixes, wildcards } = BUNDLE_ROUTES;
    for (let index = 0; index < prefixes.length; index += 1) {
        const entry = prefixes[index];
        const dir = entry[0];
        if (path === dir
            || (path.length > dir.length && path.startsWith(dir) && path.charCodeAt(dir.length) === SLASH_CODE)) return entry[1];
    }
    for (let index = 0; index < wildcards.length; index += 1) {
        const entry = wildcards[index];
        const prefix = entry[0];
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        if (rest !== '' && !rest.includes('/')) return entry[1];
    }
    return undefined;
}
