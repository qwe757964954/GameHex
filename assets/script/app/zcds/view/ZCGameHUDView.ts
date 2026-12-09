import type { IZCBattleRenderModel } from '../application/ZCBattleRuntimeContract';
import { _decorator, Button, Color, Component, EventMouse, EventTouch, game, Graphics, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3, view, type Prefab, tween, type Tween, Widget } from 'cc';
import { ZCGameHudScoreSlot } from './ZCGameHudScoreSlot';
import { ZCGameHudPlayerRow } from './ZCGameHudPlayerRow';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { HeadArt } from '../../HeadArt';
import type { IRankSeatProfile } from '../model/ZCRankBoard';
import { type ZCOwner, ZC_MAP_ZOOM_MAX_DEFAULT, ZC_MAP_ZOOM_MIN_DEFAULT, type ZCHexConfig } from '../model/ZCMapConfig';
// 倍率区间的缺省口径只有模型层一份（`ZCMapConfig`）：HUD 侧再抄一遍 0.6 / 1.2，
// 迟早有一天两边对不上，而"哪边是对的"从表现上看不出来。
import { mapToViewX, mapToViewY, ZC_HEX_VIEW_WIDTH, ZC_HEX_VIEW_HEIGHT, ZC_MAP_PRESENTATION_SCALE, zcMapSettleScaleOf } from './ZCGameViewUtil';
import { ZCGameUiEvent } from './ZCGameHudEvents';
// 新手引导 4-3「双指捏合缩放战场」：只有玩家真的缩放成功才上报（见 `stepPinch` / 滚轮）。
import { reportGuideComplete } from '../../guide/application/GuideEvents';
import { EventMgr } from '../../../framework/event/EventMgr';
import {
    createZCUISpineBannerNode,
    destroyZCUISpineBanner,
    isZCUISpineBannerAlive,
    type IZCUISpineBannerNode,
} from './ZCUISpineBannerFx';
import { zcUiBannerClipSecondsOf } from './ZCUISpineBannerStyle';
import {
    ZC_BATTLE_START_ANIMATION,
    ZC_BATTLE_START_CENTER_OFFSET_Y,
    ZC_BATTLE_START_FALLBACK_SECONDS,
} from './ZCBattleStartStyle';
import {
    ZC_BOSS_WARNING_ANIMATION,
    ZC_BOSS_WARNING_CENTER_OFFSET_Y,
    ZC_BOSS_WARNING_FALLBACK_SECONDS,
    zcShouldPlayBossWarning,
} from './ZCBossWarningStyle';
import type { ZCDefenceWaveProgress } from '../model/ZCGameModel';
import {
    ZC_ARTIFACT_WATER_IMPACT_SECONDS,
    zcArtifactWaterFrame,
    zcArtifactWaterScale,
} from '../model/ZCArtifactWaterFx';
import { ZC_EFFECT_COLORS } from './ZCTheme';
import { ZCGameStatus, ZCUnitBattleState } from '../model/ZCGameTypes';

const { ccclass, property } = _decorator;
/**
 * HUD 神器按钮里那张图标的目标边长。
 * 神器图是 230×230 的大画布，直接塞进按钮会被 TRIMMED 撑爆。
 * 蓝湖稿：外环 119、进度环 109，中心 icon_faqi 58×66 ⇒ 收到 58（原 91 是旧 107 按钮口径）。
 */
const ARTIFACT_ICON_TARGET_SIZE = 58;

/**
 * 神器按钮「可释放」时的边缘光（2026-12-04）。
 *
 * 需求原文：「神器按钮激活…边缘发光的呼吸效果，边缘光大约 3px 循环」。
 * 「激活」= `artifactReady`（对局中 + 至少存了 1 次 + 不在冷却），与图标去灰是同一个判据 ——
 * 两处各判一套就会出现「图标亮了但光圈没亮」。呼吸只写 `UIOpacity.opacity`，路径只在尺寸变化时重画一次。
 *
 * 3px 是**描边的线宽**（内外各 1.5px），环心落在按钮外缘上：`radius = 按钮宽 / 2 + 1.5`
 * ⇒ 环外沿距按钮边 3px 处，肉眼看就是贴着底盘的一圈亮边。
 */
export const ARTIFACT_GLOW_WIDTH_PX = 3;
/** 呼吸一轮的时长（秒）。1.8s 比心跳慢、比待机快，读作「可以点了」而不是「在闪警报」。*/
export const ARTIFACT_GLOW_PERIOD_SECONDS = 1.8;
/**
 * 最暗 / 最亮的不透明度（0~255）。最暗不给 0：整圈消失再出现读作「闪烁」，不是呼吸。
 *
 * 12-07 提亮（46→120、235→255）：3px 的环在黄沙底图上、最暗那半圈几乎看不见，
 * 用户反馈「神器激活特效没有展示」。最暗抬到半透明以上，整圈始终可见、呼吸仍有 2 倍幅度。
 */
export const ARTIFACT_GLOW_MIN_OPACITY = 120;
export const ARTIFACT_GLOW_MAX_OPACITY = 255;
/** 暖金，与按钮里的黄绿进度环同一色系（纯白会在浅色地图上被吃掉）。*/
const ARTIFACT_GLOW_RGB = { r: 255, g: 226, b: 120 };

/**
 * 「神器获得一次」（×N 上涨）那一下的按钮爆发（2026-12-07 用户第 2 条）。
 *
 * 呼吸光只说明「现在能放」，说不清「刚刚到货」；×N 从 0 变 1 时补一圈从边缘外扩并淡出的黄环
 * （独立节点 `GlowBurst`，靠节点 scale 扩散、不重画路径）。时长 0.45s：比呼吸一圈短一半，
 * 读作一次「叮」，不与呼吸抢戏。
 */
export const ARTIFACT_BURST_SECONDS = 0.45;
/** 扩散终点倍率（1 = 与主光同半径，1.55 ≈ 按钮 119 扩到 184 的观感）。*/
export const ARTIFACT_BURST_SCALE = 1.55;
/** 爆发线宽（px，随节点 scale 一起放大，读作冲击波变粗变淡）。*/
export const ARTIFACT_BURST_WIDTH_PX = 5;
export const ARTIFACT_BURST_START_OPACITY = 235;

/**
 * 呼吸相位 → 不透明度（0~255，取整）。
 * `0.5 − 0.5·cos(2πt)`：`t=0` 最暗、半周期最亮、整周期回到最暗，两端速度都是 0（不会「啪」一下折返）。
 * 非有限 / 负数入参退最暗：`opacity = NaN` 会让整圈光消失且控制台零报错。
 */
export function zcArtifactGlowOpacity(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return ARTIFACT_GLOW_MIN_OPACITY;
    const phase = (elapsed % ARTIFACT_GLOW_PERIOD_SECONDS) / ARTIFACT_GLOW_PERIOD_SECONDS;
    const wave = 0.5 - 0.5 * Math.cos(Math.PI * 2 * phase);
    return Math.round(ARTIFACT_GLOW_MIN_OPACITY + (ARTIFACT_GLOW_MAX_OPACITY - ARTIFACT_GLOW_MIN_OPACITY) * wave);
}

/**
 * 爆发进度 → 不透明度（0~255，取整）。二次衰减：前 1/3 段还亮着，收尾干净落地。
 * 越界 / 负数一律 0（没在爆发 ⇒ 不亮），NaN 同理 —— 否则整圈光会卡在常量值上。
 */
export function zcArtifactBurstOpacity(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ARTIFACT_BURST_SECONDS) return 0;
    const progress = elapsed / ARTIFACT_BURST_SECONDS;
    return Math.round(ARTIFACT_BURST_START_OPACITY * (1 - progress) * (1 - progress));
}

/** 爆发进度 → 节点缩放倍率。ease-out：起手快、末端几乎不动，读作一圈冲击波推开。 */
export function zcArtifactBurstScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 1;
    const progress = Math.min(1, elapsed / ARTIFACT_BURST_SECONDS);
    const eased = 1 - (1 - progress) * (1 - progress);
    return 1 + (ARTIFACT_BURST_SCALE - 1) * eased;
}

/**
 * 「金币不足」反馈：金币图标跳动 + 数字闪红（`flashInsufficientGold`）。
 * 口径：图标放大缩小伴随轻微 1~2px 位移，数字红色闪烁。导出这几个值给用例读，别把魔法数钉进断言。
 * 位移调大到 6px 以上就变成整条金币栏在抖，与需求不符。
 */
export const ZC_GOLD_DENY_LIFT_PIXELS = 2;
/** 弹跳峰值倍率；第二拍按 0.8 收，读起来才是「跳了两下」而不是一次长吸气。*/
export const ZC_GOLD_DENY_POP_SCALE = 1.35;
/** 图标两拍弹跳的总时长（秒）。*/
const ZC_GOLD_DENY_BOUNCE_SECONDS = 0.36;
/** 数字闪红的翻转次数；必须是偶数 —— 收尾那一下才能落回原色，不留一块红字在屏幕上。*/
const ZC_GOLD_DENY_FLASH_STEPS = 6;
/** 每次翻转的间隔（秒）；`STEPS × STEP` 应与弹跳时长同量级，两段表现才是一条整体。*/
const ZC_GOLD_DENY_FLASH_STEP_SECONDS = 0.06;

/** 闪红用的红。与地块价格的 `ZCHexView.INSUFFICIENT_GOLD_COLOR` 同色： 同一件「钱不够」在棋盘和金币栏上的红必须是同一个，否则玩家会读成两种状况。 */
const ZC_GOLD_DENY_LABEL_COLOR = ZC_EFFECT_COLORS.goldDenyLabel;

/**
 * 「镜头一键复位」后，我方主城相对视口中心的下移量（px）。
 * 需求：「回到初始点位，主城位于中心点下方 100px」；屏幕 y 轴向上为正 ⇒ 主城落在 `(0, -100)`。
 * 单位是屏幕像素、不乘镜头倍率 —— 否则越放大主城越往下，越放大越找不着家。
 */
export const ZC_MAP_HOME_CENTER_OFFSET_Y = 100;

/**
 * 滚轮缩放每格踩下去的倍率增量（新倍率 = 当前倍率 × (1 ± STEP)）。 
 * 触摸端走双指缩放；这一支专供桌面预览 / PC 端 —— 没有它， 编辑器里验证「每个地图自己的最大 / 最小倍率」只能靠改代码。
 */
const ZC_MAP_ZOOM_WHEEL_STEP = 0.12;

/**
 * HUD 只派发意图事件（{@link ZCGameUiEvent}，在 {@link events} 上 `emit`）；
 * 页面打开、撤退确认与对局结算一律由控制器 `ZCGame` 订阅后处理。
*/

/** 对应 ZCGameHUD.prefab：地图 / 顶部四格与计时 / 左侧四行玩家 / 底部信息 / 右侧功能按钮。*/
@ccclass('ZCGameHUDView')
export class ZCGameHUDView extends Component {
    
    /** 拖动边界相对整盘包围盒的余量（四周留白）。*/
    private static readonly MAP_EDGE_MARGIN_X = 80;
    private static readonly MAP_EDGE_MARGIN_Y = 230;
    /** 全景缩放时视口四周留白。*/
    private static readonly MAP_OVERVIEW_PADDING = 36;
    /** 开局全景停留时长。*/
    private static readonly MAP_OVERVIEW_HOLD_SECONDS = 0.45;
    /** 开局镜头放大时长。*/
    private static readonly MAP_ZOOM_DURATION_SECONDS = 0.9;
    /** 结算镜头拉远时长。*/
    private static readonly MAP_SETTLEMENT_ZOOM_SECONDS = 0.55;
    /**
     * 神器全屏演出的镜头：拉到最高档 / 落回初始档各用一段。
     * 比开局的 0.9s 短一档 —— 玩家刚点下技能就要看到战场，慢镜头会被读成卡顿。
     */
    private static readonly MAP_ARTIFACT_ZOOM_SECONDS = 0.45;
    /**
     * 神器扣血飘字播完的等待（秒）。
     *
     * 与 `ZCGameModel.FLOAT_TEXT_DAMAGE_SECONDS`（0.85s）同值：扣血是特效最后一拍才结算的
     * （`artifactPendingAt` = 点击 + `ZC_ARTIFACT_WATER_IMPACT_SECONDS`），飘字还要再走 0.85s。
     * 血条掉血拖尾只有 0.13s（`HEALTH_BAR_DAMAGE_TRAIL_SECONDS`），已被它覆盖。
     * 两处必须一起改：`tests/zcds-hud.test.ts` 有一条守卫读模型源码比对。
     */
    private static readonly MAP_ARTIFACT_IMPACT_TEXT_SECONDS = 0.85;

    // 必填引用由 `ZCGameHUD.prefab` 提供；缺绑定应在使用时尽早暴露。
    @property({ type: ScrollView, group: '地图', tooltip: 'MapScrollView；对局期间由 HUD 统一处理二维拖动' })
    mapScrollView: ScrollView = null!;
    @property({ type: Node, group: '地图', tooltip: 'MapScrollView/view：裁切和触摸区域' })
    mapViewport: Node = null!;
    @property({ type: Node, group: '地图', tooltip: 'MapScrollView/view/content：地块、单位和城墙挂载点' })
    mapLayer: Node = null!;
    /**
     * `MapScrollView/view/content/Background` 那张铺底图。
     * 原来在 `fitMapBackground` 里按名字 `getChildByName('Background')` 取 —— 那是每帧都跑的路径
     * （`applyMapOffset` 每次拖动都会调），字符串查表且找不到就抛；按名找节点本工程早已禁用。
     * 改成 prefab 绑定后取不到就是 prefab 错，在绑定层就炸。
     */
    @property({ type: Node, group: '地图', tooltip: 'MapScrollView/view/content/Background：铺底大图，按全景倍率 cover 铺满' })
    mapBackground: Node = null!;

    // 顶部四格（设计稿「多队伍」）：逐席位显示地块数；地块数 = 0 视为该玩家已战斗结束 ⇒ 显示红 X。
    //  用四个独立 `@property` 而不是 `[ZCGameHudScoreSlot]` 数组 —— MCP 设不了数组属性
    //   （旧版 Cocos MCP 的已知缺陷：传单值会把数组写坏成 `{__id__:N}`）。
    @property({ type: Layout, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout：居中的分数格排列' })
    scoreLayout: Layout = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score1：第 1 席地块数' })
    scoreSlot1: ZCGameHudScoreSlot = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score2：第 2 席地块数' })
    scoreSlot2: ZCGameHudScoreSlot = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score3：第 3 席地块数' })
    scoreSlot3: ZCGameHudScoreSlot = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score4：第 4 席地块数' })
    scoreSlot4: ZCGameHudScoreSlot = null!;
    @property({ type: Label, group: '顶部信息', tooltip: 'TopInfoPanel/time/timeLab：剩余时间 mm:ss' })
    timeLabel: Label = null!;

    // 左侧玩家列表（设计稿「多队伍」）：逐席位显示圆盘 / 头像 / 名字 / 兵力 / buff×2。
    // 走虚拟列表：条目统一 308×88，圆盘与头像的尺寸、名字颜色都由条目脚本按 `owner` 现取
    // （设计稿我方那一行更大）。这样人数 2~4 变化时不用改 prefab 结构。
    @property({ type: VirtualScrollView, group: '玩家列表', tooltip: 'PlayerList：左侧玩家列表（纵向虚拟列表）' })
    playerList: VirtualScrollView = null!;

    /**
     * 金币栏面板本体（`BottomInfoPanel/CoinPanel`）：中立资源金币粒子的飞行落点。
     * `ZCGameRenderWorld` 把它的世界坐标换算成全屏层局部坐标后传给 `ZCNeutralRewardFx`。
     * 取整个面板而不是 `GoldLabel` / `coin` 子图标：面板中心才是「金币栏」的视觉重心。
     * 必须绑在 prefab 上：绑不到就是 `null` ⇒ 金币飞行整条不播、零报错。
     */
    @property({ type: Node, group: '底部信息', tooltip: 'BottomInfoPanel/CoinPanel：金币栏面板，中立资源金币飞行的落点' })
    coinPanel: Node = null!;
    @property({ type: Node, group: '底部信息', tooltip: 'BottomInfoPanel/CoinPanel/coin：金币图标，金币不足时跳动' })
    goldIcon: Node = null!;
    @property({ type: Label, group: '底部信息', tooltip: 'BottomInfoPanel/CoinPanel/GoldLabel：只显示金币数' })
    goldLabel: Label = null!;
    @property({ type: Button, group: '底部信息', tooltip: 'BottomInfoPanel/ArtifactButton' })
    artifactButton: Button = null!;
    @property({ type: Sprite, group: '底部信息', tooltip: 'ArtifactButton/ArtifactIcon：不可释放时置灰' })
    artifactIcon: Sprite = null!;
    @property({ type: Sprite, group: '底部信息', tooltip: 'ArtifactButton/ArtifactChargeFill：充能进度环' })
    artifactProgress: Sprite = null!;
    @property({ type: Label, group: '底部信息', tooltip: 'ArtifactButton/ArtifactCountLabel：已存次数 ×N' })
    artifactCountLabel: Label = null!;
    @property({ type: Graphics, group: '底部信息', tooltip: 'ArtifactButton/Glow：可释放时的 3px 边缘光（运行时画圆环）' })
    artifactGlow: Graphics = null!;
    @property({ type: UIOpacity, group: '底部信息', tooltip: 'ArtifactButton/Glow 的 UIOpacity：呼吸只改它' })
    artifactGlowOpacity: UIOpacity = null!;
    @property({ type: Graphics, group: '底部信息', tooltip: 'ArtifactButton/GlowBurst：拿到一次次数时的扩散光环（运行时画圆环）' })
    artifactBurst: Graphics = null!;
    @property({ type: UIOpacity, group: '底部信息', tooltip: 'ArtifactButton/GlowBurst 的 UIOpacity：爆发淡出只改它' })
    artifactBurstOpacity: UIOpacity = null!;

    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/RankBtn' })
    rankButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/ZhiNanBtn' })
    guideButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/HurtBtn' })
    damageButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/RunAwayBtn：不等同于重开' })
    retreatButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/ResetCameraBtn：镜头一键复位到初始点位' })
    resetCameraButton: Button = null!;

    // 选点阶段要整体收起的三个面板。原来按名字 `getChildByName` 找 —— 名字写错或节点改名
    // 会静默什么都不发生（面板照样盖在棋盘上），改成 prefab 绑定后缺一个就尽早炸。
    @property({ type: Node, group: '选点收起', tooltip: 'TopInfoPanel：选点阶段整体隐藏' })
    topInfoPanel: Node = null!;
    @property({ type: Node, group: '选点收起', tooltip: 'BottomInfoPanel：选点阶段整体隐藏' })
    bottomInfoPanel: Node = null!;
    @property({ type: Node, group: '选点收起', tooltip: 'leftPanel：选点阶段整体隐藏' })
    leftPanel: Node = null!;

    /** 本局席位档案（键 = 席位序，与 `ZC_OWNER_ORDER` 一致）；由 `setSeatProfiles` 注入。*/
    private seatProfiles: Map<ZCOwner, IRankSeatProfile> = new Map();
    /** 已加载好的头像帧（按席位）。异步填；没到位就是 null（保留空白框，不清空）。*/
    private readonly headFrames: Map<ZCOwner, SpriteFrame> = new Map();
    /** 本局席位序（左侧列表第 i 条 ↔ `rowOwners[i]`）；由 `paintPlayerRows` 维护。*/
    private rowOwners: readonly ZCOwner[] = [];
    /** 兵力文案取值函数；`null` = 这一局还没有兵力数据（选点阶段）。*/
    private rowUnitTextOf: ((owner: ZCOwner, index: number) => string | null) | null = null;
    /**
     * 「该席位是否已被击杀」取值函数；`null` = 还不知道（选点阶段）⇒ 四行都不压黑。 
     * 判据与顶部四格的「红 X」同源：`territoryCountOf(owner) <= 0`，即地块清零 = 出局。
     */
    private rowDeadOf: ((owner: ZCOwner, index: number) => boolean) | null = null;
    /**
     * 是否收起玩家行的基础信息（名字 / 头像 / 兵力），由 `render` 按局型置位。
     *
 * 守城（塔防）局为 `true`（用户）：那一局只关心波次与首领，左侧不该再出现
     * PVP 席位那一套「谁是谁、兵力 14/100」。选点阶段与匹配局仍为 `false`。
    */
    private hidePlayerBasicInfo = false;
    /**
     * 是否处于选点阶段。
     *
     * `render()` 现在也会开关 `topInfoPanel`（守城局整个收起），所以必须记住这个模式 ——
     * 否则选点期间任何一次整帧渲染都会把刚藏起来的顶栏又打开（`setSpawnSelectionMode` 白做）。
    */
    private spawnSelectionMode = false;
    private mapOffsetX = 0;
    private mapOffsetY = 0;
    /**
     * 开局镜头的落点（视图坐标，一般是我方主城那一格）；`null` = 整盘中心。
     * 一律落包围盒中心时，3 / 4 人图上那块中心落在几块领地之间的中立空白处，开局第一眼看到的是别人的地界。
     * 走 `ZCGameViewUtil.buildPlayerHomeFocus` 从地图配置取，人数多少都取 `homes[0]`。
     */
    private mapFocus: { x: number; y: number } | null = null;
    /**
     * 本局地图配置的镜头倍率区间（由 `ZCGame` 用 `setMapZoomRange` 注入）。
     *
     * 缺省口径取模型层的 `ZC_MAP_ZOOM_*_DEFAULT`（= 没有 `zoomMin / zoomMax` 的地图用什么倍率），
     * 所以这里不写死 0.6 / 1.2。
    */
    private mapZoomMin = ZC_MAP_ZOOM_MIN_DEFAULT;
    private mapZoomMax = ZC_MAP_ZOOM_MAX_DEFAULT;
    /** 双指缩放的参照指间距（px）；0 = 还没成对（单指 / 收指了）。*/
    private pinchStartDistance = 0;
    /** 双指刚成对那一刻的倍率（缩放基准）。用"落指时的倍率"而不是"上一帧倍率"：后者会累积漂移。*/
    private pinchStartScale = ZC_MAP_PRESENTATION_SCALE;
    /** 视口 `UITransform` 的缓存，见 `mapViewportTransform`。*/
    private viewportTransform: UITransform | null = null;
    private mapDragDistance = 0;
    private mapDragMoved = false;
    private mapIntroPlayed = false;
    private mapIntroPlaying = false;
    private mapIntroTween: Tween<Node> | null = null;
    /**
     * 新手引导战场教学（4-3 / 4-4）把镜头按在全景：`true` = 现在停在「看全局」那一拍，
     * 等引导放行才推回对局机位（见 {@link setTutorialCamera}）。
     */
    private tutorialCameraHeld = false;
    /**
     * 镜头是否正停在全景、还没开始推镜头 —— 「对局开始特效」唯一的可播窗口。
     * 骨架异步加载，常在 `playMapIntro` 之后几帧才到货，所以要留着这个窗口等它（见 `setBattleStartEffect`）。
     */
    private mapIntroHolding = false;
    /** 本局开局特效预制体；`ZCGame` 异步注入，没到货就跳过。*/
    private battleStartPrefab: Prefab | null = null;
    private battleStartBanner: IZCUISpineBannerNode | null = null;
    /** 本局是否已经播过（一局只播一次；`playMapIntro` 重跑会复位）。*/
    private battleStartPlayed = false;
    /**
     * 塔防 BOSS 波预警：预制体、正在播的那条、以及「上次播过的波 id」。
     *
     * 与开局横幅不同的地方只有一个判据来源 —— 那条靠镜头的停留窗，这条靠每帧的
     * `defenceWaveProgress`（见 {@link playBossWarningEffect} / `ZCBossWarningStyle`）。
     */
    private bossWarningPrefab: Prefab | null = null;
    private bossWarningBanner: IZCUISpineBannerNode | null = null;
    /** 上一次播过预警的 `currentWaveId`；同一波只播一次（多段 BOSS 也各播各的）。*/
    private bossWarningWaveId: number | null = null;
    /** 最近一帧的波次进度：预制体异步到货时用它补播（BOSS 波可能比 prefab 先到）。*/
    private bossWarningProgress: Readonly<ZCDefenceWaveProgress> | null = null;
    /**
     * 神器「希瓦的守护」（69001）点击使用时那颗全屏水浪。
     *
     * 壳（尺寸 / 锚点 / 设计基准缩放）在 `神器水浪全屏特效.prefab` 里，35 帧由这里按
     * `zcArtifactWaterFrame` 逐帧换 `spriteFrame`（见 {@link playArtifactWater}）。
     */
    private artifactWaterPrefab: Prefab | null = null;
    private artifactWaterFrames: readonly SpriteFrame[] = [];
    /** 正在播的那一层。`startedAt` 取 `game.totalTime / 1000`（毫秒 ⇒ 秒），暂停不打断它。*/
    private artifactWaterFx: { node: Node; sprite: Sprite; startedAt: number } | null = null;
    private settlementOverviewTween: Tween<Node> | null = null;
    private settlementOverviewRequested = false;
    private settlementOverviewDone = false;
    /**
     * 神器演出的镜头（拉到最高档 → 停 → 落回初始档）。
     * `busy` 从点击一直覆盖到回落落地：中途玩家拖动 / 捏合要全部吞掉，
     * 否则手指和 tween 会同时写 `mapLayer.scale`，镜头当场抖一下。
     */
    private artifactCameraTween: Tween<Node> | null = null;
    private artifactCameraBusy = false;
    private artifactReady = false;
    /** 边缘光呼吸：是否在跑、起表后的累计秒数、上一次写进 UIOpacity 的值（同值不写，省一次标脏）。*/
    private artifactGlowActive = false;
    private artifactGlowClock = 0;
    private artifactGlowApplied = -1;
    /** 已经画过的那圈环的「半径 + 线宽」签名；按钮尺寸不变就只画一次。*/
    private artifactGlowDrawnKey = '';
    /**
     * 神器「拿到一次」的爆发（×N 上涨那一拍）：累计时钟（update 一直推进）、起演时刻、上次写进 UIOpacity 的值。
     * 时钟独立于 `artifactGlowClock` —— 呼吸在不可释放时是停的，爆发不能被它带着一起停。
     */
    private artifactClock = 0;
    private artifactBurstStartedAt: number | null = null;
    private artifactBurstApplied = -1;
    /** 上一拍看到的 ×N（`null` = 还没写过）；只在「这次比上次多」时播爆发，不是每帧都播。*/
    private artifactUsesApplied: number | null = null;
    private playing = true;
    /** 金币栏「钱不够」反馈的句柄与静止态快照（首次触发时抓一次，见 `flashInsufficientGold`）。*/
    private goldDenyBounceTween: Tween<Node> | null = null;
    private goldDenyFlashStep = 0;
    private goldDenyIconRestPos: Vec3 | null = null;
    private goldDenyLabelRestColor: Color | null = null;

    get dragMoved(): boolean { return this.mapDragMoved; }

    /**
     * 结算镜头是否已经拉远到位。 
     * 结算扫场要等它 —— 玩家可能刚把视角拖到角落，直接在原视角上逐格变色的话， 半张棋盘还在屏幕外，等于没看到"整盘归了胜利方"。
     */
    get settlementOverviewSettled(): boolean { return this.settlementOverviewDone; }

    /** 镜头正在动（开局入场 / 结算拉远 / 神器演出）：期间要吞掉棋盘拖动，别让两段动画抢 mapLayer。*/
    private get mapCameraBusy(): boolean {
        return this.mapIntroPlaying
            || this.artifactCameraBusy
            || (this.settlementOverviewRequested && !this.settlementOverviewDone);
    }

    /**
     * 指定开局镜头的落点（视图坐标）。
     *
     * 由 `ZCGame` 用本局地图配置算出（`buildPlayerHomeFocus`）后注入；`null` = 整盘中心。
     * 必须在 `initialize` 之前给 —— `initialize` 里的入场镜头就是按这个落点收尾的。
    */
    setMapFocus(focus: { x: number; y: number } | null): void {
        this.mapFocus = focus;
    }

    /**
     * 注入本局地图配置的镜头倍率区间（需求：「每个地图配置对应的最大和最小倍率」）。
     * 真源是地图 JSON 的 `zoomMin / zoomMax`（`ZCMapConfig.resolveZCMapZoom`），HUD 只当相机约束。
     * 与 `setMapFocus` 一样要在 `initialize` 之前给 —— `mapSettleScale` 就是拿这个区间夹出来的。
     * 上下限颠倒时就地纠正、不抛：模型层已在配置期拦死，走到这里的只可能是注入顺序问题。
     */
    setMapZoomRange(min: number, max: number): void {
        this.mapZoomMin = Math.min(min, max);
        this.mapZoomMax = Math.max(min, max);
        // 上一局的倍率（或默认机位 1）可能落在本图区间之外，注入时立刻夹回来。
        this.applyMapZoom(Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE);
    }

    /**
     * 镜头一键复位（需求：「镜头一键复位，回到初始点位，主城位于中心点下方100px」）。
     *
     * 刻意不做补间：「一键复位」要的是秒回；补间的话又得多一个忙标记去和入场 / 结算镜头
     * 抢 `mapLayer`，收益只是 0.2 秒的顺滑。所以直接停掉在跑的镜头 tween，一次性写到位。
    */
    resetCamera(): void {
        // 复位时手指可能还按着，把双指参照清掉，免得松手前的那点位移立刻又缩一次。
        this.pinchStartDistance = 0;
        this.resetMapPosition();
    }

    /**
     * 支持重复初始化（重复调用只重设渲染状态与镜头）。
     * 事件监听不在这里绑：视图按钮在 `onLoad` 一次性绑完（`cc.Node` 监听挂在 EventTarget 上，失活不掉），
     * 控制器侧订阅统一在 `ZCGame.bindUiEvents`，视图不持有任何回调、只 `emit` 意图。
     */
    initialize(options?: { deferMapIntro?: boolean }): void {
        // 复用同一个 HUD 实例开下一局：先把金币栏反馈落回静止态，再丢掉静止态缓存 ——
        // 上一局抓到的坐标 / 颜色对本局不再可信（同一 prefab 重排过就该重抓）。
        this.stopGoldDenyFx();
        this.goldDenyIconRestPos = null;
        this.goldDenyLabelRestColor = null;
        // 同一个 HUD 实例复用开下一局：视口是同一套 prefab 节点，但缓存留到下局没有意义
        // （而且万一换了视口节点，缓存里的旧 `UITransform` 会让全景倍率算在旧尺寸上）。
        this.viewportTransform = null;
        // 条目数据回填只设一次（重复赋值同一函数幂等）；它不是事件监听，不参与 7.2 的绑定时机约束。
        //  必须 `.bind(this)`：`VScrollView` 侧是 `this.renderItemFn(node, i)` 的方法调用语法
        //    ⇒ 不绑的话函数内 `this` 会是 VScrollView，`this.rowOwners` 读到 undefined 直接崩。
        this.playerList.renderItemFn = this.fillPlayerRow.bind(this);
        this.resetMapPosition();
        if (options && options.deferMapIntro) this.showSpawnSelectionMap();
        else if (!this.mapIntroPlayed) this.playMapIntro();
        this.updateButtons();
    }

    /** 选点时只保留棋盘，把正式对局 HUD 的顶部、底部和左侧按钮暂时藏起。*/
    setSpawnSelectionMode(active: boolean): void {
        this.spawnSelectionMode = active;
        const hide = !active;
        this.topInfoPanel.active = hide;
        this.bottomInfoPanel.active = hide;
        this.leftPanel.active = hide;
        if (active) this.showSpawnSelectionMap();
        else {
            this.mapIntroPlayed = false;
            this.playMapIntro();
        }
    }

    private showSpawnSelectionMap(): void {
        if (this.mapIntroTween) {
            this.mapIntroTween.stop();
            this.mapIntroTween = null;
        }
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        const scale = this.mapOverviewScale;
        const center = this.mapCenterAtScale(scale);
        this.mapLayer.setScale(scale, scale, 1);
        this.mapLayer.setPosition(center.x, center.y, 0);
        this.mapOffsetX = center.x;
        this.mapOffsetY = center.y;
        this.clearDrag();
    }

    /**
     * 结算镜头：把镜头从当前位置平滑拉远到「整盘可见并居中」，播完就停在那儿 （不像开局入场那样再 zoom 回游戏倍率 —— 结算要的就是一直在全局视角上看完整盘变色）。
     *  幂等：`update` 的结算分支每帧都会调，已经起过一次就忽略。
     */
    startSettlementOverview(): void {
        if (this.settlementOverviewRequested) return;
        this.settlementOverviewRequested = true;
        this.settlementOverviewDone = false;
        // 神器演出还没落回来（2.3s 的窗口比一局结束更短，长局也可能撞上）：先收掉它，
        // 否则结算拉远和神器回落两条 tween 同时写 mapLayer。
        this.stopArtifactCamera();
        // 开局入场可能还没播完（短局 + 手快）；停掉它，否则两个 tween 同时写 mapLayer。
        if (this.mapIntroTween) {
            this.mapIntroTween.stop();
            this.mapIntroTween = null;
        }
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        const scale = this.mapOverviewScale;
        const center = this.mapCenterAtScale(scale);
        this.clearDrag();
        this.settlementOverviewTween = tween(this.mapLayer)
            .to(ZCGameHUDView.MAP_SETTLEMENT_ZOOM_SECONDS, {
                scale: new Vec3(scale, scale, 1),
                position: new Vec3(center.x, center.y, 0),
            }, { easing: 'quadInOut' })
            .call(() => {
                this.settlementOverviewTween = null;
                this.settlementOverviewDone = true;
                this.mapOffsetX = center.x;
                this.mapOffsetY = center.y;
                this.clearDrag();
            })
            .start();
    }

    /**
     * 注入本局全部席位档案（2~4 席）。名字与头像都从这里取。
     * 头像必须走 `HeadArt.loadHeadFrame`：`headKey` 是角色 id（如 `70001`），要先经 `head` 表翻成图标名，直接拼 `icons/head/<id>` 会报 `Bundle resources doesn't contain ...`。
     * 必须自己把四行刷出来：自选主城局在选点阶段 `ZCGame.update` 会提前 return、`render` 一次都不跑，只存不画的话左侧永远停在 prefab 默认态。
     * 席位序 = `Map` 插入序，与 `model.owners` 同序。
     */
    setSeatProfiles(
        profiles: Map<ZCOwner, IRankSeatProfile>,
        loadHeadFrame: (avatarId: string) => Promise<SpriteFrame | null> = (avatarId) => HeadArt.loadHeadFrame(avatarId),
    ): void {
        this.seatProfiles = profiles;
        const owners = Array.from(profiles.keys());
        this.paintPlayerRows(owners);
        for (const [owner, profile] of profiles) {
            if (!profile.headKey || this.headFrames.has(owner)) continue;
            void loadHeadFrame(profile.headKey).then((frame) => {
                if (!this.isValid) return;
                if (frame) this.headFrames.set(owner, frame);
                // 头像异步到货：选点阶段没有"下一帧 render"，得在这里补刷一次；
                // 对局阶段多刷这一次无害（下一帧 `render` 会写成同样的值）。
                //  用 `repaintPlayerRows` 而不是 `paintPlayerRows` —— 后者会把兵力取值函数
                // 重置成 null，对局中会把兵力文字抹掉一小会儿。
                this.repaintPlayerRows();
            });
        }
    }

    /**
     * 只刷左侧四行玩家 —— 不依赖 `model`。
     * 这样选点阶段（`this.model` 都还没建）也能把玩家显示出来；对局阶段由 `render` 每 0.15 秒调一次。
     * @param owners 席位序（第 i 行 ↔ `owners[i]`）
     * @param unitTextOf 兵力文案，缺省 ⇒ 四行兵力整组收掉；@param deadOf 是否已被击杀，缺省 ⇒ 都不压黑
     */
    private paintPlayerRows(
        owners: readonly ZCOwner[],
        unitTextOf?: (owner: ZCOwner, index: number) => string | null,
        deadOf?: (owner: ZCOwner, index: number) => boolean,
    ): void {
        this.rowOwners = owners;
        this.rowUnitTextOf = unitTextOf ?? null;
        this.rowDeadOf = deadOf ?? null;
        this.repaintPlayerRows();
        //  规则 86：虚拟列表的槽位在它自己的 `start()` 里建，而 `createGame` 里的
        // `setSeatProfiles` 早于 `start()`；选点阶段之后又不会再有人调 `render`
        // ⇒ 这里补一次「下一帧」的重刷（先 `unschedule` 防重复排程）。
        this.unschedule(this.repaintPlayerRows);
        this.scheduleOnce(this.repaintPlayerRows, 0);
    }

/** 按当前缓存重设条数并逐条填充（槽位已建时立即生效）。*/
private repaintPlayerRows(): void {
        const list = this.playerList;
        if (!list.isValid) return;
        if (list.totalCount !== this.rowOwners.length) list.setTotalCount(this.rowOwners.length);
        for (let i = 0; i < this.rowOwners.length; i++) {
            const node = list.getItemByIndex(i);
            if (node) this.fillPlayerRow(node, i);
        }
    }

/** 填一条。虚拟列表的 `renderItemFn` 参数序是 `(node, index)`（别写反）。*/
private fillPlayerRow(node: Node, index: number): void {
        const owner = this.rowOwners[index];
        if (!owner) return;
        const row = node.getComponent(ZCGameHudPlayerRow);
        if (!row) return;
        const profile = this.seatProfiles.get(owner);
        const unitText = this.rowUnitTextOf ? this.rowUnitTextOf(owner, index) : null;
        const dead = this.rowDeadOf ? this.rowDeadOf(owner, index) : false;
        row.render({
            owner,
            name: profile ? profile.name : '',
            head: this.headFrames.get(owner) ?? null,
            unitText,
            basicInfoVisible: !this.hidePlayerBasicInfo,
            buffA: null,
            buffB: null,
            dead,
        });
    }

    render(model: IZCBattleRenderModel): void {
        const state = model.snapshot;
        const defence = model.defenceWaveProgress;
        //  BOSS 波来袭预警：守城局每帧问一次，按 `currentWaveId` 去重（见 `playBossWarningEffect`）。
        //  🔴 放在这里而不是模型的事件队列里：波次进度本来就是每帧给的 HUD 状态，
        //  再走一条一次性事件队列就要额外处理"存档恢复 / 中途重进"的补播，反而更容易漏。
        this.bossWarningProgress = defence;
        this.playBossWarningEffect();
        // 守城（塔防）局：顶部信息带（计时 + 四格）整体收起 —— 蓝湖「BOSS」稿那一帧只有左上角的首领条，
        // 而首领条（`ZCBossPanel`，由 `ZCGame` 实例化）高 173px、居中的四格会与它重叠。
        this.topInfoPanel.active = defence === null && !this.spawnSelectionMode;
        const remainingSeconds = model.remainingSeconds;
        if (remainingSeconds !== null) {
            const seconds = Math.max(0, Math.ceil(remainingSeconds));
            this.timeLabel.string = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
        } else {
            this.timeLabel.string = '';
        }
        this.goldLabel.string = String(Math.max(0, Math.floor(state.playerGold)));
        // 顶部四格：逐席位显示地块数。地块数 = 0 ⇒ 该玩家已战斗结束（数字收掉、红 X 亮起）。
        // 席位不足 4 个（2~3 人局）时把多余的格整体关掉。
        const slots: (ZCGameHudScoreSlot | null)[] = [
            this.scoreSlot1, this.scoreSlot2, this.scoreSlot3, this.scoreSlot4,
        ];
        // 先数一遍各席地块数，才能判「谁领先」——领先格由 Layout 按 110×77 排列。
        const counts: number[] = [];
        let layoutDirty = false;
        for (let i = 0; i < slots.length; i++) {
            const owner = model.owners[i];
            counts.push(owner ? model.territoryCountOf(owner) : 0);
        }
        // 唯一领先才放大：并列第一（开局常见 1:1:1）时全都不放大，
        // 否则四格齐刷刷变大会失去「领先」的表达力。
        const top = counts.length ? Math.max(...counts) : 0;
        const topCount = counts.filter((count) => count === top).length;
        const leadIndex = top > 0 && topCount === 1 ? counts.indexOf(top) : -1;
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            if (!slot) continue;
            const owner = model.owners[i];
            if (!owner) {
                if (slot.node.active) {
                    slot.node.active = false;
                    layoutDirty = true;
                }
                continue;
            }
            if (!slot.node.active) {
                slot.node.active = true;
                layoutDirty = true;
            }
            const count = counts[i];
            //  尺寸会随 `leading` 在 94×66 / 110×77 之间变，Layout 必须跟着重排 ⇒ 每次渲染都标脏。
            slot.render({ value: count, finished: count <= 0, leading: i === leadIndex });
            layoutDirty = true;
        }
        if (layoutDirty) this.scoreLayout.updateLayout();

        // 左侧四行玩家：逐席位渲染头像框 / 头像 / 名字 / 兵力 / buff。
        // 兵力按 `unit.owner === owner` 现数活口（`battleState === 'dead'` 不算）。
 // 四行都显示（要求「所有玩家兵力数量都要显示」；设计稿只画了第 1 行的 `14/100`）。
 // 守城（塔防）局整套基础信息收掉（用户）：名字 / 头像 / 兵力都不画，
        //    见 `hidePlayerBasicInfo`。`paintPlayerRows` 之后的重刷都读这个字段，先置位再调。
        this.hidePlayerBasicInfo = defence !== null;
        //
        // 第三个参数「是否已出局」：直接复用上面刚数好的 `counts`，而不是再调一遍
        // `territoryCountOf` —— 左侧头像的压黑与顶部四格的红 X 因此是同一帧的同一个数，
        // 不会出现「上面已经红了、下面头像还亮着」这种半拍的错位。
        this.paintPlayerRows(model.owners, (owner) => {
            let alive = 0;
            for (const unit of state.units) {
                if (unit.owner === owner && unit.battleState !== ZCUnitBattleState.Dead) alive += 1;
            }
            return `${alive}/${model.unitCap}`;
        }, (_owner, index) => (counts[index] ?? 0) <= 0);
        this.playing = state.status === ZCGameStatus.Playing;
        const readyUses = Math.max(0, state.artifactReadyUses ?? 0);
        const cooling = state.artifactCooldown > 0;
        this.artifactReady = this.playing && readyUses > 0 && !cooling;
        this.updateButtons();
        this.artifactIcon.grayscale = !this.artifactReady;
        const chargeFull = Math.max(1, model.artifactChargeFull);
        const cooldownDuration = Math.max(0.001, model.artifactCooldownDuration);
        this.artifactProgress.fillRange = cooling
            ? Math.min(1, state.artifactCooldown / cooldownDuration)
            : readyUses >= model.artifactMaxStored
                ? 1
                : Math.min(1, Math.max(0, state.artifactCharge / chargeFull));
        this.artifactProgress.grayscale = !this.playing || cooling;
        this.artifactCountLabel.string = `×${readyUses}`;
        // ×N 上涨（0 → 1、1 → 2）那一拍补一圈扩散光环：呼吸只说「现在能放」，说不清「刚到货」。
        // 只比上一拍的数：`render` 每 0.15s 一次，同一档要连看若干帧，不能每帧都放。
        const usesBefore = this.artifactUsesApplied;
        this.artifactUsesApplied = readyUses;
        if (usesBefore !== null && readyUses > usesBefore) this.startArtifactBurst();
        // 边缘光与图标去灰同一个判据：亮就一起亮，灭就一起灭。
        this.applyArtifactGlow(this.artifactReady);
    }

    /**
     * 神器按钮边缘光的呼吸 + 「拿到一次」的爆发推进。
     *
     * 呼吸只在 `artifactReady` 期间跑，每帧只写一个 `UIOpacity.opacity`
     * （环的路径在启动时画一次，之后不动 —— 每帧重画 Graphics 会把整层标脏）。
     * 不用 tween：呼吸是无限循环，tween 要自己接下一段，反而不如一个取模的纯函数清楚。
     *
     * 爆发时钟 `artifactClock` **无条件推进**：不可释放时也要能把上一发的扩散收干净。
     */
    protected update(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.artifactClock += step;
        this.advanceArtifactBurst();
        if (!this.artifactGlowActive) return;
        this.artifactGlowClock += step;
        this.writeArtifactGlowOpacity(zcArtifactGlowOpacity(this.artifactGlowClock));
    }

    /** 播一次扩散光环：路径只画一次（半径同主光），之后靠节点 scale + UIOpacity 走完 0.45s。*/
    private startArtifactBurst(): void {
        const burst = this.artifactBurst;
        if (!burst || !burst.isValid) return;
        this.drawArtifactBurst();
        this.artifactBurstStartedAt = this.artifactClock;
        burst.node.setScale(1, 1, 1);
        this.writeArtifactBurstOpacity(ARTIFACT_BURST_START_OPACITY);
    }

    /** 爆发推进；走完就收干净（缩放回 1、透明度 0），下一发不用先清场。*/
    private advanceArtifactBurst(): void {
        const startedAt = this.artifactBurstStartedAt;
        if (startedAt === null) return;
        const elapsed = this.artifactClock - startedAt;
        const burst = this.artifactBurst;
        if (!burst || !burst.isValid || elapsed >= ARTIFACT_BURST_SECONDS) {
            this.artifactBurstStartedAt = null;
            this.writeArtifactBurstOpacity(0);
            if (burst && burst.isValid) burst.node.setScale(1, 1, 1);
            return;
        }
        const scale = zcArtifactBurstScale(elapsed);
        burst.node.setScale(scale, scale, 1);
        this.writeArtifactBurstOpacity(zcArtifactBurstOpacity(elapsed));
    }

    /**
     * 画爆发环。半径与主光同一个口径（贴按钮外缘），只在线宽与是否描边不同 ——
     * 这样「呼吸圈」与「爆发圈」起手同一个位置，视觉上是一圈光被推出去，而不是凭空多一圈。
     */
    private drawArtifactBurst(): void {
        const burst = this.artifactBurst;
        if (!burst || !burst.isValid) return;
        const radius = this.artifactGlowRadius();
        const transform = burst.node.getComponent(UITransform);
        if (transform) {
            const size = (radius + ARTIFACT_BURST_WIDTH_PX) * 2 + 2;
            transform.setContentSize(size, size);
        }
        burst.clear();
        burst.lineWidth = ARTIFACT_BURST_WIDTH_PX;
        burst.strokeColor = new Color(ARTIFACT_GLOW_RGB.r, ARTIFACT_GLOW_RGB.g, ARTIFACT_GLOW_RGB.b, 255);
        burst.circle(0, 0, radius);
        burst.stroke();
    }

    private writeArtifactBurstOpacity(opacity: number): void {
        if (opacity === this.artifactBurstApplied) return;
        this.artifactBurstApplied = opacity;
        const target = this.artifactBurstOpacity;
        if (target && target.isValid) target.opacity = opacity;
    }

    /** 环心半径：贴按钮外缘（按钮宽/2 + 半个线宽）。拿不到尺寸就退回蓝湖稿的 119。*/
    private artifactGlowRadius(): number {
        const buttonTransform = this.artifactButton ? this.artifactButton.node.getComponent(UITransform) : null;
        const buttonWidth = buttonTransform ? buttonTransform.width : 0;
        return (buttonWidth > 0 ? buttonWidth : 119) / 2 + ARTIFACT_GLOW_WIDTH_PX / 2;
    }

    /**
     * 开 / 关边缘光。开关只在状态真的翻转时动手：`render` 每 0.15s 调一次，
     * 每次都 `clear()` 重画会让光圈每 0.15s 抖一下。
     */
    private applyArtifactGlow(active: boolean): void {
        if (active === this.artifactGlowActive) return;
        this.artifactGlowActive = active;
        this.artifactGlowClock = 0;
        if (!active) {
            this.writeArtifactGlowOpacity(0);
            return;
        }
        this.drawArtifactGlow();
        // 从最暗起表：直接给最亮会「啪」一下点亮，读作状态跳变而不是呼吸。
        this.writeArtifactGlowOpacity(zcArtifactGlowOpacity(0));
    }

    /**
     * 画一圈贴外缘的 3px 描边。半径按按钮 `UITransform` 现算，
     * 以后按钮从 119 换成别的尺寸，这圈光自己跟着走，不用回来改魔法数。
     */
    private drawArtifactGlow(): void {
        const glow = this.artifactGlow;
        if (!glow || !glow.isValid) return;
        // 拿不到按钮尺寸就退回蓝湖稿的 119：宁可画准，也别画一圈 0 半径的点。
        const radius = this.artifactGlowRadius();
        const key = `${radius}|${ARTIFACT_GLOW_WIDTH_PX}`;
        if (key === this.artifactGlowDrawnKey) return;
        this.artifactGlowDrawnKey = key;
        const transform = glow.node.getComponent(UITransform);
        if (transform) {
            const size = radius * 2 + 2;
            transform.setContentSize(size, size);
        }
        glow.clear();
        glow.lineWidth = ARTIFACT_GLOW_WIDTH_PX;
        glow.strokeColor = new Color(ARTIFACT_GLOW_RGB.r, ARTIFACT_GLOW_RGB.g, ARTIFACT_GLOW_RGB.b, 255);
        glow.circle(0, 0, radius);
        glow.stroke();
    }

    private writeArtifactGlowOpacity(opacity: number): void {
        if (opacity === this.artifactGlowApplied) return;
        this.artifactGlowApplied = opacity;
        const target = this.artifactGlowOpacity;
        if (target && target.isValid) target.opacity = opacity;
    }

    /**
     * 金币栏「钱不够」反馈：金币图标跳动 + 数字闪红。
     * 由 `ZCGame.onHexClick` 在 `developHex` 因金币不足失败时调（判据是 `ZCActionFailureReason`，不是中文文案）。
     * 棋盘上给不出这段反馈 —— 那一格的图标与价格照旧，让底部金币栏自己说「钱不够」。
     * `render()` 只写 `goldLabel.string`、不碰 color / scale；连点必须能重来，收尾落回静止态。
     */
    flashInsufficientGold(): void {
        if (!this.playing) return;
        // 静止态只在首次触发时抓一次：`render` 从不写这两个值 ⇒ 抓到的就是 prefab 上的原值。
        // 位置用分量新建 `Vec3`（不依赖 `position.clone()`），颜色同理 —— 桩/引擎两边都稳。
        if (!this.goldDenyIconRestPos) {
            const rest = this.goldIcon.position;
            this.goldDenyIconRestPos = new Vec3(rest.x, rest.y, rest.z);
        }
        if (!this.goldDenyLabelRestColor) {
            const rest = this.goldLabel.color;
            this.goldDenyLabelRestColor = rest
                ? new Color(rest.r, rest.g, rest.b, rest.a)
                : new Color(255, 255, 255, 255);
        }
        this.playGoldIconDenyBounce();
        this.playGoldLabelDenyFlash();
    }

    /**
     * 图标跳动：两拍「放大 + 轻微上抛 → 落回」。
     *
     * 走 `tween` 与本文件的开局 / 结算镜头同一套生命周期（`stop()` 后置空，别留悬空引用）。
     * 四段关键帧按 `ZC_GOLD_DENY_BOUNCE_SECONDS / 4` 平分；最后一帧就落在静止态，中断也不会歪。
    */
    private playGoldIconDenyBounce(): void {
        const node = this.goldIcon;
        const rest = this.goldDenyIconRestPos;
        if (!rest) return;
        const pop = ZC_GOLD_DENY_POP_SCALE;
        const lift = ZC_GOLD_DENY_LIFT_PIXELS;
        const beat = ZC_GOLD_DENY_BOUNCE_SECONDS / 4;
        if (this.goldDenyBounceTween) {
            this.goldDenyBounceTween.stop();
        }
        // 先进静止态：上一次可能停在半空（被这一下点击打断）。
        node.setScale(1, 1, 1);
        node.setPosition(rest.x, rest.y, rest.z);
        this.goldDenyBounceTween = tween(node)
            .to(beat, {
                scale: new Vec3(pop, pop, 1),
                position: new Vec3(rest.x, rest.y + lift, rest.z),
            }, { easing: 'quadOut' })
            .to(beat, {
                scale: new Vec3(1, 1, 1),
                position: new Vec3(rest.x, rest.y, rest.z),
            }, { easing: 'quadIn' })
            .to(beat, {
                scale: new Vec3(pop * 0.8, pop * 0.8, 1),
                position: new Vec3(rest.x, rest.y + lift * 0.5, rest.z),
            }, { easing: 'quadOut' })
            .to(beat, {
                scale: new Vec3(1, 1, 1),
                position: new Vec3(rest.x, rest.y, rest.z),
            }, { easing: 'quadIn' })
            .call(() => { this.goldDenyBounceTween = null; })
            .start();
    }

    /**
     * 数字闪红：红 / 原色交替 `ZC_GOLD_DENY_FLASH_STEPS` 次（偶数 ⇒ 收尾落回原色）。
     *
     * 用「定时翻转」而不是 tween 补间颜色：这里要的就是跳变（闪烁），不是渐变 ——
     * 与 `ZCSpawnSelectionView.flash` 同款定时器写法。
    */
    private playGoldLabelDenyFlash(): void {
        this.unschedule(this.stepGoldLabelDenyFlash);
        this.goldDenyFlashStep = 0;
        this.stepGoldLabelDenyFlash();
    }

    private stepGoldLabelDenyFlash(): void {
        const rest = this.goldDenyLabelRestColor;
        if (!rest) return;
        if (this.goldDenyFlashStep >= ZC_GOLD_DENY_FLASH_STEPS) {
            // 收尾那一拍显式复位：中途被打断也不会留一块红字。
            this.goldLabel.color = rest;
            return;
        }
        this.goldLabel.color = this.goldDenyFlashStep % 2 === 0 ? ZC_GOLD_DENY_LABEL_COLOR : rest;
        this.goldDenyFlashStep += 1;
        this.scheduleOnce(this.stepGoldLabelDenyFlash, ZC_GOLD_DENY_FLASH_STEP_SECONDS);
    }

    /** 停掉金币栏反馈并落回静止态（重复初始化 / 重置时调 ——  不能在 `onDestroy` 里调，见 `cancelGoldDenyFx`）。*/
    private stopGoldDenyFx(): void {
        this.cancelGoldDenyFx();
        const iconRest = this.goldDenyIconRestPos;
        if (iconRest) {
            this.goldIcon.setScale(1, 1, 1);
            this.goldIcon.setPosition(iconRest.x, iconRest.y, iconRest.z);
        }
        const labelRest = this.goldDenyLabelRestColor;
        if (labelRest) this.goldLabel.color = labelRest;
    }

    /**
     * 只取消金币栏反馈的驱动（tween / 定时器），一个子节点都不碰。
     * `onDestroy` 必须走这一支：Cocos 销毁时先销毁子节点再销毁组件，此时 `goldIcon` / `goldLabel` 的
     * `_lpos` / `_lscale` 已是 null，再 `setScale` / `setPosition` 会抛 `Cannot set properties of null`。
     * 而且这个异常会打断组件销毁循环 ⇒ 引擎再销毁一遍 ⇒ 成片 `destroy a object twice or more`。
     */
    private cancelGoldDenyFx(): void {
        if (this.goldDenyBounceTween) {
            this.goldDenyBounceTween.stop();
            this.goldDenyBounceTween = null;
        }
        this.unschedule(this.stepGoldLabelDenyFlash);
        this.goldDenyFlashStep = 0;
    }

    /**
     * 把所有镜头状态复位到「刚开局、还没播入场动画」的样子：停 tween、清旗标、清拖动累积，
     * 再把 `mapLayer` 与 `mapOffset*` 一次性写到位。
     * `initialize`（开下一局）与 `resetCamera`（一键复位）共用这一支 —— 两条路径的「初始点位」必须同一个。
     */
    resetMapPosition(): void {
        if (this.mapIntroTween) {
            this.mapIntroTween.stop();
            this.mapIntroTween = null;
        }
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        this.tutorialCameraHeld = false;
        if (this.settlementOverviewTween) {
            this.settlementOverviewTween.stop();
            this.settlementOverviewTween = null;
        }
        this.settlementOverviewRequested = false;
        this.settlementOverviewDone = false;
        // 神器镜头也要收：开下一局 / 一键复位时它可能还停在「最高档」等回落。
        this.stopArtifactCamera();
        // 重置回对局视角的停靠点 = 我方主城（没给落点时是整盘中心），再往下让 100px。
        const settleScale = this.mapSettleScale;
        const rest = this.mapRestCenterAtScale(settleScale);
        this.mapLayer.setScale(settleScale, settleScale, 1);
        this.mapOffsetX = rest.x;
        this.mapOffsetY = rest.y;
        this.clearDrag();
        this.applyMapOffset();
    }

    /**
     * 显示本局携带的那件神器的图标。
     * prefab 上 `ArtifactIcon` 原硬绑 `image/gameui/zd_faqi.png`（通用「神器」按钮图），
     * 表现为资源格显示「霜封冰刃」、HUD 却显示一把石锤。帧来源与资源格同一份（`ZCGameLoader` 预加载）。
     * `null` = 没加载到 ⇒ 保留 prefab 原帧，别留空白。
     */
    setArtifactFrame(frame: SpriteFrame | null): void {
        if (!frame) return;
        if (this.artifactIcon.spriteFrame === frame) return;
        this.artifactIcon.spriteFrame = frame;
        // `ArtifactIcon` 是 `sizeMode = TRIMMED(1)`：换帧会把节点尺寸覆写成新帧的 rect
        // （230×230 的神器图会把 91×94 的按钮撑大）。按 HUD 目标尺寸等比缩回来。
        const size = frame.originalSize;
        const longest = Math.max(size.width, size.height);
        if (!(longest > 0)) return;
        const scale = Math.min(1, ARTIFACT_ICON_TARGET_SIZE / longest);
        this.artifactIcon.node.setScale(scale, scale, 1);
    }

    /**
     * 神器按钮整颗显隐：功能没开放 / 本局没带神器时**连按钮都不出现**（不是置灰，也不是点了提示）。
     *
     * 判据由 `ZCGame.createGame` 合成（`open` 表解锁 ∩ 服务端下发的本方神器 id），
     * HUD 只负责写 `active`，不做第二套判定。
     */
    setArtifactVisible(visible: boolean): void {
        if (!this.artifactButton.isValid) return;
        this.artifactButton.node.active = visible;
    }

    /**
     * 一次性静态绑定（规范 7.2：绑在引擎保证只跑一次的 `onLoad`，禁「绑 onEnable + `bound` 守卫」）。
     *
     * `ZCGame.createGame` 先 `instantiate + setParent`（激活 ⇒ 触发 `onLoad`）再 `initialize(...)` 设镜头：
     * 点击回调只 `emit` 意图事件，控制器订阅与否都不影响本绑定本身。
    */
    protected onLoad(): void {
        this.bindEvents();
    }
    protected onDestroy(): void {
        this.clearBattleStartBanner();
        this.battleStartPrefab = null;
        this.clearBossWarningBanner();
        this.bossWarningPrefab = null;
        // 全屏水浪是每局的表现临时层：停表 + 销毁节点，并把帧引用放开（字节由 ResourceScope 释放）。
        this.clearArtifactWaterFx();
        this.artifactWaterPrefab = null;
        this.artifactWaterFrames = [];
        if (this.mapIntroTween) {
            this.mapIntroTween.stop();
            this.mapIntroTween = null;
        }
        if (this.settlementOverviewTween) {
            this.settlementOverviewTween.stop();
            this.settlementOverviewTween = null;
        }
        // 神器演出（拉远 + 等回落）也是每局的临时状态：组件销毁时停表，别让 tween 拖到下一局。
        this.stopArtifactCamera();
        this.cancelGoldDenyFx();
    }

    private updateButtons(): void {
        // 神器按钮只在对局结束后禁用。 曾经写成 `this.artifactReady` —— 不可充能时按钮
        // interactable=false，Cocos 的 Button 便不再派发 CLICK，点击被整段吞掉，
        // 连「神器尚未充满」这句文案都生成不出来，表现为「点了没反应」。
        // 置灰交给 artifactIcon / artifactProgress 的 grayscale 表达，不靠 interactable。
        // 神器与撤退只在对局进行中可点（结束后没有意义）；排行榜 / 指南 / 统计 / 复位视角整局都能点，
        // 保持 prefab 默认的 `interactable = true`（事件化之后视图不再知道"上层有没有接"）。
        this.artifactButton.interactable = this.playing;
        this.retreatButton.interactable = this.playing;
    }

    private onArtifactClick(): void {
        if (!this.playing) return;
        // 不判 artifactReady：充能不足 / 冷却中也照常派发，由模型决定成败与原因文案。
        EventMgr.instance.emit(ZCGameUiEvent.UseArtifact);
    }

    private onRankClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.OpenRank);
    }

    private onGuideClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.OpenGuide);
    }

    private onDamageClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
    }

    private onRetreatClick(): void {
        if (!this.playing) return;
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
    }

    /**
     * 镜头一键复位。 
     * 和排行榜 / 指南一样不判 `playing`：结算期间"看不见自己家"同样是玩家会遇到的状况 （结算镜头自己会拉远，但玩家中途拖走过），复位永远有意义。
     */
    private onResetCameraClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.ResetCamera);
    }

    private bindEvents(): void {
        // 保留既有二维棋盘拖动逻辑，避免 ScrollView 同时修改 content 位置。
        this.mapScrollView.stopAutoScroll();
        this.mapScrollView.enabled = false;
        this.artifactButton.node.on(Button.EventType.CLICK, this.onArtifactClick, this);
        this.rankButton.node.on(Button.EventType.CLICK, this.onRankClick, this);
        this.guideButton.node.on(Button.EventType.CLICK, this.onGuideClick, this);
        this.damageButton.node.on(Button.EventType.CLICK, this.onDamageClick, this);
        this.retreatButton.node.on(Button.EventType.CLICK, this.onRetreatClick, this);
        this.resetCameraButton.node.on(Button.EventType.CLICK, this.onResetCameraClick, this);
        // 事件监听随节点销毁自动清理，无需手动解绑；`onLoad` 每实例只跑一次 ⇒ 不会重复注册。
        this.mapViewport.on(Node.EventType.TOUCH_START, this.onMapTouchStart, this, true);
        this.mapViewport.on(Node.EventType.TOUCH_MOVE, this.onMapTouchMove, this, true);
        this.mapViewport.on(Node.EventType.TOUCH_END, this.onMapTouchEnd, this, true);
        this.mapViewport.on(Node.EventType.TOUCH_CANCEL, this.onMapTouchEnd, this, true);
        // 滚轮缩放：触摸端走双指（上面那三条），桌面端只有滚轮 —— 缺了它，
        // 编辑器预览里就验证不了「每个地图自己的最小 / 最大倍率」。
        this.mapViewport.on(Node.EventType.MOUSE_WHEEL, this.onMapMouseWheel, this, true);
        this.mapViewport.on(Node.EventType.SIZE_CHANGED, this.applyMapOffset, this);
    }

    private clearDrag(): void {
        this.mapDragDistance = 0;
        this.mapDragMoved = false;
    }

    /**
     * 落指。
     * `event` 可选：`TOUCH_*` 的派发方一定是引擎，但这一支也允许被单测直接调（夹具只 `emit('start')`）。
     * 拿不到 event 就按「单指拖动」走，不做双指判断，比抛异常或一律当缩放更接近真实行为。
     */
    private onMapTouchStart(event?: EventTouch): void {
        this.unschedule(this.clearDrag);
        if (this.mapCameraBusy) {
            // 镜头动画期间吞掉棋盘操作，避免缩放尚未结束时就误点地块或拖偏中心。
            this.mapDragDistance = 0;
            this.mapDragMoved = true;
            return;
        }
        if (event && this.beginPinch(event)) {
            // 双指：这一下不算拖动，标记成"已移动"免得松手时被当成点选地块。
            this.mapDragMoved = true;
            return;
        }
        this.clearDrag();
    }

    private onMapTouchMove(event?: EventTouch): void {
        if (this.mapCameraBusy) return;
        if (event && this.stepPinch(event)) return;
        if (!event) return;
        const delta = event.getUIDelta();
        this.mapDragDistance += Math.abs(delta.x) + Math.abs(delta.y);
        if (this.mapDragDistance > 10) this.mapDragMoved = true;
        this.mapOffsetX += delta.x;
        this.mapOffsetY += delta.y;
        this.applyMapOffset();
    }

    private onMapTouchEnd(event?: EventTouch): void {
        if (event) this.endPinch(event);
        // 等地块 TOUCH_END 处理结束后再清标记，防止拖动被当成点选。
        this.scheduleOnce(this.clearDrag, 0);
    }

    /**
     * 开局先完整展示棋盘，短暂停留后放大到游戏机位（`mapSettleScale`）。
     * 全景环节仍以整盘包围盒中心为基准（这样才看得见完整棋盘）；收尾落点改成 `mapRestCenterAtScale`：
     * 我方主城再往下让 100px，3 / 4 人图不再停在领地之间的中立空白处，2 人图也不再把主城压在正中。
     */
    private playMapIntro(): void {
        this.mapIntroPlayed = true;
        // 上一段演出可能还挂着（战场教学先把镜头按在全景、4-4 又拉一次）：不停掉就会两条 tween
        // 同时写 `mapLayer` 的 scale/position，镜头抖一下再飞出去。
        this.stopCameraTween();
        const settleScale = this.mapSettleScale;
        const overviewScale = this.mapOverviewScale;
        const overviewCenter = this.mapCenterAtScale(overviewScale);
        const restPoint = this.mapRestCenterAtScale(settleScale);
        const rest = this.clampMapOffset(restPoint.x, restPoint.y, settleScale);

        this.mapLayer.setScale(overviewScale, overviewScale, 1);
        this.mapLayer.setPosition(overviewCenter.x, overviewCenter.y, 0);
        this.mapOffsetX = overviewCenter.x;
        this.mapOffsetY = overviewCenter.y;
        this.mapIntroPlaying = true;
        //  镜头到最高点、还没开始推 —— 开局特效就在这一拍（见 `playBattleStartEffect`）。
        //  复位「已播」：同一 HUD 实例开下一局（`initialize`）时 `mapIntroPlayed` 也会复位。
        this.mapIntroHolding = true;
        this.battleStartPlayed = false;
        this.clearBattleStartBanner();
        this.playBattleStartEffect();
        this.mapIntroTween = tween(this.mapLayer)
            .delay(ZCGameHUDView.MAP_OVERVIEW_HOLD_SECONDS)
 // 推镜头一开始就关窗：口径要的是"最高点那一拍"，不是"入场全程"。
            .call(() => { this.mapIntroHolding = false; })
            .to(ZCGameHUDView.MAP_ZOOM_DURATION_SECONDS, {
                scale: new Vec3(settleScale, settleScale, 1),
                position: new Vec3(rest.x, rest.y, 0),
            }, { easing: 'quadInOut' })
            .call(() => {
                this.mapIntroTween = null;
                this.mapIntroPlaying = false;
                this.mapOffsetX = rest.x;
                this.mapOffsetY = rest.y;
                this.clearDrag();
            })
            .start();
    }

    /**
     * 新手引导 1-1 战场教学的镜头（用户 2026-12-04 第 2.1 / 2.2 条）。
     *
     * `overview`：拉到全景（整盘）并停住，不推镜 —— 4-3 要让玩家看着整张图学捏合，
     * 4-4 要求「镜头自动拉到最大，和出入关卡一致」。
     * `release`：从全景推回对局机位，那一拍同时补播被按住的「对局开始」。
     *
     * 为什么必须能「按住」：入场推镜只有 0.45s 的全景停留，而引导层要等步骤表 / prefab / 立绘
     * 全部加载完才开口。等它说话时镜头早推进来了，再拉出去就成了「刚进来又退出去」。
     * 所以在开局那一帧就把镜头停在全景，什么时候放行交给引导（`4-4` 点掉对话框那一下）。
     */
    setTutorialCamera(mode: 'overview' | 'release'): void {
        if (mode === 'overview') {
            this.holdMapOverview();
            return;
        }
        // 没按住过就不放行：普通对局（或本次压根没跑引导）不该在这里重播一次入场。
        if (!this.tutorialCameraHeld) return;
        this.tutorialCameraHeld = false;
        this.mapIntroPlayed = false;
        this.playMapIntro();
    }

    /** 平滑拉到全景并停住；重复调用只重新对准（4-3 → 4-4 时玩家可能已经捏进去过）。 */
    private holdMapOverview(): void {
        this.stopCameraTween();
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        this.mapIntroPlayed = true;
        this.tutorialCameraHeld = true;
        const scale = this.mapOverviewScale;
        const center = this.mapCenterAtScale(scale);
        this.mapIntroTween = tween(this.mapLayer)
            // 半段入场时长：拉远要看得出来是「镜头自己在动」，又不能慢到玩家以为卡住。
            .to(ZCGameHUDView.MAP_ZOOM_DURATION_SECONDS * 0.5, {
                scale: new Vec3(scale, scale, 1),
                position: new Vec3(center.x, center.y, 0),
            }, { easing: 'quadInOut' })
            .call(() => {
                this.mapIntroTween = null;
                this.mapOffsetX = center.x;
                this.mapOffsetY = center.y;
                this.applyMapOffset();
            })
            .start();
    }

    /**
     * 停掉正在跑的镜头演出，并把 `mapOffset*` 对齐到「镜头此刻真正停在哪」。
     *
     * 半路被打断（4-3 拉到一半就进 4-4、或玩家自己捏了一把）时，偏移量还是上一段的旧落点，
     * 下一次夹取 / 拖动就会先跳一下 —— 所以停 tween 的同时把偏移量钉到当前 `mapLayer` 位置。
     */
    private stopCameraTween(): void {
        if (!this.mapIntroTween) return;
        this.mapIntroTween.stop();
        this.mapIntroTween = null;
        this.mapOffsetX = this.mapLayer.position.x;
        this.mapOffsetY = this.mapLayer.position.y;
    }

    /**
     * 注入本局「对局开始」特效的骨架（`ZCGame` 异步加载后交过来）。
     * 骨架必然晚于 `playMapIntro`（那条在 `initialize` 里同步跑）⇒ 到货时若镜头还停在**全景**就当场补播；
     * 已经推完镜头就不再补。`null` = 没加载到 / 已退出 ⇒ 静默跳过。
     */
    setBattleStartEffect(prefab: Prefab | null): void {
        this.battleStartPrefab = prefab;
        this.playBattleStartEffect();
    }

    /** 开局特效的唯一播放入口（幂等：一局一次，且只在全景停留期内）。*/
    private playBattleStartEffect(): void {
        if (!this.mapIntroHolding || this.battleStartPlayed) return;
        const prefab = this.battleStartPrefab;
        if (!prefab) return;
        //  同一帧里 `playMapIntro` 会先把结果清掉，这里再建 —— 顺序在调用点上已定死。
        this.battleStartPlayed = true;
        const banner = createZCUISpineBannerNode(prefab, ZC_BATTLE_START_ANIMATION, this.node, {
            name: 'BattleStartFx',
            centerY: ZC_BATTLE_START_CENTER_OFFSET_Y,
        });
        this.battleStartBanner = banner;
        //  播完就收：节点挂在 HUD 根上，留着下一局会看到上一局的横幅。
        //  时长读不出来时用兜底值 —— 宁可多留一会儿，也不能永久挂着。
        const clip = zcUiBannerClipSecondsOf(banner.skeleton.skeletonData, ZC_BATTLE_START_ANIMATION);
        const life = clip > 0 ? clip + 0.1 : ZC_BATTLE_START_FALLBACK_SECONDS;
        this.scheduleOnce(() => this.clearBattleStartBanner(banner), life);
    }

    /**
     * 收掉开局特效。 
     * `only` 给定时只收那一条（`scheduleOnce` 排的是本局那个节点）；下一局开场前调无参版本， 把上一局可能残着的横幅清干净 —— 否则重开一局会先看到上一局的"对战开始"闪一下。
     */
    private clearBattleStartBanner(only?: IZCUISpineBannerNode): void {
        const banner = this.battleStartBanner;
        if (!banner || (only && banner !== only)) return;
        this.battleStartBanner = null;
        if (isZCUISpineBannerAlive(banner)) destroyZCUISpineBanner(banner);
    }

    /**
     * 注入塔防「BOSS 波来袭」预警特效的预制体（`ZCGame` 异步加载后交过来）。
     *
     * `null` = 没加载到 / 非塔防局 / 已退出：静默跳过，对局流程不依赖它。
     * 到货时会立刻试着补播一次 —— BOSS 波可能比 prefab 先到（尤其第一波就是 BOSS 的短局）。
     */
    setBossWarningEffect(prefab: Prefab | null): void {
        this.bossWarningPrefab = prefab;
        this.playBossWarningEffect();
    }

    /**
     * BOSS 波预警的唯一播放入口（每帧调用，靠 `currentWaveId` 去重）。
     * 判据全在 `zcShouldPlayBossWarning`（零 cc，可单测）：守城局 + 当前波是 BOSS 波 + 这一波没播过。
     * 放到最上层兄弟节点，免得被顶部信息带 / 首领条盖住。
     */
    private playBossWarningEffect(): void {
        const progress = this.bossWarningProgress;
        const prefab = this.bossWarningPrefab;
        if (!progress || !prefab) return;
        if (!zcShouldPlayBossWarning(progress, this.bossWarningWaveId)) return;
        this.bossWarningWaveId = progress.currentWaveId;
        const banner = createZCUISpineBannerNode(prefab, ZC_BOSS_WARNING_ANIMATION, this.node, {
            name: 'BossWarningFx',
            centerY: ZC_BOSS_WARNING_CENTER_OFFSET_Y,
        });
        this.bossWarningBanner = banner;
        //  与开局横幅同口径：播完就收，节点挂在 HUD 根上留着会叠到下一波。
        const clip = zcUiBannerClipSecondsOf(banner.skeleton.skeletonData, ZC_BOSS_WARNING_ANIMATION);
        this.scheduleOnce(
            () => this.clearBossWarningBanner(banner),
            clip > 0 ? clip + 0.1 : ZC_BOSS_WARNING_FALLBACK_SECONDS,
        );
    }

    /** 收掉预警横幅（`only` 给定时只收那一条；无参 = 全收，销毁时用）。*/
    private clearBossWarningBanner(only?: IZCUISpineBannerNode): void {
        const banner = this.bossWarningBanner;
        if (!banner || (only && banner !== only)) return;
        this.bossWarningBanner = null;
        if (isZCUISpineBannerAlive(banner)) destroyZCUISpineBanner(banner);
    }

    /** 注入全屏水浪的壳（`ZCGame` 异步加载到货后调用）。*/
    setArtifactWaterEffect(prefab: Prefab | null): void {
        this.artifactWaterPrefab = prefab;
    }

    /** 注入全屏水浪的 35 帧（后补批次到货后调用；到货前点击神器只出伤害飘字）。*/
    setArtifactWaterFrames(frames: readonly SpriteFrame[]): void {
        this.artifactWaterFrames = frames;
    }

    /**
     * 播一次全屏水浪（神器「希瓦的守护」点击成功的唯一播放入口）。
     * **cover 铺满**：缩放按 `zcArtifactWaterScale`，入参先把可见尺寸换算到 HUD 本地坐标（HUD 根 720×1280 且 `_lscale = 0.9`，不除只铺到 648×1152）。
     * **挂 HUD 根、排最后**：压住顶部信息带 / 底部栏 / 首领条；HUD 根没有 Mask，子节点可超出 720×1280。
     * **可重入**：连点两次先收掉旧的那层再起新的，不叠两层。
     * **同时拉镜头**：先起镜头演出再判资源 —— 缺帧只是没转场，扣血照旧发生，镜头节奏不该跟着丢。
     */
    playArtifactWater(): void {
        this.playArtifactCamera();
        const prefab = this.artifactWaterPrefab;
        const frames = this.artifactWaterFrames;
        //  没到货 ⇒ 静默跳过（只出伤害飘字）。不半播：缺帧的转场比没有转场更像 bug。
        if (!prefab || frames.length === 0) return;
        this.clearArtifactWaterFx();
        const node = instantiate(prefab);
        node.name = 'ArtifactWaterFx';
        const sprite = node.getComponent(Sprite);
        if (!sprite) { node.destroy(); return; }
        node.setParent(this.node);
        node.setPosition(Vec3.ZERO);
        const hostScale = Math.max(Math.abs(this.node.scale.x), Math.abs(this.node.scale.y)) || 1;
        const visible = view.getVisibleSize();
        const scale = zcArtifactWaterScale(visible.width / hostScale, visible.height / hostScale);
        node.setScale(scale, scale, 1);
        node.setSiblingIndex(this.node.children.length - 1);
        sprite.spriteFrame = frames[0];
        this.artifactWaterFx = { node, sprite, startedAt: game.totalTime / 1000 };
        this.schedule(this.advanceArtifactWater, 0);
    }

    /** 按 `zcArtifactWaterFrame` 换帧；播完自己收掉并停表。*/
    private advanceArtifactWater(): void {
        const fx = this.artifactWaterFx;
        if (!fx || !fx.node.isValid) { this.clearArtifactWaterFx(); return; }
        const frame = zcArtifactWaterFrame(this.artifactWaterFrames.length, fx.startedAt, game.totalTime / 1000);
        if (!frame.visible) { this.clearArtifactWaterFx(); return; }
        const next = this.artifactWaterFrames[frame.index];
        if (next && fx.sprite.spriteFrame !== next) fx.sprite.spriteFrame = next;
    }

    private clearArtifactWaterFx(): void {
        this.unschedule(this.advanceArtifactWater);
        const fx = this.artifactWaterFx;
        this.artifactWaterFx = null;
        if (fx && fx.node.isValid) fx.node.destroy();
    }

    /**
     * 神器演出的镜头第一段：拉到「最高档」。
     *
     * 「最高档」= 本图 `zoomMin` —— 玩家自己捏得到的那一端（看最远）；
     * 不是整盘全景（`mapOverviewScale`，可能比 `zoomMin` 还远），需求把镜头分成
     * 最高 / 初始 / 最低三档，神器只踩最远那一档，结束后落回中值。
     * `clampMapZoom` 只兜脏数据，正常路径就是 `mapZoomMin` 本身。
     */
    private playArtifactCamera(): void {
        //  连点两次 / 上一段还没落地：先收干净，别让两条 tween 同时写 `mapLayer`。
        this.stopArtifactCamera();
        this.artifactCameraBusy = true;
        const scale = this.clampMapZoom(this.mapZoomMin);
        const center = this.mapCenterAtScale(scale);
        this.clearDrag();
        this.artifactCameraTween = tween(this.mapLayer)
            .to(ZCGameHUDView.MAP_ARTIFACT_ZOOM_SECONDS, {
                scale: new Vec3(scale, scale, 1),
                position: new Vec3(center.x, center.y, 0),
            }, { easing: 'quadInOut' })
            .call(() => {
                this.artifactCameraTween = null;
                this.mapOffsetX = center.x;
                this.mapOffsetY = center.y;
            })
            .start();
        //  回落排在「特效最后一帧 + 扣血飘字播完」之后。一段 `scheduleOnce` 而不是在 tween 里叠 `.delay()`：
        //  复位 / 结算 / 重开时一条 `unschedule` 就能撤掉，那份 delay 没有句柄，打断时停不掉。
        this.scheduleOnce(
            this.returnArtifactCamera,
            ZC_ARTIFACT_WATER_IMPACT_SECONDS + ZCGameHUDView.MAP_ARTIFACT_IMPACT_TEXT_SECONDS,
        );
    }

    /**
     * 神器演出的镜头第二段：落回初始档（区间中点）。
     *
     * 位置也回初始停靠点，跟 `resetCamera` 同一条公式：只落高度会停在「全景正中」，
     * 主城又被拽回视野中心，和「初始镜头」不是同一个画面。
     */
    private returnArtifactCamera(): void {
        this.artifactCameraTween = null;
        const scale = this.mapSettleScale;
        const rest = this.mapRestCenterAtScale(scale);
        const target = this.clampMapOffset(rest.x, rest.y, scale);
        this.clearDrag();
        this.artifactCameraTween = tween(this.mapLayer)
            .to(ZCGameHUDView.MAP_ARTIFACT_ZOOM_SECONDS, {
                scale: new Vec3(scale, scale, 1),
                position: new Vec3(target.x, target.y, 0),
            }, { easing: 'quadInOut' })
            .call(() => {
                this.artifactCameraTween = null;
                this.artifactCameraBusy = false;
                this.mapOffsetX = target.x;
                this.mapOffsetY = target.y;
                this.clearDrag();
            })
            .start();
    }

    /**
     * 打断神器镜头：停 tween、撤回落定时器、清忙标记，三样必须一起清。
     * 只停 tween 不清 busy ⇒ 复位后棋盘一直拖不动（结算镜头踩过同一个坑，见 §「一键复位同时收掉结算镜头」）。
     */
    private stopArtifactCamera(): void {
        this.unschedule(this.returnArtifactCamera);
        if (this.artifactCameraTween) {
            this.artifactCameraTween.stop();
            this.artifactCameraTween = null;
        }
        this.artifactCameraBusy = false;
    }

    /**
     * 视口（`MapScrollView/view`）的 `UITransform`。
     * prefab 上静态挂着且无人赋值 ⇒ 取不到就是 prefab 错，直接 `!` 爆掉，不留降级分支。
     * 缓存：视口尺寸由 Widget 决定、实例不换，全类只查一次；四处都要它，收敛成一处后用例可按「只出现一次」钉死。
     */
    private get mapViewportTransform(): UITransform {
        if (!this.viewportTransform) this.viewportTransform = this.mapViewport.getComponent(UITransform);
        return this.viewportTransform;
    }

    /**
     * 整盘刚好装进视口、四周留出 `MAP_OVERVIEW_PADDING` 的缩放。开局入场与结算镜头共用。
     * 视口尺寸由 `cc.Widget`（四边拉伸 + `ON_WINDOW_RESIZE`）决定，恒等于窗口宽高，不会是 0。
     * 全景 / 结算镜头是脚本演出，不受玩家缩放区间约束：地图可能把 `zoomMin` 配到 0.6，
     * 而「看清整盘」需要 0.35 —— 夹进去就看不到全图了。
     */
    private get mapOverviewScale(): number {
        const viewport = this.mapViewportTransform;
        const bounds = this.mapBounds;
        return Math.min(
            ZC_MAP_PRESENTATION_SCALE,
            Math.max(1, viewport.width - ZCGameHUDView.MAP_OVERVIEW_PADDING * 2) / Math.max(1, bounds.maxX - bounds.minX),
            Math.max(1, viewport.height - ZCGameHUDView.MAP_OVERVIEW_PADDING * 2) / Math.max(1, bounds.maxY - bounds.minY),
        );
    }

    /**
     * 对局停靠倍率 = 本图倍率区间的**中点**（2026-12-04 需求：「初始镜头高度调到最高和最低的中间档位」）。
     *
     * 以前是「默认机位 1 夹进区间」，现在改中值 0.9（缺省 0.6~1.2 时）：
     * 入场推镜终点、一键复位、重开、神器回落目标全读这一处，口径只有一份。
     * 中点天然在区间内；`clampMapZoom` 只兜脏数据（NaN / 越界注入），不是正常路径的夹取。
     */
    private get mapSettleScale(): number {
        return this.clampMapZoom(zcMapSettleScaleOf(this.mapZoomMin, this.mapZoomMax));
    }

    /**
     * 背景和棋盘继续共用 `content` 的平移与缩放，但背景尺寸要覆盖全面屏视口。
     * prefab 的 Background 原靠 Widget 固定在 720×1280 中心（局部 y=-640），而镜头把整个 content 当地图坐标系缩放平移；
     * 窄长屏的全景缩放受地图宽度限制，1660×2916 的背景缩下来后上下会露出视口。
     * 这里关掉 Widget 重定位，令背景中心对齐地图包围盒，并按视口尺寸 + 最大拖动范围等比 cover。
     */
    private fitMapBackground(): void {
        // 由 prefab 绑定（曾按名 `getChildByName('Background')` 取 —— 每帧字符串查表，
        // 而且名字一改就静默失效）。缺绑定应在绑定层就暴露，这里不再兜底。
        const background = this.mapBackground;
        const transform = background.getComponent(UITransform);
        const sprite = background.getComponent(Sprite);
        const widget = background.getComponent(Widget);
        if (widget) widget.enabled = false;

        const viewport = this.mapViewportTransform;
        const bounds = this.mapBounds;
        const mapWidth = Math.max(1, bounds.maxX - bounds.minX);
        const mapHeight = Math.max(1, bounds.maxY - bounds.minY);
        const coverScale = Math.max(0.001, this.mapOverviewScale);
        const requiredWidth = Math.max(
            viewport.width / coverScale,
            mapWidth + 2 * ZCGameHUDView.MAP_EDGE_MARGIN_X / coverScale,
        );
        const requiredHeight = Math.max(
            viewport.height / coverScale,
            mapHeight + 2 * ZCGameHUDView.MAP_EDGE_MARGIN_Y / coverScale,
        );
        const frame = sprite.spriteFrame;
        const frameSize = frame ? frame.originalSize : null;
        const sourceWidth = (frameSize && frameSize.width) || transform.width;
        const sourceHeight = (frameSize && frameSize.height) || transform.height;
        const imageScale = Math.max(requiredWidth / sourceWidth, requiredHeight / sourceHeight);
        transform.setContentSize(sourceWidth * imageScale, sourceHeight * imageScale);
        background.setPosition((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, 0);
    }

    private mapBounds: { minX: number; maxX: number; minY: number; maxY: number } = null!;

    /** 几何来自本局快照；换图时计算一次，相机拖动直接复用。*/
    setMap(hexes: readonly ZCHexConfig[]): void {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const hex of hexes) {
            const x = mapToViewX(hex.x), y = mapToViewY(hex.y);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
        this.mapBounds = {
            minX: minX - ZC_HEX_VIEW_WIDTH / 2, maxX: maxX + ZC_HEX_VIEW_WIDTH / 2,
            minY: minY - ZC_HEX_VIEW_HEIGHT / 2, maxY: maxY + ZC_HEX_VIEW_HEIGHT / 2,
        };
    }

    private mapCenterAtScale(scale: number): { x: number; y: number } {
        const bounds = this.mapBounds;
        return {
            x: -(bounds.minX + bounds.maxX) * scale / 2 || 0,
            y: -(bounds.minY + bounds.maxY) * scale / 2 || 0,
        };
    }

    /**
     * 对局期间的停靠点：`-focus * scale` 正好让落点落在视口正中。
     * 没给落点时退回整盘中心；拖动边界仍按整盘算，所以停在自家主城也不会把棋盘拖出可视区。
     * 给了落点再按需求把主城往下让 100px：屏幕 y 向上为正 ⇒ 让主城落在 `(0, -100)` 等价于镜头中心落在 `focus + 100`，
     * 即 `mapOffsetY = -(focus.y * scale) - 100`。
     */
    private mapRestCenterAtScale(scale: number): { x: number; y: number } {
        const focus = this.mapFocus;
        if (!focus) return this.mapCenterAtScale(scale);
        // `|| 0` 只为了把 `-0` 归成 `0`（`-0 === 0` 为真但序列化 / 断言里是两种东西）。
        const x = -focus.x * scale;
        const y = -focus.y * scale - ZC_MAP_HOME_CENTER_OFFSET_Y;
        return { x: x || 0, y: y || 0 };
    }

    /**
     * 把倍率夹进本局区间。
     *
     * 非有限数（NaN / Infinity，只可能来自外部注入）一律退回默认机位：镜头倍率是乘法链，
     * 一个 NaN 会把 `mapLayer` 的 scale 与 position 一起污染成 NaN，地图整块消失且零报错。
    */
    private clampMapZoom(scale: number): number {
        const value = Number.isFinite(scale) ? scale : ZC_MAP_PRESENTATION_SCALE;
        return Math.min(this.mapZoomMax, Math.max(this.mapZoomMin, value));
    }

    /**
     * 按新倍率缩放棋盘；给了 `anchor` 就钉住锚点在视口里的位置（双指 / 滚轮缩放的锚点）。
     * 锚点用视口局部坐标：设锚点处的棋盘坐标 `p = (anchor - offset) / scale`，缩放后令 `p` 仍落在 `anchor`
     * ⇒ `offset' = anchor - p * scale'`。不做这一步，每次缩放都会把地图整体「推」一下，捏合会变成「缩放 + 平移」。
     * 收尾一律走 `applyMapOffset`：夹回拖动范围 + 重铺背景，和拖动同一条出口。
     */
    private applyMapZoom(scale: number, anchor?: { x: number; y: number }): boolean {
        // 战场教学里玩家就该随便捏（4-3 的完成判据就是这一步）：他一动手，正在跑的「拉到全景」
        // 立刻让位，否则两条一起写 `mapLayer.scale`，手感和判定都乱。
        if (this.tutorialCameraHeld) this.stopCameraTween();
        const next = this.clampMapZoom(scale);
        const current = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        // 已经顶在区间边界上（捏到头了）：什么都不用做，连 `fitMapBackground` 都不必重跑。
        if (next === current) return false;
        const pinned = anchor ? { x: (anchor.x - this.mapOffsetX) / current, y: (anchor.y - this.mapOffsetY) / current } : null;
        this.mapLayer.setScale(next, next, 1);
        if (anchor && pinned) {
            this.mapOffsetX = anchor.x - pinned.x * next;
            this.mapOffsetY = anchor.y - pinned.y * next;
        }
        this.applyMapOffset();
        return true;
    }

    /**
     * UI 世界坐标 → 视口（`MapScrollView/view`）的局部坐标。
     * 不能把 `getUILocation()` 直接当局部坐标：它给的是 UI 世界坐标，原点在设计分辨率左下角，
     * 宽高比不一致的机型上还带黑边偏移 ⇒ 直接当锚点会让「捏哪儿缩哪儿」偏掉一大截。
     */
    private toViewportLocal(uiX: number, uiY: number): { x: number; y: number } {
        const local = this.mapViewportTransform.convertToNodeSpaceAR(new Vec3(uiX, uiY, 0));
        return { x: local.x, y: local.y };
    }

    /**
     * 双指缩放：把两指间距的变化换算成倍率，锚点是两指中点。
     * 必须用 `getAllTouches()` 而不是 `getTouches()`：后者只报「这一帧有变动的触点」，
     * 第一根按住不动、第二根刚落下时拿不到指间距，永远起不了缩放。
     * 返回 true = 这一帧由缩放接管，调用方不要再走棋盘拖动；参照在 `beginPinch` 落指时已记好，不中途「吃一帧」。
     */
    private stepPinch(event: EventTouch): boolean {
        const touches = typeof event.getAllTouches === 'function' ? event.getAllTouches() : [];
        if (touches.length < 2) {
            this.pinchStartDistance = 0;
            return false;
        }
        const first = touches[0].getUILocation();
        const second = touches[1].getUILocation();
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        if (!(this.pinchStartDistance > 0)) {
            // 兜底：`beginPinch` 没跑到（第二根手指的 TOUCH_START 被上层吞了）或两指重叠。
            // 这时只能拿当前帧当参照，本帧不缩放。
            this.pinchStartDistance = distance;
            this.pinchStartScale = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
            return true;
        }
        if (distance > 0) {
            const anchor = this.toViewportLocal((first.x + second.x) / 2, (first.y + second.y) / 2);
            // 只认「倍率真的变了」：双指按住平移（指间距不变）不算执行了缩放，
            // 而 4-3 的完成判定就是这一条（`completeCond = battleZoomed`）。
            if (this.applyMapZoom(this.pinchStartScale * (distance / this.pinchStartDistance), anchor)) {
                reportGuideComplete('battleZoomed');
            }
        }
        return true;
    }

    /**
     * 第二根手指落下：把这一瞬间的指间距与当前倍率记成缩放参照，并清掉已累积的拖动量。 
     * 返回 true = 判定为双指缩放（调用方不要再把它当棋盘拖动）。 参照记在"落指那一刻"才是正确的：两指刚成对的间距就是 1× 的基准。
     */
    private beginPinch(event: EventTouch): boolean {
        const touches = typeof event.getAllTouches === 'function' ? event.getAllTouches() : [];
        if (touches.length < 2) return false;
        const first = touches[0].getUILocation();
        const second = touches[1].getUILocation();
        this.pinchStartDistance = Math.hypot(first.x - second.x, first.y - second.y);
        this.pinchStartScale = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        this.clearDrag();
        return true;
    }

    /**
     * 抬指：剩不到两根就结束这次缩放。
     *
     * `TOUCH_END` 时 `getAllTouches()` 不含刚抬起的那根（引擎注释："如果手指行为是 touch end，
     * 这个时候列表是没有该手指信息的"），所以这里数出来的一定是"还按着的"根数。
    */
    private endPinch(event: EventTouch): void {
        const remaining = typeof event.getAllTouches === 'function' ? event.getAllTouches().length : 0;
        if (remaining < 2) this.pinchStartDistance = 0;
    }

    /**
     * 滚轮缩放（桌面预览 / PC 端）：一格一个固定增量，不带惯性、不跟滚轮速度挂钩。 
     * 锚点取鼠标位置，"滚哪儿缩哪儿"，与双指缩放同一套 `applyMapZoom`。
     */
    private onMapMouseWheel(event: EventMouse): void {
        if (this.mapCameraBusy) return;
        const delta = event.getScrollY();
        if (!delta) return;
        const current = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        const step = delta > 0 ? ZC_MAP_ZOOM_WHEEL_STEP : -ZC_MAP_ZOOM_WHEEL_STEP;
        const position = event.getUILocation();
        // 桌面 / 编辑器预览没有双指，滚轮是同一件事：4-3 的缩放判据也认它。
        if (this.applyMapZoom(current * (1 + step), this.toViewportLocal(position.x, position.y))) {
            reportGuideComplete('battleZoomed');
        }
    }

    /**
     * 把落点夹回可拖动范围：以整盘包围盒中心为基准，四周留 `MAP_EDGE_MARGIN_*` 余量。
     *
     * 落点（我方主城）也必须过这一关 —— 否则 `setMapFocus` 给一个贴边的坐标，
     * 镜头会停在拖动范围之外，下一次 `SIZE_CHANGED` 把它弹回去，玩家看到镜头自己跳一下。
    */
    private clampMapOffset(x: number, y: number, scale: number): { x: number; y: number } {
        const viewport = this.mapViewportTransform;
        const bounds = this.mapBounds;
        const center = this.mapCenterAtScale(scale);
        const halfMapWidth = (bounds.maxX - bounds.minX) * scale / 2;
        const halfMapHeight = (bounds.maxY - bounds.minY) * scale / 2;
        const maxX = Math.max(0, halfMapWidth - viewport.width / 2 + ZCGameHUDView.MAP_EDGE_MARGIN_X);
        const maxY = Math.max(0, halfMapHeight - viewport.height / 2 + ZCGameHUDView.MAP_EDGE_MARGIN_Y);
        return {
            x: Math.max(center.x - maxX, Math.min(center.x + maxX, x)),
            y: Math.max(center.y - maxY, Math.min(center.y + maxY, y)),
        };
    }

    private applyMapOffset(): void {
        const scale = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        const next = this.clampMapOffset(this.mapOffsetX, this.mapOffsetY, scale);
        this.mapOffsetX = next.x;
        this.mapOffsetY = next.y;
        this.mapLayer.setPosition(this.mapOffsetX, this.mapOffsetY, 0);
        this.fitMapBackground();
    }
}
