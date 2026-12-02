import type { IZCBattlePresentationArt } from '../application/ZCBattleRuntimeContract';
import { easing, ProgressBar, SpriteFrame } from 'cc';
import {
    HEX_GRID_CONTENT_LIFT,
    HEX_GRID_FACE_HEIGHT,
    HEX_GRID_FACE_WIDTH,
    HEX_GRID_IMAGE_HEIGHT,
    HEX_GRID_IMAGE_WIDTH,
    HEX_GRID_LOGICAL_COLUMN_STEP,
    HEX_GRID_LOGICAL_ROW_STEP,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
} from '../../../core/hex/HexGridLayout';
import { ZCFaction, ZCOwner } from '../model/ZCMapConfig';
import { ZC_PORTAL_FLIGHT_SECONDS } from '../model/ZCBattlePresentationQueue';

export const ZC_MAP_PRESENTATION_SCALE = 1;

/** Grid spacing derived from the 123×90 hex face: columns 92.25px, rows 90px.*/
const ZC_HEX_COLUMN_SPACING = HEX_GRID_VIEW_COLUMN_SPACING;
const ZC_HEX_ROW_SPACING = HEX_GRID_VIEW_ROW_SPACING;
/** Camera bounds use the full tile image, including its transparent padding.*/
export const ZC_HEX_VIEW_WIDTH = HEX_GRID_IMAGE_WIDTH;
export const ZC_HEX_VIEW_HEIGHT = HEX_GRID_IMAGE_HEIGHT;
export const ZC_LAND_TOP_CENTER_LIFT = HEX_GRID_CONTENT_LIFT;
/** ZCMapConfig.createHexConfig 的逻辑间距换算。*/
const ZC_MAP_SCALE_X = ZC_HEX_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP;
const ZC_MAP_SCALE_Y = ZC_HEX_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP;

export function mapToViewX(x: number): number { return x * ZC_MAP_SCALE_X; }
export function mapToViewY(y: number): number { return y * ZC_MAP_SCALE_Y; }

/**
 * 战斗表现项「到点了没」的唯一判据：`startedAt` 落在未来 ⇒ `false`。
 *
 * 逻辑层允许把 `startedAt` 推到未来（`castBoltLine` 的逐道落雷、`ZCProjectileSystem` 的延迟出发），
 * 视图侧必须照它整条不建节点，避免未到点的特效在负进度时被钳制提前渲染。
 *
 * 取不到 `startedAt`（`undefined` / `NaN`）一律视为已到点立刻出现。
*/
export function zcCombatEffectEntered(startedAt: number | undefined | null, now: number): boolean {
    if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return true;
    return startedAt <= now;
}

export function portalFlightProgress(startedAt: number, now: number): number {
    return Math.max(0, Math.min(1, (now - startedAt) / ZC_PORTAL_FLIGHT_SECONDS));
}

export function portalFlightLift(progress: number): number {
    const p = Math.max(0, Math.min(1, progress));
    return 4 * p * (1 - p) * HEX_GRID_FACE_HEIGHT;
}

/**
 * 开局镜头的落点：我方主城那一格的视图坐标；地图还没定主城时为 `null`。
 *
 * 口径与 `ZCGameModel.homeId(ZCOwner.Player)` 一致：`homes[0]` 优先、缺省退回 `playerHomeId`。
 * 与人数无关 —— 3 / 4 人图上 `homes[0]` 仍然是我方（第 1 席）主城。
 * `cityMode === 'select'` 一律返回 `null`：该模式主城需待选点确认后确定。
*/
export function buildPlayerHomeFocus(
    map: Readonly<{
        homes?: readonly number[];
        playerHomeId: number;
        cityMode?: string;
        hexes: readonly Readonly<{ x: number; y: number }>[];
    }>,
): { x: number; y: number } | null {
    if (map.cityMode === 'select') return null;
    const homeId = (map.homes && map.homes.length > 0) ? map.homes[0] : map.playerHomeId;
    if (homeId < 0) return null;
    const home = map.hexes[homeId];
    return home ? { x: mapToViewX(home.x), y: mapToViewY(home.y) } : null;
}

/**
 * 计算每格需要绘制的六边，保证每条边只由一个格子画（避免两边叠线颜色加深）。
 *
 * 返回值按位编码：
 * - bit 0..5  = boundary（外边界边）：无邻居、或 owner 与邻居不同（阵营交界 / vs 中立），
 * 由阵营方画外轮廓；中立格之间共享的褐色网格线也放这里。
 * - bit 8..13 = internal（同阵营内部线）：邻居与自己同阵营，按 id 小的画细线。
 *
 * edge 顺序与六边顶点一致：右上、上、左上、左下、下、右下。
 *
 * 传入 `out` 时复用该 Map（先 clear 再重填），供高频路径消除每帧分配。
*/
export function buildTerritoryBoundaryMasks(
    map: ReadonlyArray<Readonly<{ id: number; playable: boolean; x: number; y: number; neighbors: readonly number[] }>>,
    ownerForHex: (hexId: number) => ZCFaction,
    out?: Map<number, number>,
): ReadonlyMap<number, number> {
    const masks = out ?? new Map<number, number>();
    masks.clear();
    for (const hex of map) {
        if (!hex.playable) continue;
        const owner = ownerForHex(hex.id);
        let boundary = 0;
        let internal = 0;
        for (let edge = 0; edge < 6; edge += 1) {
            const normal = Math.PI / 3 * edge + Math.PI / 6;
            // 法线只跟边有关：cos/sin 每条边算一次，别放进邻居内层重复算（逐位等价）。
            const normalCos = Math.cos(normal);
            const normalSin = Math.sin(normal);
            let adjacentId: number | null = null;
            let best = -Infinity;
            for (const id of hex.neighbors) {
                const neighbor = map[id];
                if (!neighbor || !neighbor.playable) continue;
                const dx = neighbor.x - hex.x;
                const dy = neighbor.y - hex.y;
                // `hypot` 带溢出保护（多一层分支与前置缩放）；格距不可能溢出，直接用 sqrt。
                // 2026-11-16 以 `tmp/perf/mask-sqrt-compare.ts` 对 15 张图 × 3 种归属逐格比对：
                // 换成 sqrt 后 mask 完全相同（0 差异），不影响邻居平局归属。
                const alignment = (dx * normalCos + dy * normalSin)
                    / Math.max(1, Math.sqrt(dx * dx + dy * dy));
                if (alignment > best) { best = alignment; adjacentId = id; }
            }
            if (best <= 0.7) adjacentId = null;
            if (adjacentId === null) {
                // 地图外边界：自己画粗线。
                boundary |= 1 << edge;
                continue;
            }
            const neighborOwner = ownerForHex(adjacentId);
            if (owner !== neighborOwner) {
                // 阵营交界边：只由阵营方画粗外轮廓；中立格不画（避免和阵营粗线叠）。
                if (owner !== 'neutral') boundary |= 1 << edge;
            } else if (hex.id < adjacentId) {
                // 同 owner（同阵营 / 都中立）内部边：id 小的画一次，避免两边叠线。
                if (owner === 'neutral') boundary |= 1 << edge;
                else internal |= 1 << edge;
            }
        }
        masks.set(hex.id, boundary | (internal << 8));
    }
    return masks;
}

/** 血条只在被攻击后显示这一时长，避免满血战场挂满血条。*/
export const HEALTH_BAR_VISIBLE_SECONDS = 3;

/**
 * 是否在血条显示窗口内。
 * lastDamagedAt 为 null（从没挨打）不算，否则开局前 3 秒满血目标都会顶血条。
*/
export function isHealthBarVisible(lastDamagedAt: number | null, now: number): boolean {
    if (lastDamagedAt === null || !Number.isFinite(lastDamagedAt) || !Number.isFinite(now)) return false;
    return now - lastDamagedAt < HEALTH_BAR_VISIBLE_SECONDS;
}

/**
 * 阵营 → 血条填充图。四家各一张：我方蓝 / 敌红 / 敌2 黄 / 敌3 紫。
 *
 * R25「不同阵营区分不同的血条」：第 4 家原本与 `enemy` 共用红图（蓝湖「多队伍」稿只出了三色），
 * 四家同场时两条红条分不清谁是谁。紫色取自项目里已有但一直没用的 `buildings/jindutiao_p.png`
 * （实测 `#8b5af5`，与 `ZC_CLIENT_COLORS.enemy3Edge` 的 `#bd49fb` 同色相系），所以不需要新美术。
 *
 * 穷举写 `switch` 而不是 `if` 链：四个席位一眼能对完，新增席位时这行是唯一要动的地方。
 * `default` 只兜 `neutral` 与未来可能出现的野怪席位 —— 它们没有「血条阵营色」这个概念，统一按敌方红。
*/
export function pickHealthBarFill(
    owner: ZCFaction,
    player: SpriteFrame,
    enemy: SpriteFrame,
    enemy2: SpriteFrame,
    enemy3: SpriteFrame,
): SpriteFrame {
    switch (owner) {
        case ZCOwner.Player: return player;
        case ZCOwner.Enemy2: return enemy2;
        case ZCOwner.Enemy3: return enemy3;
        default: return enemy;
    }
}

/**
 * 血条比例（`0~1`）。
 *
 * `maxHp` 非法（`0` / `NaN` / 负）一律 `0` —— 与 `updateHealthBar` 的 `valid` 判据同一口径，
 * 血条本体、扣血白条、可见性判断都从这一个函数取比例，避免三处各写一遍钳位。
*/
export function healthBarRatio(hp: number, maxHp: number): number {
    if (!Number.isFinite(maxHp) || maxHp <= 0) return 0;
    if (!Number.isFinite(hp)) return 0;
    return Math.max(0, Math.min(1, hp / maxHp));
}

/** 血条按阵营换填充图（贴图自带颜色，不再走 `color` 染色），并刷新比例与可见性。*/
export function updateHealthBar(bar: ProgressBar | null, hp: number, maxHp: number, fill: SpriteFrame): void {
    if (!bar) return;
    const valid = Number.isFinite(maxHp) && maxHp > 0;
    bar.node.active = valid;
    bar.progress = healthBarRatio(hp, maxHp);
    // 同帧每个单位/地块都会走到这里，只在阵营真的变了时才写 spriteFrame。
    if (bar.barSprite && bar.barSprite.spriteFrame !== fill) bar.barSprite.spriteFrame = fill;
}

// 扣血白条：被扣掉的那一段先变白，再从右往左缩没，露出黑色底框（2026-10-27 需求）。

/**
 * 白条的存活时长（秒）。
 *
 * 0.13s 短到「看得见是个过程、又不拖节奏」：比一帧长（60fps 下约 8 帧），
 * 比受击特效的 0.15s 略短 —— 白条收干净时那一下打击感刚好落地。
*/
export const HEALTH_BAR_DAMAGE_TRAIL_SECONDS = 0.13;

/**
 * 白条的收缩比例：`1` = 刚挨打（白条满宽），`0` = 播完（收干净）。
 *
 * 用 smoothstep（`t²(3−2t)`）而不是线性：0.13s 太短，线性在起停两端各有一帧硬边，
 * smoothstep 两端速度都是 0，看上去才像被「吸」回去而不是被「切」掉。
*/
export function healthBarDamageTrailScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
    if (elapsed >= HEALTH_BAR_DAMAGE_TRAIL_SECONDS) return 0;
    const progress = elapsed / HEALTH_BAR_DAMAGE_TRAIL_SECONDS;
    return 1 - easing.smooth(progress);
}

/**
 * 白条这一帧该画的像素宽 = `totalLength ×（扣血前 − 当前）× 收缩比例`。
 *
 * 白条的左缘钉在填充条的右缘上（宽度变化只让右缘往左走），所以 width 就是它盖住的那段。
 * 血量回升 / 没掉血 / 参数脏 ⇒ `0`（不画）。
*/
export function healthBarDamageTrailWidth(
    totalLength: number,
    progress: number,
    fromProgress: number,
    elapsed: number,
): number {
    if (!Number.isFinite(totalLength) || totalLength <= 0) return 0;
    // 当前比例脏了就不画：宁可这一帧没有白条，也不能因为 `NaN → 0` 闪出一整条白的。
    if (!Number.isFinite(progress)) return 0;
    const to = Math.max(0, Math.min(1, progress));
    const from = Number.isFinite(fromProgress) ? Math.max(0, Math.min(1, fromProgress)) : 0;
    const span = from - to;
    if (span <= 0) return 0;
    return totalLength * span * healthBarDamageTrailScale(elapsed);
}

// 生成动画（「由小变大」）：卡牌揭示与建筑生成共用同一条弹性曲线。

/** 生成动画的起手缩放（`1` = 不弹；卡牌从这一档放大出来）。*/
export const POP_FROM_SCALE = 0.2;
/** 建筑生成的起手缩放（比卡牌更小：0.15 ≈ 收没后的「刚冒头」，跟卡牌淡出同拍出现）。*/
export const BUILDING_POP_FROM_SCALE = 0.15;
/** 冲出峰值的过冲量。*/
export const POP_PEAK_SCALE = 1.2;
/** 回落时穿过 1 的下探量 —— 弹性就来自这一下（收过头再弹回）。*/
export const POP_DIP_SCALE = 0.92;
/** 峰值落在生成段的正中。*/
export const POP_PEAK_AT = 0.5;
/** 下探最低点落在生成段的哪里。*/
export const POP_DIP_AT = 0.82;

/**
 * 生成动画曲线（纯函数）：`from → 1.2 → 0.92 → 1`，`t ∈ [0,1]`。
 *
 * 三段各有职责，合起来读作「蹦出来、收过头、稳稳落位」：
 * - `[0, 0.5)` easeOutCubic：出手快、有力量感地冲出峰值；
 * - `[0.5, 0.82)` easeInOutQuad：回落并穿过 1，把弹性做出来；
 * - `[0.82, 1]` easeOutQuad：从下探点柔顺落回 1。
 *
 * 卡牌（`ZCCardRevealView`）与建筑（`ZCHexView` 的建筑生成段）共用这一条
 * ——需求原文就是「建筑生成动画节奏类似卡牌生成」，各写一套迟早会分开跑。
 * `t` 会被 clamp 到 [0,1]，段外恒为 1。
*/
export function elasticPopScale(t: number, from: number = POP_FROM_SCALE): number {
    const k = t < 0 ? 0 : (t > 1 ? 1 : t);
    if (k < POP_PEAK_AT) {
        const eased = easing.cubicOut(k / POP_PEAK_AT);
        return from + (POP_PEAK_SCALE - from) * eased;
    }
    if (k < POP_DIP_AT) {
        const u = (k - POP_PEAK_AT) / (POP_DIP_AT - POP_PEAK_AT);
        const eased = easing.quadInOut(u);
        return POP_PEAK_SCALE + (POP_DIP_SCALE - POP_PEAK_SCALE) * eased;
    }
    const u = (k - POP_DIP_AT) / (1 - POP_DIP_AT);
    const eased = easing.quadOut(u);
    return POP_DIP_SCALE + (1 - POP_DIP_SCALE) * eased;
}

// 新点亮邻格的「生成动画」：由小到大 + 淡入，与地块脉冲同起同收（需求 2026-10-26）。

/**
 * 生成动画的起手缩放。
 *
 * 比卡牌的 `POP_FROM_SCALE`（0.2）大得多：邻格长出来的是地块图标 + 价格数字，
 * 从 0.2 起步看着像"远处飞进来"，从 0.6 起步才读得出「这一格刚被点亮、正在长齐」。
 * 峰值 / 回落仍复用 `elasticPopScale` 同一条曲线（全篇生成动画同一族，别再写第二条）。
*/
export const DEVELOPABLE_SPAWN_FROM_SCALE = 0.6;
/**
 * 生成动画里「淡入」结束的进度占比 —— 到这里之后恒为 1。
 *
 * 0.55 ⇒ 只用了 0.5s 里的前 0.275s 在淡入，剩下的时间整段留给「长大 + 落位」：
 * 全程半透明地长大看着发虚，先看清轮廓再收口才像"生成"。
*/
const DEVELOPABLE_SPAWN_FADE_END = 0.55;

/**
 * 生成动画的不透明度（纯函数）：`[0, FADE_END)` 由 0 线性淡到 1，之后恒 1。
 *
 * 与 `elasticPopScale` 一起构成新邻格的生成表现（缩放走那条共用曲线，这里只管淡入）。
*/
export function developableSpawnOpacity(progress: number): number {
    const t = progress < 0 ? 0 : (progress > 1 ? 1 : progress);
    return t >= DEVELOPABLE_SPAWN_FADE_END ? 1 : t / DEVELOPABLE_SPAWN_FADE_END;
}

// 飘字「快进慢出」：前 45% 完成入场（位移 + 缩放 + 金币图标自转），后 55% 缓慢淡出。

/**
 * 飘字入场段占整条时长的比例（默认值；真源是 `ZCFloatTextView.entranceProgress` 这个 property，
 * 这里的常量只用来给它当缺省，避免两个数字各写一份）。
 *
 * 需求原文：「前 35% 时长内快速完成入场（位移 + 缩放），后 65% 时长内缓慢淡出，整体动画的总时长保持不变」；
 * 2026-10-15 追加入场占比 35% → 45%（`0.45`）：35% 时入场太急、位移「唰」一下就走完，
 * 读不出数字是从目标头顶飘出来的。放宽到 45% 后入场仍是少数派（慢出仍占 55%，「慢出」的定性不变）。
 *
 * 要么别调，要么连 `ZCGameFloatText.prefab` 上那份序列化值一起调 —— 面板值会把代码缺省顶掉。
*/
export const FLOAT_TEXT_ENTRANCE_PROGRESS = 0.45;

/**
 * 飘字的入场进度（`0 → 1`）：位移、缩放、金币图标自转共用它。纯函数。
 *
 * 前 `entranceProgress` 段套 easeOutCubic（起步最快、末段收稳，这就是「快进」的手感来源），
 * 之后恒 1 —— 数字「啪」地进到位就不再动，把剩下的时长整段留给淡出。
 *
 * 别退回「位移铺满整条时长」：那样数字全程都在飘，跟「入场」是两回事，
 * 而且慢速位移会一直抢走淡出的注意力。
*/
export function floatTextEntrance(progress: number, entranceProgress: number = FLOAT_TEXT_ENTRANCE_PROGRESS): number {
    // `entranceProgress <= 0`（瞬时入场）走下面 `progress >= span` 那一支，不必特判。
    const span = entranceProgress > 0 ? entranceProgress : 1e-6;
    const k = progress <= 0 ? 0 : (progress >= span ? 1 : progress / span);
    return easing.cubicOut(k);
}

/**
 * 飘字的不透明度系数（`1 → 0`）。纯函数。
 *
 * 入场段恒 `1`（数字还在「进」的时候不该同时变淡），之后在剩下的时长里线性淡出到 0。
 * 「慢出」要的是「匀速地慢慢消失」；这里再叠一层 easing 会让中段忽快忽慢、反而显脏。
*/
export function floatTextFade(progress: number, entranceProgress: number = FLOAT_TEXT_ENTRANCE_PROGRESS): number {
    const start = entranceProgress < 0 ? 0 : (entranceProgress > 1 ? 1 : entranceProgress);
    if (progress <= start) return 1;
    const span = 1 - start;
    if (span <= 0) return 0;
    return Math.max(0, 1 - (progress - start) / span);
}

/**
 * 飘字「慢出」段的收尾漂移进度（`0 → 1`）。纯函数。
 *
 * 配合 `FLOAT_TEXT_DRIFT_DISTANCE` 用：入场段恒 `0`（那段位移由 `floatTextEntrance` 自己走完），
 * 之后用 easeOutQuad（`u(2-u)`）慢慢推到 1 —— 起步还带着一点入场剩下的惯性、越往后越慢，
 * 最后几乎停住，只在整条飘字里多出 5~10px 的位移收尾。
 *
 * 存在的理由：入场一结束，数字会在剩下的时长里完全静止地淡出，
 * 读起来像「贴图卡在那儿被调透明度」而不是「飘走」。给一点点同向漂移就有惯性收尾的感觉。
 *
 * 幅度仍是像素级（5~10px）：这里的位移只负责「别显得死掉」，
 * 几十像素就会跟淡出抢注意力，变回「一直在飘」，等于把快进慢出又退回去。
*/
export function floatTextDrift(progress: number, entranceProgress: number = FLOAT_TEXT_ENTRANCE_PROGRESS): number {
    const start = entranceProgress < 0 ? 0 : (entranceProgress > 1 ? 1 : entranceProgress);
    if (progress <= start) return 0;
    const span = 1 - start;
    if (span <= 0) return 0;
    const u = Math.min(1, (progress - start) / span);
    return easing.quadOut(u);
}

/**
 * 慢出段收尾漂移的默认距离（像素），真源是 `ZCFloatTextView.driftDistance` 这个 property。
 *
 * 2026-10-15 由 4 提到 7（需求区间 5~10 的中值）：4px 在 720×1280 上太含蓄，
 * 慢出段那 55% 里几乎看不出在动，惯性收尾的感觉没出来。7px 能看见「还在飘」，又不至于抢淡出的戏。
*/
export const FLOAT_TEXT_DRIFT_DISTANCE = 7;

// 金币飘字（击杀掉落 / 矿区产出）不走「快进慢出」：掉落原地 + 迅速缩小消失。
//
// 2026-10-23 用户口径：「战斗内击杀，掉落的金币动画修改 —— 从上升的动画改成掉落在原地，迅速缩小消失」。
// 改前金币用的是和伤害同一套「上飘 + 淡出」：`y = offsetY + enter × riseDistance`（一路往上飘 46px），
// 数字和金币图标一起爬升、最后被调透明度。读起来像"战利品飞走了"，而掉落应该落在地上。

/** 金币飘字：掉落段的起点高度（像素，落点上方这么多 ⇒ 全程只往下走）。*/
export const FLOAT_TEXT_GOLD_DROP_PX = 18;
/** 金币飘字：掉落段占整条时长的比例（前 30% 落地）。*/
export const FLOAT_TEXT_GOLD_DROP_SPAN = 0.3;
/** 金币飘字：落地后停留多久（占整条时长）再开始缩没。*/
export const FLOAT_TEXT_GOLD_HOLD_SPAN = 0.15;
/** 金币飘字：起手弹出倍率（落地时收回 1）。*/
export const FLOAT_TEXT_GOLD_POP = 1.18;

/** 金币飘字某一刻的姿态。*/
export interface IFloatTextGoldFrame {
    /** 相对落点的纵向偏移（px）：恒 `>= 0`，掉落段从 `DROP_PX` 收到 0，之后一直是 0。*/
    readonly drop: number;
    readonly scale: number;
    readonly fade: number;
    /** 金币图标自转进度（0~1，只在掉落段走；落地后停住）。*/
    readonly spin: number;
}

/**
 * 金币飘字的掉落曲线（纯函数）：`掉落 → 停住 → 迅速缩小消失`。
 *
 * 三段（比例都相对整条飘字时长）：
 *
 * | 段 | 区间 | 表现 |
 * | --- | --- | --- |
 * | 掉落 | `0 ~ 30%` | 从落点上方 18px 加速落到落点（`k²` = 重力感），同时从 1.18 收回 1、图标转一圈 |
 * | 停住 | `30% ~ 45%` | 完全静止（`drop = 0`、`scale = 1`）—— 就是用户说的"掉落在原地" |
 * | 缩小消失 | `45% ~ 100%` | 边长按 `1 - k²` 加速缩到 0，同时 `1 - k²` 淡出 |
 *
 * `drop` 恒 `>= 0`（只向下）。这是与伤害飘字"下沉"、与旧金币"上飘"最本质的区别：
 * 一旦出现负值就说明又飘起来了，单测直接按 `>= 0` 卡。
 * 缩小段用 `k²`（加速）而不是线性：线性缩没读作"被拉小"，加速才像"一下收没了"。
*/
export function floatTextGoldDrop(progress: number): IFloatTextGoldFrame {
    const p = progress <= 0 ? 0 : progress >= 1 ? 1 : (Number.isFinite(progress) ? progress : 1);
    const dropSpan = FLOAT_TEXT_GOLD_DROP_SPAN > 0 ? FLOAT_TEXT_GOLD_DROP_SPAN : 1e-6;
    const holdSpan = FLOAT_TEXT_GOLD_HOLD_SPAN > 0 ? FLOAT_TEXT_GOLD_HOLD_SPAN : 0;
    const holdEnd = Math.min(1, dropSpan + holdSpan);
    if (p <= dropSpan) {
        const k = p / dropSpan;
        const fall = easing.quadIn(k);
        return {
            drop: FLOAT_TEXT_GOLD_DROP_PX * (1 - fall),
            scale: FLOAT_TEXT_GOLD_POP + (1 - FLOAT_TEXT_GOLD_POP) * fall,
            fade: 1,
            spin: k,
        };
    }
    if (p <= holdEnd) return { drop: 0, scale: 1, fade: 1, spin: 1 };
    const k = holdEnd >= 1 ? 1 : (p - holdEnd) / (1 - holdEnd);
    const shrink = easing.quadIn(k);
    return { drop: 0, scale: Math.max(0, 1 - shrink), fade: Math.max(0, 1 - shrink), spin: 1 };
}

// 建筑产金飘字（主城 / 金矿的周期产出）与击杀掉落刻意相反：从建筑顶部往上升 50px 并淡出。
//
// 2026-10-27 用户口径：「建筑生成金币的动画效果需要和单位被击杀掉落金币的动画效果区分开来，
// 建筑生成金币动画是播放金币 icon 和对应的数字 UI 从建筑的顶部往上升起 50px，并且变透明消失」。
//
// 为什么必须是两条曲线而不是给一条曲线加参数：这两个动效的语义方向是反的 ——
// 击杀掉落是"战利品落地"（从上往下、停住、缩没），建筑产出是"收益到账"（从下往上、飘散）。
// 共用一条曲线再加 `direction = ±1` 只会让两边都读不清，且改动一次就同时影响两个动效。

/** 建筑产金飘字：从建筑顶部往上升起的距离（像素，用户口径 50px）。*/
export const FLOAT_TEXT_GOLD_RISE_PX = 50;
/** 建筑产金飘字：上升段占整条时长的比例（其余时间停在顶端淡出）。*/
const FLOAT_TEXT_GOLD_RISE_SPAN = 0.7;
/** 建筑产金飘字：从这个进度开始淡出（先在上升段前 30% 保持全不透明，看得清数字）。*/
export const FLOAT_TEXT_GOLD_FADE_START = 0.3;
/**
 * 建筑顶部相对格心的偏移（像素）。
 *
 * = 地块 prefab `ZCGameHex.prefab` 里 `buildingSprite` 所在节点的上边缘：
 * `lpos.y 15.651 + 高 90 × BUILDING_ICON_SCALE 0.612 / 2 = 43.19`。
 * 飘字锚点是格心（`ZCGameModel` 传的是 `hexCenter`），所以"建筑顶部"= 格心 + 本值。
 * 换建筑图（`ZCGameHex.prefab` 的 BuildingIcon 尺寸 / 位置）或改 `BUILDING_ICON_SCALE` 时要重标。
 * 2026-11-11：建筑基准缩放 0.72 → 0.612（需求「缩小回 85%」），本值随之 48 → 43。
*/
export const FLOAT_TEXT_GOLD_INCOME_TOP_PX = 43;

/** 建筑产金飘字某一刻的姿态。*/
export interface IFloatTextGoldRiseFrame {
    /** 相对建筑顶部的上升量（px）：`0 → FLOAT_TEXT_GOLD_RISE_PX`，恒 `>= 0` 且单调不减。*/
    readonly rise: number;
    /** 透明度系数（1 → 0）：恒在 `[0, 1]`、单调不增。*/
    readonly fade: number;
}

/**
 * 建筑产金飘字的上升曲线（纯函数）：`边升边淡出`。
 *
 * | 段 | 区间 | 表现 |
 * | --- | --- | --- |
 * | 上升 | `0 ~ 70%` | `rise: 0 → 50px`，缓动 `k(2-k)`（起手快、快到顶收住，不是匀速电梯）；前 30% 不动 alpha |
 * | 淡出 | `30% ~ 100%` | `rise` 继续走到 50 后停住，alpha 按 `1 - u²` 加速收到 0 |
 *
 * `rise` 恒 `>= 0`（只向上）—— 与 `floatTextGoldDrop` 的 `drop >= 0`（只向下）正好互为镜像，
 * 单测两边都按符号卡：产金一旦往下掉、掉落一旦往上飘，就是接错了曲线。
*/
export function floatTextGoldRise(progress: number): IFloatTextGoldRiseFrame {
    const p = progress <= 0 ? 0 : progress >= 1 ? 1 : (Number.isFinite(progress) ? progress : 1);
    const riseSpan = FLOAT_TEXT_GOLD_RISE_SPAN > 0 ? Math.min(1, FLOAT_TEXT_GOLD_RISE_SPAN) : 1;
    const k = Math.min(1, p / riseSpan);
    const rise = FLOAT_TEXT_GOLD_RISE_PX * easing.quadOut(k);
    const fadeStart = Math.min(1, Math.max(0, FLOAT_TEXT_GOLD_FADE_START));
    const fadeSpan = 1 - fadeStart;
    const u = fadeSpan <= 0 ? 1 : Math.min(1, Math.max(0, (p - fadeStart) / fadeSpan));
    return { rise, fade: Math.max(0, 1 - u * u) };
}

// 生成单位抖动：「Y 拉 120% 回落 → X 拉 120% 回落」两段脉冲。
//  - 单位出生抖动：`ZCUnitView.playSpawnShake`（新兵自己抖一下，110% 档）；
//  - 建筑生成抖动：`ZCHexView.playBuildingShake`（建筑模型自己抖一下，需求 2026-10-15，120% 档）。
// 两者共用同一条脉冲，只有「谁在抖」不同：单位抖的是单位节点，建筑抖的是 BuildingIcon。
//
//  曲线本身已挪到 `core/hex/ShakePresentation`（2026-10-16 row14：领地冒险也要播同一条
//    建筑抖动，而 `app/territory` 不许反向依赖 `app/zcds`）。这里原样转发，
//    对局侧既有的 `from './ZCGameViewUtil'` 写法与数值全部不变；真源只有 core 那一处。
export {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_PHASE_SECONDS,
    SPAWN_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakePulse,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../../core/hex/ShakePresentation';

// 选择基地：跟随基地的【确认位置】按钮落点。

/**
 * 按钮与基地之间的格子单位数（需求原文：「按钮与基地之间保持 2 个格子单位的间距」）。
 *
 * 1 个格子单位 = 行距 `HEX_GRID_VIEW_ROW_SPACING`（90）= 同列上下邻格的中心距
 * —— 需求说的「正下方」就是同列方向，所以这里只能乘行距，别乘列距（92.25）：
 * 列距是斜邻居的横向分量，用它算出来的按钮会横向偏出去。
*/
export const SPAWN_BASE_CONFIRM_ROW_OFFSET = 2;

/**
 * 按钮中心相对基地中心的偏移（棋盘层局部坐标，y 上为正 ⇒ 负值 = 屏幕下方）。
 *
 * 取「中心到中心」而不是「基地底边到按钮顶边」：基地是随卡面尺寸变化的
 * Sprite，按边距算就得先知道它此刻多高，基地一换外观按钮就会跳；中心距与基地外观无关。
*/
export function spawnBaseConfirmOffsetY(): number {
    return -SPAWN_BASE_CONFIRM_ROW_OFFSET * HEX_GRID_VIEW_ROW_SPACING;
}

/** 基地格心（棋盘层局部坐标）→【确认位置】按钮的落点。*/
export function spawnBaseConfirmPoint(base: { x: number; y: number }): { x: number; y: number } {
    return { x: base.x, y: base.y + spawnBaseConfirmOffsetY() };
}

// 开局「点这里」提示：给金矿那一格套一圈整体描边、一直呼吸到金矿被点（需求 2026-10-26 改口径）。

/**
 * 呼吸一个完整周期的时长（秒）。
 *
 * 2026-10-26 由 `1.1s` 放慢到 `1.6s`：1.1s 读起来是「闪」，加快加深只会像频闪；
 * 1.6s 一呼一吸才像提示灯。改这个值会直接改手感，别顺手调。
*/
export const ZC_NEUTRAL_HINT_CYCLE_SECONDS = 1.6;
/** 呼吸的下限透明度（上限恒 1）。0.15 ⇒ 几乎退干净再涨回来，"呼吸"的幅度才看得见。*/
export const ZC_NEUTRAL_HINT_MIN_ALPHA = 0.15;

/**
 * 提示描边的透明度（纯函数）：`elapsed` 是进入对局后的秒数。
 *
 * 2026-10-26 改口径：需求从「闪 4 个周期就停」改成「一直呼吸到金矿被点」——
 * 所以本函数不再有窗口，只要 `elapsed >= 0` 就一直返回 `[MIN, 1]` 之间的值，
 * 「什么时候收手」只由目标还在不在决定（见 `ZCGameRenderWorld.renderNeutralHint`）。
 * 旧版末段那层 `(1-u)²` 收尾包络已删除：没有窗口就没有"收尾淡出"可做。
 *
 * 曲线本身仍是 `cos` 相位（`elapsed = 0` 最亮）：玩家一进场立刻看到描边，而不是先暗一拍。
 * 负值 / NaN / Infinity 一律返回 0 —— 调用方"看到 0 就先别画"这条判定仍然安全。
*/
export function zcNeutralHintAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = (elapsed % ZC_NEUTRAL_HINT_CYCLE_SECONDS) / ZC_NEUTRAL_HINT_CYCLE_SECONDS;
    return ZC_NEUTRAL_HINT_MIN_ALPHA
        + (1 - ZC_NEUTRAL_HINT_MIN_ALPHA) * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase));
}

/**
 * 提示线外发光的每一环透明度系数：由外到内，索引 0 = 最外一圈。
 *
 * 为什么要"多笔叠加"：`cc.Graphics` 的描边没有渐变（`strokeColor` 只有一个颜色，
 * 不能 `fillColor` 那样做梯度），项目里也没有适用于矢量线的发光材质 / 后处理，
 * 所以按用户给的第二方案（「叠加一个透明度过渡到边缘」）实现 —— 同一圈六边形按
 * 由粗到细描若干笔，越靠外越透明，叠出来就是 2px 的柔边。
 *
 * 数值是每环自己的系数（还要乘呼吸值 `zcNeutralHintAlpha`），不是累计值：
 * 后画的环会盖在先画的环上，实际观感是「越靠内越亮」的合成结果。
 * 必须严格递增（外淡内浓），否则会在中间出现一道硬边。
*/
export const ZC_HINT_GLOW_RING_ALPHAS: readonly number[] = Object.freeze([0.08, 0.11, 0.15, 0.2]);

// 结算扫场：从胜利方那一侧起，整行同时铺深饱和阵营色（一行接一行），
// 铺满前再从起点整行推回去、把深色回正成阵营当前色（需求 2026-10-15 row8）。
//
// 需求原文：「胜利结算动画优化，效果类似【选择基地进入场景后的格子替换动画】/ 镜头放大的动画保持不变 /
// 在场景拉高后，用和阵营颜色一致，但饱和度更深的颜色填充格子，其他玩家从最上方的格子往下填充，
// 玩家自己依旧是从下方往上填充，深色格子即将完成全部填充时，再从起始点开始逐渐过渡到对应阵营的当前颜色」。
//
// 拆成四条口径：
//  1. 方向按胜利方身份定，不按每一格的真实归属定 ——「其他玩家」= 非我方 ⇒ 从最上方那行往下，
//     「玩家自己」= 我方 ⇒ 从最下方那行往上。玩家那一侧保持不变（原文「依旧」）。
//  2. 轴上是三段：1. 填充（铺深色，整行推进）→ 2. 回正（起点整行推回去，深色 → 当前色）
//     → 3. 线条脉冲（一道亮线沿同一方向扫过一遍，见 `PULSE_*`）。
//     2. 的起跑时刻见 `REVERT_LEAD_ROWS`；3. 的起跑时刻见 `PULSE_LEAD_ROWS`
//     —— 2026-11-07 起它跟着铺色波前走（落后 1~2 行），不再等 2. 收手。
//  3. 1. 期间已铺上的格子闪烁：颜色在同色系的偏白一端快速来回（`SHIMMER_*`），2026-10-16 新增。
//  4. 2. 收手后 3. 亮的是地块轮廓线（不是底色）：3. 期间全盘已归胜利方、底色不再变，
//     唯一还在动的就是这条线 —— 见 `ZCOutlineLayer.appendHexPulseOutlineSegments`。

/** 填充段每一步（= 一整行）的时长。*/
export const ZC_VICTORY_SWEEP_STEP_SECONDS = 0.06;
/**
 * 回正段每一步的时长。
 *
 * 与填充段同速：一来一回节奏一致，观众看到的是「同一道波原路推回」。
 * 单独给一个常量而不是复用填充那一个，是为了以后想调「回正比铺色快一点」时不用再拆。
*/
export const ZC_VICTORY_SWEEP_REVERT_STEP_SECONDS = 0.06;
/**
 * 回正段在填充铺过几行之后起跑。
 *
 * 需求演进（钉钉表 row8 的追加两轮）：
 * - 2026-10-16 第一轮：「回正动画播放时间往前移，普通动画播了 3、4 行格子时，马上播放回正动画」⇒ 取 3；
 * - 2026-10-16 第二轮：「铺场动画播了 1~3 行，就播放回正动画」⇒ 取 2。
 * 行号是 `floor` 出来的整数、游标是连续的，所以取 2 时屏幕上看到的是「已铺 1~2 行」，
 * 正好落在需求给的 1~3 区间中间（取 1 会变成 0~1 行，几乎没有铺色铺垫；
 * 取 3 仍是 3~4 行，也就是上一轮的原样）。
 *
 * 更早之前这里是「比铺满提前 0.12s」的秒数（`ZC_VICTORY_SWEEP_REVERT_LEAD_SECONDS`）——
 * 那个口径下回正要等铺到倒数第二行才动，前大半段只有铺色、屏幕上一动不动的深色占了大半时间。
 * 现在锚点在填充开头、口径是行数（需求就是按行说的）：
 * 起跑时刻 = `LEAD_ROWS × 填充步长`，与整盘有多少行无关。
 *
 * 之后填充波前与回正游标同速推进 ⇒ 中间恒定留一条 `LEAD_ROWS` 行宽的深色带
 * （见 `tests/zcds-progress.test.ts` 的半开区间断言），读起来是「一道深色带从起点扫到终点，
 * 前面被回正不断吃掉」。
 *
 * 行数比它还少的盘（`stepCount <= LEAD_ROWS`）退化成「铺满即起跑」（见
 * `victorySweepRevertStartSeconds`），不会出现负的起跑时刻。
*/
export const ZC_VICTORY_SWEEP_REVERT_LEAD_ROWS = 2;
/**
 * 铺场闪烁的一个完整来回的时长（2026-10-16 需求：「铺场的颜色格子会闪烁，颜色在同色系
 * 偏白色的范围内快速变化」）。
 *
 * 0.15s ≈ 6.7Hz：比 60fps 的一帧（16.7ms）慢一个量级，所以每帧都能取到不同的相位（真的在闪）；
 * 又比填充步长（0.06s/行）长一倍多，肉眼不会把它和「铺过去」这件事混起来。
*/
export const ZC_VICTORY_SWEEP_SHIMMER_CYCLE_SECONDS = 0.15;
/**
 * 闪烁时最白那一点白到什么程度：`0` = 纯深色（不闪），`1` = 纯白。
 *
 * 0.5 = 深色与纯白的中点 —— 实测我方 `#6a70e6` 到最白是 `#b5b8f3`，明显「偏白」但仍认得出
 * 是同一色系（`#6a70e6` 是 `ZC_DEEP_DARKEN = 0.9` 下的深色底，改那个比例这条注释要跟着改）。
 * 需求里的「同色系偏白色的范围」由它和下面的相位共同划定。
*/
export const ZC_VICTORY_SWEEP_SHIMMER_MAX = 0.5;
/**
 * 相邻两行的相位差（单位 = 周期的倍数）。
 *
 * 取 1/3 而不是 0：整行同步闪会读成「整盘一起呼吸」，是一种全局脉冲而不是「闪烁」；
 * 隔行错开相位后高光沿着行列斜着跑，才像一片在闪的金属。
*/
export const ZC_VICTORY_SWEEP_SHIMMER_ROW_PHASE = 1 / 3;
/**
 * 闪烁相位的量化档数（每周期）。用来判「这一帧要不要重画」：档位没变就不重画。
 *
 * 16 档 / 0.15s ≈ 107 档每秒 > 60fps ⇒ 闪烁期间事实上每帧都会重画（这正是「闪」的来源）；
 * 但一旦周期被调到很长（> 0.27s）它就真的省下重画 —— 闸门留着，不是为了现在。
*/
export const ZC_VICTORY_SWEEP_SHIMMER_STEPS = 16;

/**
 * 线条脉冲（第 3. 段）在铺色波前后面几行起跑。
 *
 * 2026-11-07 需求：「战斗胜利结算的格子高亮边框脉冲动画应该早一点播放，紧跟在叠色格子后
 * 1~2 行即可」。改前它要等回正整段收手才动（20 行的盘约 1.32s 之后），结算弹窗还得为它
 * 多等 0.7s；现在锚在填充开头、与回正同一个起跑点。
 *
 * 取 2 ⇒ 屏幕上看到的是「铺到第 2~3 行时，亮线从起点压上来」。口径与 `REVERT_LEAD_ROWS`
 * 一致（需求是按行说的，不是按秒）：行数不足的盘退化成「铺满即起跑」。
*/
export const ZC_VICTORY_SWEEP_PULSE_LEAD_ROWS = 2;
/**
 * 线条脉冲波前每推进一行的时长。
 *
 * 2026-11-07 起与填充 / 回正同速（0.06s）：三道波前（铺深色、回正、亮线）一起走，
 * 亮线恒定落在铺色后 `PULSE_LEAD_ROWS` 行，读起来是「深色带往前推、亮线压在正在回正的那一行上」。
 *
 * 改前它是 0.035（故意更快），理由是那时脉冲独立占最后一段、需要「唰」一下收场（0.06 会让
 * 整段拖到 1.3s 以上）。现在它嵌进铺场里跑，再比铺色快就会一路超车 —— 变成第二条波，
 * 和「紧跟」正好相反。
*/
export const ZC_VICTORY_SWEEP_PULSE_STEP_SECONDS = 0.06;
/**
 * 波带的半宽（行）：波前左右各 `BAND` 行内非零，峰在波前正压过的那一行。
 *
 * 取 1 ⇒ 任何时刻屏幕上最多 2~3 行在亮，是一条窄亮带。
 * 调大它不只是变宽：共享轮廓层按「同色同宽」分桶，带子越宽、同时在亮的行越多，
 * 每帧的 subModel 越多（见 `victorySweepPulseLevel`）。要加宽请同时看 `ZC_OUTLINE_*` 的桶数。
*/
export const ZC_VICTORY_SWEEP_PULSE_BAND_ROWS = 1;
/**
 * 脉冲强度的量化档数（见 `victorySweepPulseLevel`）。
 *
 * 4 档 ⇒ 每帧新增的 `Graphics` 桶数 ≤ 4（全盘同属一个阵营时它连底色一共只要 6 个桶）。
 * 档数再高收益递减：波带扫得快（0.035s/行），屏幕上根本分不出更多灰阶。
*/
export const ZC_VICTORY_SWEEP_PULSE_LEVELS = 4;

export interface ZCVictorySweepPlan {
    /** hexId → 步号（0 = 最靠起点那一行）。同一行所有格同一步号。只含可玩格。*/
    steps: ReadonlyMap<number, number>;
    /** 总行数（不是总格数）。*/
    stepCount: number;
}

/**
 * 给每个可玩格排步号：按行分层，同一行所有格共用一个步号——整行同时铺/回正，
 * 一行接一行推进，不逐格从左往右。stepCount = 行数。
 *
 * 方向由胜利方决定（不是逐格看真实归属）：
 * - 胜利方是我方 ⇒ 起点在最下方那行，往上推（`maxRow - row`）；
 * - 胜利方是其他玩家 ⇒ 起点在最上方那行，往下推（`row - minRow`）。
 *
 * 判据必须是 `winner === ZCOwner.Player`（而不是旧版 `winner === ZCOwner.Enemy`）：四人局里的
 * `enemy2` / `enemy3` 也是「其他玩家」，旧写法会把它们当成我方、从下往上推 —— 需求明确
 * 「其他玩家从最上方的格子往下填充」。
*/
export function buildVictorySweepPlan(
    map: ReadonlyArray<Readonly<{ id: number; row: number; x: number; playable: boolean }>>,
    winner: ZCOwner,
): ZCVictorySweepPlan {
    const playable = map.filter((hex) => hex.playable);
    if (!playable.length) return { steps: new Map(), stepCount: 0 };
    const rows = playable.map((hex) => hex.row);
    const minRow = Math.min(...rows);
    const maxRow = Math.max(...rows);
    // row 越大越靠下（`minRow` = 最上方那行）—— 与 `HEX_GRID_VIEW_ROW_SPACING` 的取号方向一致。
    const layerOf = (row: number): number => (winner === ZCOwner.Player ? maxRow - row : row - minRow);
    // 按行分组：同一 layer（=同一行）的所有格共用一个步号。
    const layerSet = new Set(playable.map((hex) => layerOf(hex.row)));
    const layerList = Array.from(layerSet).sort((a, b) => a - b);
    const stepByLayer = new Map<number, number>();
    layerList.forEach((layer, index) => stepByLayer.set(layer, index));
    const steps = new Map<number, number>();
    for (const hex of playable) steps.set(hex.id, stepByLayer.get(layerOf(hex.row)));
    return { steps, stepCount: layerList.length };
}

/** elapsed 秒时应铺到第几步（含）；-1 = 一步都没铺。*/
export function victorySweepLitStep(elapsed: number, stepCount: number): number {
    if (!(stepCount > 0)) return -1;
    const index = Math.floor(Math.max(0, elapsed) / ZC_VICTORY_SWEEP_STEP_SECONDS);
    return Math.min(stepCount - 1, index);
}

/** 填充段总长（秒）。*/
export function victorySweepFillSeconds(stepCount: number): number {
    return stepCount > 0 ? stepCount * ZC_VICTORY_SWEEP_STEP_SECONDS : 0;
}

/**
 * 回正段起点（从扫场开始算的秒数）= 填充铺过 `REVERT_LEAD_ROWS` 行的那一刻。
 *
 * 与整盘有多少行无关（需求：「播了 3、4 行格子时马上播放回正动画」）——
 * 行数少的盘只兜一个「不晚于铺满」：`stepCount <= LEAD_ROWS` 时退化成铺满即起跑，
 * 不会算出负的起跑时刻（那会让游标从第一帧就是正值、整盘一起回正）。
*/
export function victorySweepRevertStartSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    const lead = ZC_VICTORY_SWEEP_REVERT_LEAD_ROWS * ZC_VICTORY_SWEEP_STEP_SECONDS;
    return Math.min(victorySweepFillSeconds(stepCount), lead);
}

/**
 * 回正游标（单位 = 步）：整数部分 = 已经整行回正到第几步，小数部分 = 当前这一行的
 * 过渡比例；`-1` = 回正还没开始，`stepCount` = 整盘回正完毕。
 *
 * 用「带小数的游标」而不是「整数步 + 单独一个过渡量」：一行内的过渡比例就是游标的小数位，
 * 两段（哪一行 / 行内多少）只有一个来源，不会出现「行号和比例对不上」的错位。
*/
export function victorySweepRevertCursor(elapsed: number, stepCount: number): number {
    if (!(stepCount > 0)) return -1;
    const start = victorySweepRevertStartSeconds(stepCount);
    if (elapsed < start) return -1;
    return Math.min(stepCount, (elapsed - start) / ZC_VICTORY_SWEEP_REVERT_STEP_SECONDS);
}

/**
 * 某一格此刻「深饱和色 → 阵营当前色」的混合比：`0` = 纯深色，`1` = 当前色。
 *
 * 严格单调不减：`cursor` 停在某一行上时该行从 0 走到 1，越过的行恒 1、没到的行恒 0。
*/
export function victorySweepRevertMix(cursor: number, step: number): number {
    if (!(cursor > 0)) return 0;
    const local = cursor - step;
    if (local <= 0) return 0;
    return local >= 1 ? 1 : local;
}

/**
 * 回正段收手时刻（秒）= 回正起点 + 回正段总长。
 *
 * 单独一个函数而不是让别的段落去反推 `victorySweepDuration`：后者现在是
 * 「回正收手」与「脉冲结束」两者的较晚者，拿它当某一段的边界就成自引用了。
 *
 * 2026-11-07 起它不再等于线条脉冲的起跑时刻（脉冲已提前到铺色 2 行处）。
*/
export function victorySweepRevertEndSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    return victorySweepRevertStartSeconds(stepCount)
        + stepCount * ZC_VICTORY_SWEEP_REVERT_STEP_SECONDS;
}

/**
 * 线条脉冲段总长（秒）。
 *
 * 波前从第 0 行走到最后一行（`stepCount - 1` 行），再往外走 `PULSE_BAND_ROWS` 行、
 * 让最后一行也彻底淡掉 ⇒ 恰好 `stepCount - 1 + PULSE_BAND_ROWS` 个脉冲步。
 * 空盘 / 单行盘都由 `Math.max` 兜住，不产出负数。
*/
export function victorySweepPulseSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    return Math.max(0, stepCount - 1 + ZC_VICTORY_SWEEP_PULSE_BAND_ROWS)
        * ZC_VICTORY_SWEEP_PULSE_STEP_SECONDS;
}

/**
 * 脉冲段起点（秒）= 填充铺过 `PULSE_LEAD_ROWS` 行的那一刻。
 *
 * 与 `victorySweepRevertStartSeconds` 同一套兜底：行数比它还少的盘退化成「铺满即起跑」，
 * 不会算出负的起跑时刻。
*/
export function victorySweepPulseStartSeconds(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    const lead = ZC_VICTORY_SWEEP_PULSE_LEAD_ROWS * ZC_VICTORY_SWEEP_STEP_SECONDS;
    return Math.min(victorySweepFillSeconds(stepCount), lead);
}

/** 整段演出总长（秒）= 回正收手与脉冲收尾里较晚的那个。调用方（`ZCGame`）等它等到这一步才弹结算。*/
export function victorySweepDuration(stepCount: number): number {
    if (!(stepCount > 0)) return 0;
    //  2026-11-07 起脉冲嵌在铺场里跑（起点 = 铺色 2 行、同速），结束时刻可能早于回正收手
    //  ⇒ 必须取较晚者。写成「回正收手 + 脉冲段长」会把结算硬拖到脉冲之后那段空白里，
    //  正是这次需求要修掉的「等太久」。
    return Math.max(
        victorySweepRevertEndSeconds(stepCount),
        victorySweepPulseStartSeconds(stepCount) + victorySweepPulseSeconds(stepCount),
    );
}

/**
 * 线条脉冲的波前位置（单位 = 行，连续）；`-1` = 还没起跑。
 *
 * 与回正游标同一个「带小数游标」范式：整数部分 = 波前压在第几行，小数部分 = 行内推进比例。
 * 起跑那一刻波前正好在第 0 行（起点那一行），与填充 / 回正都从起点出发，方向天然一致。
*/
export function victorySweepPulseCursor(elapsed: number, stepCount: number): number {
    if (!(stepCount > 0)) return -1;
    const start = victorySweepPulseStartSeconds(stepCount);
    if (elapsed < start) return -1;
    return (elapsed - start) / ZC_VICTORY_SWEEP_PULSE_STEP_SECONDS;
}

/**
 * 某一格此刻的脉冲强度 `0..1`：三角，峰在波前恰好压过这一行时（`cursor === step`）。
 *
 * 写成「波前两侧对称的三角」而不是「走过去了才开始亮」：脉冲的观感来自波前的到达，
 * 两侧对称才有「逼近 → 最亮 → 褪去」的三拍；单侧斜坡只有「亮起来再灭」，读作闪一下。
 *
 * 只在 `PULSE_BAND_ROWS` 行内非零 —— 这也是它能在共享轮廓层上成立的前提：
 * 任何时刻整盘只有 2~3 行在亮，配色种数（= `Graphics` 的 subModel 桶数）被压在个位数。
*/
export function victorySweepPulseMix(cursor: number, step: number): number {
    //  判据是 `cursor >= 0` 而不是 `> 0`：起跑那一刻游标恰好是 0，也就是波前正压在
    // 起点那一行 —— 写成 `> 0` 会让第一帧单独漏掉起点行，读起来是「波从第二行才亮」。
    if (!(cursor >= 0)) return 0;
    const distance = Math.abs(cursor - step);
    if (distance >= ZC_VICTORY_SWEEP_PULSE_BAND_ROWS) return 0;
    return 1 - distance / ZC_VICTORY_SWEEP_PULSE_BAND_ROWS;
}

/**
 * 把脉冲强度量化成档位（`0` = 不亮，`1..PULSE_LEVELS` = 越来越亮）。
 *
 * 为什么要量化：共享轮廓层按「同色同宽」分桶，桶数就是这一帧的 subModel 数。
 * 不量化的话每一格的强度都不同 ⇒ 每格一个颜色 ⇒ 每格一个 subModel，
 * 共享层白合了（那正是它存在的理由）。`PULSE_LEVELS` 个档位正好把新增桶数钉死在个位数。
*/
export function victorySweepPulseLevel(mix: number): number {
    if (!(mix > 0)) return 0;
    const clamped = mix >= 1 ? 1 : mix;
    // 用 `round` 不用 `ceil`：`ceil` 会让强度刚离 0 就跳到第 1 档、又在归零前一直停在
    // 第 1 档，末段是「啪一下灭掉」；`round` 让首尾各自先经过一档「半亮」再出现 / 消失。
    return Math.min(ZC_VICTORY_SWEEP_PULSE_LEVELS, Math.round(clamped * ZC_VICTORY_SWEEP_PULSE_LEVELS));
}

/**
 * 铺场闪烁量（纯函数）：某一格此刻该往白里偏多少，`0` = 纯深色、`0.5` = 最白（见
 * `ZC_VICTORY_SWEEP_SHIMMER_MAX`）。
 *
 * 2026-10-16 需求：「铺场的颜色格子会闪烁，颜色在同色系偏白色的范围内快速变化」。
 *
 * 形状是三角波不是正弦：三角波的顶点是折角，看上去是「啪一下亮起来」的闪；
 * 正弦顶点平缓，读起来是「慢慢呼吸」而不是「闪」。整周期内 0 → 峰值 → 0，恒非负
 * —— 所以`elapsed = 0` 那一刻拿到的是纯深色，起手不会先白一下。
 *
 * `step`（行号）把相位按 `SHIMMER_ROW_PHASE` 错开，于是高光是斜着跑过整盘的，
 * 而不是全盘同拍呼吸。
 *
 * 这个量只作用在深色那一端（见 `ZCHexView.sweepFill`）：它和白的关系是
 * 「深色往白里偏」，回正越接近 1、深色的权重越低，闪烁自动淡出，
 * 不需要第二套「什么时候停闪」的规则。
*/
export function victorySweepShimmer(elapsed: number, step: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = elapsed / ZC_VICTORY_SWEEP_SHIMMER_CYCLE_SECONDS
        + step * ZC_VICTORY_SWEEP_SHIMMER_ROW_PHASE;
    const wrapped = phase - Math.floor(phase);
    const triangle = wrapped < 0.5 ? wrapped * 2 : (1 - wrapped) * 2;
    return triangle * ZC_VICTORY_SWEEP_SHIMMER_MAX;
}

/**
 * 闪烁相位的量化档位：档位没变就不必重画（`ZCVictorySweep.advance` 拿它当第三个变化量）。
 *
 * 只跟 `elapsed` 走、不含 `step` —— 各行的相位差是固定偏移，同一帧里所有行一起跨档；
 * 含 `step` 的话「要不要重画」这个判断就得逐格做，反而更贵。
*/
export function victorySweepShimmerTick(elapsed: number): number {
    if (!(elapsed > 0)) return 0;
    return Math.floor(elapsed / ZC_VICTORY_SWEEP_SHIMMER_CYCLE_SECONDS * ZC_VICTORY_SWEEP_SHIMMER_STEPS);
}

// 开局「归属扩散」：两座主城各自为圆心，把选点阶段铺的半区色逐个换成战斗底色。
//
// 需求（2026-10-15 row15）：「红色框，归属格子的颜色直接切换；绿色框，中立格子的颜色则是
// 逐个替换，以玩家基地为圆心，圆形的扩散替换，替换的速度越来越快，范围越来越大」。
// 拆开就是本段的两条口径：
//  · 归属格直接切 —— 开局就归属的格（主城 + 其 6 邻格）不进表，
//    由常规渲染一帧到位（选点阶段那 6 格是深蓝高亮，进战斗直接换成归属色，正是需求要的"直接切换"）；
//  · 中立格逐个替换 —— 只有落在某座主城自己半区里的中立格才进表，
//    起点 = 该格的半区色（`sectionOwnerOf`，与选点阶段铺的色逐位一致），
//    终点 = 战斗阶段的真实底色（`territoryTintOwner`）。
//
//  别把归属格也塞进表里"淡入"：那会让「已经归属」这件事看起来还在推进，
// 正是这一版要修掉的表现（见需求原话的红框）。

/**
 * 波前从主城走到最外圈中立格的总时长（秒）。
 *
 * 只算波前推进；每格自己还有 `ZC_CLAIM_WAVE_FADE_SECONDS` 的换色过渡，
 * 所以整段表现的实际长度 = 本值 + 过渡时长。
*/
export const ZC_CLAIM_WAVE_SECONDS = 1.0;
/** 单格自己的换色过渡时长（秒）：半区色 → 战斗底色。*/
export const ZC_CLAIM_WAVE_FADE_SECONDS = 0.1;
/**
 * 波前推进的加速指数（< 1 = 缓入快出、越往外越快）。
 *
 * 排序名次 `rank` 归一化成 `r = rank / (总数 − 1)`，到达时刻取 `ZC_CLAIM_WAVE_SECONDS × r^POWER`。
 * `POWER < 1` 时该曲线是上凸的：相邻两格之间的时间间隔随 rank 递减
 * ⇒ 起手那几格之间等得久（缓入）、越往外越密（快出 / 越来越快）。
 * `POWER = 1` 是匀速；`POWER > 1` 会变成「快入缓出」，与需求相反。
*/
export const ZC_CLAIM_WAVE_ACCEL_POWER = 0.65;

/**
 * 一格底色该按谁的归属色画 —— 全工程唯一一处口径。
 *
 * 中立格且这一拍可开发 ⇒ 按「可开发方」（玩家）的颜色点亮（`ZCHexView.renderTerrain` 里
 * 「中立 → 可开发（点了相邻格亮出的购买位）按玩家色染色」那条）。其余情况按真实归属。
 *
 * 三个调用点必须同源，否则同一格会出现「底图一个色、轮廓另一个色」：
 * `ZCHexView.territoryTint`（地块底色）、`ZCGameRenderWorld.renderHexSystem`（领地轮廓）
 * 与开局扩散波的终点色（`ZCClaimWaveCallbacks.tintOwnerOf`）。
*/
export function territoryTintOwner(owner: ZCFaction, canDevelop: boolean): ZCFaction {
    return owner === 'neutral' && canDevelop ? ZCOwner.Player : owner;
}

export interface ZCClaimWaveEntry {
    /** 过渡起点：这一格在选点阶段铺的半区色。*/
    readonly fromOwner: ZCFaction;
    /** 过渡终点：战斗阶段的真实底色（`territoryTintOwner` 的口径）。*/
    readonly toOwner: ZCFaction;
    /** 这一格开始换色的时刻（相对波前起点，秒）。*/
    readonly startSeconds: number;
}

/**
 * 排「开局归属扩散」波要用到的三次查询。由渲染层注入 —— 本文件不查模型、不查选点状态。
*/
export interface ZCClaimWaveCallbacks {
    /** 该格开局的真实归属（`ZCSnapshotCodec.createInitialState` 已经分配好，这里只读）。*/
    ownerOf: (hexId: number) => ZCFaction;
    /** 该格在选点阶段被铺的半区色；`neutral` = 不属于任何半区（这种格不排波）。*/
    sectionOwnerOf: (hexId: number) => ZCFaction;
    /** 终点色：缺省 = `ownerOf`（即中立格都落到中立观感）。*/
    tintOwnerOf?: (hexId: number) => ZCFaction;
}

export interface ZCClaimWavePlan {
    /** hexId → 换色条目。只含中立格；归属格（主城 + 邻格）不在表里，它们一帧直接到位。*/
    readonly entries: ReadonlyMap<number, ZCClaimWaveEntry>;
    /** 波前推进总时长（秒）；没有要染的格时为 0。*/
    readonly durationSeconds: number;
}

/**
 * 排「开局归属扩散」的逐格时间表。
 *
 * 从每座主城做 BFS：落在它自己半区里的中立格才有条目，按到主城的距离分环
 * （邻格那一环全是归属格 ⇒ 不入选，所以实际最内环是「邻格的邻格」）。
 * 同一环内所有格到主城等距，光靠距离排不出先后，所以环内再按相对主城的极角升序排
 * —— 视觉上就是「以主城为圆心扫一圈、半径越来越大、逐个替换」。
 *
 * 到达时刻 = `ZC_CLAIM_WAVE_SECONDS × r^ZC_CLAIM_WAVE_ACCEL_POWER`，见加速指数的说明。
 * 名次 0（离主城最近的那一环）恒为 0 秒：主城那块刚切完，波就从它边上开吃。
 *
 * 每座主城各排各的（名次在自己的表里重新从 0 起）⇒ 两侧同拍、对称的地图不会一边先亮完。
 *
 * 本函数不查模型：归属在开局那一刻就已由 `ZCSnapshotCodec.createInitialState`
 * 分配好、半区则是选点阶段的既有概念，这里只负责把它们排成一条波前。
*/
export function buildClaimWavePlan(
    map: ReadonlyArray<Readonly<{
        id: number; x: number; y: number; neighbors: readonly number[]; playable?: boolean;
    }>>,
    homes: readonly number[],
    callbacks: ZCClaimWaveCallbacks,
): ZCClaimWavePlan {
    const entries = new Map<number, ZCClaimWaveEntry>();
    const claimed = new Set<number>();
    const { ownerOf, sectionOwnerOf } = callbacks;
    const tintOwnerOf = callbacks.tintOwnerOf ?? ownerOf;
    const angleOf = (origin: Readonly<{ x: number; y: number }>, hex: Readonly<{ x: number; y: number }>): number =>
        Math.atan2(hex.y - origin.y, hex.x - origin.x);
    for (const home of homes) {
        const origin = Number.isInteger(home) && home >= 0 ? map[home] : undefined;
        if (!origin) continue;
        const owner = ownerOf(home);
        if (owner === 'neutral') continue;
        // BFS 铺距离；一轮走完再把「本半区的中立格且尚未被别的主城认领」的格按 (距离, 极角) 排序。
        const distance = new Map<number, number>([[home, 0]]);
        const queue: number[] = [home];
        for (let head = 0; head < queue.length; head += 1) {
            const current = queue[head];
            const next = (distance.get(current) ?? 0) + 1;
            const currentHex = map[current];
            const neighbors = currentHex ? currentHex.neighbors : null;
            if (neighbors) {
                for (const neighborId of neighbors) {
                    if (distance.has(neighborId)) continue;
                    distance.set(neighborId, next);
                    queue.push(neighborId);
                }
            }
        }
        const mine = queue
            .filter((hexId) => {
                const hex = map[hexId];
                // 虚空格没有地块视图（`hexEntityBySource` 里查不到）、也铺不到半区色：
                // 收进来只会白占一个名次、把波前的节拍拉稀。
                if (!hex || hex.playable === false) return false;
                if (claimed.has(hexId)) return false;
                // 归属格（含主城 / 主城邻格）走常规渲染一帧到位，绝不进波。
                if (ownerOf(hexId) !== 'neutral') return false;
                // 别的半区归那座主城的波管，这边不许碰。
                return sectionOwnerOf(hexId) === owner;
            })
            .sort((a, b) => {
                const delta = (distance.get(a) ?? 0) - (distance.get(b) ?? 0);
                return delta !== 0 ? delta : angleOf(origin, map[a]) - angleOf(origin, map[b]);
            });
        const lastRank = mine.length - 1;
        mine.forEach((hexId, rank) => {
            claimed.add(hexId);
            const ratio = lastRank > 0 ? rank / lastRank : 0;
            entries.set(hexId, {
                fromOwner: sectionOwnerOf(hexId),
                toOwner: tintOwnerOf(hexId),
                startSeconds: ZC_CLAIM_WAVE_SECONDS * Math.pow(ratio, ZC_CLAIM_WAVE_ACCEL_POWER),
            });
        });
    }
    return { entries, durationSeconds: entries.size ? ZC_CLAIM_WAVE_SECONDS : 0 };
}

/** 该格在 `now` 时刻的换色进度：`0` = 还没轮到（仍是半区色），`1` = 已经是战斗底色。*/
export function claimWaveProgress(now: number, startSeconds: number, startedAt: number): number {
    const raw = (now - startedAt - startSeconds) / ZC_CLAIM_WAVE_FADE_SECONDS;
    return raw <= 0 ? 0 : (raw >= 1 ? 1 : raw);
}

// 场景装饰不占格，按棋盘局部坐标铺在独立装饰层。

export interface ZCDecorPlacement {
    id: number | string;
    art: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
}

export interface ZCMapFreeDecorLike {
    id?: string | number;
    art: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
}

/**
 * 把自由装饰翻译成渲染清单。旧版 art.tiles 按格装饰不再消费。
 * 图未加载或数据非法时跳过；结果按 y 降序、x 升序使用画家算法排序。
*/
export function buildDecorPlacements(
    freeDecor: ReadonlyArray<ZCMapFreeDecorLike> | null | undefined,
    measure: (art: string) => Readonly<{ width: number; height: number }> | null,
): ZCDecorPlacement[] {
    const placements: ZCDecorPlacement[] = [];
    if (!freeDecor) return placements;
    for (let index = 0; index < freeDecor.length; index++) {
        const item = freeDecor[index];
        if (!item || typeof item.art !== 'string' || !item.art.trim()) continue;
        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)
            || !(item.width > 0) || !Number.isFinite(item.width)
            || !(item.height > 0) || !Number.isFinite(item.height)) continue;
        if (item.rotation !== undefined && !Number.isFinite(item.rotation)) continue;
        const art = item.art.trim();
        const size = measure(art);
        if (!size || !(size.width > 0) || !(size.height > 0)) continue;
        placements.push({
            id: `free-${item.id ?? index}`,
            art,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
            rotation: item.rotation ?? 0,
            flipX: item.flipX === true,
            flipY: item.flipY === true,
        });
    }
    placements.sort((a, b) => b.y - a.y || a.x - b.x);
    return placements;
}


// ── 被收服野怪的出生表现（2026-11-30 第 69 批）────────────────────────────────
//  为什么放在**视图层**：这三条都是「画成什么样」的纯表现参数（倍率 + 曲线），与
//  `spawnShake*` 同一类；模型侧只负责决定**从哪一格出生**（`zcReinforcementSpawnHexOf`）。
//  放 model 会让 `ZCUnitView` 多一条跨层值导入（视图夹具按名字装载，跨层模块要另配映射）。

/** 被收服的野怪出生时，生成特效（光柱）相对 prefab 烘焙值的倍率：需求原话「放大成 130%」。*/
export const ZC_TAMED_SPAWN_FX_SCALE = 1.3;

/** 本体生成动画的起始缩放（需求原话「从 0.1 变化到 1」）。*/
export const ZC_TAMED_SPAWN_GROW_FROM = 0.1;

/**
 * 本体生成动画时长（秒）。
 *
 * 需求只给了首末值没给时长。取 0.45s：比生成光柱（`SPAWN_FX_TARGET_SECONDS` 1.25s）短得多、
 * 又不至于一帧顶满 —— 太长会盖住「先溶解、再长出来」的先后关系。
 */
export const ZC_TAMED_SPAWN_GROW_SECONDS = 0.45;

/**
 * 本体生成动画在某一时刻的缩放系数（0.1 → 1，ease-out quad）。
 *
 * @param elapsed 出生后经过的秒数（负数 / 非法 ⇒ 起点值，播完 ⇒ 1）
 */
export function zcTamedSpawnGrowScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return ZC_TAMED_SPAWN_GROW_FROM;
    if (elapsed >= ZC_TAMED_SPAWN_GROW_SECONDS) return 1;
    const t = elapsed / ZC_TAMED_SPAWN_GROW_SECONDS;
    const eased = easing.quadOut(t);
    return ZC_TAMED_SPAWN_GROW_FROM + (1 - ZC_TAMED_SPAWN_GROW_FROM) * eased;
}

/**
 * 卡牌专属建筑图优先，随后沿用主城/兵营的通用外观。
 *
 * 🔴 主城（`hq`）多一层：先看 `art.hqFrame`（`pvpCard` 主城行的 `buildIcon` 取到的那一帧），
 * 没配再退回 `hq-base`。为什么不能指望上面那行 `buildingFramesByCardId` 兜住它：
 *  · 主城行被 `isHqCard` 从 `playerDeck / enemyDeck` 摘掉 ⇒ 建表时扫不到；
 *  · 主城格的 `cardId` 恒 `null`（`ZCSnapshotCodec`）⇒ 这里连 `cardId` 都拿不到。
 * 于是「表里配了 buildIcon、画面却永远是 hq-base」曾经是一条**没接线**的路（2026-11-30 第 73 批）。
 */
export function zcBuildingArt(art: IZCBattlePresentationArt, cardId: string | null, building: string, towerId?: number): SpriteFrame | null {
    const configured = cardId ? art.buildingFramesByCardId.get(cardId) : null;
    if (configured) return configured;
    if (building === 'tower' && towerId) return art.buildingFrames.get(`tower-${towerId}`) ?? null;
    // `??` 同时吃掉 null 与 undefined：`hqFrame` 是可选字段（视图测试的 art 桩就没有它）。
    if (building === 'hq') return art.hqFrame ?? art.buildingFrames.get('hq-base') ?? null;
    if (building === 'barracks') return art.buildingFrames.get('barracks-default') ?? null;
    return null;
}
