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

export const TERRITORY_CLOUD_ROOT_NODE = 'TerritoryCloudRoot';
export const TERRITORY_CLOUD_POCKET_NODE = 'TerritoryCloudPocket';

const TERRITORY_CLOUD_BODY_NODE = 'CloudSeaBody';
const TERRITORY_CLOUD_SHADOW_NODE = 'TerritoryCloudShadow';
const TERRITORY_CLOUD_BURST_NODE = 'CloudBurstLayer';
const TERRITORY_CLOUD_BURST_SHADOW_NODE = 'CloudBurstShadow';
const TERRITORY_CLOUD_POOL_NODE = 'CloudPool';
const TERRITORY_CLOUD_POOL_MAX = 32;

const LEGACY_NODES = ['CloudKeepOut', 'CloudFillLayer', 'CloudDissolveLayer'] as const;

const CLOUD_NOISE_SIZE = 256;


const CLOUD_SHAPE_PARAMS = [360, 0.46, 0.014, 0.72] as const;
const CLOUD_STYLE_PARAMS = [13, 0.014, 18, 44] as const;
const CLOUD_MOTION_DEFAULTS = [0, 0.034, 6, 1.12] as const;

export interface ITerritoryCloudFrames {
    readonly dissolveBody?: readonly SpriteFrame[];
    readonly dissolveShadow?: readonly SpriteFrame[];
    readonly effect?: EffectAsset | null;
}

interface IBurstTrack {
    readonly burst: TerritoryCloudItemView;
    readonly burstShadow: TerritoryCloudItemView | null;
    readonly baseX: number;
    readonly centerY: number;
    elapsed: number;
}

export class TerritoryCloudView {
    private root: Node | null = null;
    private bodyNode: Node | null = null;
    private bodySprite: Sprite | null = null;
    private bodyTransform: UITransform | null = null;
    private shadowNode: Node | null = null;
    private shadowSprite: Sprite | null = null;
    private shadowTransform: UITransform | null = null;
    private burstLayer: Node | null = null;
    private burstShadowGroup: Node | null = null;
    private poolRoot: Node | null = null;

    private effectAsset: EffectAsset | null = null;
    private bodyMaterial: Material | null = null;
    private shadowMaterial: Material | null = null;
    private fogTex: Texture2D | null = null;
    private fogFrame: SpriteFrame | null = null;
    private noiseTex: Texture2D | null = null;
    private ownsNoiseTex = false;

    private readonly field = new TerritoryCloudFogField(TERRITORY_CLOUD_MASK_SIZE);
    private readonly mapParams = new Vec4(1024, 1600, 0, 1);
    private readonly motionParamsScratch = new Vec4(...CLOUD_MOTION_DEFAULTS);
    private animTime = 0;
    private readonly tint = new Color(255, 255, 255, 255);

    private keepOutPoints: ReadonlyMap<number, ITerritoryCloudPoint> | null = null;
    private cells: readonly ITerritoryCloudCell[] = [];
    private activatedProbe: ((cellId: number) => boolean) | null = null;

    private dissolveFrames: readonly SpriteFrame[] = [];
    private dissolveShadowFrames: readonly SpriteFrame[] = [];

    private readonly bursts = new Map<number, IBurstTrack>();
    private readonly itemPool: TerritoryCloudItemView[] = [];

    private dismissForced = false;
    private fillDismissed = false;
    private fillFadeElapsed = -1;
    private fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
    private dollyElapsed = -1;
    private dollyFitScale = 1;


    get bodyLayerNode(): Node | null {
        return this.bodyNode?.isValid ? this.bodyNode : null;
    }

    get shadowLayerNode(): Node | null {
        return this.shadowNode?.isValid ? this.shadowNode : null;
    }

    get fillVisible(): boolean {
        return this.bodyNode?.isValid === true && this.bodyNode.active;
    }

    get fogField(): TerritoryCloudFogField {
        return this.field;
    }

    get burstCount(): number {
        return this.bursts.size;
    }

    get dollyActive(): boolean {
        return this.dollyElapsed >= 0;
    }

    get dollyZoom(): number {
        return this.dollyElapsed >= 0 ? territoryCloudDollyZoom(this.dollyElapsed) : 0;
    }

    get dollyScale(): number {
        return this.dollyFitScale;
    }

    get dismissing(): boolean {
        if (this.dollyElapsed >= 0) return true;
        return this.fillFadeElapsed >= 0 && !this.fillDismissed;
    }


    bind(root: Node, pocket: Node | null = null): void {
        if (!root?.isValid) return;
        if (this.root === root && this.bodyNode?.isValid) return;
        this.root = root;
        const mapLayer = root.parent;
        this.retireLegacyNodes(root);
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
        const icons = mapLayer.getChildByName('StationIconLayer');
        if (icons) root.setSiblingIndex(icons.getSiblingIndex() + 1);
        return { root, pocket: page?.isValid ? pocket : null };
    }

    setCloudEffect(effect: EffectAsset | null, noiseTexture?: Texture2D | null): void {
        if (!effect) {
            this.effectAsset = null;
            this.detachSpriteSafely(this.bodySprite);
            this.detachSpriteSafely(this.shadowSprite);
            this.setCloudVisible(false);
            return;
        }
        if (this.effectAsset === effect && this.bodyMaterial) {
            if (noiseTexture) this.adoptNoiseTexture(noiseTexture);
            return;
        }
        this.effectAsset = effect;
        if (noiseTexture) this.adoptNoiseTexture(noiseTexture);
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

    setFrames(frames: ITerritoryCloudFrames | null | undefined): void {
        this.dissolveFrames = frameList(frames?.dissolveBody);
        this.dissolveShadowFrames = frameList(frames?.dissolveShadow);
        if (frames?.effect) this.setCloudEffect(frames.effect);
    }

    setKeepOutPoints(points: ReadonlyMap<number, ITerritoryCloudPoint> | null): void {
        if (this.keepOutPoints === points) return;
        this.keepOutPoints = points;
    }

  setContentShiftY(_shift: number): void {
  }

    setDollyFitScale(scale: number): void {
        if (this.dollyElapsed >= 0) return;
        const value = Number.isFinite(scale) && scale > 0 ? scale : 1;
        this.dollyFitScale = Math.min(1, value);
    }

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
        this.applyCloudVisible();
        if (isInitialCellSync) return;
        for (const cell of newlyUnlocked) this.spawnBurst(cell);
    }

    step(dt: number): void {
        if (!this.bodyNode?.isValid) return;
        const delta = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.stepCloudMotion(delta);
        if (!this.fillDismissed && this.field.step(delta)) {
            this.fogTex?.uploadData(this.field.rgba);
        }
        this.stepDolly(delta);
        this.stepFillFade(delta);
        this.stepBursts(delta);
    }

    private stepCloudMotion(delta: number): void {
        if (this.fillDismissed || delta <= 0) return;
        this.animTime = (this.animTime + delta) % 3600;
        const motion = this.motionParamsScratch;
        if (motion.x === this.animTime) return;
        motion.x = this.animTime;
        this.bodyMaterial?.setProperty('motionParams', motion);
        this.shadowMaterial?.setProperty('motionParams', motion);
    }

    reset(): void {
        for (const track of this.bursts.values()) this.releaseTrack(track);
        this.bursts.clear();
        this.cells = [];
        this.dismissForced = false;
        this.fillDismissed = false;
        this.fillFadeElapsed = -1;
        this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.dollyElapsed = -1;
        this.animTime = 0;
        this.motionParamsScratch.x = 0;
        this.field.reset();
        this.fogTex?.uploadData(this.field.rgba);
        this.writeMapParams(0, 1);
        this.applyCloudVisible();
    }

    destroyResources(): void {
        this.detachSpriteSafely(this.bodySprite);
        this.detachSpriteSafely(this.shadowSprite);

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

        const bodyMaterial = this.bodyMaterial;
        const shadowMaterial = this.shadowMaterial;
        const fogFrame = this.fogFrame;
        const fogTex = this.fogTex;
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

    private detachSpriteSafely(sprite: Sprite | null): void {
        if (!isValid(sprite, true) || !isValid(sprite.node, true)) return;
        if (sprite.spriteFrame === this.fogFrame) sprite.spriteFrame = null;
        if (sprite.customMaterial === this.bodyMaterial || sprite.customMaterial === this.shadowMaterial) {
            sprite.customMaterial = null;
        }
    }

    private adoptNoiseTexture(texture: Texture2D): void {
        if (this.noiseTex === texture) return;
        if (this.ownsNoiseTex && isValid(this.noiseTex, true)) this.noiseTex?.destroy();
        this.noiseTex = texture;
        this.ownsNoiseTex = false;
        this.bodyMaterial?.setProperty('noiseTex', texture);
        this.shadowMaterial?.setProperty('noiseTex', texture);
    }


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
            if (!isValid(sprite, true) || !isValid(sprite.node, true)) return;
            sprite.trim = false;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            if (this.fogFrame && sprite.spriteFrame !== this.fogFrame) sprite.spriteFrame = this.fogFrame;
            if (material) sprite.customMaterial = material;
        };
        bind(this.bodySprite, this.bodyMaterial);
        bind(this.shadowSprite, this.shadowMaterial);
        this.mapParams.set(-1, -1, -1, -1);
        this.writeMapParams(this.currentClearProgress(), 1);
        this.applyCloudVisible();
    }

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

    private writeMapParams(clearProgress: number, globalOpacity: number): void {
        const bounds = this.field.bounds;
        const next = this.mapParams;
        if (next.x === bounds.width && next.y === bounds.height
            && next.z === clearProgress && next.w === globalOpacity) return;
        next.set(bounds.width, bounds.height, clearProgress, globalOpacity);
        this.bodyMaterial?.setProperty('mapParams', next);
        this.shadowMaterial?.setProperty('mapParams', next);
    }

    private currentClearProgress(): number {
        if (this.fillDismissed) return 1;
        if (this.fillFadeElapsed < 0) return 0;
        const total = Math.max(0.01, this.fillFadeSeconds);
        return Math.min(1, Math.max(0, this.fillFadeElapsed / total));
    }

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


    private isMapCleared(revealed: ReadonlySet<number>): boolean {
        if (this.cells.length === 0) return false;
        const probe = this.activatedProbe;
        for (const cell of this.cells) {
            if (probe ? !probe(cell.cellId) : !revealed.has(cell.cellId)) return false;
        }
        return true;
    }

    private startDismiss(): void {
        if (this.dollyFitScale < 1) {
            this.dollyElapsed = 0;
            return;
        }
        this.fillFadeSeconds = TERRITORY_CLOUD_FILL_FADE_SECONDS;
        this.fillFadeElapsed = 0;
    }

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
        this.fillFadeElapsed = -1;
        this.fillDismissed = true;
        this.writeMapParams(1, 1);
        this.setCloudVisible(false);
    }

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
        if (!isValid(item?.node, true)) return;
        const keep = this.itemPool.length < TERRITORY_CLOUD_POOL_MAX;
        if (item.recycleToPool(TERRITORY_CLOUD_SCALE, this.tint, this.poolRoot, keep)) {
            this.itemPool.push(item);
        }
    }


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

    private ensureSpriteNode(name: string, parent: Node, siblingIndex: number): Node {
        const node = this.ensureNode(name, parent, siblingIndex);
        if (!node.getComponent(UITransform)) node.addComponent(UITransform);
        if (!node.getComponent(Sprite)) node.addComponent(Sprite);
        return node;
    }

    private retireLegacyNodes(root: Node): void {
        for (const name of LEGACY_NODES) {
            const legacy = root.getChildByName(name);
            if (legacy?.isValid) legacy.destroy();
        }
    }
}

function frameList(frames: readonly SpriteFrame[] | undefined): readonly SpriteFrame[] {
    if (!Array.isArray(frames) || frames.length === 0) return [];
    const out: SpriteFrame[] = [];
    for (const frame of frames) {
        if (frame) out.push(frame);
    }
    return out;
}
