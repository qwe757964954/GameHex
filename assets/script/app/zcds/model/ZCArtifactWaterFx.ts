/**
 * 神器「希瓦的守护」（`pvpArtifact` 69001）点击使用时那颗**全屏水浪序列帧**的表现口径
 * （零 `cc` 运行时依赖，纯函数，可直接单测）。
 *
 * 需求（2026-11-27 用户）：「69001 【希瓦的守护】神器 点击使用时，播放特效全屏序列帧特效
 * 【全屏_水浪】，特效大小适配整个屏幕（做完描述下你的适配方案），制作格式一致的预制体」。
 *
 * ## 素材事实
 *
 * 35 张 `330 × 578` 透明底 PNG（`units/projectiles/全屏特效_水浪/`），文件名
 * `tower_water_transition-in_02..09`（涌上来）+ `out_01..35`（退下去）。
 * 编号**不连续**（没有 in_01、out_02/04/07/10…），但两位补零 ⇒ `localeCompare` 排序
 * 就是播放顺序（`ZCGameLoader.loadSortedSpriteFrames` 用的正是这一条）。
 *
 * ## 适配方案：cover（等比铺满、溢出裁掉）
 *
 * `scale = max(canvasWidth / 330, canvasHeight / 578)`
 *
 * 为什么是 cover 而不是另外两种：
 * - **contain**（取小者）：设计 720×1280 下 = 720/330 = 2.1818 ⇒ 高只有 1261，屏幕
 *   上下各露 9.5px 底。全屏转场露底是硬伤，直接否掉。
 * - **stretch**（宽高各自拉）：素材 330:578 = 0.571、设计屏 720:1280 = 0.5625，看似只差
 *   1.5%，但换到 20:9 长屏（720×1600，比 0.45）会拉到 27% 变形，水纹会被拉成竖条。
 * - **cover**：等比 + 取大 ⇒ 短边一定够，长边溢出部分被屏幕裁掉，永远不露底。
 *
 * 具体数值（设计基准 720×1280）：`max(2.1818, 2.2145) = 2.2145` ⇒ 显示 731×1280，
 * **左右各溢出 5.5px**（视觉上就是铺满）。prefab 里写的就是这个数（`1280 ÷ 578`）；
 * 运行时再按 Canvas 实际尺寸算一次覆盖（长屏/宽屏都对得上，见 `zcArtifactWaterScale`）。
 *
 * ⚠️ 与全屏 spine 横幅（`ZCUISpineBannerStyle.zcUiBannerScale`，「720 宽只写在 prefab 里」）
 * 的差别：横幅是**宽度语义**（必须正好 720 宽，上下留白无所谓），这里是**覆盖语义**
 * （必须盖满，宽度可以溢 11px）。所以这里运行时必须重算，不能只信 prefab。
 */

/** 单帧素材尺寸（导出 PNG 原始像素，35 帧全部一致）。*/
export const ZC_ARTIFACT_WATER_ART_WIDTH = 330;
export const ZC_ARTIFACT_WATER_ART_HEIGHT = 578;

/** 播放帧率。35 帧 ⇒ 1.458s，比一次「点击 → 看到战场变化」的节奏略长，读作一次转场。*/
export const ZC_ARTIFACT_WATER_FPS = 24;

/**
 * 序列帧的张数（美术交付的固定数）。
 *
 * 🔴 也是**伤害结算的延迟真源**：2026-11-27 用户要求「神器技能的伤害判定需要在特效播放完
 * 才开始正式生效」⇒ 模型把这一击排进 `artifactPendingAt`，到 `elapsedSeconds + 特效总时长`
 * 才扣血 / 冻结。美术加帧时这里要跟着改（用例钉了「= 目录里 PNG 的张数」，会红）。
 */
export const ZC_ARTIFACT_WATER_FRAME_COUNT = 35;

/**
 * 特效总时长（秒）= 帧数 ÷ FPS ≈ 1.4583。
 *
 * 模型（`ZCGameModel.useArtifact`）与视图（`ZCGameHUDView.playArtifactWater`）共用这一个数：
 * 「看到最后一帧」与「伤害落地」必须是同一拍，两边各算一遍迟早错开。
 */
export const ZC_ARTIFACT_WATER_IMPACT_SECONDS = ZC_ARTIFACT_WATER_FRAME_COUNT / ZC_ARTIFACT_WATER_FPS;

/** 设计分辨率（`settings/v2/packages/project.json`）：竖屏 720×1280。*/
export const ZC_ARTIFACT_WATER_DESIGN_WIDTH = 720;
export const ZC_ARTIFACT_WATER_DESIGN_HEIGHT = 1280;

/**
 * prefab 里写死的设计基准缩放 = `1280 ÷ 578`。
 *
 * 只在 Canvas 尺寸取不到时兜底，以及给美术在编辑器里「所见即所得」用；
 * 正常路径由 {@link zcArtifactWaterScale} 覆盖。
 */
export const ZC_ARTIFACT_WATER_DESIGN_SCALE = ZC_ARTIFACT_WATER_DESIGN_HEIGHT / ZC_ARTIFACT_WATER_ART_HEIGHT;

/**
 * 铺满屏幕的等比缩放（cover）。
 *
 * 入参是 Canvas / HUD 根节点的**实际** `UITransform.contentSize`；任一非正或非有限
 * ⇒ 退回 {@link ZC_ARTIFACT_WATER_DESIGN_SCALE}（宁可略微超采，也不要整层消失）。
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
 * `now` 时刻应该显示哪一帧。
 *
 * 纯函数：同一个 `now` 每帧结果一致，视图只按它写 `spriteFrame`，不许在节点上叠 tween
 * 或按 `dt` 累加（与 `artifactClaimBurstFrame` 同一条纪律）。
 *
 * 🔴 **不叠淡出**：水浪的 out 段素材自己就越来越淡（out_32..35 的 PNG 字节数一路掉到
 * 7.5KB），再叠一层 `UIOpacity` 线性淡出会变成「双重淡出」，尾巴提前消失。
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
