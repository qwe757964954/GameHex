import { Material, Node, Sprite, UITransform, Vec4, type EffectAsset, type SpriteFrame } from 'cc';
import {
    TERRITORY_SEA_WAVE_LAYERS,
    territorySeaWaveOffset,
    territorySeaWaveOpacityRange,
    territorySeaWaveTiling,
    type ITerritorySeaWaveLayer,
} from '../model/TerritorySeaWaves';
import { sanitizeDelta } from './TerritoryViewUtil';

export interface ITerritorySeaWaveArt {
    readonly waveA: SpriteFrame | null;
    readonly waveB: SpriteFrame | null;
    readonly effect: EffectAsset | null;
}

interface SeaWaveLayerRuntime {
    readonly spec: ITerritorySeaWaveLayer;
    readonly node: Node;
    readonly sprite: Sprite;
    readonly transform: UITransform;
    readonly tiling: Vec4;
    readonly scroll: Vec4;
    material: Material | null;
    frame: SpriteFrame | null;
    effect: EffectAsset | null;
}

export class TerritorySeaWavesView {
    private host: Node | null = null;
    private readonly layers: SeaWaveLayerRuntime[] = [];
    private elapsed = 0;
    private sizeWidth = 0;
    private sizeHeight = 0;

    get hasVisuals(): boolean {
        for (const layer of this.layers) {
            if (layer.node.isValid && layer.node.active) return true;
        }
        return false;
    }

    attach(host: Node): void {
        if (!host?.isValid) return;
        if (this.host === host && this.layers.length === TERRITORY_SEA_WAVE_LAYERS.length) return;
        this.dispose();
        this.host = host;
        for (const spec of TERRITORY_SEA_WAVE_LAYERS) {
            const opacity = territorySeaWaveOpacityRange(spec);
            const node = new Node(spec.nodeName);
            node.layer = host.layer;
            host.addChild(node);
            const transform = node.addComponent(UITransform);
            transform.setContentSize(1, 1);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.trim = false;
            node.active = false;
            this.layers.push({
                spec,
                node,
                sprite,
                transform,
                tiling: new Vec4(1, 1, 0, 0),
                scroll: new Vec4(0, 0, opacity.min, opacity.max),
                material: null,
                frame: null,
                effect: null,
            });
        }
        this.applySize();
    }

    applyArt(art: ITerritorySeaWaveArt | null | undefined): void {
        for (const layer of this.layers) {
            if (!layer.node.isValid) continue;
            const frame = art ? (layer.spec.artKey === 'waveA' ? art.waveA : art.waveB) : null;
            const effect = art?.effect ?? null;
            if (layer.frame !== frame) {
                layer.frame = frame;
                layer.sprite.spriteFrame = frame;
            }
            if (!effect) {
                layer.material = null;
                layer.effect = null;
                layer.sprite.customMaterial = null;
                layer.node.active = false;
                continue;
            }
            if (!layer.material || layer.effect !== effect) {
                const material = new Material();
                material.initialize({ effectAsset: effect });
                layer.material = material;
                layer.effect = effect;
                layer.sprite.customMaterial = material;
                this.pushUniforms(layer);
            }
            layer.node.active = frame !== null;
        }
    }

    sync(width: number, height: number): void {
        const w = Number.isFinite(width) && width > 0 ? width : 0;
        const h = Number.isFinite(height) && height > 0 ? height : 0;
        if (w === this.sizeWidth && h === this.sizeHeight) return;
        this.sizeWidth = w;
        this.sizeHeight = h;
        this.applySize();
    }

    step(dt: number): void {
        if (!this.hasVisuals) return;
        this.elapsed += sanitizeDelta(dt);
        for (const layer of this.layers) {
            if (!layer.node.isValid || !layer.node.active) continue;
            const offset = territorySeaWaveOffset(this.elapsed, layer.spec);
            if (layer.scroll.x === offset.x && layer.scroll.y === offset.y) continue;
            const opacity = territorySeaWaveOpacityRange(layer.spec);
            layer.scroll.set(offset.x, offset.y, opacity.min, opacity.max);
            layer.material?.setProperty('waveScroll', layer.scroll);
        }
    }

    reset(): void {
        this.elapsed = 0;
        for (const layer of this.layers) {
            if (!layer.node.isValid) continue;
            if (layer.scroll.x === 0 && layer.scroll.y === 0) continue;
            const opacity = territorySeaWaveOpacityRange(layer.spec);
            layer.scroll.set(0, 0, opacity.min, opacity.max);
            layer.material?.setProperty('waveScroll', layer.scroll);
        }
    }

    dispose(): void {
        for (const layer of this.layers) {
            if (layer.sprite?.isValid) layer.sprite.customMaterial = null;
            if (layer.node?.isValid) layer.node.destroy();
        }
        this.layers.length = 0;
        this.host = null;
        this.elapsed = 0;
    }

    private applySize(): void {
        const width = this.sizeWidth;
        const height = this.sizeHeight;
        if (!(width > 0) || !(height > 0)) return;
        for (const layer of this.layers) {
            if (!layer.node.isValid) continue;
            const size = layer.transform.contentSize;
            if (size.width !== width || size.height !== height) {
                layer.transform.setContentSize(width, height);
            }
            const tilingX = territorySeaWaveTiling(width, layer.spec);
            const tilingY = territorySeaWaveTiling(height, layer.spec);
            if (layer.tiling.x === tilingX && layer.tiling.y === tilingY) continue;
            layer.tiling.set(tilingX, tilingY, 0, 0);
            layer.material?.setProperty('waveTiling', layer.tiling);
        }
    }

    private pushUniforms(layer: SeaWaveLayerRuntime): void {
        layer.tiling.set(
            territorySeaWaveTiling(this.sizeWidth, layer.spec),
            territorySeaWaveTiling(this.sizeHeight, layer.spec),
            0,
            0,
        );
        const opacity = territorySeaWaveOpacityRange(layer.spec);
        layer.scroll.set(0, 0, opacity.min, opacity.max);
        layer.material?.setProperty('waveTiling', layer.tiling);
        layer.material?.setProperty('waveScroll', layer.scroll);
    }
}
