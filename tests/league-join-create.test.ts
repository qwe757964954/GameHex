/**
 * 「联盟」P3（**加入联盟 `LeagueJoin` + 创建联盟 `LeagueCreate` + 容器页 `LeagueTab`**）的回归网。
 *
 * 与 `league-hall*.test.ts` / `league-apply-edit.test.ts` 同一套五段口径：
 *
 *   A. **文案口径**（`LeagueTexts`）—— 「加入联盟 / 创建联盟」两段新文案。
 *   B. **美术口径**（`LeagueArt`）—— 加入页背景三件套、两颗粒按钮、消耗按钮 / 衬底、勾选框两图、
 *      招牌输入框；以及 `TY_btn21` 进九宫格集合、`TY_btn20 / TY_btn23` **不进**。
 *   C. **数据口径**（`LeagueTable`）—— `isLeagueSearchId` / `sanitizeLeagueSearchInput` /
 *      `pickQuickJoinIdsFor`（① 搜索缓存支）/ `leagueCreateBannerIndices` / `isLeagueNameUsable` /
 *      `leagueCreateBannerIndexOf` / `leagueCreateCost` / `buildLeagueCostView`。
 *   D. **prefab 结构 + 几何**（`ui/League/LeagueTab.prefab`、`LeagueJoin.prefab`、`LeagueCreate.prefab`）
 *      —— 脚本 cid 反解、全 UI_2D、顶层序、**全部视觉框逐条对 FGUI 原 XML**、九宫格、
 *      虚拟列表装配（纵向 / 横向）、EditBox 接线。
 *   E. **页面逻辑 / 调用约定**（源码文本）—— 容器页的「按入盟态切页」、加入页的「只填空 label」、
 *      创建页的「消耗两态换色」「勾选框同步」。
 *
 * ## 口径真源
 *
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/主界面_联盟/加入联盟/组件_联盟_加入联盟.xml`、
 *     `…/加入联盟/组件_联盟_创建联盟.xml`、`…/组件/组件_联盟_查询.xml`、`…/组件/组件_联盟_联盟item.xml`、
 *     `…/组件/组件_联盟_旗帜.xml`、`…/组件/按钮_联盟_消耗按钮.xml`、
 *     `共用组件/组件/消耗展示/组件_公用_消耗_单个.xml`、`共用组件/组件/按钮/公用_按钮_勾选.xml`、
 *     `共用组件/组件/按钮/按钮_公共_通用.xml`、`共用组件/组件/弹窗/组件_公共弹窗_新.xml`
 *   - 老端：`client/assets/script/app/game/ctrl/main/league/play/TabLeagueJoin.ts`、
 *     `…/LayerLeagueCreat.ts`、`client/assets/script/lib/fgui/fairygui.js`
 *   - 本项目：`assets/script/app/league/**`、assetPath(`ui/League/*.prefab`)
 *
 * ## ⚠️ 四条**刻意与 FGUI 原稿不同**（理由见各页面类文件头与构建器注释）
 *
 *   ① 查询框 `maxLength` 落 **19**（联盟 id 是 `Long` ⇒ 十进制最多 19 位）；
 *      创建名 `maxLength` 落 **20**。FGUI 两处都是 `maxLength="0"`（不限），而 cocos 的
 *      `0` 会**原样**传给原生输入（构建产物里是 `maxLength<0?65535:e.maxLength`）⇒ 一个字符都打不进去。
 *   ② 「允许快速加入」的文案节点落成**根下的 `QuickJoinLabel`**（FGUI 是面板上的 `n10`，
 *      与勾选框同级；勾选组件自带的 `title` 是空的、`autoClearText`）⇒ 页面类里要按兄弟名取。
 *   ③ 加入页不落 FGUI 的 `n13` / `n14`（全面屏适配组件）与 `n18`（一块 debug 用的 `graph`）。
 *   ④ 创建页的 `BtnCreate` / `QuickJoinBox` **不挂 SCALE 按下态**（FGUI 只写了 `<Button/>`，
 *      没有 `downEffect`）；只有 `CloseBtn` 走 `按钮_公共_关闭`（有 `downEffect="scale"`）。
 *      2026-12-14 起 `CloseBtn` 的图统一成 `btn_close_red`（规范 §187）。
 *
 * ## ⚠️ 带 scale 的节点：「视觉左上角」≠ FGUI xy（P3 新收口）
 *
 * `GObject.prototype.handlePositionChanged`（fairygui.js:1697）：
 *     xv = _x;  yv = -_y;
 *     if (!_pivotAsAnchor) { xv += anchorX*_width;  yv -= (1-anchorY)*_height; }
 * `_pivotAsAnchor` 由 XML 的 `anchor="true"` 决定（**缺省 false**）⇒
 *     **视觉左上角 = ( _x + pivotX·(w − w·sx),  _y + pivotY·(h − h·sy) )**
 * - `旗帜` 组件 pivot=(0,0) ⇒ 修正为 0 ⇒ 「xy 即视觉左上角」成立（P2 的口径）；
 * - `组件_公用_消耗_单个` pivot=(0.5,0.5) + scale 0.9 ⇒ **要修正**（D14 就是这条的回归点）。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { LEAGUE_ART_ROOT } from '../assets/script/app/ArtPaths';
import { COMMON_SPRITE_TYPE } from '../assets/script/app/common/CommonArt';
import {
    LEAGUE_CREATE_ART,
    LEAGUE_HALL_ART,
    LEAGUE_JOIN_ART,
    LEAGUE_MAIN_ART,
    LEAGUE_POPUP_ART,
    leagueBannerArt,
    leagueBannerColorName,
    leagueCreateFlagArt,
    leagueSpriteType,
} from '../assets/script/app/league/LeagueArt';
import {
    buildLeagueCostView,
    isLeagueNameUsable,
    isLeagueSearchId,
    LEAGUE_CREATE_BANNER_COUNT,
    LEAGUE_CREATE_COST_CONFIG_KEY,
    LEAGUE_CREATE_COST_FALLBACK,
    LEAGUE_CREATE_COST_RES_ID,
    LEAGUE_QUICK_JOIN_LIMIT,
    leagueCreateBannerIndexOf,
    leagueCreateBannerIndices,
    leagueCreateCost,
    pickQuickJoinIdsFor,
    sanitizeLeagueSearchInput,
    type ILeagueUnionRow,
} from '../assets/script/app/league/LeagueTable';
import { LEAGUE_TEXTS } from '../assets/script/app/league/LeagueTexts';
import { assetPath } from './helpers/asset-paths';

// ============================================================
// A. 文案口径
// ============================================================

test('A1 加入页：两颗粒按钮的文案 = FGUI `Button title` 原稿；查询框 prompt 复用大厅常量', () => {
    assert.equal(LEAGUE_TEXTS.join.btnCreate, '创建联盟'); // btn_creat 的 title
    assert.equal(LEAGUE_TEXTS.join.btnQuick, '快速加入'); // btn_join 的 title
    // 查询框 `lab_input` 的 prompt="点击输入ID" —— 与大厅搜索框同一句，共用常量
    assert.equal(LEAGUE_TEXTS.hall.searchPrompt, '点击输入ID');
    // 列表空文案
    assert.equal(LEAGUE_TEXTS.join.noJoinable, '没有可加入的联盟');
});

test('A2 创建页：标题 / 名字占位 / 勾选文案 / 提交 / 消耗尾巴', () => {
    assert.equal(LEAGUE_TEXTS.create.title, '创建联盟'); // popBg 的 <Label title="创建联盟"/>
    assert.equal(LEAGUE_TEXTS.create.namePrompt, '点击输入联盟名称'); // lab_leagueName 的 prompt
    assert.equal(LEAGUE_TEXTS.create.quickJoin, '允许快速加入'); // n10 的 text
    assert.equal(LEAGUE_TEXTS.create.submit, '创建'); // 按钮_联盟_消耗按钮 / n4 的 text
    assert.equal(LEAGUE_TEXTS.cost.hasSuffix, '/'); // lab_has 的文本尾巴
    assert.equal(LEAGUE_TEXTS.create.title, LEAGUE_TEXTS.join.btnCreate, 'FGUI 两处同字（一处是按钮 title、一处是弹窗 Label）');
});

// ============================================================
// B. 美术口径
// ============================================================

test('B1 加入页新美术：`league_entry_*` 切片（旧 FGUI 三件套 lm_bg02 / lm_kj_pic08 / frame_Dikuang03 已清退）', () => {
    assert.equal(LEAGUE_JOIN_ART.bannerBg, 'league_entry_banner_bg');
    assert.equal(LEAGUE_JOIN_ART.titleBadge, 'league_entry_title_badge');
    assert.equal(LEAGUE_JOIN_ART.listFrame, 'league_entry_list_frame');
    assert.equal(LEAGUE_JOIN_ART.cardBase, 'league_entry_card_base');
    assert.equal(LEAGUE_JOIN_ART.emblemCount, LEAGUE_JOIN_ART.emblemArts.length);
    assert.equal('joinBg' in LEAGUE_POPUP_ART, false, '旧 joinBg 常量已移除');
    assert.equal('joinFrame' in LEAGUE_POPUP_ART, false, '旧 joinFrame 常量已移除');
    assert.equal('joinBoard' in LEAGUE_POPUP_ART, false, '旧 joinBoard 常量已移除');
});

test('B2 两颗粒按钮 + 消耗条 + 加入页输入框', () => {
    assert.equal(LEAGUE_POPUP_ART.btnCreate, 'TY_btn23');
    assert.equal(LEAGUE_POPUP_ART.btnQuickJoin, 'TY_btn20');
    assert.equal(LEAGUE_JOIN_ART.btnJoin, 'league_entry_btn_join');
    assert.deepEqual(LEAGUE_JOIN_ART.btnCreate, { root: 'image/common/ui/button', name: 'btn_cancel_blue' });
    assert.deepEqual(LEAGUE_JOIN_ART.btnQuickJoin, { root: 'image/common/ui/button', name: 'btn_primary_yellow' });
    assert.equal(LEAGUE_JOIN_ART.searchInput, 'league_entry_search_input');
    assert.equal(LEAGUE_JOIN_ART.btnSearch, 'league_entry_btn_search');
    assert.deepEqual([...LEAGUE_POPUP_ART.costBarTint], [0x66, 0x66, 0x66]); // FGUI color="#666666"
    assert.equal(LEAGUE_POPUP_ART.costBarAlpha, 102);                        // FGUI alpha="0.4"
});

test('B3 ⚠️ 九宫格集合：`TY_btn20 / TY_btn23` **不进**；加入页新切片全 SIMPLE', () => {
    assert.ok(!LEAGUE_HALL_ART.sliced.has(LEAGUE_POPUP_ART.btnCreate), 'TY_btn23 无 scale9grid ⇒ SIMPLE');
    assert.ok(!LEAGUE_HALL_ART.sliced.has(LEAGUE_POPUP_ART.btnQuickJoin), 'TY_btn20 无 scale9grid ⇒ SIMPLE');
    assert.equal(leagueSpriteType(LEAGUE_POPUP_ART.btnCreate), COMMON_SPRITE_TYPE.SIMPLE);
    assert.equal(leagueSpriteType(LEAGUE_POPUP_ART.btnQuickJoin), COMMON_SPRITE_TYPE.SIMPLE);
    for (const art of Object.values(LEAGUE_JOIN_ART).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? [...v] : []))) {
        if (!art.startsWith('league_entry_')) continue;
        assert.equal(leagueSpriteType(art), COMMON_SPRITE_TYPE.SIMPLE, `${art} 应为 SIMPLE`);
    }
});

test('B4 勾选框两图 + 加入页/弹窗在用图真的在磁盘上', () => {
    assert.equal(LEAGUE_POPUP_ART.checkBg, 'shaixuan_dikuang');
    assert.equal(LEAGUE_POPUP_ART.checkMark, 'sd_check');
    assert.equal(LEAGUE_POPUP_ART.checkMarkRoot, 'image/sevenDay', '勾是七日狂欢的公共图，不在 image/league');
    assert.equal(LEAGUE_POPUP_ART.popupArtRoot, 'image/common');
    assert.equal(LEAGUE_POPUP_ART.popupBoardRoot, 'image/common/ui/panel', '弹窗底板统一复用 common panel');
    assert.equal(LEAGUE_POPUP_ART.costIconRoot, 'icons/resource');
    const joinArts = Object.values(LEAGUE_JOIN_ART).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? [...v] : []));
    const joinDirs = (v: unknown): readonly (readonly [string, string])[] => {
        if (typeof v === 'string') return v.startsWith('league_entry_') ? [[assetPath('image/league'), v] as const] : [];
        if (v && typeof v === 'object' && 'root' in v && 'name' in v) {
            const o = v as { root: string; name: string };
            return [[assetPath(o.root), o.name] as const];
        }
        return [];
    };
    for (const [dir, name] of [
        ...Object.values(LEAGUE_JOIN_ART).flatMap(joinDirs),
        [assetPath('image/league'), LEAGUE_POPUP_ART.btnCreate],
        [assetPath('image/league'), LEAGUE_POPUP_ART.btnQuickJoin],
        [assetPath(`${LEAGUE_POPUP_ART.popupBoardRoot}`), LEAGUE_POPUP_ART.popupBoard],
        [assetPath('image/common'), LEAGUE_POPUP_ART.popupTitleBg],
        [assetPath('image/common'), LEAGUE_POPUP_ART.popupClose],
        [assetPath('image/league'), LEAGUE_POPUP_ART.checkBg],
        [assetPath(`${LEAGUE_POPUP_ART.sharedCheckRoot}`), LEAGUE_POPUP_ART.checkMark],
    ] as readonly (readonly [string, string])[]) {
        assert.ok(existsSync(`${dir}/${name}.png`) || existsSync(`${dir}/${name}.jpg`),
            `缺图：${dir}/${name}.png（或 .jpg）`);
    }
});

test('B5 消耗两态四色（2026-12-23 浅底深字：`CostBar/Need` 够用深棕、不足红）', () => {
    assert.deepEqual([...LEAGUE_POPUP_ART.costEnoughColor], [0x4d, 0x2a, 0x15]);
    assert.deepEqual([...LEAGUE_POPUP_ART.costEnoughStroke], [0x18, 0x16, 0x14]);
    assert.deepEqual([...LEAGUE_POPUP_ART.costShortColor], [0xea, 0x43, 0x32]);
    assert.deepEqual([...LEAGUE_POPUP_ART.costShortStroke], [0x16, 0x0e, 0x08]);
});

test('B6 旗帜八色：个数 = `组件_联盟_旗帜` 的 `颜色` controller 页数；默认第 0 页', () => {
    assert.equal(LEAGUE_MAIN_ART.bannerColorCount, 8);
    assert.equal(LEAGUE_MAIN_ART.bannerColorCount, LEAGUE_CREATE_BANNER_COUNT);
    assert.equal(LEAGUE_MAIN_ART.bannerDefaultColor, 0);
    const arts = new Set<string>();
    for (let i = 0; i < LEAGUE_MAIN_ART.bannerColorCount; i += 1) {
        const art = leagueBannerArt(i);
        assert.ok(art.startsWith('img_Qizhi_'), `第 ${i} 色应是 img_Qizhi_*，实得 ${art}`);
        arts.add(art);
        assert.ok(leagueBannerColorName(i).length > 0, `第 ${i} 色应有名字`);
    }
    assert.equal(arts.size, LEAGUE_MAIN_ART.bannerColorCount, '八色不能重复');
    // 越界夹取
    assert.equal(leagueBannerArt(-1), leagueBannerArt(0));
    assert.equal(leagueBannerArt(LEAGUE_MAIN_ART.bannerColorCount + 3), leagueBannerArt(LEAGUE_MAIN_ART.bannerColorCount - 1));
    assert.equal(LEAGUE_MAIN_ART.bannerFrame, 'img_Qizhi_02', '旗帜外框（选中态）');
    assert.equal(LEAGUE_MAIN_ART.bannerBase, 'icon_lm07', '旗帜底图');
});

test('B7 创建页新美术：8 面旗帜 + 选中框 / 角标 / 钻石 / 分割线 / 复选框，公共切图复用', () => {
    assert.equal(LEAGUE_CREATE_ART.flagCount, LEAGUE_CREATE_BANNER_COUNT);
    const flags = new Set<string>();
    for (let i = 0; i < LEAGUE_CREATE_ART.flagCount; i += 1) {
        const art = leagueCreateFlagArt(i);
        assert.ok(art.startsWith('league_create_flag_0'), `第 ${i} 面旗帜应是 league_create_flag_*，实得 ${art}`);
        flags.add(art);
        assert.ok(existsSync(`${assetPath(LEAGUE_ART_ROOT)}/${art}.png`), `缺旗帜图：${art}.png`);
    }
    assert.equal(flags.size, LEAGUE_CREATE_ART.flagCount, '8 面旗帜不能重复');
    assert.equal(leagueCreateFlagArt(-1), leagueCreateFlagArt(0), '越界夹取');
    assert.equal(leagueCreateFlagArt(99), leagueCreateFlagArt(LEAGUE_CREATE_ART.flagCount - 1));
    for (const entry of [
        LEAGUE_CREATE_ART.panel, LEAGUE_CREATE_ART.titlePlate, LEAGUE_CREATE_ART.contentBoard,
        LEAGUE_CREATE_ART.closeButton, LEAGUE_CREATE_ART.dividerDot, LEAGUE_CREATE_ART.flagFrame,
        LEAGUE_CREATE_ART.flagBadge, LEAGUE_CREATE_ART.nameInput, LEAGUE_CREATE_ART.checkboxChecked,
        LEAGUE_CREATE_ART.checkboxUnchecked, LEAGUE_CREATE_ART.costBar, LEAGUE_CREATE_ART.costIcon,
        LEAGUE_CREATE_ART.submitButton,
    ] as const) {
        assert.ok(existsSync(`${assetPath(entry.root)}/${entry.name}.png`), `缺图：${entry.root}/${entry.name}.png`);
    }
});

// ============================================================
// C. 数据口径
// ============================================================

test('C1 `isLeagueSearchId` 逐字照搬老端 `StringUtil.isPositiveInteger`（允许 "0" 与 "007"）', () => {
    assert.equal(isLeagueSearchId('2115228'), true);
    assert.equal(isLeagueSearchId('0'), true, '老端正则 ^[0-9]\\d*$ 允许单字 "0"');
    assert.equal(isLeagueSearchId('007'), true);
    assert.equal(isLeagueSearchId(''), false);
    assert.equal(isLeagueSearchId('12a'), false);
    assert.equal(isLeagueSearchId(' 12'), false);
    assert.equal(isLeagueSearchId('-1'), false);
});

test('C2 `sanitizeLeagueSearchInput`：不是纯数字串就清空（兜粘贴旁路，不是拒绝按键）', () => {
    assert.equal(sanitizeLeagueSearchInput('2115228'), '2115228');
    assert.equal(sanitizeLeagueSearchInput('12a3'), '');
    assert.equal(sanitizeLeagueSearchInput(''), '');
    // 空串传进去也不炸（页面里 `text ?? ''`）
    assert.equal(sanitizeLeagueSearchInput(undefined as unknown as string), '');
});

const union = (over: Partial<ILeagueUnionRow>): ILeagueUnionRow => ({
    id: '1', name: 'x', icon: 0, level: 1, count: 1, maxCount: 50, autoJoin: false, leader: '', leaderId: '',
    ...over,
} as ILeagueUnionRow);

test('C3 ⚠️ `pickQuickJoinIdsFor` 的 ① 支（搜索缓存）**不查 autoJoin、也不查满没满**', () => {
    const rows = [
        union({ id: '11', autoJoin: true, count: 1, maxCount: 50 }),
        union({ id: '12', autoJoin: false, count: 1, maxCount: 50 }),
        union({ id: '13', autoJoin: true, count: 50, maxCount: 50 }),
    ];
    // ② 支：全量里挑 autoJoin && 未满
    assert.deepEqual(pickQuickJoinIdsFor(rows, null), ['11']);
    // ① 支：搜索命中一个「没开快速加入 / 已满」的盟，也直接点名加入
    assert.deepEqual(pickQuickJoinIdsFor(rows, rows[1]!), ['12']);
    assert.deepEqual(pickQuickJoinIdsFor(rows, rows[2]!), ['13']);
    assert.equal(LEAGUE_QUICK_JOIN_LIMIT, 5, '老端最多点 5 条');
    // ② 支的截断
    const many = Array.from({ length: 8 }, (_, i) => union({ id: String(100 + i), autoJoin: true, count: 0, maxCount: 50 }));
    assert.equal(pickQuickJoinIdsFor(many, null).length, LEAGUE_QUICK_JOIN_LIMIT);
});

test('C4 旗帜列表数据源 = `[0..7]`（老端 `this.arr`）', () => {
    assert.deepEqual(leagueCreateBannerIndices(), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(leagueCreateBannerIndices(3), [0, 1, 2]);
    assert.deepEqual(leagueCreateBannerIndices(0), []);
    assert.deepEqual(leagueCreateBannerIndices(-5), []);
    assert.deepEqual(leagueCreateBannerIndices(2.7), [0, 1], '非整数截断');
});

test('C5 `isLeagueNameUsable`：空 / `***` 不可用；**不 trim**（老端也允许纯空格）', () => {
    assert.equal(isLeagueNameUsable('传奇'), true);
    assert.equal(isLeagueNameUsable(''), false);
    assert.equal(isLeagueNameUsable('***'), false, '老端把敏感词占位串当「没填」');
    assert.equal(isLeagueNameUsable(' '), true, '⚠️ 保真：老端不 trim，别顺手加');
});

test('C6 `leagueCreateBannerIndexOf`：越界夹到 [0,7]', () => {
    assert.equal(leagueCreateBannerIndexOf(0), 0);
    assert.equal(leagueCreateBannerIndexOf(7), 7);
    assert.equal(leagueCreateBannerIndexOf(-1), 0);
    assert.equal(leagueCreateBannerIndexOf(99), LEAGUE_CREATE_BANNER_COUNT - 1);
    assert.equal(leagueCreateBannerIndexOf(Number.NaN), 0);
});

test('C7 创建消耗数量：`gameConfig.unionCreateCost`，读不到用 100 兜底', () => {
    assert.equal(LEAGUE_CREATE_COST_CONFIG_KEY, 'unionCreateCost');
    assert.equal(LEAGUE_CREATE_COST_FALLBACK, 100);
    assert.equal(LEAGUE_CREATE_COST_RES_ID, 10, 'roleProperty.coin');
    assert.equal(leagueCreateCost([{ key: 'unionCreateCost', value: '100' }]), 100);
    assert.equal(leagueCreateCost([{ key: 'other', value: '5' }]), LEAGUE_CREATE_COST_FALLBACK);
    assert.equal(leagueCreateCost(null), LEAGUE_CREATE_COST_FALLBACK);
    assert.equal(leagueCreateCost([{ key: 'unionCreateCost', value: '0' }]), LEAGUE_CREATE_COST_FALLBACK,
        '0 / 负值都算读不到');
});

test('C8 `buildLeagueCostView`：`lab_has` 带 `/` 尾巴、`enough` 驱动两态、读数按已持有量', () => {
    const prop = { key: 'coin', name: '金币', icon: '图标_幻灵玉', unenoughTips: '金币不足' };
    const enough = buildLeagueCostView(prop, { text: '120', value: 120 }, 100);
    assert.equal(enough.hasText, '120/');
    assert.equal(enough.needText, '100');
    assert.equal(enough.enough, true);
    assert.equal(enough.iconRoot, LEAGUE_POPUP_ART.costIconRoot);
    assert.equal(enough.iconName, '图标_幻灵玉', 'FGUI 表里存的是组件名，不是路径');
    assert.equal(enough.unenoughTips, '金币不足');

    const short = buildLeagueCostView(prop, { text: '30', value: 30 }, 100);
    assert.equal(short.enough, false);
    assert.equal(short.hasText, '30/');

    // 边界：刚好够
    assert.equal(buildLeagueCostView(prop, { text: '100', value: 100 }, 100).enough, true);
    // 表缺行 ⇒ 不炸，图标名空（调用方降级不画图）
    const none = buildLeagueCostView(null, { text: '1', value: 1 }, 100);
    assert.equal(none.iconName, '');
    assert.equal(none.resId, 0);
    assert.equal(none.enough, false);
});

// ============================================================
// D. prefab 结构 + 几何
// ============================================================

const TAB_PREFAB = assetPath('ui/League/LeagueTab.prefab');
const JOIN_PREFAB = assetPath('ui/League/LeagueJoin.prefab');
const CREATE_PREFAB = assetPath('ui/League/LeagueCreate.prefab');
const TAB_PAGE_TS = 'assets/script/app/league/LeagueTabPage.ts';
const JOIN_PAGE_TS = 'assets/script/app/league/LeagueJoinPage.ts';
const JOIN_CONTROLLER_TS = 'assets/script/app/league/LeagueJoinController.ts';
const MAIN_COMPOSITION_TS = 'assets/script/app/bootstrap/main/MainPageComposition.ts';
const CREATE_PAGE_TS = 'assets/script/app/league/LeagueCreatePage.ts';
const CREATE_MODEL_TS = 'assets/script/app/league/LeagueCreateModel.ts';
const CREATE_CONTROLLER_TS = 'assets/script/app/league/LeagueCreateController.ts';
const CREATE_COMPOSITION_TS = 'assets/script/app/bootstrap/LeagueCreatePopupComposition.ts';
const UNION_ROW_TS = 'assets/script/app/league/LeagueUnionRow.ts';
const SCROLL_TS = 'assets/script/vscrollview/VScrollView.ts';
const UI_2D = 33554432;
/** 类名 != 文件名（`VScrollView` 的 `@ccclass('VirtualScrollView')`）⇒ 只能按压缩 cid 找。 */
const VSCROLL_CID = '544earF5qRLB4JTuTnSr11+';

type Entry = Record<string, unknown>;
const stripComments = (src: string): string =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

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

/** 载入一张 prefab 并反解「画布像素视觉框」（画布 720×1280，y 向下同 FGUI，根中心 (360,640)）。 */
function openPrefab(path: string) {
    const all = JSON.parse(readFileSync(path, 'utf8')) as Entry[];
    const at = (ref: unknown): Entry | null =>
        ref && typeof ref === 'object' && '__id__' in (ref as Entry) ? all[(ref as { __id__: number }).__id__]! : null;
    const nodes = all.filter((e) => e && e.__type__ === 'cc.Node');
    const root = nodes[0]!;
    const rootName = String(root._name);
    const byPath = new Map<string, {
        node: Entry; cx: number; cy: number; left: number; top: number; vw: number; vh: number; sx: number; sy: number;
    }>();
    const idxPath = new Map<number, string>();
    const walk = (node: Entry, p: string, pCx: number, pCy: number, pSx: number, pSy: number): void => {
        const pos = (node._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
        const sc = (node._lscale ?? { x: 1, y: 1 }) as { x: number; y: number };
        const comps = ((node._components ?? []) as unknown[]).map(at);
        const uit = comps.find((c) => c?.__type__ === 'cc.UITransform');
        const size = (uit?._contentSize ?? { width: 0, height: 0 }) as { width: number; height: number };
        const anchor = (uit?._anchorPoint ?? { x: 0.5, y: 0.5 }) as { x: number; y: number };
        const cx = pCx + pos.x * pSx;
        const cy = pCy - pos.y * pSy;
        const sx = pSx * (sc.x ?? 1);
        const sy = pSy * (sc.y ?? 1);
        const vw = size.width * sx;
        const vh = size.height * sy;
        byPath.set(p, { node, cx, cy, left: cx - anchor.x * vw, top: cy - (1 - anchor.y) * vh, vw, vh, sx, sy });
        idxPath.set(all.indexOf(node), p);
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (c) walk(c, `${p}/${c._name}`, cx, cy, sx, sy);
        }
    };
    walk(root, rootName, 360, 640, 1, 1);
    const P = (p: string): (typeof byPath extends Map<string, infer V> ? V : never) | undefined =>
        byPath.get(p === '' ? rootName : `${rootName}/${p}`);
    const comp = (p: string, type: string): Entry | null =>
        (((P(p)?.node._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === type) ?? null);
    const refPath = (ref: unknown): string | null => {
        if (!ref || typeof ref !== 'object' || !('__id__' in (ref as Entry))) return null;
        const t = at(ref);
        if (!t) return null;
        if (t.__type__ === 'cc.Node') return idxPath.get((ref as { __id__: number }).__id__) ?? null;
        const owner = at(t.node);
        return owner ? idxPath.get((t.node as { __id__: number }).__id__) ?? null : null;
    };
    const customCids = [...new Set(all.map((e) => e?.__type__).filter((t) => t && !String(t).startsWith('cc.')))] as string[];
    return { all, at, nodes, root, rootName, byPath, P, comp, refPath, customCids };
}

const near = (a: number, b: number, eps = 0.05): boolean => Math.abs(a - b) <= eps;
const lpos = (n: Entry): { x: number; y: number } => (n._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
const uuidOf = (sp: Entry | null | undefined): string | null =>
    sp ? ((sp._spriteFrame as { __uuid__?: string } | null)?.__uuid__ ?? null) : null;
const names = (ctx: ReturnType<typeof openPrefab>): string[] =>
    ((ctx.root._children ?? []) as unknown[]).map((c) => String(ctx.at(c)!._name));

const tab = openPrefab(TAB_PREFAB);
const join = openPrefab(JOIN_PREFAB);
const create = openPrefab(CREATE_PREFAB);

const U = {
    bg: 'fd6390c4-7c60-4404-a06a-3351873ce4ed@f9941',
    frame: '997e78ce-23a5-45c4-83ec-68b5770d18c9@f9941',
    board: 'f0544e68-71d4-4058-925a-5d0e73c74785@f9941',
    rowBg: 'dac21f1f-62e9-4f7c-98c9-8125b51c0f49@f9941',
    qizhi02: '82cd6fc7-5e51-4973-b8e2-48ec083d6d8f@f9941',
    qizhi06: '5753c0e9-3d98-4052-bf3f-abca2dda9683@f9941',
    lm07: 'c3707aad-313e-4a6a-a69e-366ba45fda45@f9941',
    pic07: '672a6233-305e-4ebf-bcb1-b3c0a2d150fb@f9941',
    input: '248a214e-5fb8-4dbd-bf45-9bd6ce46f606@f9941',
    search: 'a0457e48-5dc5-41d4-bc57-9d8dba425290@f9941',
    btn24: 'ab3d4c52-d694-4b26-8e55-daec483290f2@f9941',
    btn20: '55afd73b-2bfd-43fa-b91a-9e5b2a6b2751@f9941',
    btn21: '1ee1fc53-a798-4b98-b385-96985db1348f@f9941',
    popup: 'a295d231-ef9a-4bea-9818-0e0d85794ef0@f9941',
    // 2026-12-14 起关闭按钮统一成 `image/common/ui/close/btn_close_red.png`（规范 §187）
    close: '25830478-5b3e-489c-81ca-848e1d152794@f9941',
    jiao8: 'b456d791-97f9-40ae-ada5-05ca902ef521@f9941',
    checkBg: 'ee8f8335-770c-4447-b91a-9c3e2f08679a@f9941',
    checkMark: 'e10e3712-56a2-4747-a612-1fc84fdea360@f9941',
};

test('D1 三张 prefab（连 `.meta`）+ 三个新脚本（连 `.ts.meta`）都在磁盘上', () => {
    for (const p of [TAB_PREFAB, JOIN_PREFAB, CREATE_PREFAB]) {
        assert.ok(existsSync(p), `缺 prefab：${p}`);
        assert.ok(existsSync(`${p}.meta`), `缺 meta：${p}.meta`);
    }
    for (const ts of [TAB_PAGE_TS, JOIN_PAGE_TS, CREATE_PAGE_TS]) {
        assert.ok(existsSync(ts), `缺脚本：${ts}`);
        assert.ok(existsSync(`${ts}.meta`), `缺 .ts.meta：${ts}.meta（编辑器不会给未 refresh 的新 .ts 生成）`);
    }
});

test('D2 节点数：容器 1 / 加入页 33 / 创建页 29', () => {
    assert.equal(tab.rootName, 'LeagueTab');
    assert.equal(join.rootName, 'LeagueJoin');
    assert.equal(create.rootName, 'LeagueCreate');
    assert.equal(tab.nodes.length, 1, `容器页只有根，实得 ${tab.nodes.length}`);
    assert.equal(join.nodes.length, 33, '新版加入页节点数');
    assert.equal(create.nodes.length, 29, `创建页应为 29（28 + 根），实得 ${create.nodes.length}`);
});

test('D3 ⚠️ 所有节点 `_layer` 都是 UI_2D（落 DEFAULT 会让整棵子树不渲染且不报错）', () => {
    for (const [tag, ctx] of [['容器', tab], ['加入页', join], ['创建页', create]] as const) {
        const bad = [...new Set(ctx.nodes.map((n) => n._layer))].filter((l) => l !== UI_2D);
        assert.deepEqual(bad, [], `${tag} 有非 UI_2D 的层：${bad.join(',')}`);
    }
});

test('D4 顶层渲染序及虚拟列表行渲染层级', () => {
    assert.deepEqual(names(join), ['Bg', 'Frame', 'Board', 'TitleBadge', 'RecruitTicker', 'LeagueListView', 'Search', 'BtnCreate', 'BtnQuickJoin']);
    assert.deepEqual(names(create), ['PanelBg', 'TitleBg', 'Title', 'CloseBtn',
        'TitleDividerLeft', 'TitleDividerRight', 'SectionTitle', 'FlagBoard', 'BannerListView',
        'NameBg', 'Input', 'QuickJoinBox', 'QuickJoinLabel', 'CostBar', 'BtnCreate']);
    // ⚠️ 行内序照抄 `组件_联盟_联盟item` 的 `<displayList>`：
    //     `n6 底框 → lab_name → lab_lv → lab_topuser → lab_usercount → banner`。
    //     `n6 底框` 不是子节点 —— 它被折进 `LeagueRow` 节点**自身**的 `cc.Sprite`
    //     （节点自身渲染恒在子节点之下 ⇒ 正好占 displayList 的第 0 位），
    //     所以子节点序只剩「四段字 → banner」。
    assert.deepEqual(
        ((join.P('LeagueListView/content/LeagueRow')!.node._children ?? []) as unknown[]).map((c) => String(join.at(c)!._name)),
        ['Banner', 'Name', 'Level', 'Leader', 'Member', 'PowerRibbon', 'StatusFull', 'BtnJoin']);
    // 创建页旗帜行按 2026-12-23 效果图：选中框底 → 旗面 → 右上角标
    assert.deepEqual(
        ((create.P('BannerListView/content/BannerRow')!.node._children ?? []) as unknown[]).map((c) => String(create.at(c)!._name)),
        ['Frame', 'Flag', 'Badge']);
});

test('D5 ⚠️ 三个脚本 cid 都能从 `.ts.meta` 反解（含行模板 `LeagueUnionRow`、横向列表的 `VScrollView`）', () => {
    for (const [ctx, ts, tag] of [[tab, TAB_PAGE_TS, 'LeagueTabPage'],
        [join, JOIN_PAGE_TS, 'LeagueJoinPage'],
        [create, CREATE_PAGE_TS, 'LeagueCreatePage']] as const) {
        const cid = cidOf(ts);
        assert.ok(ctx.customCids.includes(cid), `${tag} 的 cid ${cid} 不在 prefab 里`);
        assert.ok(ctx.comp('', cid), `${tag} 没挂在根节点上`);
    }
    assert.ok(join.comp('LeagueListView/content/LeagueRow', cidOf(UNION_ROW_TS)), '行模板没挂 LeagueUnionRow');
    assert.equal(cidOf(SCROLL_TS), VSCROLL_CID, 'VirtualScrollView 的 cid 变了 ⇒ D6/D15 的硬编码要跟着改');
    assert.ok(join.comp('LeagueListView', VSCROLL_CID), '加入页列表没挂 VirtualScrollView');
    assert.ok(create.comp('BannerListView', VSCROLL_CID), '创建页列表没挂 VirtualScrollView');
});

test('D6 容器页：只挂脚本 + 两个 Prefab 引用（`leaguePage` / `joinPage`）', () => {
    const comp = tab.comp('', cidOf(TAB_PAGE_TS))!;
    assert.deepEqual([lpos(tab.root).x, lpos(tab.root).y], [0, 0]);
    assert.equal(comp.joinedPage && (comp.joinedPage as Entry).__uuid__, '7f116e19-1785-4c6e-9470-ff5ef357be79',
        'joinedPage 应指 ui/League/League.prefab');
    assert.equal(comp.joinPage && (comp.joinPage as Entry).__uuid__, '960d358e-b155-400a-b1d1-72c4b983f9c2',
        'joinPage 应指 ui/League/LeagueJoin.prefab');
    assert.deepEqual([lpos(tab.root).x, lpos(tab.root).y], [0, 0]);
});

test('D7 加入页尺寸与导航以上区域、顶部插画、搜索和列表匹配', () => {
    const table: Record<string, [number, number, number, number]> = {
        Bg: [0, 0, 720, 1128],
        Frame: [0, 0, 720, 352],
        Board: [15, 344, 690, 784],
        TitleBadge: [21, 31.5, 208, 85],
        LeagueListView: [88, 441, 544, 561],
        'LeagueListView/content': [88, 441, 544, 579],
        Search: [88, 365, 544, 46],
        BtnCreate: [157, 1018, 190, 88],
        BtnQuickJoin: [373, 1018, 190, 88],
    };
    for (const [path, [left, top, w, h]] of Object.entries(table)) {
        const r = join.P(path)!;
        assert.ok(near(r.left, left) && near(r.top, top) && near(r.vw, w) && near(r.vh, h), path);
    }
    assert.equal(join.comp('', 'cc.Widget')?._bottom, 152);
    const listAnchor = join.comp('LeagueListView', 'cc.UITransform')!._anchorPoint as { x: number; y: number };
    assert.deepEqual([listAnchor.x, listAnchor.y], [0.5, 1]);
    assert.equal(join.comp('LeagueListView', 'cc.Widget')?._bottom, 126);
});

test('D8 卡片宽高、徽章、动态字段及操作节点均在行范围内', () => {
    const rowPath = 'LeagueListView/content/LeagueRow';
    const row = join.P(rowPath)!;
    assert.equal(row.vw, 526);
    assert.equal(row.vh, 107);
    for (const name of ['Banner', 'Name', 'Level', 'Leader', 'Member', 'PowerRibbon', 'StatusFull', 'BtnJoin']) {
        const r = join.P(`${rowPath}/${name}`)!;
        assert.ok(r.left >= row.left && r.left + r.vw <= row.left + row.vw, name);
        assert.ok(r.top >= row.top && r.top + r.vh <= row.top + row.vh, name);
    }
    assert.ok(join.P(`${rowPath}/StatusFull`)!.node._active === false);
    assert.ok(join.P(`${rowPath}/BtnJoin`)!.node._active === true);
});

test('D9 联盟徽章和等级叠在卡片左侧，旧旗帜底图隐藏', () => {
    const path = 'LeagueListView/content/LeagueRow/Banner';
    const banner = join.P(path)!;
    assert.deepEqual([banner.sx, banner.sy, banner.vw, banner.vh], [1, 1, 87, 95]);
    assert.equal(join.P(`${path}/Frame`)!.node._active, false);
    assert.equal(join.P(`${path}/Base`)!.node._active, false);
    assert.equal(join.P(`${path}/ColorIcon`)!.node._active, true);
    const level = join.P('LeagueListView/content/LeagueRow/Level')!;
    assert.equal(level.cx, banner.cx);
    assert.ok(level.cy > banner.cy);
});

test('D10 ⚠️ 创建页几何：按 2026-12-23 效果图（720×1280，面板 658×936 居中偏下）', () => {
    const table: Record<string, [number, number, number, number]> = {
        PanelBg: [31, 206, 658, 936],                 // 公共九宫面板底框（common/ui/panel/bg）
        TitleBg: [150, 155, 420, 122],                // 公共标题木牌（common/ui/panel/title）
        Title: [210, 191, 300, 54],                   // 「创建联盟」
        CloseBtn: [632, 187, 64, 64],                 // 木牌右上角红色圆 X
        TitleDividerLeft: [112.5, 321, 172, 16],      // 「选择旗帜」左分割线（线 + 圆点）
        SectionTitle: [270, 307, 180, 42],            // 「选择旗帜」
        FlagBoard: [80, 368, 560, 358],               // 旗帜内凹容器
        BannerListView: [80, 368, 560, 358],          // 4 列 × 2 行网格视口
        'BannerListView/content': [80, 368, 560, 313],
        'BannerListView/content/BannerRow': [96, 390.5, 132, 152], // 第 0 格（autoCenter 22.5 后落位）
        NameBg: [82, 754, 556, 68],                   // 联盟名称输入框底
        Input: [100, 761, 520, 54],                   // EditBox 本体
        'Input/Placeholder': [102, 761, 518, 54],     // 框左上 + 2px
        'Input/Text': [102, 761, 518, 54],
        QuickJoinBox: [80, 840, 50, 50],              // 勾选热区
        'QuickJoinBox/Box': [82, 842, 46, 46],        // 未选底框
        'QuickJoinBox/Check': [82, 842, 46, 46],      // 选中绿勾
        QuickJoinLabel: [139, 845, 220, 40],          // 「允许快速加入」
        CostBar: [218, 922, 284, 46],                 // 消耗胶囊底条
        'CostBar/CostIcon': [308, 929, 38, 32],       // 紫色钻石
        'CostBar/Need': [357, 926, 110, 38],          // 「100」
        'CostBar/Has': [357, 926, 110, 38],           // 持有量（隐藏）
        BtnCreate: [216, 989, 288, 92],               // 金色「创建」按钮
        'BtnCreate/Submit': [240, 1007, 240, 56],     // 按钮文字
    };
    for (const [path, [left, top, w, h]] of Object.entries(table)) {
        const r = create.P(path);
        assert.ok(r, `缺节点：${path}`);
        assert.ok(near(r!.left, left) && near(r!.top, top) && near(r!.vw, w) && near(r!.vh, h),
            `${path} 视觉框应为 [${left},${top},${w},${h}]，实得 [${r!.left.toFixed(2)},${r!.top.toFixed(2)},${r!.vw.toFixed(2)},${r!.vh.toFixed(2)}]`);
    }
    // 根与弹窗内容：720×1280 全屏 + Widget 四边拉满（与 MailDetail 同口径）
    assert.equal(create.comp('', 'cc.Widget')?._alignFlags, 45);
    assert.equal(create.comp('BannerListView', 'cc.Mask')?._type, 0);
    // 右侧分割线靠 scaleX 镜像：中心放在文字右侧（x=+161），与左线（x=-161.5）对称
    const rightDiv = create.P('TitleDividerRight')!;
    assert.deepEqual([lpos(rightDiv.node).x, lpos(rightDiv.node).y], [161, 311]);
    assert.deepEqual([rightDiv.sx, rightDiv.sy], [-1, 1]);
    assert.equal(rightDiv.cx, 521);
    assert.ok(near(rightDiv.cy, 329, 0.5));
});

test('D11 消耗条：单值展示需要量（`CostBar/Need` 两态换色），持有量节点隐藏', () => {
    const bar = create.P('CostBar')!;
    const icon = create.P('CostBar/CostIcon')!;
    const need = create.P('CostBar/Need')!;
    assert.equal(need.node._active, true, 'Need 常显');
    assert.equal(create.P('CostBar/Has')!.node._active, false, 'Has 隐藏（效果图只显示 100）');
    assert.ok(icon.left >= bar.left && need.left + need.vw <= bar.left + bar.vw, '图标与数字都在胶囊内');
    assert.ok(near(icon.cy, need.cy, 0.5), '图标与数字垂直中心对齐');
    const anchor = (((need.node._components ?? []) as unknown[]).map(create.at).find((c) => c?.__type__ === 'cc.UITransform')!._anchorPoint) as { x: number; y: number };
    assert.deepEqual([anchor.x, anchor.y], [0, 0.5], '数字左对齐（anchor 0,0.5）');
});

test('D12 旗帜行三件套：金框 132×152、旗面 120×140、右上角标 38×38', () => {
    const B = 'BannerListView/content/BannerRow/';
    for (const [name, rect] of Object.entries({
        Frame: [96, 390.5, 132, 152],
        Flag: [102, 396.5, 120, 140],
        Badge: [188, 387.5, 38, 38],
    }) as Record<string, [number, number, number, number]>) {
        const r = create.P(`${B}${name}`)!;
        assert.ok(near(r.left, rect[0]) && near(r.top, rect[1]) && near(r.vw, rect[2]) && near(r.vh, rect[3]),
            `${B}${name} 应为 [${rect.join(',')}]，实得 [${r.left.toFixed(2)},${r.top.toFixed(2)},${r.vw.toFixed(2)},${r.vh.toFixed(2)}]`);
    }
    // 行模板本身无 Sprite（选中金框挂子节点 Frame，九宫格 28）
    assert.equal(create.comp(B.slice(0, -1), 'cc.Sprite'), null, '创建页行模板不带底框');
    assert.equal(create.P(`${B}Frame`)!.node._active, true, '第 0 面默认选中');
    assert.equal(create.P(`${B}Badge`)!.node._active, true, '第 0 面默认显示绿勾角标');
});

test('D13 Sprite 口径：贴图逐条对、`_sizeMode` 全 CUSTOM、`_type` 与九宫格集合一致', () => {
    const slicedJoin = new Set<string>();
    const metaUuid = (rel: string): string => `${JSON.parse(readFileSync(assetPath(`${rel}.png.meta`), 'utf8')).uuid}@f9941`;
    const artUuid = (name: string): string => metaUuid(`${LEAGUE_ART_ROOT}/${name}`);
    const expectJoin: Record<string, string> = {
        Frame: artUuid('league_entry_banner_bg'),
        Board: artUuid('league_entry_list_frame'),
        TitleBadge: artUuid('league_entry_title_badge'),
        RecruitTicker: artUuid('league_hall_chat_bg'),
        'LeagueListView/content/LeagueRow': artUuid('league_entry_card_base'),
        'LeagueListView/content/LeagueRow/Banner/ColorIcon': artUuid('league_entry_emblem_01_cactus'),
        'LeagueListView/content/LeagueRow/PowerRibbon': artUuid('league_entry_power_ribbon'),
        'LeagueListView/content/LeagueRow/BtnJoin': artUuid('league_entry_btn_join'),
        'Search/InputBg': artUuid('league_entry_search_input'),
        'Search/BtnSearch': artUuid('league_entry_btn_search'),
        BtnCreate: metaUuid('image/common/ui/button/btn_cancel_blue'),
        BtnQuickJoin: metaUuid('image/common/ui/button/btn_primary_yellow'),
    };
    for (const key of ['Board', 'BtnCreate', 'BtnQuickJoin']) slicedJoin.add(expectJoin[key]);
    const expectCreate: Record<string, string> = {
        PanelBg: metaUuid('image/common/ui/panel/bg'),
        TitleBg: metaUuid('image/common/ui/panel/title'),
        CloseBtn: U.close,
        TitleDividerLeft: artUuid('league_create_divider_dot'),
        TitleDividerRight: artUuid('league_create_divider_dot'),
        FlagBoard: metaUuid('image/mail/bg_list_content'),
        'BannerListView/content/BannerRow/Frame': artUuid('league_create_frame_flag_selected'),
        'BannerListView/content/BannerRow/Flag': artUuid('league_create_flag_01_star_blue'),
        'BannerListView/content/BannerRow/Badge': artUuid('league_create_badge_flag_selected'),
        NameBg: metaUuid('image/chat/bg_input_field'),
        'QuickJoinBox/Box': artUuid('league_create_checkbox_unchecked'),
        'QuickJoinBox/Check': artUuid('league_create_checkbox_checked'),
        CostBar: metaUuid('image/friend/bg_summary_bar'),
        'CostBar/CostIcon': artUuid('league_create_icon_diamond_purple'),
        BtnCreate: metaUuid('image/common/ui/button/btn_primary_yellow'),
    };
    const slicedCreate = new Set([
        expectCreate.PanelBg,
        expectCreate.FlagBoard,
        expectCreate['BannerListView/content/BannerRow/Frame'],
        expectCreate.NameBg,
        expectCreate.CostBar,
        expectCreate.BtnCreate,
    ]);
    for (const [ctx, tag, expect, sliced] of [
        [join, '加入页', expectJoin, slicedJoin],
        [create, '创建页', expectCreate, slicedCreate],
    ] as const) {
        for (const [path, uuid] of Object.entries(expect)) {
            assert.equal(uuidOf(ctx.comp(path, 'cc.Sprite')), uuid, `${tag} ${path} 的贴图不对`);
        }
        for (const [path, r] of ctx.byPath) {
            const sp = ((r.node._components ?? []) as unknown[]).map(ctx.at).find((c) => c?.__type__ === 'cc.Sprite');
            if (!sp || sp._spriteFrame == null || (ctx === join && !r.node._active)) continue;
            assert.equal(sp._sizeMode, 0, `${tag} ${path} 的 sizeMode 应为 CUSTOM(0)`);
            assert.equal(sp._isTrimmedMode, false, `${tag} ${path} 的 trim 应关（新切图不做裁边）`);
            assert.equal(sp._type === 1, sliced.has(uuidOf(sp)!), `${tag} ${path} 的九宫格口径与图不符（uuid=${uuidOf(sp)}）`);
        }
    }
    // 消耗图标：初始放紫色钻石切图，运行时按配置表换帧（CUSTOM）
    const costIcon = create.comp('CostBar/CostIcon', 'cc.Sprite')!;
    assert.equal(costIcon._sizeMode, 0);
    assert.equal(uuidOf(costIcon), expectCreate['CostBar/CostIcon']);
});

test('D14 Label 口径：数量 + 文案 / 字号 / 颜色 / 对齐 / 粗体 / 描边 逐项对效果图', () => {
    const countLabels = (ctx: ReturnType<typeof openPrefab>): number =>
        ctx.nodes.reduce((a, n) => a + ((n._components ?? []) as unknown[]).map(ctx.at).filter((c) => c?.__type__ === 'cc.Label').length, 0);
    assert.equal(countLabels(join), 11, '加入页新增战力、状态和招募条');
    assert.equal(countLabels(create), 8, '创建页 8 个 Label（标题 / 选择旗帜 / 占位 / 输入 / 快速加入 / 消耗两段 / 创建）');

    /** `[文字, 字号, rgb, hAlign, vAlign, bold, 描边(rgb,w) | null]` */
    type Style = [string, number, [number, number, number], number, number, boolean, [string, number] | null];
    const check = (ctx: ReturnType<typeof openPrefab>, tag: string, table: Record<string, Style>): void => {
        for (const [path, [text, fs, rgb, ha, va, bold, outline]] of Object.entries(table)) {
            const lb = ctx.comp(path, 'cc.Label');
            assert.ok(lb, `${tag} 缺 Label：${path}`);
            assert.equal(lb!._string, text, `${tag} ${path} 文案`);
            assert.equal(lb!._fontSize, fs, `${tag} ${path} 字号`);
            const c = lb!._color as { r: number; g: number; b: number };
            assert.deepEqual([c.r, c.g, c.b], rgb, `${tag} ${path} 颜色`);
            assert.equal(lb!._horizontalAlign, ha, `${tag} ${path} 水平对齐`);
            assert.equal(lb!._verticalAlign, va, `${tag} ${path} 垂直对齐`);
            assert.equal(lb!._isBold, bold, `${tag} ${path} 粗体`);
            assert.equal(lb!._enableOutline, outline !== null, `${tag} ${path} 描边开关`);
            if (outline) {
                const oc = lb!._outlineColor as { r: number; g: number; b: number };
                const want = [parseInt(outline[0].slice(1, 3), 16), parseInt(outline[0].slice(3, 5), 16), parseInt(outline[0].slice(5, 7), 16)];
                assert.deepEqual([oc.r, oc.g, oc.b], want, `${tag} ${path} 描边色`);
                assert.ok(near(lb!._outlineWidth as number, outline[1]), `${tag} ${path} 描边宽`);
            }
        }
    };
    check(join, '加入页', {
        'LeagueListView/content/LeagueRow/Name': ['', 25, [77, 42, 21], 0, 1, true, null],
        'LeagueListView/content/LeagueRow/Level': ['', 19, [255, 255, 255], 1, 1, true, null],
        'LeagueListView/content/LeagueRow/Leader': ['', 20, [77, 42, 21], 0, 1, true, null],
        'LeagueListView/content/LeagueRow/Member': ['', 22, [76, 120, 73], 2, 1, true, null],
        'LeagueListView/content/LeagueRow/PowerRibbon/PowerLabel': ['', 20, [255, 221, 88], 1, 1, true, ['#773515', 2]],
        'LeagueListView/content/LeagueRow/StatusFull': ['已满员', 23, [167, 49, 28], 1, 1, true, null],
        'Search/Input/Placeholder': ['点击输入联盟ID', 23, [157, 171, 183], 0, 1, true, null],
        'Search/Input/Text': ['', 23, [255, 255, 255], 0, 1, false, null],
    });
    check(create, '创建页', {
        Title: ['创建联盟', 40, [255, 250, 235], 1, 1, true, ['#5c2d0c', 2]],
        SectionTitle: ['选择旗帜', 31, [90, 62, 40], 1, 1, true, null],
        'Input/Placeholder': ['点击输入联盟名称', 30, [156, 134, 112], 1, 1, false, null],
        'Input/Text': ['', 30, [80, 48, 26], 1, 1, false, null],
        QuickJoinLabel: ['允许快速加入', 25, [77, 42, 21], 0, 1, true, null],
        'CostBar/Need': ['100', 30, [77, 42, 21], 0, 1, true, null],
        'CostBar/Has': ['100/', 26, [77, 42, 21], 0, 1, false, null],
        'BtnCreate/Submit': ['创建', 40, [255, 255, 255], 1, 1, true, ['#8a4b00', 3]],
    });
    // 按钮内文案一律 y = −1（`按钮_公共_通用` 的 `Top_Middle` 解算：中心恒为 h/2 + 1）
    for (const path of ['BtnCreate/Label', 'BtnQuickJoin/Label']) {
        assert.equal(join.P(path)!.node._active, false, `${path} 已由切图提供`);
    }
});

test('D15 ⚠️ 两张列表的装配：加入页纵向单列、创建页纵向 4 列网格（2 行 × 4 面）', () => {
    const jv = join.comp('LeagueListView', VSCROLL_CID)!;
    assert.equal(jv.useVirtualList, true);
    assert.equal(jv.itemCreationMode, 0, '0 = NODE（默认 1 = PREFAB 时拿不到 itemNode）');
    assert.equal(join.refPath(jv.content), 'LeagueJoin/LeagueListView/content');
    assert.equal(join.refPath(jv.itemNode), 'LeagueJoin/LeagueListView/content/LeagueRow');
    assert.equal(jv.direction, 0, '纵向');
    assert.ok(near(jv.spacing as number, 9), '新版卡片间距');
    assert.ok(near(jv.headerSpacing as number, 0), '首项贴内容面板顶部（不额外留 headerSpacing）');
    assert.equal(jv.captureTouch, true, '子按钮区域支持拖动列表');
    assert.ok(near(jv.gridCount as number, 1));
    assert.equal(jv.autoCenter, false, '引擎缺省 false ⇒ 不做视口居中（FGUI 的 align 只在内容 < 视口时生效）');
    assert.ok(join.comp('LeagueListView', 'cc.Mask'), 'FGUI overflow="scroll" ⇒ 必须有 Mask');

    const cv = create.comp('BannerListView', VSCROLL_CID)!;
    assert.equal(cv.useVirtualList, true);
    assert.equal(create.refPath(cv.content), 'LeagueCreate/BannerListView/content');
    assert.equal(create.refPath(cv.itemNode), 'LeagueCreate/BannerListView/content/BannerRow');
    assert.equal(cv.direction, 0, '纵向（2026-12-23 效果图 2 行 × 4 列）');
    assert.equal(cv.gridCount, 4, '每行 4 面旗帜');
    assert.ok(near(cv.spacing as number, 9), '行间距 9（两行 152 + 9 = 313）');
    assert.ok(near(cv.gridSpacing as number, 0), '列间距 0（4 × 132 = 528，格心间距 132）');
    assert.equal(cv.autoCenter, true, '内容 313 矮于视口 358 ⇒ 上下各留 22.5');
    assert.ok(create.comp('BannerListView', 'cc.Mask'));
    // 第 0 格烘在 prefab 里的位置 = 运行期 `_layoutSingleSlot` 会算出的值
    //   x = -528/2 + 66 = -198；y = -(76 + (358-313)/2) = -98.5
    assert.deepEqual([lpos(create.P('BannerListView/content/BannerRow')!.node).x,
        lpos(create.P('BannerListView/content/BannerRow')!.node).y], [-198, -98.5]);
});

test('D16 ⚠️ 两个 EditBox：盒尺寸/键盘/长度不同，但**两个 label 的锚点口径必须一致** = (0,1) + 框左上角', () => {
    // 加入页：276×39 宽扁盒 + restrict="[0-9]" ⇒ 数字键盘。
    // ⚠️⚠️ 两个 label **不能用 (0.5,0.5)**：`cc.EditBox._updateLabelPosition()` 摆的是
    //   「框左上角 + (2,0)」这个**绝对**位置，只有锚点 (0,1) 时它才等于「文字的左上角」。
    //   用 (0.5,0.5) 时真引擎实测：文字顶边贴住框顶边、文字中心落在框高的 **0.667** 处
    //   （应 0.5）⇒ 整体偏上 6.5 画布像素，视觉上像跑到框外（探针 1C.6 + 放大截图抓到的）。
    const jeb = join.comp('Search/Input', 'cc.EditBox')!;
    assert.equal(jeb._inputMode, 2, 'NUMERIC');
    assert.equal(jeb._maxLength, 19, '联盟 id 是 Long ⇒ 十进制最多 19 位（FGUI 的 0 打不进字）');
    assert.equal(join.refPath(jeb._placeholderLabel), 'LeagueJoin/Search/Input/Placeholder');
    assert.equal(join.refPath(jeb._textLabel), 'LeagueJoin/Search/Input/Text');
    for (const p of ['Search/Input/Placeholder', 'Search/Input/Text']) {
        const r = join.P(p)!;
        const anchor = (((r.node._components ?? []) as unknown[]).map(join.at).find((c) => c?.__type__ === 'cc.UITransform')!._anchorPoint) as { x: number; y: number };
        assert.deepEqual([anchor.x, anchor.y], [0, 1], `${p} 锚点必须是 (0,1)`);
        // 276×39 ⇒ 框左上角 = (−138, +19.5)；引擎 `_updateLabelPosition()` 实际摆的是
        // `offX + LEFT_PADDING(2)` ⇒ 编辑器存盘会把 label 归一到 (−136, 19.5)、宽度 276−2 = 274。
        // 断言的仍是「框左上角 + 引擎的 2px 内边距」，不是随手取的一个数。
        const LEFT_PADDING = 2;
        assert.deepEqual([lpos(r.node).x, lpos(r.node).y], [-217 + LEFT_PADDING, 21], `${p} lpos = 框左上角 + 2px`);
        const ut = ((r.node._components ?? []) as unknown[]).map(join.at).find((c) => c?.__type__ === 'cc.UITransform')!;
        assert.equal(ut._contentSize.width, 434 - LEFT_PADDING, `${p} 宽度 = 框宽 − 2px（引擎同款）`);
        // ⚠️ 本页是 NUMERIC（单行）⇒ 换行必须是关的；编辑器存盘按单行口径归一成 false。
        //   （创建页那条是 `_inputMode = ANY` 多行，才要 true —— 两页不要套同一判据）
        assert.equal(join.comp(p, 'cc.Label')!._enableWrapText, false, `${p} 单行 ⇒ 关换行`);
    }

    // 创建页：520×54 居中盒 + 名字最长 20 字（与上版同输入模式）；两 label 必须 (0,1) + 框左上角
    const ceb = create.comp('Input', 'cc.EditBox')!;
    assert.equal(ceb._inputMode, 0, 'ANY（与上版一致）');
    assert.equal(ceb._returnType, 0, 'DEFAULT');
    assert.equal(ceb._maxLength, 20, '名字最长 20 字（cocos 的 0 会原样传成原生 maxlength=0）');
    assert.equal(create.refPath(ceb._placeholderLabel), 'LeagueCreate/Input/Placeholder');
    assert.equal(create.refPath(ceb._textLabel), 'LeagueCreate/Input/Text');
    for (const p of ['Input/Placeholder', 'Input/Text']) {
        const r = create.P(p)!;
        const anchor = (((r.node._components ?? []) as unknown[]).map(create.at).find((c) => c?.__type__ === 'cc.UITransform')!._anchorPoint) as { x: number; y: number };
        assert.deepEqual([anchor.x, anchor.y], [0, 1],
            `${p} 必须 (0,1)：cc.EditBox 会把两个 label 强制重排到「框左上角」，用 (0.5,0.5) 文字会跑出框外且不报错`);
        assert.deepEqual([lpos(r.node).x, lpos(r.node).y], [-258, 27], `${p} lpos = 框左上角 + 2px`);
        assert.equal(create.comp(p, 'cc.Label')!._enableWrapText, false, `${p} 单行 ⇒ 关换行`);
    }
    // 两个 EditBox 的默认 label（`label`）都该被删干净
    for (const [ctx, tag] of [[join, '加入页'], [create, '创建页']] as const) {
        const stray = [...ctx.byPath.keys()].filter((p) => /\/label$/.test(p));
        assert.deepEqual(stray, [], `${tag} 残留了 cc.EditBox 自动生成的 label：${stray.join(',')}`);
    }
});

test('D17 @property 绑定：加入页 5 / 创建页 9 / 容器页 2（逐条对节点）', () => {
    const jc = join.comp('', cidOf(JOIN_PAGE_TS))!;
    for (const [prop, want] of [
        ['searchButton', 'LeagueJoin/Search/BtnSearch'],
        ['searchInput', 'LeagueJoin/Search/Input'],
        ['unionList', 'LeagueJoin/LeagueListView'],
        ['createButton', 'LeagueJoin/BtnCreate'],
        ['quickJoinButton', 'LeagueJoin/BtnQuickJoin'],
    ] as const) {
        assert.equal(join.refPath(jc[prop]), want, `${prop} 应绑到 ${want}`);
    }
    const cc = create.comp('', cidOf(CREATE_PAGE_TS))!;
    for (const [prop, want] of [
        ['header', 'LeagueCreate/TitleBg'],
        ['nameInput', 'LeagueCreate/Input'],
        ['bannerList', 'LeagueCreate/BannerListView'],
        ['quickJoinBox', 'LeagueCreate/QuickJoinBox'],
        ['quickJoinCheck', 'LeagueCreate/QuickJoinBox/Check'],
        ['costButton', 'LeagueCreate/BtnCreate'],
        ['costIcon', 'LeagueCreate/CostBar/CostIcon'],
        ['costHasLabel', 'LeagueCreate/CostBar/Has'],
        ['costNeedLabel', 'LeagueCreate/CostBar/Need'],
    ] as const) {
        assert.equal(create.refPath(cc[prop]), want, `${prop} 应绑到 ${want}`);
    }
    // 行模板 5 个属性
    const rc = join.comp('LeagueListView/content/LeagueRow', cidOf(UNION_ROW_TS))!;
    for (const [prop, want] of [
        ['nameLabel', 'LeagueJoin/LeagueListView/content/LeagueRow/Name'],
        ['levelLabel', 'LeagueJoin/LeagueListView/content/LeagueRow/Level'],
        ['leaderLabel', 'LeagueJoin/LeagueListView/content/LeagueRow/Leader'],
        ['memberLabel', 'LeagueJoin/LeagueListView/content/LeagueRow/Member'],
        ['emblem', 'LeagueJoin/LeagueListView/content/LeagueRow/Banner/ColorIcon'],
        ['powerLabel', 'LeagueJoin/LeagueListView/content/LeagueRow/PowerRibbon/PowerLabel'],
        ['fullLabel', 'LeagueJoin/LeagueListView/content/LeagueRow/StatusFull'],
        ['joinButton', 'LeagueJoin/LeagueListView/content/LeagueRow/BtnJoin'],
    ] as const) {
        assert.equal(join.refPath(rc[prop]), want, `行 ${prop} 应绑到 ${want}`);
    }
});

test('D18 ⚠️ prefab 里每个 `cc.Button` 都必须被某个 `@property` 覆盖（否则就是死按钮）', () => {
    const covered = (ctx: ReturnType<typeof openPrefab>, comps: Entry[]): Set<string> => {
        const out = new Set<string>();
        for (const comp of comps) for (const v of Object.values(comp)) {
            const rp = ctx.refPath(v);
            if (rp) out.add(rp);
        }
        return out;
    };
    const buttonsOf = (ctx: ReturnType<typeof openPrefab>): string[] =>
        [...ctx.byPath.entries()]
            .filter(([, r]) => ((r.node._components ?? []) as unknown[]).map(ctx.at).some((c) => c?.__type__ === 'cc.Button'))
            .map(([p]) => p);

    const jButtons = buttonsOf(join);
    assert.equal(jButtons.length, 4, '搜索、创建、快速加入及单行加入');
    const jCovered = covered(join, [join.comp('', cidOf(JOIN_PAGE_TS))!, join.comp('LeagueListView/content/LeagueRow', cidOf(UNION_ROW_TS))!]);
    for (const b of jButtons) assert.ok(jCovered.has(b), `加入页按钮 ${b} 没被任何 @property 引用（死按钮）`);

    const cButtons = buttonsOf(create);
    assert.equal(cButtons.length, 3, `创建页应 3 个 cc.Button（CloseBtn / BtnCreate / QuickJoinBox），实得 ${cButtons.length}`);
    const cCovered = covered(create, [create.comp('', cidOf(CREATE_PAGE_TS))!, create.comp('TitleBg', cidOf('assets/script/app/common/PanelHeader.ts'))!]);
    for (const b of cButtons) assert.ok(cCovered.has(b), `创建页按钮 ${b} 没被任何 @property 引用（死按钮）`);
});

test('D19 加入页按钮使用 NONE，创建页关闭 / 创建走 SCALE 按压、勾选框 NONE', () => {
    for (const path of ['BtnCreate', 'BtnQuickJoin', 'Search/BtnSearch', 'LeagueListView/content/LeagueRow/BtnJoin']) {
        const b = join.comp(path, 'cc.Button')!;
        assert.equal(b._transition, 0, path);
        assert.equal(b._target, null, path);
    }
    const close = create.comp('CloseBtn', 'cc.Button')!;
    assert.equal(close._transition, 3);
    assert.ok(near(close._zoomScale as number, 0.94));
    // 2026-12-23 新版创建页：金色主按钮与 MailDetail 的「领取」一致走 SCALE
    const createBtn = create.comp('BtnCreate', 'cc.Button')!;
    assert.equal(createBtn._transition, 3);
    assert.ok(near(createBtn._zoomScale as number, 0.94));
    assert.equal(createBtn._target, null);
    // 勾选框只切 active，不做按压缩放
    const check = create.comp('QuickJoinBox', 'cc.Button')!;
    assert.ok(check, '创建页 QuickJoinBox 应挂 cc.Button');
    assert.equal(check._transition, 0, 'QuickJoinBox 不该有 SCALE 按下态');
});

test('D20 ⚠️ 小零碎：勾选框默认已勾、默认选中第 0 面旗帜、隐藏项不占位', () => {
    // 默认勾选快速加入（Check 显示整张绿勾图）
    assert.equal(create.P('QuickJoinBox/Check')!.node._active, true, '勾选框默认已勾');
    // 无文字时隐藏（免得占位）
    assert.equal(join.P('Search/Input/Text')!.node._active, false);
    assert.equal(create.P('Input/Text')!.node._active, false);
    // 创建页消耗只显示单值 100：持有量 Has 隐藏
    assert.equal(create.P('CostBar/Has')!.node._active, false, '持有量不显示');
    // 第 0 面旗帜默认选中（金框 + 绿勾角标），其余由渲染同步
    assert.equal(create.P('BannerListView/content/BannerRow/Frame')!.node._active, true, '选中框默认显示');
    assert.equal(create.P('BannerListView/content/BannerRow/Badge')!.node._active, true, '角标默认显示');
    // 旧版 FGUI 节点不残留
    for (const oldName of ['PopupBg', 'TitleDeco', 'BtnCreate/Cost', 'BannerRow/Base', 'BannerRow/ColorIcon']) {
        assert.ok(!create.byPath.has(`LeagueCreate/${oldName}`), `不该残留旧节点 ${oldName}`);
    }
    const all = [...join.byPath.keys()].join(' ');
    for (const n of ['n13', 'n14', 'n18', '组件_通用_全面屏适配']) {
        assert.ok(!all.includes(n), `加入页不该落 ${n}`);
    }
});

// ============================================================
// E. 页面逻辑 / 调用约定（源码文本）
// ============================================================

test('E1 ⚠️ 容器页：按 `IsJoinedLeague` 实例化两页之一（`joinedPage` / `joinPage`）', () => {
    // ⚠️ 必须去注释再判：文件头的长注释里**故意**写了 `CacheMgr` / `GameCacheMgr`
    //    （解释「为什么不能挂监听」），直接判原文会误报。
    const src = stripComments(readFileSync(TAB_PAGE_TS, 'utf8'));
    assert.ok(src.includes('LeagueTabPage'), '类名');
    assert.ok(/@property\(\{\s*type:\s*Prefab\b/.test(src), '两个页面是 Prefab 引用');
    assert.ok(src.includes('joinedPage') && src.includes('joinPage'), '两个 @property 名');
    assert.ok(src.includes('instantiate'), '用 instantiate 造页');
    assert.ok(src.includes('setParent(this.node)') || src.includes('setParent('), '挂到自己下面');
    assert.ok(src.includes('Vec3.ZERO'), '摆到原点（页面自带绝对版面）');
    assert.ok(!/GameCacheMgr|CacheMgr\.\w+\.on\(/.test(src), '⚠️ CacheMgr 没有变更事件 ⇒ 只能靠写操作回敲，不能挂监听');
});

test('E2 ⚠️ 加入页：按钮文案「只填空的」（不覆盖 prefab 已写好的）', () => {
    const src = stripComments(readFileSync(JOIN_PAGE_TS, 'utf8'));
    assert.ok(src.includes('setLabelIfEmpty(this.createButton, LEAGUE_TEXTS.join.btnCreate)'));
    assert.ok(src.includes('setLabelIfEmpty(this.quickJoinButton, LEAGUE_TEXTS.join.btnQuick)'));
    assert.ok(/function setLabelIfEmpty\(/.test(src), 'helper 要在同一文件里定义');
    assert.ok(!/\.string\s*=\s*LEAGUE_TEXTS\.join\./.test(src), '别无条件覆盖（prefab 里已经有文案）');
});

test('E3 ⚠️ 加入页：查询框 placeholder + 输入过滤 + 快速加入走 `pickQuickJoinIdsFor`', () => {
    const src = stripComments(readFileSync(JOIN_PAGE_TS, 'utf8'));
    assert.ok(src.includes('placeholderLabel'), 'placeholder 走 EditBox 的 placeholderLabel');
    assert.ok(src.includes('LEAGUE_TEXTS.hall.searchPrompt'));
    assert.ok(src.includes('sanitizeLeagueSearchInput'), '粘贴旁路过滤');
    assert.ok(!src.includes('requestList') && !src.includes('joinOwner') && !src.includes('revision'),
        '加入页只派发意图，不再持有请求 / 容器回调 / 会话 revision');
    assert.ok(stripComments(readFileSync(JOIN_CONTROLLER_TS, 'utf8')).includes('pickQuickJoinIdsFor'),
        '⚠️ 不能只调 pickQuickJoinUnionIds（会漏掉「搜索缓存」那一支）');
});

test('E4 ⚠️ 加入页：刷新列表必须 defer 一帧（虚拟列表槽位还没建）', () => {
    const src = stripComments(readFileSync(JOIN_PAGE_TS, 'utf8'));
    const i = src.indexOf('.refreshList(');
    assert.ok(i > 0, '找不到 refreshList');
    const before = src.slice(0, i);
    assert.ok(/scheduleOnce|nextFrame|setTimeout|defer|setTimeoutFrame/i.test(before.slice(-1200)) ||
        /refreshList\s*\(\s*\)\s*\{[\s\S]{0,400}?scheduleOnce/.test(src),
        'refreshList 前要有让帧（本工程口径：defer 一帧，否则列表空白）');
    assert.ok(stripComments(readFileSync(JOIN_CONTROLLER_TS, 'utf8')).includes('kind: LeagueJoinOutput.Joined'),
        '加入成功后由控制器输出事件通知容器');
    assert.ok(stripComments(readFileSync(MAIN_COMPOSITION_TS, 'utf8')).includes('LeagueTabEvent.Joined'),
        '通知落到容器已有的 Joined 事件（由活动的联盟页消费）');
});

test('E5 ⚠️ 创建页：勾选框同步 + 名字守卫 + 消耗两态换色 + 成功后关窗回敲', () => {
    const src = stripComments(readFileSync(CREATE_PAGE_TS, 'utf8'));
    // 勾选框：读写都落到 quickJoinCheck.active（FGUI 用 gearDisplay 控制勾的显隐，不是换图）
    assert.ok(src.includes('quickJoinCheck'), '勾选框的显隐靠 quickJoinCheck');
    assert.ok(!/quickJoinCheck[\s\S]{0,40}spriteFrame/.test(src), '勾选框不是换帧，是 active 开关');
    // 名字守卫：MVC 迁移后视图只派发意图，纯规则的真源在 LeagueCreateModel
    assert.ok(!src.includes('isLeagueNameUsable'), '视图不该自己判名字守卫');
    assert.ok(stripComments(readFileSync(CREATE_MODEL_TS, 'utf8')).includes('isLeagueNameUsable'),
        '名字守卫（空 / `***` 都拒）必须落到 LeagueCreateModel');
    assert.ok(/emit\(LeagueCreateEvent\.Intent, \{ [^}]+\}\)/.test(src),
        '创建页只 emit 不带来源的意图');
    // 消耗两态：换色走 LeagueArt 的四色常量（2026-12-23 起单值展示，两态落在 `CostBar/Need`）
    assert.ok(/paintLabel\(\s*this\.costNeedLabel,\s*cost\.enough \? LEAGUE_POPUP_ART\.costEnoughColor : LEAGUE_POPUP_ART\.costShortColor/.test(src),
        '`CostBar/Need` 两态换色');
    assert.ok(src.includes('LEAGUE_POPUP_ART.costEnoughStroke') && src.includes('LEAGUE_POPUP_ART.costShortStroke'),
        '描边也要跟着换');
    assert.ok(src.includes('LEAGUE_POPUP_ART.costEnoughColor') && src.includes('this.costNeedLabel.string = cost.needText'),
        '需要量单值上屏');
    // 三个静态文案都从 LeagueTexts 取
    assert.ok(src.includes('LEAGUE_TEXTS.create.title') && src.includes('LEAGUE_TEXTS.create.submit') &&
        src.includes('LEAGUE_TEXTS.create.namePrompt') && src.includes('LEAGUE_TEXTS.create.quickJoin'));
    // ⚠️ 「允许快速加入」的节点是根下的兄弟（不是在 QuickJoinBox 里）
    assert.ok(src.includes('QUICK_JOIN_LABEL_NODE') && src.includes("'QuickJoinLabel'"),
        '要按兄弟名取 label（getComponentInChildren 在盒子里找不到）');
    // 建盟成功：不再让视图持有容器回调，改由 Controller 触发 LeagueTabEvent.Joined
    assert.ok(!src.includes('onCreated'), '视图不再穿透容器回调');
    assert.ok(stripComments(readFileSync(CREATE_CONTROLLER_TS, 'utf8')).includes('kind: LeagueCreateOutput.Joined'),
        '成功通知由 LeagueCreateController 输出事件收口');
    assert.ok(stripComments(readFileSync(CREATE_COMPOSITION_TS, 'utf8')).includes('LeagueTabEvent.Joined'),
        '成功通知必须落到容器已有的 Joined 事件（由活动的联盟页消费）');
    assert.ok(!stripComments(readFileSync(CREATE_CONTROLLER_TS, 'utf8')).includes('onCreated'),
        '控制器按来源处理意图');
});

test('E6 三个页面类里不出现死写文案（一律从 LeagueTexts 取）', () => {
    for (const [ts, literals] of [
        [JOIN_PAGE_TS, ['创建联盟', '快速加入', '点击输入ID']],
        [CREATE_PAGE_TS, ['创建联盟', '点击输入联盟名称', '允许快速加入', '创建']],
    ] as const) {
        const src = stripComments(readFileSync(ts, 'utf8'));
        for (const literal of literals) {
            assert.ok(!src.includes(`'${literal}'`), `${ts} 里不要写死文案「${literal}」`);
        }
    }
});

test('E7 ⚠️ 三个页面类都不直接读缓存做刷新判定（`GameCacheMgr` 没有变更事件）', () => {
    for (const ts of [TAB_PAGE_TS, JOIN_PAGE_TS, CREATE_PAGE_TS]) {
        const src = stripComments(readFileSync(ts, 'utf8'));
        assert.ok(!/\bGameCacheMgr\b/.test(src), `${ts} 不该直接用 GameCacheMgr`);
    }
});
