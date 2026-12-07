import { ZCBuildingType, ZCTileState } from './ZCGameTypes';

/**
 * 野怪格表现参数与三态染色规则（纯数值逻辑，不依赖引擎接口）。
 * 统一定义野怪头顶血条、集火按钮、集火特效的垂直排布以及未激活、已激活与已占领三种身体染色状态。
 */

// 头顶元素纵向排布

/**
 * 集火按钮区或集火特效底边相对血条顶边的间隙像素（独立于血条与角色头顶的间隔）。
 */
export const ZC_MONSTER_FOCUS_GAP_ABOVE_BAR = 3;

/**
 * 计算集火特效锚点的纵向位置。
 * 因集火特效骨骼美术主体绘于节点原点上方，需先扣除按缩放折算的底部抬升偏移量，保证视觉底边准确落在目标基线上。
 */
export function zcMonsterFocusSpineY(barTopY: number, artLiftPx: number,
    gapAboveBar = ZC_MONSTER_FOCUS_GAP_ABOVE_BAR): number {
    return barTopY + gapAboveBar - (Number.isFinite(artLiftPx) ? artLiftPx : 0);
}

/**
 * 集火特效相对原始预制体的附加放大倍率，与预制体自身缩放相乘以保留美术调整空间。
 */
export const ZC_MONSTER_FOCUS_SPINE_SCALE = 1.5;

/** 无法读取骨骼包络高度时使用的默认美术底部抬升量（未缩放骨架单位）。 */
export const ZC_MONSTER_FOCUS_SPINE_ART_LIFT = 200;

export function zcMonsterFocusSpineScale(baseScaleY: number): number {
    const base = Number.isFinite(baseScaleY) && baseScaleY !== 0 ? Math.abs(baseScaleY) : 1;
    return base * ZC_MONSTER_FOCUS_SPINE_SCALE;
}

/**
 * 计算集火特效美术底边相对节点原点的屏幕像素偏移，读取不到骨骼偏移或数值非法时回退兜底值。
 */
export function zcMonsterFocusSpineArtLiftPx(boundsY: number | null | undefined, scaleY: number): number {
    const raw = Number.isFinite(boundsY) ? Math.abs(boundsY as number) : ZC_MONSTER_FOCUS_SPINE_ART_LIFT;
    const scale = Number.isFinite(scaleY) ? Math.abs(scaleY) : 1;
    return raw * scale;
}

/**
 * 计算集火按钮（150 宽、42 高）中心点的纵向位置，使其底边落在血条顶边上方指定间距处。
 */
export function zcMonsterFocusButtonY(barTopY: number, halfButton: number,
    gapAboveBar = ZC_MONSTER_FOCUS_GAP_ABOVE_BAR): number {
    return barTopY + gapAboveBar + halfButton;
}

/**
 * 集火按钮「文案底边」与「按钮框顶边」之间的空隙（屏幕 px）。
 * 文案原本在按钮框正中，会压在交叉双剑上，所以移到框外紧贴。只留 2px：
 * 太多会飘到血条 / 野怪头上，看着断了关系。
 */
export const ZC_MONSTER_FOCUS_LABEL_GAP = 2;

/**
 * 集火文案节点的局部 y（按钮节点的子节点，原点 = 按钮中心）。
 * 三个入参都是屏幕 px（框高 / 文字高各取一半），结果与 prefab 字号、框高解耦：
 * 改字号不用再手调，文案底边恒定落在「按钮框顶边 + gap」之上。
 */
export function zcMonsterFocusLabelY(halfButton: number, halfLabel: number,
    gap = ZC_MONSTER_FOCUS_LABEL_GAP): number {
    const button = Number.isFinite(halfButton) ? halfButton : 0;
    const label = Number.isFinite(halfLabel) ? halfLabel : 0;
    return button + gap + label;
}

// 野怪身体三态染色

/**
 * 野怪身体染色状态枚举：
 * sleep 未激活，压暗灰色提示尚不可直接集火；
 * awake 已激活可集火，叠加暗红色提示正在交战目标；
 * captured 已被玩家方打下并占领，恢复正常亮色。
 */
export enum ZCMonsterTintState {
    Sleep = 'sleep',
    Awake = 'awake',
    Captured = 'captured',
}

export interface IZCMonsterTint {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
}

/**
 * 未激活状态的灰暗压亮通道值（0 到 255）。
 * 通过骨骼顶点色乘算降低亮度以表现沉睡未醒的观感，同时保留骨骼插槽与透明度动画。
 */
export const ZC_MONSTER_SLEEP_GRAY = 0xB4;

/**
 * 未激活状态的整体不透明度固定为 255。
 * 野怪沉睡态保持本体完全不透，避免地格穿帮，仅通过颜色压亮区分未激活外观。
 */
export const ZC_MONSTER_SLEEP_ALPHA = 255;

/** 已激活可击打状态的暗红叠加色通道倍率。 */
export const ZC_MONSTER_AWAKE_RED = 0x96;
export const ZC_MONSTER_AWAKE_GREEN = 0x54;
export const ZC_MONSTER_AWAKE_BLUE = 0x54;

export const ZC_MONSTER_TINTS: Readonly<Record<ZCMonsterTintState, IZCMonsterTint>> = Object.freeze({
    [ZCMonsterTintState.Sleep]: { r: ZC_MONSTER_SLEEP_GRAY, g: ZC_MONSTER_SLEEP_GRAY, b: ZC_MONSTER_SLEEP_GRAY, a: ZC_MONSTER_SLEEP_ALPHA },
    [ZCMonsterTintState.Awake]: { r: ZC_MONSTER_AWAKE_RED, g: ZC_MONSTER_AWAKE_GREEN, b: ZC_MONSTER_AWAKE_BLUE, a: 255 },
    // 已被玩家占领的野怪不再额外染色，返回 null 由视图写入纯白原色。
    [ZCMonsterTintState.Captured]: { r: 255, g: 255, b: 255, a: 255 },
});

/**
 * 计算当前地块野怪对应的身体染色状态；非野怪地块返回 null。
 * 先判断归属（非中立代表已占领并返回 captured），再判断存活并处于集火激活态，其余返回 sleep。
 */
export function zcMonsterTintStateOf(input: {
    readonly monster: boolean;
    readonly owner: string;
    readonly awake: boolean;
    readonly hp: number;
}): ZCMonsterTintState | null {
    if (!input.monster) return null;
    if (input.owner !== 'neutral') return ZCMonsterTintState.Captured;
    if (input.awake && (input.hp > 0 || !Number.isFinite(input.hp))) return ZCMonsterTintState.Awake;
    return ZCMonsterTintState.Sleep;
}

/**
 * 未激活时骨架的动画倍速：慢速待机，看得出「还没醒」。
 *
 * 另外两态一律 1 —— `captured` 尤其不能留 0.35，否则打下来的野怪像还在睡。
 */
export function zcMonsterIdleTimeScale(state: ZCMonsterTintState | null): number {
    return state === ZCMonsterTintState.Sleep ? 0.35 : 1;
}

// 集火操作不可用提示

/**
 * 集火按钮不可用原因码，null 表示允许切换集火：
 * notAdjacent 表示周围尚无己方已建成相邻地块；
 * cooldown 表示切换冷却时间尚未结束。
 */
export enum ZCMonsterFocusBlock {
    NotAdjacent = 'notAdjacent',
    Cooldown = 'cooldown',
}

/** 这一下真的切成功了，是「开」还是「关」。 */
export enum ZCMonsterFocusToggleKind {
    Started = 'started',
    Cancelled = 'cancelled',
}

/**
 * 一次集火切换的结果：成功给 `kind`，被拦给 `reason`，什么都不该发生两个都是 `null`。
 *
 * 控制器只认这一份结果决定弹哪句话 —— 不让视图 / 控制器自己猜「刚才那下成没成」。
 */
export interface IZCMonsterFocusToggleResult {
    readonly ok: boolean;
    readonly kind: ZCMonsterFocusToggleKind | null;
    readonly reason: ZCMonsterFocusBlock | null;
}

/**
 * 集火相关的屏幕中央提示文案（走公共吐司 `Toast.show`）。
 *
 * 集中放这里而不是散在视图 / 控制器里：同一句话既可能被别处复用，
 * 也是用例唯一要断言的字符串。
 */
export const ZC_MONSTER_FOCUS_TOAST: Readonly<Record<ZCMonsterFocusBlock | ZCMonsterFocusToggleKind, string>> = Object.freeze({
    [ZCMonsterFocusBlock.NotAdjacent]: '相邻地块才能集火野怪',
    [ZCMonsterFocusBlock.Cooldown]: '集火冷却中，请稍候',
    [ZCMonsterFocusToggleKind.Started]: '开始激活野怪',
    [ZCMonsterFocusToggleKind.Cancelled]: '集火取消',
});

// 集火按钮三档视觉表现

/**
 * 集火按钮特效的三档视觉态：
 * locked 无相邻己方地块，定格并压灰；
 * idle 可集火（可激活），循环动画，不压灰；
 * active 野怪已激活，同样循环、原色。
 * 灰只跟解锁走，不跟野怪三态走：按钮恒可点，能不能集火由模型判并弹吐司，再压灰会让人看不出能点。
 */
export enum ZCMonsterFocusSpineVisual {
    Locked = 'locked',
    Idle = 'idle',
    Active = 'active',
}

/**
 * 按解锁条件与野怪状态算按钮视觉档位。tintState 仍是「野怪醒没醒」的唯一真源，
 * idle / active 的区别留给将来的表现用，颜色不由它决定。
 */
export function zcMonsterFocusSpineVisualOf(input: {
    readonly unlocked: boolean;
    readonly tintState: ZCMonsterTintState | null;
}): ZCMonsterFocusSpineVisual {
    if (!input.unlocked) return ZCMonsterFocusSpineVisual.Locked;
    return input.tintState === ZCMonsterTintState.Sleep ? ZCMonsterFocusSpineVisual.Idle : ZCMonsterFocusSpineVisual.Active;
}

// 野怪被收服后的「重生点」与出生表现

/**
 * 被收服的野怪从哪一格出生，四级兜底（产品口径，别调换）：
 * ① 玩家主城 hq → ② 任意兵营 barracks → ③ 已占据的格子 → ④ 野怪自己那一格（原地）。
 * 判据只看「这一格还是不是那栋楼」：owner 对得上、building 是目标类型、hp > 0 且不是废墟；
 * 城墙不影响。③ 取离野怪最近的占据格（同距 id 小优先），保证回放一致。纯函数、零 cc。
 */
export function zcReinforcementSpawnHexOf(
    hexes: readonly {
        readonly id: number;
        readonly owner: string;
        readonly building: string;
        readonly hp: number;
        readonly state?: string;
    }[],
    owner: string,
    fallbackHexId: number,
    fallbackX = 0,
    fallbackY = 0,
    positionOf?: (hex: { readonly id: number }) => { readonly x: number; readonly y: number } | null,
): number {
    let barracks = -1;
    let owned = -1;
    let ownedDistance = Infinity;
    for (const hex of hexes) {
        if (hex.owner !== owner || hex.state === ZCTileState.Ruins) continue;
        const alive = hex.building !== ZCBuildingType.None && hex.hp > 0;
        if (alive && hex.building === ZCBuildingType.Hq) return hex.id;
        if (alive && hex.building === ZCBuildingType.Barracks && (barracks < 0 || hex.id < barracks)) barracks = hex.id;
        //  ③ 的候选：所有己方格（含建筑格）里离野怪最近的那一个；同距取 id 小的。
        const point = positionOf ? positionOf(hex) : null;
        const distance = point ? (point.x - fallbackX) ** 2 + (point.y - fallbackY) ** 2 : 0;
        if (distance < ownedDistance || (distance === ownedDistance && owned >= 0 && hex.id < owned)) {
            owned = hex.id;
            ownedDistance = distance;
        }
    }
    if (barracks >= 0) return barracks;
    if (owned >= 0) return owned;
    return fallbackHexId;
}

//  「出生光柱倍率 / 本体 0.1→1 曲线」不在这里：它们是纯表现参数，归视图层
//  （`view/ZCGameViewUtil.ts` 的 `ZC_TAMED_SPAWN_*` / `zcTamedSpawnGrowScale`）。
//  本文件只留「从哪一格出生」这条模型判据。
