/**
 * 「联盟」P4（**联盟商店 `LeagueStore` + 联盟捐献 `LeagueDonate` + 每日砍价 `LeagueDiscount`**）
 * 的回归网。
 *
 * 与 `league-hall*.test.ts` / `league-apply-edit.test.ts` / `league-join-create.test.ts` 同一套五段口径：
 *
 *   A. **文案口径**（`LeagueTexts`）—— 三个面板的标题 / 提示 / 模板，逐条对 `mL.json` 的 id。
 *   B. **美术口径**（`LeagueArt`）—— P4 的图名别名、`TY_btn21` 进九宫格集合而 `TY_btn20 / TY_btn10` **不进**、
 *      置灰色板、奖励图标两支分流；2026-12-23 商店效果图改版：弹窗/木牌/关闭钮/内凹底框/黄色按钮复用
 *      `common` 公共切图 + `alliance_shop_*` 增量切片与四档品质框覆盖。
 *   C. **数据口径**（`LeagueTable`）—— `parseLeagueP4Config` / `parseUnionShopRows` /
 *      `buildLeagueStoreRowViews` / `hasLeagueStoreRedDot` / `leagueShopBuyTimesOf` /
 *      `parseUnionDiscountRows` / `buildLeagueDiscountRows` / `buildLeagueDiscountView` /
 *      `leagueDiscountPageIndex` / `formatLeagueCountdown` / `canLeagueBargain` /
 *      `canLeagueBuyBargain`。
 *   D. **prefab 结构 + 几何**（`ui/League/LeagueStore|LeagueDonate|LeagueDiscount.prefab`）
 *      —— `D1`~`D10`：脚本 cid（从 `.ts.meta` 反解，禁手抄）、全 UI_2D、顶层渲染序、
 *      每个视觉框逐条对 FGUI 原 XML（商店=2026-12-23 效果图 656×938 公共板）、图 uuid + 九宫格 type、Label 排版、
 *      虚拟列表装配、嵌套红点实例、`@property` 逐条。
 *   E. **页面逻辑 / 调用约定**（源码文本）—— 三页的「读缓存不发列表请求」、商店的三支分叉、
 *      捐献的「广告未接入不发包」、砍价的「现价二次确认」「置灰不关交互」「定时器幂等」。
 *
 * ## 口径真源
 *
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/主界面_联盟/商店/组件_联盟_商店.xml`、
 *     `…/商店/组件_联盟_捐献.xml`、`…/商店/组件_联盟_砍价.xml`、`…/组件/组件_联盟_商店Item.xml`、
 *     `…/组件/按钮_商店_购买.xml`、`…/组件/按钮_联盟_广告.xml`、
 *     `共用组件/组件/按钮/按钮_公共_通用.xml`、`共用组件/组件/物品框/组件_公用_道具.xml`
 *   - 表：`assets/remoteRef/unionShop.json`（9 行）、`unionDiscount.json`（6 行）、
 *     `gameConfig.json`（`[{key,value}]`，143 行）、`roleProperty.json`（17 行）
 *   - 老端：`client/.../league/play/LayerLeagueStore.ts`、`LayerLeagueDonate.ts`、`LayerLeagueDiscount.ts`、
 *     `client/.../model/expr/RD/Client/RDLeague.ts`、`TabLeagueMain.ts`
 *   - 本项目：`assets/script/app/league/**`
 *
 * ## ⚠️ P4 里几条**刻意与直觉相反**的口径（回归点，别"顺手改对"）
 *
 *   ① **商店行按钮不关 `interactable`**：FGUI 的 `grayed` **点得动**，老端靠 click 内三支做
 *      「已售罄 / 不足」提示 ⇒ 关了交互那两条提示永远出不来（只染 `color`）。
 *   ② **商店恒关红点**：`TabLeagueMain.updateRD()` 里 `btn_shop.com_rd` 那两行是**注释掉的**，
 *      `RDLeague.OnComputeResult()` 里同一段也是注释掉的（连 `LayerLeagueStore` 里 `btn_buy.com_rd`
 *      也被注释）⇒ 入口 + 行内按钮**两处都恒关**。
 *   ③ **砍价的「金币」是 `coin`(10)，不是 `unionCoin`(11)**：`coin=10` 才是扣的钱与按钮图标；
 *      `unionCoin=11 / unionContri=13` 是**捐出去到手的奖励**。
 *   ④ **砍价的确认框填的是现价** `priceNow`（老端 `StringUtil.format(UNION_BUY_BAR_COMFORM, this.priceNow)`）。
 *   ⑤ **砍价倒计时的截止时刻 = 协议 `resetTime`（**毫秒**）+ 1 天**：服务端 `resetTime` 来自
 *      `CommonUtils.getTodayZeroTimestamp()`（`toEpochMilli()`，ms）⇒ Repository 里要 `/1000` 折成秒，
 *      页面再加 `LEAGUE_DISCOUNT_RESET_DAY_SECONDS`(86400)。少除 1000 会算成十几万小时。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { readSmallRefRows } from './helpers/ref-kvc';

import {
    LEAGUE_DISCOUNT_ART,
    LEAGUE_DONATE_ART,
    LEAGUE_HALL_ART,
    LEAGUE_POPUP_ART,
    LEAGUE_STORE_ART,
    LEAGUE_TINT,
    leagueRewardIconRef,
    leagueSpriteType,
    leagueStoreSlotFramePath,
} from '../assets/script/app/league/LeagueArt';
import {
    buildLeagueDiscountRows,
    buildLeagueDiscountView,
    buildLeagueStoreRowViews,
    canLeagueBargain,
    canLeagueBuyBargain,
    formatLeagueCountdown,
    formatLeagueBalance,
    hasLeagueStoreRedDot,
    LEAGUE_COIN_RES_ID,    LEAGUE_DISCOUNT_RESET_DAY_SECONDS,
    LEAGUE_P4_CONFIG_DEFAULTS,
    LEAGUE_P4_CONFIG_KEYS,
    LEAGUE_UNION_COIN_RES_ID,
    LEAGUE_UNION_CONTRI_RES_ID,
    LEAGUE_UNION_DISCOUNT_TABLE,
    LEAGUE_UNION_GOLD_RES_ID,
    LEAGUE_UNION_SHOP_TABLE,
    leagueDiscountPageIndex,
    leagueShopBuyTimesOf,
    parseLeagueP4Config,
    parseUnionDiscountRows,
    parseUnionShopRows,
} from '../assets/script/app/league/LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from '../assets/script/app/league/LeagueTexts';
import { resolveRewardIconRef } from '../assets/script/app/common/RewardIcon';
import { parseRolePropertyRows, ROLE_PROPERTY_ICON_ROOT_OVERRIDE } from '../assets/script/app/common/ResTypes';
import { RESOURCE_ICON_ART_ROOT } from '../assets/script/app/ArtPaths';
import { assetExists, assetPath } from './helpers/asset-paths';

const STORE_PAGE_TS = 'assets/script/app/league/LeagueStorePage.ts';
const REPO_TS = 'assets/script/app/league/LeagueRepository.ts';
const DONATE_PAGE_TS = 'assets/script/app/league/LeagueDonatePage.ts';
const DONATE_CONTROLLER_TS = 'assets/script/app/league/LeagueDonateController.ts';
const DONATE_MODEL_TS = 'assets/script/app/league/LeagueDonateModel.ts';
const DONATE_COMPOSITION_TS = 'assets/script/app/bootstrap/LeagueDonatePopupComposition.ts';
const DISCOUNT_PAGE_TS = 'assets/script/app/league/LeagueDiscountPage.ts';
const ROW_TS = 'assets/script/app/league/LeagueStoreRow.ts';
const DISCOUNT_ROW_TS = 'assets/script/app/league/LeagueDiscountRow.ts';
const TEXTS_TS = 'assets/script/app/league/LeagueTexts.ts';

const read = (path: string): string => readFileSync(path, 'utf8');
/** 去注释（`E` 段全是文本断言，注释里出现同一句话不算数）。 */
const strip = (src: string): string =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

/**
 * ⚠️ 远程表是 `{k:[列名…], v:[[值…],…]}` 的**列式**结构（`toRefRows` 要求 `k`/`v` 成对且列数匹配）。
 * 手写一个只有 `v` 的表会被判成**空表**（静默 —— 不抛、不 warn），断言就变成「全空」而不是「解析错」。
 * 这里统一走这两个常量，避免再手滑。
 */
const SHOP_KEYS = ['id', 'desc', 'rewards', 'priceType', 'cost', 'limitType', 'limitDesc', 'freeTimes', 'adTimes', 'limit'];
const DISCOUNT_KEYS = ['id', 'rewards', 'priceType', 'cost', 'minPrice'];
/** 造一张 `unionShop` 形状的列式表。 */
const shopCols = (v: unknown[][]): { k: string[]; v: unknown[][] } => ({ k: SHOP_KEYS, v });
/** 造一张 `unionDiscount` 形状的列式表。 */
const discountCols = (v: unknown[][]): { k: string[]; v: unknown[][] } => ({ k: DISCOUNT_KEYS, v });

// ============================================================
// A. 文案口径
// ============================================================

test('A1 两个弹窗标题与 FGUI `popBg` 的 title 逐字一致；砍价面板没有标题', () => {
    assert.equal(LEAGUE_TEXTS.store.title, '联盟商店');
    assert.equal(LEAGUE_TEXTS.donate.title, '联盟捐献');
    // 砍价面板整屏是内容、靠「点空白关闭」，既没有 popBg 也没有标题节点
    assert.ok(!strip(read(DISCOUNT_PAGE_TS)).includes('titleText'));
});

test('A2 商店：售罄提示取 `SOLD_OUT`(563)，限购模板用**半角**冒号', () => {
    assert.equal(LEAGUE_TEXTS.store.soldOut, '已售罄');
    assert.equal(LEAGUE_TEXTS.store.limitTemplate, '{0}:{1}/{2}');
    assert.equal(fillLeagueText(LEAGUE_TEXTS.store.limitTemplate, '每周限购', 8, 10), '每周限购:8/10');
    assert.ok(!LEAGUE_TEXTS.store.limitTemplate.includes('：'), '全服 / 管理那几处用的是全角，两处故意不同');
});

test('A3 捐献：两条道具名走**语言表**前缀 + 半角 `*`，与 roleProperty 的 name 不同源', () => {
    assert.equal(LEAGUE_TEXTS.donate.coinPrefix, '联盟金币');
    assert.equal(LEAGUE_TEXTS.donate.expPrefix, '联盟贡献');
    assert.equal(LEAGUE_TEXTS.goodsCountSep, '*');
    assert.equal(`${LEAGUE_TEXTS.donate.coinPrefix}${LEAGUE_TEXTS.goodsCountSep}300`, '联盟金币*300');
    assert.equal(`${LEAGUE_TEXTS.donate.expPrefix}${LEAGUE_TEXTS.goodsCountSep}10`, '联盟贡献*10');
    // ⚠️ 剩余次数前缀**带全角冒号**（`REMAINING_DONATION_TIMES` 原文如此）—— 与 A2 的半角是两回事
    assert.equal(LEAGUE_TEXTS.donate.countPrefix, '剩余捐献次数：');
    assert.ok(LEAGUE_TEXTS.donate.countPrefix.endsWith('：'));
});

test('A4 捐献：次数用完 / 免费按钮文案，以及确认框模板（老端硬编码 10 ⇒ 本端变活）', () => {
    assert.equal(LEAGUE_TEXTS.tip.donateLimit, '今日捐献次数已用完');
    assert.equal(LEAGUE_TEXTS.donate.freeLabel, '免费');
    assert.equal(LEAGUE_TEXTS.donate.confirm, '是否花费{0}钻石进行联盟捐献？');
    assert.equal(
        fillLeagueText(LEAGUE_TEXTS.donate.confirm, 10),
        '是否花费10钻石进行联盟捐献？',
        '填现网 donateCost=10 后与老端硬编码串逐字一致（这是「模板化没改变表现」的证据）',
    );
});

test('A5 砍价：三页页名、两颗按钮文案、行内静态「砍价」同字不同源', () => {
    assert.deepEqual([...LEAGUE_TEXTS.discount.pages], ['砍价', '购买', '已购买']);
    assert.equal(LEAGUE_TEXTS.discount.btnSale, '砍价');
    assert.equal(LEAGUE_TEXTS.discount.btnBuy, '购买');
    // 行内 `n43` 是设计稿静态文本（老端 render 从没赋过值）⇒ 与按钮文案是两个独立常量
    assert.equal(LEAGUE_TEXTS.discount.rowAction, '砍价');
    assert.ok(strip(read(DISCOUNT_ROW_TS)).includes('LEAGUE_TEXTS.discount.rowAction'));
});

test('A6 砍价：提示与模板逐条对 mL.json（含「新端 mL.json 已无该 key」的那条）', () => {
    assert.equal(LEAGUE_TEXTS.discount.hint, '每次砍价会随机获得钻石和银币');
    assert.equal(LEAGUE_TEXTS.discount.timeTemplate, '剩余时间：{0}');
    assert.equal(LEAGUE_TEXTS.discount.countTemplate, '当前累计{0}人砍价');
    assert.equal(fillLeagueText(LEAGUE_TEXTS.discount.countTemplate, 3), '当前累计3人砍价');
    assert.equal(LEAGUE_TEXTS.tip.buyTimesLimit, '购买次数已达上限');
    assert.equal(LEAGUE_TEXTS.tip.discountDone, LEAGUE_TEXTS.tip.buyTimesLimit, '「已购买」兜底借用同一句');
    // 措辞里确实写的是「礼包」（原稿如此，不"顺手改对"）
    assert.equal(LEAGUE_TEXTS.discount.buyConfirm, '是否花费{0}钻石购买该礼包？');
    assert.ok(LEAGUE_TEXTS.discount.buyConfirm.includes('礼包'));
    assert.equal(fillLeagueText(LEAGUE_TEXTS.discount.buyConfirm, 666), '是否花费666钻石购买该礼包？');
});

test('A7 货币不足是**模板**（`{0}不足`），三个面板共用同一入口', () => {
    assert.equal(LEAGUE_TEXTS.tip.notEnoughTemplate, '{0}不足');
    assert.equal(fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, '金币'), '金币不足');
    assert.equal(fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, ''), '不足',
        '表还没下来时退回空串 —— 不静默、也不编一个假名字');
});

// ============================================================
// B. 美术口径
// ============================================================

test('B1 商店 2026-12-23 效果图改版：复用 common 弹窗/木牌/关闭钮/内凹底框/黄色按钮 + alliance_shop_* 增量切片', () => {
    assert.equal(LEAGUE_STORE_ART.popupFrame, 'bg');
    assert.equal(LEAGUE_STORE_ART.titleWood, 'title');
    assert.equal(LEAGUE_STORE_ART.closeRed, 'common/ui/close/btn_close_red');
    assert.equal(LEAGUE_STORE_ART.innerRecessed, 'bg_list_content');
    assert.equal(LEAGUE_STORE_ART.buyButton, 'common/ui/button/btn_primary_yellow');
    assert.equal(LEAGUE_STORE_ART.itemCard, 'alliance_shop_item_card_bg');
    assert.equal(LEAGUE_STORE_ART.currencyCapsule, 'alliance_shop_currency_capsule_bg');
    assert.equal(LEAGUE_STORE_ART.coinSilver, 'alliance_shop_icon_coin_silver');
    assert.equal(LEAGUE_STORE_ART.coinGold, 'alliance_shop_icon_coin_gold');
    assert.equal(LEAGUE_STORE_ART.limitTagDaily, 'alliance_shop_limit_tag_daily_bg');
    assert.equal(LEAGUE_STORE_ART.limitTagWeekly, 'alliance_shop_limit_tag_weekly_bg');
    assert.equal(LEAGUE_STORE_ART.scrollTrack, 'alliance_shop_scrollbar_track');
    assert.equal(LEAGUE_STORE_ART.scrollThumb, 'alliance_shop_scrollbar_thumb');
    assert.equal(LEAGUE_STORE_ART.slotFrameBlue, 'alliance_shop_slot_frame_blue');
    assert.equal(LEAGUE_STORE_ART.slotFrameLavender, 'alliance_shop_slot_frame_lavender');
    assert.equal(LEAGUE_STORE_ART.slotFramePurple, 'alliance_shop_slot_frame_purple');
    assert.equal(LEAGUE_STORE_ART.slotFrameGold, 'alliance_shop_slot_frame_gold');
    // 九宫格集合独立于老 SLICED_ART_NAMES（后者已随旧图清退缩为 7）
    assert.equal(LEAGUE_STORE_ART.sliced.size, 9);
    for (const name of [
        'bg', 'bg_list_content', 'alliance_shop_currency_capsule_bg', 'alliance_shop_item_card_bg',
        'alliance_shop_limit_tag_daily_bg', 'alliance_shop_limit_tag_weekly_bg',
        'alliance_shop_scrollbar_track', 'alliance_shop_scrollbar_thumb', 'common/ui/button/btn_primary_yellow',
    ]) {
        assert.ok(LEAGUE_STORE_ART.sliced.has(name), `商店九宫格集合缺 ${name}`);
    }
});

test('B1b 商店品质框覆盖：1 灰白→浅紫蓝 / 3 蓝 / 4 紫 / 5 金（只覆盖四档，其余回退公共框）', () => {
    assert.deepEqual(
        LEAGUE_STORE_ART.slotFrames.map((f) => [f.level, f.root, f.name]),
        [
            [1, 'image/league', 'alliance_shop_slot_frame_lavender'],
            [3, 'image/league', 'alliance_shop_slot_frame_blue'],
            [4, 'image/league', 'alliance_shop_slot_frame_purple'],
            [5, 'image/league', 'alliance_shop_slot_frame_gold'],
        ],
    );
    // 公共 RewardItemView 的品质框覆写路径：四档命中商店切片，其余档返回 undefined 回退公共品质框
    assert.equal(leagueStoreSlotFramePath(1), 'image/league/alliance_shop_slot_frame_lavender');
    assert.equal(leagueStoreSlotFramePath(3), 'image/league/alliance_shop_slot_frame_blue');
    assert.equal(leagueStoreSlotFramePath(4), 'image/league/alliance_shop_slot_frame_purple');
    assert.equal(leagueStoreSlotFramePath(5), 'image/league/alliance_shop_slot_frame_gold');
    for (const level of [2, 6, 7]) {
        assert.equal(leagueStoreSlotFramePath(level), undefined, `品质档 ${level} 未覆盖 ⇒ 回退公共品质框`);
    }
    assert.equal(LEAGUE_HALL_ART.sliced.size, 8, '旧图清理后 SLICED_ART_NAMES 为 8 张，商店切片不改它');
});

test('B2 砍价/商店购买按钮统一公共 `btn_primary_yellow`（SLICED）；旧 `TY_btn21` 已清退', () => {
    assert.equal(LEAGUE_DISCOUNT_ART.actionButton, 'common/ui/button/btn_primary_yellow');
    assert.ok(LEAGUE_DISCOUNT_ART.sliced.has(LEAGUE_DISCOUNT_ART.actionButton));
    assert.equal(LEAGUE_STORE_ART.buyButton, 'common/ui/button/btn_primary_yellow');
    assert.ok(LEAGUE_STORE_ART.sliced.has('common/ui/button/btn_primary_yellow'));
    assert.equal('bargainBtn' in LEAGUE_STORE_ART, false);
    assert.ok(!LEAGUE_HALL_ART.sliced.has('TY_btn21'));
});

test('B3 广告按钮底复用公共 `btn_primary_yellow`（SLICED）；小视频角标改用捐赠/任务新切片', () => {
    assert.equal(LEAGUE_STORE_ART.adBtn, 'common/ui/button/btn_primary_yellow');
    assert.equal(leagueSpriteType(LEAGUE_STORE_ART.adBtn), 1, '公共黄钮必须 SLICED');
    assert.equal('adVideo' in LEAGUE_STORE_ART, false, '旧 img_video 常量已移除');
    assert.equal(LEAGUE_DONATE_ART.iconAdVideo, 'alliance_donate_icon_ad_video');
    assert.equal(leagueSpriteType(LEAGUE_DONATE_ART.iconAdVideo), 0);
});

test('B4 广告按钮上的浅色条 = 「纯白图 `white_jiao8` + 染色 #666666 + alpha 0.4」', () => {
    assert.equal(LEAGUE_STORE_ART.adBar, 'white_jiao8', '与创建页消耗项衬底同图');
    assert.deepEqual([...LEAGUE_STORE_ART.adBarTint], [0x66, 0x66, 0x66]);
    assert.equal(LEAGUE_STORE_ART.adBarAlpha, 0.4 * 255, 'FGUI `alpha="0.4"` ⇒ 102');
    assert.ok(LEAGUE_HALL_ART.sliced.has(LEAGUE_STORE_ART.adBar), '13,9,0,6 —— FGUI 标了 scale9grid');
});

test('B5 砍价底板/行底走 `alliance_help_panel_inner`（SLICED）；吉祥物 / 气泡 / 爆花按原生尺寸落 => SIMPLE', () => {
    assert.equal(LEAGUE_DISCOUNT_ART.cardBg, 'alliance_help_panel_inner');
    assert.equal(LEAGUE_DISCOUNT_ART.rowBg, 'alliance_help_panel_inner');
    assert.ok(LEAGUE_DISCOUNT_ART.sliced.has(LEAGUE_DISCOUNT_ART.cardBg), 'alliance_help_panel_inner 必须 SLICED');
    // 旧图清退后全局 SLICED 集合为 8 张（绊线在 `league-hall.test.ts` B5 / `league-mgr-info.test.ts` B2）；
    // 砍价新切片走自己的 `LEAGUE_DISCOUNT_ART.sliced`，不扩全局集合。
    assert.equal(LEAGUE_HALL_ART.sliced.size, 8);
    assert.ok(!LEAGUE_HALL_ART.sliced.has(LEAGUE_DISCOUNT_ART.cardBg));
    for (const name of [
        LEAGUE_DISCOUNT_ART.mascotCactus,
        LEAGUE_DISCOUNT_ART.speechBubble,
        LEAGUE_DISCOUNT_ART.tipBubble,
        LEAGUE_DISCOUNT_ART.priceBurst,
        LEAGUE_DISCOUNT_ART.sectionDivider,
        LEAGUE_DISCOUNT_ART.clockIcon,
    ]) {
        assert.equal(leagueSpriteType(name), 0, name);
    }
    for (const legacy of ['bargainBoard', 'bargainBanner', 'bargainBubble', 'bargainCloud']) {
        assert.equal(legacy in LEAGUE_STORE_ART, false, `旧砍价常量 ${legacy} 已移除`);
    }
});

test('B6 砍价删除线取 `lineColor="#ffd84040"` 的 rgb（ARGB ⇒ d84040）', () => {
    assert.deepEqual([...LEAGUE_STORE_ART.bargainStrikeColor], [0xd8, 0x40, 0x40]);
});

test('B7 捐献 2026-12-23 效果图改版：内凹奖励容器 + 卡片/按钮切片（不再用 frame_Zhikuang01）', () => {
    assert.equal(LEAGUE_DONATE_ART.rewardContainer, 'bg_list_content');
    assert.equal(LEAGUE_DONATE_ART.rewardCard, 'alliance_donate_card_reward_cream');
    assert.equal(LEAGUE_DONATE_ART.slotFrameYellow, 'alliance_donate_slot_frame_yellow');
    assert.equal(LEAGUE_DONATE_ART.slotFramePurple, 'alliance_donate_slot_frame_purple');
    assert.equal(LEAGUE_DONATE_ART.iconAllianceCoin, 'alliance_donate_icon_alliance_coin');
    assert.equal(LEAGUE_DONATE_ART.iconAllianceContrib, 'alliance_donate_icon_alliance_contrib');
    assert.equal(LEAGUE_DONATE_ART.iconAdVideo, 'alliance_donate_icon_ad_video');
    assert.equal(LEAGUE_DONATE_ART.iconDiamondPurple, 'alliance_donate_icon_diamond_purple');
    assert.equal(LEAGUE_DONATE_ART.greenPrimary, 'common/ui/button/btn_secondary_green');
    assert.equal(LEAGUE_DONATE_ART.yellowPrimary, 'common/ui/button/btn_primary_yellow');
    // 九宫格集合独立于老 SLICED_ART_NAMES（后者已随旧图清退缩为 7）
    assert.equal(LEAGUE_DONATE_ART.sliced.size, 8);
    for (const name of [
        'bg', 'bg_list_content', 'alliance_donate_card_reward_cream', 'alliance_donate_slot_frame_yellow',
        'alliance_donate_slot_frame_purple', 'bg_summary_bar', 'common/ui/button/btn_secondary_green',
        'common/ui/button/btn_primary_yellow',
    ]) {
        assert.ok(LEAGUE_DONATE_ART.sliced.has(name), `捐献九宫格集合缺 ${name}`);
    }
});

test('B8 置灰色板：正常全白 / 置灰压暗到 132，透明度不动', () => {
    assert.deepEqual([...LEAGUE_TINT.NORMAL], [255, 255, 255, 255]);
    assert.deepEqual([...LEAGUE_TINT.GRAY], [132, 132, 132, 255]);
    assert.equal(LEAGUE_TINT.GRAY[3], 255, '只压暗 rgb，不动 a');
    assert.notDeepEqual([...LEAGUE_TINT.NORMAL], [...LEAGUE_TINT.GRAY]);
});

test('B9 `roleProperty` 那一支的图标目录 = `icons/resource`（FGUI 裸名，不是路径）', () => {
    assert.equal(LEAGUE_STORE_ART.resourceIconArtRoot, 'icons/resource');
});

test('B10 `leagueRewardIconRef` 两支分流：roleProperty(裸名) / item(路径直通) / 查不到 ⇒ null', () => {
    const resources = new Map([[LEAGUE_UNION_COIN_RES_ID, { icon: '图标_联盟银币', iconIsPath: false } as never]]);
    const items = new Map([[10302, { icon: 'icons/icon_10302', iconIsPath: true } as never]]);

    const resource = leagueRewardIconRef(LEAGUE_UNION_COIN_RES_ID, items, resources);
    assert.equal(resource?.name, '图标_联盟银币');
    assert.equal(resource?.root, LEAGUE_STORE_ART.resourceIconArtRoot,
        '只查 item 表会「奖励格没图标且不报错」—— 两支分流才是全工程唯一入口');

    const item = leagueRewardIconRef(10302, items, resources);
    // `iconIsPath=true` 支走 `resolveItemIconRef` → `splitIconPath`：把路径**拆开**（root='icons'）
    // 而不是整串透传 —— `spriteFramePath(root, name)` 时不会再拼出 `icons/icons/…`
    assert.equal(item?.root, 'icons');
    assert.equal(item?.name, 'icon_10302', 'item 表存路径 ⇒ 拆成 root/name 两段');

    assert.equal(leagueRewardIconRef(999999, items, resources), null, '查不到 ⇒ null（降级成只剩底框）');
});

test('B11 `roleProperty` 裸名图标落哪个目录：默认 `icons/resource`，例外逐条对**实盘**复算', () => {
    // `roleProperty.icon` 是 **FGUI 资源名**，名字里不含目录；老端靠 FGUI 的包查找定位，
    // 本端把图平铺到 `resources/icons|image/*` ⇒ 「这个名字当初拷进了哪个目录」只能查实盘。
    // 只认 `icons/resource` 的症状：静默加载失败（只 console.warn），奖励格 / 弹窗少一张图。
    // 实测用户报的 `[ArtIcons] 图标加载失败：icons/resource/图标_联盟贡献` 就是这一条。
    const rows = JSON.parse(readFileSync('assets/remoteRef/roleProperty.json', 'utf8')) as unknown[];
    const resources = parseRolePropertyRows(rows);

    const defaulted: string[] = [];
    const overrode: string[] = [];
    for (const [resId, info] of resources) {
        if (!info.icon) continue;
        const ref = resolveRewardIconRef(info);
        assert.ok(ref, `resId=${resId} 的 roleProperty 行必须解析得出图标`);
        const file = assetPath(`${ref.root}/${ref.name}.png`);
        assert.ok(existsSync(file),
            `resId=${resId}（${info.name}）解析到 ${ref.root}/${ref.name}，但实盘没有 ${file}`
            + ' ⇒ 该加进 common/ResTypes 的 `ROLE_PROPERTY_ICON_ROOT_OVERRIDE`');
        (ref.root === RESOURCE_ICON_ART_ROOT ? defaulted : overrode).push(`${resId}:${ref.root}/${ref.name}`);
    }
    // 覆盖面守卫：绝大多数（实测 8/11）走默认目录，少数例外必须显式列出来 —— 任何一侧变了都要人工确认。
    assert.equal(defaulted.length + overrode.length, 11,
        `roleProperty 有图的条目数是 11（实测），变了就要重新核对目录覆盖表。实得 ${defaulted.length + overrode.length}`);
    assert.deepEqual(overrode.sort(), [
        '13:icons/common/图标_联盟贡献',
        '14:icons/common/图标_补天神石',
    ], '例外清单变了（美术挪了目录 / 表里新增了例外）—— 同步改 ROLE_PROPERTY_ICON_ROOT_OVERRIDE');

    // 反向：覆盖表里不许有**多余**的条目（那些名字其实在 `icons/resource/` 有图 ⇒ 多余且会掩盖回归）。
    for (const name of Object.keys(ROLE_PROPERTY_ICON_ROOT_OVERRIDE)) {
        assert.ok(!assetExists(`${RESOURCE_ICON_ART_ROOT}/${name}.png`),
            `${name} 在 icons/resource/ 已经有图了 ⇒ 覆盖表里这条是多余的，删掉`);
    }
});

// ============================================================
// C. 数据口径
// ============================================================

test('C1 `gameConfig` 的 P4 六个键名逐条对老端读点', () => {
    assert.deepEqual({ ...LEAGUE_P4_CONFIG_KEYS }, {
        donateCost: 'unionDonateCost',
        donateGainCoin: 'unionDonateGainCoin',
        donateGainExp: 'unionDonateGainExp',
        donateMaxCount: 'unionDonateMaxCount',
        donateAdvCount: 'unionDonateAdvCount',
        bargainBuyCount: 'unionBargainBuyCount',
    });
    assert.deepEqual({ ...LEAGUE_P4_CONFIG_DEFAULTS }, {
        donateCost: 0, donateGainCoin: 0, donateGainExp: 0,
        donateMaxCount: 0, donateAdvCount: 0, bargainBuyCount: 0,
    }, '读不到表 ⇒ 全 0（与老端 `… .value || 0` 同口径）');
});

test('C2 `parseLeagueP4Config` 吃 `[{key,value}]`，字符串数字也认，缺项落 0', () => {
    const rows = [
        { key: 'unionDonateCost', value: 10 },
        { key: 'unionDonateGainCoin', value: '300' },
        { key: 'unionDonateGainExp', value: 10 },
        { key: 'unionDonateMaxCount', value: 4 },
        { key: 'unionDonateAdvCount', value: 1 },
        { key: 'unionBargainBuyCount', value: 1 },
        { key: 'unrelated', value: 999 },
    ];
    assert.deepEqual({ ...parseLeagueP4Config(rows) }, {
        donateCost: 10, donateGainCoin: 300, donateGainExp: 10,
        donateMaxCount: 4, donateAdvCount: 1, bargainBuyCount: 1,
    });
    const partial = parseLeagueP4Config([{ key: 'unionDonateCost', value: 7 }]);
    assert.equal(partial.donateCost, 7);
    assert.equal(partial.bargainBuyCount, 0, '缺项 ⇒ 默认 0');
    assert.deepEqual({ ...parseLeagueP4Config(null) }, { ...LEAGUE_P4_CONFIG_DEFAULTS });
    assert.deepEqual({ ...parseLeagueP4Config([]) }, { ...LEAGUE_P4_CONFIG_DEFAULTS });
});

test('C3 现网 `gameConfig` 的 P4 六值就是页面要填的那六个', () => {
    const rows = readSmallRefRows('gameConfig');
    const config = parseLeagueP4Config(rows);
    assert.deepEqual({ ...config }, {
        donateCost: 10,
        donateGainCoin: 300,
        donateGainExp: 10,
        donateMaxCount: 4,
        donateAdvCount: 1,
        bargainBuyCount: 1,
    });
});

test('C4 `parseUnionShopRows` 逐列解析，**保留** limitType / freeTimes / adTimes', () => {
    const rows = parseUnionShopRows(shopCols([
        [1, '攻城令牌', [{ number: 1, resId: 10302 }], 11, 500, 2, '每周限购', 0, 0, 10],
        [8, '金钥匙', [{ number: 1, resId: 10992 }], 12, 250, 2, '每周限购', 0, 0, 10],
        [9, '银钥匙', [{ number: 1, resId: 10991 }], 12, 50, 2, '每周限购', 0, 0, 20],
    ]));
    assert.deepEqual(rows.map((r) => r.id), [1, 8, 9], '按 id 升序');
    assert.deepEqual(rows[0], {
        id: 1,
        desc: '攻城令牌',
        rewards: [{ resId: 10302, number: 1 }],
        priceType: 11,
        cost: 500,
        limitType: 2,
        limitDesc: '每周限购',
        freeTimes: 0,
        adTimes: 0,
        limit: 10,
    });
    assert.equal(rows[1].priceType, 12, '钥匙类扣的是 unionGold(12)');
});

test('C5 现网 `unionShop.json` 9 行、只用 11/12 两档货币', () => {
    const rows = parseUnionShopRows(JSON.parse(read('assets/remoteRef/unionShop.json')));
    assert.equal(rows.length, 9);
    assert.deepEqual([...new Set(rows.map((r) => r.priceType))].sort((a, b) => a - b), [11, 12]);
    assert.deepEqual([...new Set(rows.map((r) => r.limitType))].sort((a, b) => a - b), [1, 2],
        'limitType 有 1(日) / 2(周) 两档 —— 看着像没用，实际是限购语义来源，别删');
    for (const row of rows) assert.equal(row.rewards.length, 1, '每行一件奖励（老端只取 rewards[0]）');
});

test('C6 `parseUnionShopRows` 丢弃脏行、容忍 null', () => {
    const rows = parseUnionShopRows(shopCols([
        [1, 'A', [{ number: 1, resId: 100 }], 11, 10, 1, '每日限购', 0, 0, 1],
        ['x', 'B', [], 11, 10, 1, '每日限购', 0, 0, 1], // id 解析不出 ⇒ 丢
        null as unknown as unknown[],
    ]));
    assert.deepEqual(rows.map((r) => r.id), [1]);
    assert.deepEqual(parseUnionShopRows(null), []);
    assert.deepEqual(parseUnionShopRows({}), []);
    // ⚠️ `{v:[…]}` 但缺 `k` ⇒ 判成空表（静默）—— 这不是"容错"，是"列名丢了就没法解析"
    assert.deepEqual(parseUnionShopRows({ v: [[1, 'A', [], 11, 10, 1, '每日限购', 0, 0, 1]] }), []);
});

test('C7 `buildLeagueStoreRowViews`：限购文案是「剩余/上限」，soldOut / enough / canBuy 三者分开', () => {
    const rows = parseUnionShopRows(shopCols([
        [1, '攻城令牌', [{ number: 1, resId: 10302 }], 11, 500, 2, '每周限购', 0, 0, 10],
    ]));
    const view = (buyTimes: number, owned: number) => buildLeagueStoreRowViews(rows, {
        buyTimesOf: () => buyTimes,
        ownedOf: () => owned,
    })[0];

    const fresh = view(0, 500);
    assert.equal(fresh.limitText, '每周限购:10/10', '⚠️ 是 limit − buyTimes（剩余），不是已购');
    assert.equal(fresh.soldOut, false);
    assert.equal(fresh.enough, true);
    assert.equal(fresh.canBuy, true);
    assert.equal(fresh.cost, 500);
    assert.equal(fresh.priceType, 11);
    assert.equal(fresh.rewardResId, 10302);
    assert.equal(fresh.rewardNumber, 1);

    assert.equal(view(3, 1000).limitText, '每周限购:7/10');
    assert.equal(view(0, 500).enough, true, '钱刚好够算够');
    assert.equal(view(0, 499).enough, false, '差 1 也算不够');
    assert.equal(view(0, 499).canBuy, false);
    assert.equal(view(0, 499).soldOut, false, '「不够钱」不等于「售罄」');
    assert.equal(view(9, 0).soldOut, false);
    assert.equal(view(10, 99999).soldOut, true, '买满 limit ⇒ 售罄');
    assert.equal(view(10, 99999).canBuy, false);
});

test('C8 `buildLeagueStoreRowViews`：`buyTimes` 超卖时被钳到 limit（负号不上屏）', () => {
    const rows = parseUnionShopRows(shopCols([
        [1, 'A', [{ number: 1, resId: 1 }], 11, 10, 1, '每日限购', 0, 0, 3],
    ]));
    const view = buildLeagueStoreRowViews(rows, { buyTimesOf: () => 7, ownedOf: () => 999 })[0];
    assert.equal(view.limitText, '每日限购:0/3', '`limit − buyTimes` 会变 −4 ⇒ 钳到 0');
    assert.equal(view.soldOut, true);
});

test('C9 `buildLeagueStoreRowViews`：limit=0（表没配）不判售罄，剩余量压成 0（不出现负号）', () => {
    const rows = parseUnionShopRows(shopCols([
        [1, 'A', [{ number: 1, resId: 1 }], 11, 10, 1, '不限购', 0, 0, 0],
    ]));
    const view = buildLeagueStoreRowViews(rows, { buyTimesOf: () => 5, ownedOf: () => 999 })[0];
    assert.equal(view.soldOut, false, 'limit=0 ⇒ 不判售罄（否则会变成「永远售罄」）');
    assert.equal(view.limitText, '不限购:0/0', '老端这里会打出 `-5/0`，本端 max(0, …) 兜住（本函数唯一的偏离）');
});

test('C10 `buildLeagueStoreRowViews`：奖励为空时 `rewardResId/rewardNumber` 落 0', () => {
    const rows = parseUnionShopRows(shopCols([[1, 'A', [], 11, 10, 1, '每日限购', 0, 0, 1]]));
    const view = buildLeagueStoreRowViews(rows, { buyTimesOf: () => 0, ownedOf: () => 10 })[0];
    assert.equal(view.rewardResId, 0);
    assert.equal(view.rewardNumber, 0);
});

test('C11 `hasLeagueStoreRedDot` = 任意一件「买得起且没买满」就亮', () => {
    const rows = parseUnionShopRows(shopCols([
        [1, 'A', [{ number: 1, resId: 1 }], 11, 500, 1, '每日限购', 0, 0, 10], // 贵
        [2, 'B', [{ number: 1, resId: 2 }], 11, 10, 1, '每日限购', 0, 0, 10],  // 便宜
    ]));
    const build = (buyA: number, buyB: number, owned: number) => buildLeagueStoreRowViews(rows, {
        buyTimesOf: (id) => (id === 1 ? buyA : buyB),
        ownedOf: () => owned,
    });
    assert.equal(hasLeagueStoreRedDot(build(0, 0, 0)), false, '一件都买不起');
    assert.equal(hasLeagueStoreRedDot(build(0, 0, 10)), true, '第二件买得起');
    assert.equal(hasLeagueStoreRedDot(build(10, 10, 99999)), false, '都买满了');
    assert.equal(hasLeagueStoreRedDot(build(0, 10, 99999)), true, '一件没买满就亮');
    assert.equal(hasLeagueStoreRedDot([]), false);
});

test('C12 `leagueShopBuyTimesOf` 按 `id` 取已购次数，脏行 / 空值都归 0', () => {
    const goods = [{ id: 1, buyTimes: 3 }, { id: 2, buyTimes: 0 }, { id: 3 }, null, { buyTimes: 9 }];
    assert.equal(leagueShopBuyTimesOf(goods, 1), 3);
    assert.equal(leagueShopBuyTimesOf(goods, 2), 0);
    assert.equal(leagueShopBuyTimesOf(goods, 3), 0);
    assert.equal(leagueShopBuyTimesOf(goods, 9), 0, '没找到 id ⇒ 0');
    assert.equal(leagueShopBuyTimesOf(null, 1), 0);
    assert.equal(leagueShopBuyTimesOf([], 1), 0);
    assert.equal(leagueShopBuyTimesOf([{ id: 1, buyTimes: -5 }], 1), 0, '负数归 0');
});

test('C13 表名常量：`unionShop` / `unionDiscount`', () => {
    assert.equal(LEAGUE_UNION_SHOP_TABLE, 'unionShop');
    assert.equal(LEAGUE_UNION_DISCOUNT_TABLE, 'unionDiscount');
});

test('C14 `parseUnionDiscountRows`：现网 6 行、`priceType` 全是 10(金币)、每行两件奖励', () => {
    const rows = parseUnionDiscountRows(JSON.parse(read('assets/remoteRef/unionDiscount.json')));
    assert.equal(rows.length, 6);
    assert.deepEqual(rows.map((r) => r.id), [1, 2, 3, 4, 5, 6]);
    for (const row of rows) {
        assert.equal(row.priceType, 10, '砍价扣的是 `roleProperty.coin`(10)');
        assert.equal(row.rewards.length, 2, '`rewards[0]` / `rewards[1]` 两件');
        assert.ok(row.minPrice > 0);
        assert.ok(row.cost >= row.minPrice, '原价不会低于底价');
    }
    assert.deepEqual(rows[0], {
        id: 1,
        rewards: [{ resId: 10991, number: 10 }, { resId: 10992, number: 2 }],
        priceType: 10,
        cost: 1000,
        minPrice: 50,
    });
});

test('C15 `parseUnionDiscountRows` 脏行 / null', () => {
    assert.deepEqual(parseUnionDiscountRows(null), []);
    const rows = parseUnionDiscountRows(discountCols([
        [1, [], 10, 100, 10],
        ['x', [], 10, 100, 10],
        null as unknown as unknown[],
    ]));
    assert.deepEqual(rows.map((r) => r.id), [1]);
});

test('C16 `buildLeagueDiscountRows`：查不到成员的整条**丢掉**，`{0}` 填的是过滤后条数', () => {
    const info = [
        { roleId: '101', value: 30 },
        { roleId: '202', value: 20 },
        { roleId: '999', value: 50 }, // 成员表里没有 ⇒ 丢
        { roleId: '0', value: 5 },    // 空 roleId ⇒ 丢
        { roleId: '303', value: 10 },
    ];
    const names = new Map([['101', '张三'], ['202', '李四'], ['303', '王五']]);
    const rows = buildLeagueDiscountRows(info, (roleId) => names.get(roleId) ?? null);
    assert.deepEqual(rows.map((r) => r.roleId), ['101', '202', '303']);
    assert.deepEqual(rows.map((r) => r.name), ['张三', '李四', '王五']);
    assert.deepEqual(rows.map((r) => r.value), [30, 20, 10]);
    assert.equal(rows.length, 3, '列表与计数都用这个过滤后的数组');
    assert.deepEqual(buildLeagueDiscountRows(null, () => 'x'), []);
});

test('C17 `buildLeagueDiscountView`：`saleNum` 统计**全部**行（不过滤成员），现价 = max(原价 − 已砍, 底价)', () => {
    const row = { id: 1, rewards: [{ resId: 11, number: 10 }, { resId: 12, number: 2 }], priceType: 10, cost: 1000, minPrice: 50 };
    const info = [{ roleId: '101', value: 300 }, { roleId: '999', value: 100 }]; // 999 会被列表丢掉，但仍计入 saleNum
    const view = buildLeagueDiscountView(row, info, 1700000000, true, true);
    assert.ok(view);
    assert.equal(view.saleNum, 400, '⚠️ 不过滤成员（老端 updateView 就是全量求和），与列表条数刻意不同');
    assert.equal(view.price, 1000);
    assert.equal(view.priceNow, 600);
    assert.equal(view.pageIndex, 0, 'canBargain ⇒ 「砍价」页');
    assert.deepEqual(view.rewardA, { resId: 11, number: 10 });
    assert.deepEqual(view.rewardB, { resId: 12, number: 2 });
    assert.equal(view.resetTimeSec, 1700000000);
});

test('C18 `buildLeagueDiscountView`：现价有底价下限；`resetTime` 小数被截断；表空 ⇒ null', () => {
    const row = { id: 1, rewards: [], priceType: 10, cost: 1000, minPrice: 50 };
    const view = buildLeagueDiscountView(row, [{ roleId: '1', value: 99999 }], 1.9, false, true);
    assert.ok(view);
    assert.equal(view.priceNow, 50, '砍穿了也不会低于 minPrice');
    assert.equal(view.resetTimeSec, 1, '协议给的是 ms ⇒ 这一步只做 Long→number，单位折算在 Repository');
    assert.equal(view.rewardA, null, 'rewards[0] 缺 ⇒ null（页面要藏掉那一格）');
    assert.equal(view.rewardB, null);
    assert.equal(buildLeagueDiscountView(null, [], 0, true, true), null);
});

test('C19 `leagueDiscountPageIndex`：canBargain > canBuy > 已购买，页名 → 下标', () => {
    assert.equal(leagueDiscountPageIndex(true, true), 0);
    assert.equal(leagueDiscountPageIndex(true, false), 0, '能砍就优先「砍价」页');
    assert.equal(leagueDiscountPageIndex(false, true), 1);
    assert.equal(leagueDiscountPageIndex(false, false), 2, '两次都用完 ⇒ 「已购买」');
    // 页名改了要立刻红
    assert.equal(leagueDiscountPageIndex(false, true, ['x', '购买', '已购买']), 1);
    assert.equal(leagueDiscountPageIndex(true, true, ['没有这页']), 0, '页名对不上 ⇒ 兜底 0');
});

test('C20 `canLeagueBargain` / `canLeagueBuyBargain` 都只跟次数比，与钱无关', () => {
    assert.equal(canLeagueBargain(0, 1), true);
    assert.equal(canLeagueBargain(1, 1), false);
    assert.equal(canLeagueBargain(2, 1), false);
    assert.equal(canLeagueBargain(0, 0), false, '上限 0 ⇒ 一次都不能砍');
    // ⚠️ 负数在 `toCount` 里就归 0 了 ⇒ `0 < 1` 为真（不是「负数一律不可砍」那种直觉）
    assert.equal(canLeagueBargain(-3, 1), true, '负数归 0 后仍算「还能砍」');

    assert.equal(canLeagueBuyBargain(0, 1), true);
    assert.equal(canLeagueBuyBargain(1, 1), false);
    assert.equal(canLeagueBuyBargain(0, 0), false);
    assert.equal(canLeagueBuyBargain(-1, 1), true, '同 `canLeagueBargain`');
});

test('C21 `formatLeagueCountdown`：`Math.floor` 取整、`day` 前缀、<=0 钳成 00:00:00', () => {
    assert.equal(formatLeagueCountdown(0), '00:00:00');
    assert.equal(formatLeagueCountdown(-1), '00:00:00');
    assert.equal(formatLeagueCountdown(59.9), '00:00:59', 'floor，不是 ceil');
    assert.equal(formatLeagueCountdown(60), '00:01:00');
    assert.equal(formatLeagueCountdown(3600), '01:00:00');
    assert.equal(formatLeagueCountdown(86399), '23:59:59');
    assert.equal(formatLeagueCountdown(86400), '1天00:00:00');
    assert.equal(formatLeagueCountdown(86400 + 3661), '1天01:01:01');
    assert.equal(formatLeagueCountdown(NaN), '00:00:00', 'NaN 不能上屏成 NaN:NaN:NaN');
});

test('C22 砍价的重置周期是 86400 秒（老端 `S_DayTime`），且与协议单位口径写在注释里', () => {
    assert.equal(LEAGUE_DISCOUNT_RESET_DAY_SECONDS, 86400);
    const src = read('assets/script/app/league/LeagueRepository.ts');
    assert.ok(src.includes('toSecFromMs'), 'Repository 必须有 ms→秒 的折算函数');
    assert.ok(/toSecFromMs[\s\S]{0,400}?\/\s*1000/.test(src), '折算里必须真的 /1000');
});

test('C23 三个货币 resId 与老端 `roleProperty` 枚举逐字对齐', () => {
    assert.equal(LEAGUE_COIN_RES_ID, 10, 'roleProperty.coin（金币，图标_钻石）—— 捐献/砍价扣的钱');
    assert.equal(LEAGUE_UNION_COIN_RES_ID, 11, 'roleProperty.unionCoin（联盟银币）—— 捐献到手的奖励');
    assert.equal(LEAGUE_UNION_CONTRI_RES_ID, 13, 'roleProperty.unionContri（联盟贡献）—— 捐献到手的奖励');
});

test('C24 商店余额：银币 11 / 金币 12 + 千分位格式化（`12850` ⇒ `12,850`）', () => {
    assert.equal(LEAGUE_UNION_GOLD_RES_ID, 12, 'roleProperty.unionGold（联盟金币）—— 商店顶部余额/金钥匙扣费');
    assert.equal(formatLeagueBalance(12850), '12,850');
    assert.equal(formatLeagueBalance(1600), '1,600');
    assert.equal(formatLeagueBalance(999), '999');
    assert.equal(formatLeagueBalance(1234567), '1,234,567');
    assert.equal(formatLeagueBalance(0), '0');
    assert.equal(formatLeagueBalance(-5), '0', '负值不上屏');
    assert.equal(formatLeagueBalance(12.9), '12', '只取整数部分');
    assert.equal(formatLeagueBalance(NaN), '0');
});

// ============================================================
// E. 页面逻辑 / 调用约定
// ============================================================

test('E1 三页都不发「列表请求」：读缓存（老端靠 VO 推送刷新）', () => {
    const store = strip(read(STORE_PAGE_TS));
    // MVC 迁移后捐献取数的真源在 Controller；视图只派发意图。
    const donate = strip(read(DONATE_CONTROLLER_TS));
    const donateView = strip(read(DONATE_PAGE_TS));
    // 商店 / 捐献：只 load，不发任何包（买 / 捐才发）
    assert.ok(store.includes('loadStore()'));
    assert.ok(!store.includes('requestList('));
    assert.ok(donate.includes('loadDonate()'), '捐献取数真源已迁到 LeagueDonateController');
    assert.ok(!donate.includes('requestList('));
    assert.ok(!donateView.includes('loadDonate(') && !donateView.includes('requestDonate('),
        '捐献视图不读快照、不发包');
    // 砍价例外：老端 `initAsync` 就是三个并发请求（活动列表 + 详情 + 预载表）
    const discount = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(discount.includes('requestActList(LeagueACT_TYPE.DISCOUNT'));
    assert.ok(discount.includes('requestDetail('));
    assert.ok(discount.includes('loadDiscount()'));
});

test('E2 商店的购买三分支：售罄 → 提示；不够 → `{货币名}不足`；够 → 发包', () => {
    const src = strip(read(STORE_PAGE_TS));
    assert.ok(/soldOut[\s\S]{0,200}?FW\.showTip\(LEAGUE_TEXTS\.store\.soldOut\)/.test(src));
    assert.ok(/!view\.enough[\s\S]{0,200}?notEnoughTip/.test(src));
    assert.ok(src.includes('action: { kind: LeagueRewardAction.Store, id: view.id }'));
    // ⚠️ 不存在二次确认（老端商店是直接发包）
    assert.ok(!src.includes('CommonTips'), '商店不该弹确认框');
});

test('E2b 商店：买成功后要消费响应里的 `tlCmdGoods` ⇒ 弹「获得奖励」（老端第 4 参 showReward=true）', () => {
    const src = strip(read(REPO_TS));
    // 老端 `ModelStore.requestBuy(id, StoreType.League, false, true)` 的 `true` 就是这个开关
    assert.ok(/sendWithRewards<CmdShopBuyRspMsg>/.test(src));
    assert.ok(/\(rsp\) => rsp\.tlCmdGoods \?\? \[\]/.test(src), '商店响应没有 ret，直接返回奖励');
    assert.ok(!src.includes('FW.ShowReward'), 'Repository 不展示奖励');
    // 必须把回调**真的传进** `RequestShopBuy` 的第 3 个参数：`sendWithResponse` 的 `make` 形参收到
    // `onRsp` 后原样塞进去。只 import FW、或只写一个没人引用的回调，都不算。
    assert.ok(/\(onRsp\) => new RequestShopBuy\(\{[\s\S]{0,260}?caller, onRsp\)/.test(src),
        '回调要作为 RequestShopBuy 的第 3 个参数传入，否则永远收不到响应');
    // 只有「真收到响应」才算 ok（沿用 GiftRepository.buyGift 的 applied 闸）
    assert.ok(
        /make: \(onRsp: \(rsp: Rsp\) => void\)/.test(src)
        && /applied = true;\s*onResponse\(rsp\)/.test(src)
        && /applied \? NetRequestStatus\.Ok : NetRequestStatus\.Failed/.test(src),
        '`sendWithResponse` 必须真的调用 make 传进来的回调，且只有收到响应才算 ok（超时/未连接不许当 ok）',
    );
    // 未连接就地返回 offline，别把 state 弄成 ok
    assert.match(src, /GameNet\.sendRequest\(/);
    // ⚠️ 弹窗由 Controller 展示一次；页面不许再弹一遍
    assert.ok(!strip(read(STORE_PAGE_TS)).includes('FW.ShowReward'), '页面不要再弹一次，避免双弹');
});

test('E2c 砍价 / 任务领奖 / 任务进度奖 / 北伐扫荡 都已接弹窗；「看广告」是**有意不弹**', () => {
    const src = strip(read(REPO_TS));
    // 老端逐条对 `ModelLeague`：`RequestTaskReward` / `RequestTaskUnionGetProgressReward` /
    // `RequestUnionActSweep` / `RequestUnionBargain` 全是 `if (rsp.ret) FW.ShowReward(rsp.tlCmdGoods)`。
    for (const request of [
        'RequestUnionBargain',
        'RequestTaskUnionGetReward',
        'RequestTaskUnionGetProgressReward',
        'RequestUnionActSweep',
    ]) {
        const at = src.indexOf(`new ${request}(`);
        assert.ok(at > 0, `${request} 的构造点必须存在`);
        const near = src.slice(at, at + 400);
        assert.ok(near.includes('rsp.ret ? rsp.tlCmdGoods ?? [] : null'),
            `${request} 的响应必须被消费并 FW.ShowReward（否则给了奖励却不弹「获得奖励」）`);
    }

    // ★ 全工程唯一的「有意不弹」：联盟任务看广告。
    //   老端 `LayerLeagueTask.ts:133` → `ModelRole.RequestWatchAdvert(AdType.unionTask, false, ref.resId)`，
    //   第 2 参 `showReward` **显式传 false** ⇒ 本端忠实照做（奖励靠任务列表刷新体现）。
    //   ⚠️ 同一条请求在别的调用点走默认 `true`（如 `HangRepository.watchAd`），所以
    //      `reward-popup-wiring` 里对它的豁免必须**只按文件**，不能整条请求豁免。
    const start = src.indexOf('async requestTaskAdvert(');
    assert.ok(start > 0, 'requestTaskAdvert 必须存在');
    const body = src.slice(start, src.indexOf('\n    }', start) + 1);
    assert.ok(body.includes('new RequestRoleWatchAdvert('), '仍然要发这个请求，只是不弹奖励');
    assert.ok(!body.includes('FW.ShowReward'),
        '老端第 2 参 `showReward=false` ⇒ 这里不许弹奖励');
});

test('E2d 捐献：响应 `ret` 为真 ⇒ 「捐献成功」提示 + 本地算出的「获得物品」窗', () => {
    const src = strip(read(REPO_TS));
    // 老端 `ModelLeague.RequestLeagueDonate`：
    //   `if (rsp.ret) { FW.showTip(FW.G_W("DONATE_SUCCESS")); this.showCommonDonateReward(adv); }`
    assert.ok(/sendWithRewards<CmdUnionDonateRspMsg>/.test(src),
        'requestDonate 必须消费响应（原来走 `this.send` 把响应整个丢掉 ⇒ 既无提示也无奖励窗）');
    assert.ok(/if \(!rsp\.ret\) return null;/.test(src), '只有 `ret` 为真才算成功');
    const controller = read('assets/script/app/league/LeagueDonateController.ts');
    assert.ok(controller.includes('emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.donate.success })'), '控制器展示成功提示');
    assert.ok(controller.includes('emitOutput({ kind: LeagueDonateOutput.Reward, goods: result.rewards })'), '控制器展示返回奖励');
    assert.ok(src.includes('LEAGUE_UNION_COIN_RES_ID') && src.includes('LEAGUE_UNION_CONTRI_RES_ID'),
        '奖励两件 = 联盟金币(11) + 联盟贡献(13)');

    // ⚠️ `CmdUnionDonateRspMsg` **只有 `ret`**（见 Cmd.d.ts）⇒ 奖励只能本地算。
    //    老端是现读 `RefMgrgameConfig`，本端 table 取值要 await ⇒ 在 `loadDonate()` 时缓存。
    assert.ok(/this\.donateGain = \{ coin: config\.donateGainCoin, exp: config\.donateGainExp \}/.test(src),
        '`loadDonate()` 里缓存 unionDonateGainCoin / unionDonateGainExp');
    assert.ok(/private donateGain/.test(src));
    assert.ok(!/this\.send\(\(\) => new RequestUnionDonate/.test(src),
        '不许再退回把响应丢掉的老写法');

    // 文案逐字对 `mL.json` id=507
    assert.ok(read(TEXTS_TS).includes("success: '捐献成功',"));
    assert.equal(LEAGUE_TEXTS.donate.success, '捐献成功');

    // ⚠️ 弹窗 / 提示由 Controller 展示一次；页面不许再弹一遍（避免双弹）
    assert.ok(!strip(read(DONATE_PAGE_TS)).includes('FW.ShowReward'), '页面不要自己再弹奖励窗');
});

test('E3 商店行只染灰、**不关交互**（否则「已售罄 / 不足」两条提示永远出不来）', () => {
    const src = strip(read(ROW_TS));
    assert.ok(src.includes('buttonSprite.color'));
    assert.ok(!src.includes('interactable'), '一关 interactable 就再也点不动、提示也出不来');
    assert.ok(/redDot[\s\S]{0,80}?active = false/.test(src), '商店行内红点恒关（老端那两行注释掉了）');
});

test('E3b 商店行奖励格统一走公共 RewardItemView：绑节点取组件、传品质框覆写路径与 ×数量', () => {
    const row = strip(read(ROW_TS));
    const page = strip(read(STORE_PAGE_TS));
    assert.ok(row.includes("import { RewardItemView } from '../common/RewardItemView'"));
    assert.ok(row.includes('getComponent(RewardItemView)'), '跨嵌套实例边界：行脚本从绑定的壳节点取 RewardItemView');
    assert.ok(!row.includes('LeagueRewardSlot'), '商店行不再使用联盟专用 LeagueRewardSlot');
    assert.ok(row.includes('amountText:') && row.includes('`×${amount}`'), '数量文案带 × 前缀');
    assert.ok(page.includes('leagueStoreSlotFramePath'), '页面按奖励品质算公共 RewardItemView 的品质框覆写路径');
    assert.ok(page.includes('row.render(view, framePath'), '页面把品质框覆写路径传给行');
});

test('E4 捐献：点「免费」= **先播广告**、播完走 `RequestRoleWatchAdvert(AdType.unionDonate)`（对齐 client）', () => {
    // MVC 迁移后：编排在 Controller，广告实现由 Composition 注入，协议分发在 Repository。
    const src = strip(read(DONATE_CONTROLLER_TS));
    const wiring = strip(read(DONATE_COMPOSITION_TS));
    const repo = strip(read(REPO_TS));
    // ⚠️ 核心守护：必须先播完广告再发看广告捐献请求（绝不裸发）。
    assert.ok(/ads\.play\(\)[\s\S]{0,300}?requestDonate\(true/.test(src), '必须播完广告再发捐献请求');
    assert.ok(/if \(!watched\)[\s\S]{0,140}?return/.test(src), '没看完广告 ⇒ 直接退出、一个包都不发');
    assert.ok(!/RequestUnionDonate/.test(src), '控制器不直接构造协议对象（走 repository.requestDonate）');
    assert.ok(/if \(adv\)[\s\S]{0,200}?new RequestRoleWatchAdvert\(\{ type: LEAGUE_AD_TYPE_UNION_DONATE \}/.test(repo),
        '老端 ModelLeague.RequestLeagueDonate(true) 走 RequestWatchAdvert(AdType.unionDonate, true)');
    assert.ok(/ads: \{ play: \(\) => playLeagueAd\(\) \}/.test(wiring), '广告端口必须真的接到 playLeagueAd()');
    assert.ok(!strip(read(DONATE_PAGE_TS)).includes('playLeagueAd'), '视图不播广告、不发包');
    // 次数闸照老端 `onClickAdv` 保留（广告捐献上限，源为 ad.json + CmdRole.tlCmdAdvert），真源迁到 Model
    assert.ok(/todayDonateAdvTimes\s*<\s*this\.adLimit/.test(strip(read(DONATE_MODEL_TS))),
        '广告捐献次数上限那道关要保留');
});

test('E5 捐献：金币按钮三道关的顺序是「次数 → 钱 → 确认（勾过不再提示则跳过）」，奖励格复用公共 RewardItemView', () => {
    // 三道关的编排真源迁到 Controller；确认框由会话响应输出事件接 CommonTips；物品格由公共 RewardItemView 渲染。
    const src = strip(read(DONATE_CONTROLLER_TS));
    const view = strip(read(DONATE_PAGE_TS));
    const wiring = strip(read(DONATE_COMPOSITION_TS));
    assert.ok(/!snapshot\.hasTimes[\s\S]{0,160}?LEAGUE_TEXTS\.tip\.donateLimit/.test(src));
    assert.ok(/!snapshot\.enough[\s\S]{0,200}?LEAGUE_TEXTS\.tip\.notEnoughTemplate/.test(src));
    // 老端 TipsEnum.UnionDonate：会话级勾选后，次数/余额两关之后直接下单、不再弹确认
    assert.ok(/if \(!snapshot\.enough\)[\s\S]{0,340}?getLeagueDonateSkipConfirm\(\)[\s\S]{0,140}?sendDonate\(false\)/.test(src),
        '「不再提示」必须在次数/余额两关之后、确认之前生效');
    assert.ok(/emitOutput\(\{ kind: LeagueDonateOutput.Confirm, content \}\)[\s\S]{0,340}?sendDonate\(false\)/.test(src), '确认后才发金币捐献');
    assert.ok(/CommonTips\.open/.test(wiring), '确认框端口必须真的接到 CommonTips');
    assert.ok(/showDontRemind:\s*true/.test(wiring), '确认框要带「不再提示」勾选栏');
    assert.ok(/onDontRemindChange[\s\S]{0,160}?setLeagueDonateSkipConfirm/.test(wiring), '勾选即时写入会话级内存状态');
    assert.ok(view.includes('RewardItemView'), '奖励物品格必须复用公共 RewardItemView');
    assert.ok(!view.includes('LEAGUE_UNION_COIN_RES_ID'), '11 是奖励，不该出现在「扣钱 / 按钮图标」处');
});

test('E6 捐献红点对齐老端 hasDonateRD：免费按钮 = 广告剩余次数>0，钻石按钮恒关', () => {
    const src = strip(read(DONATE_PAGE_TS));
    assert.ok(/freeButton\.setRedDot\(hasLeagueDonateRedDot\(/.test(src), '免费按钮红点按广告捐献剩余次数亮');
    assert.ok(/buyButton\.setRedDot\(false\)/.test(src), '钻石按钮红点恒关');
});

test('E7 砍价：购买三道关 + 确认框填**现价**，砍价发 `buy=false`', () => {
    const src = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(/!snapshot\.canBuy[\s\S]{0,160}?LEAGUE_TEXTS\.tip\.buyTimesLimit/.test(src));
    assert.ok(/!snapshot\.enough[\s\S]{0,200}?LEAGUE_TEXTS\.tip\.notEnoughTemplate/.test(src));
    assert.ok(/LEAGUE_TEXTS\.discount\.buyConfirm, view\.priceNow\)/.test(src), '⚠️ 填现价，不是原价');
    assert.ok(src.includes('sendBargain(false)'), '「砍价」= RequestUnionBargain(false)');
    assert.ok(src.includes('sendBargain(true)'), '「购买」= RequestUnionBargain(true)');
    assert.ok(src.includes('action: { kind: LeagueRewardAction.Bargain, buy }'));
});

test('E8 砍价：`状态` 三页 = 两颗按钮显隐 + 购买按钮置灰（只染色、不关交互）', () => {
    const src = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(/saleButton\.active = page === LEAGUE_DISCOUNT_PAGE\.bargain/.test(src));
    assert.ok(/buyButton\.active = page === LEAGUE_DISCOUNT_PAGE\.buy \|\| page === LEAGUE_DISCOUNT_PAGE\.bought/.test(src));
    assert.ok(/buyButtonBg\.color = page === LEAGUE_DISCOUNT_PAGE\.bought\s*\?\s*LEAGUE_THEME_COLORS\.gray\s*:\s*LEAGUE_THEME_COLORS\.normal/.test(src));
    assert.ok(!src.includes('interactable'), 'FGUI 的 grayed 点得动 ⇒ 只染 color');
    assert.ok(src.includes("import { LEAGUE_THEME_COLORS } from './LeagueTheme'"), '色板必须集中来自 LeagueTheme');
});

test('E9 砍价：红点走共用 `RedDot` 组件，判据 = canBargain；锚点是实例**根节点**', () => {
    const src = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(src.includes("import { RedDot } from '../common/RedDot'"));
    // ⚠️ 不能把 `saleRedDot` 声明成 `RedDot`：它是 `ui/common/RedDot.prefab` 的嵌套实例，
    //    跨实例边界引用**内部组件**过不了序列化（盘上会静默落成 null）⇒ 绑根节点 + 运行时取组件。
    assert.ok(/saleRedDot[\s\S]{0,60}?getComponent\(RedDot\)/.test(src));
    assert.ok(/setRedDot\(view && this\.snapshot\?\.canBargain \? 1 : 0\)/.test(src));
});

test('E10 砍价：倒计时先 unschedule 再 schedule（老端会越刷越多）', () => {
    const src = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(/startCountdown[\s\S]{0,200}?stopCountdown\(\)[\s\S]{0,120}?this\.schedule\(/.test(src));
    assert.ok(src.includes('stopCountdown()'), 'onClose / onDestroy 都要停表');
    assert.ok(src.includes('onSecondTick = (): void =>'), '箭头字段 —— schedule/unschedule 靠同一函数引用配对');
    assert.ok(src.includes('LEAGUE_DISCOUNT_RESET_DAY_SECONDS'), '截止时刻 = resetTimeSec + 1 天');
});

test('E11 砍价：删除线用 cc.Sprite 染色矩形，颜色取 `LEAGUE_THEME_COLORS.bargainStrike`', () => {
    const src = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(!src.includes('Graphics'), '删除线已迁 Sprite，不再引入 Graphics');
    assert.ok(/sprite\.color = LEAGUE_THEME_COLORS\.bargainStrike/.test(src));
    assert.ok(discount.comp('Strike', 'cc.Sprite'), 'LeagueDiscount/Strike 挂 cc.Sprite');
});

test('E12 砍价：行渲染**按 index 现取**（虚拟列表槽位复用），行组件无按钮', () => {
    const page = strip(read(DISCOUNT_PAGE_TS));
    assert.ok(page.includes('renderItemFn'));
    assert.ok(/renderRow\(node: Node, index: number\)[\s\S]{0,300}?this\.rows\[index\]/.test(page));
    const row = strip(read(DISCOUNT_ROW_TS));
    assert.ok(!row.includes('Button'), '这一行不可点（老端 render 里没挂任何 click）');
    assert.ok(!row.includes('.on('), '行组件不绑事件');
});

test('E14 三页都实现 PopupBase 的三件套（onInit 绑一次 / onOpen 取数 / 关闭由 alive 失效）', () => {
    for (const path of [STORE_PAGE_TS, DONATE_PAGE_TS, DISCOUNT_PAGE_TS]) {
        const src = strip(read(path));
        assert.ok(src.includes('protected onInit(): void'));
        assert.ok(src.includes('protected async onOpen(): Promise<void>'));
        assert.ok(src.includes('private get alive'), `${path}: 关闭后必须用 alive 挡住迟到结果`);
        assert.ok(!/protected onClose\(\)[\s\S]{0,120}?this\.revision \+= 1/.test(src),
            `${path}: onClose 不得再维护与 alive 重复的 revision`);
        assert.ok(src.includes('static prefabPath = '), path);
    }
});

// ============================================================
// D. prefab 结构 + 几何
// ============================================================

const STORE_PREFAB = assetPath('ui/League/LeagueStore.prefab');
const DONATE_PREFAB = assetPath('ui/League/LeagueDonate.prefab');
const DISCOUNT_PREFAB = assetPath('ui/League/LeagueDiscount.prefab');
const REWARD_SLOT_TS = 'assets/script/app/league/LeagueRewardSlot.ts';
const AD_BTN_TS = 'assets/script/app/league/LeagueAdButton.ts';
const VSCROLL_TS = 'assets/script/vscrollview/VScrollView.ts';

const UI_2D = 33554432;
/** `ui/common/RedDot.prefab` 的 uuid（三张面板里的红点全是它的嵌套实例）。 */
const RED_DOT_PREFAB_UUID = '1ac30828-4947-4428-a114-b89c4e7d6494';
/** `ui/common/RewardItem.prefab` 的 uuid（联盟捐赠奖励槽复用公共物品格）。 */
const REWARD_ITEM_PREFAB_UUID = '375dbd89-8396-4fe8-95e0-3871cf334c43';

type Entry = Record<string, unknown>;

/**
 * 图 uuid 表（图名 → `spriteFrame` 的 uuid = `<顶层 uuid>@f9941`）。
 *
 * ⚠️ **写死在这里**：换图 / 改名 / 挪目录都必须显式改这张表 —— 不能从 `LeagueArt` 反查，
 *    否则「图名改了、表也改了、prefab 忘了重导」这类错会被测试放过去。
 */
const U: Readonly<Record<string, string>> = {
    panel_window_01_9gong: 'a295d231-ef9a-4bea-9818-0e0d85794ef0@f9941',
    title_01: 'de242388-9444-451f-adff-78fe5a73e20d@f9941',
    'ui/panel/title_02': 'a957fd35-0792-4a27-9de3-85a44274a5d0@f9941',
    frame_Zhikuang01: 'dac21f1f-62e9-4f7c-98c9-8125b51c0f49@f9941',
    BB_img03: 'e7dd22cc-dc8b-4cb8-92b1-b1c6ac085db3@f9941',
    TY_btn20: '55afd73b-2bfd-43fa-b91a-9e5b2a6b2751@f9941',
    TY_btn10: 'c482418e-efac-46f8-9753-eebf8be436af@f9941',
    white_jiao8: 'b456d791-97f9-40ae-ada5-05ca902ef521@f9941',
    common_img_pzk_01: '0f3d4145-0e38-4010-9a5a-b72eb2ad483b@f9941',
    // 2026-12-23 砍价效果图改版：alliance_bargain_* / alliance_help_* 切片
    alliance_bargain_mascot_cactus: '4a336d7d-189d-4951-92b6-0926d0cdb109@f9941',
    alliance_help_panel_inner: 'd4360d42-bf1e-4471-ba3a-f74441027fac@f9941',
    alliance_bargain_speech_bubble: 'dcb17cd1-f31b-445b-a753-1b84d48b8ca7@f9941',
    alliance_bargain_price_burst: 'fa59124f-2303-424e-a6cd-1bb6e59dbdd0@f9941',
    alliance_help_section_divider: '076d1af8-2811-4bbb-be59-ce2cf7bbb63b@f9941',
    alliance_bargain_tip_bubble: '4fc2f2e1-70d9-43ab-b768-deee5e780b7c@f9941',
    alliance_bargain_icon_clock: '9de9cf5c-396d-44ea-85dd-343651d5f658@f9941',
    // 2026-12-23 联盟捐赠效果图改版：公共复用件 + league 目录新切片
    bg: 'ec3652f0-bef3-4dfc-b253-7038644cc174@f9941',
    bg_list_content: '4e2526ac-938d-4645-9331-1b42d22468cc@f9941',
    title: '39dc5aa1-4056-49da-95e3-9bff375f96b7@f9941',
    'common/ui/close/btn_close_red': '25830478-5b3e-489c-81ca-848e1d152794@f9941',
    bg_summary_bar: '57a7e7db-d85b-4493-8ffe-12fb71a52321@f9941',
    'common/ui/button/btn_secondary_green': '629dadbf-58fb-4f07-8c9f-16f310898464@f9941',
    'common/ui/button/btn_primary_yellow': '02870320-caf5-4d54-986c-fc8248fb9d3d@f9941',
    alliance_donate_card_reward_cream: 'c465ac10-10c5-45f5-84ef-64de9708f13c@f9941',
    alliance_donate_slot_frame_yellow: 'aac78e82-af0c-4590-9393-10517b90b2dc@f9941',
    alliance_donate_slot_frame_purple: '7e1e6a4e-1613-48d0-8320-aebc74e1b98c@f9941',
    alliance_donate_icon_alliance_coin: '3fbf78bb-bd4e-40eb-984b-e6a8804ac1c5@f9941',
    alliance_donate_icon_alliance_contrib: '2f822030-ffe1-430d-8d76-7a805111c097@f9941',
    alliance_donate_icon_ad_video: 'd34f48b2-aa15-494d-af31-e9d415f12cde@f9941',
    alliance_donate_icon_diamond_purple: 'ef7cf67e-d6e2-46cf-9225-f8f1f103ef6f@f9941',
    // 2026-12-23 联盟商店效果图改版：league 目录 alliance_shop_* 增量切片
    alliance_shop_currency_capsule_bg: 'eb15da0c-b10c-447b-b2b9-90cd62bd8715@f9941',
    alliance_shop_icon_coin_silver: '952a7e84-be6b-447e-b80b-f69fccf44c6b@f9941',
    alliance_shop_icon_coin_gold: '6e0d592c-0ac4-49f4-acc3-de39e8edeee4@f9941',
    alliance_shop_limit_tag_daily_bg: '35ba869a-7a95-45e9-ac85-40db556ba34e@f9941',
    alliance_shop_limit_tag_weekly_bg: 'b9067c30-b707-44b7-ac3a-5ff9bdc156bd@f9941',
    alliance_shop_scrollbar_track: 'f92d0bb9-6b59-4043-ba54-e01f7e42b588@f9941',
    alliance_shop_scrollbar_thumb: 'a8b1f585-bf62-4531-bdb2-e32deadd691c@f9941',
    alliance_shop_item_card_bg: '092573f1-83d0-4e74-9cdb-b5d285435bfd@f9941',
    alliance_shop_slot_frame_blue: 'b6b9f797-7d5d-4c25-ba19-eca15b0de750@f9941',
    alliance_shop_slot_frame_lavender: '183c1469-3bb3-4813-b867-c8f1d37bd5ad@f9941',
    alliance_shop_slot_frame_purple: 'bd1266fe-f813-4c7a-b991-f787e32ffcd3@f9941',
    alliance_shop_slot_frame_gold: '4a17530b-faf3-43ea-ba1e-b884118b081e@f9941',
};

/** `.ts.meta` 的 uuid → 压缩 cid（= 脚本组件的 `__type__`）。**禁手抄 cid**。 */
function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        out += KEYS[v >> 6] + KEYS[v & 63];
    }
    return out;
}
const cidOf = (tsPath: string): string =>
    compressUuid((JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string }).uuid);

const near = (a: number, b: number, eps = 0.05): boolean => Math.abs(a - b) <= eps;

interface Box {
    path: string;
    node: Entry;
    /** 本地坐标（已把嵌套实例的 `propertyOverrides._lpos` 折算进来）。 */
    x: number;
    y: number;
    /** `cc.UITransform._contentSize`（本地，不含父级缩放）。 */
    w: number;
    h: number;
    ax: number;
    ay: number;
    sx: number;
    sy: number;
    /** 是嵌套 prefab 实例时的 `cc.PrefabInfo`，否则 `null`。 */
    info: Entry | null;
    overrides: ReadonlyMap<string, unknown>;
}

interface NestInstance {
    shell: Box;
    uuid: string;
    overrides: ReadonlyMap<string, unknown>;
    mounted: readonly unknown[];
}

interface PrefabDoc {
    all: Entry[];
    nodes: Entry[];
    rootName: string;
    /** 相对根的节点路径 → 视觉框。 */
    P: (p: string) => Box | undefined;
    comp: (p: string, type: string) => Entry | null;
    /** `{"__id__":n}`（节点或组件都行）→ 完整节点路径。 */
    refPath: (ref: unknown) => string | null;
    customCids: string[];
    instances: NestInstance[];
}

/**
 * 读一张 prefab 的盘上 JSON，反解「节点路径 → 本地几何 + 组件」。
 *
 * ⚠️ **嵌套 prefab 实例的字段在 `propertyOverrides` 里，不在壳节点上**：
 *    盘上壳节点的 `_lpos` / `_lscale` / `_name` / `_active` 全是 `undefined`，
 *    真值挂在 `cc.PrefabInfo.instance.propertyOverrides[]` 的
 *    `CCPropertyOverrideInfo{ propertyPath:['_lpos'], value }`。不叠回去会把
 *    `BtnSale/RedDot` 读成 `pos(0,0) / active undefined`（误判成「没写位置、默认亮」）。
 */
function openPrefab(path: string): PrefabDoc {
    const all = JSON.parse(readFileSync(path, 'utf8')) as Entry[];
    const at = (ref: unknown): Entry | null =>
        ref && typeof ref === 'object' && '__id__' in (ref as Entry)
            ? all[(ref as { __id__: number }).__id__]! : null;
    const nodes = all.filter((e) => e && e.__type__ === 'cc.Node');
    const root = nodes[0]!;
    const rootName = String(root._name);
    const byPath = new Map<string, Box>();
    const idxPath = new Map<number, string>();
    const instances: NestInstance[] = [];

    /** 节点名 —— 嵌套实例壳节点的 `_name` 是 `undefined`，若未被改名则回落源 prefab 根名。 */
    const nameOf = (node: Entry): string => {
        const info = at(node._prefab);
        const inst = at(info?.instance);
        for (const ref of ((inst?.propertyOverrides ?? []) as unknown[])) {
            const ov = at(ref);
            if ((ov?.propertyPath as unknown[] | undefined)?.[0] === '_name') return String(ov!.value);
        }
        const assetUuid = (info?.asset as { __uuid__?: string } | undefined)?.__uuid__;
        if (inst && assetUuid === RED_DOT_PREFAB_UUID) return 'RedDot';
        if (inst && assetUuid === REWARD_ITEM_PREFAB_UUID) return 'RewardItem';
        return String(node._name ?? '');
    };

    const walk = (node: Entry, p: string, pCx: number, pCy: number, pSx: number, pSy: number): void => {
        const info = at(node._prefab);
        const inst = at(info?.instance);
        const infoFileId = typeof info?.fileId === 'string' ? info.fileId : '';
        const overrides = new Map<string, unknown>();
        for (const ref of ((inst?.propertyOverrides ?? []) as unknown[])) {
            const ov = at(ref);
            const target = at(ov?.targetInfo);
            const localID = (target?.localID ?? []) as unknown[];
            // 嵌套实例的 overrides 按源 prefab 的节点/组件 fileId 分组；壳节点只承接 target 为壳 PrefabInfo.fileId 的那组
            if (localID.length !== 1 || localID[0] !== infoFileId) continue;
            const key = (ov?.propertyPath as unknown[] | undefined)?.[0];
            if (typeof key === 'string') overrides.set(key, ov!.value);
        }
        const isInstance = !!inst && !!(info?.asset as { __uuid__?: string } | undefined)?.__uuid__;
        const pos = (overrides.get('_lpos') ?? node._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
        const sc = (overrides.get('_lscale') ?? node._lscale ?? { x: 1, y: 1 }) as { x: number; y: number };
        const name = String(overrides.get('_name') ?? node._name ?? '');
        const comps = ((node._components ?? []) as unknown[]).map(at);
        const uit = comps.find((c) => c?.__type__ === 'cc.UITransform');
        const size = (uit?._contentSize ?? { width: 0, height: 0 }) as { width: number; height: number };
        const anchor = (uit?._anchorPoint ?? { x: 0.5, y: 0.5 }) as { x: number; y: number };
        const cx = pCx + pos.x * pSx;
        const cy = pCy - pos.y * pSy;
        const sx = pSx * (sc.x ?? 1);
        const sy = pSy * (sc.y ?? 1);
        const box: Box = {
            path: p, node, x: pos.x ?? 0, y: pos.y ?? 0,
            w: size.width ?? 0, h: size.height ?? 0,
            ax: anchor.x ?? 0.5, ay: anchor.y ?? 0.5,
            sx: sc.x ?? 1, sy: sc.y ?? 1,
            info: isInstance ? info : null, overrides,
        };
        byPath.set(p, box);
        idxPath.set(all.indexOf(node), p);
        if (isInstance) {
            instances.push({
                shell: box,
                uuid: String((info!.asset as { __uuid__?: string }).__uuid__ ?? ''),
                overrides,
                mounted: (inst?.mountedChildren ?? []) as unknown[],
            });
        }
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (c) walk(c, `${p}/${nameOf(c)}`, cx, cy, sx, sy);
        }
    };
    walk(root, rootName, 360, 640, 1, 1);

    const P = (p: string): Box | undefined => byPath.get(p === '' ? rootName : `${rootName}/${p}`);
    const comp = (p: string, type: string): Entry | null =>
        (((P(p)?.node._components ?? []) as unknown[]).map(at)
            .find((c) => c?.__type__ === type) ?? null);
    const refPath = (ref: unknown): string | null => {
        if (!ref || typeof ref !== 'object' || !('__id__' in (ref as Entry))) return null;
        const t = at(ref);
        if (!t) return null;
        if (t.__type__ === 'cc.Node') return idxPath.get((ref as { __id__: number }).__id__) ?? null;
        const owner = at(t.node);
        return owner ? idxPath.get((t.node as { __id__: number }).__id__) ?? null : null;
    };
    const customCids = [...new Set(all.map((e) => e?.__type__)
        .filter((t) => t && !/^(cc\.|sp\.|CC)/.test(String(t))))] as string[];
    return { all, nodes, rootName, P, comp, refPath, customCids, instances };
}

const store = openPrefab(STORE_PREFAB);
const donate = openPrefab(DONATE_PREFAB);
const discount = openPrefab(DISCOUNT_PREFAB);

/** `[path, art]`；`art: null` = 运行时才填的空图槽。 */
type SpriteRow = readonly [string, string | null];

function assertSprites(doc: PrefabDoc, rows: readonly SpriteRow[], tag: string, sliced: ReadonlySet<string>): void {
    for (const [p, art] of rows) {
        const sp = doc.comp(p, 'cc.Sprite');
        assert.ok(sp, `${tag}：${p} 上没有 cc.Sprite`);
        const uuid = (sp!._spriteFrame as { __uuid__?: string } | null)?.__uuid__ ?? null;
        if (art === null) {
            assert.equal(uuid, null, `${tag}：${p} 是运行时图槽，prefab 里必须留空`);
            assert.equal(sp!._type, 0, `${tag}：${p} 空图槽 type 应为 SIMPLE`);
        } else {
            assert.equal(uuid, U[art], `${tag}：${p} 的图应为「${art}」（${U[art]}）`);
            // 改版新切片的九宫格集合在 LEAGUE_*_ART.sliced（全局 SLICED_ART_NAMES 保持 7 张不动）
            assert.equal(sp!._type, sliced.has(art) ? 1 : 0,
                `${tag}：${p} 的九宫格 type 必须跟随对应 LEAGUE_*_ART.sliced（${art}）`);
        }
    }
}

interface BoxRow {
    p: string; x: number; y: number;
    w?: number; h?: number;
    sx?: number; sy?: number;
    ax?: number; ay?: number;
}

function assertBoxes(doc: PrefabDoc, rows: readonly BoxRow[], tag: string): void {
    for (const r of rows) {
        const box = doc.P(r.p);
        assert.ok(box, `${tag}：缺节点 ${r.p}`);
        assert.ok(near(box!.x, r.x) && near(box!.y, r.y),
            `${tag}/${r.p} 位置应为 (${r.x}, ${r.y})，实得 (${box!.x}, ${box!.y})`);
        if (r.w !== undefined) assert.ok(near(box!.w, r.w), `${tag}/${r.p} 宽应为 ${r.w}，实得 ${box!.w}`);
        if (r.h !== undefined) assert.ok(near(box!.h, r.h), `${tag}/${r.p} 高应为 ${r.h}，实得 ${box!.h}`);
        if (r.sx !== undefined) {
            assert.ok(near(box!.sx, r.sx) && near(box!.sy, r.sy ?? r.sx),
                `${tag}/${r.p} scale 应为 ${r.sx}，实得 (${box!.sx}, ${box!.sy})`);
        }
        if (r.ax !== undefined) {
            assert.ok(near(box!.ax, r.ax) && near(box!.ay, r.ay ?? 0.5),
                `${tag}/${r.p} anchor 应为 (${r.ax}, ${r.ay ?? 0.5})，实得 (${box!.ax}, ${box!.ay})`);
        }
    }
}

interface LabelRow {
    p: string; text: string; size: number;
    color: readonly [number, number, number];
    /** `_horizontalAlign`：0 左 / 1 中 / 2 右（FGUI 的 `align`）。 */
    align: number;
    /** `_verticalAlign`：0 上 / 1 中 / 2 下（FGUI 的 `vAlign`）。 */
    vAlign: number;
    outline?: number;
}

function assertLabels(doc: PrefabDoc, rows: readonly LabelRow[], tag: string): void {
    for (const r of rows) {
        const lb = doc.comp(r.p, 'cc.Label');
        assert.ok(lb, `${tag}：${r.p} 上没有 cc.Label`);
        assert.equal(lb!._string, r.text, `${tag}/${r.p} 文案应为「${r.text}」`);
        assert.equal(lb!._fontSize, r.size, `${tag}/${r.p} 字号应为 ${r.size}`);
        assert.equal(lb!._horizontalAlign, r.align, `${tag}/${r.p} 水平对齐应为 ${r.align}`);
        assert.equal(lb!._verticalAlign, r.vAlign, `${tag}/${r.p} 垂直对齐应为 ${r.vAlign}`);
        const c = lb!._color as { r: number; g: number; b: number };
        assert.deepEqual([c.r, c.g, c.b], [...r.color], `${tag}/${r.p} 颜色应为 #${r.color.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
        // ⚠️ 要看 `_enableOutline`：关掉的描边 `_outlineWidth` 还留着上一次的值（FGUI 的默认 2）
        const outline = lb!._enableOutline ? (lb!._outlineWidth ?? 0) : 0;
        assert.equal(outline, r.outline ?? 0, `${tag}/${r.p} 描边宽度应为 ${r.outline ?? 0}（0 = 不描边）`);
    }
}

/** 逐条对 `@property`：`[属性名, 目标节点路径（相对根）]`。 */
function assertBinds(
    doc: PrefabDoc, tsPath: string, nodePath: string,
    binds: readonly (readonly [string, string])[], tag: string,
): void {
    const c = doc.comp(nodePath, cidOf(tsPath));
    assert.ok(c, `${tag}：${nodePath} 上没有 ${tsPath}`);
    for (const [prop, want] of binds) {
        assert.equal(doc.refPath(c![prop]), `${doc.rootName}/${want}`,
            `${tag}：${tsPath.split('/').pop()}.${prop} 应绑到 ${want}`);
    }
}

test('D1 三张 prefab + 六个新脚本（都带 `.meta`）在磁盘上', () => {
    for (const p of [STORE_PREFAB, DONATE_PREFAB, DISCOUNT_PREFAB]) {
        assert.ok(existsSync(p), `缺 prefab：${p}`);
        assert.ok(existsSync(`${p}.meta`), `缺 meta：${p}.meta`);
    }
    for (const ts of [STORE_PAGE_TS, ROW_TS, DONATE_PAGE_TS, DISCOUNT_PAGE_TS, DISCOUNT_ROW_TS,
        REWARD_SLOT_TS, AD_BTN_TS, VSCROLL_TS]) {
        assert.ok(existsSync(ts), `缺脚本：${ts}`);
        assert.ok(existsSync(`${ts}.meta`), `缺 .ts.meta：${ts}.meta（编辑器不会给未 refresh 的新 .ts 生成）`);
    }
});

test('D2 节点数 = 根 + 子（重跑生成器忘了先清空的话，这里会翻倍）', () => {
    assert.equal(store.rootName, 'LeagueStore');
    assert.equal(donate.rootName, 'LeagueDonate');
    assert.equal(discount.rootName, 'LeagueDiscount');
    assert.equal(store.nodes.length, 26, `联盟商店应为 26（25 + 根，奖励格复用公共 RewardItem 嵌套实例壳 + 1 个 RedDot 壳），实得 ${store.nodes.length}`);
    assert.equal(donate.nodes.length, 24, `联盟捐献应为 24（23 + 根，SlotFrame 复用公共 RewardItem 嵌套实例），实得 ${donate.nodes.length}`);
    assert.equal(discount.nodes.length, 33, `每日砍价应为 33（32 + 根），实得 ${discount.nodes.length}`);
});

test('D3 ⚠️ 所有节点 `_layer` 都是 UI_2D（落 DEFAULT 会让整棵子树不渲染且不报错）', () => {
    for (const [tag, doc] of [['商店', store], ['捐献', donate], ['砍价', discount]] as const) {
        // 嵌套实例的壳节点盘上没有 `_layer`（层级随源 prefab）⇒ 只查真正序列化在本文件里的节点
        const shells = new Set(doc.instances.map((i) => i.shell.node));
        const bad = [...new Set(doc.nodes.filter((n) => !shells.has(n)).map((n) => n._layer))]
            .filter((l) => l !== UI_2D);
        assert.deepEqual(bad, [], `${tag} 有非 UI_2D 的层：${bad.join(',')}`);
    }
});

test('D4 根上只挂本页脚本；脚本 cid 集合恰好等于预期（反查 `.ts.meta`，禁手抄）', () => {
    for (const [tag, doc, own, extra] of [
        ['商店', store, STORE_PAGE_TS, [ROW_TS, VSCROLL_TS, 'assets/script/app/common/PanelHeader.ts']],
        ['捐献', donate, DONATE_PAGE_TS, [AD_BTN_TS, 'assets/script/app/common/PanelHeader.ts']],
        ['砍价', discount, DISCOUNT_PAGE_TS, [DISCOUNT_ROW_TS, REWARD_SLOT_TS, VSCROLL_TS]],
    ] as const) {
        assert.ok(doc.comp('', cidOf(own)), `${tag}：${own} 必须挂在根节点上`);
        const want = [own, ...extra].map(cidOf).sort();
        assert.deepEqual([...doc.customCids].sort(), want, `${tag} 的自定义脚本集合不符`);
    }
});

test('D5 顶层渲染序（底 → 顶；砍价的 Strike 必须压在两行价格之上）', () => {
    const names = (doc: PrefabDoc): string[] =>
        ((doc.nodes[0]!._children ?? []) as unknown[]).map((c) => String((doc.all[(c as { __id__: number }).__id__]!)._name));
    assert.deepEqual(names(store),
        ['PopupBg', 'TitleBg', 'CloseBtn', 'SilverPill', 'GoldPill', 'ListBg', 'StoreListView', 'ScrollBar']);
    assert.deepEqual(names(donate),
        ['PopupBg', 'TitleBg', 'CloseBtn', 'RewardContainer', 'RemainInfoBar', 'BtnFreeAd', 'BtnDiamondDonate']);
    assert.deepEqual(names(discount),
        ['Banner', 'Board', 'Bubble', 'RewardB', 'Cloud', 'PriceIcon', 'BtnSale', 'BtnBuy', 'RewardA',
            'LabEndTime', 'Hint', 'LabUserCount', 'DiscountListView', 'LabPrice', 'LabPriceNow', 'Strike']);
    const d = names(discount);
    assert.ok(d.indexOf('Strike') > d.indexOf('LabPrice') && d.indexOf('Strike') > d.indexOf('LabPriceNow'),
        'Strike 是删除线，必须排在两行价格之后才压得住');
});

test('D6 ⚠️ 砍价面板没有 `popBg`、也没有关闭按钮（整屏内容 + 点空白关闭）', () => {
    assert.ok(!discount.P('PopupBg'), '砍价没有公共弹窗底板');
    assert.ok(!discount.P('CloseBtn'), '砍价没有关闭按钮');
    assert.ok(!discount.P('TitleBg') && !discount.P('Title'), '砍价没有标题骨架');
    // 另外两张相反：都有完整骨架（商店=2026-12-23 效果图公共板 656×938；捐献=2026-12-23 效果图公共板 584×620）
    assert.ok(store.P('PopupBg') && store.P('TitleBg') && store.P('TitleBg/Title') && store.P('CloseBtn'), '商店 缺弹窗骨架');
    assert.ok(donate.P('PopupBg') && donate.P('TitleBg') && donate.P('TitleBg/LblTitle') && donate.P('CloseBtn'), '捐献 缺弹窗骨架');
    assert.equal(store.P('PopupBg')!.w, 656);
    assert.equal(store.P('PopupBg')!.h, 938);
    assert.equal(donate.P('PopupBg')!.w, 584);
    assert.equal(donate.P('PopupBg')!.h, 620);
});

test('D7 视觉框逐条对 FGUI 原 XML（pos = 子中心 − 画布中心 (360,640)）', () => {
    assertBoxes(store, [
        // 2026-12-23 效果图改版（720×1280，pos = 相对父节点/根中心）
        { p: 'PopupBg', x: 0, y: -32, w: 656, h: 938 },
        { p: 'TitleBg', x: 0, y: 430, w: 444, h: 124 },
        { p: 'TitleBg/Title', x: 0, y: -6, w: 300, h: 60 },
        // 关闭钮在木牌右上角；落点由 tests/close-button-placement.test.ts 的 KEEP_POSITION 白名单守
        { p: 'CloseBtn', x: 305, y: 421, w: 64, h: 64 },
        { p: 'SilverPill', x: -108, y: 314, w: 188, h: 46 },
        { p: 'SilverPill/SilverIcon', x: -69, y: 0, w: 54, h: 54 },
        { p: 'SilverPill/SilverValue', x: 20, y: -2, w: 128, h: 40 },
        { p: 'GoldPill', x: 108, y: 314, w: 188, h: 46 },
        { p: 'GoldPill/GoldIcon', x: -69, y: 0, w: 54, h: 54 },
        { p: 'GoldPill/GoldValue', x: 20, y: -2, w: 128, h: 40 },
        { p: 'ListBg', x: 0, y: -93, w: 568, h: 710 },
        { p: 'StoreListView', x: -6, y: 262, w: 550, h: 710, ax: 0.5, ay: 1 },
        { p: 'StoreListView/content', x: 0, y: 0, w: 550, h: 710, ax: 0.5, ay: 1 },
        { p: 'StoreListView/content/StoreRow', x: 0, y: -82, w: 524, h: 132 },
        { p: 'StoreListView/content/StoreRow/Name', x: -132, y: 25, w: 240, h: 36, ax: 0, ay: 0.5 },
        { p: 'StoreListView/content/StoreRow/Count', x: -132, y: -20, w: 168, h: 34, ax: 0, ay: 0.5 },
        { p: 'StoreListView/content/StoreRow/Count/Text', x: 0, y: 0, w: 128, h: 34 },
        // 奖励格为公共 RewardItem.prefab 嵌套实例（尺寸/子节点排版见 D11b）
        { p: 'StoreListView/content/StoreRow/Reward', x: -199, y: 0 },
        { p: 'StoreListView/content/StoreRow/BuyBtn', x: 172, y: 2, w: 144, h: 62 },
        { p: 'StoreListView/content/StoreRow/BuyBtn/LayoutRow', x: 0, y: 0, w: 110, h: 34 },
        { p: 'StoreListView/content/StoreRow/BuyBtn/LayoutRow/PriceIcon', x: 0, y: 0, w: 34, h: 34 },
        { p: 'StoreListView/content/StoreRow/BuyBtn/LayoutRow/Label', x: 0, y: 0, w: 62, h: 34 },
        { p: 'StoreListView/content/StoreRow/BuyBtn/RedDot', x: 62, y: 18 },
        { p: 'ScrollBar', x: 270, y: -93, w: 10, h: 662 },
        { p: 'ScrollBar/Thumb', x: 0, y: 201, w: 10, h: 260 },
    ], '商店');

    const donateCard = (n: string, x: number): BoxRow[] => [
        { p: `RewardContainer/${n}`, x, y: 0, w: 224, h: 236 },
        { p: `RewardContainer/${n}/SlotFrame`, x: 0, y: 26, sx: 1.25 },
        { p: `RewardContainer/${n}/LblName`, x: 0, y: -74, w: 220, h: 30 },
    ];
    const donateBtn = (n: string, x: number, iconName: string, iconSize: number, labelName: string): BoxRow[] => [
        { p: n, x, y: -212, w: 236, h: 76 },
        { p: `${n}/LayoutRow`, x: 0, y: 2, h: 42 },
        { p: `${n}/LayoutRow/${iconName}`, x: donate.P(`${n}/LayoutRow/${iconName}`)!.x, y: 0, w: iconSize, h: iconSize },
        { p: `${n}/LayoutRow/${labelName}`, x: donate.P(`${n}/LayoutRow/${labelName}`)!.x, y: 0 },
        { p: `${n}/RedDot`, x: 100, y: 26 },
    ];
    assertBoxes(donate, [
        // 2026-12-23 效果图改版（720×1280，pos = 相对父节点/根中心）
        { p: 'PopupBg', x: 0, y: 0, w: 584, h: 620 },
        { p: 'TitleBg', x: 0, y: 304, w: 420, h: 122 },
        { p: 'TitleBg/LblTitle', x: 0, y: 4, w: 260, h: 48 },
        // 关闭钮在木牌右上角；落点由 tests/close-button-placement.test.ts 的 KEEP_POSITION 白名单守
        { p: 'CloseBtn', x: 274, y: 292, w: 64, h: 64 },
        { p: 'RewardContainer', x: 0, y: 78, w: 504, h: 276 },
        ...donateCard('CardAllianceCoin', -120),
        ...donateCard('CardAllianceContrib', 120),
        { p: 'RemainInfoBar', x: 0, y: -112, w: 504, h: 56 },
        { p: 'RemainInfoBar/LblRemain', x: 0, y: 0, w: 460, h: 36 },
        ...donateBtn('BtnFreeAd', -132, 'IconAd', 42, 'LblFree'),
        ...donateBtn('BtnDiamondDonate', 132, 'IconDiamond', 40, 'LblCost'),
    ], '捐献');

    const reward = (n: string): BoxRow[] => [
        { p: n, x: n === 'RewardA' ? -65 : 51, y: 170, w: 100, h: 100, sx: 0.8 },
        { p: `${n}/Icon`, x: 0, y: 0, w: 100, h: 100, sx: 0.8 },
        { p: `${n}/Count`, x: 49, y: -33, ax: 1, ay: 0.5 },
    ];
    const bargainBtn = (n: string): BoxRow[] => [
        { p: n, x: n === 'BtnSale' ? 0 : 3, y: n === 'BtnSale' ? -439.5 : -440.5, w: 230, h: 77 },
        { p: `${n}/Bg`, x: 0, y: 0, w: 230, h: 77 },
        { p: `${n}/Label`, x: 0, y: -1, w: 230, h: 66 },
        { p: `${n}/RedDot`, x: 100, y: 23.5 },
    ];
    assertBoxes(discount, [
        { p: 'Banner', x: -6, y: 330.5, w: 446, h: 549 },
        { p: 'Board', x: -6.5, y: -46.5, w: 581, h: 533 },
        { p: 'Bubble', x: 205.5, y: 521.5, w: 241, h: 141 },
        ...reward('RewardB'),
        { p: 'Cloud', x: 120.5, y: 55.5, w: 137, h: 87 },
        { p: 'PriceIcon', x: -67, y: 53, w: 100, h: 100, sx: 0.6 },
        ...bargainBtn('BtnSale'), ...bargainBtn('BtnBuy'), ...reward('RewardA'),
        { p: 'LabEndTime', x: -2, y: -354, w: 374, h: 36 },
        { p: 'Hint', x: 1, y: -258, w: 376, h: 36 },
        { p: 'LabUserCount', x: 0, y: 0, w: 452, h: 36 },
        { p: 'DiscountListView', x: 1, y: -32, w: 390, h: 200, ax: 0.5, ay: 1 },
        { p: 'DiscountListView/content', x: 0, y: 0, w: 390, h: 200, ax: 0.5, ay: 1 },
        { p: 'DiscountListView/content/DiscountRow', x: 0, y: -17, w: 390, h: 34 },
        { p: 'DiscountListView/content/DiscountRow/Who', x: -44, y: 0, w: 206, h: 34 },
        { p: 'DiscountListView/content/DiscountRow/Price', x: 156.5, y: 0, w: 59, h: 34 },
        { p: 'DiscountListView/content/DiscountRow/Action', x: 63, y: 0, w: 54, h: 34 },
        { p: 'DiscountListView/content/DiscountRow/Icon', x: 106, y: 0, w: 34, h: 34 },
        { p: 'LabPrice', x: 13, y: 56, w: 104, h: 46 },
        { p: 'LabPriceNow', x: 121, y: 61, w: 78, h: 42 },
        { p: 'Strike', x: 7, y: 50.5, w: 100, h: 3 },
    ], '砍价');
});

test('D8 图 uuid + 九宫格 type 逐条（空图槽必须留空、由页面按 resId 填）', () => {
    // 2026-12-23 商店效果图改版：公共弹窗/木牌/关闭钮/内凹底框/黄色按钮 + alliance_shop_* 增量切片
    assertSprites(store, [
        ['PopupBg', LEAGUE_STORE_ART.popupFrame],
        ['TitleBg', LEAGUE_STORE_ART.titleWood],
        ['CloseBtn', LEAGUE_STORE_ART.closeRed],
        ['SilverPill', LEAGUE_STORE_ART.currencyCapsule],
        ['SilverPill/SilverIcon', LEAGUE_STORE_ART.coinSilver],
        ['GoldPill', LEAGUE_STORE_ART.currencyCapsule],
        ['GoldPill/GoldIcon', LEAGUE_STORE_ART.coinGold],
        ['ListBg', LEAGUE_STORE_ART.innerRecessed],
        ['StoreListView/content/StoreRow', LEAGUE_STORE_ART.itemCard],
        ['StoreListView/content/StoreRow/Count', LEAGUE_STORE_ART.limitTagDaily],
        ['StoreListView/content/StoreRow/BuyBtn', LEAGUE_STORE_ART.buyButton],
        ['StoreListView/content/StoreRow/BuyBtn/LayoutRow/PriceIcon', null],
        ['ScrollBar', LEAGUE_STORE_ART.scrollTrack],
        ['ScrollBar/Thumb', LEAGUE_STORE_ART.scrollThumb],
    ], '商店', LEAGUE_STORE_ART.sliced);
    for (const p of [
        'PopupBg', 'ListBg', 'SilverPill', 'GoldPill', 'StoreListView/content/StoreRow',
        'StoreListView/content/StoreRow/Count', 'StoreListView/content/StoreRow/BuyBtn',
        'ScrollBar', 'ScrollBar/Thumb',
    ]) {
        assert.equal(store.comp(p, 'cc.Sprite')!._isTrimmedMode, false, `商店：${p} 9-slice trim 必须关`);
    }
    assert.equal(store.comp('TitleBg', 'cc.Sprite')!._isTrimmedMode, false, '公共木牌 SIMPLE trim 必须关');
    assert.equal(store.comp('CloseBtn', 'cc.Sprite')!._isTrimmedMode, false, '公共关闭钮 SIMPLE trim 必须关');
    assert.equal(store.comp('ListBg', 'cc.Sprite')!._isTrimmedMode, false, '内凹底框 trim 必须关');

    // 2026-12-23 联盟捐赠效果图改版：公共底板/木牌/关闭钮/内凹奖励容器 + 奖励卡 + 操作按钮（SlotFrame 走公共 RewardItem.prefab）
    assertSprites(donate, [
        ['PopupBg', LEAGUE_DONATE_ART.popupFrame],
        ['TitleBg', LEAGUE_DONATE_ART.titleWood],
        ['CloseBtn', LEAGUE_DONATE_ART.closeRed],
        ['RewardContainer', LEAGUE_DONATE_ART.rewardContainer],
        ['RewardContainer/CardAllianceCoin', LEAGUE_DONATE_ART.rewardCard],
        ['RewardContainer/CardAllianceContrib', LEAGUE_DONATE_ART.rewardCard],
        ['RemainInfoBar', LEAGUE_DONATE_ART.summaryBar],
        ['BtnFreeAd', LEAGUE_DONATE_ART.greenPrimary],
        ['BtnFreeAd/LayoutRow/IconAd', LEAGUE_DONATE_ART.iconAdVideo],
        ['BtnDiamondDonate', LEAGUE_DONATE_ART.yellowPrimary],
        ['BtnDiamondDonate/LayoutRow/IconDiamond', LEAGUE_DONATE_ART.iconDiamondPurple],
    ], '捐献', LEAGUE_DONATE_ART.sliced);
    assert.equal(donate.comp('RewardContainer', 'cc.Sprite')!._type, 1, '内凹奖励底板必须走 9-slice');
    assert.equal(donate.comp('RewardContainer', 'cc.Sprite')!._isTrimmedMode, false, '内凹奖励底板 trim 必须关');
    assert.equal(donate.comp('RewardContainer/CardAllianceCoin', 'cc.Sprite')!._type, 1);
    assert.equal(donate.comp('PopupBg', 'cc.Sprite')!._isTrimmedMode, false, '公共 9-slice 底板 trim 必须关');
    assert.equal(donate.comp('TitleBg', 'cc.Sprite')!._isTrimmedMode, false, '公共木牌 SIMPLE trim 必须关');
    assert.equal(donate.comp('CloseBtn', 'cc.Sprite')!._isTrimmedMode, false, '公共关闭钮 SIMPLE trim 必须关');

    assertSprites(discount, [
        ['Banner', LEAGUE_DISCOUNT_ART.mascotCactus],
        ['PopupBg', LEAGUE_DISCOUNT_ART.popupFrame],
        ['TitleBg', LEAGUE_DISCOUNT_ART.titleWood],
        ['CloseBtn', LEAGUE_DISCOUNT_ART.closeRed],
        ['Bubble', LEAGUE_DISCOUNT_ART.speechBubble],
        ['GoodsCard', LEAGUE_DISCOUNT_ART.cardBg],
        ['GoodsCard/PriceBurst', LEAGUE_DISCOUNT_ART.priceBurst],
        ['GoodsCard/OriginalPriceRow/PriceIcon', LEAGUE_DISCOUNT_ART.diamondIcon],
        ['GoodsCard/PriceBurst/LayoutRow/PriceNowIcon', LEAGUE_DISCOUNT_ART.diamondIcon],
        ['UserCountRow/DividerLeft', LEAGUE_DISCOUNT_ART.sectionDivider],
        ['UserCountRow/DividerRight', LEAGUE_DISCOUNT_ART.sectionDivider],
        ['HintBubble', LEAGUE_DISCOUNT_ART.tipBubble],
        ['HintBubble/LayoutRow/IconDiamond', LEAGUE_DISCOUNT_ART.diamondIcon],
        ['HintBubble/LayoutRow/IconSilver', LEAGUE_DISCOUNT_ART.silverCoinIcon],
        ['BtnSale/Bg', LEAGUE_DISCOUNT_ART.actionButton],
        ['BtnBuy/Bg', LEAGUE_DISCOUNT_ART.actionButton],
        ['EndTimeRow/ClockIcon', LEAGUE_DISCOUNT_ART.clockIcon],
        ['DiscountListView/content/DiscountRow', LEAGUE_DISCOUNT_ART.rowBg],
        ['DiscountListView/content/DiscountRow/Icon', LEAGUE_DISCOUNT_ART.diamondIcon],
    ], '砍价', LEAGUE_DISCOUNT_ART.sliced);
    // 两颗按钮底**同图**（公共 `btn_primary_yellow`，SLICED）
    assert.equal(LEAGUE_DISCOUNT_ART.actionButton, 'common/ui/button/btn_primary_yellow');
});

test('D9 Label 文案 / 字号 / 颜色 / 对齐 / 描边逐条对 FGUI', () => {
    const title = (text: string): LabelRow[] => [{
        p: 'TitleBg/Title', text, size: 44, color: [255, 255, 255], align: 1, vAlign: 1, outline: 4,
    }];
    assertLabels(store, [
        ...title(LEAGUE_TEXTS.store.title),
        { p: 'SilverPill/SilverValue', text: '12,850', size: 32, color: [77, 42, 21], align: 1, vAlign: 1 },
        { p: 'GoldPill/GoldValue', text: '1,600', size: 32, color: [77, 42, 21], align: 1, vAlign: 1 },
        { p: 'StoreListView/content/StoreRow/Name', text: '联盟商店', size: 28, color: [64, 33, 12], align: 0, vAlign: 1 },
        { p: 'StoreListView/content/StoreRow/Count/Text', text: '每日限购 10/10', size: 22, color: [92, 54, 26], align: 1, vAlign: 1 },
        // Reward 数量字在公共 RewardItem.prefab 内，样式覆写见 D11b
        { p: 'StoreListView/content/StoreRow/BuyBtn/LayoutRow/Label', text: '100', size: 28, color: [255, 255, 255], align: 1, vAlign: 1, outline: 3 },
    ], '商店');

    assertLabels(donate, [
        // 标题按效果图写「联盟捐赠」（交互文案常量 LEAGUE_TEXTS.donate.title 仍沿用老端「联盟捐献」）
        { p: 'TitleBg/LblTitle', text: '联盟捐赠', size: 36, color: [255, 249, 238], align: 1, vAlign: 1, outline: 3 },
        { p: 'RewardContainer/CardAllianceCoin/LblName', text: '联盟金币*300', size: 24, color: [74, 49, 29], align: 1, vAlign: 1 },
        { p: 'RewardContainer/CardAllianceContrib/LblName', text: '联盟贡献*10', size: 24, color: [74, 49, 29], align: 1, vAlign: 1 },
        // 效果图写「捐赠」，交互文案沿用 client 的「捐献」
        { p: 'RemainInfoBar/LblRemain', text: '剩余捐献次数：4/4', size: 26, color: [74, 49, 29], align: 1, vAlign: 1 },
        // 效果图写「免费 1/1」，client FREE_COUNT='免费：' ⇒ 沿用全角冒号模板
        { p: 'BtnFreeAd/LayoutRow/LblFree', text: '免费：1/1', size: 30, color: [255, 255, 255], align: 1, vAlign: 1, outline: 3 },
        { p: 'BtnDiamondDonate/LayoutRow/LblCost', text: '10', size: 30, color: [255, 255, 255], align: 1, vAlign: 1, outline: 3 },
    ], '捐献');

    const row = 'DiscountListView/content/DiscountRow';
    assertLabels(discount, [
        { p: 'BtnSale/Label', text: LEAGUE_TEXTS.discount.btnSale, size: 42, color: [252, 240, 214], align: 1, vAlign: 1, outline: 2 },
        { p: 'BtnBuy/Label', text: LEAGUE_TEXTS.discount.btnBuy, size: 42, color: [252, 240, 214], align: 1, vAlign: 1, outline: 2 },
        { p: 'RewardA/Count', text: '1', size: 24, color: [255, 255, 255], align: 2, vAlign: 1 },
        { p: 'RewardB/Count', text: '1', size: 24, color: [255, 255, 255], align: 2, vAlign: 1 },
        { p: 'LabEndTime', text: '结束时间:13:12:21', size: 26, color: [255, 255, 255], align: 1, vAlign: 1, outline: 2 },
        { p: 'Hint', text: LEAGUE_TEXTS.discount.hint, size: 26, color: [255, 235, 165], align: 1, vAlign: 1, outline: 3 },
        { p: 'LabUserCount', text: '当前累计3人完成砍价', size: 26, color: [255, 235, 165], align: 1, vAlign: 1, outline: 2 },
        // 行内三条全是 24px `#3a240d`、左对齐、无描边、非 bold
        { p: `${row}/Who`, text: '阿萨德', size: 24, color: [58, 36, 13], align: 0, vAlign: 1 },
        { p: `${row}/Price`, text: '36', size: 24, color: [58, 36, 13], align: 0, vAlign: 1 },
        { p: `${row}/Action`, text: LEAGUE_TEXTS.discount.rowAction, size: 24, color: [58, 36, 13], align: 0, vAlign: 1 },
        { p: 'LabPrice', text: '1000', size: 34, color: [216, 64, 64], align: 0, vAlign: 1, outline: 3 },
        { p: 'LabPriceNow', text: '666', size: 30, color: [255, 242, 170], align: 1, vAlign: 1, outline: 3 },
    ], '砍价');
});

test('D10 虚拟列表装配：Mask + content/itemNode + 同步创建 + lineGap（商店 8 / 砍价 10）', () => {
    const check = (doc: PrefabDoc, listPath: string, rowPath: string, tag: string, gap: number): void => {
        assert.ok(doc.comp(listPath, 'cc.Mask'), `${tag}：列表缺 cc.Mask`);
        assert.ok(doc.comp(listPath, 'cc.Graphics'), `${tag}：列表缺 cc.Graphics（调试探针用）`);
        const v = doc.comp(listPath, cidOf(VSCROLL_TS));
        assert.ok(v, `${tag}：列表没挂 VirtualScrollView`);
        assert.equal(doc.refPath(v!.content), `${doc.rootName}/${listPath}/content`, `${tag}：content 绑错`);
        assert.equal(doc.refPath(v!.itemNode), `${doc.rootName}/${rowPath}`, `${tag}：itemNode 绑错`);
        assert.equal(v!.useVirtualList, true, `${tag}：必须走虚拟列表`);
        // 0 = 同步创建：老端是一次性 render 完再摆位，异步会让首帧空列表
        assert.equal(v!.itemCreationMode, 0, `${tag}：itemCreationMode 应为 0（同步）`);
        assert.equal(v!.direction, 0, `${tag}：竖向`);
        assert.equal(v!.gridCount, 1, `${tag}：单列`);
        assert.equal(v!.spacing, gap, `${tag}：spacing 应为 ${gap}`);
        assert.equal(v!.useDynamicSize, false, `${tag}：行高固定（商店 132 / 砍价 34）`);
        assert.ok(doc.comp(`${listPath}/content`, 'cc.Widget'), `${tag}：content 缺 cc.Widget`);
        assert.equal(doc.P(listPath)!.ay, 1, `${tag}：列表锚点 (0.5,1)`);
        // 行必须是 content 的直接子节点（否则克隆出来挂不回同一层）
        assert.equal(rowPath, `${listPath}/content/${rowPath.split('/').pop()}`, `${tag}：itemNode 必须是 content 的直接子节点`);
    };
    check(store, 'StoreListView', 'StoreListView/content/StoreRow', '商店', 8);
    assert.equal(store.comp('StoreListView', cidOf(VSCROLL_TS))!.headerSpacing, 16, '商店：headerSpacing 应为效果图首行上边距 16');
    check(discount, 'DiscountListView', 'DiscountListView/content/DiscountRow', '砍价', 10);
    // 捐献没有列表
    assert.ok(!donate.comp('RewardContainer', cidOf(VSCROLL_TS)));
});

test('D11 ⚠️ 5 颗红点全是 `ui/common/RedDot.prefab` 嵌套实例（盘上恒 `_active=false`）；捐献两张物品格全是 `ui/common/RewardItem.prefab` 嵌套实例', () => {
    for (const [tag, doc, count] of [['商店', store, 1], ['捐献', donate, 2], ['砍价', discount, 2]] as const) {
        const redDots = doc.instances.filter((inst) => inst.uuid === RED_DOT_PREFAB_UUID);
        assert.equal(redDots.length, count, `${tag} 应有 ${count} 个红点嵌套实例，实得 ${redDots.length}`);
        for (const inst of redDots) {
            const name = inst.overrides.get('_name') ?? 'RedDot';
            assert.equal(name, 'RedDot', `${tag}/${inst.shell.path} 名字应为 RedDot`);
            // 盘上默认**关**：源 prefab 根是 `_active: true`，不显式写 false 会亮 1 帧（行脚本 render 才关）
            assert.equal(inst.overrides.get('_active'), false, `${tag}/${inst.shell.path} 盘上必须恒 _active=false`);
            assert.ok(inst.shell.node._lpos === undefined, '实例的位置真值在 overrides 里，壳节点上不该有 _lpos');
            // 绝对不许把红点子树内联进来：内联后 icon/spine/titleLabel 没人绑 ⇒ onLoad 崩
            assert.deepEqual([...inst.mounted], [], `${tag}/${inst.shell.path} 不该有 mountedChildren`);
            assert.ok(!doc.P(`${inst.shell.path}/Icon`), `${tag}：红点子树是「来自源 prefab」，本文件里不该有`);
        }
    }
    const donateItems = donate.instances.filter((inst) => inst.uuid === REWARD_ITEM_PREFAB_UUID);
    assert.equal(donateItems.length, 2, '捐献两张奖励卡的 SlotFrame 必须是公共 RewardItem.prefab 嵌套实例');
    for (const inst of donateItems) {
        assert.equal(inst.overrides.get('_name'), 'SlotFrame');
        assert.deepEqual([...inst.mounted], []);
    }
    assert.equal(donate.instances.length, 4, '捐献共有 2 个 RewardItem + 2 个 RedDot 嵌套实例');
    // 商店商品行的奖励格统一迁移到公共 RewardItem.prefab（整页只有 1 个 RewardItem + 1 个 RedDot 实例）
    const storeItems = store.instances.filter((inst) => inst.uuid === REWARD_ITEM_PREFAB_UUID);
    assert.equal(storeItems.length, 1, '商店每行奖励格必须是公共 RewardItem.prefab 嵌套实例');
    assert.equal(storeItems[0]!.shell.path, `${store.rootName}/StoreListView/content/StoreRow/Reward`);
    assert.equal(storeItems[0]!.overrides.get('_name'), 'Reward');
    assert.deepEqual([...storeItems[0]!.mounted], []);
    assert.equal(store.instances.length, 2, '商店共有 1 个 RewardItem + 1 个 RedDot 嵌套实例');
    assert.ok(!store.P('StoreListView/content/StoreRow/Reward/Icon'), 'RewardItem 子树来自源 prefab，本文件里不该内联');
    // 位置逐条对 FGUI `组件_公用_红点` 放进按钮后的相对坐标
    assert.equal(store.P('StoreListView/content/StoreRow/BuyBtn/RedDot')!.x, 62);
    assert.equal(store.P('StoreListView/content/StoreRow/BuyBtn/RedDot')!.y, 18);
    assert.equal(donate.P('BtnFreeAd/RedDot')!.x, 100);
    assert.equal(donate.P('BtnFreeAd/RedDot')!.y, 26);
    assert.equal(donate.P('BtnDiamondDonate/RedDot')!.x, 100);
    assert.equal(donate.P('BtnDiamondDonate/RedDot')!.y, 26);
    assert.equal(discount.P('BtnSale/RedDot')!.x, 100);
    assert.equal(discount.P('BtnSale/RedDot')!.y, 23.5);
    // 商店**入口**红点还没有（`TabLeagueMain.updateRD()` 里 `btn_shop.com_rd` 是注释掉的）
    assert.ok(!store.P('RedDot'), '联盟商店面板内没有额外的独立红点');
});

test('D11b 商店 RewardItem 子节点覆写逐条（对源 prefab fileId；图标 82 / 数量 × 右下 20px 描边 3 / 品质框 trim 关）', () => {
    const riAll = JSON.parse(readFileSync(assetPath('ui/common/RewardItem.prefab'), 'utf8')) as Entry[];
    const at = (ref: unknown): Entry | null =>
        ref && typeof ref === 'object' && '__id__' in (ref as Entry)
            ? riAll[(ref as { __id__: number }).__id__]! : null;
    const riRoot = riAll.find((e) => e.__type__ === 'cc.Node')!;
    const nodeByName = (name: string): Entry => {
        const found = riAll.find((e) => e.__type__ === 'cc.Node' && e._name === name);
        assert.ok(found, `RewardItem.prefab 缺节点 ${name}`);
        return found!;
    };
    const compOf = (node: Entry, type: string): Entry => {
        const found = ((node._components ?? []) as unknown[]).map(at)
            .find((c) => c?.__type__ === type);
        assert.ok(found, `RewardItem.prefab ${String(node._name)} 缺 ${type}`);
        return found!;
    };
    const nodeFileId = (node: Entry): string => String(at(node._prefab)?.fileId ?? '');
    const compFileId = (node: Entry, type: string): string => String(at(compOf(node, type).__prefab)?.fileId ?? '');

    const reward = store.instances.find((inst) => inst.uuid === REWARD_ITEM_PREFAB_UUID)!;
    const storeAt = (ref: unknown): Entry | null =>
        ref && typeof ref === 'object' && '__id__' in (ref as Entry)
            ? store.all[(ref as { __id__: number }).__id__]! : null;
    const instance = storeAt(storeAt(reward.shell.node._prefab)?.instance);
    const ovs = new Map<string, unknown>();
    for (const ref of ((instance?.propertyOverrides ?? []) as unknown[])) {
        const ov = storeAt(ref);
        const localID = ((storeAt(ov?.targetInfo)?.localID ?? []) as unknown[])[0];
        const key = ((ov?.propertyPath ?? []) as unknown[])[0];
        if (typeof localID !== 'string' || typeof key !== 'string') continue;
        ovs.set(`${localID}:${key}`, ov!.value);
    }
    const get = (localID: string, key: string): unknown => ovs.get(`${localID}:${key}`);
    const expectVec = (localID: string, key: string, x: number, y: number, z = 0): void => {
        assert.deepEqual(get(localID, key), { __type__: 'cc.Vec3', x, y, z }, `${key} 应为 (${x}, ${y}, ${z})`);
    };
    const expectSize = (localID: string, key: string, width: number, height: number): void => {
        assert.deepEqual(get(localID, key), { __type__: 'cc.Size', width, height }, `${key} 应为 ${width}×${height}`);
    };

    const rootId = nodeFileId(riRoot);
    assert.equal(get(rootId, '_name'), 'Reward');
    expectVec(rootId, '_lpos', -199, 0);
    expectVec(rootId, '_lscale', 1, 1, 1);
    const frame = nodeByName('Frame');
    const icon = nodeByName('Icon');
    const num = nodeByName('Num');
    expectVec(nodeFileId(icon), '_lpos', 0, 0);
    expectSize(compFileId(icon, 'cc.UITransform'), '_contentSize', 82, 82);
    assert.equal(get(compFileId(icon, 'cc.Sprite'), '_isTrimmedMode'), false, 'Reward/Icon trim 必须关');
    expectVec(nodeFileId(num), '_lpos', 42, -42);
    expectSize(compFileId(num, 'cc.UITransform'), '_contentSize', 72, 24);
    assert.deepEqual(get(compFileId(num, 'cc.UITransform'), '_anchorPoint'), { __type__: 'cc.Vec2', x: 1, y: 0 });
    const numLabel = compFileId(num, 'cc.Label');
    assert.equal(get(numLabel, '_fontSize'), 20);
    assert.equal(get(numLabel, '_lineHeight'), 24);
    assert.equal(get(numLabel, '_isBold'), true);
    assert.equal(get(numLabel, '_outlineWidth'), 3);
    assert.deepEqual(get(numLabel, '_outlineColor'), {
        __type__: 'cc.Color', r: 44, g: 24, b: 10, a: 255,
    });
    assert.equal(get(compFileId(frame, 'cc.Sprite'), '_isTrimmedMode'), false, 'Reward/Frame trim 必须关');
    // 未覆写的字段保持源 prefab：Num 右对齐 / 垂直居中 / 白字 / 描边开启，Rate 仍隐藏
    assert.equal(compOf(num, 'cc.Label')._horizontalAlign, 2);
    assert.equal(compOf(num, 'cc.Label')._verticalAlign, 1);
    assert.equal(compOf(num, 'cc.Label')._enableOutline, true);
    assert.equal(nodeByName('Rate')._active, false);
    assert.equal(get(rootId, '_active'), undefined, 'Reward 根保持源 prefab _active=true，不覆写');
});

test('D12 `@property` 逐条对（商店 4+7 / 捐献 8+7×2+2×2 / 砍价 13+2+4+2×2）', () => {
    const row = 'StoreListView/content/StoreRow';
    assertBinds(store, STORE_PAGE_TS, '', [
        ['header', 'TitleBg'],
        ['storeList', 'StoreListView'],
        ['silverLabel', 'SilverPill/SilverValue'],
        ['goldLabel', 'GoldPill/GoldValue'],
    ], '商店.');
    assertBinds(store, ROW_TS, row, [
        ['nameLabel', `${row}/Name`],
        ['countLabel', `${row}/Count/Text`],
        ['rewardItem', `${row}/Reward`],
        ['buyButton', `${row}/BuyBtn`],
        ['costLabel', `${row}/BuyBtn/LayoutRow/Label`],
        ['priceIcon', `${row}/BuyBtn/LayoutRow/PriceIcon`],
        ['redDot', `${row}/BuyBtn/RedDot`],
    ], '商店.');
    // 奖励格绑的是公共 RewardItem.prefab 嵌套实例的壳节点（跨边界引用内部组件会静默落 null，行脚本运行时 getComponent）
    const rewardShell = store.P(`${row}/Reward`)!.node;
    assert.equal((store.comp(row, cidOf(ROW_TS))!.rewardItem as { __id__: number }).__id__, store.all.indexOf(rewardShell),
        'LeagueStoreRow.rewardItem 必须指向嵌套 RewardItem 壳节点');
    for (const n of [`${row}/Count`, `${row}/BuyBtn/LayoutRow`]) {
        const layout = store.comp(n, 'cc.Layout');
        assert.ok(layout, `商店：${n} 缺 cc.Layout`);
        assert.equal(layout!._layoutType, 1, `${n} 应为横向布局（Layout.Type.HORIZONTAL = 1）`);
        assert.equal(layout!._resizeMode, 1, `${n} 应为 CONTAINER 自适应`);
    }
    assert.equal(store.comp(`${row}/Count`, 'cc.Layout')!._paddingLeft, 10, '限购胶囊左内边距 10');
    assert.equal(store.comp(`${row}/Count`, 'cc.Layout')!._paddingRight, 10, '限购胶囊右内边距 10');
    assert.equal(store.comp(`${row}/BuyBtn/LayoutRow`, 'cc.Layout')!._spacingX, 10, '价格图标与数字间距 10');
    assertBinds(store, VSCROLL_TS, 'StoreListView', [
        ['content', 'StoreListView/content'],
        ['itemNode', `${row}`],
    ], '商店.');

    const donateCoinSlot = 'RewardContainer/CardAllianceCoin/SlotFrame';
    const donateExpSlot = 'RewardContainer/CardAllianceContrib/SlotFrame';
    assertBinds(donate, DONATE_PAGE_TS, '', [
        ['header', 'TitleBg'],
        ['coinSlot', donateCoinSlot],
        ['coinName', 'RewardContainer/CardAllianceCoin/LblName'],
        ['expSlot', donateExpSlot],
        ['expName', 'RewardContainer/CardAllianceContrib/LblName'],
        ['countLabel', 'RemainInfoBar/LblRemain'],
        ['freeButton', 'BtnFreeAd'],
        ['buyButton', 'BtnDiamondDonate'],
    ], '捐献.');
    // 两颗操作按钮结构不同：免费=icon+文案（无 costIcon）；钻石=icon+文案（costIcon 绑 IconDiamond）
    assertBinds(donate, AD_BTN_TS, 'BtnFreeAd', [
        ['label', 'BtnFreeAd/LayoutRow/LblFree'],
        ['redDot', 'BtnFreeAd/RedDot'],
    ], '捐献.');
    assert.equal(donate.comp('BtnFreeAd', cidOf(AD_BTN_TS))!.costIcon ?? null, null, '免费按钮不绑 costIcon');
    assertBinds(donate, AD_BTN_TS, 'BtnDiamondDonate', [
        ['label', 'BtnDiamondDonate/LayoutRow/LblCost'],
        ['costIcon', 'BtnDiamondDonate/LayoutRow/IconDiamond'],
        ['redDot', 'BtnDiamondDonate/RedDot'],
    ], '捐献.');
    for (const n of ['BtnFreeAd/LayoutRow', 'BtnDiamondDonate/LayoutRow']) {
        const layout = donate.comp(n, 'cc.Layout');
        assert.ok(layout, `捐献：${n} 缺 cc.Layout`);
        assert.equal(layout!._layoutType, 1, `${n} 应为横向布局（Layout.Type.HORIZONTAL = 1）`);
        assert.equal(layout!._resizeMode, 1, `${n} 应为 CONTAINER 自适应`);
        assert.equal(layout!._spacingX, 8, `${n} spacingX 应为 8`);
    }
    const donatePage = donate.comp('', cidOf(DONATE_PAGE_TS))!;
    for (const [prop, path] of [['coinSlot', donateCoinSlot], ['expSlot', donateExpSlot]] as const) {
        const shell = donate.P(path)!.node;
        assert.equal(shell.__type__, 'cc.Node');
        assert.equal((donatePage[prop] as { __id__: number }).__id__, donate.all.indexOf(shell),
            `LeagueDonatePage.${prop} 必须指向嵌套 RewardItem 壳节点 ${path}`);
    }

    const dRow = 'DiscountListView/content/DiscountRow';
    assertBinds(discount, DISCOUNT_PAGE_TS, '', [
        ['discountList', 'DiscountListView'],
        ['rewardA', 'RewardA'],
        ['rewardB', 'RewardB'],
        ['priceIcon', 'PriceIcon'],
        ['priceLabel', 'LabPrice'],
        ['priceNowLabel', 'LabPriceNow'],
        ['userCountLabel', 'LabUserCount'],
        ['endTimeLabel', 'LabEndTime'],
        ['saleButton', 'BtnSale'],
        // ⚠️ 绑的是实例**根节点**（跨嵌套实例边界引用内部组件过不了序列化，会静默落成 null）
        ['saleRedDot', 'BtnSale/RedDot'],
        ['buyButton', 'BtnBuy'],
        ['buyButtonBg', 'BtnBuy/Bg'],
        ['strike', 'Strike'],
    ], '砍价.');
    assertBinds(discount, VSCROLL_TS, 'DiscountListView', [
        ['content', 'DiscountListView/content'],
        ['itemNode', dRow],
    ], '砍价.');
    assertBinds(discount, DISCOUNT_ROW_TS, dRow, [
        ['whoLabel', `${dRow}/Who`],
        ['actionLabel', `${dRow}/Action`],
        ['priceLabel', `${dRow}/Price`],
        ['icon', `${dRow}/Icon`],
    ], '砍价.');
    for (const n of ['RewardA', 'RewardB']) {
        assertBinds(discount, REWARD_SLOT_TS, n, [['icon', `${n}/Icon`], ['countLabel', `${n}/Count`]], '砍价.');
    }
    // `saleRedDot` 那条必须真的是**节点**引用（不是 null、也不是别的组件）
    const page = discount.comp('', cidOf(DISCOUNT_PAGE_TS))!;
    const redDotShell = discount.P('BtnSale/RedDot')!.node;
    assert.equal(redDotShell.__type__, 'cc.Node');
    assert.equal((page.saleRedDot as { __id__: number }).__id__, discount.all.indexOf(redDotShell),
        'saleRedDot 必须指向 BtnSale/RedDot 这个壳节点');
});

