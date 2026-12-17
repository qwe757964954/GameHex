import { ZCDC_LOG_DIAGNOSTICS } from '../ZCDCLogSwitch';
import { _decorator, Color, Component, instantiate, Label, Material, Node, Prefab, ProgressBar, sp, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import type { ZCUnitDefinition } from '../model/ZCCombatCatalog';
import { type DeepReadonly, type ZCUnitState, ZCUnitBattleState } from '../model/ZCGameTypes';
import { ZCOwner } from '../model/ZCMapConfig';
import { ZC_CLIENT_COLORS, ZC_EFFECT_COLORS } from './ZCTheme';
import { isHealthBarVisible, pickHealthBarFill, spawnShakePulse, SPAWN_SHAKE_PHASE_SECONDS, updateHealthBar, healthBarRatio,
    ZC_TAMED_SPAWN_GROW_SECONDS, zcTamedSpawnGrowScale } from './ZCGameViewUtil';
import { ZCHealthBarDamageTrail } from './ZCHealthBarDamageTrail';
import type { IZCBattlePresentationArt } from '../application/ZCBattleRuntimeContract';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ZCGameUiEvent } from '../application/ZCGameHudEvents';

const { ccclass, property } = _decorator;

export const ZC_SPINE_CANVAS_TARGET_HEIGHT = 69.4;
export const ZC_MONSTER_HEALTH_BAR_GAP = 6;

export interface IZCUnitPresentation {
    unit: DeepReadonly<ZCUnitState>;
    definition: Readonly<ZCUnitDefinition>;
    x: number;
    y: number;

    now: number;

    castLiftPx?: number;
}

@ccclass('ZCUnitView')
export class ZCUnitView extends Component {

    private static readonly OWNER_EDGE_COLOR: Readonly<Record<ZCOwner, Color>> = {
        player: ZC_CLIENT_COLORS.playerEdge,
        enemy: ZC_CLIENT_COLORS.enemyEdge,
        enemy2: ZC_CLIENT_COLORS.enemy2Edge,
        enemy3: ZC_CLIENT_COLORS.enemy3Edge,
    };

    private static readonly VISUAL_SPINE_NODE_NAME = 'spine';
    private static readonly UNIT_ANIMATION_IDLE = 'idle';
    private static readonly UNIT_ANIMATION_MOVE = 'move';
    private static readonly UNIT_ANIMATION_ATTACK = 'attack';

    private static readonly UNIT_DEAD_TINT = ZC_EFFECT_COLORS.unitDeadTint;

    private static readonly OTHER_PLAYER_TINT = ZC_EFFECT_COLORS.otherPlayerTint;

    private static readonly TINT_WHITE = 0;
    private static readonly TINT_OTHER_PLAYER = 1;
    private static readonly TINT_DEAD = 2;

    private static readonly FOOT_SIZE_HERO = 46;
    private static readonly FOOT_SIZE_UNIT = 34;
    private static readonly FALLBACK_RADIUS_HERO = 13;
    private static readonly FALLBACK_RADIUS_UNIT = 9;

    private static readonly SPINE_CANVAS_TARGET_HEIGHT = ZC_SPINE_CANVAS_TARGET_HEIGHT;

    private static readonly OUTLINE_COPY_SCALE = 1.08;

    private static readonly FACING_HYSTERESIS_COS = 0.15;

    private static readonly reportedMissingPrefabs = new Set<string>();

    private static reportMissingPrefab(definition: Readonly<ZCUnitDefinition>): void {
        if (ZCUnitView.reportedMissingPrefabs.has(definition.unitId)) return;
        ZCUnitView.reportedMissingPrefabs.add(definition.unitId);
        if (ZCDC_LOG_DIAGNOSTICS) console.info(`[ZCUnitView] 兵种 ${definition.unitId}（${definition.name}）不在首屏美术清单里，`
            + `按需补载 pvpCard.unitPrefabPath = ${definition.prefabPath || '空'}（到货前画「将」字占位色块）`);
    }

    private static spineCanvasHeight(skeleton: sp.Skeleton): number {
        return skeleton.skeletonData.getRuntimeData(true).height;
    }

    @property({ type: UITransform })
    rootTransform: UITransform = null!;

    @property({ type: Node, tooltip: '兵种美术容器；骨架脚点即单位逻辑脚点' })
    visualRoot: Node = null!;

    @property({ type: Sprite })
    sprite: Sprite = null!;

    @property({ type: Sprite })
    fallback: Sprite = null!;

    @property({ type: UITransform, tooltip: 'FallbackBackground：占位色块尺寸' })
    fallbackTransform: UITransform = null!;

    @property({ type: Label })
    fallbackLabel: Label = null!;

    @property({ type: ProgressBar, group: '状态条', tooltip: 'HealthBar：单位生命值' })
    healthBar: ProgressBar = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：我方（蓝）' })
    barFillPlayer: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方（红）' })
    barFillEnemy: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 2（黄）' })
    barFillEnemy2: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 3（紫）' })
    barFillEnemy3: SpriteFrame = null!;

    @property({ group: '状态条', tooltip: '普通单位血条外框宽度（原稿 76 的 80%）' })
    barWidth = 60.8;

    @property({ group: '状态条', tooltip: '英雄单位血条外框宽度（原稿 86 的 80%）' })
    barWidthHero = 68.8;

    @property({ group: '状态条', tooltip: '血条外框高度（蓝湖稿 17）' })
    barHeight = 17;

    @property({ group: '状态条', tooltip: '血条填充高度（蓝湖稿 8）' })
    barFillHeight = 8;

    @property({ group: '状态条', tooltip: '填充相对外框的左右内缩（蓝湖稿各 4）' })
    barFillInset = 4;

    @property({ group: '状态条', tooltip: '血条中心相对单位根节点的 Y 偏移（头顶之上）' })
    barOffsetY = 80;

    private visualNode: Node | null = null;
    private visualPrefab: Prefab | null = null;
    private visualSkinData: sp.SkeletonData | null = null;
    private hasFactionArt = false;
    private requestedSkinData: sp.SkeletonData | null = null;

    private deferredPrefabRequested = false;

    private visualSkeleton: sp.Skeleton | null = null;

    private readonly visualBaseOffsetY = 0;

    private outlineCopyMaterial: Material | null = null;
    private outlineCopyNode: Node | null = null;
    private outlineCopySkeleton: sp.Skeleton | null = null;
    private readonly outlineCopyScale = new Vec3(1, 1, 1);

    private outlineClipEpoch = 0;
    private outlineSyncedEpoch = -1;
    private appliedOutlineCopyOwner: ZCOwner | null = null;

    private visualAssetScale = new Vec3(1, 1, 1);

    private visualSize = 1;

    private visualBaseScale = new Vec3(1, 1, 1);
    private idleClip = '';
    private moveClip = '';
    private attackClip = '';
    private currentClip = '';
    private lastAttackCount = -1;

    private barAppliedWidth = -1;
    private barAppliedHeight = -1;

    private observedHp: number | null = null;
    private barAppliedHp: number | null = null;
    private barAppliedMaxHp: number | null = null;
    private barAppliedOwner: ZCOwner | null = null;
    private barAppliedOffsetY = Number.NaN;
    private monsterHeadAtBaseSize = 0;

    private readonly damageTrail = new ZCHealthBarDamageTrail();

    private lastDamagedAt: number | null = null;
    private fallbackKey = -1;
    private fallbackGateScale = 1;
    private appliedRootSize = -1;
    private appliedRootX = Number.NaN;
    private appliedRootY = Number.NaN;

    private readonly visualScale = new Vec3(1, 1, 1);
    private appliedVisualScaleX = Number.NaN;
    private appliedVisualScaleY = Number.NaN;
    private lastFacing: 1 | -1 = 1;
    private appliedTint = -1;

    private appliedCastLift = Number.NaN;

    private appliedSummonAlpha = -1;

    private summonOpacity: UIOpacity | null = null;

    private spawnShakeStartedAt: number | null = null;

    private spawnGrowStartedAt: number | null = null;

    setOutlineCopyMaterial(material: Material | null): void {
        this.outlineCopyMaterial = material;
        if (this.outlineCopySkeleton) this.outlineCopySkeleton.customMaterial = material;
    }

    playSpawnShake(now: number): void {
        this.spawnShakeStartedAt = now;
        this.spawnGrowStartedAt = now;
    }

    private presentationArt: IZCBattlePresentationArt | null = null;

    setPresentationArt(art: IZCBattlePresentationArt): void {
        this.presentationArt = art;
    }

    protected onDestroy(): void {
        this.visualPrefab = null;
        this.visualSkinData = null;
        this.requestedSkinData = null;
        this.presentationArt = null;
        this.outlineCopyMaterial = null;
        this.visualNode = null;
        this.outlineCopyNode = null;
        this.visualSkeleton = null;
        this.outlineCopySkeleton = null;
        this.summonOpacity = null;
        this.spawnShakeStartedAt = null;
        this.spawnGrowStartedAt = null;
        this.damageTrail.reset();
    }

    initialize(
        definition: Readonly<ZCUnitDefinition>,
        skinSkeletonData: sp.SkeletonData | null = null,
        owner: ZCOwner = ZCOwner.Player,
    ): void {

        this.resetForReuse(definition.prefabSize);
        const factionData = skinSkeletonData ? null : this.factionArt(definition, owner);
        this.hasFactionArt = !!factionData;
        this.requestedSkinData = skinSkeletonData;
        const visualData = skinSkeletonData ?? factionData;
        const prefab = this.resolveVisual(definition);
        if (this.visualNode && this.visualNode.isValid
            && this.visualPrefab === prefab && this.visualSkinData === visualData) {
            this.visualNode.active = true;
            this.applyVisualSize();
            this.resetVisualTint();
            this.playClip(this.idleClip, true);
            return;
        }
        this.clearVisual();
        this.visualPrefab = prefab;
        if (!prefab && !skinSkeletonData) return;
        this.mountVisual(prefab, visualData);
    }

    private resolveVisual(definition: Readonly<ZCUnitDefinition>): Prefab | null {
        const prefab = this.presentationArt ? (this.presentationArt.unitVisualPrefabs.get(definition.unitId) ?? null) : null;
        if (prefab) return prefab;
        if (this.requestedSkinData) return null;
        if (!this.deferredPrefabRequested) {
            this.deferredPrefabRequested = true;
            ZCUnitView.reportMissingPrefab(definition);
            if (this.presentationArt) {
                EventMgr.instance.emit(ZCGameUiEvent.RequestUnitArt, definition.unitId);
            }
        }
        return null;
    }

    private mountVisual(prefab: Prefab | null, skinSkeletonData: sp.SkeletonData | null = null): void {
        this.visualPrefab = prefab;
        this.visualSkinData = skinSkeletonData;
        this.attachVisual(prefab, skinSkeletonData);
        this.applyVisualSize();
        this.configureAnimationClips();
        this.playClip(this.idleClip, true);
    }

    private factionArt(definition: Readonly<ZCUnitDefinition>, owner: ZCOwner): sp.SkeletonData | null {
        return this.presentationArt?.factionSkeletons?.get(definition.prefabPath)?.[owner] ?? null;
    }

    private attachDeferredVisual(definition: Readonly<ZCUnitDefinition>, owner: ZCOwner): void {
        const prefab = this.resolveVisual(definition);
        if (!prefab && !this.requestedSkinData) return;
        const factionData = this.requestedSkinData ? null : this.factionArt(definition, owner);
        this.hasFactionArt = !!factionData;
        this.mountVisual(prefab, this.requestedSkinData ?? factionData);
    }

    private resetForReuse(prefabSize: number): void {
        this.fallbackKey = -1;
        this.currentClip = '';
        this.lastAttackCount = -1;

        this.deferredPrefabRequested = false;
        this.requestedSkinData = null;

        this.observedHp = null;
        this.lastDamagedAt = null;
        this.barAppliedHp = null;
        this.barAppliedMaxHp = null;
        this.barAppliedOwner = null;
        this.barAppliedOffsetY = Number.NaN;

        this.damageTrail.reset();
        this.appliedRootX = Number.NaN;
        this.appliedRootY = Number.NaN;
        this.appliedTint = -1;

        this.appliedSummonAlpha = -1;
        this.appliedOutlineCopyOwner = null;
        this.outlineSyncedEpoch = -1;

        this.spawnShakeStartedAt = null;
        this.spawnGrowStartedAt = null;
        this.appliedVisualScaleX = Number.NaN;
        this.appliedVisualScaleY = Number.NaN;
        this.lastFacing = 1;

        this.visualSize = prefabSize;
    }

    private clearVisual(): void {
        if (this.visualNode && this.visualNode.isValid) this.visualNode.destroy();
        this.visualNode = null;
        this.visualSkinData = null;
        if (this.outlineCopyNode && this.outlineCopyNode.isValid) this.outlineCopyNode.destroy();
        this.outlineCopyNode = null;
        this.outlineCopySkeleton = null;
        this.visualSkeleton = null;
        this.monsterHeadAtBaseSize = 0;
        this.idleClip = '';
        this.moveClip = '';
        this.attackClip = '';
        this.visualRoot.setPosition(0, this.visualBaseOffsetY, 0);
        this.appliedCastLift = Number.NaN;
    }

    private instantiateVisualRoot(
        prefab: Prefab | null,
        skinSkeletonData: sp.SkeletonData | null,
        name: string,
    ): Node {
        if (prefab) return instantiate(prefab);
        const visual = new Node(name);
        visual.addComponent(UITransform);
        const spineNode = new Node(ZCUnitView.VISUAL_SPINE_NODE_NAME);
        spineNode.addComponent(UITransform);
        spineNode.setParent(visual);
        const skeleton = spineNode.addComponent(sp.Skeleton);
        skeleton.skeletonData = skinSkeletonData;
        skeleton.premultipliedAlpha = true;
        skeleton.enableBatch = true;
        skeleton.loop = true;
        return visual;
    }

    private attachVisual(prefab: Prefab | null, skinSkeletonData: sp.SkeletonData | null = null): void {
        const visual = this.instantiateVisualRoot(prefab, skinSkeletonData, 'CaptainSkinVisual');
        const visualLabel = prefab ? prefab.name : visual.name;
        visual.setParent(this.visualRoot);
        visual.setSiblingIndex(0);
        visual.setPosition(Vec3.ZERO);
        visual.layer = this.node.layer;
        this.visualNode = visual;

        const spineNode = visual.getChildByName(ZCUnitView.VISUAL_SPINE_NODE_NAME);
        if (!spineNode) {
            throw new Error(`ZCUnitView 美术 prefab「${visualLabel}」缺少固定子节点 ${ZCUnitView.VISUAL_SPINE_NODE_NAME}`);
        }
        const skeleton = spineNode.getComponent(sp.Skeleton);
        if (!skeleton) {
            throw new Error(`ZCUnitView 美术 prefab「${visualLabel}」的 ${ZCUnitView.VISUAL_SPINE_NODE_NAME} 节点缺少 sp.Skeleton`);
        }
        if (skinSkeletonData && skeleton.skeletonData !== skinSkeletonData) {
            skeleton.skeletonData = skinSkeletonData;
        }
        if (!skeleton.skeletonData) {
            throw new Error(`ZCUnitView 美术 prefab「${visualLabel}」的 ${ZCUnitView.VISUAL_SPINE_NODE_NAME} 节点未绑定 SkeletonData`);
        }
        skeleton.node.layer = this.node.layer;
        this.visualSkeleton = skeleton;

        const scale = visual.scale;
        this.visualAssetScale.set(scale.x, scale.y, scale.z);
        const canvasHeight = ZCUnitView.spineCanvasHeight(skeleton);
        if (!(canvasHeight > 0)) {
            throw new Error(`ZCUnitView 美术 prefab「${visualLabel}」的骨架 canvas 高度为 ${canvasHeight}`);
        }
        const factor = ZCUnitView.SPINE_CANVAS_TARGET_HEIGHT / canvasHeight;
        this.visualAssetScale.set(scale.x * factor, scale.y * factor, scale.z * factor);
        const bounds = skeleton.skeletonData.getRuntimeData(true);
        this.monsterHeadAtBaseSize = (spineNode.position.y + (bounds.y + bounds.height) * spineNode.scale.y)
            * this.visualAssetScale.y;

        this.attachOutlineCopy(prefab, skinSkeletonData);

        this.visualRoot.setPosition(Vec3.ZERO);

        this.appliedCastLift = Number.NaN;
    }

    private attachOutlineCopy(prefab: Prefab | null, skinSkeletonData: sp.SkeletonData | null = null): void {
        const copy = this.instantiateVisualRoot(prefab, skinSkeletonData, 'CaptainSkinVisual');
        const copyLabel = prefab ? prefab.name : copy.name;
        copy.setParent(this.visualRoot);
        copy.setSiblingIndex(0);
        copy.setPosition(Vec3.ZERO);
        copy.layer = this.node.layer;
        copy.name = `${copy.name}_OutlineCopy`;
        const spineNode = copy.getChildByName(ZCUnitView.VISUAL_SPINE_NODE_NAME);
        if (!spineNode) {
            throw new Error(`ZCUnitView 轮廓副本：prefab「${copyLabel}」缺少固定子节点 ${ZCUnitView.VISUAL_SPINE_NODE_NAME}`);
        }
        const skeleton = spineNode.getComponent(sp.Skeleton);
        if (!skeleton) {
            throw new Error(`ZCUnitView 轮廓副本：prefab「${copyLabel}」的 ${ZCUnitView.VISUAL_SPINE_NODE_NAME} 节点缺少 sp.Skeleton`);
        }
        if (skinSkeletonData && skeleton.skeletonData !== skinSkeletonData) {
            skeleton.skeletonData = skinSkeletonData;
        }
        skeleton.node.layer = this.node.layer;
        skeleton.customMaterial = this.outlineCopyMaterial;

        skeleton.premultipliedAlpha = true;
        this.outlineCopyNode = copy;
        this.outlineCopySkeleton = skeleton;
    }

    private configureAnimationClips(): void {

        const runtime = this.visualSkeleton.skeletonData.getRuntimeData(true);
        const names = runtime.animations.map((clip) => clip.name);
        const missing = [ZCUnitView.UNIT_ANIMATION_IDLE, ZCUnitView.UNIT_ANIMATION_MOVE,
            ZCUnitView.UNIT_ANIMATION_ATTACK].filter((name) => !names.includes(name));
        if (missing.length > 0) {
            throw new Error(`ZCUnitView 美术 prefab「${this.visualNode.name}」的 SkeletonData 缺少动画`
                + ` ${missing.join('/')}（实际 ${names.join('/') || '空'}）`);
        }
        this.idleClip = ZCUnitView.UNIT_ANIMATION_IDLE;
        this.moveClip = ZCUnitView.UNIT_ANIMATION_MOVE;
        this.attackClip = ZCUnitView.UNIT_ANIMATION_ATTACK;
    }

    render(presentation: Readonly<IZCUnitPresentation>): void {
        const { unit, definition, x, y, now } = presentation;

        this.applySummonAlpha(unit.summonMasterId === undefined ? undefined : unit.summonAlpha);
        this.renderHealthBar(unit, definition, now);

        const size = definition.hero ? ZCUnitView.FOOT_SIZE_HERO : ZCUnitView.FOOT_SIZE_UNIT;
        if (this.appliedRootSize !== size) {
            this.rootTransform.setContentSize(size, size);
            this.appliedRootSize = size;
        }
        if (x !== this.appliedRootX || y !== this.appliedRootY) {
            this.node.setPosition(x, y, 0);
            this.appliedRootX = x;
            this.appliedRootY = y;
        }

        if (!this.visualNode) this.attachDeferredVisual(definition, unit.owner);

        if (this.visualNode) {

            const cos = Math.cos(unit.facingRadians);
            if (cos < -ZCUnitView.FACING_HYSTERESIS_COS) this.lastFacing = -1;
            else if (cos > ZCUnitView.FACING_HYSTERESIS_COS) this.lastFacing = 1;
            const facing = this.lastFacing;

            const castLift = presentation.castLiftPx ?? 0;
            if (castLift !== this.appliedCastLift) {
                this.appliedCastLift = castLift;
                this.visualRoot.setPosition(0, this.visualBaseOffsetY + castLift, 0);
            }

            let shakeX = 1;
            let shakeY = 1;
            if (this.spawnShakeStartedAt !== null) {
                const elapsed = now - this.spawnShakeStartedAt;
                if (elapsed < SPAWN_SHAKE_PHASE_SECONDS) {
                    shakeY = spawnShakePulse(elapsed / SPAWN_SHAKE_PHASE_SECONDS);
                } else if (elapsed < SPAWN_SHAKE_PHASE_SECONDS * 2) {
                    shakeX = spawnShakePulse((elapsed - SPAWN_SHAKE_PHASE_SECONDS) / SPAWN_SHAKE_PHASE_SECONDS);
                } else {
                    this.spawnShakeStartedAt = null;
                }
            }

            let growScale = 1;
            if (this.spawnGrowStartedAt !== null) {
                const grown = now - this.spawnGrowStartedAt;
                if (unit.neutralReinforcement && grown < ZC_TAMED_SPAWN_GROW_SECONDS) {
                    growScale = zcTamedSpawnGrowScale(grown);
                }

                if (grown >= ZC_TAMED_SPAWN_GROW_SECONDS) this.spawnGrowStartedAt = null;
            }
            const bodyScale = (unit.bodyScale ?? 1) * growScale;
            const scaleX = this.visualBaseScale.x * facing * shakeX * (unit.gateScale ?? 1) * bodyScale;
            const scaleY = this.visualBaseScale.y * shakeY * (unit.gateScale ?? 1) * bodyScale;

            if (scaleX !== this.appliedVisualScaleX || scaleY !== this.appliedVisualScaleY) {
                this.appliedVisualScaleX = scaleX;
                this.appliedVisualScaleY = scaleY;
                this.visualScale.set(scaleX, scaleY, this.visualBaseScale.z);
                this.visualNode.setScale(this.visualScale);
                this.applyOutlineCopyScale(scaleX, scaleY);
            }
            const attacking = unit.battleState === ZCUnitBattleState.Attack;

            const charging = unit.charging === true;

            const moving = unit.battleState === ZCUnitBattleState.Move
                || unit.battleState === ZCUnitBattleState.MoveForward
                || unit.battleState === ZCUnitBattleState.Target;

            const casting = unit.castActionUntil !== undefined && now < unit.castActionUntil
                && unit.battleState !== ZCUnitBattleState.Dead;
            const clip = attacking || charging || castLift > 0 || casting
                ? this.attackClip : moving ? this.moveClip : this.idleClip;
            const attackRestarted = attacking && (unit.completedAttackCount ?? 0) !== this.lastAttackCount;
            this.playClip(clip, attackRestarted);
            this.lastAttackCount = unit.completedAttackCount ?? 0;

            this.applyVisualTint(unit.battleState === ZCUnitBattleState.Dead ? ZCUnitView.TINT_DEAD
                : this.hasFactionArt || unit.owner === ZCOwner.Player ? ZCUnitView.TINT_WHITE : ZCUnitView.TINT_OTHER_PLAYER);
        }

        this.renderOutline(unit);

        this.renderFallback(unit, definition);
    }

    private renderOutline(unit: DeepReadonly<ZCUnitState>): void {
        const copy = this.outlineCopyNode;
        const skeleton = this.outlineCopySkeleton;
        if (!copy || !skeleton) return;
        const isVisible = this.outlineCopyMaterial !== null && this.visualSkeleton !== null
            && unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead;
        if (copy.active !== isVisible) {
            copy.active = isVisible;

            if (isVisible) this.outlineSyncedEpoch = -1;
        }
        if (!isVisible) return;

        if (unit.owner !== this.appliedOutlineCopyOwner) {
            skeleton.color = ZCUnitView.OWNER_EDGE_COLOR[unit.owner];
            this.appliedOutlineCopyOwner = unit.owner;
        }
        this.syncOutlineCopyClip();
    }

    private syncOutlineCopyClip(): void {
        const skeleton = this.outlineCopySkeleton;
        if (!skeleton || !this.currentClip || this.outlineSyncedEpoch === this.outlineClipEpoch) return;
        const entry = skeleton.setAnimation(0, this.currentClip, true);
        if (entry) {
            const mainEntry = this.visualSkeleton ? this.visualSkeleton.getCurrent(0) : null;
            if (mainEntry) entry.trackTime = mainEntry.trackTime;
            this.outlineSyncedEpoch = this.outlineClipEpoch;
        }
    }

    private applyVisualSize(): void {
        const asset = this.visualAssetScale;
        const size = this.visualSize;
        this.visualBaseScale.set(asset.x * size, asset.y * size, asset.z * size);

        this.appliedVisualScaleX = Number.NaN;
        if (this.visualNode) this.visualNode.setScale(this.visualBaseScale);
        this.applyOutlineCopyScale(this.visualBaseScale.x, this.visualBaseScale.y);
    }

    private applyOutlineCopyScale(scaleX: number, scaleY: number): void {
        const copy = this.outlineCopyNode;
        if (!copy) return;
        this.outlineCopyScale.set(
            scaleX * ZCUnitView.OUTLINE_COPY_SCALE,
            scaleY * ZCUnitView.OUTLINE_COPY_SCALE,
            this.visualBaseScale.z
        );
        copy.setScale(this.outlineCopyScale);
    }

    private applySummonAlpha(alpha: number | undefined): void {
        const target = alpha === undefined ? 255 : Math.round(255 * Math.max(0, Math.min(1, alpha)));
        if (target === this.appliedSummonAlpha) return;
        this.appliedSummonAlpha = target;
        const opacity = this.ensureSummonOpacity();
        if (opacity) opacity.opacity = target;
    }

    private ensureSummonOpacity(): UIOpacity | null {
        if (this.summonOpacity && this.summonOpacity.isValid) return this.summonOpacity;
        const host = this.node as unknown as { getComponent?: (type: unknown) => UIOpacity | null };
        if (typeof host.getComponent !== 'function') return null;
        const comp = host.getComponent(UIOpacity);
        if (comp) {
            this.summonOpacity = comp;
            return comp;
        }
        const addFn = (host as Record<string, unknown>)['addComponent'];
        if (typeof addFn === 'function') {
            this.summonOpacity = (addFn as (type: unknown) => UIOpacity).call(host, UIOpacity);
            return this.summonOpacity;
        }
        return null;
    }

    private renderHealthBar(unit: DeepReadonly<ZCUnitState>, definition: Readonly<ZCUnitDefinition>, now: number): void {
        if (unit.defenceBoss === true) {

            this.healthBar.node.active = false;
            this.damageTrail.reset();
            return;
        }
        const width = definition.hero ? this.barWidthHero : this.barWidth;
        const height = this.barHeight;
        if (width !== this.barAppliedWidth || height !== this.barAppliedHeight) {
            this.barAppliedWidth = width;
            this.barAppliedHeight = height;

            const fillWidth = width - this.barFillInset * 2;

            const barSprite = this.healthBar.barSprite;
            if (barSprite) barSprite.node.getComponent(UITransform).setContentSize(fillWidth, this.barFillHeight);
            this.healthBar.node.getComponent(UITransform).setContentSize(width, height);

            if (barSprite) barSprite.node.setPosition(-width / 2 + this.barFillInset, 0, 0);
            this.healthBar.totalLength = fillWidth;

            this.healthBar.totalLength = fillWidth + 1;
            this.healthBar.totalLength = fillWidth;
        }

        const size = this.visualSize * (unit.gateScale ?? 1) * (unit.bodyScale ?? 1);
        const barOffsetY = unit.neutralReinforcement && this.visualSkeleton
            ? this.monsterHeadAtBaseSize * size + ZC_MONSTER_HEALTH_BAR_GAP + height / 2
            : this.barOffsetY * size;
        if (barOffsetY !== this.barAppliedOffsetY) {
            this.healthBar.node.setPosition(0, barOffsetY, 0);
            this.barAppliedOffsetY = barOffsetY;
        }
        if (unit.hp !== this.barAppliedHp || unit.maxHp !== this.barAppliedMaxHp
            || unit.owner !== this.barAppliedOwner) {
            updateHealthBar(this.healthBar, unit.hp, unit.maxHp,
                pickHealthBarFill(unit.owner, this.barFillPlayer, this.barFillEnemy,
                    this.barFillEnemy2, this.barFillEnemy3));
            this.barAppliedHp = unit.hp;
            this.barAppliedMaxHp = unit.maxHp;
            this.barAppliedOwner = unit.owner;
        }

        if (this.observedHp !== null && unit.hp < this.observedHp) this.lastDamagedAt = now;
        this.observedHp = unit.hp;

        this.healthBar.node.active = Number.isFinite(unit.maxHp) && unit.maxHp > 0
            && unit.battleState !== ZCUnitBattleState.Dead
            && isHealthBarVisible(this.lastDamagedAt, now);

        this.damageTrail.render(this.healthBar, healthBarRatio(unit.hp, unit.maxHp), now);
    }

    private renderFallback(unit: DeepReadonly<ZCUnitState>, definition: Readonly<ZCUnitDefinition>): void {

        const key = (this.visualNode ? 1 : 0)
            | (unit.owner === ZCOwner.Player ? 2 : unit.owner === ZCOwner.Enemy ? 4 : unit.owner === ZCOwner.Enemy2 ? 8 : 16)
            | (definition.hero ? 32 : 0)
            | (definition.attackRange > 100 ? 64 : 0)
            | (unit.gateSize === 'enlarge' ? 128 : unit.gateSize === 'shrink' ? 256 : 0);
        const gateScale = unit.gateScale ?? 1;
        if (key === this.fallbackKey && gateScale === this.fallbackGateScale) return;
        this.fallbackKey = key;
        this.fallbackGateScale = gateScale;
        this.sprite.enabled = false;
        this.sprite.spriteFrame = null;
        this.fallback.enabled = this.visualNode === null;
        this.fallbackLabel.enabled = this.visualNode === null;
        if (this.visualNode) return;
        const radius = (definition.hero
            ? ZCUnitView.FALLBACK_RADIUS_HERO : ZCUnitView.FALLBACK_RADIUS_UNIT)
            * (unit.gateScale ?? 1) * (unit.bodyScale ?? 1);
        this.fallback.node.setPosition(0, radius, 0);
        this.fallbackLabel.node.setPosition(0, radius + 1, 0);
        this.fallbackTransform.setContentSize(radius * 2, radius * 2);
        this.fallback.color = ZCUnitView.OWNER_EDGE_COLOR[unit.owner];
        this.fallbackLabel.string = definition.hero ? '将' : definition.attackRange > 100 ? '弓' : '兵';
    }

    private resetVisualTint(): void {
        this.appliedTint = -1;
        this.applyVisualTint(ZCUnitView.TINT_WHITE);
    }

    private applyVisualTint(tint: number): void {
        if (this.appliedTint === tint) return;
        const color = tint === ZCUnitView.TINT_DEAD ? ZCUnitView.UNIT_DEAD_TINT
            : tint === ZCUnitView.TINT_OTHER_PLAYER ? ZCUnitView.OTHER_PLAYER_TINT
                : Color.WHITE;
        this.visualSkeleton.color = color;
        this.appliedTint = tint;
    }

    private playClip(name: string, restart: boolean): void {
        if (!name || (!restart && this.currentClip === name)) return;

        if (this.visualSkeleton.setAnimation(0, name, true)) {
            this.currentClip = name;

            this.outlineClipEpoch++;
        }
    }
}
