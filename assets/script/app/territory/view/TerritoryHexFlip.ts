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

export interface ITerritoryHexFlipFrames {
    readonly from?: SpriteFrame | null;
    readonly to?: SpriteFrame | null;
}

interface ITerritoryHexFlipActive {
    readonly node: Node;
    readonly item: TerritoryHexItem;
    readonly basePosition: Readonly<{ x: number; y: number; z: number }>;
    readonly material: Material;
    readonly center: Vec2;
    readonly flashParams: Vec4;
    readonly shatterParams: Vec4;
    readonly shardGrid: Vec4;
    readonly half: Readonly<{ x: number; y: number }>;
    readonly fromFrame: SpriteFrame | null;
    readonly toFrame: SpriteFrame | null;
    readonly seed: number;
    elapsed: number;
}

export class TerritoryHexFlip {
    private flipEffect: EffectAsset | null = null;
    private readonly actives: ITerritoryHexFlipActive[] = [];
    private random: () => number = Math.random;

    setEffect(effect: EffectAsset | null): void {
        this.flipEffect = effect;
    }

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

    reset(): void {
        for (const active of this.actives) this.settle(active);
        this.actives.length = 0;
    }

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
        this.apply(active, HEX_FLIP_IDLE_FX);
        return true;
    }

    step(dt: number): boolean {
        return stepActiveItems(
            this.actives,
            dt,
            () => HEX_SHATTER_SECONDS,
            (active, elapsed) => this.apply(active, this.fxAt(elapsed) ?? HEX_FLIP_IDLE_FX),
            (active) => this.settle(active),
        );
    }

    private fxAt(elapsed: number): IZCHexFlipFx | null {
        if (elapsed >= HEX_SHATTER_SECONDS) return null;
        return hexShatterFx(elapsed / HEX_SHATTER_SECONDS, easing.cubicInOut);
    }

    private apply(active: ITerritoryHexFlipActive, fx: IZCHexFlipFx): void {
        const { node, item, basePosition } = active;
        item.applyFlipTransform(basePosition.x, basePosition.y, basePosition.z);
        this.applyFace(active);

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
