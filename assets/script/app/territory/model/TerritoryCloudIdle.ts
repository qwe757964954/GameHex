/**
 * 静态云的**待机波动**（纯函数真源，零 `cc`）。
 *
 * ## 需求（2026-12-01）
 *
 * > 1. 从左往右的逐列过渡做动画
 * > 2. 每竖列随机抽取 2~5 个云做左-右-左-右 5px 的来回循环移动，最后回正的动画，
 * >    同时伴随 scale 缩成 0.8-1-0.8 的循环
 *
 * 2026-12-01 第 83 批追加口径：**「0.8 太大了」** ⇒ 下限抬到 0.95，
 * 且**每朵云每次抽到的下限在 0.93~0.98 之间随机**（不是整片同一个数）。
 *
 * ## 怎么落到数上
 *
 * · **列** = 按 x 量化分桶（{@link territoryCloudIdleColumns}）：列号从小到大就是屏幕上从左到右，
 *   每列错开 {@link TERRITORY_CLOUD_IDLE_COLUMN_STEP} 秒起手 ⇒ 看到的是"一波从左扫到右"。
 * · **抽 2~5 朵**：每列按确定性噪声排序取前 `k` 朵（{@link territoryCloudIdleWave}）——
 *   不能用 `Math.random`：同一波里每帧都要重算姿态，随机值一变云就在抖；换波（`round`）才换一批。
 * · **左-右-左-右**：位移走 `sin(2π·LOOPS·p)`。整数个周期 ⇒ `p = 1` 时位移正好 0，
 *   "最后回正"是这个式子**自带**的，不用单独补一段回位动画。
 * · **scale 0.95-1-0.95**：`1 − (1−s) × |sin(2π·LOOPS·p)|` —— 拿**位移的绝对值**当相位，
 *   于是"荡到最左 / 最右"时正好缩到 `s`、回中间时回到 1，一个来回读成 `1→s→1→s→1`。
 *   `s` 是**每朵云自己的**下限（0.93~0.98 随机，见 {@link TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR}）。
 *   （⚠️ 别写成 `0.5 − 0.5cos`：那条曲线在位移最大处只缩到一半幅度，而在**正中间**才到底，
 *   看上去是"云在自己的原位突然瘪一下"，跟位移对不上。）
 *
 * ## 为什么幅度这么小（调参前先算这一笔）
 *
 * 整片雾是几百朵连排的，一朵动 5px、缩 5%（0.95）就够看出来"在呼吸"。**上限受重叠量约束**：
 * 云体画布 200、横向重叠 76（§3.59）。0.95 每边只收 5px（共 10px），重叠还剩 66px，很安全；
 * 就算抽到最狠的 0.93，每边也才收 7px（共 14px），还剩 62px。真要往 0.8 走（每边收 20 / 共 40）
 * 就吃掉一半以上的重叠，再叠上 `SWAY_PX`（> 8）就会露出下面的橙色底图，读成"云在漏"。
 * **两个常量成对改，改完先看最窄的那条缝。**
 */

/** 左右摆动的最大位移（逻辑 px）。 */
export const TERRITORY_CLOUD_IDLE_SWAY_PX = 5;

/**
 * 缩放下限的**基准值**（`0.95-1-0.95` 循环）。
 *
 * 只是缺省：真正参与计算的是每朵云自己的 `scaleMin`（0.93~0.98 随机，见
 * {@link territoryCloudIdleWave}）。这个常量给两类调用方用：不传下限的
 * {@link territoryCloudIdlePose}、以及下限区间配错时的兜底。
 */
export const TERRITORY_CLOUD_IDLE_SCALE_MIN = 0.95;

/**
 * 每朵云抽到的缩放下限区间（**含**端点，确定性噪声取）：`[0.93, 0.98]`。
 *
 * 2026-12-01 第 86 批（用户：「缩放的区间改成 0.93~0.98」）：上一轮是 `[0.88, 0.98]`，
 * 最狠那档缩 12%（每边 12px、整朵 24px），实机上偶尔读成"某几朵单独在瘪"。收到 `0.93` 之后
 * 整片最多只缩 14px（每边 7px），花样还在，但不会有单朵显眼。
 */
export const TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR = 0.93;
export const TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL = 0.98;

/**
 * 下面这一组**时间**常量必须同比例改（2026-12-01 第 82 批整体 ×5）。
 *
 * 🔴 只改 {@link TERRITORY_CLOUD_IDLE_SECONDS} 不动 {@link TERRITORY_CLOUD_IDLE_COLUMN_STEP}，
 * "逐列"就没了：一朵云跑 8s、列间隔还是 0.18s ⇒ 同时有四十多列在动，屏幕上读成"整片云一起呼吸"。
 * 三条（加 `IDLE_JITTER_SECONDS`）是同一个节拍器上的齿轮，改速率就四个一起乘。
 */

/** 一朵云跑完 `LOOPS` 个完整往返要多久（秒）。 */
export const TERRITORY_CLOUD_IDLE_SECONDS = 8;

/** 一朵云跑几个完整往返（`2` ⇒ 看得到"左-右-左-右"）。 */
export const TERRITORY_CLOUD_IDLE_LOOPS = 2;

/** 相邻两列起手的间隔（秒）—— 越小，那一道波扫得越急。 */
export const TERRITORY_CLOUD_IDLE_COLUMN_STEP = 0.9;

/** 一波演完到下一波起手之间的休息（秒）。常驻动画，别连着播。 */
export const TERRITORY_CLOUD_IDLE_REST_SECONDS = 12;

/** 分列的桶宽（逻辑 px）：约云图宽的 1/3 ⇒ 屏幕宽度上十来列，"逐列"才看得出来。 */
export const TERRITORY_CLOUD_IDLE_COLUMN_WIDTH = 66;

/** 每列最少 / 最多抽几朵。 */
export const TERRITORY_CLOUD_IDLE_PICK_MIN = 2;
export const TERRITORY_CLOUD_IDLE_PICK_MAX = 5;

/** 同列里各朵的起手再错开多少（秒），避免一列整齐划一地一起动。跟着上面那组一起 ×5（原 0.06）。 */
const IDLE_JITTER_SECONDS = 0.3;

/** 噪声种子用的盐；换常量等于换一批云，别随手改。 */
const IDLE_SALT = 0x51ed;

/** 一列云：`column` 是从 0 开始、**按 x 升序**重编的列号。 */
export interface ITerritoryCloudIdleColumn {
    readonly column: number;
    readonly indexes: readonly number[];
}

/**
 * 一朵云这一波的档期。
 *
 * · `startAt`：相对整波起点的秒数（列号 × `COLUMN_STEP` + 抖动）；
 * · `scaleMin`：这朵云这一波缩到多小（`[0.93, 0.98]` 里抽，**同一波内恒定**）——
 *   整片都缩成同一个数会读成"整体在缩放"，各朵略有差别才像每朵自己呼吸。
 */
export interface ITerritoryCloudIdleUnit {
    readonly index: number;
    readonly column: number;
    readonly startAt: number;
    readonly scaleMin: number;
}

/** 一波：要动的云 + 这一波总共多长（秒）。 */
export interface ITerritoryCloudIdleWave {
    readonly units: readonly ITerritoryCloudIdleUnit[];
    readonly seconds: number;
}

/** 某一时刻一朵云的姿态。`started=false` ⇒ 还没轮到它（不用写节点）；`done=true` ⇒ 已回正。 */
export interface ITerritoryCloudIdlePose {
    readonly x: number;
    readonly scale: number;
    readonly started: boolean;
    readonly done: boolean;
}

/**
 * 按 x 把云分成竖列（返回按列号升序）。
 *
 * 分桶 = `floor((x − minX) / width)`；`x` 非有限值的云**直接丢掉**（它们本来也画不出来），
 * 因此返回的下标集合可能是输入的真子集 —— 调用方要按下标去取节点。
 */
export function territoryCloudIdleColumns(
    xs: readonly number[],
    width: number = TERRITORY_CLOUD_IDLE_COLUMN_WIDTH,
): ITerritoryCloudIdleColumn[] {
    if (!Array.isArray(xs) || !xs.length) return [];
    if (!Number.isFinite(width) || !(width > 0)) return [];
    let minX = Number.POSITIVE_INFINITY;
    for (const x of xs) {
        if (Number.isFinite(x) && x < minX) minX = x;
    }
    if (!Number.isFinite(minX)) return [];
    const buckets = new Map<number, number[]>();
    for (let index = 0; index < xs.length; index += 1) {
        const x = xs[index];
        if (!Number.isFinite(x)) continue;
        const bucket = Math.floor((x - minX) / width);
        const list = buckets.get(bucket);
        if (list) list.push(index);
        else buckets.set(bucket, [index]);
    }
    // 桶号是相对 minX 的非负整数 ⇒ 按数值升序 = 屏幕上从左到右。
    const ordered = [...buckets.keys()].sort((a, b) => a - b);
    return ordered.map((bucket, column) => ({ column, indexes: buckets.get(bucket)! }));
}

/**
 * 这一波要动的云：逐列抽 {@link TERRITORY_CLOUD_IDLE_PICK_MIN}~{@link TERRITORY_CLOUD_IDLE_PICK_MAX} 朵，
 * 起点按列号依次后延（"从左往右的逐列过渡"）。
 *
 * `round` 是"第几波"：换一波就换一批云，否则玩家会发现每次都是同样那几朵在动。
 * 入参不合法 ⇒ `{ units: [], seconds: 0 }`（视图据此不动）。
 */
export function territoryCloudIdleWave(
    xs: readonly number[],
    round: number,
    columnWidth: number = TERRITORY_CLOUD_IDLE_COLUMN_WIDTH,
): ITerritoryCloudIdleWave {
    const columns = territoryCloudIdleColumns(xs, columnWidth);
    if (!columns.length) return { units: [], seconds: 0 };
    const turn = Number.isFinite(round) ? Math.floor(round) : 0;
    const units: ITerritoryCloudIdleUnit[] = [];
    for (const { column, indexes } of columns) {
        // 种子里带列号 ⇒ 同一波里每列的"抽哪几朵"和"起手抖多少"各不相干。
        const seed = column * 131 + turn * 7919;
        for (const index of pickColumnIndexes(indexes, seed)) {
            units.push({
                index,
                column,
                startAt: column * TERRITORY_CLOUD_IDLE_COLUMN_STEP
                    + hash01(seed, index, 31) * IDLE_JITTER_SECONDS,
                scaleMin: scaleMinOf(seed, index),
            });
        }
    }
    const seconds = (columns.length - 1) * TERRITORY_CLOUD_IDLE_COLUMN_STEP
        + TERRITORY_CLOUD_IDLE_SECONDS + IDLE_JITTER_SECONDS;
    return { units, seconds };
}

/** 这朵云这一波缩到多小：区间端点 + 确定性噪声（同一波里每帧同值，换波才换）。 */
function scaleMinOf(seed: number, index: number): number {
    const low = TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR;
    const high = TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL;
    // 端点写反（有人把 FLOOR 改得比 CEIL 大）时退回基准值，别产出 0.98~0.88 这种反向区间。
    if (!(low < high)) return TERRITORY_CLOUD_IDLE_SCALE_MIN;
    return low + hash01(seed, index, 41) * (high - low);
}

/**
 * 一列里挑哪几朵：按噪声排序取前 `k` 朵（`k = MIN + ⌊噪声 × 档数⌋`）。
 *
 * 用**排序取前 k** 而不是"逐个掷骰子"：后者在 10 朵的列里有概率一朵都不选
 * （`0.6^10 ≈ 0.6%`，几百列一屏每秒都在抽，总能看到空列）。
 */
function pickColumnIndexes(indexes: readonly number[], seed: number): readonly number[] {
    const span = TERRITORY_CLOUD_IDLE_PICK_MAX - TERRITORY_CLOUD_IDLE_PICK_MIN + 1;
    const want = TERRITORY_CLOUD_IDLE_PICK_MIN
        + Math.floor(hash01(seed, indexes.length, 11) * span);
    const count = Math.min(indexes.length, Math.max(0, want));
    const scored = indexes.map((index) => ({ index, noise: hash01(seed, index, 23) }));
    scored.sort((a, b) => (a.noise === b.noise ? a.index - b.index : a.noise - b.noise));
    return scored.slice(0, count).map((item) => item.index);
}

/** `[0,1)` 确定性噪声（与 `core/math/DeterministicNoise.hashNoise01` 同算法，这里内联一份避免 model 多一层依赖）。 */
function hash01(seed: number, index: number, salt: number): number {
    let h = Math.imul(seed | 0, 0x27d4eb2d)
        ^ Math.imul(index + 1, 0x9e3779b1)
        ^ Math.imul(salt + 1, 0x85ebca6b);
    h = (h ^ (h >>> 15)) | 0;
    h = Math.imul(h, 0x2545f491);
    h = (h ^ (h >>> 13)) | 0;
    return (h >>> 0) / 4294967296;
}

/**
 * 某一时刻一朵云的姿态。
 *
 * · `elapsed < startAt` ⇒ `started = false`（视图跳过，不写节点）；
 * · 起飞之后：`x = A·sin(2π·LOOPS·p)`、`scale = 1 − (1−s)·|sin(2π·LOOPS·p)|`；
 * · `s` = 这朵云的下限 `scaleMin`（视图从 {@link ITerritoryCloudIdleUnit} 传进来）。
 *   不传就退到 {@link TERRITORY_CLOUD_IDLE_SCALE_MIN}（0.95）—— 单测 / 老调用点不用改签名。
 * · `p ≥ 1` ⇒ `done = true` 且**正好是 0 / 1**（整数个周期，"最后回正"不靠额外插值）。
 */
export function territoryCloudIdlePose(
    elapsed: number,
    startAt: number,
    scaleMin: number = TERRITORY_CLOUD_IDLE_SCALE_MIN,
): ITerritoryCloudIdlePose {
    const still: ITerritoryCloudIdlePose = { x: 0, scale: 1, started: false, done: false };
    if (!Number.isFinite(elapsed) || !Number.isFinite(startAt)) return still;
    const progress = (elapsed - startAt) / TERRITORY_CLOUD_IDLE_SECONDS;
    if (!(progress > 0)) return still;
    if (progress >= 1) return { x: 0, scale: 1, started: true, done: true };
    // 下限夹在 `(0, 1]`：传进来 0 / 负数 / NaN 都退回基准值，别把云缩成一个点。
    const floor = Number.isFinite(scaleMin) && scaleMin > 0 && scaleMin <= 1
        ? scaleMin
        : TERRITORY_CLOUD_IDLE_SCALE_MIN;
    const phase = 2 * Math.PI * TERRITORY_CLOUD_IDLE_LOOPS * progress;
    const sway = Math.sin(phase);
    return {
        x: TERRITORY_CLOUD_IDLE_SWAY_PX * sway,
        scale: 1 - (1 - floor) * Math.abs(sway),
        started: true,
        done: false,
    };
}
