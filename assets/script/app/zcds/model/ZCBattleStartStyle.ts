/**
 * 对局开局横幅特效的样式规则（不依赖引擎运行时）。
 * 横幅仅在入场全景停留窗口内播放一次，推镜开始后不再触发；宽度按 720 分辨率等比铺满。
 */

/**
 * 开局特效骨架中的入场动画名称。
 * 对应骨骼数据内的入场动画片段，用于在进入对局时播完即收。
 */
export const ZC_BATTLE_START_ANIMATION = 'dzks_xinxi';

/** 静态版动画名（只用于用例核对骨架；正式流程不播这一条）。*/
export const ZC_BATTLE_START_STATIC_ANIMATION = 'dzks_xinxi_jingtai';

/**
 * 特效中心相对屏幕中心的竖直偏移（逻辑 px，正数 = 上移）。
 *
 * 0 = 屏幕正中。开局时棋盘正被完整展示，横幅压在正中不会挡住关键信息
 * （顶部四格与左侧玩家列表都在外边距里）；要挪位置只改这一个数。
 */
export const ZC_BATTLE_START_CENTER_OFFSET_Y = 0;

/**
 * 骨架到货太晚、clip 时长又读不出来的兜底存活时长（秒）。
 *
 * 正常路径按 `zcUiBannerClipSecondsOf` 定 `scheduleOnce`；这条只在读不到时长时生效
 * —— 宁可多留一会儿再收，也不能让节点永久挂在 HUD 上（下一局会看到上一局的横幅）。
 */
export const ZC_BATTLE_START_FALLBACK_SECONDS = 3;
