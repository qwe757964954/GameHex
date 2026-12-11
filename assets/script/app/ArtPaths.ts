/**
 * 美术资源路径表。业务脚本统一使用这里的常量，不要硬编码目录。
 *
 * Cocos 把每张 png 导成 SpriteFrame 子资源，装配路径为 `<root>/<name>/spriteFrame`，
 * 统一由 `spriteFramePath()` 拼。
 */

/** 美术大图根目录（页面背景、卡面、按钮等）。 */
export const ART_ROOT = 'image';

/** 主界面常驻图：底部导航、木牌底。 */
export const MAIN_ART_ROOT = `${ART_ROOT}/main`;

/** 主界面 HUD 专用件：头像框、等级圆徽、入口图标。 */
export const MAIN_HUD_ART_ROOT = `${MAIN_ART_ROOT}/hud`;

/** 主界面弹窗框：巡逻宝箱同款木牌 / 羊皮纸底板 / 关闭钮。 */
export const MAIN_POPUP_ART_ROOT = `${MAIN_ART_ROOT}/popup`;

/** 主界面宝箱弹窗切图（小按钮 `chest_btn_green/gold/blue` 也在这里）。 */
export const MAIN_CHEST_ART_ROOT = `${MAIN_ART_ROOT}/chest`;

/** 角色页切图（页签轨道 / 选中底）。 */
export const ROLE_ART_ROOT = `${ART_ROOT}/role`;

/** 跨 feature 复用的页面/组件大图根目录；新增时只在这里写真源。 */
export const HANG_ART_ROOT = `${ART_ROOT}/hang`;
export const CHAT_ART_ROOT = `${ART_ROOT}/chat`;
export const LEAGUE_ART_ROOT = `${ART_ROOT}/league`;
export const FRIEND_ART_ROOT = `${ART_ROOT}/friend`;
export const FIRST_RECHARGE_ART_ROOT = `${ART_ROOT}/firstRecharge`;
export const ACTIVITY_ART_ROOT = `${ART_ROOT}/activity`;
export const LOGIN_ART_ROOT = `${ART_ROOT}/login`;
export const SEVEN_DAY_ART_ROOT = `${ART_ROOT}/sevenDay`;
export const RANK_MATCH_ART_ROOT = `${ART_ROOT}/rankMatch`;
export const MAIN_ICON_ART_ROOT = `icons/main`;

/**
 * **主城底栏（2026-10-19 蓝湖改版）** —— 七格的图标 + 选中底板 + 底条。
 *
 * 与 `MAIN_ART_ROOT` 下那批 `btm_*` / `btn_*`（旧六格，选中/未选中各一张）是**两套**：
 * 新版蓝湖稿每格只有**一张**图标（`zjm_icon_*`），选中态靠底板 `nav_sel`（金色圆角块）表达，
 * 底条是 `nav_bg`（720×152，贴屏幕底）。
 *
 * 文件对应（切图名 → 工程名）：
 * `bg_01` → `nav_bg` ｜ `tab_02` → `nav_sel` ｜
 * `zjm_icon_sd/yx/ld/tz/lm/sj` → `nav_shop/hero/territory/challenge/alliance/world`。
 *
 * 角色格图标已归一到 `nav_role`，不再复用旧六格切图。
 */
export const MAIN_CITY_ART_ROOT = `${MAIN_ART_ROOT}/city`;

/**
 * 主界面顶部资源栏的**专用件**：头像框（`zjm_Headicon_bg`）、货币格底（`zjm_huobi_bg`）、
 * 血条/经验条（`zjm_hp_bar_fg`）、补货加号（`公用_按钮_加号`）。
 *
 * ⚠️ **货币图标不在这里**（2026-09-29 起）。原先这里同时放了 `图标_铜币` / `图标_幻灵玉` /
 * `图标_灵石` / `图标_体力` / `图标_经验值` 5 张，其中 4 张与 `RESOURCE_ICON_ART_ROOT`
 * **是同一份文件（同 md5）** ⇒ 一份图两个目录、两套口径。现在货币/属性类图标统一取
 * `RESOURCE_ICON_ART_ROOT`（真源 = `roleProperty.icon`），本目录只留上面那批 HUD 专用件。
 */
export const RESBAR_ART_ROOT = `${ART_ROOT}/main/resbar`;

/**
 * **资源类（货币 / 属性）图标目录** —— 全工程唯一真源。
 *
 * 对应 `roleProperty` 表 `iconIsPath = false` 那一支：表里存的是 FGUI 裸组件名
 * （`图标_铜币`），装配路径就是 `<本目录>/<icon>/spriteFrame`。
 *
 * 消费方：`common/RewardIcon.resolveRewardIconRef`（**唯一入口**，被 hang / gift /
 * celebration / battletoken / league / showReward 复用）、`main/MainResBarArt`（顶部货币条）。
 * 禁止新增 `const XXX = 'icons/resource'`；`HangArt.HJ_RESOURCE_ICON_ROOT` 是本目录的业务别名，
 * 必须继续转发这里。
 */
export const RESOURCE_ICON_ART_ROOT = `icons/resource`;

/**
 * 通用图标目录（`icons/common`）：`item` 表里按路径直通的那些图，以及 `roleProperty` 的
 * 少数例外（`图标_联盟贡献` / `图标_补天神石`，见 `ResTypes.ROLE_PROPERTY_ICON_ROOT_OVERRIDE`）。
 *
 * ⚠️ 与 `COMMON_ART_ROOT`（`image/common`，通用底图与按钮）**不是一个目录** ——
 * 名字像、值不同，别互相转发。
 */
export const COMMON_ICON_ART_ROOT = `icons/common`;

/** 卡牌阵容页大图：卡面 / 站台 / 垫盘 / 品级框。 */
export const CARD_ART_ROOT = `${ART_ROOT}/card`;

/** 卡牌详情页整套透明切图（面板 / 六边形 / 图标 / 按钮）。 */
export const CARD_DETAIL_ART_ROOT = `${ART_ROOT}/carddetail`;

/** 卡牌阵容 / 布阵页图标：职业角标。 */
export const ICON_ART_ROOT = `icons/card`;

/**
 * 六边形技能图标（`icons/skillArt`）：卡牌详情技能链与战斗「兵营信息」面板共用同一套，
 * 文件名 = 技能名（`pvpSkillPlan.skillName`）。
 *
 * ⚠️ 刻意放**首包** `resources`：两处分别属于元进度页与对局 HUD，跨玩法复用的美术按
 * `BundleCatalog` 的口径留首包，免得任一侧为了四个技能格先去下一个分包。
 * 图已烘好六边形遮罩（91×102，与卡牌详情 `jineng_01.png` 同轮廓），运行时不再套 `Mask`。
 */
export const SKILL_ICON_ART_ROOT = `icons/skillArt`;

/** 布阵卡池卡框。 */
export const FRAME_ART_ROOT = `${ART_ROOT}/frame`;

/** 通用底图与按钮。 */
export const COMMON_ART_ROOT = `${ART_ROOT}/common`;

/** 公共 UI 件（按钮 / 关闭 / 面板）的专用目录，避免继续散在 `image/common` 根下。 */
export const COMMON_UI_ART_ROOT = `${COMMON_ART_ROOT}/ui`;
export const UI_BUTTON_ART_ROOT = `${COMMON_UI_ART_ROOT}/button`;
export const UI_CLOSE_ART_ROOT = `${COMMON_UI_ART_ROOT}/close`;
export const UI_PANEL_ART_ROOT = `${COMMON_UI_ART_ROOT}/panel`;

/**
 * 「获得奖励」弹窗切图（`sr_glow` 径向柔光 / `shine` 白光带）：目录在 **main-pages 分包**，
 * 首包页面要加载它必须带 `bundleForPath()` 路由，否则拿不到（`image/common` 里的同名柔光点
 * `cu_star_01` 才是首包那一张）。
 */
export const SHOW_REWARD_ART_ROOT = `${ART_ROOT}/showReward`;

/** 匹配页页面大图：头像占位、神器、雷达、阵营旗、展示底图。 */
export const MATCH_ART_ROOT = `${ART_ROOT}/matching`;

/**
 * 匹配页信息条槽位配色（资源在 `MATCH_ART_ROOT` 下）。
 *
 * 槽位 0 = 我方（蓝），1~3 = 对手（红 / 紫 / 黄）—— 人数由本局实际参与方决定（2~4 人）。
 * 由 `MatchPlayerItem.applySlot()` 在运行时按槽位取图：条底 / 数值底 / 搜索条底 / 空头像盘染色
 * **四张表必须等长**（`MatchSlots.MATCH_SLOT_ART_COUNT` 运行期按最短一张夹取，
 * `tests/matching-participants.test.ts` 有等长守卫）。新增配色四张一起补。
 */
export const MATCH_SLOT_BARS: readonly string[] = Object.freeze(['zdpp_dik_01', 'zdpp_dik_02', 'zdpp_dik_03', 'zdpp_dik_04']);

/** 槽位配色的战力/奖杯数值底（`frame_01..04`，115×27 深色圆角条）。 */
export const MATCH_SLOT_PILLS: readonly string[] = Object.freeze(['frame_01', 'frame_02', 'frame_03', 'frame_04']);

/**
 * 匹配中（搜索态）的整条条底：638×141，顶部 46px 亮色抬头 + 95px 主色，**不带**头像盘。
 *
 * `zdpp_dik_01..04` 左上角把空头像盘烘焙进了图里，搜索态再叠 `SearchAvatar` 会露出两层圆盘；
 * 这四张是纯条底，运行时和 `SearchAvatar` 叠用（空盘位置仍由 prefab 的 `SearchAvatar` 控制）。
 */
export const MATCH_SEARCH_BARS: readonly string[] = Object.freeze(['search_bar_01', 'search_bar_02', 'search_bar_03', 'search_bar_04']);

/**
 * 匹配中空头像盘的按槽位染色（蓝 / 红 / 紫 / 黄，与 `MATCH_SLOT_BARS` 同序）。
 *
 * 空盘本身是一张白色圆盘，运行时按槽位乘色；新增配色必须与条底 / 数值底 / 搜索条底一起补齐。
 */
export const MATCH_SLOT_TINTS = [
    [44, 76, 132],
    [122, 40, 40],
    [105, 82, 167],
    [132, 74, 18],
] as const;

/** 匹配页卡牌品级框：金 / 紫 / 蓝 / 绿（88×88，`image/matching`）。 */
export const MATCH_CARD_FRAME_ART: Readonly<Record<'gold' | 'purple' | 'blue' | 'green', string>> = Object.freeze({
    gold: 'card_frame_gold',
    purple: 'card_frame_purple',
    blue: 'card_frame_blue',
    green: 'card_frame_green',
});

/**
 * 职业角标（`icons/card/yx_zhiye_*`），键与 `cardUiArtClass.class` 的英文美术键一致。
 * 值必须等于表 `badge` 列的末段；`tests/card-art-config.test.ts` 有守卫，改表时同步这里。
 */
export const CARD_ROLE_ICON_BY_CLASS: Readonly<Record<string, string>> = Object.freeze({
    archer: 'yx_zhiye_ss',
    warrior: 'yx_zhiye_zs',
    mage: 'yx_zhiye_fs',
    tank: 'yx_zhiye_tk',
});

/**
 * 神器图标：`image/artifact`（与对局里的神器格**同一张图**、同一个根）。
 *
 * ⚠️ **别再用 `image/matching/icon_faqi.png`** —— 那是一张固定占位图（蓝色法杖），
 * 与玩家实际带的神器无关。图标**资源名**真源= `pvpArtifact[].icon`（如 `霜封冰刃`），
 * 装配路径 `image/artifact/<icon>/spriteFrame`，由 `spriteFramePath()` 拼。
 */
export const ARTIFACT_ART_ROOT = `${ART_ROOT}/artifact`;

/**
 * 中立资源点图标：`image/map-resource`（`gold` / `mine` / `chest`，同一套 128×128 画布；
 * 另含 `coin_icon` = **单枚金币 icon**，金币飞行特效的贴图）。
 *
 * 格子内图标由 `ZCGameHex.prefab` 硬绑；这里提供装配常量给「运行时按名加载」的场景
 * （金币飞行特效 = `coin_icon`，与 HUD 金币栏 / 格子金币图标同款，见
 * `ZCGameLoader.loadGoldCoinFrame`；**不是** `gold.png` 那张金币堆+钱袋装饰插画）。
 */
export const MAP_RESOURCE_ART_ROOT = `${ART_ROOT}/map-resource`;

/**
 * 自选主城「区域提示气泡」切图：`image/spawn-region`（`frame_01` 绿 / `frame_02` 红）。
 *
 * ⚠️ 九宫格底图**刻意不建 auto-atlas.pac**（合图会丢 border，SLICED 拉伸就坏了），
 * 两帧 meta 均为 `packable: false`。换图/加帧时别往这个目录补 pac。
 */
export const SPAWN_REGION_ART_ROOT = `${ART_ROOT}/spawn-region`;

/** 玩家头像。 */
export const HEAD_ART_ROOT = `icons/head`;

/** 兵种头像与卡牌专属角色图，共用同一份图片和自动图集。 */
export const CARD_HEAD_ART_ROOT = `icons/cardHead`;

/** 主界面活动入口图标。 */
export const ACTIVITY_ICON_ART_ROOT = `${ART_ROOT}/activityIcon`;

/** FairyGUI 包名 → 资源根目录映射。 */
export const ICON_PACKAGE_ART_ROOT: Readonly<Record<string, string>> = Object.freeze({
    '图标_兵种_头像': CARD_HEAD_ART_ROOT,
    '图标_武将': HEAD_ART_ROOT,
    '图标': HEAD_ART_ROOT,
    '图标_主界面': ACTIVITY_ICON_ART_ROOT,
});

/** 建筑图标：金矿 / 兵营 / 防御塔 / 城墙。 */
export const BUILDING_ART_ROOT = `${ART_ROOT}/buildings`;

/** 章节领地专用建筑：主城 / 普通据点 / 首领据点。 */
export const TERRITORY_BUILDING_ART_ROOT = `${ART_ROOT}/territory/buildings`;

/** 章节领地页面大图：背景等根目录资源。 */
export const TERRITORY_ART_ROOT = `${ART_ROOT}/territory`;

/**
 * 领地海面（卡通深海）：静止底图 + 两张无缝波光 tile。
 *
 * 三层是**一套**（同一批美术出的明度 / 色相），换底图必须同时看两张 tile 的加法亮度，
 * 所以单开一个目录，别和 `TERRITORY_ART_ROOT` 根目录里的 UI 小图混在一起。
 * 目录内的文件按交付文档原名存放，不做二次重命名。
 */
export const TERRITORY_SEA_ART_ROOT = `${TERRITORY_ART_ROOT}/sea`;

/**
 * 章节宝箱（开箱表演用）。
 *
 *  ⚠️ 与 `TERRITORY_BUILDING_ART_ROOT` 分开：宝箱是**表演道具**，不是地图建筑 ——
 *  早先借用「固定资源」站点那张建筑图当箱子，切开后接缝落在建筑屋顶上（实机很难看），
 *  现在改用独立的开盖宝箱图（`zw_0005`）。
 */
export const TERRITORY_CHEST_ART_ROOT = `${ART_ROOT}/territory/chest`;

/**
 * 「领地宝箱开启」奖励页切图（蓝湖「宝箱开启」设计稿，画布 720×1610，**7 张**）。
 *
 *  切图都是 xhdpi `sliceScale = 2` 导出的 **1:1 设计像素**，用的时候不要再乘缩放：
 *   `bg` 720×1610（整屏渐变底）、`chest` 282×277（开启态灰橙金属箱，透明底）、
 *   `card_01..04` 139×185（橙 / 紫 / 绿 / 蓝四色卡框）、`band` 122×29（数量底条，黑 + alpha≈117）。
 *
 *  ⚠️ 卡框是**整图**不是九宫格（`trimType: none`、不留 border）：换图时别改成 SLICED，
 *  否则 3px 亮边会被拉成柱子。命名 `01..04` 是设计稿原序（橙/紫/绿/蓝），
 *  与工程品质序（1 白…5 橙…8 将）**不是**一回事，映射见 `TerritoryChestOpenArt`。
 */
export const TERRITORY_CHEST_OPEN_ART_ROOT = `${ART_ROOT}/territory/chest_open`;

/**
 * 「宝箱开启」整屏底图的目录 = `image/` 根。
 *
 * ⚠️ 720×1610 超过 `image/territory` 自动图集的 1024 页高，放进 `territory/chest_open/`
 * 构建期会被切图（`tests/auto-atlas-capacity.test.ts` C4 直接红）。`image/` 根按规范
 * 禁止放 pac（`docs/AI架构与代码规范.md` §7.3.2），天然是「不进图集的大图区」——
 * `bg_match`（同样 720×1610）也在这里。别为了路径整齐把它挪回子目录。
 */
export const TERRITORY_CHEST_OPEN_BG_ART_ROOT = ART_ROOT;

/**
 * 「宝箱开启」弹窗的 7 张切图名：`bg` 在 `TERRITORY_CHEST_OPEN_BG_ART_ROOT`，
 * 其余 6 张在 `TERRITORY_CHEST_OPEN_ART_ROOT`（随 `image/territory` 的 auto-atlas 合批）。
 * 统一用 `chestOpenArtPathOf` 拼路径，别自己拼。
 */
export const TERRITORY_CHEST_OPEN_ARTS = {
    bg: 'bg_chest_open',
    chest: 'chest_open_chest',
    band: 'chest_open_card_band',
    frameOrange: 'chest_open_card_01',
    framePurple: 'chest_open_card_02',
    frameGreen: 'chest_open_card_03',
    frameBlue: 'chest_open_card_04',
} as const;

/**
 * 「获得英雄」全屏展示页切图（蓝湖「获得英雄」设计稿，画布 720×1610，**7 张**）。
 *
 *  切图是 xhdpi `sliceScale = 2` 导出的 **1:1 设计像素**，不要再乘缩放：
 *  `bg` 720×1610（橙色放射底图，放在 `image/` 根，**不进图集**）、
 *  `rays` 690×690（卡后光效）、`title` 427×54（「获得传说英雄碎片!」标题是**导出图**不是文字）、
 *  `plate` 252×51（名牌底）、`shard` 53×52（碎片图标）、
 *  `barBg` 270×42 / `barFill` 255×27（碎片进度条底与填充）。
 *
 *  ⚠️ 英雄立绘**不在这 7 张里**：设计稿那个 421×426 的 `yedanzhanshi` 是工程内同一份
 *  Spine 骨架（`skel/椰蛋战士`），由 `HeroObtainPage` 运行时挂 `CardUnitPreview` 播 idle；
 *  影子也随骨骼自带，不再单独切图。
 */
export const HERO_OBTAIN_ART_ROOT = `${ART_ROOT}/hero_obtain`;
/** 整屏底图目录 = `image/` 根（720×1610 超过 `image/hero_obtain` 图集页高，进图集会被切）。 */
export const HERO_OBTAIN_BG_ART_ROOT = ART_ROOT;

export const HERO_OBTAIN_ARTS = {
    bg: 'bg_hero_obtain',
    rays: 'hdyx_guang',
    title: 'hdyx_title',
    plate: 'hdyx_xxk_di',
    shard: 'hdyx_icon_suipian',
    barBg: 'hdyx_progress_bg',
    barFill: 'hdyx_progress_01',
} as const;

/** 切图名 → resources 路径（`bg` 在 `image/` 根，其余在 `image/hero_obtain/`）。 */
export function heroObtainArtPathOf(name: typeof HERO_OBTAIN_ARTS[keyof typeof HERO_OBTAIN_ARTS]): string {
    return name === HERO_OBTAIN_ARTS.bg
        ? `${HERO_OBTAIN_BG_ART_ROOT}/${name}`
        : `${HERO_OBTAIN_ART_ROOT}/${name}`;
}

/**
 * 章节地图的**未解锁云**（覆盖没露出来的格位）。
 *
 *  两套图同目录、按前缀区分，**别混着 loadDir 一把取**：
 *  · `cloud_idle_0..4` = 未解锁的**静止**图（2026-10-23 起只用第 0 张，1~4 暂时不用）；
 *  · `cloud_dissolve_0..1` = 解锁消散（2 帧：裂成环 → 几乎散尽），**唯一会播的序列**。
 *
 *  ⚠️ 图在 `image/territory/` 这棵树的**同一份** `auto-atlas.pac` 覆盖范围内（子目录不放 pac），
 *  所以这几张被打进同一张图集，同帧的云能合批。
 */
export const TERRITORY_CLOUD_ART_ROOT = `${ART_ROOT}/territory/cloud`;

/**
 * 「随机资源格」奖励**读数**（飘字那一条）统一用的图标：`种族经验球_随机`。
 *
 *  ⚠️ 这里故意存**完整 resources 相对路径**（不是 root + 名字）：它与 `item.icon` 同形状，
 *  图在 **`main-pages` 分包**的 `icons/item/` 下，所以装配时走 `spriteFramePathOf()` +
 *  `CocosAssetService` 的 `bundleForPath` 自动选包 —— 与 `item` 表那一支完全同一条链。
 *
 *  ⚠️ **不是表驱动的**：当前 `item` / `roleProperty` 两张表里没有任何 `resId` 指向这张图
 *  （它只是美术给「随机种族经验值」这个玩法槽位出的占位图）。所以这里写死路径，而不是
 *  去表里查一个 `resId`。真源变了改这一行即可，别在页面里再写一份。
 *
 *  2026-12-07（第 125 批）起，它同时是**全部动画通道**里种族经验的统一图
 *  （随机格喷发 / 固定格开箱喷泉 / 飞出图标 / 读数），见 `common/RewardFxArt`。
 *  奖励弹窗与开箱揭晓页仍按 `resId` 各查自己的图，不走这一支。
 */
export const TERRITORY_RANDOM_GAIN_READOUT_ART = 'icons/item/种族经验球_随机';

/**
 * 卡牌碎片在**动画**里的统一图，下标 = 品阶 - 1（0 绿 / 1 蓝 / 2 紫 / 3 金）。
 *
 * 2026-12-07（第 125 批）需求：*「任何卡牌碎片都只用卡牌碎片的颜色（对应自己品阶的颜色，
 * 绿蓝紫金），不再使用自己的头像碎片 icon，只有奖励弹窗内细分」*。
 *
 * 为什么按颜色而不按头像：喷发粒子 64px、飞出图标 46~59px，一屏十几颗同时动，
 * 头像碎片在这个尺寸上糊成一团 —— 玩家读得出「绿的 / 金的」，读不出「是哪个英雄」。
 *
 * 🔴 这四张图的 `originalSize` 都是 100×100（与 `种族经验球_随机` 同规格），粒子槽是
 * 等比方槽，换成非方图会在 `Sprite.SizeMode.CUSTOM` 下被拉变形。
 */
export const TERRITORY_CARD_FRAGMENT_FX_ARTS: readonly string[] = Object.freeze([
    'icons/item/卡牌碎片_绿色',
    'icons/item/卡牌碎片_蓝色',
    'icons/item/卡牌碎片_紫色',
    'icons/item/卡牌碎片_金色',
]);

/** 章节领地专用 HUD：标题框与章节按钮。 */
export const TERRITORY_UI_ART_ROOT = `${ART_ROOT}/territory/ui`;
/**
 * 地块抬起后**原位开口**的底部发光序列帧（8 帧，`hex_ground_glow_01..08`，同画布 130×239）。
 *
 * 对局（`ZCHexView` 的 `GroundGlow`）与领地地图（`TerritoryHexFlip`）**共用这一份**，
 * 所以放这里当唯一真源，两边都别写自己的路径。
 */
export const HEX_GROUND_GLOW_ART_ROOT = `${ART_ROOT}/effects/hex_ground_glow`;

/**
 * 翻格「脉冲」序列帧（**5 帧** `hex_pulse_0..4`，320×320 透明底，靠 `sprite.color` 乘色）。
 *
 * 2026-10-19 换成美术给的新一套：**缩放与不透明度全部烘焙进图**（1.00→1.78 倍、70%→15%），
 * 视图只按 10fps 选帧，不许在节点上再叠 scale / opacity 动画。只有对局在用（`ZCHexView`）。
 *
 * 🔴 落地的图**被处理过**：美术原稿中心那块六边形是**实心**的（画的是「地块本体」参考色），
 * 直接盖到地块上会把整块地皮盖成淡紫。`tools/gen_hex_pulse_layer.py` 把本体压到
 * **35% 不透明度**（`BODY_ALPHA`）—— 比彻底挖空更实一点、又能透出地块的阵营色与图标，
 * 外圈的波原样保留。帧数与 320 画布不变 ⇒ 换图时**要么**用同款处理后的图，
 * **要么**把本路径指回去再改视图。
 *
 * 🔴 旧的那套 30 帧 `effects/hex_pulse/fkz_00..29`（155×144，配 `shaders/hex-pulse.effect`
 * 做径向虚化）**已退役**，图片目录已于 2026-11-27 删除（无任何加载路径）；
 * `shaders/hex-pulse.effect` 仍留在 `resources/shaders` 做对照，但代码不再加载。
 */
export const HEX_FLIP_PULSE_ART_ROOT = `${ART_ROOT}/effects/hex_pulse_seq`;

/**
 * 中立资源点「神器充能」被**领取**那一刻，格心原地炸开的蓝色爆炸序列帧
 * （**18 帧** `artifact_claim_burst_00..17`，90×90 透明底）。
 *
 * 需求 2026-10-26：*「战斗神器领取的时候加个特效」*，美术给的是 `蓝色爆炸`
 * （原稿 `032 SLBLJS levelup-1_00..17.png`）。这里只做**一次性原地播放**：
 *   · 位置钉在**格子中心**（不跟着飞向神器栏的那个图标跑 —— 那是另一条通道）；
 *   · 放大 / 淡出**没有**烘焙进图，所以视图必须自己按帧序号换帧 + 走 `UIOpacity`
 *     线性淡出（与 `hex_pulse_seq` 那套「全烘焙、只换帧」不同，别照抄那一套）；
 *   · 帧率 / 显示边长见 `ZCNeutralRewardFx` 的 `ZC_ARTIFACT_CLAIM_BURST_*`。
 *
 * ⚠️ 目录里**只许放这一套 18 帧**：加载器是「扫全目录按名排序」，混进第 19 张就变成 19 帧。
 */
export const ARTIFACT_CLAIM_BURST_ART_ROOT = `${ART_ROOT}/effects/artifact_claim_burst`;

/** 月卡礼包美术。 */
export const MONTHCARD_ART_ROOT = `${ART_ROOT}/monthcard`;

/** 通用 UI 图：问号、血条、进度条等。 */
export const GAMEUI_ART_ROOT = `${ART_ROOT}/gameui`;

/**
 * **自选地图局**里中立资源格的占位图：`image/gameui/whh`（118×138 的金色问号）。
 *
 * 🔴 2026-10-23 山猫口径：*「自选的时候，中立资源，使用这个图标，不让玩家看到箱子是什么，
 * 因为中立资源是进游戏根据随机」*。
 *
 * `cityMode: 'select'` 的对局在**选点阶段**还不能让玩家看出哪格是宝箱 / 金矿 / 金币 / 神器点
 * （资源是进游戏才随机的）⇒ 一律盖这张问号，选完点开始打时才露出真图。
 *
 * ⚠️ 与 `image/gameui/zd_faqi`（91×94）无关：那张是 HUD 神器按钮的通用图。
 * 也与 HUD 底部神器按钮**无关** —— 那个显示的是玩家自己的神器，不遮蔽（2026-10-23 首版改错过一次）。
 */
export const NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME = 'whh';

/**
 * 「对局内排行榜」美术（蓝湖「排行榜」设计稿，11 张切图）。
 *
 * ⚠️ 每张单图都得拼 `/spriteFrame`（规则 142）—— `resources.load` 裸路径报的是
 * `Bundle resources doesn't contain ...`，**不是 404**，极易误判成「美术没交图」。
 * 用 `spriteFramePath(GAME_RANK_ART_ROOT, name)` 拼，别手写字符串。
 */
export const GAME_RANK_ART_ROOT = `${ART_ROOT}/GameRank`;

/** 地图装饰根目录。 */
export const DECOR_ART_ROOT = `${ART_ROOT}/decor`;

/**
 * 「传说卡牌出场横幅」美术（抽到金卡时弹出的整条横幅）。
 *
 *  切图来自蓝湖「出场横幅」设计稿（720×1665，四组同构、每色一组）：`legend_banner_01~04` 是四色底板、
 *  `legend_ring_01~04` 是同色头像环、`legend_title` 是固定的「传说卡牌」标题。
 * 设计稿里的角色立绘**不导出**：运行时用该卡产出的兵种 idle 立绘（与卡面同一条解析链）。
 */
export const LEGEND_BANNER_ART_ROOT = `${GAMEUI_ART_ROOT}/legend`;

/** 拼 SpriteFrame 装配路径：`<root>/<name>/spriteFrame`。 */
export function spriteFramePath(root: string, name: string): string {
    return `${root}/${name}/spriteFrame`;
}

/** 装饰图装配路径。 */
export function decorFramePath(art: string): string {
    return `${art}/spriteFrame`;
}

/**
 * 「数据里直接存了 resources 相对路径」时的装配路径（幂等）。
 *
 * `item.icon` 这类字段存的是图片资源本身的路径（如 `icons/item/图标_兵书随机`），
 * **不能**直接拿去 `resources.load(path, SpriteFrame)` —— 实测（2026-09-23，编辑器预览）：
 *
 *   资源在 resources bundle 的索引里只登记 `xxx/spriteFrame`（`icons/*`、`image/*` 全都如此，
 *   `getDirWithPath('icons/common', SpriteFrame)` 返回的 78 条路径**全部**带后缀），
 *   裸路径 `xxx` 根本没有登记 ⇒ 报 `Bundle resources doesn't contain xxx`
 *   （`image/card/*` 这种用了很久的目录同样如此，与自动图集无关）。
 *
 * 所以凡是从数据里拿到完整路径的地方，一律先过这里再 load。
 */
export function spriteFramePathOf(artPath: string): string {
    return artPath.endsWith('/spriteFrame') ? artPath : `${artPath}/spriteFrame`;
}

/** 缓存键：`<root>/<name>`，避免同名图串图。 */
export function artKey(root: string, name: string): string {
    return `${root}/${name}`;
}
