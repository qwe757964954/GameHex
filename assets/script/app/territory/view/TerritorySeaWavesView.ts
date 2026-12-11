/**
 * 领地海面的**两层波光**（静止底图之上的流动光带）。
 *
 * 对应《卡通海面背景 · 技术实现文档》§2 的 ②③ 层：两张四边无缝的透明 tile 各自匀速漂移，
 * 加法叠在底图上 —— A 层大波浪光带横向快、纵向几乎不动；B 层细碎波光反向慢速，两层错速成视差。
 * 参数（尺寸 / 速度 / 不透明度）全在 `model/TerritorySeaWaves`，这里只负责「搭节点、建材质、每帧推一格」。
 *
 * 挂在哪
 *
 * 两层是 **`MapBackground` 的子节点**，不挂 `MapLayer`：
 * · `MapBackground` 的 `pos` 恒为 `(0,0)`（`applyContentShift` 明确跳过它），而 `MapLayer` 的
 *   其它孩子每帧会被整体上移留白偏移 —— 挂 MapLayer 就得再给这两层开一个例外；
 * · 子节点的渲染序天然排在父的 Sprite **之后** ⇒ 波光一定叠在底图上、又一定在 `GridLayer`
 *   的地块**之前**（`MapBackground` 是 `MapLayer` 首个子节点），不用动 prefab 的子序；
 * · 底图尺寸由 `syncBackground` 按内容层 cover 现算，跟着它走就永远不会出现「波光比底图小一圈」。
 *
 * 为什么不用 `Sprite.Type.TILED`
 *
 * TILED 是**几何**平铺：一张 512² 的 tile 铺满 3000² 的底图会被拆成上百个四边形，每帧
 * 改偏移要重建顶点。这里用 SIMPLE + 片元里乘 UV（`shaders/sea-wave-tile`），永远只有 4 个顶点。
 */
import { Material, Node, Sprite, UITransform, Vec4, type EffectAsset, type SpriteFrame } from 'cc';
import {
    TERRITORY_SEA_WAVE_LAYERS,
    territorySeaWaveOffset,
    territorySeaWaveOpacityRange,
    territorySeaWaveTiling,
    type ITerritorySeaWaveLayer,
} from '../model/TerritorySeaWaves';
import { sanitizeDelta } from './TerritoryViewUtil';

/** 波光层需要的美术：两张 tile + 一份 UV 滚动 effect（任一缺失 ⇒ 该层不显示）。 */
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
    /** 平铺倍数（uniform `waveTiling`），每层一份、原地改。 */
    readonly tiling: Vec4;
    /** 偏移 + 不透明度区间（uniform `waveScroll`：xy 偏移、z 下限、w 上限），每层一份、原地改。 */
    readonly scroll: Vec4;
    material: Material | null;
    frame: SpriteFrame | null;
    /** 建材质时用的 effect：换了 effect 就得重建（旧材质的 uniform 布局可能不同）。 */
    effect: EffectAsset | null;
}

export class TerritorySeaWavesView {
    private host: Node | null = null;
    private readonly layers: SeaWaveLayerRuntime[] = [];
    /** 累计秒数：只在 `step` 里推进，`reset` 归零（换章重进不继承上一章漂到哪儿了）。 */
    private elapsed = 0;
    /** 当前底图尺寸（`sync` 写入）。 */
    private sizeWidth = 0;
    private sizeHeight = 0;

    /** 有没有任何一层真的在显示（没有就不必每帧写 uniform）。 */
    get hasVisuals(): boolean {
        for (const layer of this.layers) {
            if (layer.node.isValid && layer.node.active) return true;
        }
        return false;
    }

    /**
     * 在宿主（`MapBackground`）下建两层 Sprite（幂等，宿主变了才重建）。
     *
     * 节点建成即 `active = false`：美术 / effect 还没喂进来之前不能露出未着色的 tile
     * （那是一整块硬邦邦的重复花纹，比没有波光难看得多）。`applyArt` 负责点亮。
     */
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
            // 尺寸永远由 `sync` 按底图 cover 尺寸写，不按图片原始尺寸。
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
        // 建好就把手上已有的尺寸补一遍：`syncBackground` 通常先于这里跑过一次。
        this.applySize();
    }

    /**
     * 换美术（章节加载器 / 页面注入）。
     *
     * 缺帧或缺 effect ⇒ 该层藏起来（**不**退回"裸 tile"）：波光是加法叠加的装饰，
     * 少一层只是海面安静一点，绝不能因此画出错误的东西。
     */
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
                // 新材质是默认值（tiling 1×1、偏移 0、不透明度 0）⇒ 立刻把当前口径整个写进去，
                // 否则第一帧会闪一下「整张 tile 铺满、还几乎透明」。
                this.pushUniforms(layer);
            }
            layer.node.active = frame !== null;
        }
    }

    /**
     * 底图换尺寸（`syncBackground` 每帧调；值没变就直接返回，不重复写）。
     *
     * 两层都铺成**与底图同尺寸**：波光比底图小就会在滚到边缘时露一圈「没有波光的海」。
     */
    sync(width: number, height: number): void {
        const w = Number.isFinite(width) && width > 0 ? width : 0;
        const h = Number.isFinite(height) && height > 0 ? height : 0;
        if (w === this.sizeWidth && h === this.sizeHeight) return;
        this.sizeWidth = w;
        this.sizeHeight = h;
        this.applySize();
    }

    /** 每帧推进漂移（`dt` 脏值按 0 处理；没有一层在显示时连累加都不做）。 */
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

    /** 换章 / 重进：漂移位置归零（底图换了，波光漂到哪儿没有继承意义）。 */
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

    /** 整个表现层拆掉（页面销毁）。 */
    dispose(): void {
        for (const layer of this.layers) {
            if (layer.sprite?.isValid) layer.sprite.customMaterial = null;
            if (layer.node?.isValid) layer.node.destroy();
        }
        this.layers.length = 0;
        this.host = null;
        this.elapsed = 0;
    }

    /** 把当前尺寸写到两层节点与 `waveTiling`（尺寸非法时什么也不做，保留上一组值）。 */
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

    /** 材质刚建好时**无条件**写一遍两个 uniform（默认值不是我们要的，delta 判等会漏掉）。 */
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
