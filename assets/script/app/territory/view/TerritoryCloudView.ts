/**
 * 章节地图的未解锁云海（**单 Sprite 云体 + 单 Sprite 投影 + 炸开环**）。
 *
 * 与旧实现的区别（2026-12-15 重构）：
 *
 * | | 旧 | 现在 |
 * |---|---|---|
 * | 形状 | 几百朵云块平铺 + 贴边云 + 缺瓣变体 | 一张迷雾场纹理，Shader 用双层噪点雕边缘 |
 * | 遮挡 | `Mask`(stencil) + 逐格 `Graphics` 反向擦 | 不用遮罩：已解锁格在场里就是 0 |
 * | 待机 | CPU 逐朵算位移 / 缩放 | Shader 里 `cc_time` 驱动噪点漂移，0 CPU |
 * | 解锁 | 整片重铺（实测 21~45ms） | 场里单格 `1 → 0` 插值 0.42s，<0.6ms |
 * | DrawCall | 云体 + 影子各几百个节点（各自合批） | 云体 1 + 投影 1 |
 *
 * 节点结构（`bind` 幂等创建，prefab 里有就用、没有就补）：
 *
 * ```
 * MapLayer
 * ├── GridLayer
 * ├── TerritoryCloudShadow   ← 单张 Sprite（cloud-shadow），压在海陆上、建筑下
 * ├── StationIconLayer
 * ├── TerritoryCloudRoot
 * │   ├── CloudSeaBody       ← 单张 Sprite（cloud-body）
 * │   ├── CloudBurstLayer    ← 只放解锁时的炸开环（保留原演出）
 * │   └── CloudPool
 * ```
 *
 * 🔴 迷雾场纹理必须 `packable = false`：打进动态合图后 UV 会被重排，整片云跟着错位。
 * 🔴 投影节点必须排在 `StationIconLayer` **之前**：压在建筑上会读成「云在楼顶上」。
 */
import {
    Color,
    Material,
    Node,
    Sprite,
    SpriteFrame,
    Texture2D,
    UITransform,
    Vec4,
    isValid,
    type EffectAsset,
} from 'cc';
import { HEX_GRID_CONTENT_LIFT } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_CLOUD_MASK_SIZE,
    TerritoryCloudFogField,
    territoryCloudNoisePixels,
    type ITerritoryCloudFogCell,
    type ITerritoryCloudIcon,
} from '../model/TerritoryCloudFogField';
import {
    TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y,
    TERRITORY_CLOUD_DOLLY_FADE_SECONDS,
    TERRITORY_CLOUD_FILL_FADE_SECONDS,
    TERRITORY_CLOUD_SCALE,
    TerritoryCloudClearAction,
    territoryCloudClearAction,
    territoryCloudDissolveFrame,
    territoryCloudDollyFadeDue,
    territoryCloudDollyTotalSeconds,
    territoryCloudDollyZoom,
    type ITerritoryCloudCell,
    type ITerritoryCloudDissolveFrame,
    type ITerritoryCloudPoint,
} from './TerritoryCloud';
import { TerritoryCloudItemView } from './TerritoryCloudItemView';

/** 云层静态根（prefab 的 `MapLayer/TerritoryCloudRoot`）。 */
export const TERRITORY_CLOUD_ROOT_NODE = 'TerritoryCloudRoot';
/** 旧云洞层节点名：新方案不再使用，`bind` 会把它关掉（prefab 里可能还留着）。 */
export const TERRITORY_CLOUD_POCKET_NODE = 'TerritoryCloudPocket';

/** 云体节点名（`TerritoryCloudRoot` 下）。 */
const TERRITORY_CLOUD_BODY_NODE = 'CloudSeaBody';
/** 投影节点名（`MapLayer` 下、`StationIconLayer` 之前）。 */
const TERRITORY_CLOUD_SHADOW_NODE = 'TerritoryCloudShadow';
/** 炸开环层（保留）。 */
const TERRITORY_CLOUD_BURST_NODE = 'CloudBurstLayer';
const TERRITORY_CLOUD_BURST_SHADOW_NODE = 'CloudBurstShadow';
/** 演员池：只服务炸开环 ⇒ 32 足够（同屏最多几格一起解锁）。 */
const TERRITORY_CLOUD_POOL_NODE = 'CloudPool';
const TERRITORY_CLOUD_POOL_MAX = 32;

/** 旧结构里这些节点现在完全没用，`bind` 时直接拆掉（prefab 还没清也能跑）。 */
const LEGACY_NODES = ['CloudKeepOut', 'CloudFillLayer', 'CloudDissolveLayer'] as const;

/** 噪点贴图边长（程序生成，`REPEAT` 环绕）。256 才够刻出花瓣状云团的折痕，显存 256KB。 */
const CLOUD_NOISE_SIZE = 256;

/**
 * 云体 / 投影的初始参数（对应 effect 里 `shapeParams` / `styleParams` / `motionParams` 的注释）。
 *
 * `motionParams` 的 x 是运行时间，每帧由 {@link TerritoryCloudView.step} 写入（见 `animTime`）；
 * 其余分量是美术手感：y=同向微风速度、z=呼吸摆幅(px)、w=呼吸波频率。
 */

const CLOUD_SHAPE_PARAMS = [360, 0.46, 0.014, 0.72] as const;
const CLOUD_STYLE_PARAMS = [13, 0.014, 18, 44] as const;
const CLOUD_MOTION_DEFAULTS = [0, 0.034, 6, 1.12] as const;

/** 注入的一套云美术。 */
export interface ITerritoryCloudFrames {
    /** 消散（炸开环）云体帧：`cloud_dissolve_body_0…1`。 */
    readonly dissolveBody?: readonly SpriteFrame[];
    /** 消散影子帧，与 {@link dissolveBody} **同下标**。 */
    readonly dissolveShadow?: readonly SpriteFrame[];
    /** 云海 effect（`shaders/territory-cloud-sea`）；`null`/缺省 ⇒ 整条云海表现关闭。 */
    readonly effect?: EffectAsset | null;
}

/** 一个正在播的炸开环（一次解锁 = 一条轨道）。 */
interface IBurstTrack {
    readonly burst: TerritoryCloudItemView;
    readonly burstShadow: TerritoryCloudItemView | null;
    readonly baseX: number;
    /** 地块中心 y（= 布局点 + 格面中心抬升），环的圆心。 */
    readonly centerY: number;
    elapsed: number;
}

export class TerritoryCloudView {
    /** 云层静态根（prefab 里的 `TerritoryCloudRoot`；`null` = 还没 `bind`）。 */
    private root: Node | null = null;
    /** 云体节点（`root/CloudSeaBody`）。 */
    private bodyNode: Node | null = null;
    private bodySprite: Sprite | null = null;
    private bodyTransform: UITransform | null = null;
    /** 投影节点（`MapLayer/TerritoryCloudShadow`）。 */
    private shadowNode: Node | null = null;
    private shadowSprite: Sprite | null = null;
    private shadowTransform: UITransform | null = null;
    /** 炸开环层与它的影子分组（第 0 个孩子 ⇒ 影子恒在环之下）。 */
    private burstLayer: Node | null = null;
    private burstShadowGroup: Node | null = null;
    /** 演员池（炸开环专用）。 */
    private poolRoot: Node | null = null;

    /** 云海 effect 与两份材质（云体 / 投影）。 */
    private effectAsset: EffectAsset | null = null;
    private bodyMaterial: Material | null = null;
    private shadowMaterial: Material | null = null;
    /** 迷雾场纹理（每帧只在脏时 `uploadData` 一次 64/256KB）。 */
    private fogTex: Texture2D | null = null;
    private fogFrame: SpriteFrame | null = null;
    /** 程序噪点（或美术给的无缝噪点）。 */
    private noiseTex: Texture2D | null = null;
    /** 噪点贴图是不是本类 `new` 出来的 —— 只有它归本类销毁（外部 AssetService 的不许碰）。 */
    private ownsNoiseTex = false;

    /** 迷雾场真源。 */
    private readonly field = new TerritoryCloudFogField(TERRITORY_CLOUD_MASK_SIZE);
    /** uniform 复用容器（每帧 `new Vec4` 会造垃圾）。 */
    private readonly mapParams = new Vec4(1024, 1600, 0, 1);
    /**
     * 云海动画参数：x=运行时间(秒) y=漂移速率 z=呼吸摆幅 w=波速。
     * x 每帧由 {@link step} 累加（取模 3600 防长时间运行后浮点精度衰减）；
     * 传 0 时 Shader 的 `getCloudTime()` 会自动回退到 `cc_time.x`（编辑器预览也不会僵住）。
     */
    private readonly motionParamsScratch = new Vec4(...CLOUD_MOTION_DEFAULTS);
    /** 已运行的动画秒数（只累加，`reset` 归零）。 */
    private animTime = 0;
    private readonly tint = new Color(255, 255, 255, 255);

    /** 整张格网的格心（`renderMap` 注入 `layout.points`）。 */
    private keepOutPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null = null;
    /** 有内容的格（`sync` 每帧注入）。 */
    private cells: readonly ITerritoryCloudCell[] = [];
    /** 「这一格已激活」的探针（不给就退回 `revealed` 口径）。 */
    private activatedProbe: ((cellId: number) => boolean) | null = null;

    /** 炸开环序列帧。 */
    private dissolveFrames: readonly SpriteFrame[] = [];
    private dissolveShadowFrames: readonly SpriteFrame[] = [];

    private readonly bursts = new Map<number, IBurstTrack>();
    private readonly itemPool: TerritoryCloudItemView[] = [];

    /** 「本章已通关 ⇒ 不管还有没有没激活的格，整片雾都要散」。 */
    private dismissForced = false;
    /** 云海已经收工（`active = false`，连绘制都省掉）。 */
    private fillDismissed = false;
    /** 通关散雾的已用时（秒）；`< 0` = 没在散。 */
    private fillFadeElapsed = -1;
    private fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
    /** 「全解锁 ⇒ 镜头拉远看雾散」的已用时（秒）；`< 0` = 没在演。 */
    private dollyElapsed = -1;
    /** 「整张图刚好入画」的倍率（≤ 1，只缩不放）。 */
    private dollyFitScale = 1;

    // ── 对外状态 ──

    /** 云体节点（用例 / 调试用）。 */
    get bodyLayerNode(): Node | null {
        return this.bodyNode?.isValid ? this.bodyNode : null;
    }

    /** 投影节点（用例 / 调试用）。 */
    get shadowLayerNode(): Node | null {
        return this.shadowNode?.isValid ? this.shadowNode : null;
    }

    /** 云海是否在画（收工或没有美术时为 `false`）。 */
    get fillVisible(): boolean {
        return this.bodyNode?.isValid === true && this.bodyNode.active;
    }

    /** 当前迷雾场（只读用途：用例断言密度）。 */
    get fogField(): TerritoryCloudFogField {
        return this.field;
    }

    /** 正在播的炸开环数（调试 / 用例用）。 */
    get burstCount(): number {
        return this.bursts.size;
    }

    /** 「全解锁镜头散场」是否在演 —— 地图视图据此起 / 停镜头基准与输入锁。 */
    get dollyActive(): boolean {
        return this.dollyElapsed >= 0;
    }

    /** 镜头「拉远程度」：0 = 初始高度、1 = 整张图入画。 */
    get dollyZoom(): number {
        return this.dollyElapsed >= 0 ? territoryCloudDollyZoom(this.dollyElapsed) : 0;
    }

    /** 本次散场用的「整张图入画」倍率（≤ 1）；`1` = 没有余量、不演镜头。 */
    get dollyScale(): number {
        return this.dollyFitScale;
    }

    /** 整章云散是否还在演（镜头拉远 + 云海淡出）。 */
    get dismissing(): boolean {
        if (this.dollyElapsed >= 0) return true;
        return this.fillFadeElapsed >= 0 && !this.fillDismissed;
    }

    // ── 绑定与美术 ──

    /**
     * 绑定节点（幂等）：`prefab` 里有 `CloudSeaBody` / `TerritoryCloudShadow` 就用，
     * 没有就按同一结构补；旧结构那几层（挡云遮罩 / 铺满层 / 消散层）直接拆掉。
     */
    bind(root: Node, pocket: Node | null = null): void {
        if (!root?.isValid) return;
        if (this.root === root && this.bodyNode?.isValid) return;
        this.root = root;
        const mapLayer = root.parent;
        this.retireLegacyNodes(root);
        // 页面顶层的云洞层（压 UI 那层）已无内容：prefab 里还留着就关掉。
        if (pocket?.isValid) pocket.active = false;

        this.bodyNode = this.ensureSpriteNode(TERRITORY_CLOUD_BODY_NODE, root, root.children.length);
        this.bodySprite = this.bodyNode.getComponent(Sprite) ?? this.bodyNode.addComponent(Sprite);
        this.bodyTransform = this.bodyNode.getComponent(UITransform) ?? this.bodyNode.addComponent(UITransform);

        if (mapLayer?.isValid) {
            const stationLayer = mapLayer.getChildByName('StationIconLayer');
            const insertIndex = stationLayer ? stationLayer.getSiblingIndex() : root.getSiblingIndex();
            this.shadowNode = this.ensureSpriteNode(TERRITORY_CLOUD_SHADOW_NODE, mapLayer, insertIndex);
            this.shadowSprite = this.shadowNode.getComponent(Sprite) ?? this.shadowNode.addComponent(Sprite);
            this.shadowTransform = this.shadowNode.getComponent(UITransform)
                ?? this.shadowNode.addComponent(UITransform);
        }

        this.burstLayer = this.ensureNode(TERRITORY_CLOUD_BURST_NODE, root, root.children.length);
        this.burstShadowGroup = this.ensureNode(
            TERRITORY_CLOUD_BURST_SHADOW_NODE, this.burstLayer, 0);
        this.poolRoot = this.ensureNode(TERRITORY_CLOUD_POOL_NODE, root, root.children.length);
        if (this.poolRoot) this.poolRoot.active = false;

        this.ensureGpuResources();
        this.applyMaterials();
        this.syncQuadBounds();
    }

    /** 运行时兜底：prefab 被外部还原成旧版（没有 `TerritoryCloudRoot`）时按新结构补一棵。 */
    createFallbackLayer(
        mapLayer: Node,
        page: Node | null,
        pocket: Node | null,
    ): { root: Node; pocket: Node | null } {
        const root = this.ensureNode(TERRITORY_CLOUD_ROOT_NODE, mapLayer, mapLayer.children.length);
        this.ensureNode(TERRITORY_CLOUD_BODY_NODE, root, 0);
        const burst = this.ensureNode(TERRITORY_CLOUD_BURST_NODE, root, 1);
        this.ensureNode(TERRITORY_CLOUD_BURST_SHADOW_NODE, burst, 0);
        const pool = this.ensureNode(TERRITORY_CLOUD_POOL_NODE, root, 2);
        pool.active = false;
        // 与 prefab 同层序：压在建筑层之上、价格层之下。
        const icons = mapLayer.getChildByName('StationIconLayer');
        if (icons) root.setSiblingIndex(icons.getSiblingIndex() + 1);
        return { root, pocket: page?.isValid ? pocket : null };
    }

    /** 注入云海 effect（页面在资源就绪后调一次）；顺带可替换噪点贴图。 */
    setCloudEffect(effect: EffectAsset | null, noiseTexture?: Texture2D | null): void {
        if (!effect) {
            this.effectAsset = null;
            this.detachSpriteSafely(this.bodySprite);
            this.detachSpriteSafely(this.shadowSprite);
            this.setCloudVisible(false);
            return;
        }
        if (this.effectAsset === effect && this.bodyMaterial) {
            // 同一份 effect 且材质还在：只可能换了噪点贴图，别重建材质。
            if (noiseTexture) this.adoptNoiseTexture(noiseTexture);
            return;
        }
        this.effectAsset = effect;
        if (noiseTexture) this.adoptNoiseTexture(noiseTexture);
        // 旧材质先解绑再销毁（活着的 Sprite 不能指向已销毁的材质）。
        this.detachSpriteSafely(this.bodySprite);
        this.detachSpriteSafely(this.shadowSprite);
        if (isValid(this.bodyMaterial, true)) this.bodyMaterial?.destroy();
        if (isValid(this.shadowMaterial, true)) this.shadowMaterial?.destroy();
        this.bodyMaterial = null;
        this.shadowMaterial = null;
        this.ensureGpuResources();
        this.applyMaterials();
        this.syncQuadBounds();
    }

    /** 注入炸开环的序列帧（其余字段保留兼容）。 */
    setFrames(frames: ITerritoryCloudFrames | null | undefined): void {
        this.dissolveFrames = frameList(frames?.dissolveBody);
        this.dissolveShadowFrames = frameList(frames?.dissolveShadow);
        if (frames?.effect) this.setCloudEffect(frames.effect);
    }

    /** 注入整张格网的格心（`renderMap` 每帧都会调，同一份引用直接早退）。 */
    setKeepOutPoints(points: ReadonlyMap<number, ITerritoryCloudPoint> | null): void {
        if (this.keepOutPoints === points) return;
        this.keepOutPoints = points;
    }

    /**
   * 兼容旧调用方：页面顶层还留着 `TerritoryCloudPocket` 节点（压在 UI 之上、吃不到内容层偏移），
   * 这里保留空实现让调用方不必分支；云海主体已经跟着 MapLayer 一起被 `applyContentShift` 平移。
   */
  setContentShiftY(_shift: number): void {
    // 空实现。
  }

  /** 注入「整张图刚好入画」的倍率（页面按视口与包围盒算好，`territoryCloudDollyFitScale`）。 */
    setDollyFitScale(scale: number): void {
        if (this.dollyElapsed >= 0) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : 1;
        this.dollyFitScale = Math.min(1, value);
    }

    /** 本章通关状态。按每帧重算结果写入，不能只执行一次动作。 */
    setChapterCleared(cleared: boolean, animate: boolean): void {
        if (!cleared) {
            this.dismissForced = false;
            return;
        }
        this.dismissForced = true;
        const action = territoryCloudClearAction(
            cleared,
            animate,
            this.fillDismissed || this.fillFadeElapsed >= 0 || this.dollyElapsed >= 0,
        );
        if (action === TerritoryCloudClearAction.Animate) this.startDismiss();
        else if (action === TerritoryCloudClearAction.Instant) this.dismissNow();
    }

    // ── 同步与推进 ──

    /**
     * 按「这一帧露出哪些格」同步迷雾场。幂等，可每帧调。
     *
     * @param cells 有内容的格（`territoryCloudCells`）
     * @param revealed 已解锁集合
     * @param icons 建筑图标相对格心的可见框
     * @param isActivated 「这一格已激活」探针
     * @param isInitialCellSync 首帧快照（不补播炸开环）
     * @param previewCells 预告披露的格（整格挖空）
     */
    sync(
        cells: readonly ITerritoryCloudCell[],
        revealed: ReadonlySet<number>,
        icons?: ReadonlyMap<number, ITerritoryCloudIcon>,
        isActivated?: (cellId: number) => boolean,
        isInitialCellSync = false,
        previewCells: ReadonlySet<number> | null | undefined = null,
    ): void {
        if (!this.bodyNode?.isValid) return;
        this.cells = cells;
        this.activatedProbe = isActivated ?? null;

        // 全图打完 / 本章通关 ⇒ 整片云收工；回退（撤销解锁）⇒ 雾要回来。
        if (this.dismissForced || this.isMapCleared(revealed)) {
            if (!this.fillDismissed && this.fillFadeElapsed < 0 && this.dollyElapsed < 0) {
                this.startDismiss();
            }
        } else if (this.fillDismissed || this.fillFadeElapsed >= 0 || this.dollyElapsed >= 0) {
            this.fillFadeElapsed = -1;
            this.fillDismissed = false;
            this.dollyElapsed = -1;
            this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
            this.dismissForced = false;
            this.writeMapParams(0, 1);
            this.applyCloudVisible();
        }

        const newlyUnlocked = this.field.sync(
            cells as readonly ITerritoryCloudFogCell[],
            revealed,
            previewCells,
            this.keepOutPoints,
            isInitialCellSync,
            icons,
        );
        if (this.field.consumeBoundsDirty()) this.syncQuadBounds();
        // 第一帧 sync 之前 `applyMaterials` 看到的是"没有格" ⇒ 两张 Sprite 还是关着的。
        this.applyCloudVisible();
        if (isInitialCellSync) return;
        for (const cell of newlyUnlocked) this.spawnBurst(cell);
    }

    /** 每帧推进：云海动画时钟 + 迷雾场上传 + 镜头散场 + 炸开环。 */
    step(dt: number): void {
        if (!this.bodyNode?.isValid) return;
        const delta = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.stepCloudMotion(delta);
        // 迷雾场只在脏时重烘：解锁过渡的那 0.42s 每帧一次，静止时 0 开销。
        if (!this.fillDismissed && this.field.step(delta)) {
            this.fogTex?.uploadData(this.field.rgba);
        }
        this.stepDolly(delta);
        this.stepFillFade(delta);
        this.stepBursts(delta);
    }

    /**
     * 推进云海动画时钟并下发 `motionParams`（呼吸摆动 + 双层漂移都在 Shader 里算）。
     *
     * 取模 3600 秒：跑几小时后 `x` 仍然只有几千，`sin(x)` 的精度不会肉眼可见地抖。
     * 云海收工后不再推进（省两次 uniform 写入）。
     */
    private stepCloudMotion(delta: number): void {
        if (this.fillDismissed || delta <= 0) return;
        this.animTime = (this.animTime + delta) % 3600;
        const motion = this.motionParamsScratch;
        if (motion.x === this.animTime) return;
        motion.x = this.animTime;
        this.bodyMaterial?.setProperty('motionParams', motion);
        this.shadowMaterial?.setProperty('motionParams', motion);
    }

    /** 整体复位（换章 / 页面收起）：场清空、环回池、云海重新点亮。 */
    reset(): void {
        for (const track of this.bursts.values()) this.releaseTrack(track);
        this.bursts.clear();
        this.cells = [];
        this.dismissForced = false;
        this.fillDismissed = false;
        this.fillFadeElapsed = -1;
        this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.dollyElapsed = -1;
        // 时钟归零：换章后呼吸波从头平稳起手，不会跳到上一章累积的相位。
        this.animTime = 0;
        this.motionParamsScratch.x = 0;
        this.field.reset();
        this.fogTex?.uploadData(this.field.rgba);
        this.writeMapParams(0, 1);
        this.applyCloudVisible();
    }

    /**
     * 页面 / 场景销毁时释放自建 GPU 资源。
     *
     * 🔴 销毁顺序坑（2026-12-16 实机）：Cocos 先销毁子节点及其组件，再跑父组件的 `onDestroy`。
     * 所以进到这里时 `CloudSeaBody` / `TerritoryCloudShadow` 上的 Sprite 已经走过
     * `_onPreDestroy()`（`_materials` 被置空），这时再写 `customMaterial = null` 会走
     * `UIRenderer.setSharedMaterial()` 读 `_materials[0]` 直接抛
     * `Cannot read properties of null`。同理池里的节点已随父树标记 Destroying，
     * 再 `node.destroy()` 就是 `destroy a object twice or more`。
     *
     * 因此这里**只做三件事**：安全解绑 → 丢引用 → 释放自建资源；不碰任何节点生命周期。
     * 幂等：第二次调用时所有字段已是 `null`，直接空转。
     */
    destroyResources(): void {
        // ① 只在 Sprite 严格存活（非 Destroyed / 非 Destroying）时解绑，否则一律跳过。
        this.detachSpriteSafely(this.bodySprite);
        this.detachSpriteSafely(this.shadowSprite);

        // ② 丢引用：节点 / 演员都归场景树管，这里绝不再 `destroy()`。
        this.root = null;
        this.bodyNode = null;
        this.shadowNode = null;
        this.bodySprite = null;
        this.shadowSprite = null;
        this.bodyTransform = null;
        this.shadowTransform = null;
        this.burstLayer = null;
        this.burstShadowGroup = null;
        this.poolRoot = null;
        this.bursts.clear();
        this.itemPool.length = 0;
        this.cells = [];
        this.activatedProbe = null;
        this.keepOutPoints = null;
        this.dissolveFrames = [];
        this.dissolveShadowFrames = [];
        this.dismissForced = false;
        this.fillDismissed = false;
        this.fillFadeElapsed = -1;
        this.dollyElapsed = -1;
        this.field.reset();

        // ③ 先搬到局部变量并立刻清空成员，再释放（防重入 / 防二次 destroy）。
        const bodyMaterial = this.bodyMaterial;
        const shadowMaterial = this.shadowMaterial;
        const fogFrame = this.fogFrame;
        const fogTex = this.fogTex;
        // 只有程序噪点是本类自建的；外部（AssetService）传进来的贴图不归我们销毁。
        const noiseTex = this.ownsNoiseTex ? this.noiseTex : null;
        this.bodyMaterial = null;
        this.shadowMaterial = null;
        this.fogFrame = null;
        this.fogTex = null;
        this.noiseTex = null;
        this.ownsNoiseTex = false;
        this.effectAsset = null;

        if (isValid(bodyMaterial, true)) bodyMaterial.destroy();
        if (isValid(shadowMaterial, true)) shadowMaterial.destroy();
        if (isValid(fogFrame, true)) fogFrame.destroy();
        if (isValid(fogTex, true)) fogTex.destroy();
        if (isValid(noiseTex, true)) noiseTex.destroy();
    }

    /**
     * 仅当 Sprite 与其节点**严格存活**时才解绑动态材质 / 帧。
     *
     * 节点已进销毁流程时内部渲染器数组可能已空，任何 `customMaterial` 写入都会崩；
     * 而 Sprite 还没挂到场景（或整体失活）时也没必要折腾它。
     */
    private detachSpriteSafely(sprite: Sprite | null): void {
        if (!isValid(sprite, true) || !isValid(sprite.node, true)) return;
        if (sprite.spriteFrame === this.fogFrame) sprite.spriteFrame = null;
        if (sprite.customMaterial === this.bodyMaterial || sprite.customMaterial === this.shadowMaterial) {
            sprite.customMaterial = null;
        }
    }

    /** 采纳一张噪点贴图：外部传入的只借用（`ownsNoiseTex = false`），自建的才归本类销毁。 */
    private adoptNoiseTexture(texture: Texture2D): void {
        if (this.noiseTex === texture) return;
        if (this.ownsNoiseTex && isValid(this.noiseTex, true)) this.noiseTex?.destroy();
        this.noiseTex = texture;
        this.ownsNoiseTex = false;
        this.bodyMaterial?.setProperty('noiseTex', texture);
        this.shadowMaterial?.setProperty('noiseTex', texture);
    }

    // ── GPU 资源与材质 ──

    private ensureGpuResources(): void {
        if (!this.fogTex) {
            const size = this.field.size;
            const texture = new Texture2D();
            texture.reset({
                width: size,
                height: size,
                format: Texture2D.PixelFormat.RGBA8888,
            });
            texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
            texture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
            texture.uploadData(this.field.rgba);
            const frame = new SpriteFrame();
            frame.texture = texture;
            // 🔴 必须关掉动态合图：进图集后 UV 被重排，Shader 里采到的就不是这片雾。
            frame.packable = false;
            this.fogTex = texture;
            this.fogFrame = frame;
        }
        if (!this.noiseTex) {
            const texture = new Texture2D();
            texture.reset({
                width: CLOUD_NOISE_SIZE,
                height: CLOUD_NOISE_SIZE,
                format: Texture2D.PixelFormat.RGBA8888,
            });
            texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
            texture.setWrapMode(Texture2D.WrapMode.REPEAT, Texture2D.WrapMode.REPEAT);
            texture.uploadData(territoryCloudNoisePixels(CLOUD_NOISE_SIZE));
            this.noiseTex = texture;
            // 程序生成的归本类销毁；美术之后用 `setCloudEffect(effect, texture)` 换掉时要清标记。
            this.ownsNoiseTex = true;
        }
        if (this.effectAsset && !this.bodyMaterial) {
            this.bodyMaterial = this.createMaterial(this.effectAsset, 0);
            this.shadowMaterial = this.createMaterial(this.effectAsset, 1);
        }
    }

    private createMaterial(effect: EffectAsset, technique: number): Material {
        const material = new Material();
        material.initialize({ effectAsset: effect, technique });
        if (this.noiseTex) material.setProperty('noiseTex', this.noiseTex);
        material.setProperty('shapeParams', new Vec4(...CLOUD_SHAPE_PARAMS));
        material.setProperty('styleParams', new Vec4(...CLOUD_STYLE_PARAMS));
        material.setProperty('motionParams', this.motionParamsScratch);
        return material;
    }

    private applyMaterials(): void {
        const bind = (sprite: Sprite | null, material: Material | null): void => {
            // 严格判活：销毁流程中的 Sprite 写 `customMaterial` 会踩到空的 `_materials`。
            if (!isValid(sprite, true) || !isValid(sprite.node, true)) return;
            sprite.trim = false;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            if (this.fogFrame && sprite.spriteFrame !== this.fogFrame) sprite.spriteFrame = this.fogFrame;
            if (material) sprite.customMaterial = material;
        };
        bind(this.bodySprite, this.bodyMaterial);
        bind(this.shadowSprite, this.shadowMaterial);
        // 新建的材质只有 effect 默认值 ⇒ 必须强制下发一次（`writeMapParams` 本身是增量写）。
        this.mapParams.set(-1, -1, -1, -1);
        this.writeMapParams(this.currentClearProgress(), 1);
        this.applyCloudVisible();
    }

    /** 云体 / 投影两张 Sprite 的尺寸与位置 = 迷雾场包围盒（含外扩留白）。 */
    private syncQuadBounds(): void {
        const bounds = this.field.bounds;
        const apply = (node: Node | null, transform: UITransform | null): void => {
            if (!isValid(node, true)) return;
            const size = transform?.contentSize;
            if (!size || size.width !== bounds.width || size.height !== bounds.height) {
                transform?.setContentSize(bounds.width, bounds.height);
            }
            if (node.position.x !== bounds.centerX || node.position.y !== bounds.centerY) {
                node.setPosition(bounds.centerX, bounds.centerY, 0);
            }
        };
        apply(this.bodyNode, this.bodyTransform);
        apply(this.shadowNode, this.shadowTransform);
        this.writeMapParams(this.currentClearProgress(), 1);
    }

    /** 写 `mapParams`（只有真变了才下发，避免每帧重传 uniform）。 */
    private writeMapParams(clearProgress: number, globalOpacity: number): void {
        const bounds = this.field.bounds;
        const next = this.mapParams;
        if (next.x === bounds.width && next.y === bounds.height
            && next.z === clearProgress && next.w === globalOpacity) return;
        next.set(bounds.width, bounds.height, clearProgress, globalOpacity);
        this.bodyMaterial?.setProperty('mapParams', next);
        this.shadowMaterial?.setProperty('mapParams', next);
    }

    /** 当前通关散雾进度（0 = 没在散、1 = 散尽）。 */
    private currentClearProgress(): number {
        if (this.fillDismissed) return 1;
        if (this.fillFadeElapsed < 0) return 0;
        const total = Math.max(0.01, this.fillFadeSeconds);
        return Math.min(1, Math.max(0, this.fillFadeElapsed / total));
    }

    /** 云海两张 Sprite 的显示开关（唯一的写入口）。 */
    private applyCloudVisible(): void {
        const materialReady = this.effectAsset !== null && this.fogFrame !== null;
        const show = materialReady && !this.fillDismissed && this.cells.length > 0;
        if (this.bodyNode?.isValid) this.bodyNode.active = show;
        if (this.shadowNode?.isValid) this.shadowNode.active = show;
    }

    private setCloudVisible(visible: boolean): void {
        if (this.bodyNode?.isValid) this.bodyNode.active = visible;
        if (this.shadowNode?.isValid) this.shadowNode.active = visible;
    }

    // ── 演出 ──

    /** 判断全图内容格是否都已激活，决定云海是否收掉。 */
    private isMapCleared(revealed: ReadonlySet<number>): boolean {
        if (this.cells.length === 0) return false;
        const probe = this.activatedProbe;
        for (const cell of this.cells) {
            if (probe ? !probe(cell.cellId) : !revealed.has(cell.cellId)) return false;
        }
        return true;
    }

    /** 开场：全图打通的这一帧（有拉远余量就先演镜头，否则直接淡）。 */
    private startDismiss(): void {
        if (this.dollyFitScale < 1) {
            this.dollyElapsed = 0;
            return;
        }
        this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.fillFadeElapsed = 0;
    }

    /** 起手就把雾收掉（不演散场）。 */
    private dismissNow(): void {
        this.dollyElapsed = -1;
        this.fillFadeElapsed = -1;
        this.fillDismissed = true;
        this.writeMapParams(1, 1);
        this.setCloudVisible(false);
    }

    private stepDolly(delta: number): void {
        if (this.dollyElapsed < 0) return;
        this.dollyElapsed += delta;
        if (this.fillFadeElapsed < 0 && !this.fillDismissed
            && territoryCloudDollyFadeDue(this.dollyElapsed)) {
            // 拉远到位才起淡：起早了玩家还没看清全图，雾就淡掉一半。
            this.fillFadeSeconds = TERRITORY_CLOUD_DOLLY_FADE_SECONDS;
            this.fillFadeElapsed = 0;
        }
        if (this.dollyElapsed >= territoryCloudDollyTotalSeconds()) this.dollyElapsed = -1;
    }

    private stepFillFade(delta: number): void {
        if (this.fillFadeElapsed < 0 || this.fillDismissed) return;
        this.fillFadeElapsed += delta;
        const progress = this.currentClearProgress();
        this.writeMapParams(progress, 1);
        if (progress < 1) return;
        // 淡完才把节点收起来（早一帧都会"啪"一下没）。
        this.fillFadeElapsed = -1;
        this.fillDismissed = true;
        this.writeMapParams(1, 1);
        this.setCloudVisible(false);
    }

    /** 解锁一格：在地块中心补一朵炸开环（沿用原 `cloud_dissolve_body_*` 时间轴）。 */
    private spawnBurst(cell: ITerritoryCloudCell): void {
        if (!this.dissolveFrames.length || !this.burstLayer?.isValid) return;
        if (this.bursts.has(cell.cellId)) return;
        const burst = this.acquireItem(this.burstLayer, `CloudBurst_${cell.cellId}`, this.dissolveFrames[0]);
        if (!burst) return;
        const burstShadow = this.burstShadowGroup?.isValid
            ? this.acquireItem(this.burstShadowGroup, `CloudBurstShadow_${cell.cellId}`,
                this.dissolveShadowFrames[0] ?? null)
            : null;
        const track: IBurstTrack = {
            burst,
            burstShadow,
            baseX: cell.x,
            centerY: cell.y + HEX_GRID_CONTENT_LIFT,
            elapsed: 0,
        };
        this.bursts.set(cell.cellId, track);
        const pose = this.poseOf(0);
        if (pose) this.applyPose(track, pose);
    }

    private stepBursts(delta: number): void {
        if (!this.bursts.size) return;
        for (const [cellId, track] of this.bursts) {
            track.elapsed += delta;
            const pose = this.poseOf(track.elapsed);
            if (!pose) {
                this.bursts.delete(cellId);
                this.releaseTrack(track);
                continue;
            }
            this.applyPose(track, pose);
        }
    }

    private poseOf(elapsed: number): ITerritoryCloudDissolveFrame | null {
        return this.dissolveFrames.length
            ? territoryCloudDissolveFrame(elapsed, this.dissolveFrames.length)
            : null;
    }

    private applyPose(track: IBurstTrack, pose: ITerritoryCloudDissolveFrame): void {
        const scale = TERRITORY_CLOUD_SCALE * pose.burstScale;
        const y = track.centerY - TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y * scale;
        const art = this.dissolveFrames[pose.burstIndex] ?? null;
        if (art) track.burst.setFrame(art);
        track.burst.setUniformScale(scale, TERRITORY_CLOUD_SCALE);
        track.burst.setAlpha(pose.burstOpacity, this.tint);
        track.burst.setPosition(track.baseX, y);
        const shadow = track.burstShadow;
        if (!shadow?.node?.isValid) return;
        const shadowArt = this.dissolveShadowFrames[pose.burstIndex] ?? null;
        if (shadowArt) shadow.setFrame(shadowArt);
        shadow.setUniformScale(scale, TERRITORY_CLOUD_SCALE);
        shadow.setAlpha(pose.burstOpacity, this.tint);
        shadow.setPosition(track.baseX, y);
    }

    // ── 演员池（只服务炸开环） ──

    private acquireItem(parent: Node, name: string, frame: SpriteFrame | null): TerritoryCloudItemView | null {
        if (!parent?.isValid) return null;
        let item: TerritoryCloudItemView | null = null;
        while (this.itemPool.length > 0) {
            const candidate = this.itemPool.pop();
            if (candidate?.node?.isValid) {
                item = candidate;
                break;
            }
        }
        if (!item) {
            item = TerritoryCloudItemView.create(parent, name);
            item.configureRaw();
        }
        item.activate(parent, name, frame, TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE, this.tint);
        return item;
    }

    private releaseTrack(track: IBurstTrack): void {
        this.releaseItem(track.burst);
        this.releaseItem(track.burstShadow);
    }

    private releaseItem(item: TerritoryCloudItemView | null): void {
        // 严格判活：销毁流程中的节点 `isValid` 仍为 true，再写状态/回池会触发二次销毁告警。
        if (!isValid(item?.node, true)) return;
        const keep = this.itemPool.length < TERRITORY_CLOUD_POOL_MAX;
        if (item.recycleToPool(TERRITORY_CLOUD_SCALE, this.tint, this.poolRoot, keep)) {
            this.itemPool.push(item);
        }
    }

    // ── 节点小工具 ──

    private ensureNode(name: string, parent: Node, siblingIndex: number): Node {
        const existing = parent.getChildByName(name);
        if (existing) return existing;
        const node = new Node(name);
        node.layer = parent.layer;
        node.addComponent(UITransform);
        node.setParent(parent);
        node.setSiblingIndex(Math.min(siblingIndex, parent.children.length - 1));
        return node;
    }

    /** 取（或补）一个带 `Sprite` 的节点；补出来的排在指定位置。 */
    private ensureSpriteNode(name: string, parent: Node, siblingIndex: number): Node {
        const node = this.ensureNode(name, parent, siblingIndex);
        if (!node.getComponent(UITransform)) node.addComponent(UITransform);
        if (!node.getComponent(Sprite)) node.addComponent(Sprite);
        return node;
    }

    /** 拆掉旧结构里的挡云遮罩 / 铺满层 / 消散层（prefab 还没清也能跑）。 */
    private retireLegacyNodes(root: Node): void {
        for (const name of LEGACY_NODES) {
            const legacy = root.getChildByName(name);
            if (legacy?.isValid) legacy.destroy();
        }
    }
}

/** 滤掉空帧、保留顺序（炸开环序列要按下标同步，不能留洞）。 */
function frameList(frames: readonly SpriteFrame[] | undefined): readonly SpriteFrame[] {
    if (!Array.isArray(frames) || frames.length === 0) return [];
    const out: SpriteFrame[] = [];
    for (const frame of frames) {
        if (frame) out.push(frame);
    }
    return out;
}
