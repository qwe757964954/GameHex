/**
 * 神器「希瓦的守护」（pvpArtifact 69001）的全屏水浪序列帧表现口径（零 cc 依赖，纯函数，可单测）。
 * 素材：35 张 330×578 透明 PNG（全屏特效_水浪/），文件名 tower_water_transition-in_02..09 + out_01..35；
 * 编号不连续，但两位补零后 localeCompare 排序就是播放顺序。
 * 适配用 cover：scale = max(canvasWidth / 330, canvasHeight / 578)。
 * contain 在 720×1280 下高只有 1261，上下各露 9.5px 底；stretch 在 20:9 长屏会拉到 27% 变形；
 * cover 等比取大，短边一定够，长边溢出被裁掉。
 * 设计基准 720×1280 下 scale = 2.2145（prefab 写死 1280 ÷ 578），运行时再按 Canvas 实际尺寸算一次。
 * 与全屏 spine 横幅的宽度语义不同：这里必须盖满，不能只信 prefab。
 */

/** 单帧素材尺寸（导出 PNG 原始像素，35 帧全部一致）。*/
export const ZC_ARTIFACT_WATER_ART_WIDTH = 330;
export const ZC_ARTIFACT_WATER_ART_HEIGHT = 578;

/** 播放帧率。35 帧 ⇒ 1.458s，比一次「点击 → 看到战场变化」的节奏略长，读作一次转场。*/
export const ZC_ARTIFACT_WATER_FPS = 24;

/**
 * 序列帧张数（美术交付固定数）。
 * 也是伤害结算的延迟真源：神器那一击排进 artifactPendingAt，到 elapsedSeconds + 特效总时长 才扣血 / 冻结。
 * 美术加帧时这里要跟着改（用例钉了「= 目录 PNG 张数」）。
 */
export const ZC_ARTIFACT_WATER_FRAME_COUNT = 35;

/**
 * 特效总时长（秒）= 帧数 ÷ FPS ≈ 1.4583。
 * 模型（useArtifact）与视图（playArtifactWater）共用：「看到最后一帧」与「伤害落地」必须同一拍。
 */
export const ZC_ARTIFACT_WATER_IMPACT_SECONDS = ZC_ARTIFACT_WATER_FRAME_COUNT / ZC_ARTIFACT_WATER_FPS;

/** 设计分辨率（`settings/v2/packages/project.json`）：竖屏 720×1280。*/
export const ZC_ARTIFACT_WATER_DESIGN_WIDTH = 720;
export const ZC_ARTIFACT_WATER_DESIGN_HEIGHT = 1280;

/**
 * prefab 里写死的设计基准缩放 = 1280 ÷ 578。只在 Canvas 尺寸取不到时兜底，
 * 正常路径由 zcArtifactWaterScale 覆盖。
 */
export const ZC_ARTIFACT_WATER_DESIGN_SCALE = ZC_ARTIFACT_WATER_DESIGN_HEIGHT / ZC_ARTIFACT_WATER_ART_HEIGHT;

/**
 * 铺满屏幕的等比缩放（cover）。入参是 Canvas / HUD 根节点的 contentSize；
 * 任一非正或非有限就退回设计基准（宁可略超采，也不要整层消失）。
 */
export function zcArtifactWaterScale(
    canvasWidth: number | null | undefined,
    canvasHeight: number | null | undefined,
): number {
    const w = typeof canvasWidth === 'number' && Number.isFinite(canvasWidth) ? canvasWidth : 0;
    const h = typeof canvasHeight === 'number' && Number.isFinite(canvasHeight) ? canvasHeight : 0;
    if (w <= 0 || h <= 0) return ZC_ARTIFACT_WATER_DESIGN_SCALE;
    return Math.max(w / ZC_ARTIFACT_WATER_ART_WIDTH, h / ZC_ARTIFACT_WATER_ART_HEIGHT);
}

/** 整段播放时长（秒）= `frameCount / FPS`；帧数非正 ⇒ `0`（不播）。*/
export function zcArtifactWaterTotalSeconds(frameCount: number): number {
    if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
    return Math.floor(frameCount) / ZC_ARTIFACT_WATER_FPS;
}

export interface IZCArtifactWaterFrame {
    /** 该帧在序列里的下标；`visible === false` 时为 `-1`。*/
    readonly index: number;
    readonly visible: boolean;
}

/**
 * now 时刻应显示哪一帧。纯函数，视图只按它写 spriteFrame，不许在节点上叠 tween 或累加 dt。
 * 不叠淡出：out 段素材本身越来越淡，再叠 UIOpacity 会变成双重淡出，尾巴提前消失。
 */
export function zcArtifactWaterFrame(frameCount: number, startedAt: number, now: number): IZCArtifactWaterFrame {
    const total = zcArtifactWaterTotalSeconds(frameCount);
    if (total <= 0) return { index: -1, visible: false };
    const local = now - startedAt;
    //  末段留 1e-9 的余量：`startedAt + total`（两次浮点相减）常常落在 total 前面一点点，
    //  不留余量会让「恰好播完」那一帧被多挂一次（35/24 = 1.4583… 收不干净）。
    if (!Number.isFinite(local) || local < 0 || local >= total - 1e-9) return { index: -1, visible: false };
    const count = Math.floor(frameCount);
    return { index: Math.min(count - 1, Math.floor(local * ZC_ARTIFACT_WATER_FPS)), visible: true };
}
