import { _decorator, Animation, Color, Component, Graphics, instantiate, Node, Prefab, sp, Sprite, type SpriteFrame, UIOpacity, UIRenderer, UITransform, Vec3 } from 'cc';
import { ZCCombatEvent, ZCProjectileState } from '../model/ZCGameModel';
import { mapToViewX, mapToViewY } from './ZCGameViewUtil';
import { ZCCombatEventType } from '../model/ZCCombatCatalog';
import { zcCombatEffectAnchorOf, zcCombatEffectAnchorPoint, zcCombatEffectLiftY, zcCombatEffectOverlayChild } from './ZCCombatEffectPlacement';
import { zcCombatEffectFlightOf, zcCombatEffectFacingDegrees, zcCombatEffectHeadingDegrees } from '../model/ZCCombatEffectFlight';
import { zcBeamAimLimitPx, zcBeamCoreWidthOf, zcBeamFrame, zcBeamOvershootOf, zcBeamSpecOf, zcBeamStretchOf, zcBeamWidthScaleOf } from './ZCBeamEffect';
import type { IZCBeamSpec } from './ZCBeamEffect';
import { ZC_ICE_SLAM_FRAME_COUNT, zcIceSlamFrame, zcIceSlamHoldSecondsOf, zcIsIceSlamPrefabPath } from '../model/ZCIceSlamFx';
import { zcIceSlamFrameAt, zcIceSlamFrames } from './ZCIceSlamFrames';
import { zcCombatEffectGrowFactor, zcCombatEffectNodeScaleOf, zcCombatEffectSpinDegreesOf, zcCombatEffectSpinOf, zcCombatEffectWobbleOf, zcCombatEffectWobbleScaleOf } from './ZCCombatEffectScale';
import { zcBlendCombatEffectTint, zcCombatEffectTintOf } from './ZCCombatEffectTint';
import { zcMissileTrailOf } from './ZCMissileTrail';
import { zcCombatEffectSlidePoint } from './ZCCombatEffectSlide';
import { zcBezierTangentDegrees, zcBezierXAt, zcBezierYAt, zcBulletDropOffsetPx, zcBulletFlyProgress, zcBulletRainPath } from '../model/ZCProjectileDropCurve';
import { missileLog } from '../ZCMissileSkillDiagnostics';

const { ccclass, property } = _decorator;
const GENERIC_LINE_WIDTH = 3;
const GENERIC_TRAIL_START_X = -14;
const GENERIC_TRAIL_END_X = 4;
const GENERIC_RING_RADIUS = 8;
const GENERIC_RING_GROWTH = 14;
const GENERIC_FADE_RATIO = 0.7;
/** 光束兜底线的颜色：偏青白的激光色，与镭射飞龙那根光束同色系。*/
const BEAM_FALLBACK_COLOR = new Color(150, 240, 255);
/**
 * 弹体 `body` 子节点名。「卡牌常用子弹」prefab 由 `tools/build_card_bullet_fx.py` 统一生成，结构固定为「根 + `body`」。
 * **抖动只改 `body` 的缩放、自转只改 `body` 的旋转**：宿主 scale 已被 `nodeScale / grow / sizeScale` 用掉，宿主 Z 又已被飞行朝向用掉。
 * 找不到这个名字就静默不抖不转。🔴 自转能「绕自身中心」靠的是 prefab 把内容中心补偿到原点（`body._lpos`）。
 */
const BULLET_BODY_NODE_NAME = 'body';

/**
 * 冰山换帧的诊断只喊一次。
 * 这几条都是「每渲染帧都会成立」的条件（帧没到货、找不到 Sprite），逐帧喊会把控制台刷爆、淹掉真正要看的那一行。
 * 🔴 **不再挂在 `ZCDC_LOG_WARNINGS` 后面**：那条开关在正式包里是关的，症状是「一帧不动的占位首帧」而控制台一片安静。
 * 失败诊断本来就该一直开着（一次一条、不逐帧）。
 */
const warnedIceSlam = new Set<string>();
function warnIceSlamOnce(message: string): void {
    if (warnedIceSlam.has(message)) return;
    warnedIceSlam.add(message);
    console.warn(`[冰山陨落] ${message}`);
}

/**
 * 「开始换帧 / 帧真的在推进」各打一行。
 * 只有第一行 ⇒ 换帧代码进去了、但 `now - startedAt` 没往前走；
 * 两行都有 ⇒ 视图侧正常，问题只可能在「写进 sprite 却没渲染」那一层。
 * 每局各一次，正式包里留着（反馈时一行日志胜过一次远程调试）。
 */
let iceSlamTraceStart = false;
let iceSlamTraceAdvance = false;

/** 技能表现优先使用专属 Prefab；渐进加载局在它尚未就绪时使用短暂通用表现。*/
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
    /** 光束类特效的配置（镭射飞龙）；`null` = 走原来的「移动小图」弹道。*/
    private beamSpec: IZCBeamSpec | null = null;
    /** 光束预制体的画布宽度（视图单位）；`scaleX = 长度 / 它`。*/
    private beamCanvasWidth = 0;
 // 旧字段 `beamBaseScaleY` 已删除：池化复用下从 `visual.scale.y` 读取会累乘污染
    //  （第1次 0.7→1.26，第2次复用读到 1.26→2.27，越来越大）。现在 prefab 的 0.7 原始缩放
    //  已 bake 进 `ZCBeamEffect.widthScale`（1.8→1.26），`applyBeamStretch` 直接写绝对值。
    /** 宿主节点上的 `UIOpacity`（懒取）：整棵子树一起淡，预制体有几层都不用逐层改。*/
    private nodeOpacity: UIOpacity | null = null;
    /** 已经 `setAnimation` 过的骨架段名（池化复用下必须复位，见 `initialize`）。*/
    private appliedSpineAnimation = '';
    /** 本预制体里「按阶段开关」的叠层子节点名；`null` = 这份特效没有叠层（一次都不碰）。*/
    private overlayChildName: string | null = null;
    /** 叠层当前是否已点亮；`null` = 本任还没设置过（池化复用后必须重设一遍）。*/
    private appliedOverlayFx: boolean | null = null;
    private readonly genericTint = new Color(255, 229, 148);
    /** 诊断用：本节点对应的特效资源路径（只有 `initialize` 知道）。*/
    private diagEffectPath = '';
    /**
     * 事件级染色覆盖（文明之火 103503）。
     * 文明之火复用灼热地带那张图但要求蓝色，而火焰树妖自己的灼热地带必须保持紫品红 ——
     * 同一 prefab 路径两种颜色，路径表给不出来，只能由事件带进来。
     * `null` ⇒ 回落 `zcCombatEffectTintOf(path)`（绝大多数特效走这一档）。
     */
    private diagEffectTint: [number, number, number] | null = null;
    /**
 * 每个渲染器的**原始色**快照（「飓风要绿色」）。
     *
     * 为什么一定要快照：染色是乘算，如果直接在 `renderer.color` 上反复乘，第二次复用就变成
     * 「绿 × 绿」越乘越黑。这里只在挂上新 prefab 时记一次原始色，之后每次都从它算。
    */
    private readonly tintBaseColor = new Map<UIRenderer, Color>();
    /** 混色用的临时 `Color`（避免每个渲染器 new 一个，每帧分配在热路径上）。*/
    private readonly tintScratch = new Color(255, 255, 255, 255);
    /**
     * 弹体抖动的承载节点与它的**基准缩放**。
     * 🔴 基准必须自己记：抖动是「每帧写绝对值」，读到被上一任改过的 `body.scale` 就会越抖越大
     * （池化复用下同一份 prefab 共用 `visualNode`，`initialize` 根本不会重建它）。
     * 换事件时先把基准写回去、再从干净的节点读。
     */
    private wobbleNode: Node | null = null;
    private wobbleBaseX = 1;
    private wobbleBaseY = 1;
    /** 已绑定基准的事件 id；`-1` = 本任还没绑过。*/
    private wobbleEventId = -1;
 /** 自转已应用的事件 id；`-1` = 本任还没进过自转分支。*/
    private spinEventId = -1;

    initialize(prefab: Prefab | null, allowGeneric = false, effectPrefabPath?: string | null,
        tint?: readonly [number, number, number] | null, trailFrame?: SpriteFrame): void {
        this.trailFrame = trailFrame ?? null;
        this.allowGeneric = allowGeneric && !prefab;
        //  🔴 染色必须在 `mountVisual` 之前定好：那一段末尾会 `applyTint()`，
        //  它同 prefab 复用（灼热地带紫 → 文明之火蓝）时不会重建节点，晚赋值就还是上一任的颜色。
        this.diagEffectTint = tint && tint.length === 3 ? [tint[0], tint[1], tint[2]] : null;
        this.graphics.clear();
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

    /** 特效节点是否已挂载有效的美术节点。*/
    get hasVisual(): boolean {
        return !!(this.visualNode && this.visualNode.isValid);
    }

    /** 渐进加载资源就绪后补挂 prefab。*/
    attachVisualPrefab(prefab: Prefab): void {
        if (this.visualPrefab === prefab && this.hasVisual) return;
        this.resetVisualPlayback();
        if (this.hasVisual) this.visualNode.destroy();
        this.visualNode = null;
        this.tintBaseColor.clear();
        this.visualPrefab = prefab;
        this.mountVisual(prefab);
        // 正式美术接管后，清除 Graphics 中的兜底线。
        if (this.beamCanvasWidth > 0 || this.allowGeneric) {
            this.graphics.clear();
        }
        this.allowGeneric = false;
    }

    private resetVisualPlayback(): void {
        this.restoreWobble();
        this.appliedSpineAnimation = '';
        this.appliedOverlayFx = null;
    }

    /**
     * 把一份美术真挂上去：`initialize` 与 {@link attachVisualPrefab} 共用这一段，
     * 避免两处顺序漂移（建子树 → 写 layer → 取画布宽 → 起播 clip）。
    */
    private mountVisual(prefab: Prefab): void {
        const visual = this.visualNode ?? instantiate(prefab);
        visual.active = this.visualVisible;
        visual.setParent(this.node);
        // 根节点位置不清零：老客户端把特效的摆位偏移压在 prefab 的 `position` 层，转 prefab 时
        // 只带回了 scale/rotZ，那份偏移只能落在根节点的 `_lpos` 上（见
        // outputs/技能特效摆位取证_20260921.md）。清零会把它抹掉 → 特效下陷/悬空。
        // 世界定位仍由宿主 this.node 承担（见 render()），这里只管「相对宿主的摆位」。
        visual.layer = this.node.layer;
        this.visualNode = visual;
        if (this.beamSpec) {
            // 光束预制体的锚点在左端（发射口），所以 `scaleX` 只拉长不两头长。
 // 不复用旧节点的 `scale.y`（池化复用下已被 applyBeamStretch 污染），
            // prefab 原始纵向缩放（0.7）已 bake 进 `ZCBeamEffect.widthScale`。
            this.beamCanvasWidth = visual.getComponent(UITransform)?.contentSize.width ?? 0;
        }
        const animation = visual.getComponent(Animation) ?? visual.getComponentInChildren(Animation);
        const clipName = animation?.defaultClip?.name || animation?.clips?.[0]?.name;
        if (animation && clipName) { animation.stop(); animation.play(clipName); }
 // 诊断5.：美术挂上了、clip 起播了没。要回答的就是「导弹技能播放了没」，
        //  这一行直接回答：prefab 名 / 节点名 / 尺寸 / clip 名 / 有没有动画组件。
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

    /**
     * 按 `ZCCombatEffectTint` 的表给整棵子树叠色。
     * 1. **乘算而不是覆盖**：保留美术调好的明暗层次，只推色相。
     * 2. **原始色只快照一次**：池化复用下 `renderer.color` 是上一任写过的值，直接再乘会越乘越黑。
     * 3. **没登记就复位**：不复位会「绿着出场」（上一任是绿色飓风、这一任是原色龙卷风），症状是「只有第一次是对的」。
     */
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

    /** 把快照过的原始色写回去并清表（换到「不染色」的 prefab 时用）。*/
    private restoreTint(): void {
        if (!this.tintBaseColor.size) return;
        for (const [renderer, base] of this.tintBaseColor) {
            if (renderer.isValid) renderer.color = base;
        }
        this.tintBaseColor.clear();
    }

    /**
     * 入场「由小变大」的缩放系数（椰蛋战士「暴风」100504，需求「生成后由小变大到当前的大小」）。
     * 缓动与钳位都在 `zcCombatEffectGrowFactor`（纯函数、可单测），这里只把「事件年龄」换算出来。
     * 走 `event.startedAt` 而不是节点创建时刻：池化复用下节点寿命比事件长得多，
     * 用节点自身的时间会让第二个复用它的飓风「一上来就是满尺寸」。
     */
    private growFactorOf(event: Readonly<ZCCombatEvent>, now: number): number {
        //  `growFrom` 缺省 ⇒ 当成 0（从看不见长到满），存量逐字不变；给了就是「出生即 N%」。
        return zcCombatEffectGrowFactor(event.growSeconds, now - event.startedAt, event.growFrom);
    }

    /**
     * 按事件给的阶段动画名切骨架动画（鹿神守护 103405 需求 2「播放对应的移动动画」）。
     * 只在名字变化时才 `setAnimation`：它会把播放头拉回 0，每帧调等于把动画钉死在第一帧（小鹿原地抽搐）。
     * 用 `getComponentInChildren`：骨架在子节点 `spine` 上；没有骨架的特效直接跳过。
     * 循环位由事件带 `spineLoop`（缺省 true）：一次性演出循环了就没有「播完」，回池时正好卡在重播帧。
     */
    private applySpineAnimation(clip: string | null | undefined, loop = true): void {
        if (!clip) return;
        const key = loop ? `${clip}\u0001loop` : clip;
        if (key === this.appliedSpineAnimation) return;
        const skeleton = this.visualNode ? this.visualNode.getComponentInChildren(sp.Skeleton) : null;
        if (!skeleton) return;
        this.appliedSpineAnimation = key;
        skeleton.setAnimation(0, clip, loop);
    }

    /**
     * 按阶段点亮 / 熄灭叠层子节点（鹿神守护：火船只在小鹿提速段亮）。
     * 🔴 **点亮之后必须自己起播一次**：`fx_火船` 出厂 `_active = false`，而 `playOnLoad` 只在节点
     * 第一次 onLoad 生效 —— 它压根没被加载过，光把 `active` 打开只会「亮一下就停在序列化那一帧」。
     * 这一段加过、又被整份回退过一次（`zcds-batch62-freeze-deer` ⑥ 当场变红），别再删。
     */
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
        //  循环位 / 帧范围全在 clip 里（`火法师_火船-loop_05-15`，wrapMode = 2），这里只负责「从第 0 帧起播」。
        const animation = child.getComponent(Animation) ?? child.getComponentInChildren(Animation);
        const clip = animation?.defaultClip ?? (animation?.clips && animation.clips[0]);
        if (animation && clip) {
            animation.stop();
            animation.play(clip.name);
        }
    }

    /**
     * 冰山陨落（102403）的三段式换帧。五条断腿各有一道守卫 / 诊断，任何一条断掉都不再是「一帧不动的占位图 + 零日志」：
     * 判据曾是可选的 `event.iceSlamHoldSeconds` ⇒ 现在判**路径**（`zcIsIceSlamPrefabPath`）；`frames` 没到货、找不到 `cc.Sprite`、
     * 帧数 ≠ `ZC_ICE_SLAM_FRAME_COUNT` 各喊一次；时间轴帧数曾取 `frames.length` 与模型常量不一致 ⇒ 改用常量。
     * 换帧走 `zcIceSlamFrame`（纯函数、按已活秒数算）；判据在 `tests/zcds-batch71-ice-slam-ring.test.ts` ③。
     */
    private applyIceSlamFrames(event: Readonly<ZCCombatEvent>, now: number): void {
        const frames = zcIceSlamFrames();
 // 时间轴帧数用**模型那份常量**，不用 `frames.length`。
        //  模型拿它算 `durationSeconds`，视图拿它算「现在第几张」—— 两边必须同一个数，
        //  否则美术补/删一张，停帧窗口就会和区域寿命错开（少一张时 `head` 会跟着变小，
        //  整段尾段提前开播，看着像「停顿没生效」）。
        const count = ZC_ICE_SLAM_FRAME_COUNT;
        //  停顿优先取事件字段，取不到从时长反推 —— 字段是**可选**的，丢了也不该整段不播。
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
        if (!iceSlamTraceStart) {
            iceSlamTraceStart = true;
            console.info(`[冰山陨落] 开始换帧：到货 ${frames.length} 张 / 时间轴 ${count} 帧`
                + ` / 停顿 ${hold.toFixed(2)}s / 事件寿命 ${event.durationSeconds.toFixed(2)}s`);
        }
        if (!iceSlamTraceAdvance && step.index !== 0) {
            iceSlamTraceAdvance = true;
            console.info(`[冰山陨落] 已推进到第 ${step.index} 帧（可见=${step.visible}，`
                + `已活 ${(now - event.startedAt).toFixed(2)}s）`);
        }
        const frame = zcIceSlamFrameAt(step.index);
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
                if (firstRender || this.visualVisible) this.graphics.clear();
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
        if (this.visualNode && this.visualNode.active !== visible) this.visualNode.active = visible;
    }

    private renderGenericEffect(event: Readonly<ZCCombatEvent>, progress: number, firstRender: boolean): void {
        const isProjectile = event.type === ZCCombatEventType.Projectile;
        const hasMissileTrail = isProjectile && this.sprite.enabled;
        if (firstRender || !isProjectile || (this.allowGeneric && !hasMissileTrail)) this.graphics.clear();
        if (this.visualPrefab || !this.allowGeneric || hasMissileTrail) return;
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
        // 闪电链只拉长本地 Y 轴。镜像作用于整个子树，包括叠层。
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
        // 有逻辑弹体就用插值坐标（导弹坐标已含弧线），否则按事件进度补间。
        const headX = projectile ? projectile.previousX + (projectile.x - projectile.previousX) * alpha : event.fromX + (event.toX - event.fromX) * progress;
        const headY = projectile ? projectile.previousY + (projectile.y - projectile.previousY) * alpha : event.fromY + (event.toY - event.fromY) * progress;
        if (this.beamSpec) {
            // 命中定格和超长射线都取目标点，普通光束连到插值弹头。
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
        // 弧高和横向偏移以屏幕像素计，曲线在分轴坐标换算之后计算。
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
            // 瞄准角和可见长度都按屏幕空间计算。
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
                const headX = event.fromX + (event.toX - event.fromX) * progress;
                const headY = event.fromY + (event.toY - event.fromY) * progress;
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

    /**
     * 弹体飞行抖动（毒箭菇 Y 轴 / 大嘴花 X 轴，`1-1.05-0.95-1`）。
     * ① **每帧写绝对值**（`基准 × 倍率`），不在 `body.scale` 上累乘 —— 累乘半秒就撑到几倍；
     * ② **换事件时先把基准写回去再读**：池化复用不重建 `visualNode`，直接读会带上上一任抖到一半的缩放；
     * ③ 只认 `body` 子节点名，存量弹体没有它 ⇒ 一次都不进这条分支。时间基准是 `event.startedAt`。
     */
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

    /**
     * 弹体自转（篮球 / 橄榄球「自身的 Z 轴持续旋转，1 秒 2 圈」）。
     * ① **每帧写绝对值**（由事件已活时间算出的角度），不在 `body.angle` 上累加 —— 累加会因掉帧忽快忽慢；② **换事件先归零再读**。
     * ③ 只认 `body` —— 宿主 Z 是**飞行朝向**，在那儿转会把弹道整条带歪；④ 换「有自转 → 无自转」的事件也要复位。
     */
    private applyBulletSpin(event: Readonly<ZCCombatEvent>, now: number): void {
        const spin = zcCombatEffectSpinOf(event.effectPrefabPath);
        if (this.spinEventId !== event.id) {
            this.restoreSpin();
            this.spinEventId = event.id;
            //  只有登记了自转的弹体才去找 `body`：存量特效连一次 `getChildByName` 都不做。
            if (spin) this.bindWobbleNode();
        }
        if (!spin) return;
        const body = this.wobbleNode;
        if (!body || !body.isValid) return;
        body.setRotationFromEuler(0, 0, zcCombatEffectSpinDegreesOf(spin, now - event.startedAt));
    }

    /** 把 `body` 的旋转写回 0（不解绑节点 —— 抖动与自转共用同一个 `body`）。*/
    private restoreSpin(): void {
        this.spinEventId = -1;
        const body = this.wobbleNode;
        if (!body || !body.isValid) return;
        body.setRotationFromEuler(0, 0, 0);
    }

    /** 找到 `body` 并记下它的基准缩放（此刻节点必须还没被本组件改过）。*/
    private bindWobbleNode(): void {
        const visual = this.visualNode;
        if (!visual?.isValid) return;
        const body = visual.getChildByName(BULLET_BODY_NODE_NAME);
        if (!body) return;
        this.wobbleNode = body;
        this.wobbleBaseX = body.scale.x;
        this.wobbleBaseY = body.scale.y;
    }

    /** 把 `body` 的缩放与旋转写回基准并解绑（换事件 / 重新 initialize 时都要做）。*/
    private restoreWobble(): void {
        const body = this.wobbleNode;
        this.wobbleNode = null;
        this.wobbleEventId = -1;
        //  自转与抖动共用 `body`：解绑时把事件 id 一起归位，否则下一任会以为「已经应用过」。
        this.spinEventId = -1;
        if (!body || !body.isValid) return;
        body.setScale(this.wobbleBaseX, this.wobbleBaseY, 1);
        //  不复位角度就会带着上一任的圈数起转（篮球 630° → 下一颗榴莲斜着出来）。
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

    /**
     * 把光束拉到 `length` 长（正常飞行段 / 命中后的定格淡出共用）。
     * 有美术时拉 `visualNode.scaleX`；美术没加载（或缺 `UITransform` 算不出画布宽）时必须画兜底线 ——
     * 这条分支原来会掉回通用弹道，而 `allowGenericEffects=false` 的关卡里通用弹道也不画
     * ⇒ 整条光束凭空消失、一条错都不报。
     */
    private applyBeamStretch(length: number, skillId: number): void {
        if (!this.beamSpec) return;
        if (this.visualNode && this.beamCanvasWidth > 0) {
            const stretch = zcBeamStretchOf(this.beamSpec, this.beamCanvasWidth, length);
            this.visualNode.setScale(
                stretch.scaleX,
                zcBeamWidthScaleOf(this.beamSpec, skillId),
                1,
            );
            //  画布左侧那段留白（≈5% 宽）推到锚点外面，线条起点才真的落在发射口上。
            this.visualNode.setPosition(stretch.offsetX, 0, 0);
            return;
        }
        this.drawBeamFallback(length, zcBeamCoreWidthOf(this.beamSpec, skillId));
    }

    /**
     * 整体透明度走宿主节点的 `UIOpacity`，而不是逐层改 `Sprite.color`：
     * 光束预制体里有亮芯 + 柔光两层，逐层改会漏；`UIOpacity` 一次级联整棵子树，
     * 兜底的 `Graphics` 线也一起淡（它同样是 `UIRenderer`）。
    */
    private applyOpacity(alpha: number): void {
        const opacity = this.ensureOpacity();
        opacity.opacity = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    }

    private ensureOpacity(): UIOpacity {
        if (this.nodeOpacity && this.nodeOpacity.isValid) return this.nodeOpacity;
        this.nodeOpacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        return this.nodeOpacity;
    }

    /** 复位到全不透明；不新建 `UIOpacity`（没淡出过就不该多挂一个组件）。*/
    private resetOpacity(): void {
        if (this.nodeOpacity && this.nodeOpacity.isValid) this.nodeOpacity.opacity = 255;
    }

    /**
     * 光束美术缺失时的兜底线：沿局部 +X 从发射口画到弹头。 
     * `graphics` 对 projectile 事件只在首帧清一次（见 `render` 开头）， 所以这里必须自己清，否则每帧都会多压一条线上去。
     */
    private drawBeamFallback(length: number, width: number): void {
        this.graphics.clear();
        this.graphics.strokeColor = BEAM_FALLBACK_COLOR;
        this.graphics.lineWidth = width;
        this.graphics.moveTo(0, 0);
        this.graphics.lineTo(length, 0);
        this.graphics.stroke();
    }
}
