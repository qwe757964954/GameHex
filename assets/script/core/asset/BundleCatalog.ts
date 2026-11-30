/**
 * Bundle 分包清单（2026-10-23 第二轮）。
 *
 * 首包保留 `resources`：config/、ui/login|loading|main|common|MainTask|territory|matching、
 * image/login|main|common|maintask|territory|matching|artifact|buildings|decor|legend|GameRank|setting|frame、
 * icons/common|main|head、skel/（含首屏 RedDot 依赖的 reddot）、塔防/（全局音频）、shaders/。
 *
 * 划分口径：只把**确定单一玩法域**使用的目录搬出首包；跨玩法复用（buildings/decor/territory/artifact）
 * 一律留首包，避免"进大世界/功能页需先下载战斗包"的坏耦合。
 */
export const RESOURCES_BUNDLE = 'resources';
export const BATTLE_BUNDLE = 'battle';
export const BIGMAP_BUNDLE = 'bigmap';
export const MAIN_PAGES_BUNDLE = 'main-pages';

/** 各 bundle 在 `assets/bundles/<name>/` 下的目录（相对路径）。迁移脚本与测试共用这一份。 */
export const BUNDLE_DIRECTORIES: Readonly<Record<string, readonly string[]>> = {
    // ⚠️ 2026-11-04 bundle 内 `image/bigmap/` **上提**成 `image/`，原来那条
    // `'image/bigmap'` 前缀隔离一起没了 —— 首包 `resources` 也有 `image/`，所以
    // **不能再登记 `'image'`**（会连带吞掉 `image/buildings`、`image/territory`、
    // `image/common` 等首包目录，`tests/bundle-scope.test.ts` 会直接红）。
    // 只能逐条登记 bigmap bundle 里**真实存在**的条目；新增图片务必同步这里，
    // 漏了就是「图不显示 + 零报错」（`tests/bigmap-bundle-coverage.test.ts` 兜底）。
    [BIGMAP_BUNDLE]: [
        'image/concept',
        'image/design',
        'image/bigMapBG',
        'image/baseMapBG',
        // 优先于 battle 的 ui/*，确保平铺后的预制体仍加载自 bigmap。
        'ui/BigMapCityPopup',
        'ui/BigMapInfoPopup',
        'ui/BigMapPage',
        'ui/BigMapPageHost',
        'ui/BigMapWorldTemplates',
        'ui/BigMapWorldView',
    ],
    [BATTLE_BUNDLE]: [
        'units',
        // 对局内 UI：`assets/bundles/battle/ui/*.prefab`，加载路径 `ui/<PrefabName>`。
        // 这里只能登记单段通配 `ui/*`，**不能**登记裸 `ui`：首包 `resources/ui/` 下还有
        // login|loading|main|common|MainTask|territory|matching|heroObtain，
        // 裸前缀会把它们整片吞进 battle（`tests/bundle-scope.test.ts` 钉着这条）。
        'ui/*',
        'image/effects',
        'image/barracks',
        'image/map-resource',
        'image/spawn-region',
        'image/gameui',
        'image/settlement',
    ],
    [MAIN_PAGES_BUNDLE]: [
        'ui/Role', 'ui/League', 'ui/Store', 'ui/card', 'ui/Gift', 'ui/BattleToken', 'ui/Friend',
        'ui/Chat', 'ui/Mail', 'ui/PlayerInfo', 'ui/Hang', 'ui/Activity', 'ui/SevenDay',
        'ui/Celebration', 'ui/FirstRecharge', 'ui/LimitTimeAct', 'ui/MonthCardGift', 'ui/ShowReward',
        'ui/ItemInfo', 'ui/gm', 'ui/vscroll', 'ui/Guide',
        'image/role', 'image/league', 'image/store', 'image/card', 'image/card_lineup', 'image/card_board', 'image/carddetail', 'image/carddetail_bg', 'image/gift', 'image/battletoken',
        // 升级弹窗的刷光条 `shine`（本目录现在只剩这一张图在用）。
        // 2026-11-25：升级特效改成 spine（`resources/skel/ddz_cj_nextlevel`，见 `CardUpgradeFx.prefab`），
        // 原来那套 15 帧 `007-2_run_loop_05..19` 与 `ui/card/anim/CardUpgradeFx.anim` 已删除；
        // 目录保留是因为 `shine` 仍按 `image/card_effect_levelup/shine/spriteFrame` 加载。
        'image/card_effect_levelup',
        'image/friend', 'image/chat', 'image/mail', 'image/playerinfo', 'image/hang', 'image/activity',
        'image/activityIcon', 'image/sevenDay', 'image/celebration', 'image/firstRecharge',
        'image/limitTimeAct', 'image/monthcard', 'image/showReward', 'image/iteminfo', 'image/itemdetail',
        'icons/item', 'icons/equip', 'icons/gem', 'icons/cardHead', 'icons/card', 'icons/skill',
        'icons/militia',
        // 新手引导立绘：762×1107 的单张大图，刻意不进 `image/role`（那目录有 auto-atlas，会被图集缩糊）
        'image/guide',
        // 装备锻造（强化 / 升级）蓝湖切图：17 张 720 宽 ui 图，独立 2048 图集 + 背景单图。
        'image/role_forge',
    ],
};

/**
 * 路径 → bundle 名（用于少数跨目录加载点：大世界美术同时取首包与 bigmap 资源）。
 * 未登记路径返回 undefined，即首包 `resources`。
 *
 * 登记项支持两种形式：目录前缀（`ui/Role` 命中 `ui/Role/Role`）与单段通配
 * （`ui/*` 只命中 `ui/<name>`，不命中 `ui/main/xxx`）。
 */
export function bundleForPath(path: string): string | undefined {
    for (const [bundle, dirs] of Object.entries(BUNDLE_DIRECTORIES)) {
        for (const dir of dirs) {
            if (dir.endsWith('/*')) {
                const prefix = dir.slice(0, -1);
                const rest = path.slice(prefix.length);
                if (path.startsWith(prefix) && rest !== '' && !rest.includes('/')) return bundle;
                continue;
            }
            if (path === dir || path.startsWith(`${dir}/`)) return bundle;
        }
    }
    return undefined;
}
