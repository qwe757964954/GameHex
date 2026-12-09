import {
    COMMON_ART_ROOT,
    SHOW_REWARD_ART_ROOT,
    TERRITORY_CHEST_OPEN_ARTS,
    TERRITORY_CHEST_OPEN_BG_ART_ROOT,
    TERRITORY_CHEST_OPEN_ART_ROOT,
    spriteFramePath,
} from '../../ArtPaths';

export const CHEST_OPEN_FRAME_ORANGE = TERRITORY_CHEST_OPEN_ARTS.frameOrange;
export const CHEST_OPEN_FRAME_PURPLE = TERRITORY_CHEST_OPEN_ARTS.framePurple;
export const CHEST_OPEN_FRAME_GREEN = TERRITORY_CHEST_OPEN_ARTS.frameGreen;
export const CHEST_OPEN_FRAME_BLUE = TERRITORY_CHEST_OPEN_ARTS.frameBlue;

/** 品质 → 卡框切图名（q <= 2 无独立白框，归并绿框）。 */
export function chestOpenCardFrameNameOf(quality: number): string {
    if (quality >= 5) return CHEST_OPEN_FRAME_ORANGE;
    if (quality === 4) return CHEST_OPEN_FRAME_PURPLE;
    if (quality === 3) return CHEST_OPEN_FRAME_BLUE;
    return CHEST_OPEN_FRAME_GREEN;
}

/** 切图名 → SpriteFrame 加载路径（大图单独放 image 根）。 */
export function chestOpenArtPathOf(name: string): string {
    const root = name === TERRITORY_CHEST_OPEN_ARTS.bg
        ? TERRITORY_CHEST_OPEN_BG_ART_ROOT
        : TERRITORY_CHEST_OPEN_ART_ROOT;
    return spriteFramePath(root, name);
}

/**
 * 卡后柔光贴图（2026-12-08 第 159 批）。
 *
 * 用户原话：「宝箱打开界面的卡牌也需要有和奖励弹窗一样的光效，并且光效大小要适配卡牌大小同步放大」。
 * 「获得奖励」弹窗（`ShowRewardItem`）那张卡后柔光是 `sr_glow`（200×200 径向、加色混合、染 #ffd077）——
 * 这里**复用同一张图**，不另画、不复制一份纹理（`BundleCatalog` 里 `sr_glow` 与刷光条 `shine`
 * 同图集，重复一张会把合批拆开）。
 *
 * ⚠️ 它在 **main-pages 分包**：加载必须带 `bundleForPath(path)` 路由（照
 * `TerritoryMonsterBoxPanel` 的刷光条那一支）；prefab 里**不能**直接引用它的 uuid
 * （跨包 uuid 在真机上解析不到 ⇒ 整格没有光）。
 */
export function chestOpenGlowPathOf(): string {
    return spriteFramePath(SHOW_REWARD_ART_ROOT, 'sr_glow');
}

/**
 * 柔光拿不到时的降级贴图：首包公共柔光点（`common/cu_star_01`，100×100）。
 *
 * 与 `sr_glow` 同色可染、只是光斑更小更"点"—— 宁可小一号的光点，也不要整格没有光。
 */
export function chestOpenGlowFallbackPathOf(): string {
    return spriteFramePath(COMMON_ART_ROOT, 'cu_star_01');
}
