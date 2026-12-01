/**
 * 奖励格「数量 + 绿色增量」的排版几何（纯函数，**不 import `cc`**，可单测）。
 *
 * 一格奖励卡上的数量分两段画：底数（白字，`Num` 那个 Label）+ 增量（绿色，另一颗 Label）。
 * 两段要读起来像**一句话**（`200+100` 中间不留缝），整组又要仍然居中在原来那段文字的位置上
 * —— 面板扫奖励数字的闪光带、卡片排版都读 `Num` 节点的宽，所以「组宽」必须落回 `Num` 上。
 *
 * 做法（视图侧只做写入，不做算术）：
 *
 * 1. `Num` 的框撑到 `baseWidth + suffixWidth`、改**左对齐**；
 * 2. 框的新位置让组心与**原来那段文字的中心**重合（锚点不一定是 0.5，所以不能只靠「节点不动」）；
 * 3. 左对齐的底数正好占框左半边，增量（左锚点）贴在 `left + baseWidth`。
 *
 * 于是整组跨度是 `[left, left + groupWidth]`，组心恒等于原来那段文字的中心，与底数几位数无关。
 */

/** 两段排版的落点。 */
export interface IRewardAmountPairLayout {
    /** `Num` 框要设的宽（= 底数 + 增量，即整组宽）。 */
    readonly groupWidth: number;
    /** `Num` 节点要摆的 x（框换了宽、左对齐后，位置要跟着挪一点）。 */
    readonly numX: number;
    /** 增量节点（左锚点）的 x —— 与 `Num` 同一父坐标系。 */
    readonly suffixX: number;
}

/**
 * 算两段落点；**宽度量不出来时返回 `null`**（字体当帧还没排版完，宽度是 0 / NaN）。
 *
 * 调用方拿到 `null` 必须退回「整段白字」那一套 —— 宁可这一帧不绿，也不能把
 * `+100` 摆到别的数字身上。
 *
 * @param baseX `Num` 节点当前的 x（它被竖向居中锚点撑开前的原位置）。
 * @param anchorX `Num` 的横向锚点（prefab 里是 0.5；写进来是为了别的宿主复用时不用改这里）。
 */
export function rewardAmountPairLayout(
    baseWidth: number,
    suffixWidth: number,
    baseX: number,
    anchorX = 0.5,
): IRewardAmountPairLayout | null {
    if (!Number.isFinite(baseWidth) || !Number.isFinite(suffixWidth) || !Number.isFinite(baseX)) return null;
    if (!Number.isFinite(anchorX) || anchorX < 0 || anchorX > 1) return null;
    if (!(baseWidth > 0) || !(suffixWidth > 0)) return null;
    const groupWidth = baseWidth + suffixWidth;
    // 单段时文字在 `Num` 框里是居中的（CLAMP + CENTER）⇒ 文字中心 = baseX + (0.5 − anchor) × 框宽
    const center = baseX + (0.5 - anchorX) * baseWidth;
    const left = center - groupWidth / 2;
    return { groupWidth, numX: left + anchorX * groupWidth, suffixX: left + baseWidth };
}
