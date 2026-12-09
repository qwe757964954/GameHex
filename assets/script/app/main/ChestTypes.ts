/** 宝箱领域模型（零 cc 依赖）：视图与 NewTreasureRepository 共用，避免数据层被引擎拖累。 */

/** 一屏的宝箱格数（对应 prefab 里 4 个 `ChestSlot` 实例）。 */
export const CHEST_SLOT_COUNT = 4;
/** 空槽位点「开始战斗」消耗的体力。 */
export const CHEST_EMPTY_SLOT_STAMINA_COST = 50;

/** 宝箱格状态；按规则 302 用 as const 对象 + 派生类型，不用 enum。 */
export enum ChestSlotState {
    Empty = 'empty',
    Counting = 'counting',
    Ready = 'ready',
    Locked = 'locked',
}

/** 格子按钮的行为。 */
export enum ChestSlotAction {
    Activate = 'activate',
    Open = 'open',
    Battle = 'battle',
    SpeedUp = 'speedUp',
}

/** 一格的数据。 */
export interface IChestSlotData {
    /** 服务端槽位下标，固定为 1～4；界面数组下标为 0～3。 */
    index: number;
    state: ChestSlotState;
    /** 「宝箱名字」；空槽位不用。 */
    name: string;
    /** 剩余秒数（`Counting` 画进度与文本）。 */
    remainSeconds: number;
    /** 总秒数（进度条分母，`<= 0` 视为没有进度）。 */
    totalSeconds: number;
    /** 按钮行为。 */
    action: ChestSlotAction;
    /** 队列有其他宝箱正在计时时，未激活的宝箱不可解锁。 */
    readonly canActivate: boolean;
    /** 空槽位的体力消耗（`Battle` 才显示闪电 + 数字）。 */
    cost: number;
}

/**
 * 队列里现在有没有**「可开启」（`Ready`）的宝箱** —— 入口 icon 该不该「一直晃」的判据。
 *
 * 需求 2026-12-03：「当战斗掉落宝箱有可打开（**不是可解锁**）的宝箱时，宝箱播放抖动动画」。
 * 这两种状态在数据层是分开的两档，别写成 `state !== Empty`：
 * · `Locked`  = 还没解锁（点一下要花时间/资源去解锁）⇒ **不晃**：那是「可以花体力」，不是「有东西可拿」；
 * · `Counting`= 解锁倒计时中 ⇒ 也不晃，还没到手；
 * · `Ready`   = 倒计时结束、点开就给奖励 ⇒ **只有它**该催玩家点。
 *
 * 纯函数、零 `cc`：判据放在领域模型这层，视图只管「亮 / 不亮」，单测直接枚举四种状态。
 */
export function chestEntryIdleShakeHinted(slots: readonly { readonly state: ChestSlotState }[]): boolean {
    return slots.some((slot) => slot.state === ChestSlotState.Ready);
}

/** 空槽位到几颗才催玩家「再去打一局」（需求 2026-12-09：**大于等于 2**）。 */
export const CHEST_ENTRY_EMPTY_SHAKE_COUNT = 2;

/**
 * 空槽位够多 ⇒ 入口 icon 也该晃 —— 催玩家「还有位置，再去打一局拿宝箱」。
 *
 * 需求 2026-12-09：「战斗宝箱的空槽位大于等于 2 时，播放抖动动画」。
 * 与 {@link chestEntryIdleShakeHinted} **分开两条判据**，别并成一个布尔：
 * · 那条是「有东西可拿」（`Ready`），金光特效也只认它；
 * · 这条是「有空位可打」（`Empty` 计数 ≥ {@link CHEST_ENTRY_EMPTY_SHAKE_COUNT}），
 *   箱子全空时根本没有可开的箱子，给它挂金光会一直在闪。
 *
 * 纯函数、零 `cc`：阈值可传，单测直接枚举 0/1/2/3/4 个空槽。
 */
export function chestEntryEmptySlotsHinted(
    slots: readonly { readonly state: ChestSlotState }[],
    threshold = CHEST_ENTRY_EMPTY_SHAKE_COUNT,
): boolean {
    let empties = 0;
    for (const slot of slots) {
        if (slot.state === ChestSlotState.Empty) empties += 1;
    }
    return empties >= Math.max(1, threshold);
}

export function withChestActivationAvailability(
    slots: readonly Omit<IChestSlotData, 'canActivate'>[],
): readonly IChestSlotData[] {
    const hasActiveUnlock = slots.some((slot) => slot.state === ChestSlotState.Counting);
    return slots.map((slot) => ({
        ...slot,
        canActivate: slot.action === ChestSlotAction.Activate && !hasActiveUnlock,
    }));
}


/** 奖励说明格数，与 prefab 的 Slot1..5 一一对应；改数必须同步改 prefab，否则露空槽或丢奖励。 */
export const CHEST_DETAIL_REWARD_SLOTS = 5;

/** 一格「奖励说明」：品质框档位 + 图标 + 数量 + 概率（`ratePercent` 是**百分比**，70 ⇒ 显示 70%）。 */
export interface IChestDetailRewardData {
    readonly resId: number;
    readonly amount: number;
    readonly ratePercent: number;
    /** `icon` 字段拼好的可加载路径（取不到为空串）。 */
    readonly icon: string;
    /** 奖励道具品质（1..8，决定格子用哪个品质框）。 */
    readonly quality: number;
}

/** 详情弹窗纯数据；本文件零 cc 依赖，帧由页面按 icon / 品质加载后注入。 */
export interface IChestDetailData {
    readonly index: number;
    readonly cardBoxId: number;
    readonly name: string;
    readonly quality: number;
    /** 宝箱图标路径（`icons/item/...`）。 */
    readonly icon: string;
    readonly rewards: readonly IChestDetailRewardData[];
    /** 「立即打开」的货币消耗（`cardBoxOpenNow` 的第一段）；`0` = 不显示价格。 */
    readonly fastOpenCost: number;
    /** 剩余秒数（倒计时中才有意义）。 */
    readonly remainSeconds: number;
    readonly state: ChestSlotState;
    readonly action: ChestSlotAction;
    readonly canActivate: boolean;
}

/** 秒数 → HH:MM:SS（固定三位，设计稿不能省小时位）；栏与详情弹窗共用这一份格式。 */
export function formatChestCountdown(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    return [hours, minutes, rest].map((value) => String(value).padStart(2, '0')).join(':');
}

/** 按钮文案的唯一出处：栏与详情弹窗共用（解锁 / 等待解锁 / 加速 / 开启 / 开始战斗）。 */
export function chestActionCaption(action: ChestSlotAction, canActivate = true): string {
    if (action === ChestSlotAction.Battle) return '开始战斗';
    if (action === ChestSlotAction.SpeedUp) return '加速';
    if (action === ChestSlotAction.Activate) return canActivate ? '解锁' : '等待解锁';
    return '开启';
}


/** 格按钮的去向；与 chestActionCaption 配套，可按值单测。 */
export enum ChestActionRoute {
    Battle = 'battle',
    Blocked = 'blocked',
    OpenDirect = 'open-direct',
    Detail = 'detail',
}

/**
 * 按 action 决定去向：空槽进匹配、等待解锁只提示、可开启直开、其余弹详情。
 */
export function chestActionRoute(action: ChestSlotAction, canActivate: boolean): ChestActionRoute {
    if (action === ChestSlotAction.Battle) return ChestActionRoute.Battle;
    if (action === ChestSlotAction.Activate && !canActivate) return ChestActionRoute.Blocked;
    if (action === ChestSlotAction.Open) return ChestActionRoute.OpenDirect;
    return ChestActionRoute.Detail;
}
