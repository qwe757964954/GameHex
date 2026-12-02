import { _decorator, Animation, Color, Component, Graphics, instantiate, Node, Prefab, sp, Sprite, UIOpacity, UIRenderer, UITransform, Vec3 } from 'cc';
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
import { zcMissileTrailOf, zcMissileTrailQuads } from './ZCMissileTrail';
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
 * 弹体 `body` 子节点名（2026-11-26 第 57 批）。
 *
 * 「卡牌常用子弹」那几份 prefab 由 `tools/build_card_bullet_fx.py` 统一生成，
 * 结构固定为「根 + `body`」；**抖动只改 `body` 的缩放、自转只改 `body` 的旋转**，都不动宿主 ——
 * 宿主 scale 已经被 `nodeScale / grow / sizeScale / effectScale` 用掉了，
 * 宿主 Z 又已经被飞行朝向用掉了（在那里再转会把弹道带歪）。
 * 找不到这个名字就静默不抖不转（存量弹体一根都不是这个结构）。
 *
 * 🔴 自转能「绕自身中心」而不是甩着转，靠的是 prefab 把内容中心补偿到原点（`body._lpos`）。
 */
const BULLET_BODY_NODE_NAME = 'body';

/**
 * 冰山换帧的诊断只喊一次。
 *
 * 这几条都是「每渲染帧都会成立」的条件（帧没到货、找不到 Sprite），逐帧喊会把控制台刷爆、
 * 反而让真正要看的那一行淹掉；而同一条毛病一旦出现就不会自己好，喊一次足够定位。
 *
 * 🔴 2026-11-30 第 71 批：**不再挂在 `ZCDC_LOG_WARNINGS` 后面**。
 * 用户已经为「序列帧不播」报了三次，前两轮补的三道守卫一条日志都没打出来 ——
 * 因为那条开关在正式包里是关的：症状是「一帧不动的占位首帧」，而控制台一片安静，
 * 只能靠猜。失败诊断本来就该一直开着（一次一条、不逐帧），这不是调试输出。
 */
const warnedIceSlam = new Set<string>();
function warnIceSlamOnce(message: string): void {
    if (warnedIceSlam.has(message)) return;
    warnedIceSlam.add(message);
    console.warn(`[冰山陨落] ${message}`);
}

/**
 * 「开始换帧 / 帧真的在推进」各打一行（2026-11-30 第 71 批）。
 *
 * 这两行回答的是完全不同的两件事，缺谁都定不了位：
 *  · 只有第一行 ⇒ 换帧代码进去了、但 `now - startedAt` 没往前走（或一直停在前段第 0 张）；
 *  · 两行都有 ⇒ 视图侧完全正常，问题只可能在「写进 sprite 却没渲染」那一层。
 *
 * 每局各一次，正式包里留着（用户反馈时一行日志胜过一次远程调试）；定位完要删也安全。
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

    private visualNode: Node | null = null;
    private visualPrefab: Prefab | null = null;
    private renderedEventId = -1;
    private allowGeneric = false;
    /** 光束类特效的配置（镭射飞龙）；`null` = 走原来的「移动小图」弹道。*/
    private beamSpec: IZCBeamSpec | null = null;
    /** 光束预制体的画布宽度（视图单位）；`scaleX = 长度 / 它`。*/
    private beamCanvasWidth = 0;
    //  2026-11-03：原 `beamBaseScaleY` 已被移除。池化复用下从 `visual.scale.y` 读取会累乘污染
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
     * 事件级染色覆盖（2026-11-23 第 43 批文明之火 103503）。
     *
     * 文明之火复用灼热地带那张图但要求蓝色，而火焰树妖自己的灼热地带必须保持紫品红 ——
     * 同一个 prefab 路径两种颜色，路径表给不出来，只能由事件带进来。
     * `null` ⇒ 回落 `zcCombatEffectTintOf(path)`（绝大多数特效走这一档）。
     */
    private diagEffectTint: [number, number, number] | null = null;
    /**
     * 每个渲染器的**原始色**快照（2026-11-18 第 17 批「飓风要绿色」）。
     *
     * 为什么一定要快照：染色是乘算，如果直接在 `renderer.color` 上反复乘，第二次复用就变成
     * 「绿 × 绿」越乘越黑。这里只在挂上新 prefab 时记一次原始色，之后每次都从它算。
    */
    private readonly tintBaseColor = new Map<UIRenderer, Color>();
    /** 混色用的临时 `Color`（避免每个渲染器 new 一个，每帧分配在热路径上）。*/
    private readonly tintScratch = new Color(255, 255, 255, 255);
    /**
     * 弹体抖动的承载节点与它的**基准缩放**（2026-11-26 第 57 批）。
     *
     * 🔴 基准必须自己记：抖动是「每帧写绝对值」，读到被上一任改过的 `body.scale`
     * 就会越抖越大（池化复用下同一份 prefab 共用同一个 `visualNode`，
     * `initialize` 根本不会重建它）。所以换事件时先把基准写回去、再从干净的节点读。
     */
    private wobbleNode: Node | null = null;
    private wobbleBaseX = 1;
    private wobbleBaseY = 1;
    /** 已绑定基准的事件 id；`-1` = 本任还没绑过。*/
    private wobbleEventId = -1;
    /** 自转已应用的事件 id；`-1` = 本任还没进过自转分支（2026-11-30 第 65 批）。*/
    private spinEventId = -1;

    initialize(prefab: Prefab | null, allowGeneric = false, effectPrefabPath?: string | null,
        tint?: readonly [number, number, number] | null): void {
        this.allowGeneric = allowGeneric && !prefab;
        //  🔴 染色必须在 `mountVisual` 之前定好：那一段末尾会 `applyTint()`，
        //  它同 prefab 复用（灼热地带紫 → 文明之火蓝）时不会重建节点，晚赋值就还是上一任的颜色。
        this.diagEffectTint = tint && tint.length === 3 ? [tint[0], tint[1], tint[2]] : null;
        this.graphics.clear();
        //  上一任的抖动必须还原：同一个 prefab 复用同一个 `visualNode`，
        //  不还原就会带着「抖到 0.97」的缩放进入下一任（而且是永久偏小）。
        this.restoreWobble();
        this.renderedEventId = -1;
        this.appliedSpineAnimation = '';
        this.overlayChildName = zcCombatEffectOverlayChild(effectPrefabPath);
        this.appliedOverlayFx = null;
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
        if (this.visualPrefab === prefab && this.visualNode && this.visualNode.isValid) return;
        if (this.visualNode && this.visualNode.isValid) {
            this.visualNode.destroy();
        }
        this.visualNode = null;
        this.visualPrefab = prefab;
        this.mountVisual(prefab);
    }

    /**
     * 把一份美术真挂上去：`initialize` 与 {@link attachVisualPrefab} 共用这一段，
     * 避免两处顺序漂移（建子树 → 写 layer → 取画布宽 → 起播 clip）。
    */
    private mountVisual(prefab: Prefab): void {
        const visual = this.visualNode ?? instantiate(prefab);
        visual.setParent(this.node);
        // 根节点位置不清零：老客户端把特效的摆位偏移压在 prefab 的 `position` 层，转 prefab 时
        // 只带回了 scale/rotZ，那份偏移只能落在根节点的 `_lpos` 上（见
        // outputs/技能特效摆位取证_20260921.md）。清零会把它抹掉 → 特效下陷/悬空。
        // 世界定位仍由宿主 this.node 承担（见 render()），这里只管「相对宿主的摆位」。
        visual.layer = this.node.layer;
        visual.active = true;
        this.visualNode = visual;
        if (this.beamSpec) {
            // 光束预制体的锚点在左端（发射口），所以 `scaleX` 只拉长不两头长。
            // 2026-11-03：不复用旧节点的 `scale.y`（池化复用下已被 applyBeamStretch 污染），
            // prefab 原始纵向缩放（0.7）已 bake 进 `ZCBeamEffect.widthScale`。
            this.beamCanvasWidth = visual.getComponent(UITransform)?.contentSize.width ?? 0;
        }
        const animation = visual.getComponent(Animation) ?? visual.getComponentInChildren(Animation);
        const clipName = animation?.defaultClip?.name || animation?.clips?.[0]?.name;
        if (animation && clipName) { animation.stop(); animation.play(clipName); }
        //  诊断5.：美术挂上了、clip 起播了没。用户问的就是「导弹技能播放了没」，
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
     * 按 `ZCCombatEffectTint` 的表给整棵子树叠色（2026-11-18 第 17 批）。
     *
     * 三条口径：
     *  1. **乘算而不是覆盖**：保留美术调好的明暗层次，只推色相（见 `ZCCombatEffectTint`）。
     *  2. **原始色只快照一次**：池化复用下 `renderer.color` 是上一任写过的值，直接再乘会越乘越黑。
     *  3. **没登记就复位**：同一张池里借出来的节点可能上一任是绿色飓风、这一任是原色的龙卷风，
     *     不复位就会「绿着出场」—— 症状是「只有第一次是对的」。
    */
    private applyTint(): void {
        const visual = this.visualNode;
        if (!visual?.isValid) {
            this.tintBaseColor.clear();
            return;
        }
        //  2026-11-18：**没登记过染色的 prefab 直接走人**（占绝大多数）。
        //  两个作用：省掉一次全子树遍历；更关键的是无引擎的视图夹具（`zcds-progressive-art` /
        //  `zcds-render-performance` 里的假节点只有 `isValid` / `children`）连
        //  `getComponentsInChildren` 都没有 ⇒ 先判 tint 再判方法，夹具路径一次都不碰它。
        const tint = this.diagEffectTint ?? zcCombatEffectTintOf(this.diagEffectPath);
        if (!tint) {
            //  先从上一任的染色里退回来再清表：池化复用下同一个 visual 节点会换 prefab，
            //  不还原就等于「染过绿的飓风借给别的特效用，还是绿的」。
            this.restoreTint();
            return;
        }
        const probe = visual as unknown as { getComponentsInChildren?: unknown };
        if (typeof probe.getComponentsInChildren !== 'function') {
            this.tintBaseColor.clear();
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
     * 入场「由小变大」的缩放系数（2026-11-07 椰蛋战士「暴风」100504）。
     *
     * 需求：「生成后由小变大到当前的大小」。缓动与钳位都在 `zcCombatEffectGrowFactor`（纯函数、可单测），
     * 这里只负责把「事件年龄」换算出来。
     *
     * 走 `event.startedAt` 而不是节点创建时刻：池化复用下节点寿命比事件长得多，
     * 用节点自身的时间会让第二个复用它的飓风「一上来就是满尺寸」。
    */
    private growFactorOf(event: Readonly<ZCCombatEvent>, now: number): number {
        //  `growFrom` 缺省 ⇒ 当成 0（从看不见长到满），存量逐字不变；给了就是「出生即 N%」。
        return zcCombatEffectGrowFactor(event.growSeconds, now - event.startedAt, event.growFrom);
    }

    /**
     * 按事件给的阶段动画名切骨架动画（2026-11-07 鹿神守护 103405 需求 2「播放对应的移动动画」）。
     *
     * 只在名字变化时才 `setAnimation`：它会把播放头拉回 0，每帧调一次等于把动画钉死在
     * 第一帧 —— 小鹿会原地抽搐而不是走路。
     *
     * 用 `getComponentInChildren`：鹿神守护那份预制的骨架在子节点 `spine` 上，根节点只有一个
     * UITransform。没有骨架的特效（磁电菇 / 雷弹那一类）直接跳过，不会被这条影响。
     *
     * 循环位（2026-11-25 第 47 批）：原来硬编码 `true`。持续型特效（鹿神守护走 / 待机）本来就要循环，
     * 但一次性演出（通用治疗光环 `eff_buff_heal` 1.0s）循环了就没有「播完」这回事 ——
     * 事件寿命到点回池时正好卡在重播帧上，看起来像抽了一下。所以改成由事件带 `spineLoop`，
     * 缺省 `true` ⇒ 存量全部逐字不变。
     * 判「要不要重设」必须连循环位一起比：同一个 clip 名、两种循环位是两个不同的播放状态。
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
     * 按阶段点亮 / 熄灭叠层子节点（2026-11-12 鹿神守护：火船只在小鹿提速段亮）。
     *
     * 🔴 **点亮之后必须自己起播一次**：`fx_火船` 在 prefab 里出厂 `_active = false`，
     * 而 `cc.Animation.playOnLoad` 只在节点**第一次 onLoad** 那一次生效 —— 它压根没被加载过，
     * 所以光把 `active` 打开只会「亮一下就停在序列化那一帧」（视觉上等于没亮）。
     * 这一段 2026-11-27 第 62 批加过，随后被外部进程整份回退过一次（`zcds-batch62-freeze-deer` ⑥
     * 当场变红），别再删。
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
     * 冰山陨落（102403）的三段式换帧（2026-11-27 第 62 批；第 68 / 71 批各加固一轮）。
     *
     * 用户口径（第 68 批）：「新加的特效【急冻瓜-冰山陨落】没有播放序列帧动画」；
     * 第 71 批第三次反馈：「还是没有播放过程，检查下原因修改」。
     *
     * 五条可能断掉的腿，各有一道守卫 / 诊断，**任何一条断掉都不再是「一帧不动的占位图 + 零日志」**：
     *
     * 1. 压根没进这个方法（第 71 批根因）：判据曾是可选字段 `event.iceSlamHoldSeconds`，
     *    字段丢了整段一次都不执行 ⇒ 现在判**路径**（`zcIsIceSlamPrefabPath`），见 `render`；
     * 2. `frames` 没到货（`ZC_ICE_SLAM_ART_ROOT` 加载失败 / 被资源计划漏收）⇒ 喊一次并关掉 sprite；
     * 3. `frames` 到货但 prefab 上找不到 `cc.Sprite`（美术把 Sprite 挪进子节点 / 骨架被改）
     *    ⇒ **先查根节点、再查子节点**，都找不到才喊；
     * 4. 帧数 ≠ `ZC_ICE_SLAM_FRAME_COUNT` ⇒ 停帧下标会错位（少一张就提前进尾段），喊一次；
     * 5. 时间轴帧数曾取 `frames.length`（第 71 批修）：它与模型算 `durationSeconds` 用的常量
     *    不是同一个数，美术补删一张就会让停顿窗口和区域寿命错开。
     *
     * 换帧本身仍走 `zcIceSlamFrame`（纯函数、按「已活秒数」算），不碰 `cc.Animation`。
     * 行为判据在 `tests/zcds-batch71-ice-slam-ring.test.ts` ③：逐时刻读 sprite 上真实的
     * `spriteFrame`，把「有没有播放过程」本身钉成断言（前两轮只钉了「方法存在 + 被调用」）。
     */
    private applyIceSlamFrames(event: Readonly<ZCCombatEvent>, now: number): void {
        const frames = zcIceSlamFrames();
        //  时间轴帧数用**模型那份常量**，不用 `frames.length`（2026-11-30 第 71 批）。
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
        const progress = Math.max(0, Math.min(1, (now - event.startedAt) / event.durationSeconds));
        const firstRender = this.renderedEventId !== event.id;
        if (firstRender) {
            this.renderedEventId = event.id;
            this.sprite.spriteFrame = null;
            this.sprite.enabled = false;
            this.spriteNode.setPosition(Vec3.ZERO);
            this.spriteNode.setScale(Vec3.ONE);
            this.spriteNode.setRotationFromEuler(0, 0, 0);
        }
        const hasMissileTrail = event.type === ZCCombatEventType.Projectile && zcMissileTrailOf(event.effectPrefabPath) !== null;
        if (firstRender || event.type !== ZCCombatEventType.Projectile || (this.allowGeneric && !hasMissileTrail)) this.graphics.clear();
        if (!this.visualPrefab && this.allowGeneric && !hasMissileTrail) {
            this.genericTint.a = Math.round(255 * (1 - progress * GENERIC_FADE_RATIO));
            this.graphics.strokeColor = this.genericTint;
            this.graphics.lineWidth = GENERIC_LINE_WIDTH;
            if (event.type === ZCCombatEventType.Projectile) {
                this.graphics.moveTo(GENERIC_TRAIL_START_X, 0);
                this.graphics.lineTo(GENERIC_TRAIL_END_X, 0);
            } else {
                this.graphics.circle(0, 0, GENERIC_RING_RADIUS + GENERIC_RING_GROWTH * progress);
            }
            this.graphics.stroke();
        }
        if (this.visualNode) this.visualNode.active = true;
        //  阶段动画（2026-11-07 鹿神守护：走过去播 `move`、提速扑击播 `attack`）。
        //  只有模型给了名字才切；没给的一次都不碰，预制体自带的 `defaultAnimation` 照旧播。
        //  循环位跟着事件走（第 47 批）：一次性演出带 `spineLoop: false`，缺省仍是循环。
        this.applySpineAnimation(event.spineAnimation, event.spineLoop !== false);
        //  叠层（2026-11-12 鹿神守护：火船只在提速段覆盖在身上）。没登记叠层的特效不做任何事。
        this.applyOverlayFx(event.overlayFx);
        //  弹体抖动（2026-11-26 第 57 批）：不登记抖动的特效只会在换事件时走一次解绑，
        //  逐帧零开销。放在所有分支之前 —— projectile / melee 飞行 / area 三条路都会 return，
        //  挂在分支里就得写三份。
        this.applyBulletWobble(event, now);
        //  弹体自转（2026-11-30 第 65 批：篮球 / 橄榄球「自身的 Z 轴持续旋转，1 秒 2 圈」）。
        //  与抖动并列放在所有分支之前、共用同一个 `body` 节点（一个改缩放、一个改旋转，互不打架）。
        this.applyBulletSpin(event, now);
        //  序列帧换帧（2026-11-27 第 62 批，急冻瓜「冰山陨落」102403）：
        //  这份 prefab 里**没有 `cc.Animation`** —— 三段式（砸下来 → 停在 `197_12` 等冰域走完
        //  → 尾段融化）的停顿秒数来自配表 `auraSeconds`，`cc.Animation` 表达不了。
        //  帧由这里按「事件已活秒数」查 `ZCIceSlamFx.zcIceSlamFrame` 现算，写在 prefab 自己那颗
        //  Sprite 上（它按素材原始 1665×1623 定尺寸、`_lscale` 烘焙成「可见冰体 = 白圈直径」）。
        //  🔴 帧没到货（`zcIceSlamFrames()` 空）时 `step.visible` 恒 `false` ⇒ **静默不画**，
        //  绝不退回 prefab 里那格占位首帧：一张不动的冰山比没有更让人以为技能卡住了。
        //  🔴 判据是**路径**不是 `iceSlamHoldSeconds`（2026-11-30 第 71 批）：后者是可选字段，
        //  它丢了的时候整段换帧一次都不执行，屏幕上就钉死在 prefab 烘焙的 `197_00`（可见内容
        //  只有画布 15%），而控制台一片安静 —— 用户为这条报了三次。路径是「这个 prefab 为什么
        //  会被建出来」的同一条真源，只要节点在，判据就成立。
        if (zcIsIceSlamPrefabPath(event.effectPrefabPath)) this.applyIceSlamFrames(event, now);

        // ── 整体尺寸（按 prefab 路径登记的倍率，未登记 = 1）──
        //  需求 2026-11-03「龙卷风的特效范围和预制大小整体缩小成 80%」；
        //  2026-11-10 追加「椰蛋战士的暴风，3 个飓风调成 70%」⇒ 表里那条已改成 0.7。
        //  area 类地面区域的视觉尺寸完全来自 prefab 的烘焙缩放，视图从不按 `event.radius`
        //  缩放，所以「缩到 N%」只能在这里乘一个倍率；碰撞半径跟着改的是配表 `areaRadius`。
        //   只缩宿主节点：光束分支改的是子节点（`visualNode`）的 scaleX/scaleY，
        //  两者相乘正是期望行为（宿主 0.7 × 光束自己的宽度倍率）。
        const nodeScale = zcCombatEffectNodeScaleOf(event.effectPrefabPath);
        //  入场「由小变大」（2026-11-07 椰蛋战士「暴风」：生成后由小变大到当前大小）。
        //  `growSeconds` 缺省 ⇒ 系数恒 1，所有既有特效逐字不变。
        //  缓动用 ease-out quad（`1-(1-t)^2`）：0.3s 这种短入场里，线性会显得"一顿"，
        //  out-back 又会在末段过冲、把飓风撑得比最终尺寸还大一圈。
        const growFactor = this.growFactorOf(event, now);
        //  弹体体积倍率（2026-11-17 磁电菇「巨囊弹体」101602）：模型把 `bulletSizeScale`
        //  同时乘进了判定半径与这里的 `sizeScale`，所以「看着变大」与「真的更容易擦到」同步。
        //  只在弹道事件上读它（近战/区域没有 `projectile`），缺省 1 ⇒ 既有特效逐字不变。
        const sizeScale = (event.type === ZCCombatEventType.Projectile ? projectile?.sizeScale : undefined) ?? 1;
        //  事件自带的整体倍率（2026-11-17 第 13 批：菌毯爆发 / 菌核爆裂的一次性范围爆炸）。
        //  area 事件从不按 `event.radius` 缩放，而这一个 `普攻爆炸` prefab 被四处共用 ⇒
        //  只能由模型算好「判定直径 ÷ prefab 屏上宽度」带过来。缺省 1 ⇒ 既有特效逐字不变。
        const eventScale = event.effectScale ?? 1;
        //  **只沿长轴**的倍率（2026-11-19 第 21 批闪电链「复制后压缩」）：预制体长轴 = 本地 +y、
        //  锚点在底端 ⇒ 乘在 `scaleY` 上就是「从起点往终点方向变长 / 变短」，而 `scaleX`
        //  （闪电的粗细）一个像素都不动。缺省 undefined ⇒ 1，所有既有特效逐字不变 ——
        //  🔴 别把它并进 `eventScale`：那个是等比的，拉长一段闪电会把它一起拉粗。
        const axisScale = event.stretchAlongAxis ?? 1;
        //  水平镜像（2026-11-27 第 60 批 鹿神守护）：整只素材左右翻过来，**与卡牌角色同一套口径**
        //  （`ZCUnitView` 的 `visualBaseScale.x * facing`，只翻左右、不转身）。
        //  折进宿主 `scaleX` 的符号而不是另建子节点：翻的是整棵子树 —— 小鹿身下那层
        //  `fx_火船` 叠层、以及图形层的朝向都得跟着一起翻，否则火船会留在反方向。
        //  缺省不给 ⇒ 符号恒 +1，存量特效一个像素都不动。
        const flipSign = event.flipX === true ? -1 : 1;
        const uniformScale = nodeScale * growFactor * sizeScale * eventScale;
        this.node.setScale(uniformScale * flipSign, uniformScale * axisScale, 1);
        //  除「定格光束」外一律复位到全不透明：池化节点上一任可能正好淡到 0 才回池。
        //  例外是模型**显式**要求某个透明度（闪电链 102203 的「逐跳降透明度」）：
        //  那种事件每一跳都要自己定档，复位成全不透明会把整条链画成一样亮。
        if (!event.beamHold) {
            if (event.effectAlpha !== undefined) this.applyOpacity(event.effectAlpha);
            else this.resetOpacity();
        }

        if (event.type === ZCCombatEventType.Projectile) {
            //  ── 定格光束（`beamHold`）：命中后那 0.18s 的余韵 ──
            //  这条事件是模型在弹道被摘掉时补的，`to` 就是命中点、`durationSeconds` 就是淡出秒数。
            //  所以这里不插值（长度已经定格在命中点），只把整体透明度压到 0；
            //  需求 2026-11-03「触碰到第一个敌人时就会停止延长…特效缓慢变透消失，0.18s 内消失」。
            if (event.beamHold && this.beamSpec) {
                const hold = zcBeamFrame(
                    { x: mapToViewX(event.fromX), y: mapToViewY(event.fromY) },
                    { x: mapToViewX(event.toX), y: mapToViewY(event.toY) },
                    this.beamSpec,
                    event.skillId,
                );
                this.node.setPosition(hold.x, hold.y, 0);
                this.node.setRotationFromEuler(0, 0, hold.angleDegrees);
                this.applyBeamStretch(hold.length, event.skillId);
                //  线性淡出：0.18s 这么短，缓动曲线肉眼分辨不出来，别为此再引入一条曲线表。
                this.applyOpacity(1 - progress);
                return;
            }
            //  弹头位置：有 `projectile` 时按上一个逻辑步插值，没有（已经命中、只剩事件）时按事件进度。
            const headX = projectile ? projectile.previousX + (projectile.x - projectile.previousX) * alpha : event.fromX + (event.toX - event.fromX) * progress;
            const headY = projectile ? projectile.previousY + (projectile.y - projectile.previousY) * alpha : event.fromY + (event.toY - event.fromY) * progress;
            //  光束（镭射飞龙）：不"飞"，而是从发射口一路连到弹头 —— 节点摆在发射口、转角对住弹道，
            //  `scaleX` 拉成"发射口→弹头"的长度。锚点在预制体左端，所以只有远端在长。
            if (this.beamSpec) {
                // 超长射线（在 ZCEffectCatalog.overShootBySkill 登记的技能，如 30845）方向固定朝向目标，
                // 必须传 event.to（终点）而不是弹头坐标，否则首帧方向会退化；普通光束只按「发射口→弹头」逐帧长。
                const isFixedRay = zcBeamOvershootOf(this.beamSpec, event.skillId) > 0;
                const toX = isFixedRay ? event.toX : headX;
                const toY = isFixedRay ? event.toY : headY;
                const frame = zcBeamFrame(
                    { x: mapToViewX(event.fromX), y: mapToViewY(event.fromY) },
                    { x: mapToViewX(toX), y: mapToViewY(toY) },
                    this.beamSpec,
                    event.skillId,
                );
                this.node.setPosition(frame.x, frame.y, 0);
                this.node.setRotationFromEuler(0, 0, frame.angleDegrees);
                this.applyBeamStretch(frame.length, event.skillId);
                return;
            }
            //  发射高度补偿（2026-11-11）：单位根节点是逻辑脚点，子弹贴在弹道逻辑坐标上
            //  就是「从脚下擦着地面飞出去」。加在 `mapToViewY` 之后 ⇒ 视图 px、屏幕竖直、
            //  不跟弹道旋转（与光束的 `muzzleLift` 同一口径；写进 prefab 的 `_lpos` 会被
            //  `setRotationFromEuler` 转成侧移）。数值表见 `ZCCombatEffectPlacement.zcCombatEffectLiftY`。
            const liftY = zcCombatEffectLiftY(event.effectPrefabPath);
            this.node.setPosition(mapToViewX(headX), mapToViewY(headY) + liftY, 0);
            //  转角 = 弹道方向 + 登记的朝向偏移，与 melee 的飞行分支**同一套算式**
            //  （`zcCombatEffectFacingDegrees`）。两处不要各写一份。
            //  2026-11-25 第 51 批补上偏移：原来这里只给纯弹道角度，于是「素材正前方不与 +X
            //  重合」的弹体（冰法师通用子弹正前方是 +Y）会横着飞 —— 冰爆头指着侧面、
            //  且不报错。没登记朝向的路径 `flight` 为 null ⇒ 偏移 0，存量逐帧不变。
            const angle = zcCombatEffectFacingDegrees(
                Math.atan2(mapToViewY(event.toY - event.fromY), mapToViewX(event.toX - event.fromX)) * 180 / Math.PI,
                zcCombatEffectFlightOf(event.effectPrefabPath),
            );
            this.node.setRotationFromEuler(0, 0, angle);
            //  追踪导弹的弧线：**已迁到模型侧**（2026-11-30 第 61 批）。
            //  原来这里按 `sin(π·flown) × arcOffset` 把节点横向推开，逻辑弹道仍是直线 ——
            //  画面上那颗导弹与判定线段最多差 `arcOffset`，于是「明明擦过那只怪却不炸」。
            //  现在 `ZCProjectileSystem` 每步把扫掠线段平移同一份增量，`projectile.x/y` 本身
            //  就是弧线上的点 ⇒ 这里直接用 `headX/headY`，**不要再叠一次**（叠了就是双倍摆幅）。
            //  锥形拖尾（2026-11-05 需求，11-06 纠正方向：宽端贴弹体、往外收成尖）：
            //  画在这一帧的最终位置 + 转角定好之后，
            //  所以必须放在所有 `setPosition` / `setRotationFromEuler` 之后 —— 它是本地坐标系里的
            //  图形，跟宿主节点一起转、一起缩，位置写死在这里就自动跟着弧线飞。
            // 局部几何不随帧变化，后续只变换宿主节点；新事件与 initialize 会重画。
            if (firstRender) this.drawMissileTrail(event.effectPrefabPath);
            return;
        }

        //  竖直抬升（2026-11-11 磁电冲击「起始位置要在角色的中心点」）：加在 `mapToViewY` 之后，
        //  就是屏幕竖直方向、不跟下面那行转角走 —— 与 `zcCombatEffectLiftY`（弹道补偿）同口径。
        //  缺省 0 ⇒ 所有既有特效位置逐字不变。
        //  「从上方落下」（2026-11-25 第 52 批，`ZCProjectileDropStyle`）：在同一个竖直轴上再叠
        //  `dropFromPx × (1 − progress)` —— 开头在上方、落地那一拍归 0。
        //  🔴 只动**位置**，`to` 坐标与伤害判定一个字节都不变：这一批是表现，不是结算。
        //
        //  「从施法者飞入」（2026-11-25 第 53 批，篮球火）：`flyFrom*` / `flyInSeconds` 齐了
        //  就按**自己的时长**插值（不是事件进度 —— 事件要活满区域寿命 3 秒，飞只占开头一段）。
        //  2026-11-26 第 56 批改成「命中即消失」：飞到 t=1 就把可视节点藏掉，落点上的
        //  受击特效是**另一条独立事件**（`zcBulletRainImpactAt` 排在到达时刻）。
        //  原来飞完还钉在 `to` 上播到事件结束 —— 用户看到的就是「火球停在地上不炸」。
        const flySeconds = event.flyInSeconds ?? 0;
        const flyingIn = flySeconds > 0 && event.flyFromX !== undefined && event.flyFromY !== undefined;
        if (flyingIn) {
            const t = zcBulletFlyProgress(now - event.startedAt, flySeconds);
            //  到点 → 整颗子弹消失（下一帧事件被回收、节点回池）
            if (t >= 1) {
                if (this.visualNode) this.visualNode.active = false;
                else this.graphics.clear();
                return;
            }
            const originX = event.flyFromX as number;
            const originY = event.flyFromY as number;
            //  表现落点优先 `flyTo*`（弹道雨：区域内随机点），缺省退回判定圆心 `to`
            //  —— 只影响这颗子弹看起来落在哪，`to` 与区域判定一个字节都不动。
            const landX = event.flyToX ?? event.toX;
            const landY = event.flyToY ?? event.toY;
            //  🔴 整条曲线在**屏幕空间**求值：`flyArcPx` / `flySwayPx` 本来就是屏幕 px 量。
            //  先在世界坐标插值再 `mapToView` 会把弧线按 x/y 换算比拉扁（横向 0.76875、
            //  纵向另一档），「峰高 120」量出来就不是 120。
            const path = zcBulletRainPath(
                mapToViewX(originX), mapToViewY(originY),
                mapToViewX(landX), mapToViewY(landY),
                event.flyArcPx ?? 0,
                event.flySwayPx ?? 0,
            );
            this.node.setPosition(
                zcBezierXAt(path, t),
                zcBezierYAt(path, t) + (event.visualLiftPx ?? 0),
                0,
            );
            //  朝向 = 切线方向（子弹头朝飞的方向），再叠素材自身登记的朝向偏移。
            //  与 projectile / melee 飞行段同一套 `zcCombatEffectFacingDegrees`，三处不要各写一份。
            this.node.setRotationFromEuler(0, 0, zcCombatEffectFacingDegrees(
                zcBezierTangentDegrees(path, t),
                zcCombatEffectFlightOf(event.effectPrefabPath),
            ));
            //  转角已经在上面定死，不能再走后面的 `angleDegrees` 与 heading 两段（会覆盖）。
            return;
        }
        const dropPx = zcBulletDropOffsetPx(event.dropFromPx ?? 0, progress);
        //  定点表现「平滑移过去」而不是瞬移（2026-11-26 第 58 批，技能范围指示白环）：
        //  模型层每换一批目标就把 `to` 改到新位置，并在 `slideFrom*` 里记下上一次的位置。
        //  这里按 `slideSeconds` 线性插值 —— 用户口径「150px 速度，不要直接瞬移」。
        //  🔴 与上面 `flyingIn` 那一档**不是一回事**：那个是子弹，t=1 就整颗消失；
        //  这里飞到之后还要停在新位置上活满整个技能窗口，所以不能复用 `flyFrom*`。
        const slide = zcCombatEffectSlidePoint(event, now);
        //  屏幕落点先落成两个局部量（2026-11-27 第 63 批）：下面的瞄准点分支要在
        //  **定完转角之后**才好算长度，位置与朝向拆开后，三项相加（`mapToViewY` +
        //  `visualLiftPx` + `dropPx`）只写一遍，改一处不会漏一处。
        //  🔴 `visualLiftPx` 与 `dropPx` 都挂在 `mapToViewY` 之后（屏幕竖直方向），
        //  不是加到 `slide.y` 上（那是逻辑 px）—— 见 `zcds-combat-effect-placement` ⑦。
        const baseX = mapToViewX(slide.x);
        const baseY = mapToViewY(slide.y) + (event.visualLiftPx ?? 0) + dropPx;
        this.node.setPosition(baseX, baseY, 0);
        //  ── 原地播分支的朝向：三选一 ──────────────────────────────────────────────
        //  ① 事件自带世界角（`angleDegrees`）：模型算好的，磁电冲击 / 自身光环矩形走这条；
        //  ② 瞄准点（`aimAt*`，运动霸 103303「能量光束」30852）：这类事件 `from == to`，
        //     弹道方向给不出来 ⇒ 只能拿目标世界坐标现算；
        //  ③ 都没有 ⇒ 0（美术朝哪边就朝哪边，存量逐帧不变）。
        //  🔴 ② 必须在**屏幕空间**算：地面是分轴透视（横向 92.25/36 = 2.5625、
        //  纵向 90/42 = 2.142857），世界 45° 在屏上只有 39.9° —— 700px 长的光束
        //  末端偏 60px，肉眼一眼看出「没对准」。与 melee 飞行段同一套换算，别各写一份。
        const hasAim = event.aimAtX !== undefined && event.aimAtY !== undefined;
        const aimDegrees = event.angleDegrees !== undefined
            ? event.angleDegrees
            : (hasAim
                ? Math.atan2(mapToViewY(event.aimAtY as number - event.fromY),
                    mapToViewX(event.aimAtX as number - event.fromX)) * 180 / Math.PI
                : 0);
        this.node.setRotationFromEuler(0, 0, aimDegrees);
        if (hasAim) {
            //  长度：到敌人的屏上距离，再截到「有效伤害距离（`event.radius`，世界 px）
            //  在该方向上的屏上长度」—— 用户口径「尾端正好落在敌人身上，最长 90px，不穿透」。
            //  `event.radius` 是**世界**半径，两个换算比不同，所以不能直接当像素用。
            const aimLength = Math.hypot(
                mapToViewX(event.aimAtX as number - event.fromX),
                mapToViewY(event.aimAtY as number - event.fromY),
            );
            const limit = zcBeamAimLimitPx(event.radius, aimDegrees, mapToViewX(1), mapToViewY(1));
            //  复用光束那条路：`zcBeamStretchOf` 的负 `offsetX` 顺带把画布左端那 72px
            //  留白推到锚点外面，线条起点才真的落在眼睛上（见 §66.4，别再叠一份补偿）。
            this.applyBeamStretch(Math.min(aimLength, limit), event.skillId);
        }
        if (event.type === ZCCombatEventType.Melee) {
            // ── 登记了飞行段的近战特效：像子弹一样从出手点飞向目标 ──
            //  需求 2026-11-02「猎头者的攻击特效需要匹配射程，特效改成像子弹一样飞向目标」。
            //  没有这一段时，月牙气刃会「凭空出现在锚点上播一次」，隔着半个屏幕打也看不出过程。
            //  时长由逻辑层按「距离 / 速度」给（`ZCCombatEffectFlight`），所以这里只用进度插值：
            //  进度走完 = 正好到目标，与命中视觉同拍。
            const flight = zcCombatEffectFlightOf(event.effectPrefabPath);
            if (flight) {
                const headX = event.fromX + (event.toX - event.fromX) * progress;
                const headY = event.fromY + (event.toY - event.fromY) * progress;
                //  竖直抬升同上面那条口径（2026-11-25 第 49 批）：加在 `mapToViewY` 之后、
                //  是屏幕竖直方向，**不跟下面那行转角走**。写进 prefab 的 `_lpos` 会被转成侧移。
                //  缺省 0 ⇒ 存量（斧盾兵反击气刃 30271）一个像素都不动。
                this.node.setPosition(mapToViewX(headX), mapToViewY(headY) + (event.visualLiftPx ?? 0), 0);
                //  转角 = 弹道方向 + 登记的朝向偏移（`facingOffsetDegrees`）。
                //  猎头者那条登记 90°：长轴垂直弹道，长轴的法线正好指着目标 —— 顺着弹道摆
                //  法线会甩向侧下方，看着像"斜着飘过去"（2026-11-02 用户口径）。
                //  与 projectile 分支同一套角度算式，两处不要各写一份。
                const angle = zcCombatEffectFacingDegrees(
                    Math.atan2(
                        mapToViewY(event.toY - event.fromY),
                        mapToViewX(event.toX - event.fromX),
                    ) * 180 / Math.PI,
                    flight,
                );
                this.node.setRotationFromEuler(0, 0, angle);
                return;
            }
            // 近战特效默认贴出手点（与 projectile 走 from→to 的口径不同）；
            // 个别特效改贴「攻击者 ↔ 受击目标」的连线中点，口径见 `ZCCombatEffectPlacement`
            // （需求 2026-10-30：巨力坚果普攻砸在两者中间，而不是砸在自己身上）。
            const anchor = zcCombatEffectAnchorOf(event.effectPrefabPath);
            const point = zcCombatEffectAnchorPoint(event, anchor);
            this.node.setPosition(mapToViewX(point.x), mapToViewY(point.y), 0);
        }
        // ── 朝向 ──
        //  需求 2026-11-02「运动霸技能特效没有朝向目标，现在的朝向是反的」。
        //  改前这里的转角恒 0 ⇒ 美术朝哪边就朝哪边：运动霸普攻那把朝右扇开的绿气刃，
        //  目标站左边时正好朝反、站上下时是「横着扫」。
        //  只有登记过朝向的特效才转身（`FACING_BY_PREFAB_PATH`），没登记的与改前逐字一致。
        //  飞行段那条分支自带偏移（`zcCombatEffectFacingDegrees`）且已经在上面 `return`，
        //  不会走到这里 —— 两处不要各写一份「转角 = 弹道 + 偏移」。
        //   事件自己带角度时（`area` 原地特效，2026-11-11 磁电冲击）以它为准：
        //  那一类事件 `from == to`，下面这条算式本来就只会返回 `null`；但万一某张图
        //  同时登记了 `FACING_BY_PREFAB_PATH`，模型给的角度才是对的，不能被覆盖。
        //  带瞄准点时（光束）同理：角度已经在上面按屏幕空间定死，这里必须让位。
        const heading = event.angleDegrees !== undefined || hasAim ? null : zcCombatEffectHeadingDegrees(
            mapToViewX(event.toX - event.fromX),
            mapToViewY(event.toY - event.fromY),
            event.effectPrefabPath,
        );
        if (heading !== null) this.node.setRotationFromEuler(0, 0, heading);
    }

    /**
     * 弹体飞行抖动（2026-11-26 第 57 批：毒箭菇 Y 轴 / 大嘴花 X 轴，`1-1.05-0.95-1`）。
     *
     * 三个容易写错的地方：
     *  ① **每帧写绝对值**（`基准 × 倍率`），不在 `body.scale` 上累乘 —— 累乘在 60fps 下
     *    半秒就撑到几倍，看着像子弹在膨胀；
     *  ② **换事件时先把基准写回去再读**：同一份 prefab 池化复用不会重建 `visualNode`，
     *    直接读会读到上一任抖到一半的缩放，于是「第一颗是 0.95、第二颗从 0.95 起抖」；
     *  ③ 只认 `body` 这个子节点名。存量弹体没有它 ⇒ 一次都不进这条分支（连查找都跳过）。
     *
     * 时间基准是 `event.startedAt` 而不是节点寿命：池化复用后节点比事件活得久，
     * 用节点自己的时钟会让第二颗子弹接上一颗的相位（与 `growFactorOf` 同一条理由）。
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
     * 弹体自转（2026-11-30 第 65 批：篮球 / 橄榄球「自身的 Z 轴持续旋转，1 秒 2 圈」）。
     *
     * 与抖动的三处踩坑一模一样，另外多一条：
     *  ① **每帧写绝对值**（由事件已活时间算出的角度），不在 `body.angle` 上累加 —— 累加在 60fps
     *    下会因为掉帧而忽快忽慢，同一颗子弹在两台机器上转的圈数都不一样；
     *  ② **换事件先归零再读**：池化复用下同一份 prefab 共用 `visualNode`，不清就会带着
     *    上一任的 630° 起转；
     *  ③ 只认 `body` —— 宿主（`this.node`）的 Z 是**飞行朝向**，在那儿转会把弹道整条带歪；
     *  ④ 换「有自转 → 无自转」的事件（篮球 → 榴莲）也要复位，所以 `restoreWobble` 一并清角度。
     *
     * 角度口径：负值 = 顺时针（球往右飞时视觉上该顺时针滚），见 `ZCBulletSpin`。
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
        //  无引擎夹具的假节点没有 `getChildByName`（`zcds-progressive-art` 那一类）：
        //  先判方法再调，别让「没有抖动这条功能」变成夹具崩掉。
        const probe = visual as unknown as { getChildByName?: unknown };
        if (typeof probe.getChildByName !== 'function') return;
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

    /** 固定局部几何每事件画一次，后续随宿主变换；重画前清屏避免池化残留。*/
    private drawMissileTrail(prefabPath: string | null | undefined): void {
        const trail = zcMissileTrailOf(prefabPath);
        if (!trail) return;
        const graphics = this.graphics;
        if (!graphics.isValid) return;
        graphics.clear();
        const [red, green, blue] = trail.color;
        for (const quad of zcMissileTrailQuads(trail)) {
            if (quad.alpha <= 0.004) continue;
            graphics.fillColor = new Color(red, green, blue, Math.round(255 * quad.alpha));
            graphics.moveTo(quad.x0, quad.halfWidth0);
            graphics.lineTo(quad.x1, quad.halfWidth1);
            graphics.lineTo(quad.x1, -quad.halfWidth1);
            graphics.lineTo(quad.x0, -quad.halfWidth0);
            graphics.close();
            graphics.fill();
        }
    }

    /**
     * 把光束拉到 `length` 长（两条路径共用：正常飞行段 / 命中后的定格淡出）。
     *
     * 有美术时拉 `visualNode.scaleX`；美术没加载（或缺 `UITransform` 算不出画布宽）时
     * 必须画兜底线 —— 这条分支原来会掉回「通用弹道」，而 `allowGenericEffects=false`
     * 的关卡里通用弹道也不画 ⇒ 整条光束凭空消失、一条错都不报（2026-11-02 用户截图）。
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
        if (opacity) opacity.opacity = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    }

    private ensureOpacity(): UIOpacity | null {
        if (this.nodeOpacity && this.nodeOpacity.isValid) return this.nodeOpacity;
        const host = this.node as unknown as { getComponent?: unknown; addComponent?: unknown };
        if (typeof host.getComponent !== 'function' || typeof host.addComponent !== 'function') return null;
        this.nodeOpacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        return this.nodeOpacity;
    }

    /** 复位到全不透明；不新建 `UIOpacity`（没淡出过就不该多挂一个组件）。*/
    private resetOpacity(): void {
        if (this.nodeOpacity && this.nodeOpacity.isValid) this.nodeOpacity.opacity = 255;
    }

    /**
     * 光束美术缺失时的兜底线：沿局部 +X 从发射口画到弹头。
     *
     * `graphics` 对 projectile 事件只在首帧清一次（见 `render` 开头），
     * 所以这里必须自己清，否则每帧都会多压一条线上去。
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
