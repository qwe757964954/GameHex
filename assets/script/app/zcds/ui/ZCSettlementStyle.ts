/**
 * 结算页 MVP 立绘的节点契约与归一参数。
 *
 * 字号 / 颜色 / 奖励栅格已归 prefab，胜负标题套图归 `ZCSettlementPage` 的 `@property`；
 * 这里只留运行时算法真正消费的 token。纯 TS（不 import `cc`），可被 view / 测试直接引用。
 */
export const ZC_SETTLEMENT_STYLE = {
    /** MVP 骨骼立绘的动画契约与归一比例。*/
    mvpArt: {
        /** 所有兵种 prefab 的固定骨骼子节点名。*/
        spineNodeName: 'spine',
        /** 结算立绘只播待机。*/
        idleAnimation: 'idle',
        /**
         * 设计稿立绘位 170×265，角色实际美术高约 288（帽子/影子略溢出宿主）。
         * 归一目标是「宿主高 × 该比例」，不是宿主高本身，否则会比稿面小 9%。
         */
        artHeightRatio: 1.09,
        /** 量不到包围盒时的 canvas 兜底；正常路径用 idle 首帧包围盒。*/
        canvasFallbackRatio: 0.97,
        /**
         * 立绘头顶在 `MvpBlock` 坐标系里的上限（设计稿角色高 231、脚点 -140 ⇒ 头顶 91）：
         * 超出就等比收敛，别让头盔 / 举刀顶进上方「战斗胜利」飘带。
         *
         * 它只约束**立绘**。徽标 / Lv / 名字的坐标一律归 prefab，代码不写（见
         * `ZCSettlementMvpActor` 类头注：曾按头顶自适应挪徽标，prefab 改版后实机就对不上）。
         */
        maxHeadTopInBlock: 91,
    } as const,
} as const;

/**
 * 根据体型上限与头顶安全线，计算 MVP 立绘的实际允许高度。
 * 超出头顶安全线时等比收敛，避免高个子角色/带头盔角色顶天立地碰横幅。
 */
export function calcMvpEffectiveArtHeight(
    desiredHeight: number,
    footInBlock: number,
    maxHeadTopInBlock: number = ZC_SETTLEMENT_STYLE.mvpArt.maxHeadTopInBlock,
): number {
    const maxAllowed = Math.max(0, maxHeadTopInBlock - footInBlock);
    return Math.min(desiredHeight, maxAllowed);
}
