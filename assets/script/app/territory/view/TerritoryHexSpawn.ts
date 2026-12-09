import { type Node } from 'cc';
import { TerritoryHexItem } from './TerritoryHexItem';
import {
    TERRITORY_HEX_SPAWN_TIMING,
    territoryHexSpawnFrame,
    type ITerritoryHexSpawnTiming,
} from './TerritoryHexSpawnCurve';
import { stepActiveItems } from './TerritoryViewUtil';

/** 一格正在播的生成动画。`elapsed` 从**负的延迟**起算，跨过 0 才开始长。 */
interface ITerritoryHexSpawnActive {
    readonly node: Node;
    readonly item: TerritoryHexItem;
    /** 这一格用的节奏档位（普通 / 胜利通过）—— 同一批里可能混着，所以按格记。 */
    readonly timing: ITerritoryHexSpawnTiming;
    /** 已用时（秒）：`< 0` = 还在等自己的档期。 */
    elapsed: number;
    /** 最近一帧的不透明度（0~1）—— `opacityOf` 用它回答"现在淡到几成"。 */
    lastOpacity: number;
    /** 同帧通知（可选）：站点那几块视觉节点不在地皮节点下 */
    readonly onFrame: ((opacity: number) => void) | null;
}

/** 新地块生成表现：驱动错峰时间轴与曲线，整格缩放与透明度写入全部委托给 `TerritoryHexItem`。 */
export class TerritoryHexSpawn {
    private readonly actives: ITerritoryHexSpawnActive[] = [];

    /** 是否正在播这一格（调用方用它避免和翻格抢同一格的缩放）。 */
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

    /** 这一批还要播多久（秒）；`0` = 没有在播的。 */
    remainingSeconds(): number {
        let remaining = 0;
        for (const active of this.actives) {
            const left = active.timing.seconds - active.elapsed;
            if (left > remaining) remaining = left;
        }
        return remaining;
    }

    /** 开始播一格。 */
    play(
        node: Node,
        delay = 0,
        onFrame: ((opacity: number) => void) | null = null,
        timing: ITerritoryHexSpawnTiming = TERRITORY_HEX_SPAWN_TIMING,
        itemOverride: TerritoryHexItem | null = null,
    ): boolean {
        if (!node || !node.isValid || this.isPlaying(node)) return false;
        const item = itemOverride ?? node.getComponent(TerritoryHexItem);
        if (!item) return false;
        const active: ITerritoryHexSpawnActive = {
            node,
            item,
            timing: timing?.seconds > 0 ? timing : TERRITORY_HEX_SPAWN_TIMING,
            elapsed: -(Number.isFinite(delay) && delay > 0 ? delay : 0),
            lastOpacity: 0,
            onFrame,
        };
        this.actives.push(active);
        // 起手必须先写一遍「全透明 + 最小」：节点刚被 `paintHexes` 置 `active = true`
        this.apply(active, 0);
        return true;
    }

    /** 这一格当前的生成进度（不透明度 `0~1`）；`null` = 它没在播。 */
    opacityOf(node: Node): number | null {
        for (const active of this.actives) {
            if (active.node === node) return active.lastOpacity;
        }
        return null;
    }

    /** 立刻收掉这一格（被翻格接管 / 换章重建时用）：缩放置 1、透明度置满。 */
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
            (active) => active.timing.seconds,
            (active, elapsed) => this.apply(active, elapsed),
            (active) => this.settle(active),
        );
    }

    /** 写一帧：委托 `TerritoryHexItem` 写整格缩放与透明度。 */
    private apply(active: ITerritoryHexSpawnActive, seconds: number): void {
        const frame = territoryHexSpawnFrame(seconds, active.timing);
        active.lastOpacity = frame.opacity;
        active.item.applySpawnVisual(frame.scale, frame.opacity);
        active.onFrame?.(frame.opacity);
    }

    /** 收口：委托 `TerritoryHexItem` 还原缩放与透明度。 */
    private settle(active: ITerritoryHexSpawnActive): void {
        active.lastOpacity = 1;
        active.item.resetSpawnVisual();
        active.onFrame?.(1);
    }
}
