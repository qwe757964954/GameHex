import { Color, Graphics, Node, UITransform } from 'cc';
import { ZCEffectLayer } from '../model/ZCEffectCatalog';
import { zcCombatEffectSiblingIndex } from './ZCCombatEffectPlacement';

/**
 * 被减速单位脚底的蓝色「脚印」粒子（2026-12-04）。
 *
 * 需求原文：「单位处于被减速状态时，移动时脚底播放蓝色的粒子特效，类似走路的脚印痕迹跟随，
 * 范围在 30px 长，20px 宽的矩形范围」。
 *
 * 三条口径：
 * 1. **只认「减速状态 + 真的在挪」**：判据来自模型（`ZCGameRenderFrame.slowedUnitIds`），
 *    本模块不猜速度变化 —— 门缩放 / 兵营增益也会改移速，那些不该出脚印。
 * 2. **脚印是「落」出来的，不是画上去的**：每 `INTERVAL` 秒在脚点落一枚，左右脚交替
 *    （垂直于行进方向各偏 `LATERAL_PX`），存活 `LIFE` 秒后淡出 ⇒ 读起来是走路痕迹。
 * 3. **30 × 20 的矩形**：横向 = 两侧偏移 + 圆点半径（6 × 2 + 2.6 × 2 = 17.2 ≤ 20）；
 *    纵向 = 同一单位最远的一枚离脚超过 `TRAIL_PX` 就当场收掉（快兵不会拖出一条长尾巴）。
 *
 * 画法：整层**一个** `cc.Graphics`，每帧 `clear()` 后按不透明度分档重画一次。
 * 不用「一枚粒子一个节点」：一层里几十个 Sprite 会多几十个 drawcall，
 * 而脚印本来就是同色同形，只有透明度在变 —— 分档后每档一次 `fill()` 就够了。
 * 也不用 `ParticleSystem2D`：资产要另做，且这里的发射规则（左右脚交替 + 矩形约束）比粒子系统本身简单。
 */

/** 单枚脚印的存活时长（秒）。 */
export const SLOW_FOOTPRINT_LIFE_SECONDS = 0.34;
/** 同一单位两次落脚印的间隔（秒）。0.34 / 0.11 ≈ 3 枚同屏 —— 一串，不是一条线。 */
export const SLOW_FOOTPRINT_INTERVAL_SECONDS = 0.11;
/** 圆点基准半径（视图 px，随年龄轻微膨胀到 1.35 倍）。 */
export const SLOW_FOOTPRINT_RADIUS = 2.6;
/** 左右脚离行进中线的横向偏移（px）。2 × 6 + 2 × 2.6 = 17.2，卡在 20 以内。 */
export const SLOW_FOOTPRINT_LATERAL_PX = 6;
/** 同一单位脚印串的最大长度（px）：超出就掐掉最老的那枚。 */
export const SLOW_FOOTPRINT_TRAIL_PX = 30;
/**
 * 判定「真的走出一枚脚印」的最小累计位移（视图 px）。
 *
 * 🔴 不能按「单帧位移」判：单位基础移速只有 20~32 px/s，减速后 14~25 px/s，
 * 60fps 下每帧才 0.23~0.42px —— 用 0.3 这种阈值的单帧判据会把**绝大多数减速兵**整个滤掉
 * （表现是「减速了但一个脚印都没有」）。改成逐帧累加，攒够半像素再落一枚。
 */
export const SLOW_FOOTPRINT_STEP_PX = 0.6;
/** 脚印颜色（冰蓝）与起始不透明度。 */
export const SLOW_FOOTPRINT_RGB: readonly [number, number, number] = [96, 190, 255];
export const SLOW_FOOTPRINT_MAX_ALPHA = 0.72;
/**
 * 不透明度分档数。档位越多越平滑，但每档一次 `fill()`；
 * 6 档在 0.72 ~ 0 之间每档差 0.12，肉眼已经看不出台阶。
 */
export const SLOW_FOOTPRINT_ALPHA_STEPS = 6;

/** 脚印的生命进度：0 = 刚落下，1 = 该收掉。时间取不到 / 倒流一律当已过期。 */
export function zcSlowFootprintAge(bornAt: number, now: number): number {
    const age = (now - bornAt) / SLOW_FOOTPRINT_LIFE_SECONDS;
    if (!Number.isFinite(age)) return 1;
    return Math.max(0, Math.min(1, age));
}

/** 不透明度：落下时最实，线性淡出（粒子只有几像素，缓动看不出来，只会显得「灰得慢」）。 */
export function zcSlowFootprintAlpha(age: number): number {
    const clamped = Number.isFinite(age) ? Math.max(0, Math.min(1, age)) : 1;
    return SLOW_FOOTPRINT_MAX_ALPHA * (1 - clamped);
}

/** 半径：随年龄从 1 倍膨胀到 1.35 倍，读作「散开」而不是「一个点原地变淡」。 */
export function zcSlowFootprintRadius(age: number): number {
    const clamped = Number.isFinite(age) ? Math.max(0, Math.min(1, age)) : 1;
    return SLOW_FOOTPRINT_RADIUS * (1 + 0.35 * clamped);
}

/**
 * 不透明度落在第几档（0 = 最淡，`STEPS - 1` = 最实）。
 * 按「剩余比例」分档而不是按 alpha 值分档：`MAX_ALPHA` 调大调小都不用改这里。
 */
export function zcSlowFootprintAlphaStep(age: number): number {
    const clamped = Number.isFinite(age) ? Math.max(0, Math.min(1, age)) : 1;
    const step = Math.floor((1 - clamped) * SLOW_FOOTPRINT_ALPHA_STEPS);
    return Math.max(0, Math.min(SLOW_FOOTPRINT_ALPHA_STEPS - 1, step));
}

/** 第 `step` 档的填充不透明度（0~255）。 */
export function zcSlowFootprintStepAlpha(step: number): number {
    const clamped = Math.max(0, Math.min(SLOW_FOOTPRINT_ALPHA_STEPS - 1, step));
    return (SLOW_FOOTPRINT_MAX_ALPHA * (clamped + 1) / SLOW_FOOTPRINT_ALPHA_STEPS) * 255;
}

interface ISlowFootprintStamp {
    /** 归属单位实例 id：掐尾巴按单位算，别把邻兵的脚印当成自己的老脚印。 */
    readonly unitId: number;
    readonly x: number;
    readonly y: number;
    readonly bornAt: number;
}

interface ISlowFootprintTrack {
    x: number;
    y: number;
    /** 上一次落脚印的时刻（同一单位独立计时，快慢不同的兵不会互相拖节奏）。 */
    lastStampAt: number;
    /** 0 / 1 交替：走路是一左一右，不是一条直线。 */
    foot: 0 | 1;
    /** 自上一枚脚印以来攒下的位移（px）：慢兵靠它慢慢攒够 `STEP_PX`。 */
    travel: number;
    /** 上一次有效行进方向（单位向量）：这一帧没动时仍然知道「左右」朝哪边。 */
    dirX: number;
    dirY: number;
    /** 最后一次被 `track` 看到的时刻：单位离场后据此回收轨道。 */
    seenAt: number;
}

export class ZCSlowFootprintFx {
    private readonly stamps: ISlowFootprintStamp[] = [];
    private readonly tracks = new Map<number, ISlowFootprintTrack>();
    private readonly colors: Color[] = [];
    private node: Node | null = null;
    private graphics: Graphics | null = null;

    constructor(private readonly deps: { readonly mapLayer: Node; readonly board: Node | null }) {}

    /**
     * 每帧每单位一次：`slowed` 由模型给，`x/y` 必须是**插值后**的视图坐标（和单位节点同源，
     * 否则脚印会和脚错开半格）。死亡 / 非减速时为 `false`，只更新轨道不落脚印。
     */
    track(unitId: number, x: number, y: number, slowed: boolean, now: number): void {
        const track = this.tracks.get(unitId);
        if (!track) {
            this.tracks.set(unitId, {
                x, y, lastStampAt: now, foot: 0, travel: 0, dirX: 0, dirY: 1, seenAt: now,
            });
            return;
        }
        track.seenAt = now;
        const dx = x - track.x;
        const dy = y - track.y;
        const moved = Math.hypot(dx, dy);
        track.x = x;
        track.y = y;
        //  不再减速（或刚被减速）时把攒的位移清零：否则「加速一段时间再减速」会立刻补一枚。
        if (!slowed) {
            track.travel = 0;
            return;
        }
        if (moved > 1e-6) {
            track.dirX = dx / moved;
            track.dirY = dy / moved;
        }
        track.travel += moved;
        if (track.travel < SLOW_FOOTPRINT_STEP_PX) return;
        if (now - track.lastStampAt < SLOW_FOOTPRINT_INTERVAL_SECONDS) return;
        track.lastStampAt = now;
        track.travel = 0;
        //  垂直行进方向左右交替：`dirX/dirY` 是上一次有效方向（这一帧恰好没动也仍然正确）。
        const normalX = -track.dirY;
        const normalY = track.dirX;
        const side = track.foot === 0 ? -1 : 1;
        track.foot = track.foot === 0 ? 1 : 0;
        this.stamps.push({
            unitId,
            x: x + normalX * SLOW_FOOTPRINT_LATERAL_PX * side,
            y: y + normalY * SLOW_FOOTPRINT_LATERAL_PX * side,
            bornAt: now,
        });
    }

    /** 每帧一次：掐掉过期 / 超长的脚印，回收离场单位的轨道，然后整层重画。 */
    advance(now: number): void {
        let write = 0;
        for (let read = 0; read < this.stamps.length; read += 1) {
            const stamp = this.stamps[read];
            if (now - stamp.bornAt >= SLOW_FOOTPRINT_LIFE_SECONDS) continue;
            // 「30px 长」这条硬口径：快兵在 0.34s 里能跑出 40px，超出的那几枚直接收掉。
            const track = this.tracks.get(stamp.unitId);
            if (track && Math.hypot(stamp.x - track.x, stamp.y - track.y) > SLOW_FOOTPRINT_TRAIL_PX) continue;
            this.stamps[write++] = stamp;
        }
        this.stamps.length = write;
        // 单位阵亡 / 撤回后不会再被 `track` 看到：留 1 秒给最后几枚淡出，再回收轨道。
        for (const [unitId, track] of this.tracks) {
            if (now - track.seenAt > 1) this.tracks.delete(unitId);
        }
        this.draw(now);
    }

    /** 换局 / 退出：脚印与轨道全部作废（画布本身留着复用）。 */
    clear(): void {
        this.stamps.length = 0;
        this.tracks.clear();
        if (this.graphics) this.graphics.clear();
    }

    destroy(): void {
        this.clear();
        if (this.node && this.node.isValid) this.node.destroy();
        this.node = null;
        this.graphics = null;
    }

    private draw(now: number): void {
        //  没有脚印时**不建节点**：这一帧只是把上一帧的画清掉。
        //  这样「整局没人被减速」的对局一个多余节点都不多（`advance` 是每帧都调的）。
        if (!this.stamps.length) {
            if (this.graphics) this.graphics.clear();
            return;
        }
        const graphics = this.graphics ?? this.ensureGraphics();
        if (!graphics) return;
        graphics.clear();
        // 逐档填充：一档一次 `fill()`，同档的圆点共用一次几何提交。
        for (let step = SLOW_FOOTPRINT_ALPHA_STEPS - 1; step >= 0; step -= 1) {
            let drew = false;
            for (const stamp of this.stamps) {
                const age = zcSlowFootprintAge(stamp.bornAt, now);
                if (zcSlowFootprintAlphaStep(age) !== step) continue;
                graphics.circle(stamp.x, stamp.y, zcSlowFootprintRadius(age));
                drew = true;
            }
            if (!drew) continue;
            graphics.fillColor = this.colorOf(step);
            graphics.fill();
        }
    }

    /**
     * 画布节点：`mapLayer` 的一个常驻子节点，插在棋盘之后、角色之下
     * （与地面层特效同一条口径，见 `zcCombatEffectSiblingIndex`）。
     */
    private ensureGraphics(): Graphics | null {
        if (this.node && this.node.isValid && this.graphics) return this.graphics;
        const mapLayer = this.deps.mapLayer;
        if (!mapLayer || !mapLayer.isValid) return null;
        const node = new Node('SlowFootprints');
        node.layer = mapLayer.layer;
        node.addComponent(UITransform);
        const graphics = node.addComponent(Graphics);
        node.setParent(mapLayer);
        const board = this.deps.board;
        node.setSiblingIndex(zcCombatEffectSiblingIndex(
            ZCEffectLayer.Ground,
            board && board.isValid ? board.getSiblingIndex() : 0,
            mapLayer.children.length,
        ));
        this.node = node;
        this.graphics = graphics;
        return graphics;
    }

    /** 档位色板：懒建一次（顶层 `new Color` 会让没有 cc.Color 的 Node 桩在 import 期就炸）。 */
    private colorOf(step: number): Color {
        const cached = this.colors[step];
        if (cached) return cached;
        const color = new Color(
            SLOW_FOOTPRINT_RGB[0], SLOW_FOOTPRINT_RGB[1], SLOW_FOOTPRINT_RGB[2],
            Math.round(zcSlowFootprintStepAlpha(step)),
        );
        this.colors[step] = color;
        return color;
    }
}
