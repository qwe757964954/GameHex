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
import { ZCGameUiEvent } from './ZCGameHudEvents';

const { ccclass, property } = _decorator;

/**
 * spine 骨架 canvas 高 → 目标「等效画布高」（69.4），给 spine 单位定缩放。
 * 实测：spine 可见高 / canvas 高 = 0.970，要对齐序列帧可见高 67.27 ⇒ 目标 canvas 高 69.4。
 * 导出是让离线验证工具按同一个数摆模型，自己抄一份迟早漂移成「战场上大、预览里小」。
 */
export const ZC_SPINE_CANVAS_TARGET_HEIGHT = 69.4;
export const ZC_MONSTER_HEALTH_BAR_GAP = 6;

export interface IZCUnitPresentation {
    unit: DeepReadonly<ZCUnitState>;
    definition: Readonly<ZCUnitDefinition>;
    x: number;
    y: number;
    /** 表现时间（秒），用于判断血条是否还在「被攻击后 3 秒」的显示窗口内。*/
    now: number;
    /**
     * 施法期间把美术整体上抬多少（屏上 px）。
     * 来源是地面区域的 `casterLiftPx`（`self_aura` 施法者整段悬空）；缺省 0 ⇒ 不抬，既有单位行为逐字不变。
     */
    castLiftPx?: number;
}

/**
 * Rendering behaviour owned by ZCGameUnit.prefab.
 * 七个引用（`rootTransform` / `visualRoot` / `sprite` / `fallback` / `fallbackTransform` / `fallbackLabel` /
 * `healthBar`）连同 `VisualRoot`、`HealthBar` 两个容器都声明在 prefab 里 —— 不再 `getChildByName` 兜底，
 * 也不为「旧场景」现建 `VisualRoot`：那种兼容分支只会让「Inspector 全空」的视图静默存活。
 */
@ccclass('ZCUnitView')
export class ZCUnitView extends Component {
    /**
     * 各席位兜底色块的阵营色。
     * 原在 `ZCTheme.zcOwnerEdgeColor` 导出，但全工程唯一消费类是 ZCUnitView ——
     * 按 §6.2 第 12 条内聚为私有静态；颜色仍读共享主题 `ZC_CLIENT_COLORS`，不复制值。
    */
    private static readonly OWNER_EDGE_COLOR: Readonly<Record<ZCOwner, Color>> = {
        player: ZC_CLIENT_COLORS.playerEdge,
        enemy: ZC_CLIENT_COLORS.enemyEdge,
        enemy2: ZC_CLIENT_COLORS.enemy2Edge,
        enemy3: ZC_CLIENT_COLORS.enemy3Edge,
    };

    /**
     * 兵种美术 prefab 的固定骨架子节点与动画契约。
     * 36 套上阵单位统一为「根节点 + 子节点 `spine`」，SkeletonData 都提供 `idle` / `move` / `attack`。
     * 不再按后缀 / 大小写探测，也不再保留序列帧 `Animation` 分支。
     */
    private static readonly VISUAL_SPINE_NODE_NAME = 'spine';
    private static readonly UNIT_ANIMATION_IDLE = 'idle';
    private static readonly UNIT_ANIMATION_MOVE = 'move';
    private static readonly UNIT_ANIMATION_ATTACK = 'attack';

    /** 阵亡后的骨架染色。`Skeleton.color` 的 setter 内部是拷贝，共享这一个实例安全。 */
    private static readonly UNIT_DEAD_TINT = ZC_EFFECT_COLORS.unitDeadTint;
    /**
     * 其他玩家（非我方席位）单位的暗色叠加色（#828282）。 
     * 与阵亡灰同一机制：走骨架顶点色相乘（`Skeleton.color`）， 保留原画色相、整体压暗成灰调。乘 0.51 灰而不是 0（全黑），是为了还看得出体积与明暗。
     */
    private static readonly OTHER_PLAYER_TINT = ZC_EFFECT_COLORS.otherPlayerTint;

    /**
     * 顶点色染色的三种状态（`applyVisualTint`）。
     * 用枚举而不是 `boolean`：这一态同时承载「我方原色 / 其他玩家取灰 / 阵亡」，折成布尔表达不了
     * 「其他玩家且阵亡」。优先级：阵亡 > 其他玩家 > 原色（阵亡的 alpha 190 已在表达「躺下」）。
     */
    private static readonly TINT_WHITE = 0;
    private static readonly TINT_OTHER_PLAYER = 1;
    private static readonly TINT_DEAD = 2;

    /** 兜底色块的尺寸（没有可用美术 prefab 时）。*/
    private static readonly FOOT_SIZE_HERO = 46;
    private static readonly FOOT_SIZE_UNIT = 34;
    private static readonly FALLBACK_RADIUS_HERO = 13;
    private static readonly FALLBACK_RADIUS_UNIT = 9;

    /**
     * spine 骨架 canvas 高 → 目标「等效画布高」。真源是模块级 {@link ZC_SPINE_CANVAS_TARGET_HEIGHT}，
     * 这里只是沿用原有私有名，避免改动散落在各个使用点。
     */
    private static readonly SPINE_CANVAS_TARGET_HEIGHT = ZC_SPINE_CANVAS_TARGET_HEIGHT;
    /**
     * 「整体外轮廓」副本的放大倍数。
     * 副本绕脚点放大 ⇒ 脚底基本不动、越往上外扩越多，正是站在地上的角色该有的样子。
     * 用倍数而不是固定像素：材质全局共用，而各兵种 canvas 高差一个数量级（292~916）。
     */
    private static readonly OUTLINE_COPY_SCALE = 1.08;

    /** 朝向判定的死区滞回阈值（避免在 ~90°/270° 附近微调角度时每帧左右闪烁翻转）。*/
    private static readonly FACING_HYSTERESIS_COS = 0.15;

    /**
     * 「首屏清单里没有这个兵的美术」要说一声。
     * 原本一条日志都没有：`ZCGameLoader` 的告警只覆盖「load 抛了」，覆盖不到「压根没被要求加载」，
     * 于是「美术没交图」「表配错路径」「预加载漏了」三种故障长得一模一样 —— 都是一个「将」字占位色块。
     * 缺图意图由控制器按需补载，这里只留一行 info（一次/兵种，静态集合跨局去重），把 `prefabPath` 打出来对表。
     */
    private static readonly reportedMissingPrefabs = new Set<string>();

    private static reportMissingPrefab(definition: Readonly<ZCUnitDefinition>): void {
        if (ZCUnitView.reportedMissingPrefabs.has(definition.unitId)) return;
        ZCUnitView.reportedMissingPrefabs.add(definition.unitId);
        if (ZCDC_LOG_DIAGNOSTICS) console.info(`[ZCUnitView] 兵种 ${definition.unitId}（${definition.name}）不在首屏美术清单里，`
            + `按需补载 pvpCard.unitPrefabPath = ${definition.prefabPath || '空'}（到货前画「将」字占位色块）`);
    }

    /**
     * 骨架的 canvas 高度（设计单位），用来算 spine 单位的缩放。
     * 必须走 `getRuntimeData()`，不能读美术 prefab 上的 `UITransform`（尺寸不可信）。
     * 36 套上阵单位 prefab 的 SkeletonData 均已核实绑定，runtime 高度非 0。
    */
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

    // 血条填充图：按阵营各一张 —— 我方蓝 / 敌红 / 敌2 黄 / 敌3 紫（R25「不同阵营区分不同的血条」）。
    // 紫图取自项目里已有但一直没人用的 `buildings/jindutiao_p.png`，不需要新美术；
    // 四家的取值口径见 `ZCGameViewUtil.pickHealthBarFill`。
    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：我方（蓝）' })
    barFillPlayer: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方（红）' })
    barFillEnemy: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 2（黄）' })
    barFillEnemy2: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '状态条', tooltip: '血条填充：敌方 3（紫）' })
    barFillEnemy3: SpriteFrame = null!;

    // 兵种视觉 prefab 的画布统一是 256×256、节点 98×98，可见身体约 56~74 宽 × 69 高。
    // 单位根节点现在是逻辑脚点，VisualRoot 上移 45.7px 后，美术脚底正好落在原点；
    // 头顶相对脚点约 +69~+74，所以血条放在 +80（离头顶 6~11）。
    // 尺寸取蓝湖「多队伍」稿：外框 76×17（内容区 72×12），填充 8 高、左右各内缩 4。
 // 表现层调整：高度按原稿不动，宽度统一缩到原稿的 80%
    // （76 → 60.8、86 → 68.8）。战场里单位挨得近，原宽的条会互相糊在一起、
    // 也比角色本体宽；缩 20% 后仍能读出比例，头顶也清爽。
    // 宽度必须改这里而不是只改 prefab：`renderHealthBar` 是「脚本值变了才写 prefab」，
    // 只改 prefab 会在第一帧渲染时被下面的字段值覆写回原宽。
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
    private requestedSkinData: sp.SkeletonData | null = null;
    /** 出生时没有美术 ⇒ 已经向控制器发过补载请求（别每帧重发，控制器侧也会按兵种去重）。*/
    private deferredPrefabRequested = false;
    /** 这条兵种美术的骨架；所有上阵单位都来自 `resources/skel/**`，动作走 `setAnimation`。*/
    private visualSkeleton: sp.Skeleton | null = null;
    /** 骨架脚点对齐原点，基准偏移为 0；悬空高度叠加在其上。*/
    private readonly visualBaseOffsetY = 0;
    /**
     * 整体外轮廓 = 同一份美术 prefab 的第二个实例（放大 `OUTLINE_COPY_SCALE`、只画不透明像素，
     * 排在美术后面 ⇒ 大出来的那一圈就是顺着角色外形的描边）。
     * 不声明进 prefab：它和 `visualNode` 一样是「按兵种不同」的美术实例，进 prefab 要按兵种各建一份。
     */
    private outlineCopyMaterial: Material | null = null;
    private outlineCopyNode: Node | null = null;
    private outlineCopySkeleton: sp.Skeleton | null = null;
    private readonly outlineCopyScale = new Vec3(1, 1, 1);
    /** 美术每真正起播一次动画 +1；副本只在代次变化时 `setAnimation`（见 `syncOutlineCopyClip`）。*/
    private outlineClipEpoch = 0;
    private outlineSyncedEpoch = -1;
    private appliedOutlineCopyOwner: ZCOwner | null = null;
    /**
     * prefab 自带的缩放 × spine canvas 归一系数（不含 `prefabSize`）。
     *
     * 拆成两层是因为二者来源不同：这里是「资产客观事实」（美术 prefab 上写了多少、
     * 骨架 canvas 多大），`prefabSize` 是「策划的表现意图」。意图变了不该逼着重建节点。
    */
    private visualAssetScale = new Vec3(1, 1, 1);
    /** 表里的等比缩放系数（`pvpCard.prefabSize`）；见 `applyVisualSize`。*/
    private visualSize = 1;
    /** 实际写进节点的缩放 = `visualAssetScale` × `visualSize`。朝向翻转在 render 里另乘。*/
    private visualBaseScale = new Vec3(1, 1, 1);
    private idleClip = '';
    private moveClip = '';
    private attackClip = '';
    private currentClip = '';
    private lastAttackCount = -1;
    /** 上一次写进 prefab 的血条尺寸（-1 = 还没写过）。血条尺寸只在变化时写，见 renderHealthBar。*/
    private barAppliedWidth = -1;
    private barAppliedHeight = -1;
    /** 上一次 render 到的血量；null = 这条命还没看过（第一次渲染只记录，不算挨打）。*/
    private observedHp: number | null = null;
    private barAppliedHp: number | null = null;
    private barAppliedMaxHp: number | null = null;
    private barAppliedOwner: ZCOwner | null = null;
    private barAppliedOffsetY = Number.NaN;
    private monsterHeadAtBaseSize = 0;
    /** 扣血白条（被扣掉那段先变白、0.13s 从右往左收没）。纯类，无 tween，见 ZCHealthBarDamageTrail。*/
    private readonly damageTrail = new ZCHealthBarDamageTrail();
    /** 本兵最后一次实际扣血的表现时间；null = 还没挨过打，血条不显示。*/
    private lastDamagedAt: number | null = null;
    private fallbackKey = -1;
    private fallbackGateScale = 1;
    private appliedRootSize = -1;
    private appliedRootX = Number.NaN;
    private appliedRootY = Number.NaN;
    /**
     * 朝向缩放用的复用 `Vec3` + 上次写入值 + 朝向滞回状态。
     * 原先每帧 `setScale(new Vec3(...))`，46 单位 × 60 帧 ≈ 每秒 3 千个短命对象，会在 update 里造 GC 尖刺。
     * 改成复用实例，且值没变就不写（setScale 会触发引擎侧变换脏标记，没必要的写入本身也花钱）。
     */
    private readonly visualScale = new Vec3(1, 1, 1);
    private appliedVisualScaleX = Number.NaN;
    private appliedVisualScaleY = Number.NaN;
    private lastFacing: 1 | -1 = 1;
    private appliedTint = -1;
    /**
     * `visualRoot` 当前已写入的悬空高度（`castLiftPx`）；值没变就不写 ——
     * 与 `appliedVisualScaleX` 同一条理由（setPosition 也置脏标记）。
    */
    private appliedCastLift = Number.NaN;
    /**
     * 已写入的整棵子树透明度（0~255）；`-1` = 还没写过。
     * 召唤物走 `unit.summonAlpha` 半透明，普通单位恒 255。单独记一份是因为池化：
     * 上一任舞伴淡到 128 回池，下一个普通单位必须被复位，否则会「凭空出现一个半透明的敌人」。
     */
    private appliedSummonAlpha = -1;
    /** 懒挂的整棵子树 `UIOpacity`（与特效淡出同一条通道：一次级联，不逐层改 Sprite）。*/
    private summonOpacity: UIOpacity | null = null;
    /** 出生抖动起点（表现时间，秒）；null = 没在抖。建筑生成单位时由渲染层设一次。*/
    private spawnShakeStartedAt: number | null = null;
    /**
     * 本体生成动画（10% → 100%）的起点，与出生抖动**同一拍**由 `playSpawnShake` 记下。
     * 两者都在「单位首次出现在快照那一帧」（`isBirth`）各调一次，起点必然相同；拆两个入口只会多一条顺序坑。
     * 本字段对所有单位都记，但只有 `unit.neutralReinforcement === true`（被收服的野怪）才读它。
     */
    private spawnGrowStartedAt: number | null = null;

    /** 整体外轮廓（放大副本）的材质；null ⇒ 不出轮廓。*/
    setOutlineCopyMaterial(material: Material | null): void {
        this.outlineCopyMaterial = material;
        if (this.outlineCopySkeleton) this.outlineCopySkeleton.customMaterial = material;
    }

    /**
     * 建筑生成单位时调一次：播原地抖动（Y 轴拉 110% 回落、再 X 轴拉 110% 回落）。
     *
     * 只记起点、不建 tween：`render` 每帧按 `now - spawnShakeStartedAt` 反推抖动缩放，
     * 与工程「按进度计算、不留补间残影」的惯例一致。同一单位重复调用只是把起点刷新（重播）。
    */
    playSpawnShake(now: number): void {
        this.spawnShakeStartedAt = now;
        this.spawnGrowStartedAt = now;
    }

    /** 当前宿主注入的本局只读资源表；独立预览未注入时使用占位表现。*/
    private presentationArt: IZCBattlePresentationArt | null = null;

    setPresentationArt(art: IZCBattlePresentationArt): void {
        this.presentationArt = art;
    }

    /** 销毁期释放对预制体、材质和本局资源表的引用，不触碰可能已失效的子节点。*/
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

    initialize(definition: Readonly<ZCUnitDefinition>, skinSkeletonData: sp.SkeletonData | null = null): void {
        //  先清缓存再取美术：`resolveVisual` 会按「这个兵种已经发过补载请求没有」决定是否再发，
        //  而这个标记归 `resetForReuse` 管，顺序反了就会带着上一局的标记。
        this.resetForReuse(definition.prefabSize);
        this.requestedSkinData = skinSkeletonData;
        const prefab = this.resolveVisual(definition);
        if (this.visualNode && this.visualNode.isValid
            && this.visualPrefab === prefab && this.visualSkinData === skinSkeletonData) {
            this.visualNode.active = true;
            this.applyVisualSize();
            this.resetVisualTint();
            this.playClip(this.idleClip, true);
            return;
        }
        this.clearVisual();
        this.visualPrefab = prefab;
        if (!prefab && !skinSkeletonData) return;
        this.mountVisual(prefab, skinSkeletonData);
    }

    /**
     * 取这个兵种的美术 prefab；取不到就向控制器要一次补载（同一兵种只发一次）。
     * 不能只靠 `initialize`：首屏清单按后端英雄名单生成，GM 临时加兵、召唤链 / 波次漏登记的兵都不在里面。
     * 补载异步，到货后由 `attachDeferredVisual` 在下一帧 `render` 里接上。
     */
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

    /** 把一份美术真挂上去：`initialize` 与「补载到货」共用这一段，避免两处顺序漂移 （`attachVisual` 建子树+建轮廓副本 → 写缩放 → 探测动作名 → 起播 idle）。 */
    private mountVisual(prefab: Prefab | null, skinSkeletonData: sp.SkeletonData | null = null): void {
        this.visualPrefab = prefab;
        this.visualSkinData = skinSkeletonData;
        this.attachVisual(prefab, skinSkeletonData);
        this.applyVisualSize();
        this.configureAnimationClips();
        this.playClip(this.idleClip, true);
    }

    /**
     * 补载到货：挂上美术。不动节点、不动单位状态（hp / 血条 / 抖动窗口都不重来），
     * `renderFallback` 的指纹含 `visualNode` 有无 ⇒ 下一段会隐藏「将」字占位色块。
    */
    private attachDeferredVisual(definition: Readonly<ZCUnitDefinition>): void {
        const prefab = this.resolveVisual(definition);
        if (!prefab && !this.requestedSkinData) return;
        this.mountVisual(prefab, this.requestedSkinData);
    }

    private resetForReuse(prefabSize: number): void {
        this.fallbackKey = -1;
        this.currentClip = '';
        this.lastAttackCount = -1;
        // 上一个个体（可能是别的兵种）的补载标记不能带过来。
        this.deferredPrefabRequested = false;
        this.requestedSkinData = null;
        // A pooled node must not inherit the previous unit's damage window or cached writes.
        this.observedHp = null;
        this.lastDamagedAt = null;
        this.barAppliedHp = null;
        this.barAppliedMaxHp = null;
        this.barAppliedOwner = null;
        this.barAppliedOffsetY = Number.NaN;
        // 回池的白条必须清干净：不然新单位的第一次渲染会拿着上一条命的比例算出个「白条」。
        this.damageTrail.reset();
        this.appliedRootX = Number.NaN;
        this.appliedRootY = Number.NaN;
        this.appliedTint = -1;
        // 复用回来的节点不能带着上一任「舞伴」的半透明度：`UIOpacity` 挂在节点上、
        // 写入缓存挂在这个组件上，两样都不随 `active=false` 复位 ⇒ 不清就会「新单位凭空半透明」。
        this.appliedSummonAlpha = -1;
        this.appliedOutlineCopyOwner = null;
        this.outlineSyncedEpoch = -1;
        // 复用回来的节点不能带着上一条命的抖动/缩放/朝向残影。
        this.spawnShakeStartedAt = null;
        this.spawnGrowStartedAt = null;
        this.appliedVisualScaleX = Number.NaN;
        this.appliedVisualScaleY = Number.NaN;
        this.lastFacing = 1;
        // Keep this before the null-prefab exit: fallback bars also use the current card size.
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

    /** 构造皮肤骨架根节点（复用默认 prefab 保留编辑器 blend/batch 配置；无 prefab 时按同结构自建）。*/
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
        // 骨架原点≈脚底，视觉容器不再为序列帧内容原点补 45.7px。
        this.visualRoot.setPosition(Vec3.ZERO);
        // 换过一套美术 ⇒ 悬空高度要按新基准重算，否则「上一套的 lift」会被当成已写入而跳过。
        this.appliedCastLift = Number.NaN;
    }

    /**
     * 建「整体外轮廓」副本：同一份美术 prefab 的第二个实例，同动画、放大 `OUTLINE_COPY_SCALE`、
     * 只画不透明像素（`shaders/unit-outline-copy`），排在美术后面 ⇒ 大出来的那一圈 = 描边。
     * 子序：美术先在 `attachVisual` 里占 0，副本后到会把它挤到 1 ⇒ 最终 `[副本, 美术]`。
     * 改这里的下标要同步改 `attachVisual` 那一行，否则副本会盖到角色身上（整只兵变成一个色块）。
     */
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
        // shader 按预乘口径输出（见 effect 顶部注释）；这里把口径钉死，别依赖美术 prefab 上的勾选。
        skeleton.premultipliedAlpha = true;
        this.outlineCopyNode = copy;
        this.outlineCopySkeleton = skeleton;
    }

    private configureAnimationClips(): void {
 // 36 套上阵单位 prefab 的 SkeletonData 都提供 idle / move / attack（逐份核实），
        // 不再从资产名表探测、也不再保留序列帧 Animation 分支；契约不符时直接报出 prefab 名。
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
        //  🔴 只有**召唤物**能半透明：透明度是用来区分「本体 / 分身」的，本体必须 100% 实心。
        //  判据只认 `summonMasterId`，不认「配表有没有给 `summonAlpha`」——
        //  后者是数值袋里的一个键，哪天被拷到别的行上（或读档还原串了），本体就会跟着变透，
        //  而且一点错都不报。这里宁可把「本体不参与半透明」写死。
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

        //  美术是补载来的（首屏清单没覆盖这个兵）：到货就挂上，这之前这一段是空的、只画「将」字占位色块。
        if (!this.visualNode) this.attachDeferredVisual(definition);

        if (this.visualNode) {
            // 滞回判定：超过死区才翻转朝向，防止在 ~90°/270° 附近微调时每帧左右抽搐。
            const cos = Math.cos(unit.facingRadians);
            if (cos < -ZCUnitView.FACING_HYSTERESIS_COS) this.lastFacing = -1;
            else if (cos > ZCUnitView.FACING_HYSTERESIS_COS) this.lastFacing = 1;
            const facing = this.lastFacing;

 // 施法悬空（麻辣铁锅 102603「角色上移 30px」）：只抬美术根节点，
            // 不动单位坐标 —— 判定 / 索敌 / 格子占用都还在脚下那个点上。
            const castLift = presentation.castLiftPx ?? 0;
            if (castLift !== this.appliedCastLift) {
                this.appliedCastLift = castLift;
                this.visualRoot.setPosition(0, this.visualBaseOffsetY + castLift, 0);
            }

            // 出生抖动：Y 拉 110% 回落 → X 拉 110% 回落，叠加在朝向翻转之上。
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
 // `bodyScale` = 技能驱动的体型（生命爆发 / 战神附体 / 巨型仙人掌），
            //  由 `ZCGameModel.syncBodyScale` 每帧折算；与格子效果 `gateScale` 相乘，两条来源互不干扰。
 // 本体生成动画：被收服的野怪从 10% 长到 100%
 // （口径「播放提醒从 0.1 变化到 1 的生成动画」）。只对这一类生效 ——
            //  普通单位这里恒为 1，尺寸行为与老版本逐字一致。
            let growScale = 1;
            if (this.spawnGrowStartedAt !== null) {
                const grown = now - this.spawnGrowStartedAt;
                if (unit.neutralReinforcement && grown < ZC_TAMED_SPAWN_GROW_SECONDS) {
                    growScale = zcTamedSpawnGrowScale(grown);
                }
                //  播完就清起点：留着它只会让每帧多一次减法（而且长按重播时起点是契约）。
                if (grown >= ZC_TAMED_SPAWN_GROW_SECONDS) this.spawnGrowStartedAt = null;
            }
            const bodyScale = (unit.bodyScale ?? 1) * growScale;
            const scaleX = this.visualBaseScale.x * facing * shakeX * (unit.gateScale ?? 1) * bodyScale;
            const scaleY = this.visualBaseScale.y * shakeY * (unit.gateScale ?? 1) * bodyScale;
            // 值没变就不写 setScale：引擎会因它置脏标记，每帧无条件写是纯浪费。
            if (scaleX !== this.appliedVisualScaleX || scaleY !== this.appliedVisualScaleY) {
                this.appliedVisualScaleX = scaleX;
                this.appliedVisualScaleY = scaleY;
                this.visualScale.set(scaleX, scaleY, this.visualBaseScale.z);
                this.visualNode.setScale(this.visualScale);
                this.applyOutlineCopyScale(scaleX, scaleY);
            }
            const attacking = unit.battleState === ZCUnitBattleState.Attack;
            // 冲刺（运动霸「拳击冲撞」203301）：冲刺段仍属 `move` 状态，但设计案要求
            // 「开始冲刺时播放循环的攻击动作」—— 所以这一段把移动动作换成攻击动作。
            // spine 的 `setAnimation(0, name, true)` 本身就是循环播放（见 `playClip`），
            // 不需要额外开 loop 开关；`restart=false` 让连续冲刺的每一帧都接着演，不会每帧重头。
            const charging = unit.charging === true;
            // target（索敌）本质是「正在接近目标」的过渡态，追击时每跨一格都会短暂经过，
            // 若把它当 idle 会导致 run 动画被频繁打断成 idle，看起来像「不切换动作」。
            const moving = unit.battleState === ZCUnitBattleState.Move
                || unit.battleState === ZCUnitBattleState.MoveForward
                || unit.battleState === ZCUnitBattleState.Target;
            // 悬空施法（`castLift > 0`）也播攻击动作，理由同 `charging`：设计案要求
            // 「触发特效时，角色在空中循环播放攻击动作」。spine 的 `setAnimation(0, name, true)`
            // 本身就是循环，这里只需要把片段选对。
 // 施法动作窗口（用户需求）：「角色在移动中，释放任意的主动技能
            // 都需要角色要播放攻击动作（当前已经是攻击动作就无需打断）」——
            // 主动技能落地那半秒里即使 `battleState` 还是 `move`，也切成攻击动作，
            // 否则边走边放技能看起来就是「一路小跑过去顺手扔了个雷」。
            // 已经是 `attack` 状态时本来就落在这条三元的前半段，窗口不会打断它：
            // 下面 `attackRestarted` 只认 `attacking`，不会把正在播的那一拳拉回第 0 帧。
            //   `battleState !== 'dead'` 不能省：自愈这种 buff 本来就常在残血时放，
            //  落地半秒内被打死的话，窗口没到期会让尸体保持出拳姿势 —— 与 `unit.charging`
            //  那条「每帧先清、别把出拳姿势带进 idle」是同一类事故。
            const casting = unit.castActionUntil !== undefined && now < unit.castActionUntil
                && unit.battleState !== ZCUnitBattleState.Dead;
            const clip = attacking || charging || castLift > 0 || casting
                ? this.attackClip : moving ? this.moveClip : this.idleClip;
            const attackRestarted = attacking && (unit.completedAttackCount ?? 0) !== this.lastAttackCount;
            this.playClip(clip, attackRestarted);
            this.lastAttackCount = unit.completedAttackCount ?? 0;
            // 「其他玩家」= 非我方席位，与领地染色 / 城墙敌我判定同一个口径（`owner !== ZCOwner.Player`）。
            // 优先级：阵亡 > 其他玩家 > 原色 —— 阵亡那条 alpha 190 已经在表达状态，再叠一层灰没有额外信息。
            this.applyVisualTint(unit.battleState === ZCUnitBattleState.Dead ? ZCUnitView.TINT_DEAD
                : unit.owner === ZCOwner.Player ? ZCUnitView.TINT_WHITE : ZCUnitView.TINT_OTHER_PLAYER);
        }

        this.renderOutline(unit);

        this.renderFallback(unit, definition);
    }

    /** 整体外轮廓：只给「非我方席位 + 没阵亡 + 有 spine 外形可描」的单位显示。 材质缺失（effect 没加载成功）时整层关掉，不影响其余表现。 */
    private renderOutline(unit: DeepReadonly<ZCUnitState>): void {
        const copy = this.outlineCopyNode;
        const skeleton = this.outlineCopySkeleton;
        if (!copy || !skeleton) return;
        const isVisible = this.outlineCopyMaterial !== null && this.visualSkeleton !== null
            && unit.owner !== ZCOwner.Player && unit.battleState !== ZCUnitBattleState.Dead;
        if (copy.active !== isVisible) {
            copy.active = isVisible;
            // 从隐藏恢复显示时强制重对齐一次动画与轨道时间（防止隐藏期间未 update 导致相位脱节）。
            if (isVisible) this.outlineSyncedEpoch = -1;
        }
        if (!isVisible) return;

        // 位置与缩放全归 `attachOutlineCopy` / `applyOutlineCopyScale`，这里只管显隐、颜色与动画对齐。
        if (unit.owner !== this.appliedOutlineCopyOwner) {
            skeleton.color = ZCUnitView.OWNER_EDGE_COLOR[unit.owner];
            this.appliedOutlineCopyOwner = unit.owner;
        }
        this.syncOutlineCopyClip();
    }

    /**
     * 把副本的动画对齐到美术当前那一拍。
     * 只在代次变化（或刚恢复显示）时 `setAnimation`：它会让轨道从头计时，每帧调等于副本永远停在第一帧。
     * 起播后同步主骨架的 `trackTime`；`setAnimation` 返回 null = 骨架还没就绪 ⇒ 不记代次，下一帧再来。
     */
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

    /**
     * 把 `visualAssetScale`（资产客观缩放）与 `visualSize`（`pvpCard.prefabSize`）相乘写进 `visualBaseScale`。
     * 必须拆两层：`initialize` 有「同一 prefab 直接复用美术子树」的早退分支，系数只算一次的话早退会沿用上一次的
     * （改 `prefabSize` 后带错尺寸渲染且不报错）。
     * 顺序不能反：先按 canvas 归一（技术性），再乘 `prefabSize`（表现性）。复用 `Vec3` 实例写入。
     */
    private applyVisualSize(): void {
        const asset = this.visualAssetScale;
        const size = this.visualSize;
        this.visualBaseScale.set(asset.x * size, asset.y * size, asset.z * size);
        // 朝向翻转由 render 每帧按 facing 重算，这里只把基准值写回去；
        // 强制下一帧重写（appliedVisualScaleX 置 NaN ⇒ NaN !== x 恒真）。
        this.appliedVisualScaleX = Number.NaN;
        if (this.visualNode) this.visualNode.setScale(this.visualBaseScale);
        this.applyOutlineCopyScale(this.visualBaseScale.x, this.visualBaseScale.y);
    }

    /**
     * 副本缩放 = 美术缩放 × `OUTLINE_COPY_SCALE` —— 唯一写入口（`applyVisualSize` 与 `render`
     * 的朝向分支都走它）。必须与美术同朝向：副本是整只角色放大后的剪影，朝向反了描边会
     * 从角色的另一侧"长出来"，人马分离。
    */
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

    /**
     * 血条：一格一根，尺寸按英雄 / 普通两档，只在尺寸变化时写一次。
     * 尺寸绝不能每帧写 —— 那是「打一下血条先短一下、下一帧又变回满血」的根因。
     * `ProgressBar._updateBarStatus`：totalLength / progress 的 setter 在值没变时直接 return；
     * 老代码每次把填充条 contentSize 写回 (width, height)，宽度被抹成满条后两个 setter 双双早退 ⇒ 闪一下后停在满条。
     */
    /**
     * 召唤物半透明（舞王 103103 的舞伴）。
     * 口径「半透明的艺术加工」⇒ 模型给 `summonAlpha = 0.5`，这里只负责落到节点上。
     * 走宿主节点的 `UIOpacity` 级联整棵子树：单位美术是 spine + 血条 + 轮廓三套节点，
     * 逐层改 `Sprite.color` 会漏掉 spine。缺省 255，且**必须复位**，否则池化后下一个单位凭空半透明。
     */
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
        const width = definition.hero ? this.barWidthHero : this.barWidth;
        const height = this.barHeight;
        if (width !== this.barAppliedWidth || height !== this.barAppliedHeight) {
            this.barAppliedWidth = width;
            this.barAppliedHeight = height;
            // 填充条比外框窄一圈：外框是「槽」（17 高），填充是槽里那条（8 高、左右各内缩 4）。
            const fillWidth = width - this.barFillInset * 2;
            // 先用「陷阱2.」决定顺序：先写尺寸再设 totalLength，反了高度会停在 prefab 的旧值。
            const barSprite = this.healthBar.barSprite;
            if (barSprite) barSprite.node.getComponent(UITransform).setContentSize(fillWidth, this.barFillHeight);
            this.healthBar.node.getComponent(UITransform).setContentSize(width, height);
            // 填充条锚点是 (0, 0.5)，靠 position 把左缘对齐到外框内沿（与引擎 _initBarSprite 同一算法）。
            if (barSprite) barSprite.node.setPosition(-width / 2 + this.barFillInset, 0, 0);
            this.healthBar.totalLength = fillWidth;
            // 「陷阱1.」：普通单位的 fillWidth 恰好等于 prefab 的 52.8 → 上一行也会因「值没变」早退，
            // 宽度就停在刚写进去的满条上。用一个越界值空写一次，逼 totalLength 必定重算
            // （同一次 render 内同步完成，中间态不会被绘制）。
            this.healthBar.totalLength = fillWidth + 1;
            this.healthBar.totalLength = fillWidth;
        }
        // 血条 Y 必须跟着 `prefabSize` 一起缩放：美术放大后头顶也跟着升
        // （基准 +69~+74，×1.2 就是 +83~+89），而条固定在 +80 就会陷进脑袋里。
        // 宽度不缩 —— 血条宽是「可读性」规格（56/64），跟着美术体型缩到 45 会读不出比例。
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
        // 「被攻击才有血条」：血量比上一帧少 = 这一帧挨了打（近战、弹道、持续伤害
        // 最终都会落到 hp 上）。第一次渲染只记录基线，不然新兵/复用节点一出生就亮条。
        if (this.observedHp !== null && unit.hp < this.observedHp) this.lastDamagedAt = now;
        this.observedHp = unit.hp;
        // 即使血量未变，时间窗口或死亡状态仍可改变可见性。
        this.healthBar.node.active = Number.isFinite(unit.maxHp) && unit.maxHp > 0
            && unit.battleState !== ZCUnitBattleState.Dead
            && isHealthBarVisible(this.lastDamagedAt, now);
        // 扣血白条：被扣掉的那段先变白、0.13s 从右往左缩没。只看比例（不回看 hp），
        // 所以「换了个体但血量一样」不会误起白条；放在可见性之后，白条从血条亮起的那一帧开始计时。
        this.damageTrail.render(this.healthBar, healthBarRatio(unit.hp, unit.maxHp), now);
    }

    /** 没有可用美术 prefab 时的兜底：white 色块 + 「兵 / 弓 / 将」字。 形态与归属没变就不重复赋值（`fallbackKey` 是这三者的指纹）。 */
    private renderFallback(unit: DeepReadonly<ZCUnitState>, definition: Readonly<ZCUnitDefinition>): void {
        // 指纹用位掩码而不是模板字符串：这段每帧每单位都会跑，
        // `${a}|${b}|${c}` 每次都新建一个字符串（46 单位 × 60 帧 ≈ 2800 个/秒），
        // 而它只是拿来判"要不要重画"。四个因子各占一位，够用且零分配。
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

    /** 把美术色复位成原色（复用节点换形态时，上一条命的阵亡灰 / 其他玩家的灰都必须清掉）。*/
    private resetVisualTint(): void {
        this.appliedTint = -1;
        this.applyVisualTint(ZCUnitView.TINT_WHITE);
    }

    /** 给骨架上色：阵亡灰 / 其他玩家的灰都走 `Skeleton.color` 顶点色相乘。 */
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
        // spine 走轨道 0。`setAnimation` 在骨架还没走完 `onLoad`（`this._skeleton` 为 null）时返回 null
        // 且不生效；只在真播上时写 `currentClip`，没写的话下一帧 `render()` 会再试一次（自愈）。
        if (this.visualSkeleton.setAnimation(0, name, true)) {
            this.currentClip = name;
            // 整体外轮廓副本靠这个代次知道「该重新对一次动画了」（见 syncOutlineCopyClip）。
            this.outlineClipEpoch++;
        }
    }
}
