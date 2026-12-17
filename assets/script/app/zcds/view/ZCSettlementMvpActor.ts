import { _decorator, Component, instantiate, Node, Prefab, sp, UITransform } from 'cc';
import { cardPreviewFactor } from '../../card/CardPreviewScale';
import { calcMvpEffectiveArtHeight, ZC_SETTLEMENT_STYLE } from '../ui/ZCSettlementStyle';
import { measureSpineArtBounds, type ISpineArtBounds, type ISpineArtSkeleton } from './ZCSpineArtBounds';

const { ccclass } = _decorator;
const SPINE_NODE_NAME = ZC_SETTLEMENT_STYLE.mvpArt.spineNodeName;
const UNIT_IDLE_ANIMATION = ZC_SETTLEMENT_STYLE.mvpArt.idleAnimation;
const SPINE_VISIBLE_HEIGHT_RATIO = ZC_SETTLEMENT_STYLE.mvpArt.canvasFallbackRatio;
const MVP_ART_HEIGHT_RATIO = ZC_SETTLEMENT_STYLE.mvpArt.artHeightRatio;

@ccclass('ZCSettlementMvpActorPlayer')
class ZCSettlementMvpActorPlayer extends Component {
    protected start(): void {
        this.playIdle();
    }

    playIdle(): void {

        this.node.getComponent(sp.Skeleton).setAnimation(0, UNIT_IDLE_ANIMATION, true);
    }
}

export class ZCSettlementMvpActor {
    private visual: Node | null = null;
    private prefab: Prefab | null = null;

    private artHeight = Number.NaN;

    private artMinY = 0;

    private footY = 0;
    private hostScale = 1;

    private readonly assetScale = { x: 1, y: 1, z: 1 };

    private appliedSize = Number.NaN;

    constructor(private readonly host: Node) {}

    show(prefab: Prefab | null, prefabSize = 1): boolean {
        if (!prefab) {
            this.clear();
            return false;
        }
        if (this.prefab === prefab && this.visual && this.visual.isValid) {
            this.applySize(prefabSize);
            return true;
        }
        this.clear();
        const visual = instantiate(prefab);
        const spineNode = visual.getChildByName(SPINE_NODE_NAME);
        if (!spineNode) {
            visual.destroy();
            throw new Error(`ZCSettlementMvpActor：prefab「${prefab.name}」缺少固定子节点 ${SPINE_NODE_NAME}`);
        }
        const skeleton = spineNode.getComponent(sp.Skeleton);
        if (!skeleton) {
            visual.destroy();
            throw new Error(`ZCSettlementMvpActor：prefab「${prefab.name}」的 ${SPINE_NODE_NAME} 节点缺少 sp.Skeleton`);
        }
        const skeletonData = skeleton.skeletonData;
        if (!skeletonData) {
            visual.destroy();
            throw new Error(`ZCSettlementMvpActor：prefab「${prefab.name}」的 sp.Skeleton 未绑定 SkeletonData`);
        }
        const runtime = skeletonData.getRuntimeData(true);
        const animations = runtime.animations;
        if (!(runtime.height > 0) || !animations.some((clip) => clip.name === UNIT_IDLE_ANIMATION)) {
            visual.destroy();
            throw new Error(`ZCSettlementMvpActor：prefab「${prefab.name}」动画契约不符`
                + `（canvas=${runtime.height}，动画=${animations.map((clip) => clip.name).join('/') || '空'}，需要 ${UNIT_IDLE_ANIMATION}）`);
        }

        const hostTransform = this.host.getComponent(UITransform);
        if (!hostTransform) {
            visual.destroy();
            throw new Error('ZCSettlementMvpActor：MvpActor 宿主缺少 UITransform（prefab 必须带）');
        }
        this.footY = -hostTransform.height * hostTransform.anchorY;
        const art = this.measureArt(runtime);
        this.artHeight = art ? art.height : runtime.height * SPINE_VISIBLE_HEIGHT_RATIO;
        this.artMinY = art ? art.minY : 0;
        this.hostScale = Math.abs(this.host.scale.y);
        const scale = visual.scale;
        this.assetScale.x = scale.x;
        this.assetScale.y = scale.y;
        this.assetScale.z = scale.z;

        const player = spineNode.addComponent(ZCSettlementMvpActorPlayer);
        this.host.active = true;
        visual.setParent(this.host);
        this.visual = visual;
        this.prefab = prefab;
        this.appliedSize = Number.NaN;
        this.applySize(prefabSize);
        player.playIdle();
        return true;
    }

    clear(): void {
        if (this.visual) this.visual.destroy();
        this.visual = null;
        this.prefab = null;
        this.appliedSize = Number.NaN;
        this.artHeight = Number.NaN;
        this.artMinY = 0;
    }

    private measureArt(runtimeData: sp.spine.SkeletonData): ISpineArtBounds | null {
        let instance: sp.spine.SkeletonInstance | null = null;
        try {

            instance = new sp.spine.SkeletonInstance();
            const probe = instance.initSkeleton(runtimeData) as sp.spine.Skeleton;
            if (runtimeData.defaultSkin) probe.setSkin(runtimeData.defaultSkin);
            if (!instance.setAnimation(0, UNIT_IDLE_ANIMATION, true)) return null;
            instance.updateAnimation(0);
            probe.updateWorldTransform();
            return measureSpineArtBounds(probe as unknown as ISpineArtSkeleton);
        } catch {
            return null;
        } finally {
            if (instance) instance.destroy();
        }
    }

    private applySize(prefabSize: number): void {
        const visual = this.visual;
        if (!visual || prefabSize === this.appliedSize) return;
        this.appliedSize = prefabSize;
        const hostTransform = this.host.getComponent(UITransform);
        const hostHeight = hostTransform ? hostTransform.height : 265;
        const baseFactorTarget = hostHeight * MVP_ART_HEIGHT_RATIO;
        const desiredHeight = baseFactorTarget * (Number.isFinite(prefabSize) && prefabSize > 0 ? prefabSize : 1);
        const footInBlock = this.host.position.y + this.footY;
        const effectiveHeight = calcMvpEffectiveArtHeight(desiredHeight, footInBlock);
        const effectiveSize = effectiveHeight / baseFactorTarget;
        const factor = cardPreviewFactor(
            baseFactorTarget, effectiveSize,
            this.artHeight, 1, this.hostScale);
        visual.setScale(this.assetScale.x * factor, this.assetScale.y * factor, this.assetScale.z * factor);

        visual.setPosition(0, this.footY - this.artMinY * factor * this.assetScale.y, 0);
    }
}
