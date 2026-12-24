/**
 * 「联盟」P5（**联盟任务 `LeagueTask`**）的回归网。
 *
 * 2026-12-23 按 720×1280 效果图改版后，本文件守的是新一套口径（`ui/League/LeagueTask.prefab`、
 * `LeagueTaskBox.prefab` + 公共 `ui/common/RewardItem.prefab`）：
 *
 *   A. **文案口径**（`LeagueTexts`）—— 标题 / 两颗按钮 / 百分比模板 / 广告行模板 / 跳转缺省提示。
 *   B. **美术口径**（`LeagueArt`）—— `LEAGUE_TASK_ART` 图名别名（公共弹窗件 / 商店卡片 / 增量切片）、
 *      `leagueTaskSlotFramePath` 品质框覆写、`leagueTaskBoxArt(state, tier)` 三档宝箱双态、
 *      九宫格集合与 prefab `Sprite._type` 的对应。
 *   C. **数据口径**（`LeagueTable`）—— `parseTaskUnionRows` / `parseTaskUnionProgressRows` /
 *      `leagueTaskStateOf` / `buildLeagueTaskRowView(s)` / `leagueTaskProgress` /
 *      `leagueTaskBoxState` / `buildLeagueTaskBoxViews` / `hasLeagueTaskRedDot`，
 *      并对 `remoteRef/taskUnion.json` + `taskUnionProgress.json` 的**现网真行**做探针。
 *   D. **prefab 结构 + 几何**（`LeagueTask.prefab` + `LeagueTaskBox.prefab` + 公共 `RewardItem.prefab`）
 *      —— `D1`~`D12b`：脚本 cid（从 `.ts.meta` 反解，禁手抄）、全 UI_2D、渲染序、每张图的
 *      spriteFrame uuid（从 `.png.meta` 反查）+ 九宫格 `_type`、Label 字号/颜色/描边/粗体、
 *      虚拟列表装配、嵌套实例（3 个宝箱 / 1 颗红点 / 3 个 RewardItem）与根/子覆写、`@property` 逐条。
 *   E. **页面逻辑 / 调用约定**（源码文本）—— 「列表不发请求」、`nextPopupFrame` 时序、
 *      防连点、宝箱三支、浮框定位、顶部进度 472、行内满宽 194、X 前缀奖励数量、公共 RewardItemView。
 *
 * ## 效果图口径（720×1280，cocos 中心原点）
 *
 *   - PopupBg 656×997 at (0,−65)；TitleBg 444×124 at (0,430)（Title 44px 白字，描边 #4E2A12 宽 4）
 *   - MilestonePanel 568×142 at (0,282)：[MilestoneTrack, Badge, Box1, Box2, Box3]；
 *     Badge 76×76 at (−220,0)，CountLabel 34px 描边 #643B16 宽 3；Track 480×28 at (16,0)，Fill 1×16；
 *     Box1/2/3 at (−70,6)/(64,6)/(204,6) 86×86；Pill at (0,−53) 56×26，Value 20px
 *   - ListBg 564×661 at (−5,−138)；TaskListView 564×643 at (−8,176)（anchor 顶对齐），spacing 20
 *   - 行 524×148（中心在屏幕 x=352）：Title 26px #40210C 左对齐；Progress 202×28 at (143,48)，
 *     Fill 满宽 194 左内缩 4，Label 22px 白字描边 #5C3C20 宽 2；Reward(−196,−19)/Reward1(−91,−19)
 *     为公共 RewardItem 实例（内图标 78×78、数量 Xnn 24px 右对齐描边 #2C180A 宽 3）；
 *     BtnGet/BtnGo/DoneTag at (185,−27)，BtnAdv 80×56 at (75,−27)，按钮字 26px 描边 #7A3C0D 宽 3
 *   - ScrollBar 10×628 at (271,−138)，Thumb 10×326 at (0,−150)
 *   - AdNotice 360×38 at (0,−504)，AdLabel 22px #5A3618 模板「每日观看广告跳过剩余次数 {0}/{1}」
 *   - Reward 浮框 110×110 at (−70,393)，white_jiao8 染 (51,51,51,255)，默认隐藏
 *
 * ## ⚠️ 几条**刻意与直觉相反**的口径（回归点，别"顺手改对"）
 *
 *   ① **宝箱图名按 tier + 状态取**：`leagueTaskBoxArt(state, tier)`，tier 0/1/2 = 里程碑 3/5/8；
 *      未领取（含可领取）用 `tier*_closed`，只有已领取用 `tier*_open`。
 *   ② **`BtnGet` 的红点与它的可见性同源**：老端两者都由 `CanBeReward()` 决定 ⇒ 按钮一出现红点必然亮。
 *   ③ **`BtnGo` / `BtnAdv` 不建红点**；**`BtnAdv` 恒不可见**（`LEAGUE_AD_PLAYBACK_AVAILABLE = false`）。
 *   ④ **领宝箱的请求体只有 `subType`**（没有宝箱 id）：服务端自己推进。
 *   ⑤ **顶部进度条的分母是「有 VO 的任务数」**，不是 `taskUnion` 表行数。
 *   ⑥ **嵌套 RewardItem 实例的壳节点盘上没有 `_children`** ⇒ 内部节点只能在 `propertyOverrides` 里核对；
 *      且同一属性可能同时覆写根与子节点（`_lpos` 既有 Reward 根的 (−196,−19)，也有 Num 的 (44,−28)），
 *      必须按 `targetInfo.localID[0] === info.fileId` 只取根覆写。
 *   ⑦ **行内与浮框物品格统一走公共 `RewardItemView`**：行内两格 + 浮框一格都是 `RewardItem.prefab`
 *      的嵌套实例，数量前缀 `X`；品质框覆写复用商店 `alliance_shop_slot_frame_*`（1/3/4/5 档）。
 *   ⑧ **关闭钮在木牌右上角**（305,421，64×64）：`tests/close-button-placement.test.ts` 的
 *      `KEEP_POSITION` 例外，效果图如此。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { COMMON_SPRITE_TYPE } from '../assets/script/app/common/CommonArt';
import {
    LEAGUE_STORE_ART,
    LEAGUE_TASK_ART,
    leagueTaskBoxArt,
    leagueTaskSlotFramePath,
} from '../assets/script/app/league/LeagueArt';
import {
    buildLeagueTaskBoxViews,
    buildLeagueTaskRowView,
    buildLeagueTaskRowViews,
    hasLeagueTaskRedDot,
    LEAGUE_ENTRANCES,
    LEAGUE_ENTRANCE_RED_DOT_SOURCE,
    LeagueUnionTaskType,
    LEAGUE_TASK_PROGRESS_TABLE,
    LEAGUE_TASK_UNION_TABLE,
    LeagueTaskBoxState,
    leagueTaskBoxState,
    leagueTaskProgress,
    leagueTaskStateOf,
    parseTaskUnionProgressRows,
    parseTaskUnionRows,
    type ILeagueTaskCmd,
    type ILeagueTaskProgressRow,
    type ILeagueTaskUnionRow,
} from '../assets/script/app/league/LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from '../assets/script/app/league/LeagueTexts';
import { assetPath } from './helpers/asset-paths';

// ============================================================
// 路径
// ============================================================

const TASK_PREFAB = assetPath('ui/League/LeagueTask.prefab');
const BOX_PREFAB = assetPath('ui/League/LeagueTaskBox.prefab');
const RED_DOT_PREFAB = assetPath('ui/common/RedDot.prefab');

const PAGE_TS = 'assets/script/app/league/LeagueTaskPage.ts';
const ROW_TS = 'assets/script/app/league/LeagueTaskRow.ts';
const BOX_TS = 'assets/script/app/league/LeagueTaskBox.ts';
const SLOT_TS = 'assets/script/app/league/LeagueRewardSlot.ts';
const REPO_TS = 'assets/script/app/league/LeagueRepository.ts';
const LEAGUE_PAGE_TS = 'assets/script/app/league/LeaguePage.ts';
const VSCROLL_TS = 'assets/script/vscrollview/VScrollView.ts';

const TASK_UNION_JSON = 'assets/remoteRef/taskUnion.json';
const TASK_PROGRESS_JSON = 'assets/remoteRef/taskUnionProgress.json';

const UI_2D = 33554432;

// ============================================================
// A. 文案
// ============================================================

test('A1 面板文案：标题 / 两颗按钮 / 百分比模板 / 跳转缺省提示', () => {
    assert.equal(LEAGUE_TEXTS.task.title, '联盟任务');
    assert.equal(LEAGUE_TEXTS.task.btnGet, '领取');
    assert.equal(LEAGUE_TEXTS.task.btnGo, '前往');
    // 行内百分比的模板（老端 `Math.floor(now / max * 100) + "%"`）
    assert.equal(LEAGUE_TEXTS.task.percentTemplate, '{0}%');
});

test('A2 广告行模板：效果图「剩余次数 1/1」数字前带空格，与 prefab 静态串同口径', () => {
    assert.equal(LEAGUE_TEXTS.task.adTextTemplate, '每日观看广告跳过剩余次数 {0}/{1}');
    assert.equal(fillLeagueText(LEAGUE_TEXTS.task.adTextTemplate, 1, 1), '每日观看广告跳过剩余次数 1/1');
    // prefab 的 `AdNotice/AdLabel` 静态串与模板同形（见 D9），运行时由 `applyAdLabel` 用 `fillLeagueText` 覆盖。
    assert.ok(LEAGUE_TEXTS.task.adTextTemplate.startsWith('每日观看广告跳过剩余次数 '), '数字前应留一个半角空格（对齐效果图）');
});

test('A3 广告能力闸：仅调试构建启用 Mock 播放，发布构建显式关闭且不发奖', () => {
    const ad = readFileSync('assets/script/app/league/LeagueAd.ts', 'utf8');
    assert.ok(ad.includes("import { DEBUG } from 'cc/env';"), '能力闸要读构建环境 DEBUG');
    assert.ok(/LEAGUE_AD_MOCK_ENABLED = DEBUG === true/.test(ad), '只有调试构建允许 Mock 广告');
    assert.ok(/if \(!LEAGUE_AD_MOCK_ENABLED\) return false;/.test(ad), '发布构建不得放行 Mock 播放');
    assert.equal('adPlaybackAvailable' in LEAGUE_TEXTS, false, '广告能力不能写死在文案表里');
});

// ============================================================
// B. 美术
// ============================================================

test('B1 图名别名：公共弹窗件复用 common / mail / chat / league，奖励品质框与商店同源', () => {
    // 弹窗骨架：公共底板 / 木牌 / 红 X / 内凹列底（与商店 / 砍价同一套）
    assert.equal(LEAGUE_TASK_ART.popupFrame, 'bg');
    assert.equal(LEAGUE_TASK_ART.titleWood, 'title');
    assert.equal(LEAGUE_TASK_ART.closeRed, 'common/ui/close/btn_close_red');
    assert.equal(LEAGUE_TASK_ART.innerRecessed, 'bg_list_content');
    // 行卡 / 滚动条 / 黄色主按钮与商店共用
    assert.equal(LEAGUE_TASK_ART.itemCard, LEAGUE_STORE_ART.itemCard);
    assert.equal(LEAGUE_TASK_ART.itemCard, 'alliance_shop_item_card_bg');
    assert.equal(LEAGUE_TASK_ART.scrollTrack, LEAGUE_STORE_ART.scrollTrack);
    assert.equal(LEAGUE_TASK_ART.scrollThumb, LEAGUE_STORE_ART.scrollThumb);
    assert.equal(LEAGUE_TASK_ART.actionButton, LEAGUE_STORE_ART.buyButton);
    assert.equal(LEAGUE_TASK_ART.actionButton, 'common/ui/button/btn_primary_yellow');
    // 奖励格品质框：直接引用商店表（不另建平行表）
    assert.equal(LEAGUE_TASK_ART.slotFrames, LEAGUE_STORE_ART.slotFrames);
    // 已领取标与宝箱对勾仍是公共件
    assert.equal(LEAGUE_TASK_ART.doneTag, 'common/act_taken_stamp');
    assert.equal(LEAGUE_TASK_ART.checkMark, 'tag_gou');
    // 增量切片：里程碑面板三件 + 行内进度两件 + 绿广告钮两图标 + 页脚胶囊 + 三级宝箱
    assert.equal(LEAGUE_TASK_ART.milestonePanel, 'alliance_task_progress_panel_bg');
    assert.equal(LEAGUE_TASK_ART.progressBadge, 'alliance_task_progress_badge_circle');
    assert.equal(LEAGUE_TASK_ART.milestoneTrack, 'alliance_task_milestone_bar_track');
    assert.equal(LEAGUE_TASK_ART.milestoneFill, 'alliance_task_milestone_bar_fill');
    assert.equal(LEAGUE_TASK_ART.milestonePill, 'alliance_task_milestone_num_pill_bg');
    assert.equal(LEAGUE_TASK_ART.progressTrack, 'alliance_task_progress_track');
    assert.equal(LEAGUE_TASK_ART.progressFill, 'alliance_task_progress_fill');
    assert.equal(LEAGUE_TASK_ART.adButton, 'alliance_task_btn_green_ad');
    assert.equal(LEAGUE_TASK_ART.adIconWhite, 'alliance_task_icon_video_white');
    assert.equal(LEAGUE_TASK_ART.adIconBrown, 'alliance_task_icon_video_brown');
    assert.equal(LEAGUE_TASK_ART.footerPill, 'alliance_task_footer_notice_pill_bg');
    assert.equal(LEAGUE_TASK_ART.chestTiers.length, 3);
    assert.deepEqual(LEAGUE_TASK_ART.chestTiers[0], {
        closed: 'alliance_task_chest_tier1_closed', open: 'alliance_task_chest_tier1_open',
    });
    assert.deepEqual(LEAGUE_TASK_ART.chestTiers[2], {
        closed: 'alliance_task_chest_tier3_closed', open: 'alliance_task_chest_tier3_open',
    });
});

test('B2 奖励品质框覆写：1 浅紫蓝 / 3 蓝 / 4 紫 / 5 金，其余回退公共品质框', () => {
    assert.equal(leagueTaskSlotFramePath(1), 'image/league/alliance_shop_slot_frame_lavender');
    assert.equal(leagueTaskSlotFramePath(3), 'image/league/alliance_shop_slot_frame_blue');
    assert.equal(leagueTaskSlotFramePath(4), 'image/league/alliance_shop_slot_frame_purple');
    assert.equal(leagueTaskSlotFramePath(5), 'image/league/alliance_shop_slot_frame_gold');
    // 品质档先归一到 1..N（0/NaN 落 1 档）；2 / 6 没有增量框 ⇒ undefined（RewardItemView 回退公共 common_img_pzk_*）
    assert.equal(leagueTaskSlotFramePath(0), 'image/league/alliance_shop_slot_frame_lavender');
    for (const q of [2, 6]) {
        assert.equal(leagueTaskSlotFramePath(q), undefined, `品质 ${q} 应回退公共品质框`);
    }
});

test('B3 分级宝箱：tier 0/1/2 对应里程碑 3/5/8；未领（含可领）用 closed、已领取用 open', () => {
    for (let tier = 0; tier < 3; tier += 1) {
        assert.equal(leagueTaskBoxArt(LeagueTaskBoxState.Locked, tier), `alliance_task_chest_tier${tier + 1}_closed`);
        assert.equal(leagueTaskBoxArt(LeagueTaskBoxState.CanReward, tier), `alliance_task_chest_tier${tier + 1}_closed`);
        assert.equal(leagueTaskBoxArt(LeagueTaskBoxState.Rewarded, tier), `alliance_task_chest_tier${tier + 1}_open`);
    }
    // 缺省 tier=0、越界钳制、未知状态按未领取
    assert.equal(leagueTaskBoxArt(LeagueTaskBoxState.Locked), 'alliance_task_chest_tier1_closed');
    assert.equal(leagueTaskBoxArt(LeagueTaskBoxState.Rewarded, 99), 'alliance_task_chest_tier3_open');
    assert.equal(leagueTaskBoxArt(LeagueTaskBoxState.Rewarded, -5), 'alliance_task_chest_tier1_open');
    assert.equal(leagueTaskBoxArt('nope' as never, 1), 'alliance_task_chest_tier2_closed');
});

test('B4 九宫格集合：LEAGUE_TASK_ART.sliced 与 prefab 的 Sprite._type 一一对应', () => {
    // 进集合 ⇒ 横向拉伸的底板 / 轨道 / 按钮 / 滚动条必须是 SLICED(1)
    for (const art of [
        LEAGUE_TASK_ART.popupFrame, LEAGUE_TASK_ART.innerRecessed, LEAGUE_TASK_ART.itemCard,
        LEAGUE_TASK_ART.scrollTrack, LEAGUE_TASK_ART.scrollThumb, LEAGUE_TASK_ART.milestonePanel,
        LEAGUE_TASK_ART.milestoneTrack, LEAGUE_TASK_ART.milestoneFill, LEAGUE_TASK_ART.milestonePill,
        LEAGUE_TASK_ART.progressTrack, LEAGUE_TASK_ART.progressFill, LEAGUE_TASK_ART.adButton,
        LEAGUE_TASK_ART.footerPill, LEAGUE_TASK_ART.actionButton,
    ]) {
        assert.ok(LEAGUE_TASK_ART.sliced.has(art), `${art} 应在 LEAGUE_TASK_ART.sliced 里`);
    }
    // 不进集合 ⇒ SIMPLE(0)：定尺寸图标 / 宝箱 / 对勾 / 已领取标；木牌 / 红 X / 圆徽章也按原生比例
    for (const art of [
        LEAGUE_TASK_ART.progressBadge, LEAGUE_TASK_ART.adIconWhite, LEAGUE_TASK_ART.adIconBrown,
        LEAGUE_TASK_ART.doneTag, LEAGUE_TASK_ART.checkMark,
        ...LEAGUE_TASK_ART.chestTiers.flatMap((t) => [t.closed, t.open]),
        LEAGUE_TASK_ART.titleWood, LEAGUE_TASK_ART.closeRed,
    ]) {
        assert.ok(!LEAGUE_TASK_ART.sliced.has(art), `${art} 不该在九宫格集合里`);
    }
});

// ============================================================
// C. 数据口径
// ============================================================

/** 一行 `taskUnion` 的构造器（只写关心的字段，其余给默认值）。 */
const unionRow = (
    resId: number,
    name: string,
    targetCount: number,
    rewardResIds: readonly number[] = [13, 11],
    goto = 1,
): ILeagueTaskUnionRow => ({
    resId,
    subType: LeagueUnionTaskType.leagueTask,
    targetType: 0,
    targetCount,
    reward: rewardResIds.map((id) => ({ resId: id, number: 10 })),
    name,
    goto,
});

const cmd = (resId: number, count: number, rewardState: number): ILeagueTaskCmd => ({ resId, count, rewardState });

test('C1 表名常量（老端 `Ref.RefMgrtaskUnion` / `Ref.RefMgrtaskUnionProgress`）', () => {
    assert.equal(LEAGUE_TASK_UNION_TABLE, 'taskUnion');
    assert.equal(LEAGUE_TASK_PROGRESS_TABLE, 'taskUnionProgress');
    // 三档 `EnumUnionTaskType` 都要留着（表里多档混排，过滤时漏一个会串模块）
    assert.deepEqual({ ...LeagueUnionTaskType }, { leagueTask: 1, leagueDamage: 2, leagueRoleDamage: 3 });
});

test('C2 parseTaskUnionRows：只留 `subType == LeagueTask`，`param.count` → `targetCount`，脏行丢弃', () => {
    const raw = {
        k: ['resId', 'subType', 'targetType', 'param', 'reward', 'name', 'goto'],
        v: [
            [501001, 1, 3, { count: 1 }, [{ number: 10, resId: 13 }], '合成{count}次宝石', 1],
            [502001, 2, 3, { count: 5 }, [{ number: 1, resId: 11 }], '联盟伤害', 0], // 别档 ⇒ 丢
            [503001, 3, 3, { count: 5 }, [], '个人伤害', 0], // 别档 ⇒ 丢
            ['bad', 1, 0, { count: 1 }, [], '脏行', 0], // resId 解析不出 ⇒ 丢
            [501002, 1, 30, { count: 2 }, [{ number: 50, resId: 11 }], '开启高级宝箱{count}次', 8],
        ],
    };
    const rows = parseTaskUnionRows(raw);
    assert.deepEqual(rows.map((r) => r.resId), [501001, 501002]);
    assert.equal(rows[0].targetCount, 1);
    assert.equal(rows[1].targetCount, 2);
    assert.equal(rows[0].goto, 1);
    assert.equal(rows[1].goto, 8);
    assert.equal(rows[1].name, '开启高级宝箱{count}次');
    assert.deepEqual(rows[1].reward, [{ resId: 11, number: 50 }]);
    // `param` 缺 / `goto` 缺 ⇒ 兜底 0（不抛）
    const loose = parseTaskUnionRows({
        k: ['resId', 'subType', 'targetType', 'param', 'reward', 'name', 'goto'],
        v: [[501003, 1, 0, null, null, null, 'x']],
    });
    assert.equal(loose.length, 1);
    assert.equal(loose[0].targetCount, 0);
    assert.equal(loose[0].goto, 0);
    assert.equal(loose[0].name, '');
    assert.deepEqual(loose[0].reward, []);
    // 非对象输入不炸
    assert.deepEqual(parseTaskUnionRows(null), []);
    assert.deepEqual(parseTaskUnionRows(undefined), []);
});

test('C3 parseTaskUnionProgressRows：按 `id` 升序（宝箱顺序 = id 序）', () => {
    const rows = parseTaskUnionProgressRows({
        k: ['id', 'count', 'rewards'],
        v: [[3, 8, [{ number: 300, resId: 11 }]], [1, 3, [{ number: 100, resId: 11 }]], [2, 5, []]],
    });
    assert.deepEqual(rows.map((r) => r.id), [1, 2, 3]);
    assert.deepEqual(rows.map((r) => r.count), [3, 5, 8]);
    assert.deepEqual(rows[0].rewards, [{ resId: 11, number: 100 }]);
    assert.deepEqual(rows[1].rewards, []);
});

test('C4 leagueTaskStateOf：`CmdCommonState` 0/1/2 → undone/canReward/rewarded，未知按 undone', () => {
    assert.equal(leagueTaskStateOf(0), 'undone');
    assert.equal(leagueTaskStateOf(1), 'canReward'); // ⚠️ FINISH 的语义是「可领奖」
    assert.equal(leagueTaskStateOf(2), 'rewarded');
    assert.equal(leagueTaskStateOf(-1), 'undone');
    assert.equal(leagueTaskStateOf(Number.NaN), 'undone');
    assert.equal(leagueTaskStateOf(99), 'undone');
});

test('C5 buildLeagueTaskRowView：标题替换 / 百分比向下取整 / 进度截断 / 奖励按下标硬取', () => {
    const row = unionRow(501001, '合成{count}次宝石', 2);
    // 有 VO：value=1 / max=2 ⇒ 50%
    const half = buildLeagueTaskRowView(row, cmd(501001, 1, 0));
    assert.equal(half.title, '合成2次宝石');
    assert.equal(half.state, 'undone');
    assert.equal(half.value, 1);
    assert.equal(half.maxValue, 2);
    assert.equal(half.percentText, '50%');
    // 向下取整（1/3 = 33.33 ⇒ 33%）
    const third = buildLeagueTaskRowView(unionRow(1, 'a{count}b', 3), cmd(1, 1, 0));
    assert.equal(third.percentText, '33%');
    // ⚠️ 进度截断：`Math.min(value, max)`（服务端可能给出超额进度）
    const over = buildLeagueTaskRowView(unionRow(1, 'a{count}b', 2), cmd(1, 9, 1));
    assert.equal(over.percentText, '100%');
    assert.equal(over.value, 9, 'value 本身照搬（只有百分比截断）');
    assert.equal(over.state, 'canReward');
    // 没有 VO ⇒ 按「未完成 / 0 / 满进度」渲染（老端 else 分支）
    const none = buildLeagueTaskRowView(row, null);
    assert.equal(none.state, 'undone');
    assert.equal(none.value, 0);
    assert.equal(none.percentText, '0%');
    // `targetCount` 为 0 ⇒ 百分比是空串（老端不设 `pro_title`）
    const zero = buildLeagueTaskRowView(unionRow(1, 'x', 0), cmd(1, 3, 0));
    assert.equal(zero.percentText, '');
    // 奖励最多两格，缺位是 `null`（老端 `rewards[0]` / `rewards[1]`）
    const one = buildLeagueTaskRowView(unionRow(1, 'x', 1, [13]), null);
    assert.deepEqual(one.rewards[0], { resId: 13, number: 10 });
    assert.equal(one.rewards[1], null);
});

test('C6 ⚠️ buildLeagueTaskRowViews：可领取排最前、已领取排最后、其余保持表内原序', () => {
    const rows = [unionRow(1, 'a{count}', 1), unionRow(2, 'b{count}', 1),
        unionRow(3, 'c{count}', 1), unionRow(4, 'd{count}', 1)];
    const cmds = [
        cmd(1, 0, 0), // undone
        cmd(2, 0, 1), // canReward
        cmd(3, 0, 2), // rewarded
        cmd(4, 0, 1), // canReward
    ];
    assert.deepEqual(buildLeagueTaskRowViews(rows, cmds).map((v) => v.resId), [2, 4, 1, 3]);
    // ⚠️ 两个「可领取」之间保持**表内原序**（老端比较器对它们返 0，靠 V8 稳定排序）
    //    反序表 [4,3,2,1] ⇒ 排完是 [4,2 | 1 | 3]（4/2 可领按原序、1 未完成、3 已领在最后）
    assert.deepEqual(buildLeagueTaskRowViews(rows.slice().reverse(), cmds).map((v) => v.resId), [4, 2, 1, 3]);
    // 表里没有 VO 的行也在（按 undone 排中间）
    assert.deepEqual(buildLeagueTaskRowViews(rows, []).map((v) => v.resId), [1, 2, 3, 4]);
    assert.deepEqual(buildLeagueTaskRowViews(rows, null).map((v) => v.resId), [1, 2, 3, 4]);
});

test('C7 ⚠️ leagueTaskProgress：分母是「有 VO 的任务数」，不是表行数', () => {
    const rows = [unionRow(1, 'a{count}', 1), unionRow(2, 'b{count}', 1), unionRow(3, 'c{count}', 1)];
    // 只有 2 行有 VO ⇒ total = 2（不是 3）；其中 1 行已领奖 ⇒ done = 1
    const { done, total } = leagueTaskProgress(rows, [cmd(1, 0, 2), cmd(2, 0, 0)]);
    assert.equal(total, 2);
    assert.equal(done, 1);
    // 表外的 `CmdTask`（别的模块的任务）**不**计入
    const withOther = leagueTaskProgress(rows, [cmd(1, 0, 2), cmd(999999, 0, 2)]);
    assert.deepEqual(withOther, { done: 1, total: 1 });
    assert.deepEqual(leagueTaskProgress(rows, []), { done: 0, total: 0 });
});

test('C8 leagueTaskBoxState：四档表（先判里程碑、再判已领个数）', () => {
    // done < milestone ⇒ 不可领取（哪怕今天已经领过同 id）
    assert.equal(leagueTaskBoxState(1, 2, 3, 0), 'locked');
    assert.equal(leagueTaskBoxState(1, 0, 3, 9), 'locked');
    // done >= milestone 且 todayTaskGetProgressCount >= id ⇒ 已领取
    assert.equal(leagueTaskBoxState(1, 3, 3, 1), 'rewarded');
    assert.equal(leagueTaskBoxState(2, 5, 5, 2), 'rewarded');
    assert.equal(leagueTaskBoxState(1, 8, 3, 3), 'rewarded');
    // done >= milestone 但还没领到这个 id ⇒ 可领取（id 是升序推进的水位线）
    assert.equal(leagueTaskBoxState(2, 5, 5, 1), 'canReward');
    assert.equal(leagueTaskBoxState(1, 8, 3, 0), 'canReward');
    // 脏输入不炸：NaN / 负数按 0 算
    assert.equal(leagueTaskBoxState(1, Number.NaN, 3, 0), 'locked');
    assert.equal(leagueTaskBoxState(1, 3, 3, Number.NaN), 'canReward');
});

test('C9 buildLeagueTaskBoxViews：保 id 升序、带 milestone 与三态', () => {
    const progress: ILeagueTaskProgressRow[] = parseTaskUnionProgressRows(JSON.parse(readFileSync(TASK_PROGRESS_JSON, 'utf8')));
    assert.deepEqual(progress.map((p) => p.id), [1, 2, 3]);
    const boxes = buildLeagueTaskBoxViews(progress, 5, 1);
    assert.deepEqual(boxes.map((b) => b.id), [1, 2, 3]);
    assert.deepEqual(boxes.map((b) => b.milestone), [3, 5, 8]);
    // done=5 ⇒ 1/2 的里程碑都过了；todayTaskGetProgressCount=1 ⇒ 1 已领、2 可领、3 不可领
    assert.deepEqual(boxes.map((b) => b.state), ['rewarded', 'canReward', 'locked']);
    assert.deepEqual(boxes[0].rewards, [{ resId: 11, number: 100 }]);
});

test('C10 ⚠️ hasLeagueTaskRedDot = 「有任务可领」∪「有宝箱可领」（两条都灭才灭）', () => {
    const rows = [unionRow(1, 'a{count}', 1), unionRow(2, 'b{count}', 1), unionRow(3, 'c{count}', 1)];
    const progress = parseTaskUnionProgressRows(JSON.parse(readFileSync(TASK_PROGRESS_JSON, 'utf8')));
    const allRewarded = [cmd(1, 0, 2), cmd(2, 0, 2), cmd(3, 0, 2)]; // done = 3，刚好够到第一个里程碑
    // ① 有任务可领
    assert.equal(hasLeagueTaskRedDot(rows, [cmd(1, 0, 1)], progress, 0), true);
    // ② 有宝箱可领（done=3 够到里程碑 1、todayTaskGetProgressCount=0 还没领）
    assert.equal(hasLeagueTaskRedDot(rows, allRewarded, progress, 0), true);
    // 两条都灭：任务是 undone/rewarded，宝箱 done 不够（只领了 1 个）
    assert.equal(hasLeagueTaskRedDot(rows, [cmd(1, 0, 2), cmd(2, 0, 0)], progress, 0), false);
    // 宝箱都领完了（todayTaskGetProgressCount 追平三个 id）⇒ 灭
    assert.equal(hasLeagueTaskRedDot(rows, allRewarded, progress, 3), false);
    // 没有任何 VO ⇒ 灭
    assert.equal(hasLeagueTaskRedDot(rows, [], progress, 0), false);
    assert.equal(hasLeagueTaskRedDot(rows, null, progress, 0), false);
});

test('C11 真表探针：`taskUnion` 33 行里 `subType==1` 恰好 8 行（501001~501008）', () => {
    const rows = parseTaskUnionRows(JSON.parse(readFileSync(TASK_UNION_JSON, 'utf8')));
    assert.equal(rows.length, 8, '`subType==1` 的行数变了？先回头看 `EnumUnionTaskType`');
    assert.deepEqual(rows.map((r) => r.resId), [501001, 501002, 501003, 501004, 501005, 501006, 501007, 501008]);
    for (const row of rows) {
        assert.ok(row.targetCount > 0, `任务 ${row.resId} 的 param.count 应为正数`);
        assert.ok(row.name.includes('{count}'), `任务 ${row.resId} 的标题模板应含 {count} 占位`);
        assert.ok(row.goto > 0, `任务 ${row.resId} 的 goto 应为正数（不然「前往」按钮点了没落）`);
        assert.ok(row.reward.length >= 1, `任务 ${row.resId} 至少一个奖励`);
        // 现网奖励只有两个 resId：11 = `unionCoin`（联盟银币）/ 13 = `unionContri`（联盟贡献）
        for (const reward of row.reward) {
            assert.ok(reward.resId === 11 || reward.resId === 13,
                `任务 ${row.resId} 的奖励 resId=${reward.resId} 超出已知的 11/13`);
        }
    }
    // 标题占位替换后不该再残留 `{count}`
    const views = buildLeagueTaskRowViews(rows, null);
    for (const view of views) assert.ok(!view.title.includes('{count}'), `标题没替换干净：${view.title}`);
});

test('C12 真表探针：`taskUnionProgress` 三档里程碑 3/5/8，rewards 只取 `[0]`', () => {
    const progress = parseTaskUnionProgressRows(JSON.parse(readFileSync(TASK_PROGRESS_JSON, 'utf8')));
    assert.equal(progress.length, 3, '面板上只建了 3 个宝箱节点，表多行会被 `LeagueTaskPage.renderBoxes` 丢掉');
    assert.deepEqual(progress.map((p) => [p.id, p.count]), [[1, 3], [2, 5], [3, 8]]);
    for (const box of progress) assert.ok(box.rewards.length >= 1, `宝箱 ${box.id} 没有奖励`);
    // 浮框只显示 `rewards[0]`（老端 `reward.com_goods` 单格）
    const boxes = buildLeagueTaskBoxViews(progress, 0, 0);
    for (const box of boxes) assert.equal(box.rewards[0].resId, 11);
});

// ============================================================
// D. prefab 结构 + 几何
// ============================================================

interface Entry { __type__?: string; [key: string]: unknown }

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
const uuidOfPrefab = (p: string): string =>
    (JSON.parse(readFileSync(`${p}.meta`, 'utf8')) as { uuid: string }).uuid;

const near = (a: number, b: number, eps = 0.05): boolean => Math.abs(a - b) <= eps;

const REWARD_ITEM_PREFAB = assetPath('ui/common/RewardItem.prefab');
const REWARD_ITEM_VIEW_TS = 'assets/script/app/common/RewardItemView.ts';

/**
 * 2026-12-23 效果图改版：弹窗/行内用到的每张图 → 相对资源根的 png 路径。
 * spriteFrame uuid 从磁盘 `.png.meta` 反查（`<uuid>@f9941`），不手抄、也不靠名字猜。
 */
const ART_PNG: Readonly<Record<string, string>> = {
    popupFrame: 'image/common/ui/panel/bg.png',
    titleWood: 'image/common/ui/panel/title.png',
    closeRed: 'image/common/ui/close/btn_close_red.png',
    innerRecessed: 'image/mail/bg_list_content.png',
    milestonePanel: 'image/league/alliance_task_progress_panel_bg.png',
    progressBadge: 'image/league/alliance_task_progress_badge_circle.png',
    milestoneTrack: 'image/league/alliance_task_milestone_bar_track.png',
    milestoneFill: 'image/league/alliance_task_milestone_bar_fill.png',
    milestonePill: 'image/league/alliance_task_milestone_num_pill_bg.png',
    itemCard: 'image/league/alliance_shop_item_card_bg.png',
    scrollTrack: 'image/league/alliance_shop_scrollbar_track.png',
    scrollThumb: 'image/league/alliance_shop_scrollbar_thumb.png',
    progressTrack: 'image/league/alliance_task_progress_track.png',
    progressFill: 'image/league/alliance_task_progress_fill.png',
    adButton: 'image/league/alliance_task_btn_green_ad.png',
    adIconWhite: 'image/league/alliance_task_icon_video_white.png',
    adIconBrown: 'image/league/alliance_task_icon_video_brown.png',
    footerPill: 'image/league/alliance_task_footer_notice_pill_bg.png',
    actionButton: 'image/common/ui/button/btn_primary_yellow.png',
    doneTag: 'image/common/act_taken_stamp.png',
    checkMark: 'image/league/tag_gou.png',
    chestTier1Closed: 'image/league/alliance_task_chest_tier1_closed.png',
    chestTier2Closed: 'image/league/alliance_task_chest_tier2_closed.png',
    chestTier3Closed: 'image/league/alliance_task_chest_tier3_closed.png',
    chestTier1Open: 'image/league/alliance_task_chest_tier1_open.png',
    chestTier2Open: 'image/league/alliance_task_chest_tier2_open.png',
    chestTier3Open: 'image/league/alliance_task_chest_tier3_open.png',
    rewardPopupBg: 'image/league/white_jiao8.png',
};

const frameCache = new Map<string, string>();
function frameOf(alias: string): string {
    const cached = frameCache.get(alias);
    if (cached) return cached;
    const rel = ART_PNG[alias];
    assert.ok(rel, `ART_PNG 里没有别名 ${alias}`);
    const file = assetPath(rel!);
    const uuid = (JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as { uuid: string }).uuid;
    const frame = `${uuid}@f9941`;
    frameCache.set(alias, frame);
    return frame;
}

/** 必须按 SLICED(1) 渲染的别名（与 B4 / LEAGUE_TASK_ART.sliced 同口径）。 */
const SLICED_ALIASES: ReadonlySet<string> = new Set([
    'popupFrame', 'innerRecessed', 'milestonePanel', 'milestoneTrack', 'milestoneFill', 'milestonePill',
    'itemCard', 'scrollTrack', 'scrollThumb', 'progressTrack', 'progressFill', 'adButton', 'footerPill',
    'actionButton', 'rewardPopupBg',
]);

interface Box {
    path: string;
    node: Entry;
    x: number;
    y: number;
    w: number;
    h: number;
    ax: number;
    ay: number;
    sx: number;
    sy: number;
    /** 有效 layer（嵌套实例壳在盘上没有 `_layer`）。 */
    layer: number;
    /** 根上挂的 `cc.PrefabInfo`（普通节点也有）。 */
    info: Entry | null;
    /** 嵌套实例：仅本实例**根节点**上的覆写（`targetInfo.localID[0] === fileId`）。 */
    overrides: ReadonlyMap<string, unknown>;
    /** 嵌套实例：子节点覆写（`localID → 属性 → 值`），用于核对 RewardItem 内部排版。 */
    childOverrides: ReadonlyMap<string, ReadonlyMap<string, unknown>>;
}

interface NestInstance {
    shell: Box;
    uuid: string;
    rootFileId: string;
    overrides: ReadonlyMap<string, unknown>;
    childOverrides: ReadonlyMap<string, ReadonlyMap<string, unknown>>;
}

interface PrefabDoc {
    all: Entry[];
    nodes: Entry[];
    boxes: Box[];
    rootName: string;
    P: (p: string) => Box | undefined;
    comp: (p: string, type: string) => Entry | null;
    refPath: (ref: unknown) => string | null;
    customCids: string[];
    instances: NestInstance[];
}

/**
 * 读一张 prefab 的盘上 JSON，反解「节点路径 → 本地几何 + 组件」。
 *
 * ⚠️ 嵌套实例壳节点（`_prefab.instance` 非空）在盘上：
 *    - `_children` 为空（子节点由引擎按源 prefab 展开）；
 *    - `_name` / `_lpos` / `_active` 全在 `instance.propertyOverrides[]` 里，
 *      且**同一属性可能同时覆写了根与子节点**（如 `_lpos` 既有 Reward 根的 (-196,-19)，
 *      也有 RewardItem 内部 Num 的 (44,-28)）⇒ 必须按 `targetInfo.localID[0] === fileId`
 *      只取根覆写，否则会拿子节点的值当壳的位置。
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

    const walk = (node: Entry, p: string, pCx: number, pCy: number, pSx: number, pSy: number): void => {
        const info = at(node._prefab);
        const inst = at(info?.instance);
        const overrides = new Map<string, unknown>();
        const childOverrides = new Map<string, Map<string, unknown>>();
        const rootFileId = typeof info?.fileId === 'string' ? info.fileId : '';
        if (inst) {
            for (const ref of ((inst.propertyOverrides ?? []) as unknown[])) {
                const ov = at(ref);
                const key = (ov?.propertyPath as unknown[] | undefined)?.[0];
                if (typeof key !== 'string') continue;
                const ti = at(ov?.targetInfo);
                const localID = ((ti?.localID as unknown[] | undefined)?.[0] ?? '') as string;
                if (localID === rootFileId) {
                    overrides.set(key, ov!.value);
                } else {
                    let bag = childOverrides.get(localID);
                    if (!bag) {
                        bag = new Map<string, unknown>();
                        childOverrides.set(localID, bag);
                    }
                    bag.set(key, ov!.value);
                }
            }
        }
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
            layer: Number(overrides.get('_layer') ?? node._layer),
            info: info ?? null, overrides, childOverrides,
        };
        byPath.set(p, box);
        idxPath.set(all.indexOf(node), p);
        if (inst) {
            instances.push({
                shell: box,
                uuid: String((info!.asset as { __uuid__?: string } | undefined)?.__uuid__ ?? ''),
                rootFileId, overrides, childOverrides,
            });
        }
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (!c) continue;
            const ci = at(c._prefab);
            const cinst = at(ci?.instance);
            let cname = String(c._name ?? '');
            if (cinst) {
                for (const ref of ((cinst.propertyOverrides ?? []) as unknown[])) {
                    const ov = at(ref);
                    const ti = at(ov?.targetInfo);
                    const lid = (ti?.localID as unknown[] | undefined)?.[0];
                    if ((ov?.propertyPath as unknown[] | undefined)?.[0] === '_name' && lid === ci?.fileId) {
                        cname = String(ov!.value);
                    }
                }
            }
            walk(c, `${p}/${cname}`, cx, cy, sx, sy);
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
    return { all, nodes, boxes: [...byPath.values()], rootName, P, comp, refPath, customCids, instances };
}

/**
 * 懒加载 prefab 文档（文件缺失时不至于在模块顶层炸掉，前面的 A/B/C/E 仍能给出信号）。
 */
function lazyDoc(path: string): PrefabDoc {
    let doc: PrefabDoc | null = null;
    const load = (): PrefabDoc => (doc ??= openPrefab(path));
    return new Proxy({} as PrefabDoc, {
        get: (_target, prop) => (load() as unknown as Record<string, unknown>)[prop as string],
    });
}

const task = lazyDoc(TASK_PREFAB);
const box = lazyDoc(BOX_PREFAB);

function assertSprites(doc: PrefabDoc, rows: readonly (readonly [string, string | null])[], tag: string): void {
    for (const [p, alias] of rows) {
        const sp = doc.comp(p, 'cc.Sprite');
        assert.ok(sp, `${tag}：${p} 上没有 cc.Sprite`);
        const uuid = (sp!._spriteFrame as { __uuid__?: string } | null)?.__uuid__ ?? null;
        if (alias === null) {
            assert.equal(uuid, null, `${tag}：${p} 是运行时图槽，prefab 里必须留空`);
            assert.equal(sp!._type, 0, `${tag}：${p} 空图槽 type 应为 SIMPLE`);
        } else {
            assert.equal(uuid, frameOf(alias), `${tag}：${p} 的图应为 ${alias}（${ART_PNG[alias]}）`);
            const wantType = SLICED_ALIASES.has(alias) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
            assert.equal(sp!._type, wantType, `${tag}：${p}（${alias}）的 Sprite._type 应为 ${wantType}`);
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
        const b = doc.P(r.p);
        assert.ok(b, `${tag}：缺节点 ${r.p}`);
        assert.ok(near(b!.x, r.x) && near(b!.y, r.y),
            `${tag}/${r.p} 位置应为 (${r.x}, ${r.y})，实得 (${b!.x}, ${b!.y})`);
        if (r.w !== undefined) assert.ok(near(b!.w, r.w), `${tag}/${r.p} 宽应为 ${r.w}，实得 ${b!.w}`);
        if (r.h !== undefined) assert.ok(near(b!.h, r.h), `${tag}/${r.p} 高应为 ${r.h}，实得 ${b!.h}`);
        if (r.sx !== undefined) {
            assert.ok(near(b!.sx, r.sx) && near(b!.sy, r.sy ?? r.sx),
                `${tag}/${r.p} scale 应为 ${r.sx}，实得 (${b!.sx}, ${b!.sy})`);
        }
        if (r.ax !== undefined) {
            assert.ok(near(b!.ax, r.ax) && near(b!.ay, r.ay ?? 0.5),
                `${tag}/${r.p} anchor 应为 (${r.ax}, ${r.ay ?? 0.5})，实得 (${b!.ax}, ${b!.ay})`);
        }
    }
}

interface LabelRow {
    p: string; text: string; size: number;
    color: readonly [number, number, number];
    align: number;
    vAlign: number;
    outline?: number;
    outlineColor?: readonly [number, number, number];
    lineHeight?: number;
    bold?: boolean;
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
        assert.deepEqual([c.r, c.g, c.b], [...r.color],
            `${tag}/${r.p} 颜色应为 #${r.color.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
        const outline = lb!._enableOutline ? (lb!._outlineWidth ?? 0) : 0;
        assert.equal(outline, r.outline ?? 0, `${tag}/${r.p} 描边宽度应为 ${r.outline ?? 0}（0 = 不描边）`);
        if (r.outlineColor) {
            const oc = lb!._outlineColor as { r: number; g: number; b: number };
            assert.deepEqual([oc.r, oc.g, oc.b], [...r.outlineColor], `${tag}/${r.p} 描边颜色不对`);
        }
        if (r.lineHeight !== undefined) {
            assert.equal(lb!._lineHeight, r.lineHeight, `${tag}/${r.p} 行高应为 ${r.lineHeight}`);
        }
        if (r.bold !== undefined) {
            assert.equal(Boolean(lb!._isBold), r.bold, `${tag}/${r.p} 粗体应为 ${r.bold}`);
        }
    }
}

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

const ROW = 'TaskListView/content/TaskRow';

test('D1 两张 prefab + 公共 RewardItem + 相关脚本（都带 `.meta`）在磁盘上', () => {
    for (const p of [TASK_PREFAB, BOX_PREFAB, REWARD_ITEM_PREFAB]) {
        assert.ok(existsSync(p), `缺 prefab：${p}`);
        assert.ok(existsSync(`${p}.meta`), `缺 meta：${p}.meta`);
    }
    for (const ts of [PAGE_TS, ROW_TS, BOX_TS, REWARD_ITEM_VIEW_TS]) {
        assert.ok(existsSync(ts), `缺脚本：${ts}`);
        assert.ok(existsSync(`${ts}.meta`), `缺 .ts.meta：${ts}.meta`);
    }
    assert.ok(existsSync(RED_DOT_PREFAB), '共用红点 prefab 缺失');
});

test('D2 节点树规模 + 自定义脚本 cid 集合恰好等于预期（反查 `.ts.meta`，禁手抄）', () => {
    // 40 = 根 1 + PopupBg 1 + TitleBg/Title 2 + CloseBtn 1
    //   + MilestonePanel/Track/Fill/Badge/CountLabel + Box×3 = 8
    //   + ListBg 1 + TaskListView/content/TaskRow 3 + 行内 15（含嵌套 Reward×2、RedDot×1 三个壳）
    //   + ScrollBar/Thumb 2 + AdNotice/Icon/AdLabel 3 + Reward/RewardItem/ClickClose 3
    assert.equal(task.nodes.length, 40, 'LeagueTask.prefab 节点数变了 —— 对一下规格（40 = 39 + 根）');
    assert.equal(task.rootName, 'LeagueTask');
    const want = [PAGE_TS, ROW_TS, VSCROLL_TS, 'assets/script/app/common/PanelHeader.ts'].map(cidOf).sort();
    assert.deepEqual([...task.customCids].sort(), want,
        `LeagueTask.prefab 里的自定义组件应恰好是这 4 个，实得 ${task.customCids.join(', ')}`);

    assert.equal(box.rootName, 'LeagueTaskBox');
    // 6 = 根 + Box / Pill / Value / Check / RedDot
    assert.equal(box.nodes.length, 6, `LeagueTaskBox.prefab = 根 + Box / Pill / Value / Check / RedDot（实得 ${box.nodes.length}）`);
    assert.deepEqual([...box.customCids].sort(), [cidOf(BOX_TS)].sort());
});

test('D3 全 UI_2D（`create` 会把根 layer 重置成 DEFAULT，不报错但整棵不渲染）', () => {
    for (const [doc, tag] of [[task, 'LeagueTask'], [box, 'LeagueTaskBox']] as const) {
        // 嵌套实例壳盘上没有 `_layer`（层级随源 prefab）⇒ 只查真正序列化在本文件里的节点。
        const shells = new Set(doc.instances.map((i) => i.shell.node));
        assert.ok(shells.size > 0, `${tag} 应当有嵌套实例（壳节点要排除在 layer 检查外）`);
        const bad = [...new Set(doc.nodes
            .filter((n) => !shells.has(n))
            .map((n) => n._layer))]
            .filter((l) => l !== UI_2D);
        assert.deepEqual(bad, [], `${tag} 有非 UI_2D 的层：${bad.join(',')}`);
    }
});

test('D4 渲染序：顶层 / 里程碑（徽章在轨道之后）/ 行内 / 宝箱 / 浮框', () => {
    const children = (doc: PrefabDoc, p: string): string[] =>
        ((doc.P(p)!.node._children ?? []) as unknown[])
            .map((ref) => doc.refPath(ref)!.slice(`${doc.rootName}${p ? `/${p}` : ''}`.length + 1));
    assert.deepEqual(children(task, ''), [
        'PopupBg', 'TitleBg', 'CloseBtn', 'MilestonePanel', 'ListBg', 'TaskListView',
        'ScrollBar', 'AdNotice', 'Reward',
    ]);
    assert.deepEqual(children(task, 'TitleBg'), ['Title']);
    assert.deepEqual(children(task, 'MilestonePanel'), ['MilestoneTrack', 'Badge', 'Box1', 'Box2', 'Box3']);
    assert.deepEqual(children(task, ROW), [
        'Title', 'Progress', 'Reward', 'Reward1', 'BtnGet', 'BtnGo', 'BtnAdv', 'DoneTag',
    ]);
    assert.deepEqual(children(task, `${ROW}/Progress`), ['Track']);
    assert.deepEqual(children(task, `${ROW}/Progress/Track`), ['Fill', 'Label']);
    assert.deepEqual(children(task, `${ROW}/BtnGet`), ['Label', 'RedDot']);
    assert.deepEqual(children(task, `${ROW}/BtnGo`), ['Label']);
    assert.deepEqual(children(task, `${ROW}/BtnAdv`), ['Icon']);
    assert.deepEqual(children(task, 'ScrollBar'), ['Thumb']);
    assert.deepEqual(children(task, 'AdNotice'), ['Icon', 'AdLabel']);
    assert.deepEqual(children(task, 'Reward'), ['RewardItem', 'ClickClose']);
    assert.deepEqual(children(box, ''), ['Box', 'Pill', 'Check', 'RedDot']);
    assert.deepEqual(children(box, 'Pill'), ['Value']);
});

test('D5 图 uuid + 九宫格 type：面板 / 里程碑 / 列表 / 行 / 浮框 / 宝箱', () => {
    assertSprites(task, [
        ['PopupBg', 'popupFrame'],
        ['TitleBg', 'titleWood'],
        ['CloseBtn', 'closeRed'],
        ['MilestonePanel', 'milestonePanel'],
        ['MilestonePanel/MilestoneTrack', 'milestoneTrack'],
        ['MilestonePanel/MilestoneTrack/MilestoneFill', 'milestoneFill'],
        ['MilestonePanel/Badge', 'progressBadge'],
        ['ListBg', 'innerRecessed'],
        [ROW, 'itemCard'],
        [`${ROW}/Progress/Track`, 'progressTrack'],
        [`${ROW}/Progress/Track/Fill`, 'progressFill'],
        [`${ROW}/BtnGet`, 'actionButton'],
        [`${ROW}/BtnGo`, 'actionButton'],
        [`${ROW}/BtnAdv`, 'adButton'],
        [`${ROW}/BtnAdv/Icon`, 'adIconWhite'],
        [`${ROW}/DoneTag`, 'doneTag'],
        ['ScrollBar', 'scrollTrack'],
        ['ScrollBar/Thumb', 'scrollThumb'],
        ['AdNotice', 'footerPill'],
        ['AdNotice/Icon', 'adIconBrown'],
        ['Reward', 'rewardPopupBg'],
    ], 'LeagueTask');
    assertSprites(box, [
        ['Box', 'chestTier1Closed'],
        ['Pill', 'milestonePill'],
        ['Check', 'checkMark'],
    ], 'LeagueTaskBox');
});

test('D6 几何：弹窗骨架 / 木牌 / 里程碑面板 / 列表 / 滚动条 / 页脚胶囊 / 浮框', () => {
    assertBoxes(task, [
        { p: 'PopupBg', x: 0, y: -65, w: 656, h: 997 },
        { p: 'TitleBg', x: 0, y: 430, w: 444, h: 124 },
        { p: 'TitleBg/Title', x: 0, y: -6, w: 300, h: 60 },
        // 关闭钮在木牌右上角（全局守卫 `close-button-placement.test.ts` 的 KEEP_POSITION 例外，尺寸 64×64）
        { p: 'CloseBtn', x: 305, y: 421, w: 64, h: 64 },
        { p: 'MilestonePanel', x: 0, y: 282, w: 568, h: 142 },
        { p: 'MilestonePanel/MilestoneTrack', x: 16, y: 0, w: 480, h: 28 },
        { p: 'MilestonePanel/MilestoneTrack/MilestoneFill', x: -236, y: 0, w: 1, h: 16, ax: 0, ay: 0.5 },
        { p: 'MilestonePanel/Badge', x: -220, y: 0, w: 76, h: 76 },
        { p: 'MilestonePanel/Badge/CountLabel', x: 0, y: 0, w: 76, h: 40 },
        // 三个宝箱是 `LeagueTaskBox.prefab` 的嵌套实例壳（尺寸在源 prefab 上，见 D8）；位置来自根覆写 `_lpos`
        { p: 'MilestonePanel/Box1', x: -70, y: 6 },
        { p: 'MilestonePanel/Box2', x: 64, y: 6 },
        { p: 'MilestonePanel/Box3', x: 204, y: 6 },
        { p: 'ListBg', x: -5, y: -138, w: 564, h: 661 },
        // 列表锚点 (0.5,1)：pos.y 即顶边；content 是 Widget 拉伸的滚动容器
        { p: 'TaskListView', x: -8, y: 176, w: 564, h: 643, ax: 0.5, ay: 1 },
        { p: 'TaskListView/content', x: 0, y: 0, w: 564, h: 643, ax: 0.5, ay: 1 },
        { p: ROW, x: 0, y: -78, w: 524, h: 148 },
        { p: 'ScrollBar', x: 271, y: -138, w: 10, h: 628 },
        { p: 'ScrollBar/Thumb', x: 0, y: -150, w: 10, h: 326 },
        { p: 'AdNotice', x: 0, y: -504, w: 360, h: 38 },
        { p: 'AdNotice/Icon', x: -143, y: 0, w: 28, h: 20 },
        { p: 'AdNotice/AdLabel', x: 18, y: 0, w: 300, h: 28 },
        { p: 'Reward', x: -70, y: 393, w: 110, h: 110 },
        // 公共 RewardItem 实例壳：位置来自根覆写 `_lpos`（改前误取到 Num 子节点的 (44,-28)）
        { p: 'Reward/RewardItem', x: 0, y: 0 },
        { p: 'Reward/ClickClose', x: 0, y: 0, w: 1440, h: 2560 },
    ], 'LeagueTask');
});

test('D7 几何：行内 15 个节点（标题 / 进度 / 两个 RewardItem 壳 / 三颗按钮 / 已领取标）', () => {
    assertBoxes(task, [
        // Title 左对齐：anchor (0,0.5)，x=-242（行宽 524 中心在屏幕 352，标题左缘落在屏幕 110）
        { p: `${ROW}/Title`, x: -242, y: 51, w: 300, h: 34, ax: 0, ay: 0.5 },
        { p: `${ROW}/Progress`, x: 143, y: 48, w: 202, h: 28 },
        { p: `${ROW}/Progress/Track`, x: 0, y: 0, w: 202, h: 28 },
        // 填充左内缩 4、满宽 194（anchor (0,0.5) ⇒ x = −101 + 4）
        { p: `${ROW}/Progress/Track/Fill`, x: -97, y: 0, w: 1, h: 22, ax: 0, ay: 0.5 },
        { p: `${ROW}/Progress/Track/Label`, x: 0, y: 0, w: 202, h: 26 },
        // 两个奖励格是公共 `RewardItem.prefab` 实例壳（不查尺寸，内部排版见 D12b）
        { p: `${ROW}/Reward`, x: -196, y: -19 },
        { p: `${ROW}/Reward1`, x: -91, y: -19 },
        { p: `${ROW}/BtnGet`, x: 185, y: -27, w: 118, h: 56 },
        { p: `${ROW}/BtnGet/Label`, x: 0, y: 0, w: 118, h: 36 },
        { p: `${ROW}/BtnGet/RedDot`, x: 46, y: 16 },
        { p: `${ROW}/BtnGo`, x: 185, y: -27, w: 118, h: 56 },
        { p: `${ROW}/BtnGo/Label`, x: 0, y: 0, w: 118, h: 36 },
        { p: `${ROW}/BtnAdv`, x: 75, y: -27, w: 80, h: 56 },
        { p: `${ROW}/BtnAdv/Icon`, x: 0, y: 0, w: 38, h: 26 },
        { p: `${ROW}/DoneTag`, x: 185, y: -27, w: 119, h: 74 },
    ], 'LeagueTask');
});

test('D8 几何：宝箱 86×86 + 数字胶囊 / 对勾 / 红点', () => {
    assertBoxes(box, [
        { p: 'Box', x: 0, y: 0, w: 86, h: 86 },
        { p: 'Pill', x: 0, y: -53, w: 56, h: 26 },
        { p: 'Pill/Value', x: 0, y: 0, w: 56, h: 26 },
        { p: 'Check', x: 24, y: 18, w: 40, h: 40 },
        // 嵌套实例壳（`ui/common/RedDot.prefab`）⇒ 不查尺寸，只查位置
        { p: 'RedDot', x: 26, y: 28 },
    ], 'LeagueTaskBox');
    const root = box.P('')!;
    assert.ok(near(root.w, 86) && near(root.h, 86), `根应为 86×86，实得 ${root.w}×${root.h}`);
    assert.ok(near(root.ax, 0.5) && near(root.ay, 0.5), '根锚点应为 (0.5,0.5)');
});

test('D9 Label 排版：标题 / 徽章 / 进度 / 按钮 / 数量 / 页脚（字号 / 颜色 / 描边 / 粗体对齐效果图）', () => {
    assertLabels(task, [
        // 木牌标题：44px 白色粗体，深棕描边 (78,42,18) 宽 4
        { p: 'TitleBg/Title', text: '联盟任务', size: 44, color: [255, 255, 255], align: 1, vAlign: 1,
            outline: 4, outlineColor: [78, 42, 18], lineHeight: 54, bold: true },
        // 圆形徽章数字：34px 白色粗体，描边 (100,59,22) 宽 3
        { p: 'MilestonePanel/Badge/CountLabel', text: '0', size: 34, color: [255, 255, 255], align: 1, vAlign: 1,
            outline: 3, outlineColor: [100, 59, 22], lineHeight: 40, bold: true },
        // 行标题：26px 深棕粗体 #40210C，左对齐、无描边
        { p: `${ROW}/Title`, text: '合成一次玉石(0/1)', size: 26, color: [64, 33, 12], align: 0, vAlign: 1,
            outline: 0, lineHeight: 34, bold: true },
        // 行内百分比：22px 白色粗体，描边 (92,60,32) 宽 2
        { p: `${ROW}/Progress/Track/Label`, text: '0%', size: 22, color: [255, 255, 255], align: 1, vAlign: 1,
            outline: 2, outlineColor: [92, 60, 32], lineHeight: 28, bold: true },
        // 两颗黄钮：26px 白色粗体，描边 (122,60,13) 宽 3
        { p: `${ROW}/BtnGet/Label`, text: '领取', size: 26, color: [255, 255, 255], align: 1, vAlign: 1,
            outline: 3, outlineColor: [122, 60, 13], lineHeight: 34, bold: true },
        { p: `${ROW}/BtnGo/Label`, text: '前往', size: 26, color: [255, 255, 255], align: 1, vAlign: 1,
            outline: 3, outlineColor: [122, 60, 13], lineHeight: 34, bold: true },
        // 页脚胶囊：22px 深棕粗体 #5A3618，静态串与运行时模板同形（数字前带空格）
        { p: 'AdNotice/AdLabel', text: '每日观看广告跳过剩余次数 1/1', size: 22, color: [90, 54, 24], align: 1, vAlign: 1,
            outline: 0, lineHeight: 28, bold: true },
    ], 'LeagueTask');
    assertLabels(box, [
        // 宝箱数字胶囊：20px 白色粗体，描边 (92,54,20) 宽 2
        { p: 'Pill/Value', text: '3', size: 20, color: [255, 255, 255], align: 1, vAlign: 1,
            outline: 2, outlineColor: [92, 54, 20], lineHeight: 26, bold: true },
    ], 'LeagueTaskBox');
});

test('D10 色调与初始显隐：浮框底染 #333333 且默认隐藏；其余贴图保持原色；领取钮/红点/已领取标默认灭', () => {
    const tintOf = (doc: PrefabDoc, p: string): readonly number[] => {
        const sp = doc.comp(p, 'cc.Sprite');
        assert.ok(sp, `${p} 上没有 cc.Sprite`);
        const c = sp!._color as { r: number; g: number; b: number; a: number };
        return [c.r, c.g, c.b, c.a];
    };
    assert.deepEqual(tintOf(task, 'Reward'), [51, 51, 51, 255]);
    for (const p of ['PopupBg', 'TitleBg', 'MilestonePanel', 'ListBg', ROW]) {
        assert.deepEqual(tintOf(task, p), [255, 255, 255, 255], `${p} 不应染色`);
    }
    const activeOf = (doc: PrefabDoc, p: string): boolean => {
        const b = doc.P(p);
        assert.ok(b, `缺节点 ${p}`);
        return Boolean(b!.overrides.get('_active') ?? b!.node._active);
    };
    assert.equal(activeOf(task, 'Reward'), false, 'Reward 浮框默认隐藏');
    assert.equal(activeOf(task, `${ROW}/BtnGet`), false, '领取钮只在可领取页显示');
    assert.equal(activeOf(task, `${ROW}/BtnGo`), true, '前往钮默认显示（未完成态；由 render 绝对赋值）');
    assert.equal(activeOf(task, `${ROW}/BtnAdv`), false, '广告钮初始隐藏（showAd 由 render 决定）');
    assert.equal(activeOf(task, `${ROW}/DoneTag`), false, '已领取标初始隐藏');
    assert.equal(activeOf(task, `${ROW}/BtnGet/RedDot`), false, '红点初始隐藏');
    assert.equal(activeOf(box, 'Check'), false, '对勾初始隐藏');
    assert.equal(activeOf(box, 'RedDot'), false, '宝箱红点初始隐藏');
});

test('D11 虚拟列表装配 + 嵌套实例（3 宝箱 / 1 红点 / 3 个 RewardItem）+ Button 过渡', () => {
    const listCid = cidOf(VSCROLL_TS);
    const listComp = task.comp('TaskListView', listCid);
    assert.ok(listComp, 'TaskListView 上没挂 VirtualScrollView');
    assert.equal(task.refPath(listComp!.content), `${task.rootName}/TaskListView/content`, 'content 没绑');
    assert.equal(task.refPath(listComp!.itemNode), `${task.rootName}/${ROW}`, 'itemNode 没绑');
    assert.equal(listComp!.useVirtualList, true);
    assert.equal(listComp!.itemCreationMode, 0, '0 = NODE');
    assert.equal(listComp!.direction, 0, '0 = 纵向');
    assert.equal(listComp!.gridCount, 1);
    assert.equal(listComp!.spacing, 20, '行间距 20（效果图行间留缝）');
    assert.equal(listComp!.headerSpacing, 4, '顶部留 4');
    assert.equal(listComp!.pixelAlign, true, '像素对齐，避免 9 宫格行卡糊边');

    const boxUuid = uuidOfPrefab(BOX_PREFAB);
    const dotUuid = uuidOfPrefab(RED_DOT_PREFAB);
    const rewardUuid = uuidOfPrefab(REWARD_ITEM_PREFAB);
    const nested = task.instances.map((i) => [i.shell.path, i.uuid] as const);
    const under = (p: string): string => p.slice(task.rootName.length + 1);
    assert.deepEqual(
        nested.filter(([, u]) => u === boxUuid).map(([p]) => under(p)),
        ['MilestonePanel/Box1', 'MilestonePanel/Box2', 'MilestonePanel/Box3'],
    );
    assert.deepEqual(
        nested.filter(([, u]) => u === dotUuid).map(([p]) => under(p)),
        [`${ROW}/BtnGet/RedDot`],
        '⚠️ 只建 `BtnGet` 这一颗（`BtnGo` / `BtnAdv` 的红点老端从没驱动过）',
    );
    assert.deepEqual(
        nested.filter(([, u]) => u === rewardUuid).map(([p]) => under(p)),
        [`${ROW}/Reward`, `${ROW}/Reward1`, 'Reward/RewardItem'],
        '物品相关统一用公共 RewardItem.prefab：行内两格 + 浮框一格',
    );
    assert.deepEqual(
        box.instances.map((i) => i.shell.path.slice(box.rootName.length + 1)),
        ['RedDot'],
    );
    assert.ok(task.instances.every((i) => i.rootFileId !== ''), '嵌套实例根覆写必须命中源 prefab 根 fileId');
    for (const inst of task.instances) {
        assert.ok(inst.overrides.size > 0, `${inst.shell.path} 的根覆写为空 —— localID 可能没对上源 prefab 根`);
        assert.ok(inst.overrides.has('_lpos'), `${inst.shell.path} 缺根 _lpos 覆写`);
    }

    for (const p of ['CloseBtn', `${ROW}/BtnGet`, `${ROW}/BtnGo`, `${ROW}/BtnAdv`]) {
        const btn = task.comp(p, 'cc.Button');
        assert.ok(btn, `${p} 上没有 cc.Button`);
        assert.equal(btn!._transition, 3, `${p} 的过渡应为 SCALE(3)`);
        assert.ok(near(Number(btn!._zoomScale ?? 1), 0.9), `${p} 的缩放系数应为 0.9`);
    }
    const boxButton = box.comp('Box', 'cc.Button');
    assert.ok(boxButton, 'Box 上没有 cc.Button');
    assert.equal(boxButton!._transition, 3, 'Box 同样走 SCALE(3)');
    assert.ok(near(Number(boxButton!._zoomScale ?? 1), 0.92), 'Box 缩放系数 0.92');
});

test('D12 `@property` 逐条：主脚本 11 + 行脚本 11 + 宝箱 4', () => {
    assertBinds(task, PAGE_TS, '', [
        ['header', 'TitleBg'],
        ['taskList', 'TaskListView'],
        ['progressFill', 'MilestonePanel/MilestoneTrack/MilestoneFill'],
        ['countLabel', 'MilestonePanel/Badge/CountLabel'],
        ['adNotice', 'AdNotice'],
        ['adLabel', 'AdNotice/AdLabel'],
        ['box1', 'MilestonePanel/Box1'],
        ['box2', 'MilestonePanel/Box2'],
        ['box3', 'MilestonePanel/Box3'],
        ['rewardNode', 'Reward'],
        ['rewardItem', 'Reward/RewardItem'],
        ['rewardClose', 'Reward/ClickClose'],
    ], 'LeagueTaskPage');

    assertBinds(task, ROW_TS, ROW, [
        ['titleLabel', `${ROW}/Title`],
        ['rewardItem', `${ROW}/Reward`],
        ['rewardItem1', `${ROW}/Reward1`],
        ['progressNode', `${ROW}/Progress`],
        ['progressFill', `${ROW}/Progress/Track/Fill`],
        ['progressLabel', `${ROW}/Progress/Track/Label`],
        ['getButton', `${ROW}/BtnGet`],
        ['getRedDot', `${ROW}/BtnGet/RedDot`],
        ['goButton', `${ROW}/BtnGo`],
        ['advButton', `${ROW}/BtnAdv`],
        ['doneTag', `${ROW}/DoneTag`],
    ], 'LeagueTaskRow');

    assertBinds(box, BOX_TS, '', [
        ['chest', 'Box'],
        ['valueLabel', 'Pill/Value'],
        ['checkMark', 'Check'],
        ['redDot', 'RedDot'],
    ], 'LeagueTaskBox');
});

test('D12b 三个 RewardItem 实例的覆写：名称 / 位置 / 图标 78×78 不裁剪 / 数量 Xnn 24px 描边右对齐', () => {
    const rewardUuid = uuidOfPrefab(REWARD_ITEM_PREFAB);
    const wanted: readonly (readonly [string, string, number, number])[] = [
        [`${ROW}/Reward`, 'Reward', -196, -19],
        [`${ROW}/Reward1`, 'Reward1', -91, -19],
        ['Reward/RewardItem', 'RewardItem', 0, 0],
    ];
    // RewardItem.prefab 内部 fileId（icon 节点 / icon UITransform / icon Sprite / num 节点 / num UITransform / num Label / frame Sprite）
    const ICON_UIT = 'lt8PJTmp3uuKdi5cJK3vye';
    const ICON_SPR = 'yGAAx1xA14SHtkTCMnDgZn';
    const NUM_NODE = '7dKp8bCVNFL54ApyL0JgWI';
    const NUM_UIT = 'EuWUcEnwNW5jr8nO7wKTHY';
    const NUM_LABEL = 'dg54z7T5iBpi6ryYLIGWH1';
    const FRAME_SPR = 'eik7RFiYAz4z1422/wIpxq';
    for (const [path, name, x, y] of wanted) {
        const full = `${task.rootName}/${path}`;
        const inst = task.instances.find((i) => i.shell.path === full && i.uuid === rewardUuid);
        assert.ok(inst, `${path} 应是 RewardItem 嵌套实例`);
        assert.equal(inst!.overrides.get('_name'), name, `${path} 实例名`);
        const pos = inst!.overrides.get('_lpos') as { x: number; y: number };
        assert.ok(near(pos.x, x) && near(pos.y, y), `${path} 位置应为 (${x}, ${y})，实得 (${pos.x}, ${pos.y})`);
        // 图标：78×78、不裁剪（CUSTOM 尺寸下 `_isTrimmedMode=false` 才铺满品质框）
        const iconSize = inst!.childOverrides.get(ICON_UIT)?.get('_contentSize') as { width: number; height: number };
        assert.ok(iconSize && near(iconSize.width, 78) && near(iconSize.height, 78), `${path} 图标应 78×78`);
        assert.equal(inst!.childOverrides.get(ICON_SPR)?.get('_isTrimmedMode'), false, `${path} 图标不裁剪`);
        assert.equal(inst!.childOverrides.get(FRAME_SPR)?.get('_isTrimmedMode'), false, `${path} 品质框不裁剪`);
        // 数量：右下角 (44,-28)，76×30、右对齐、溢出 SHRINK，24px 粗体白字 + 深棕描边 3
        const numPos = inst!.childOverrides.get(NUM_NODE)?.get('_lpos') as { x: number; y: number };
        assert.ok(near(numPos.x, 44) && near(numPos.y, -28), `${path} 数量位置应为 (44,-28)`);
        const numBag = inst!.childOverrides.get(NUM_UIT);
        const numSize = numBag?.get('_contentSize') as { width: number; height: number };
        assert.ok(numSize && near(numSize.width, 76) && near(numSize.height, 30), `${path} 数量框应 76×30`);
        const numAnchor = numBag?.get('_anchorPoint') as { x: number; y: number };
        assert.ok(near(numAnchor.x, 1) && near(numAnchor.y, 0.5), `${path} 数量框锚点应 (1,0.5)`);
        const lab = inst!.childOverrides.get(NUM_LABEL);
        assert.equal(lab?.get('_fontSize'), 24, `${path} 数量字号 24`);
        assert.equal(lab?.get('_lineHeight'), 30, `${path} 数量行高 30`);
        assert.equal(lab?.get('_isBold'), true, `${path} 数量粗体`);
        assert.equal(lab?.get('_outlineWidth'), 3, `${path} 数量描边 3`);
        const oc = lab?.get('_outlineColor') as { r: number; g: number; b: number };
        assert.deepEqual([oc.r, oc.g, oc.b], [44, 24, 10], `${path} 数量描边色 #2C180A`);
        assert.equal(lab?.get('_horizontalAlign'), 2, `${path} 数量右对齐`);
        assert.equal(lab?.get('_overflow'), 1, `${path} 数量溢出 SHRINK`);
    }
});

// ============================================================
// E. 页面逻辑 / 调用约定（源码文本层）
// ============================================================

test('E1 LeagueTaskPage：是 PopupBase、prefabPath 大小写正确、标题取常量', () => {
    const code = readFileSync(PAGE_TS, 'utf8');
    assert.ok(code.includes('extends PopupBase'), '弹窗面板应继承 PopupBase');
    // 真机 zip 内路径大小写敏感（目录是 `League`，L 大写）
    assert.ok(code.includes("static prefabPath = 'ui/League/LeagueTask'"), 'prefabPath 写错了');
    assert.ok(code.includes('static get titleText()'), '应暴露静态标题给复用方');
    assert.ok(code.includes('LEAGUE_TEXTS.task.title'), '标题应取常量而不是写死中文字面量');
});

test('E2 ⚠️ 列表不发请求：只读缓存（`CmdTask`）+ 两个领奖请求', () => {
    const code = readFileSync(PAGE_TS, 'utf8');
    assert.ok(code.includes('this.repository.loadTask()'), '面板应通过 repository.loadTask() 取数');
    assert.ok(!/Request[A-Za-z]*Task[Ll]ist/.test(code), '联盟任务**没有**独立的列表请求（= 通用任务缓存）');
    assert.ok(code.includes('action: { kind: LeagueRewardAction.Task, resId: view.resId }'), '点「领取」应发领奖请求');
    // ⚠️ 领宝箱的请求体**只有 subType**，没有宝箱 id
    assert.ok(/kind: LeagueRewardAction\.Progress, subType: LeagueUnionTaskType\.leagueTask/.test(code),
        '领宝箱要传 `LeagueUnionTaskType.leagueTask`（不是 `view.id`）');
    assert.ok(!/requestTaskProgressReward\([^)]*view\.id/.test(code), '别把宝箱 id 塞进请求体');
});

test('E3 ⚠️ `refreshList` 无需手写 `nextPopupFrame()`（由 VirtualScrollView.start 自动消费）', () => {
    const code = readFileSync(PAGE_TS, 'utf8');
    assert.ok(!code.includes('nextPopupFrame()'), '不应再手写 nextPopupFrame()');
    assert.ok(code.includes('this.taskList.refreshList('), '没找到 `this.taskList.refreshList(`');
    assert.ok(code.includes('this.taskList.scrollToTop(false)'), '铺完应回到顶部（换页 / 重开都会留着上次的滚动位置）');
    // 行渲染回调在 onInit 里赋一次即可（`PopupBase._inited` 保证每实例只跑一次；放 onOpen 会重复）
    assert.ok(!/if \(!this\.rendererBound\)/.test(code), '`renderItemFn` 不再需要「只绑一次」门闩');
    const initEnd = code.indexOf('protected async onOpen');
    const initBody = code.slice(code.indexOf('protected onInit(): void {'), initEnd > 0 ? initEnd : undefined);
    assert.ok(initBody.includes('this.taskList.renderItemFn = '), '`renderItemFn` 要在 onInit 里赋一次');
});

test('E4 防连点 + 写后三态收口（`ok` 重读、`offline` / 其它各给提示）', () => {
    const code = readFileSync(PAGE_TS, 'utf8');
    const flow = readFileSync('assets/script/app/league/LeagueWriteFlow.ts', 'utf8');
    assert.ok(/private beginWrite\(\): boolean/.test(code), '缺 beginWrite');
    assert.ok(/if \(this\.busy\) return false;/.test(code), 'beginWrite 应先判 busy');
    assert.ok(code.includes('settleLeagueWrite(result, this.alive, () => this.reload())'),
        'afterWrite 应委托统一收口');
    assert.ok(flow.includes('if (result === NetRequestStatus.Ok)'), '统一收口应按 `ok` 重读一次');
    assert.ok(flow.includes('LEAGUE_TEXTS.tip.offline') && flow.includes('LEAGUE_TEXTS.tip.failed'),
        'offline / failed 各给一条提示，不许静默');
    // 三个意图共用页面刷新锁；领奖共用完成出口，广告保留独立 finally。
    const gates = code.match(/if \(!this\.beginWrite\(\)\) return;/g) ?? [];
    assert.equal(gates.length, 3, `三个写操作都要过防连点门，实得 ${gates.length} 处`);
    const resets = code.match(/this\.busy = false;/g) ?? [];
    assert.equal(resets.length, 3, `领奖完成、广告 finally 与关窗都要复位 busy，实得 ${resets.length} 处`);
    const watch = code.slice(code.indexOf('private async watchAd('), code.indexOf('private async onBoxClick('));
    assert.ok(/const watched = await playLeagueAd\(\);\s*\n\s*if \(!this\.alive\) return;\s*\n\s*if \(!watched\)/.test(watch),
        '广告播完先判页面存活，关页不再提示或发包');
    assert.ok(/const result = await this\.repository\.requestTaskAdvert\(view\.resId, this\);\s*\n\s*if \(!this\.alive\) return;/.test(watch),
        '广告请求回来先判页面存活再收口');
});

test('E5 宝箱点击三支 + 浮框定位（`reward.y = box.y + 105`）+ 顶部进度 472 / 页脚胶囊显隐', () => {
    const code = readFileSync(PAGE_TS, 'utf8');
    // 三支：可领取 ⇒ 发包；不可领取 ⇒ 弹浮框；已领取 ⇒ 什么都不做
    assert.ok(/view\.state === LeagueTaskBoxState\.CanReward/.test(code), '缺「可领取」分支');
    assert.ok(/view\.state === LeagueTaskBoxState\.Locked/.test(code), '缺「不可领取」分支（要弹浮框）');
    assert.ok(/kind: LeagueRewardAction\.Progress, subType: LeagueUnionTaskType\.leagueTask/.test(code));
    const boxClick = code.slice(code.indexOf('private async onBoxClick('), code.indexOf('private showReward('));
    assert.ok(boxClick.includes('this.showReward(view)'), '「不可领取」点下去要弹浮框');
    assert.ok(!/state === LeagueTaskBoxState\.Rewarded[\s\S]{0,200}request/.test(boxClick), '「已领取」不该发任何包');

    // 浮框：`box.y + 宝箱半高 + 浮框半高`
    assert.ok(/const TASK_BOX_REWARD_GAP = 105;/.test(code), '浮框间距应为 86/2 + 110/2 ≈ 98 取 105 对齐效果图');
    assert.ok(/setPosition\(new Vec3\(p\.x, p\.y \+ TASK_BOX_REWARD_GAP, p\.z\)\)/.test(code),
        '浮框要贴在「被点的那个宝箱」正上方（x 不变、y 加间距）');
    assert.ok(/rewardNode\.active = true/.test(code) && code.includes('hideReward()'), '浮框显隐要成套');

    // 浮框里的物品格也走公共 RewardItemView：render 四件套 + 数量前缀 X
    const showReward = code.slice(code.indexOf('private showReward('), code.indexOf('private hideReward('));
    assert.ok(showReward.includes('getComponent(RewardItemView)'), '浮框物品格要取公共 RewardItemView');
    assert.ok(showReward.includes('item.render({'), '浮框物品格要调 RewardItemView.render');
    assert.ok(showReward.includes('`${LEAGUE_TASK_REWARD_COUNT_PREFIX}${amount}`'), '浮框数量也要带 X 前缀');
    assert.ok(showReward.includes('framePath: this.slotFramePathOf(reward.resId)'), '浮框物品格要传品质框覆写路径');

    // 行内奖励格品质框：与商店共用 leagueTaskSlotFramePath
    const slotPath = code.slice(code.indexOf('private slotFramePathOf('), code.indexOf('private applyProgress('));
    assert.ok(slotPath.includes('leagueTaskSlotFramePath(info.quality)'), '品质框覆写走 leagueTaskSlotFramePath');
    assert.ok(slotPath.includes('snapshot.items.get(resId) ?? snapshot.resources.get(resId)'), '先查道具表再查资源表');

    assert.match(code, /requestMainJump\(this, \{ goto: view\.goto \}\)/);
    const jump = code.slice(code.indexOf('private jump('), code.indexOf('private async watchAd('));
    assert.ok(!jump.includes('this.close('), '「前往」不该顺手关掉面板');

    // 顶部里程碑进度：满宽 472（轨道 480 − 左右各 4）
    assert.ok(/const TASK_PROGRESS_FULL_WIDTH = 472;/.test(code), '顶部满宽应为 472（480 − 4×2）');
    assert.ok(code.includes('this.progressFill.node.getComponent(UITransform)')
        && code.includes('TASK_PROGRESS_FULL_WIDTH * ratio'), '进度填充按 value/max 改宽度');
    // 页脚胶囊：广告没接入隐藏整行；接入时文案用带空格的模板
    assert.ok(/this\.adNotice\.active = available/.test(code), '广告未接入时整行隐藏（别显示假的 0/0）');
    assert.ok(code.includes('fillLeagueText(LEAGUE_TEXTS.task.adTextTemplate, snapshot.adRest, snapshot.adLimit)'),
        '页脚文案应走 fillLeagueText + adRest/adLimit');
    // 宝箱贴图：按 tier 取 leagueTaskBoxArt（三档 closed/open 共 6 张）
    assert.ok(code.includes('leagueTaskBoxArt(state, tier)') && code.includes('loadArt(art, LEAGUE_ART_ROOT)'),
        '六级宝箱帧走 leagueTaskBoxArt + LEAGUE_ART_ROOT');
});

test('E6 LeagueRepository：`loadTask` 只读缓存、`progressValue = min(done, total)`、`showAd` 来自 `todayTaskAdvTimes`', () => {
    const repo = readFileSync(REPO_TS, 'utf8');
    // 取数：任务 / 宝箱两张表 + `CmdTask` 缓存 + `CmdRoleUnion`
    const at = repo.indexOf('async loadTask(');
    assert.ok(at > 0, '缺 loadTask 实现');
    const body = repo.slice(at, repo.indexOf('\n    }', at));
    for (const need of ['LEAGUE_TASK_UNION_TABLE', 'LEAGUE_TASK_PROGRESS_TABLE', 'this.readTaskCmds()',
        'buildLeagueTaskRowViews(', 'leagueTaskProgress(', 'buildLeagueTaskBoxViews(']) {
        assert.ok(body.includes(need), `loadTask 里应出现 ${need}`);
    }
    assert.ok(/progressValue: Math\.min\(done, total\)/.test(body), '老端那句 `Math.min(done, total)` 不是多余的');
    assert.ok(/progressMax: total/.test(body));
    assert.ok(/showAd: countOf\(roleUnion\?\.todayTaskAdvTimes\) <= 0/.test(body), '「显示广告」的门是 `todayTaskAdvTimes <= 0`');
    assert.ok(/adAvailable: leagueAdPlaybackAvailable/.test(body), '广告能力闸应直连 LeagueAd 能力导出');
    assert.ok(/hasRedDot: hasLeagueTaskRedDot\(/.test(body));
    assert.ok(!/Request[A-Za-z]*Task/.test(body), 'loadTask 不该发任何请求');

    // `readTaskCmds`：只读 `getTlCmdTask()`，且**不按表裁剪**
    const rcAt = repo.indexOf('private readTaskCmds(');
    assert.ok(rcAt > 0, '缺 readTaskCmds');
    const rc = repo.slice(rcAt, repo.indexOf('\n    }', rcAt));
    assert.ok(rc.includes('getTlCmdTask'), '联盟任务 = 通用任务缓存，读 `getTlCmdTask()`');
    assert.ok(rc.includes('countOf(row.count)'), 'protobuf `Long` 要走 `countOf`（直接当 number 会得到 NaN）');
    assert.ok(!rc.includes('parseTaskUnionRows'), '别在读取层按表裁剪（表热更后不必重进面板）');
    assert.ok(!/Request[A-Za-z]*Task/.test(rc), '读取层不许发包');

    // 两个领奖请求：非法参数直接 `failed`，不发空包
    const rewardAt = repo.indexOf('async requestTaskReward(');
    assert.ok(/if \(id <= 0\) return \{ status: NetRequestStatus\.Failed, rewards: \[\] \};/.test(repo.slice(rewardAt, rewardAt + 400)));
    const progressAt = repo.indexOf('async requestTaskProgressReward(');
    assert.ok(/if \(value <= 0\) return \{ status: NetRequestStatus\.Failed, rewards: \[\] \};/.test(repo.slice(progressAt, progressAt + 400)));
    assert.ok(repo.includes('RequestTaskUnionGetReward') && repo.includes('RequestTaskUnionGetProgressReward'));
});

test('E7 LeagueTaskRow：5 处显隐绝对赋值 + 红点走 `setRedDot` + 公共 RewardItemView + 满宽 194', () => {
    const row = readFileSync(ROW_TS, 'utf8');
    for (const line of [
        'this.getButton.active = canReward;',
        'this.goButton.active = undone;',
        'this.advButton.active = undone && showAd && leagueAdPlaybackAvailable;',
        'this.doneTag.active = rewarded;',
        'this.progressNode.active = !rewarded;',
    ]) {
        assert.ok(row.includes(line), `缺一句绝对赋值：${line}`);
    }
    // ① 红点与按钮可见性同源
    assert.ok(row.includes('dot.setRedDot(canReward ? 1 : 0)'), '必须用 `setRedDot()`（`RedDot.onLoad` 会压子节点）');
    // ② 只有一颗红点 @property（`BtnGo` / `BtnAdv` 不建）
    const redDotProps = [...row.matchAll(/@property\([^)]*\)\s*\n\s*(\w+)\s*:/g)]
        .map((m) => m[1])
        .filter((name) => /reddot/i.test(name));
    assert.deepEqual(redDotProps, ['getRedDot'],
        '只该有 `getRedDot` 一颗（老端从没驱动过 `btn_go` / `btn_adv` 的红点）');
    // ③ `BtnAdv` 恒灭（第三道门直接关死）
    assert.ok(row.includes('leagueAdPlaybackAvailable'), '`BtnAdv` 的可见性要过广告能力闸');
    // 进度条满宽是常量、不现算（现算会越缩越小）：轨道 202 − 左右各 4
    assert.ok(/export const LEAGUE_TASK_ROW_PROGRESS_FULL_WIDTH = 194;/.test(row));
    assert.ok(/uit\.setContentSize\(Math\.max\(LEAGUE_TASK_ROW_PROGRESS_FULL_WIDTH \* ratio, 1\), uit\.contentSize\.height\)/.test(row),
        '进度填充要按常量 × 比例改宽');
    // 奖励格统一走公共 RewardItemView（行脚本只绑壳节点，组件从嵌套实例上取）
    assert.ok(row.includes("import { RewardItemView } from '../common/RewardItemView'"), '缺 RewardItemView 导入');
    assert.ok(row.includes('this.rewardItem.getComponent(RewardItemView)')
        && row.includes('this.rewardItem1.getComponent(RewardItemView)'), 'onLoad 应解析两个 RewardItemView');
    assert.ok(/render\(\s*view: ILeagueTaskRowView \| null,\s*showAd: boolean,\s*framePathOf: \(resId: number\) => string \| undefined,?\s*\)/.test(row),
        'render 签名应为 (view, showAd, framePathOf)');
    assert.ok(row.includes('item.render({') && row.includes('framePath,'), '奖励格 render 要传 framePath 覆写品质框');
    assert.ok(row.includes("export const LEAGUE_TASK_REWARD_COUNT_PREFIX = 'X';"), '数量前缀应为大写 X（效果图 X10 / X50）');
    assert.ok(row.includes('`${LEAGUE_TASK_REWARD_COUNT_PREFIX}${amount}`'), '数量文案要带 X 前缀');
    assert.ok(row.includes('amountText: amount > 0 ?') && row.includes("''"), 'amount<=0 时数量留空');
    // 缺位整格隐藏（不显示空格）
    assert.ok(row.includes('if (!reward) {') && row.includes('slot.active = false;'), '没有奖励时整格 active=false');
    // 三颗按钮各绑一次；空槽点了不发
    assert.ok(/private bind\(\): void/.test(row) && row.includes('this.bound'));
    assert.ok(row.includes('button.node.on(Button.EventType.CLICK, handler, this)'), '按钮点击要在 onLoad 绑定');
    assert.ok(row.includes('protected onDestroy(): void') && row.includes('this.unbind(this.getButton, this.onGetClick)'),
        'onDestroy 要解绑三颗按钮');
    assert.ok(row.includes('const view = this.current;'));
});

test('E8 LeagueTaskBox：呼吸动效复刻 FGUI 过渡 `t0`，缩放挂 `Box`、销毁时停干净', () => {
    const code = readFileSync(BOX_TS, 'utf8');
    assert.ok(/const BREATH_SEGMENT_SECONDS = 0\.5;/.test(code), '每段 12 帧 @24fps = 0.5s');
    // 1 → 1.1 → 1 → 0.9 → 1，无限循环，改走 update(dt) + 纯函数
    assert.ok(/export function leagueTaskBreathScale\(elapsed: number\): number/.test(code), '缺纯函数呼吸曲线');
    assert.ok(/leagueTaskBreathScale\(this\.breathElapsed\)/.test(code), 'update 必须按纯函数写缩放');
    assert.equal(/\btween\s*\(/.test(code), false, '不再用 tween 驱动呼吸');
    // ⚠️ 缩放挂 `chest.node`（那颗宝箱图），不是本节点
    assert.ok(/const node = this\.chest \? this\.chest\.node : null;/.test(code), '缩放应挂在 Box 上（挂本节点会连带 Pill/Check/RedDot 一起脉动）');
    assert.ok(/this\.breathing = false;/.test(code), 'onDestroy 必须停呼吸驱动');
    // 三态绝对赋值
    assert.ok(code.includes('this.checkMark.active = view.state === LeagueTaskBoxState.Rewarded'), '对勾只在「已领取」页');
    assert.ok(code.includes('dot.setRedDot(view.state === LeagueTaskBoxState.CanReward ? 1 : 0)'), '宝箱红点只在「可领取」页');
    assert.ok(code.includes('this.valueLabel.string = String(view.milestone)'), '里程碑数字取自表');
    assert.ok(code.includes('if (frame && this.chest) this.chest.spriteFrame = frame'),
        '帧为 null 时**保留** prefab 静态图（不清成空白）');
    // 点击挂在 `Box` 的 cc.Button 上，出口交给宿主
    assert.ok(code.includes('this.chest.getComponent(Button)') && code.includes('button.node.on(Button.EventType.CLICK, this.onClick, this)'),
        '点击要在 onLoad 绑到 Box 的 cc.Button');
    assert.ok(code.includes('onBoxClick'), '点击出口要交给宿主（发包 / 弹浮框都不属于这一层）');
});

test('E9 入口接线：`BtnTask` 已落 + 分发到 LeagueTaskPage + 红点来源改 `task`', () => {
    const btnTask = LEAGUE_ENTRANCES.find((e) => e.node === 'BtnTask');
    assert.ok(btnTask, '入口表里没有 BtnTask');
    assert.equal(btnTask!.key, 'LayerLeagueTask');
    assert.equal(btnTask!.landed, true, 'P5 起 BtnTask 应已落地');
    assert.equal(LEAGUE_ENTRANCE_RED_DOT_SOURCE.LayerLeagueTask, 'task', '任务入口红点要接真判据');

    const page = readFileSync(LEAGUE_PAGE_TS, 'utf8');
    assert.ok(/case LeagueEntranceKey\.LayerLeagueTask:[\s\S]{0,200}void LeagueTaskPage\.open\(/.test(page),
        '入口要分发到 LeagueTaskPage.open');
    assert.ok(/import \{ LeagueTaskPage \} from '\.\/LeagueTaskPage';/.test(page), '缺 LeagueTaskPage 的 import');
    // 来源表 → 具体判据的映射（`discount` / `task` 两条真判据都要认）
    assert.ok(/function leagueEntranceRedDotOn\(/.test(page), '缺 leagueEntranceRedDotOn');
    assert.ok(/case LeagueEntranceRedDotSource\.Task: return dots\.task;/.test(page), '映射函数要认 task 来源');
    assert.ok(/case LeagueEntranceRedDotSource\.Discount: return dots\.discount;/.test(page), '映射函数要认 discount 来源');
});

test('E10 ⚠️ LeagueTaskBox.onDestroy 只能碰「还活着」的引用：不许 getComponent / off', () => {
    const code = readFileSync(BOX_TS, 'utf8');
    const m = /protected onDestroy\(\): void \{([\s\S]*?)\n    \}/.exec(code);
    assert.ok(m, '找不到 LeagueTaskBox.onDestroy');
    // ⚠️ 必须先把注释剥掉再查：这段的说明注释里**故意**写了 `Component.getComponent()`
    //    和 `off()` 来记录根因，直接 `includes()` 会误报。
    const body = m![1].split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.ok(!body.includes('getComponent'),
        'onDestroy 里不许 getComponent：`chest` 的子节点此时已先销毁，`Component.getComponent()` 内部读 `this._node` 会抛');
    assert.ok(!/\.off\(/.test(body),
        'onDestroy 里不许手动 `off()`（事件监听随节点销毁由引擎清；口径同 `LeagueDiscountPage.onDestroy`）');
    // 只读 `chest.node` 这个**可空**引用（读属性不抛），为 null 就跳过
    assert.ok(/const node = this\.chest \? this\.chest\.node : null;/.test(body),
        '要读 `chest.node` 这个可空引用，不能直接解引用（`this.chest.node` 可能已是 null）');
    assert.ok(/if \(node && node\.isValid\) node\.setScale\(1, 1, 1\);/.test(body), '停呼吸并归位要判节点有效');
    // 顺手把宿主回调摘掉（不然组件销毁后还攥着外部闭包）
    assert.ok(body.includes('this.current = null;') && body.includes('this.onBoxClick = null;'),
        'onDestroy 要把 `current` / `onBoxClick` 摘掉');
});
