import { type Node, type SpriteFrame } from 'cc';
import { TerritoryHexItem } from './TerritoryHexItem';
import {
    TERRITORY_HEX_RECOLOR_SECONDS,
    territoryHexRecolorFrame,
} from './TerritoryHexRecolorCurve';
import { stepActiveItems } from './TerritoryViewUtil';

/** 一格正在播的换色。`elapsed` 从**负的延迟**起算，跨过 0 才开始动。 */
interface ITerritoryHexRecolorActive {
    readonly node: Node;
    readonly item: TerritoryHexItem;
    readonly toFrame: SpriteFrame;
    /** 已用时（秒）：`< 0` = 还在等自己的档期。 */
    elapsed: number;
}

/** 「关卡通过后地皮换色」表现：驱动错峰时间轴与曲线，地皮与临时层写入全部委托给 `TerritoryHexItem`。 */
export class TerritoryHexRecolor {
    private readonly actives: ITerritoryHexRecolorActive[] = [];

    /** 这一格是否正在播（调用方用它避免和翻格 / 生成抢同一格）。 */
    isPlaying(node: Node): boolean {
        for (const active of this.actives) {
            if (active.node === node) return true;
        }
        return false;
    }

    /** 正在播的格数（调试 / 用例用）。 */
    get playingCount(): number {
        return this.actives.length;
    }

    /** 开始播一格换色。 */
    play(
        node: Node,
        from: SpriteFrame | null,
        to: SpriteFrame | null,
        delay = 0,
        itemOverride: TerritoryHexItem | null = null,
    ): boolean {
        if (!node || !node.isValid || this.isPlaying(node)) return false;
        if (!from || !to) return false;
        const item = itemOverride ?? node.getComponent(TerritoryHexItem);
        if (!item || !item.prepareRecolor(from, to)) return false;
        const active: ITerritoryHexRecolorActive = {
            node,
            item,
            toFrame: to,
            elapsed: -(Number.isFinite(delay) && delay > 0 ? delay : 0),
        };
        this.actives.push(active);
        // 起手必须先写一遍：`paintHexes` 已经把格根地皮换成新帧了，这一帧若不藏起来会闪一下
        this.apply(active, 0);
        return true;
    }

    /** 把格根地皮重新藏起来（幂等）。 */
    hideGround(node: Node, itemOverride: TerritoryHexItem | null = null): void {
        const item = itemOverride ?? (node?.isValid ? node.getComponent(TerritoryHexItem) : null);
        item?.setGroundVisible(false);
    }

    /** 立刻收掉这一格（被翻格接管 / 换章重建时用）：格根地皮恢复、两个临时节点收起。 */
    stop(node: Node): void {
        for (let index = this.actives.length - 1; index >= 0; index -= 1) {
            const active = this.actives[index];
            if (active.node !== node) continue;
            this.settle(active);
            this.actives.splice(index, 1);
        }
    }

    /** 立刻收掉全部在播的格子（换章 / 布局重建前调）。 */
    reset(): void {
        for (const active of this.actives) this.settle(active);
        this.actives.length = 0;
    }

    /** 每帧推进。@returns 是否还有在播的（调用方可据此省掉后续工作）。 */
    step(dt: number): boolean {
        return stepActiveItems(
            this.actives,
            dt,
            () => TERRITORY_HEX_RECOLOR_SECONDS,
            (active, elapsed) => this.apply(active, elapsed),
            (active) => this.settle(active),
        );
    }

    /** 写一帧：委托 `TerritoryHexItem` 藏格根地皮并写两个临时层。 */
    private apply(active: ITerritoryHexRecolorActive, seconds: number): void {
        const frame = territoryHexRecolorFrame(seconds);
        active.item.applyRecolorFrame(frame.outScale, frame.outOpacity, frame.inScale, frame.inOpacity);
    }

    /** 收口：委托 `TerritoryHexItem` 恢复格根地皮并收起临时层。 */
    private settle(active: ITerritoryHexRecolorActive): void {
        active.item.settleRecolor(active.toFrame);
    }
}
