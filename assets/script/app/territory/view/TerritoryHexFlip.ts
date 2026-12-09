import { easing, EffectAsset, Material, Node, Vec2, Vec4, type SpriteFrame } from 'cc';
import { TerritoryHexItem } from './TerritoryHexItem';
import {
    HEX_FLIP_IDLE_FX,
    HEX_SHATTER_ERODE_END,
    HEX_SHATTER_GRID_X,
    HEX_SHATTER_GRID_Y,
    HEX_SHATTER_JITTER,
    HEX_SHATTER_SECONDS,
    hexShatterFx,
    type IZCHexFlipFx,
} from '../../../core/hex/HexFlipPresentation';
import { stepActiveItems } from './TerritoryViewUtil';

/** 翻格时「旧 / 新」两张地皮。 */
export interface ITerritoryHexFlipFrames {
    readonly from?: SpriteFrame | null;
    readonly to?: SpriteFrame | null;
}

interface ITerritoryHexFlipActive {
    readonly node: Node;
    readonly item: TerritoryHexItem;
    readonly basePosition: Readonly<{ x: number; y: number; z: number }>;
    readonly material: Material;
    /** 复用同一个 `Vec2` 写 `flipCenter` —— 每帧新建对象会在 update 里制造垃圾。 */
    readonly center: Vec2;
    /** 材质参数的复用容器（每帧重写；`setProperty` 当场把数值拷进该材质自己的 uniform 缓冲）。 */
    readonly flashParams: Vec4;
    readonly shatterParams: Vec4;
    readonly shardGrid: Vec4;
    /** 格内半尺寸（**世界单位**，由 `TerritoryHexItem` 读取实际 `UITransform` 尺寸 × 世界缩放派生）。 */
    readonly half: Readonly<{ x: number; y: number }>;
    readonly fromFrame: SpriteFrame | null;
    readonly toFrame: SpriteFrame | null;
    /** 碎块朝向 / 延迟的随机种子（每次播放换一个 ⇒ 同一格两次碎裂不会一模一样）。 */
    readonly seed: number;
    elapsed: number;
}

/** 领地地图「翻开随机资源格」的翻格表现：驱动着色器参数与时间轴，节点/子层写入全部委托给 `TerritoryHexItem`。 */
export class TerritoryHexFlip {
    private flipEffect: EffectAsset | null = null;
    private readonly actives: ITerritoryHexFlipActive[] = [];
    /** 碎块朝向 / 延迟的随机源：运行时就是 `Math.random`，用例可注入确定性序列。 */
    private random: () => number = Math.random;

    /** 注入 `shaders/hex-flip` 的 effect；拿不到就整条表现静默关闭（不崩、不空）。 */
    setEffect(effect: EffectAsset | null): void {
        this.flipEffect = effect;
    }

    /** 注入碎块随机源（`null` 还原成 `Math.random`）。**只给用例用**，运行时不用调。 */
    setRandom(random: (() => number) | null): void {
        this.random = random ?? Math.random;
    }

    get effectReady(): boolean {
        return this.flipEffect !== null;
    }

    isPlaying(node: Node): boolean {
        for (const active of this.actives) {
            if (active.node === node) return true;
        }
        return false;
    }

    /** 立刻复位全部在播的格子（换章 / 重渲染前调）。 */
    reset(): void {
        for (const active of this.actives) this.settle(active);
        this.actives.length = 0;
    }

    /** 播一次翻格「原地快碎裂」。 */
    play(
        node: Node,
        itemOverride: TerritoryHexItem | null,
        frames?: ITerritoryHexFlipFrames,
    ): boolean {
        const effect = this.flipEffect;
        if (!effect || this.isPlaying(node)) return false;
        const item = itemOverride ?? node.getComponent(TerritoryHexItem);
        if (!item || !item.prepareReveal()) return false;
        const material = new Material();
        material.initialize({ effectAsset: effect });
        const position = node.position;
        const active: ITerritoryHexFlipActive = {
            node,
            item,
            basePosition: { x: position.x, y: position.y, z: position.z },
            material,
            center: new Vec2(),
            flashParams: new Vec4(0, 0, 0, 0),
            shatterParams: new Vec4(0, 0, 0, 0),
            shardGrid: new Vec4(HEX_SHATTER_GRID_X, HEX_SHATTER_GRID_Y, 0, 0),
            half: item.readWorldHalfSize(),
            fromFrame: frames?.from ?? null,
            toFrame: frames?.to ?? null,
            seed: this.random() * 32,
            elapsed: 0,
        };
        item.setGroundMaterial(material);
        this.actives.push(active);
        // 起手先按静止态写一遍（不能省）：材质是当场 `new` 的，uniform 还是出厂值
        this.apply(active, HEX_FLIP_IDLE_FX);
        return true;
    }

    /** 每帧推进。@returns 是否还有在播的（调用方可据此省掉后续工作）。 */
    step(dt: number): boolean {
        return stepActiveItems(
            this.actives,
            dt,
            () => HEX_SHATTER_SECONDS,
            (active, elapsed) => this.apply(active, this.fxAt(elapsed) ?? HEX_FLIP_IDLE_FX),
            (active) => this.settle(active),
        );
    }

    /** 段内已过秒数 → 表现参数；`null` = 已播完（该复位了）。 */
    private fxAt(elapsed: number): IZCHexFlipFx | null {
        if (elapsed >= HEX_SHATTER_SECONDS) return null;
        return hexShatterFx(elapsed / HEX_SHATTER_SECONDS, easing.cubicInOut);
    }

    private apply(active: ITerritoryHexFlipActive, fx: IZCHexFlipFx): void {
        const { node, item, basePosition } = active;
        item.applyFlipTransform(basePosition.x, basePosition.y, basePosition.z);
        this.applyFace(active);

        // 碎块划分要用格心世界坐标 + 格子半尺寸：`vQuad` 由它们把世界坐标归一化到格内
        Vec2.set(active.center, node.worldPosition.x, node.worldPosition.y);
        const material = active.material;
        material.setProperty('flipCenter', active.center);
        material.setProperty('flipHalfHeight', active.half.y);
        material.setProperty('flipHalfWidth', active.half.x);
        active.flashParams.x = fx.flash ?? 0;
        material.setProperty('flashParams', active.flashParams);
        const shatter = fx.shatter ?? 0;
        active.shatterParams.x = shatter > 0 ? 1 : 0;
        active.shatterParams.y = shatter;
        active.shatterParams.z = active.seed;
        active.shatterParams.w = HEX_SHATTER_JITTER;
        material.setProperty('shatterParams', active.shatterParams);
        material.setProperty('shardGrid', active.shardGrid);
        item.applyRevealVisual(fx.revealScale ?? 0, active.toFrame);
    }

    /** 写「这一帧该显示旧地皮还是新地皮」（唯一写入口）。 */
    private applyFace(active: ITerritoryHexFlipActive): void {
        const { fromFrame, toFrame, item } = active;
        if (!fromFrame || !toFrame) return;
        const swapped = active.elapsed / HEX_SHATTER_SECONDS >= HEX_SHATTER_ERODE_END;
        item.setGroundSpriteFrame(swapped ? toFrame : fromFrame);
    }

    private settle(active: ITerritoryHexFlipActive): void {
        const { item, basePosition } = active;
        try {
            item.settleFlip(basePosition.x, basePosition.y, basePosition.z, active.toFrame, active.material);
        } finally {
            if (active.material && active.material.isValid !== false) active.material.destroy();
        }
    }
}
