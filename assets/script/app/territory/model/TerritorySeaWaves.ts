/**
 * 领地海面「波光层」的几何与速度口径（纯函数，零 `cc`）。
 *
 * 交付文档《卡通海面背景 · 技术实现文档》给的是 **474×843** 设计稿下的一套数值：
 * 底图静止 + 两张无缝 tile 各自匀速滚动（A 大波浪光带 256px / 8s、B 细碎波光 96px / 12s）。
 * 本工程设计分辨率是 **720×1280**，所以 tile 边长按 `720/474` 等比放大，速度用**归一化的
 * tile/秒**（与分辨率无关）直接沿用 —— 也就是说：屏上看到的「一个 tile 占多大」「多久滚一格」
 * 与文档给的观感一致，只跟设计稿宽度有关。
 *
 * **2026-12-11 起在此之上有两处美术调参**（见 `TERRITORY_SEA_WAVE_TILE_ZOOM` /
 * `TERRITORY_SEA_WAVE_SPEED_SCALE`）：A 层花纹放大 1.5 倍（原稿太密太花）、整层屏幕速度 ×0.8。
 * 两者互相耦合 —— tile 放大时 `tile/s` 必须同除，否则屏幕速度会被放大，判快慢只看
 * `territorySeaWavePixelSpeed`。
 *
 * 这里只放「多少」：平铺倍数与漂移量。**怎么用**（搭节点、建材质、写 uniform）在
 * `view/TerritorySeaWavesView`，两边分开是为了让这层能被单测直接算。
 */

/** 交付文档的设计稿宽度（`海面背景技术实现文档.md` §2）。 */
const DOC_DESIGN_WIDTH = 474;

/** 本工程设计分辨率宽度（`settings/v2/packages/project.json` 的 designResolution）。 */
const PROJECT_DESIGN_WIDTH = 720;

/** 文档给的 tile 边长换算到本工程设计稿的系数（≈1.519）。 */
export const TERRITORY_SEA_WAVE_TILE_SCALE = PROJECT_DESIGN_WIDTH / DOC_DESIGN_WIDTH;

/**
 * 美术调参：A 层贴图在屏幕上的**放大比例**（1.35 ⇒ 花纹放大 35%，同屏格数减少）。
 *
 * 只给 A 层：B 层是细碎光点，放大就变成「大块光斑」，反而更跳（且它当前平均提亮仅 0.26%，
 * 改它没有可见收益）。放大后必须**同步缩 `tile/s`**（见 `SPEED_SCALE`），否则屏幕速度会跟着变快。
 *
 * 2026-12-11 10:41 由 1.5 收到 1.35（美术要「A 的图缩小到 90%」）。因 `tile/s` 同除 `ZOOM`，
 * **屏幕速度不受影响**（仍是文档速度 ×0.8），只是花纹变回小一号、密一点。
 */
export const TERRITORY_SEA_WAVE_TILE_ZOOM = 1.35;

/**
 * 美术调参：整层的**屏幕（px/秒）**移动速度倍率。0.8 ＝ 比文档给的观感慢 20%。
 *
 * 🔴 它乘的是 **px/s**，不是 `tile/s`：tile 放大 `Z` 倍时 `tile/s` 要再除以 `Z`，
 * 否则「贴图放大」会顺带把屏幕速度也放大 —— 2026-12-11 改这一版时差点就写成只乘 0.8。
 */
export const TERRITORY_SEA_WAVE_SPEED_SCALE = 0.8;

/** 波光层：一张无缝 tile 铺满底图，并按自己的速度漂移。 */
export interface ITerritorySeaWaveLayer {
    /** 运行时节点名（`MapBackground` 的子节点，顺序 = 数组下标 = 渲染序）。 */
    readonly nodeName: string;
    /** 取哪张帧：`waveA` 大波浪 / `waveB` 细碎波光。 */
    readonly artKey: 'waveA' | 'waveB';
    /** 单个 tile 在**本工程**设计稿下的边长（px）。 */
    readonly tileSize: number;
    /** UV 漂移速度（单位：**tile/秒**，与分辨率无关）。负值 = 反向。 */
    readonly speedX: number;
    readonly speedY: number;
    /**
     * 加法叠加的不透明度**下限 / 上限**（0~1）。两值相等＝整层恒定（A 层）；
     * 不等＝片元里按一个平滑慢变场在两值之间浮动（B 层，§176「动态闪」）。
     *
     * 文档 §3.2 给的是 0.28 / 0.08；现按美术定值 A 0.15 恒定、B 0.02~0.06 浮动（见下表各自注释）。
     */
    readonly opacityMin: number;
    readonly opacityMax: number;
}

/**
 * 两层波光的全部参数，**顺序即渲染序**（A 在下、B 在上，与文档 §2 的分层一致）。
 *
 * A 层横向快、纵向几乎不动（主流动感）；B 层反向慢速漂移 ⇒ 两层错速形成视差。
 * 两者亮度都很低（A 0.15 恒定、B 0.02~0.06 浮动；A 的贴图本身比 B 亮 9 倍），前景地块与 UI 仍是视觉重心。
 */
export const TERRITORY_SEA_WAVE_LAYERS: readonly ITerritorySeaWaveLayer[] = [
    {
        nodeName: 'SeaWaveA',
        artKey: 'waveA',
        tileSize: 256 * TERRITORY_SEA_WAVE_TILE_SCALE * TERRITORY_SEA_WAVE_TILE_ZOOM,
        // 文档 0.125 tile/s × 0.8（屏幕慢 20%）÷ 1.5（tile 放大，同样 px 速度只需要更少的 tile/s）。
        speedX: 0.125 * TERRITORY_SEA_WAVE_SPEED_SCALE / TERRITORY_SEA_WAVE_TILE_ZOOM,
        speedY: 0.0117 * TERRITORY_SEA_WAVE_SPEED_SCALE / TERRITORY_SEA_WAVE_TILE_ZOOM,
        // 美术定 0.15（2026-12-14 由 0.20 下调；文档 §3.2 原值是 0.28）：2026-12-11 换的这张 tile
        // 是「灰度图抠黑」得来的，亮部覆盖 94.8%（旧的只有 28.7%），0.20 就已经比旧版平均亮 3 倍多，
        // 按 0.28 会糊成一片雾；再压到 0.15 是让大波浪光带更退后一点、别盖住前景地块。
        // 上下限相等 ⇒ 恒定，片元里不跑浮动那套（A 层铺满全屏，省掉 4 次 sin）。
        opacityMin: 0.15,
        opacityMax: 0.15,
    },
    {
        nodeName: 'SeaWaveB',
        artKey: 'waveB',
        // B 层 tile 不放大 ⇒ 屏幕速度 ×0.8 直接落在 tile/s 上，不用再除 zoom。
        tileSize: 96 * TERRITORY_SEA_WAVE_TILE_SCALE,
        speedX: -0.0833 * TERRITORY_SEA_WAVE_SPEED_SCALE,
        speedY: 0.0417 * TERRITORY_SEA_WAVE_SPEED_SCALE,
        // 美术要「0.02~0.06 之间动态浮动，每处不一样」（2026-12-11 二次下调，先 0.05~0.08）；
        // 之前试过 0.30（碎白点铺满）和 0.02/0.04（全屏看不见，那时还是恒定值 —— 现在下限 0.02
        // 只是浮动的暗端，上限 0.06 撑住峰值）。离线合成实测：整屏平均提亮 0.11%、峰值点 4.1%
        // （0.05/0.08 是 0.19% / 5.7%，即整体压暗约四成）；浮动让整层从「一起呼吸」变成「各处不同步」。
        opacityMin: 0.02,
        opacityMax: 0.06,
    },
];

/**
 * 平铺倍数 = 节点边长 ÷ 单 tile 边长。
 *
 * 尺寸非法（0 / NaN / 负）时退 `1`：写成 0 会让采样器把整层压成一个像素（看起来像「波光没了」，
 * 但零报错，最难查）；负值则整层镜像。宁可铺得粗一点，也不能静默消失。
 */
export function territorySeaWaveTiling(size: number, layer: ITerritorySeaWaveLayer): number {
    const tile = layer.tileSize;
    if (!(size > 0) || !Number.isFinite(size) || !(tile > 0)) return 1;
    return size / tile;
}

/**
 * 该层在**屏幕上**的移动速度（设计稿 px/秒，只算横向）。
 *
 * 存在的理由：`speedX` 的单位是 tile/秒，两层 tile 边长不同（A 583px / B 146px），
 * 光比 `speedX` 会得出「A、B 一样快」的错误结论 —— 实际 A 快 4 倍。判快慢、判两层的
 * 视差关系一律用这个函数，别看 `speedX` 数字大小。
 */
export function territorySeaWavePixelSpeed(layer: ITerritorySeaWaveLayer): number {
    return Math.abs(layer.speedX) * layer.tileSize;
}

/**
 * 该层的不透明度区间（夹到 0~1、保证 `min ≤ max`；脏值按 0 处理）。
 *
 * 上下限相等就是恒定层。**排序在这里做**，不在 shader 里：`mix(a, b, t)` 对调 a/b 不报错、
 * 只是把范围反过来，静默错一个量级都看不出来。
 */
export function territorySeaWaveOpacityRange(
    layer: ITerritorySeaWaveLayer,
): { min: number; max: number } {
    const lo = clamp01(layer.opacityMin);
    const hi = clamp01(layer.opacityMax);
    return lo <= hi ? { min: lo, max: hi } : { min: hi, max: lo };
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * 累计 UV 漂移量（单位：tile），按 **1 取模**。
 *
 * 取模不是优化而是正确性：贴图是 Repeat 的，偏移 ±1 个周期逐像素等价，但浮点值会随运行时长
 * 无限增长（0.125 tile/s × 4 小时 = 1800），到某个量级后加在 `frameUV * tiling`（≈8）上
 * 会出现可见的「一格一跳」。取模后永远落在 [0, 1)，连续挂一整天也不会劣化。
 */
export function territorySeaWaveOffset(
    elapsedSeconds: number,
    layer: ITerritorySeaWaveLayer,
): { x: number; y: number } {
    const seconds = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
    return {
        x: wrapUnit(layer.speedX * seconds),
        y: wrapUnit(layer.speedY * seconds),
    };
}

/** 折到 [0, 1)：`-0.83 → 0.17`（负数不能直接 `%`，否则偏移是负的、方向和抖动都对不上）。 */
function wrapUnit(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const wrapped = value - Math.floor(value);
    return wrapped >= 1 ? 0 : wrapped;
}
