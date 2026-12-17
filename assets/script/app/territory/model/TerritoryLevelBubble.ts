import { type TerritorySite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';

/**
 * 站点气泡文案的唯一来源（纯函数，零 cc）。
 *
 * 气泡与前置提示共用这一处，避免编号在不同层各拼一遍。
 */

/**
 * 异步据点的气泡文案。
 *
 * 异步据点可重复挑战，统一写 PVP 而不是关卡编号；判定必须排在编号之前。
 */
export const TERRITORY_ASYNC_PVP_BUBBLE_TEXT = 'PVP';

/**
 * 未通关 PVP 复用**玩家自己的头像**（运行时经 `ITerritoryMapRenderInput.playerPortrait` 注入）
 * 与红色九宫格气泡；通关后换成 2026-11-23 图1 的「问号徽标」。
 *
 * 🔴 这里**不钉死任何一张头像图**：早期留过一条指向旧游戏占位头像
 * （`icons/head/icon_hero_head_40018`）的常量，2026-12-09 按「删除旧游戏头像」清掉了 ——
 * 头像帧一律由渲染输入给，没有「默认图」。
 *
 * 几何（头像框 / 头像 / 等级角标的大小与落点）归 `TerritoryStation.prefab` 的
 * `LevelBubble` 子树；这里只留**随底图变化**的气泡框尺寸与头像边长，供视图刷新
 * `LevelBubble` 根节点和头像节点。
 */
export const TERRITORY_PVP_BUBBLE_WIDTH = 94;
export const TERRITORY_PVP_BUBBLE_HEIGHT = 103;
/**
 * 气泡整体视觉系数（0.9，2026-12-09 用户「整体缩小成 0.9」）。
 *
 * 🔴 **只能走节点缩放，不能改 `WIDTH/HEIGHT`**：`frame_02` 是九宫格，上下切边按 1:1 渲染、
 * 只有中段被拉伸（见下面 `TAIL_ROWS` 那段），把 94×103 换成 85×93 只会让主体变窄变矮 ——
 * 圆角、描边粗细、底部小尖角全是原像素，那不算等比缩小。
 *
 * 🔴 角标要按 `TERRITORY_PVP_BUBBLE_BADGE_SCALE` 反向补偿，否则等级圆标与数字会跟着缩到 0.9
 * （与「角标的相对位置和大小不改」相反）。
 */
export const TERRITORY_PVP_BUBBLE_SCALE = 0.9;
/** 角标（含等级数字）的反向缩放：与气泡的 0.9 相乘正好回到 1，视觉尺寸不变。 */
export const TERRITORY_PVP_BUBBLE_BADGE_SCALE = 1 / TERRITORY_PVP_BUBBLE_SCALE;
/**
 * 头像边长（69）：金框 75 内留 3px 一圈（75 − 2×3 = 69，与 `hud_avatar_frame` 的边框厚度同档）。
 *
 * 头像框尺寸**只在 prefab 里**（`LevelBubbleAvatarFrame` 75×75，中心 y=+4）：红 `frame_02` 的
 * 可见主体宽 94 ⇒ 左右各留 9.5px（94 − 75 = 19）；主体可见高 95（103 − 8px 尾巴）⇒ 上下各 10px。
 * 要再调框，先回 prefab 量这两组数，再同步这里的头像边长，别只改一边。
 */
export const TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE = 69;

/** 与左上角玩家卡同一张黄底头像框 / 等级角标（领地不另存一份图）。 */
export const TERRITORY_PVP_BUBBLE_AVATAR_FRAME_PATH = 'image/main/hud/hud_avatar_frame/spriteFrame';
export const TERRITORY_PVP_BUBBLE_LEVEL_FRAME_PATH = 'image/main/hud/hud_level_bg/spriteFrame';

/**
 * **已通关 PVP** 的「问号徽标」气泡（2026-11-23 蓝湖`塔防主界面-1` 图1）。
 *
 * 底图是 **94×103 的成品方图**（蓝底 + 底部小尖角，不再拿红 `frame_02` 九宫格拉长），
 * 中心叠一张 **74×74 的灰色盾牌问号**（稿里距顶 10、左右各 10）。整块**没有文字 / 等级角标**，
 * 所以不能用 PVP 头像气泡那套 prefab 几何（头像框 64 / 头像 54 / 角标 19 是给未通关的）。
 *
 * 提示：道具名沿用美术切片 `frame_04` / `tx_01`，但工程里 `frame_04` 已被宝箱水滴占用
 * （`TerritoryChestBubble`）⇒ 入包时改成 `pvp_clear_frame` / `pvp_clear_icon`，别按稿里编号反查。
 */
export const TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH = 'image/spawn-region/pvp_clear_frame/spriteFrame';
export const TERRITORY_PVP_CLEAR_BUBBLE_ICON_PATH = 'image/spawn-region/pvp_clear_icon/spriteFrame';
export const TERRITORY_PVP_CLEAR_BUBBLE_WIDTH = 94;
export const TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT = 103;
export const TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE = 74;
/** 稿里图标距底图上沿 10 ⇒ 图标中心在气泡根中心上方 `103/2 - 10 - 74/2 = 4.5`。 */
export const TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y =
    TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT / 2 - 10 - TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE / 2;

/**
 * 红气泡底图 `frame_02`（94×45，`SLICED` 拉成 94×103）**不是上下对称**的。
 *
 * 逐行量 `alpha > 60`：圆角主体在 raw 行 `0..36`，`37..44` 只剩一条居中的小尖角
 * （行宽从 16px 收到 6px）。九宫格的上下切边按 1:1 渲染 ⇒ 不管中间那一段被拉多长，
 * 「节点顶边 ↔ raw 0」「节点底边 ↔ raw 45」恒成立，主体可见中心恒比**节点中心**高
 * `(45 - 36 - 1) / 2 = 4px`，与气泡高度 / `borderTop` / `borderBottom` 都无关。
 *
 * 这条尾巴就是「头像没在红底里居中」的其中一笔：按节点中心摆必然整体偏下，
 * 表现是「上边一大片红、下边贴着尖角」。换底图时按 PNG 重新量这两组数。
 */
export const TERRITORY_PVP_BUBBLE_FRAME_HEIGHT = 45;
export const TERRITORY_PVP_BUBBLE_BODY_BOTTOM_ROW = 36;
export const TERRITORY_PVP_BUBBLE_TAIL_ROWS =
    TERRITORY_PVP_BUBBLE_FRAME_HEIGHT - TERRITORY_PVP_BUBBLE_BODY_BOTTOM_ROW - 1;
export const TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y = TERRITORY_PVP_BUBBLE_TAIL_ROWS / 2;

/**
 * 只取对齐需要的帧几何，不依赖 `cc`（模型层零引擎依赖）。
 */
export interface ITerritoryPortraitFrameGeometry {
    readonly originalSize?: { readonly width: number; readonly height: number } | null;
    readonly offset?: { readonly x: number; readonly y: number } | null;
}

/** 头像节点相对气泡根中心的落点（Y 向上）。 */
export interface ITerritoryPortraitPosition {
    readonly x: number;
    readonly y: number;
}

function portraitPositionOf(
    canvasWidth: number, canvasHeight: number,
    offsetX: number, offsetY: number, size: number,
): ITerritoryPortraitPosition {
    return {
        // `trim = false` ⇒ 可见区中心 = 节点中心 + offset × (size / canvas)，
        // 取负号把可见区中心搬回节点中心；再整体抬到红框主体中心。
        // 写成 `0 - ...` 而不是 `-offsetX * ...`：后者在 offset 为 0 时会产出 `-0`。
        x: 0 - offsetX * size / canvasWidth,
        y: TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y - offsetY * size / canvasHeight,
    };
}

function fallbackPortraitPosition(): ITerritoryPortraitPosition {
    // 头像图不钉死（2026-12-09 删掉旧游戏占位头像）⇒ 无帧时只补底图小尖角那一笔，
    // 不再假装某张图的 auto trim 偏移；有帧时视图传真实几何，按公式重算。
    return { x: 0, y: TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y };
}

/**
 * 缺帧时的固定落点：只有底图小尖角造成的 `+4px` 抬升（`x = 0`）。
 * 视图不再直接读它，留作版面锚点与回归判据。
 */
export const TERRITORY_PVP_BUBBLE_PORTRAIT_Y = fallbackPortraitPosition().y;

/**
 * 头像在红色气泡里的**唯一落点真源**（纯函数，零 `cc`）。
 *
 * 两笔修正缺一不可：① 底图小尖角造成的 `+4px` 抬升；② auto trim 造成的
 * `|offsetY| × size / 画布高` 补偿（换头像图后按帧几何自动重算，不写死）。
 *
 * 帧没到 / 画布尺寸非法时不产出 `NaN`，只保留底图那 `+4px`（`x = 0`）。
 */
export function territoryPvpBubblePortraitPosition(
    frame: ITerritoryPortraitFrameGeometry | null | undefined,
    size = TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE,
): ITerritoryPortraitPosition {
    const canvas = frame?.originalSize;
    const offset = frame?.offset;
    if (!canvas || !(canvas.width > 0) || !(canvas.height > 0) || !(size > 0)) {
        return fallbackPortraitPosition();
    }
    return portraitPositionOf(canvas.width, canvas.height,
        offset && Number.isFinite(offset.x) ? offset.x : 0,
        offset && Number.isFinite(offset.y) ? offset.y : 0, size);
}

/** 算文案只需要站点类型 / 是否绑了关卡，收窄到这两个字段就不必拖整个站点对象。 */
export type TerritoryBubbleSite = Pick<TerritorySite, 'type'>;

/**
 * 这一格气泡上写什么；`undefined` 表示不显示气泡。
 *
 * `asyncPvp` 写 PVP；绑了关卡写 `章节-关卡`；其余交给各自的提示。
 */
export function territoryLevelBubbleText(
    site: TerritoryBubbleSite | null | undefined,
    stage: TerritoryCampaignStage | null | undefined,
): string | undefined {
    if (site?.type === TERRITORY_SITE_TYPE.AsyncPvp) return TERRITORY_ASYNC_PVP_BUBBLE_TEXT;
    if (!stage) return undefined;
    return `${stage.chapterId}-${stage.stage}`;
}

/**
 * 装饰建筑**点击气泡**的默认展示秒数（2026-12-02：推土机 / 添加门 / 放大门）。
 *
 * 口径：「气泡默认展示 3 秒，再次点击气泡提前关闭」⇒ 3 是**自动收起**的时间，
 * 手动关闭走的是同一个出口（`TerritoryStationView.toggleDecorationBubble`），不是第二条计时器。
 */
export const TERRITORY_DECORATION_BUBBLE_SECONDS = 3;

/**
 * 说明气泡的**底图**：2026-12-03 美术新给的米白色对话气泡（黑描边 + 底部小尖角）。
 *
 * 需求原话：「点击领地装饰建筑弹出的对话使用白色的对话框」。
 *
 * 与关卡编号胶囊 `frame_03`（蓝）/ `frame_02`（红）**同尺寸 94×45、同形状**，所以
 * `MAP_MARKER_BUBBLE_HEIGHT`、气泡落点、文字基线全部不用动 —— 换的只是「哪张图」。
 * 但语义要分清：编号胶囊是**常驻**的关卡标识，这张只给「点了才弹」的说明气泡用
 * （判据在 `TerritoryStationView.renderLevelBubble` 的 `tapBubble`）。
 *
 * 底图是奶白（`#F6F2E5`），**白字等于没字** ⇒ 文字用**纯黑 + 加粗 + 不描边**，
 * 字号 / 行高 / 字重与巡逻野怪头顶那只白气泡**完全同源**（`TERRITORY_MONSTER_BUBBLE_*`，
 * 2026-12-03 口径：领地里所有「米白底对话」只有一种字）。描边在 16 号字上只会糊掉笔画，
 * 白底黑字的对比度本来就够。
 */
export const TERRITORY_DECORATION_BUBBLE_FRAME_PATH = 'image/spawn-region/decor_bubble/spriteFrame';

/**
 * 说明气泡底图的自然尺寸（94×45，与蓝胶囊一致）。
 *
 * 按原尺寸渲染，九宫格只拉中间段：高度必须等于 `MAP_MARKER_BUBBLE_HEIGHT`，
 * 否则 `applyLevelBubblePosition` 按 45 抬的高度会和实际图对不上（气泡要么扎进地块要么悬空）。
 */
export const TERRITORY_DECORATION_BUBBLE_FRAME_WIDTH = 94;
export const TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT = 45;

/**
 * 说明气泡底图的**主体 / 尖角**分界（逐行量 PNG，不是照抄 `frame_02` 的数字）。
 *
 * `alpha > 60` 逐行量 `decor_bubble.png`（94×45）：row `0..36` 是圆角主体
 * （row 36 行宽 71，已经是下边缘带圆角的那一行），row `37..44` 只剩中间那条
 * 从 16px 收到 6px 的尖角 —— 与红胶囊 `frame_02` 的分界**碰巧一样**，
 * 但两张图各量各的：换底图时这条尾巴必须重测，抄错了表现是「字整体偏下」。
 */
export const TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW = 36;

/** 尖角占掉的行数（含中间那行「既不属于主体也不属于尖角」的分界行）。 */
export const TERRITORY_DECORATION_BUBBLE_TAIL_ROWS =
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT - TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW - 1;

/**
 * 说明气泡里**文字的中心**相对气泡节点中心的抬升（地图像素）。
 *
 * 九宫格按 1:1 渲染上下切边 ⇒ 「节点顶边 ↔ raw 0」「节点底边 ↔ raw 45」恒成立，
 * 主体（raw 0..36）的可见中心就比**节点中心**高 `TAIL_ROWS / 2 = 4`。
 *
 * 🔴 不能沿用编号胶囊的 `MAP_MARKER_BADGE_TEXT_Y`（5）：那个数是给 `1-1` 这种两三个字
 * 「给小尾巴让位」手调的，而说明气泡是整句话，玩家看的是「字有没有坐在白框正中」。
 * 改用这条尾巴量出来的 4，字块中心 = 白框中心，与尾巴高低、气泡高度都无关。
 */
export const TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y =
    TERRITORY_DECORATION_BUBBLE_TAIL_ROWS / 2;

/**
 * 手调偏移（地图像素）：真机上觉得字「差一两像素」时只改这一个数。
 *
 * 与上面的**几何值**分开的原因：`BODY_CENTER_LIFT_Y` 是从 PNG 量出来的真值（改它等于改事实），
 * 而这一条是「系统字体的基线比几何中心略高」这类**字体侧**的补偿 ——
 * 混在一起写，下次换底图重测尾巴时会把人工补偿一起当成测量结果抄走。
 *
 * 正数 = 字往上抬。文字的宽度 / 撑开 / 气泡落点都不受它影响。
 */
export const TERRITORY_DECORATION_BUBBLE_TEXT_NUDGE_Y = 0;

/** 视图真正写进 `Label.node` 的那个 y：几何中心 + 手调。 */
export const TERRITORY_DECORATION_BUBBLE_TEXT_Y =
    TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y + TERRITORY_DECORATION_BUBBLE_TEXT_NUDGE_Y;

/**
 * 说明气泡的最小宽度 —— 与关卡编号胶囊同宽（88），保证「短文案不会缩成一小坨」。
 *
 * ⚠️ 不复用 `MAP_MARKER_BADGE_WIDTH`：那个常量在 `common/MapMarkerBadge`（带 `cc` 类型导入），
 * 这个模型文件要保持零引擎依赖（判据直接在 Node 里跑）。
 */
export const TERRITORY_DECORATION_BUBBLE_MIN_WIDTH = 88;

/**
 * 说明气泡的宽度上限。
 *
 * 文案是整句中文，按字宽撑开会横向跨 2~3 个格子。超过这个宽度之后九宫格拉得再长
 * 也读不清，索性截住 —— 真到那一步该改的是文案，不是气泡。
 *
 * 300 → **320**（2026-12-14 第 205 批）：策划把两道门的文案加了「战斗中」前缀
 * （`PVP-建筑.xlsx` E 列，重导后落进 `build.json`），最长一条 16 字。
 * 按 17px/字的上界估：16×17 + 左右各 16 = 304 —— 300 会把最后一个字压进 SHRINK。
 * 320 留 16px 余量，仍然只是「三个格子宽」，不改变观感口径。
 */
export const TERRITORY_DECORATION_BUBBLE_MAX_WIDTH = 320;

/** 文字左右各留的空白（两侧圆角吃掉的部分 + 一点呼吸感；字不描边，所以不用再给描边留位置）。 */
export const TERRITORY_DECORATION_BUBBLE_PADDING_X = 16;

/**
 * 按实测文本宽算气泡宽（纯函数，零 `cc`）。
 *
 * 九宫格胶囊（`frame_03`，94×45）拉伸中间段不会变形，所以宽度可以随文字走；
 * 高度恒 45（一行 20 的行高装得下）。文本量不到（0 / NaN）时退回最小宽，
 * **不产出 NaN** —— 宽度 NaN 会让 `setContentSize` 静默把节点弄成 0 尺寸。
 */
export function territoryDecorationBubbleWidth(textWidth: number): number {
    if (!(textWidth > 0) || !Number.isFinite(textWidth)) return TERRITORY_DECORATION_BUBBLE_MIN_WIDTH;
    const width = Math.ceil(textWidth + TERRITORY_DECORATION_BUBBLE_PADDING_X * 2);
    return Math.min(TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
        Math.max(TERRITORY_DECORATION_BUBBLE_MIN_WIDTH, width));
}

/**
 * 这一格该不该弹说明气泡：**只给装饰格**（没有 `site` 的随机资源格）。
 *
 * 与「木马点播」同一条边界：站点格点下去要派发战斗 / 领取，被气泡吞掉就是「点了没反应」。
 * `bubbleText` 为空 ⇒ 不弹（表里没配，退化成纯装饰）。
 */
export function territoryDecorationBubbleText(
    site: unknown,
    bubbleText: string | null | undefined,
): string {
    if (site !== null && site !== undefined) return '';
    return typeof bubbleText === 'string' ? bubbleText.trim() : '';
}
