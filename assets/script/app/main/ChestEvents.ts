/** 宝箱域意图事件；纯 TS 不依赖 cc，视图只 emit，由 MainPage 订阅后转给 NewTreasureRepository。 */
export const CHEST_EVENTS = {
    /** 异步对战宝箱成功开启后的奖励 `{ goods }`，由来源主页面对应的组合层展示。 */
    REWARDS: 'chest:rewards',
    /**
     * 领地战斗胜利后掉落宝箱的一次性边沿；载荷 `{ origin, cellId }`，origin 为胜利格心的世界坐标，
     * null 时页面用默认起飞点。
     */
    DROP_FLIGHT: 'chest:drop-flight',
    /** 点了某一格的按钮；载荷为界面下标 0~3（不是服务端 1~4 的 item.index）。 */
    SLOT_ACTION: 'chest:slot-action',
    /** 宝箱栏收起（点折叠箭头 / 领奖后自动收）。 */
    COLLAPSE: 'chest:collapse',
    /** 翻页：-1 上一页，1 下一页。 */
    PAGE: 'chest:page',

    /** 关闭（×、暗底）。 */
    CLOSE: 'chest-detail:close',
    /** 花银币跳过倒计时开箱（NewTreasureRepository.fastOpen）。 */
    FAST_OPEN: 'chest-detail:fast-open',
    /** 倒计时到点后开箱（NewTreasureRepository.open）。 */
    OPEN: 'chest-detail:open',
} as const;
