/**
 * 「获得奖励」弹窗美术入口（纯数据、零 `cc`，便于单测做「映射 ↔ 磁盘 ↔ `.meta` border」对账）。
 * 加载复用 ItemDetailArtLoader 的缓存；公共件（star）落 `image/common`，不在本模块另存。
 */

/** 全部图 key → 相对 `assets/resources/image/` 的路径；compile() 按原尺寸反查，不符即 throw。 */
export const SR_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    /** 弹窗底 720×374，无九宫（柔边暗角底图，按原尺寸铺满 720 屏宽）。 */
    panelBg: 'showReward/sr_panel_bg',
    /** 标题红绶带「获得奖励」403×94，无九宫，原尺寸展示。 */
    title: 'showReward/sr_title',
    /** 奖励格闪光 200×200，无九宫；add 混合、color #ffd077。 */
    glow: 'showReward/sr_glow',
    /** 星点 100×100，无九宫；5 处按 27~56 缩放。 */
    star: 'common/cu_star_01',
});

/** SLICED 图（`.png.meta` border 非 0），生成器会与 `.meta` 双向对账；本模块全部 SIMPLE。 */
export const SR_ART_SLICED: ReadonlySet<string> = new Set<string>([]);

/** 平铺图（本模块无；生成器内核要求该集合存在，写法必须带 `([`）。 */
export const SR_ART_TILED: ReadonlySet<string> = new Set<string>([]);
