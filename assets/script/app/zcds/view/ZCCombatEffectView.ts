import { _decorator, Animation, Color, Component, Graphics, instantiate, Node, Prefab, sp, Sprite, type SpriteFrame, UIOpacity, UIRenderer, UITransform, Vec3 } from 'cc';
import { ZCCombatEvent, ZCProjectileState } from '../model/ZCGameModel';
import { mapToViewX, mapToViewY } from './ZCGameViewUtil';
import { ZCCombatEventType } from '../model/ZCCombatCatalog';
import { zcCombatEffectAnchorOf, zcCombatEffectAnchorPoint, zcCombatEffectLiftY, zcCombatEffectOverlayChild } from './ZCCombatEffectPlacement';
import { zcCombatEffectFlightOf, zcCombatEffectFacingDegrees, zcCombatEffectHeadingDegrees } from '../model/ZCCombatEffectFlight';
import { zcBeamAimLimitPx, zcBeamCoreWidthOf, zcBeamFrame, zcBeamOvershootOf, zcBeamSpecOf, zcBeamStretchOf, zcBeamWidthScaleOf, type IZCBeamSpec } from './ZCBeamEffect';
import { ZC_ICE_SLAM_FRAME_COUNT, zcIceSlamFrame, zcIceSlamHoldSecondsOf, zcIsIceSlamPrefabPath } from '../model/ZCIceSlamFx';
import { zcIceSlamFrameAt, zcIceSlamFrames } from './ZCIceSlamFrames';
import { ZC_WARRIOR_QI_FRAME_COUNT, zcIsWarriorQiPrefabPath, zcWarriorQiFrame } from '../model/ZCWarriorQiFx';
import { zcWarriorQiFrameAt, zcWarriorQiFrames } from './ZCWarriorQiFrames';
import { zcCombatEffectGrowFactor, zcCombatEffectNodeScaleOf, zcCombatEffectSpinDegreesOf, zcCombatEffectSpinOf, zcCombatEffectWobbleOf, zcCombatEffectWobbleScaleOf } from './ZCCombatEffectScale';
import { zcBlendCombatEffectTint, zcCombatEffectTintOf } from './ZCCombatEffectTint';
import { zcMissileTrailOf } from './ZCMissileTrail';
import { zcCombatEffectSlidePoint } from './ZCCombatEffectSlide';
import { zcBezierTangentDegrees, zcBezierXAt, zcBezierYAt, zcBulletDropOffsetPx, zcBulletFlyProgress, zcBulletRainPath } from '../model/ZCProjectileDropCurve';
import { missileLog } from '../ZCMissileSkillDiagnostics';
import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { ZC_EFFECT_COLORS, zcMutableColor } from './ZCTheme';

const { ccclass, property } = _decorator;
const GENERIC_LINE_WIDTH = 3;
const GENERIC_TRAIL_START_X = -14;
const GENERIC_TRAIL_END_X = 4;
const GENERIC_RING_RADIUS = 8;
const GENERIC_RING_GROWTH = 14;
const GENERIC_FADE_RATIO = 0.7;

const BULLET_BODY_NODE_NAME = 'body';

const warnedIceSlam = new Set<string>();
function warnIceSlamOnce(message: string): void {
    if (!ZCDC_LOG_WARNINGS) return;
    if (warnedIceSlam.has(message)) return;
    warnedIceSlam.add(message);
    console.warn(`[冰山陨落] ${message}`);
}

let iceSlamTraceStart = false;
let iceSlamTraceAdvance = false;

function combatEffectFlightSeconds(event: Readonly<ZCCombatEvent>): number {
    const flightSeconds = event.flightSeconds ?? event.durationSeconds;
    return Number.isFinite(flightSeconds) && flightSeconds > 0 ? flightSeconds : 0;
}

@ccclass('ZCCombatEffectView')
export class ZCCombatEffectView extends Component {
    @property({ type: Node })
    spriteNode: Node | null = null;

    @property({ type: Sprite })
    sprite: Sprite | null = null;

    @property({ type: UITransform })
    spriteTransform: UITransform | null = null;

    @property({ type: Graphics })
    graphics: Graphics = null!;

    private trailFrame: SpriteFrame | null = null;
    private visualNode: Node | null = null;
    private visualVisible = true;
    private visualPrefab: Prefab | null = null;
    private renderedEventId = -1;
    private allowGeneric = false;

    private beamSpec: IZCBeamSpec | null = null;

    private beamCanvasWidth = 0;

    private nodeOpacity: UIOpacity | null = null;

    private appliedSpineAnimation = '';

    private overlayChildName: string | null = null;

    private appliedOverlayFx: boolean | null = null;
    private readonly genericTint = zcMutableColor(255, 229, 148, 255);

    private diagEffectPath = '';

    private diagEffectTint: [number, number, number] | null = null;

    private readonly tintBaseColor = new Map<UIRenderer, Color>();

    private readonly tintScratch = zcMutableColor(255, 255, 255, 255);

    private wobbleNode: Node | null = null;
    private wobbleBaseX = 1;
    private wobbleBaseY = 1;

    private wobbleEventId = -1;

    private spinEventId = -1;

    initialize(prefab: Prefab | null, allowGeneric = false, effectPrefabPath?: string | null,
        tint?: readonly [number, number, number] | null, trailFrame?: SpriteFrame): void {
        this.trailFrame = trailFrame ?? null;
        this.allowGeneric = allowGeneric && !prefab;

        this.diagEffectTint = tint && tint.length === 3 ? [tint[0], tint[1], tint[2]] : null;
        this.clearFallbackGraphics();
        this.resetVisualPlayback();
        this.renderedEventId = -1;
        this.visualVisible = true;
        this.overlayChildName = zcCombatEffectOverlayChild(effectPrefabPath);
        this.node.setRotationFromEuler(0, 0, 0);
        this.resetOpacity();
        if (this.visualPrefab !== prefab || !this.visualNode || !this.visualNode.isValid) {
            if (this.visualNode && this.visualNode.isValid) {
                this.visualNode.destroy();
            }
            this.visualNode = null;
            this.tintBaseColor.clear();
        }
        this.visualPrefab = prefab;
        this.beamSpec = zcBeamSpecOf(effectPrefabPath);
        this.beamCanvasWidth = 0;
        this.diagEffectPath = effectPrefabPath ?? '';
        if (!prefab && this.diagEffectPath.includes('导弹')) {
            missileLog('视图', `initialize 取不到 prefab：${this.diagEffectPath}`
                + `（allowGeneric=${allowGeneric} ⇒ ${this.allowGeneric ? '画通用短线' : '什么都不画'}）`);
        }
        if (!prefab) return;
        this.mountVisual(prefab);
    }

    get hasVisual(): boolean {
        return !!(this.visualNode && this.visualNode.isValid);
    }

    attachVisualPrefab(prefab: Prefab): void {
        if (this.visualPrefab === prefab && this.hasVisual) return;
        this.resetVisualPlayback();
        if (this.hasVisual) this.visualNode.destroy();
        this.visualNode = null;
        this.tintBaseColor.clear();
        this.visualPrefab = prefab;
        this.mountVisual(prefab);

        if (this.beamCanvasWidth > 0 || this.allowGeneric) {
            this.clearFallbackGraphics();
        }
        this.allowGeneric = false;
    }

    private resetVisualPlayback(): void {
        this.restoreWobble();
        this.appliedSpineAnimation = '';
        this.appliedOverlayFx = null;
    }

    private mountVisual(prefab: Prefab): void {
        const visual = this.visualNode ?? instantiate(prefab);
        visual.active = this.visualVisible;
        visual.setParent(this.node);

        visual.layer = this.node.layer;
        this.visualNode = visual;
        if (this.beamSpec) {

            this.beamCanvasWidth = visual.getComponent(UITransform)?.contentSize.width ?? 0;
        }
        const animation = visual.getComponent(Animation) ?? visual.getComponentInChildren(Animation);
        const clipName = animation?.defaultClip?.name || animation?.clips?.[0]?.name;
        if (animation && clipName) { animation.stop(); animation.play(clipName); }

        if (this.diagEffectPath.includes('导弹')) {
            const size = visual.getComponent(UITransform)?.contentSize;
            missileLog('视图', `挂载美术 ${this.diagEffectPath}`
                + ` | prefab=${prefab.name} visual=${visual.name} active=${visual.active}`
                + ` scale=(${visual.scale.x.toFixed(3)},${visual.scale.y.toFixed(3)})`
                + ` 画布=${size ? `${size.width}x${size.height}` : '无'}`
                + ` 动画组件=${animation ? '有' : '无'} clip=${clipName ?? '无'}`
                + ` 播放=${animation && clipName ? '已 play' : '未播放'}`);
        }
        this.applyTint();
    }

    private applyTint(): void {
        const visual = this.visualNode;
        if (!visual?.isValid) {
            this.tintBaseColor.clear();
            return;
        }
        const tint = this.diagEffectTint ?? zcCombatEffectTintOf(this.diagEffectPath);
        if (!tint) {
            this.restoreTint();
            return;
        }
        const renderers = visual.getComponentsInChildren(UIRenderer);
        let rebuild = renderers.length !== this.tintBaseColor.size;
        if (!rebuild) {
            for (const renderer of renderers) {
                if (this.tintBaseColor.has(renderer)) continue;
                rebuild = true;
                break;
            }
        }
        if (rebuild) {
            this.tintBaseColor.clear();
            for (const renderer of renderers) this.tintBaseColor.set(renderer, renderer.color.clone());
        }
        for (const [renderer, base] of this.tintBaseColor) {
            if (!renderer.isValid) continue;
            const [red, green, blue] = zcBlendCombatEffectTint([base.r, base.g, base.b], tint);
            this.tintScratch.set(red, green, blue, base.a);
            renderer.color = this.tintScratch;
        }
    }

    private restoreTint(): void {
        if (!this.tintBaseColor.size) return;
        for (const [renderer, base] of this.tintBaseColor) {
            if (renderer.isValid) renderer.color = base;
        }
        this.tintBaseColor.clear();
    }

    private growFactorOf(event: Readonly<ZCCombatEvent>, now: number): number {

        return zcCombatEffectGrowFactor(event.growSeconds, now - event.startedAt, event.growFrom);
    }

    private applySpineAnimation(clip: string | null | undefined, loop = true): void {
        if (!clip) return;
        const key = loop ? `${clip}\u0001loop` : clip;
        if (key === this.appliedSpineAnimation) return;
        const skeleton = this.visualNode ? this.visualNode.getComponentInChildren(sp.Skeleton) : null;
        if (!skeleton) return;
        this.appliedSpineAnimation = key;
        skeleton.setAnimation(0, clip, loop);
    }

    private applyOverlayFx(active: boolean | undefined): void {
        const name = this.overlayChildName;
        if (!name) return;
        const wanted = active === true;
        if (wanted === this.appliedOverlayFx) return;
        const child = this.visualNode ? this.visualNode.getChildByName(name) : null;
        if (!child) return;
        this.appliedOverlayFx = wanted;
        child.active = wanted;
        if (!wanted) return;

        const animation = child.getComponent(Animation) ?? child.getComponentInChildren(Animation);
        const clip = animation?.defaultClip ?? (animation?.clips && animation.clips[0]);
        if (animation && clip) {
            animation.stop();
            animation.play(clip.name);
        }
    }

    private applyIceSlamFrames(event: Readonly<ZCCombatEvent>, now: number): void {
        const frames = zcIceSlamFrames();

        const count = ZC_ICE_SLAM_FRAME_COUNT;

        const hold = zcIceSlamHoldSecondsOf(event.iceSlamHoldSeconds, event.durationSeconds);
        const step = zcIceSlamFrame(count, now - event.startedAt, hold);
        const sprite = this.visualNode
            ? (this.visualNode.getComponent(Sprite) ?? this.visualNode.getComponentInChildren(Sprite))
            : null;
        if (!sprite) {
            warnIceSlamOnce('prefab 上找不到 cc.Sprite，换帧无处可写（美术骨架被改了？）');
            return;
        }
        if (!frames.length) {
            warnIceSlamOnce('序列帧一张都没到货（ZC_ICE_SLAM_ART_ROOT 加载失败 / 资源计划没收到）');
            sprite.enabled = false;
            return;
        }
        if (frames.length !== count) {
            warnIceSlamOnce(`序列帧 ${frames.length} 张 ≠ 常量 ${count}`
                + '（停帧下标按目录排序算，少一张就提前进尾段）');
        }
        if (!iceSlamTraceStart && ZCDC_LOG_DIAGNOSTICS) {
            iceSlamTraceStart = true;
            console.info(`[冰山陨落] 开始换帧：到货 ${frames.length} 张 / 时间轴 ${count} 帧`
                + ` / 停顿 ${hold.toFixed(2)}s / 事件寿命 ${event.durationSeconds.toFixed(2)}s`);
        }
        if (!iceSlamTraceAdvance && step.index !== 0 && ZCDC_LOG_DIAGNOSTICS) {
            iceSlamTraceAdvance = true;
            console.info(`[冰山陨落] 已推进到第 ${step.index} 帧（可见=${step.visible}，`
                + `已活 ${(now - event.startedAt).toFixed(2)}s）`);
        }
        const frame = zcIceSlamFrameAt(step.index);
        if (frame) sprite.spriteFrame = frame;
        sprite.enabled = step.visible;
    }

    private applyWarriorQiFrames(event: Readonly<ZCCombatEvent>, now: number): void {
        const sprite = this.visualNode
            ? (this.visualNode.getComponent(Sprite) ?? this.visualNode.getComponentInChildren(Sprite))
            : null;
        if (!sprite) return;
        if (!zcWarriorQiFrames().length) {
            sprite.enabled = false;
            return;
        }
        const step = zcWarriorQiFrame(
            ZC_WARRIOR_QI_FRAME_COUNT, now - event.startedAt, combatEffectFlightSeconds(event));
        const frame = zcWarriorQiFrameAt(step.index);
        if (frame) sprite.spriteFrame = frame;
        sprite.enabled = step.visible;
    }

    render(event: Readonly<ZCCombatEvent>, now: number, projectile?: Readonly<ZCProjectileState>, alpha = 1): void {
        const firstRender = this.renderedEventId !== event.id;
        if (firstRender) {
            this.renderedEventId = event.id;
            this.sprite.spriteFrame = null;
            this.sprite.enabled = false;
            this.spriteNode.setPosition(Vec3.ZERO);
            this.spriteNode.setScale(Vec3.ONE);
            this.spriteNode.setRotationFromEuler(0, 0, 0);
        }

        const isProjectile = event.type === ZCCombatEventType.Projectile;
        if (firstRender && isProjectile && !this.beamSpec) this.applyMissileTrail(event.effectPrefabPath);
        const flySeconds = event.flyInSeconds ?? 0;
        const flyingIn = flySeconds > 0 && event.flyFromX !== undefined && event.flyFromY !== undefined;
        let flyProgress: number | null = null;
        if (!isProjectile && flyingIn) {
            const t = zcBulletFlyProgress(now - event.startedAt, flySeconds);
            if (t >= 1) {
                if (firstRender || this.visualVisible) this.clearFallbackGraphics();
                this.setVisualVisible(false);
                return;
            }
            flyProgress = t;
        }

        const progress = Math.max(0, Math.min(1, (now - event.startedAt) / event.durationSeconds));
        this.renderGenericEffect(event, progress, firstRender);
        this.setVisualVisible(true);
        this.applySpineAnimation(event.spineAnimation, event.spineLoop !== false);
        this.applyOverlayFx(event.overlayFx);
        this.applyBulletWobble(event, now);
        this.applyBulletSpin(event, now);
        if (zcIsIceSlamPrefabPath(event.effectPrefabPath)) this.applyIceSlamFrames(event, now);
        if (zcIsWarriorQiPrefabPath(event.effectPrefabPath)) this.applyWarriorQiFrames(event, now);
        this.applyHostAppearance(event, now, projectile);

        if (isProjectile) {
            this.renderProjectile(event, progress, projectile, alpha);
        } else if (flyProgress !== null) {
            this.renderFlyIn(event, flyProgress);
        } else {
            this.renderGrounded(event, now, progress);
        }
    }

    private setVisualVisible(visible: boolean): void {
        this.visualVisible = visible;
        if (this.visualNode) this.visualNode.active = visible;
    }

    private renderGenericEffect(event: Readonly<ZCCombatEvent>, progress: number, firstRender: boolean): void {
        const isProjectile = event.type === ZCCombatEventType.Projectile;
        const hasMissileTrail = isProjectile && this.sprite.enabled;
        if (this.visualPrefab || !this.allowGeneric || hasMissileTrail) {
            if (firstRender || !isProjectile || this.graphics.enabled) {
                this.clearFallbackGraphics();
            }
            return;
        }
        this.graphics.enabled = true;
        this.graphics.clear();
        this.genericTint.a = Math.round(255 * (1 - progress * GENERIC_FADE_RATIO));
        this.graphics.strokeColor = this.genericTint;
        this.graphics.lineWidth = GENERIC_LINE_WIDTH;
        if (isProjectile) {
            this.graphics.moveTo(GENERIC_TRAIL_START_X, 0);
            this.graphics.lineTo(GENERIC_TRAIL_END_X, 0);
        } else {
            this.graphics.circle(0, 0, GENERIC_RING_RADIUS + GENERIC_RING_GROWTH * progress);
        }
        this.graphics.stroke();
    }

    private applyHostAppearance(
        event: Readonly<ZCCombatEvent>,
        now: number,
        projectile?: Readonly<ZCProjectileState>,
    ): void {
        const nodeScale = zcCombatEffectNodeScaleOf(event.effectPrefabPath);
        const growFactor = this.growFactorOf(event, now);
        const sizeScale = (event.type === ZCCombatEventType.Projectile ? projectile?.sizeScale : undefined) ?? 1;
        const eventScale = event.effectScale ?? 1;
        const axisScale = event.stretchAlongAxis ?? 1;
        const flipSign = event.flipX === true ? -1 : 1;

        const uniformScale = nodeScale * growFactor * sizeScale * eventScale;
        this.node.setScale(uniformScale * flipSign, uniformScale * axisScale, 1);
        if (event.beamHold) return;
        if (event.effectAlpha !== undefined) this.applyOpacity(event.effectAlpha);
        else this.resetOpacity();
    }

    private renderProjectile(
        event: Readonly<ZCCombatEvent>,
        progress: number,
        projectile: Readonly<ZCProjectileState> | undefined,
        alpha: number,
    ): void {

        const headX = projectile ? projectile.previousX + (projectile.x - projectile.previousX) * alpha : event.fromX + (event.toX - event.fromX) * progress;
        const headY = projectile ? projectile.previousY + (projectile.y - projectile.previousY) * alpha : event.fromY + (event.toY - event.fromY) * progress;
        if (this.beamSpec) {

            const useTarget = event.beamHold || zcBeamOvershootOf(this.beamSpec, event.skillId) > 0;
            const toX = useTarget ? event.toX : headX;
            const toY = useTarget ? event.toY : headY;
            const frame = zcBeamFrame(
                { x: mapToViewX(event.fromX), y: mapToViewY(event.fromY) },
                { x: mapToViewX(toX), y: mapToViewY(toY) },
                this.beamSpec,
                event.skillId,
            );
            this.applyHostPose(frame.x, frame.y, frame.angleDegrees);
            this.applyBeamStretch(frame.length, event.skillId);
            if (event.beamHold) this.applyOpacity(1 - progress);
            return;
        }
        const liftY = zcCombatEffectLiftY(event.effectPrefabPath);
        const flight = zcCombatEffectFlightOf(event.effectPrefabPath);
        this.applyHostPose(mapToViewX(headX), mapToViewY(headY) + liftY, zcCombatEffectFacingDegrees(
            this.trajectoryDegrees(event),
            flight,
        ));
    }

    private renderFlyIn(event: Readonly<ZCCombatEvent>, t: number): void {
        const landX = event.flyToX ?? event.toX;
        const landY = event.flyToY ?? event.toY;

        const path = zcBulletRainPath(
            mapToViewX(event.flyFromX), mapToViewY(event.flyFromY),
            mapToViewX(landX), mapToViewY(landY),
            event.flyArcPx ?? 0,
            event.flySwayPx ?? 0,
        );
        this.applyHostPose(
            zcBezierXAt(path, t),
            zcBezierYAt(path, t) + (event.visualLiftPx ?? 0),
            zcCombatEffectFacingDegrees(zcBezierTangentDegrees(path, t), zcCombatEffectFlightOf(event.effectPrefabPath)),
        );
    }

    private renderGrounded(event: Readonly<ZCCombatEvent>, now: number, progress: number): void {
        const aimAtX = event.aimAtX;
        const aimAtY = event.aimAtY;
        const hasAim = aimAtX !== undefined && aimAtY !== undefined;
        let angle = event.angleDegrees ?? 0;
        if (hasAim) {

            const dx = mapToViewX(aimAtX - event.fromX);
            const dy = mapToViewY(aimAtY - event.fromY);
            angle = event.angleDegrees ?? Math.atan2(dy, dx) * 180 / Math.PI;
            const limit = zcBeamAimLimitPx(event.radius, angle, mapToViewX(1), mapToViewY(1));
            this.applyBeamStretch(Math.min(Math.hypot(dx, dy), limit), event.skillId);
        } else if (event.angleDegrees === undefined) {
            angle = zcCombatEffectHeadingDegrees(
                mapToViewX(event.toX - event.fromX),
                mapToViewY(event.toY - event.fromY),
                event.effectPrefabPath,
            ) ?? 0;
        }

        if (event.type === ZCCombatEventType.Melee) {
            const flight = zcCombatEffectFlightOf(event.effectPrefabPath);
            if (flight) {

                const flightSeconds = combatEffectFlightSeconds(event);
                const elapsed = Math.max(0, now - event.startedAt);
                const flyProgress = flightSeconds > 0 ? Math.max(0, Math.min(1, elapsed / flightSeconds)) : 1;
                const headX = event.fromX + (event.toX - event.fromX) * flyProgress;
                const headY = event.fromY + (event.toY - event.fromY) * flyProgress;
                this.applyHostPose(mapToViewX(headX), mapToViewY(headY) + (event.visualLiftPx ?? 0),
                    zcCombatEffectFacingDegrees(this.trajectoryDegrees(event), flight));
            } else {
                const anchor = zcCombatEffectAnchorOf(event.effectPrefabPath);
                const point = zcCombatEffectAnchorPoint(event, anchor);
                this.applyHostPose(mapToViewX(point.x), mapToViewY(point.y), angle);
            }
            return;
        }

        const dropPx = zcBulletDropOffsetPx(event.dropFromPx ?? 0, progress);
        const slide = zcCombatEffectSlidePoint(event, now);
        this.applyHostPose(mapToViewX(slide.x), mapToViewY(slide.y) + (event.visualLiftPx ?? 0) + dropPx, angle);
    }

    private trajectoryDegrees(event: Readonly<ZCCombatEvent>): number {
        return Math.atan2(mapToViewY(event.toY - event.fromY), mapToViewX(event.toX - event.fromX)) * 180 / Math.PI;
    }

    private applyHostPose(x: number, y: number, angle: number): void {
        this.node.setPosition(x, y, 0);
        this.node.setRotationFromEuler(0, 0, angle);
    }

    private applyBulletWobble(event: Readonly<ZCCombatEvent>, now: number): void {
        if (this.wobbleEventId !== event.id) {
            this.restoreWobble();
            this.wobbleEventId = event.id;
            const wobble = zcCombatEffectWobbleOf(event.effectPrefabPath);
            if (wobble) this.bindWobbleNode();
        }
        const body = this.wobbleNode;
        if (!body || !body.isValid) return;
        const wobble = zcCombatEffectWobbleOf(event.effectPrefabPath);
        if (!wobble) return;
        const [scaleX, scaleY] = zcCombatEffectWobbleScaleOf(wobble, now - event.startedAt);
        body.setScale(this.wobbleBaseX * scaleX, this.wobbleBaseY * scaleY, 1);
    }

    private applyBulletSpin(event: Readonly<ZCCombatEvent>, now: number): void {
        const spin = zcCombatEffectSpinOf(event.effectPrefabPath);
        if (this.spinEventId !== event.id) {
            this.restoreSpin();
            this.spinEventId = event.id;

            if (spin) this.bindWobbleNode();
        }
        if (!spin) return;
        const body = this.wobbleNode;
        if (!body || !body.isValid) return;
        body.setRotationFromEuler(0, 0, zcCombatEffectSpinDegreesOf(spin, now - event.startedAt));
    }

    private restoreSpin(): void {
        this.spinEventId = -1;
        const body = this.wobbleNode;
        if (!body || !body.isValid) return;
        body.setRotationFromEuler(0, 0, 0);
    }

    private bindWobbleNode(): void {
        const visual = this.visualNode;
        if (!visual?.isValid) return;
        const body = visual.getChildByName(BULLET_BODY_NODE_NAME);
        if (!body) return;
        this.wobbleNode = body;
        this.wobbleBaseX = body.scale.x;
        this.wobbleBaseY = body.scale.y;
    }

    private restoreWobble(): void {
        const body = this.wobbleNode;
        this.wobbleNode = null;
        this.wobbleEventId = -1;

        this.spinEventId = -1;
        if (!body || !body.isValid) return;
        body.setScale(this.wobbleBaseX, this.wobbleBaseY, 1);

        body.setRotationFromEuler(0, 0, 0);
    }

    private applyMissileTrail(prefabPath: string | null | undefined): void {
        const frame = this.trailFrame;
        if (!frame) return;
        const spec = zcMissileTrailOf(prefabPath);
        if (!spec) return;

        this.sprite.trim = false;
        this.sprite.spriteFrame = frame;
        this.spriteTransform.setContentSize(spec.length, spec.rootHalfWidth * 2);
        this.spriteNode.setPosition(spec.startX - spec.length / 2, 0, 0);
        this.sprite.enabled = true;
    }

    private applyBeamStretch(length: number, skillId: number): void {
        if (!this.beamSpec) return;
        if (this.visualNode && this.beamCanvasWidth > 0) {
            const stretch = zcBeamStretchOf(this.beamSpec, this.beamCanvasWidth, length);
            this.visualNode.setScale(
                stretch.scaleX,
                zcBeamWidthScaleOf(this.beamSpec, skillId),
                1,
            );

            this.visualNode.setPosition(stretch.offsetX, 0, 0);
            return;
        }
        this.drawBeamFallback(length, zcBeamCoreWidthOf(this.beamSpec, skillId));
    }

    private applyOpacity(alpha: number): void {
        const opacity = this.ensureOpacity();
        opacity.opacity = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    }

    private ensureOpacity(): UIOpacity {
        if (this.nodeOpacity && this.nodeOpacity.isValid) return this.nodeOpacity;
        this.nodeOpacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        return this.nodeOpacity;
    }

    private resetOpacity(): void {
        if (this.nodeOpacity && this.nodeOpacity.isValid) this.nodeOpacity.opacity = 255;
    }

    private clearFallbackGraphics(): void {
        this.graphics.clear();
        this.graphics.enabled = false;
    }

    private drawBeamFallback(length: number, width: number): void {
        this.graphics.enabled = true;
        this.graphics.clear();
        this.graphics.strokeColor = ZC_EFFECT_COLORS.beamFallback;
        this.graphics.lineWidth = width;
        this.graphics.moveTo(0, 0);
        this.graphics.lineTo(length, 0);
        this.graphics.stroke();
    }
}
