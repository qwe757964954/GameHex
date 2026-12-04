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

/**
 * **交叠**：下一波在前一波还剩这么多秒时起手（2026-12-03 第 96 批）。
 *
 * 用户原话：「云层的呼吸动画是无缝循环的，现在是播了 1 次中间会等待冷却吗」——
 * 旧口径是「演一波 → 歇 12s → 换一批云」，休息期整片**完全静止**，看起来就是「播一次、停一下」。
 * 现在改成两波交叠：前一波还在右边收尾，后一波已经从左边起手，屏幕上**没有全静的帧**。
 *
 * 直接给 0（不交叠、首尾硬接）不行：新波一定从最左列起手，那道「从左往右」的扫动规律会外露，
 * 读作「云在被同一阵风反复吹」。留这一小截尾巴，两波在两端重叠，节奏就藏起来了。
 */
export const TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS = 3;

/**
 * 交叠时长的**上限比例**：`min(OVERLAP_SECONDS, 一波时长 × 这个比例)`。
 *
 * 列少的时候一波本身只有 8~9s，固定交叠 3s 已经占三分之一；再短的场上（一两列）
 * 若还按 3s 交叠，会出现「刚起手就已经到期」⇒ 一帧起一波，屏幕上飘满云。
 */
export const TERRITORY_CLOUD_IDLE_OVERLAP_RATIO = 0.25;

/** 同时最多几条波在跑。`2` 就够：再多也不会更"无缝"，只会成倍烧 CPU。 */
export const TERRITORY_CLOUD_IDLE_MAX_WAVES = 2;

/** 一波都没编出来（云刚好全被另一波占着 / 坐标全废）时隔这么久再试，别每帧空转。 */
export const TERRITORY_CLOUD_IDLE_RETRY_SECONDS = 1;

/** 这一波实际用多长的交叠（秒）：`0` 表示不交叠（波太短 / 入参非法）。 */
export function territoryCloudIdleOverlap(seconds: number): number {
    if (!Number.isFinite(seconds) || !(seconds > 0)) return 0;
    return Math.min(TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS, seconds * TERRITORY_CLOUD_IDLE_OVERLAP_RATIO);
}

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
 * `exclude` 是**已经被别的波占着的云**（两波交叠时传前一波的全部 `index`）——
 * 一朵云同一时刻只能有一条波在写它的坐标 / 缩放，撞上就是两个时间轴抢同一只节点
 * （症状：云一边往左一边往右，抖成一团）。整列被排空时这列这波就不动。
 * 入参不合法 ⇒ `{ units: [], seconds: 0 }`（视图据此不动）。
 */
export function territoryCloudIdleWave(
    xs: readonly number[],
    round: number,
    columnWidth: number = TERRITORY_CLOUD_IDLE_COLUMN_WIDTH,
    exclude?: ReadonlySet<number>,
): ITerritoryCloudIdleWave {
    const columns = territoryCloudIdleColumns(xs, columnWidth);
    if (!columns.length) return { units: [], seconds: 0 };
    const skip = exclude && typeof exclude.has === 'function' ? exclude : null;
    const turn = Number.isFinite(round) ? Math.floor(round) : 0;
    const units: ITerritoryCloudIdleUnit[] = [];
    for (const { column, indexes } of columns) {
        // 种子里带列号 ⇒ 同一波里每列的"抽哪几朵"和"起手抖多少"各不相干。
        const seed = column * 131 + turn * 7919;
        for (const index of pickColumnIndexes(indexes, seed, skip)) {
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
 *
 * `exclude` 命中的云先剔掉再抽；`k` 仍按**整列原始朵数**算（不按剩下的算），
 * 于是「这一列本来动 3 朵」这件事不会因为另一波占了 1 朵就变成动 3 朵里极少的那档 ——
 * 少了就少动一朵，不会全列静止。
 */
function pickColumnIndexes(
    indexes: readonly number[],
    seed: number,
    exclude: ReadonlySet<number> | null = null,
): readonly number[] {
    const pool = exclude ? indexes.filter((index) => !exclude.has(index)) : indexes;
    if (!pool.length) return [];
    const span = TERRITORY_CLOUD_IDLE_PICK_MAX - TERRITORY_CLOUD_IDLE_PICK_MIN + 1;
    const want = TERRITORY_CLOUD_IDLE_PICK_MIN
        + Math.floor(hash01(seed, indexes.length, 11) * span);
    const count = Math.min(pool.length, Math.max(0, want));
    const scored = pool.map((index) => ({ index, noise: hash01(seed, index, 23) }));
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

// ============================================================
// 波次调度（两波交叠 ⇒ 无缝）
// ============================================================

/**
 * 一条**在跑**的波。
 *
 * 与 {@link ITerritoryCloudIdleWave} 的区别：那个是「这一波动哪些云」（纯数据、由 `round` 决定），
 * 这个是「它演到哪了」—— 后者是随时间变的，所以只在调度里出现。
 */
export interface ITerritoryCloudIdleWaveState {
    readonly round: number;
    readonly units: readonly ITerritoryCloudIdleUnit[];
    /** 这一波总共多长（秒），到点就收工。 */
    readonly seconds: number;
    /** 已经演了多久（秒）。 */
    elapsed: number;
    /** 已经写过 `done` 的云（按 {@link units} 下标）：免终态每帧重写一遍。 */
    readonly done: boolean[];
}

/**
 * 当前有几条波在跑 + 下一波什么时候能起手。
 *
 * 视图只持有这一个对象（而不是散着的 `idleElapsed` / `idleUnits` / `idleSeconds` / `idleDone`）：
 * 两波交叠之后「当前这一波」不再唯一，散字段表达的其实是「只有一波」这个旧前提。
 */
export interface ITerritoryCloudIdleSchedule {
    readonly waves: readonly ITerritoryCloudIdleWaveState[];
    /** 已经发到第几波（喂给 `territoryCloudIdleWave` 的 `round`）。 */
    readonly round: number;
    /** 离下次尝试起手还有几秒（`<= 0` = 立刻）。 */
    readonly retryAfter: number;
}

/** 空调度：开局用一个空档 + `retryAfter 0` ⇒ 第一个 `tick` 立刻起第一波。 */
export const TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY: ITerritoryCloudIdleSchedule = Object.freeze({
    waves: Object.freeze([]) as readonly ITerritoryCloudIdleWaveState[],
    round: 0,
    retryAfter: 0,
});

/** 推进一拍的返回值：新调度 + 这一拍**收工**的波（视图要把它们的云批回基准位）。 */
export interface ITerritoryCloudIdleTickResult {
    readonly schedule: ITerritoryCloudIdleSchedule;
    readonly finished: readonly ITerritoryCloudIdleWaveState[];
}

/**
 * 推进一拍波次调度（纯函数，不改入参）。
 *
 * 规则（改之前先想清楚，四条互相咬）：
 *
 * 1. **先推进、再收工**：`elapsed >= seconds` 的波进 `finished` 并从活波里摘掉；
 * 2. **只有最年轻那条到期才起手**：`elapsed >= seconds − overlap` ⇒ 起下一波。
 *    因为最年轻的最后到期，等它到期时老的那条一定已经收工 ⇒ 交叠发生在**前后两波之间**，
 *    不会出现三条同时跑；
 * 3. **起手时排除活波占着的云**：一朵云只能被一条波写；
 * 4. **一条都没有时也起手**（开局 / 刚好全收工）：`retryAfter` 走完就起，别等。
 *
 * 交叠是本轮的**需求本身**（用户要"无缝"），不是可选项：置 0 就退回「一波演完停一下」。
 */
export function territoryCloudIdleTick(
    schedule: ITerritoryCloudIdleSchedule,
    xs: readonly number[],
    delta: number,
    columnWidth: number = TERRITORY_CLOUD_IDLE_COLUMN_WIDTH,
): ITerritoryCloudIdleTickResult {
    const step = Number.isFinite(delta) && delta > 0 ? delta : 0;
    const source = schedule && Array.isArray(schedule.waves) ? schedule.waves : [];
    const live: ITerritoryCloudIdleWaveState[] = [];
    const finished: ITerritoryCloudIdleWaveState[] = [];
    for (const wave of source) {
        if (!wave || !(wave.seconds > 0)) continue;
        const elapsed = (Number.isFinite(wave.elapsed) ? wave.elapsed : 0) + step;
        const next: ITerritoryCloudIdleWaveState = {
            round: wave.round,
            units: wave.units,
            seconds: wave.seconds,
            elapsed,
            done: wave.done,
        };
        if (elapsed >= next.seconds) finished.push(next);
        else live.push(next);
    }

    let round = schedule && Number.isFinite(schedule.round) ? Math.floor(schedule.round) : 0;
    let retryAfter = Math.max(0, (schedule && Number.isFinite(schedule.retryAfter) ? schedule.retryAfter : 0) - step);

    const newest = live.length ? live[live.length - 1] : null;
    // 有波在跑 ⇒ 只有"最年轻那条快到点了、而且上次尝试失败的重试也已到期"才起下一波；
    // 一条都没有 ⇒ 立刻起（`retryAfter` 只在「想交叠但云被占着」时有意义，此时已经没人在占）。
    // 🔴 没有活波时**不受 `retryAfter` 约束**：那一支就是「无缝」本身 —— 宁可多试一次，
    //    也不要因为上一次失败而留一帧全静。`hasField` 只是别在空场上每帧重算。
    const hasField = Array.isArray(xs) && xs.length > 0;
    const due = newest
        ? live.length < TERRITORY_CLOUD_IDLE_MAX_WAVES
            && retryAfter <= 0
            && newest.elapsed >= newest.seconds - territoryCloudIdleOverlap(newest.seconds)
        : hasField;
    if (due) {
        const taken = new Set<number>();
        for (const wave of live) {
            for (const unit of wave.units) taken.add(unit.index);
        }
        const wave = territoryCloudIdleWave(xs, round + 1, columnWidth, taken);
        if (wave.units.length && wave.seconds > 0) {
            round += 1;
            live.push({
                round,
                units: wave.units,
                seconds: wave.seconds,
                elapsed: 0,
                done: new Array(wave.units.length).fill(false),
            });
            retryAfter = 0;
        } else {
            retryAfter = TERRITORY_CLOUD_IDLE_RETRY_SECONDS;
        }
    }

    return { schedule: { waves: live, round, retryAfter }, finished };
}
