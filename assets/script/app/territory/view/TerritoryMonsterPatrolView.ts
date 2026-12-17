import { Color, instantiate, Node, Prefab, sp, UITransform, type Material, type SpriteFrame } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_MONSTER_PATROL_STEP_MS,
    TERRITORY_PATROL_OUTLINE_SCALE,
    type ITerritoryMonsterPatrol,
} from '../model/TerritoryMonsterPatrol';
import {
    territoryMonsterBubbleLift,
    territoryMonsterBubblePhaseSeconds,
    territoryMonsterBubbleVisible,
} from '../model/TerritoryMonsterBubble';
import { TERRITORY_TEXTS } from '../model/TerritoryTexts';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TERRITORY_PATROL_COLORS } from './TerritoryTheme';
import { TerritoryMonsterBubbleView } from './TerritoryMonsterBubbleView';
import { ensureUiLayerRecursive } from './TerritoryViewUtil';

/** 「没挑战成功」的暗色叠加，数值只认 model 的 `TERRITORY_PATROL_DIM_RGB` */
const PATROL_DIM = TERRITORY_PATROL_COLORS.dim;
/** 描边副本染红，数值只认 model 的 `TERRITORY_PATROL_EDGE_RGB`（与 `ZC_CLIENT_COLORS.enemyEdge` 同源）。 */
const PATROL_EDGE = TERRITORY_PATROL_COLORS.edge;

/** 「整体外轮廓」放大副本：同一份 prefab 的第二个实例，挂 `unit-outline-copy` shader。 */
interface ITerritoryPatrolOutline {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
}

/** 头顶的对话气泡：由 `TerritoryMonsterBubble.prefab` 与 `TerritoryMonsterBubbleView` 自洽渲染。 */
interface ITerritoryPatrolBubble {
    readonly node: Node;
    readonly view: TerritoryMonsterBubbleView;
    /** 显隐节奏的起点（ms）：已按相位往前推过 `phase × 1000`（第 118 批）。 */
    readonly startedAt: number;
}

interface ITerritoryPatrolVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    readonly originalData: sp.SkeletonData;
    readonly outline: ITerritoryPatrolOutline | null;
    /** 头顶气泡：底图没加载到 / 已通关 / 处在「间歇」时为 `null` 或不显示。 */
    bubble: ITerritoryPatrolBubble | null;
    /** 气泡中心相对怪物节点的高度（已按体型系数算好，见 `territoryMonsterBubbleLift`）。 */
    readonly bubbleLift: number;
    /** 这片区是否已挑战成功（`applyLook` 每次 sync 写回）。 */
    cleared: boolean;
    readonly monsterId: number;
    /** `monsterCard.prefabSize`（体型系数），建节点时按它算 `scale`；同一只怪不会中途变。 */
    readonly prefabSize: number;
    scale: number;
    /**
     * **脚底**相对节点位置的纵向偏移（地图像素，负数 = 在节点下方）。
     *
     * 骨架 artboard 的 `y × scale`：脚底对齐的骨架 `y = 0`（脚就在节点原点），
     * 居中骨架 `y = -height / 2`（脚在节点下方半身）。进度条按它贴到怪脚下（第 182d 批）。
     */
    footOffset: number;
    readonly route: readonly number[];
    readonly startedAt: number;
}

/** 由页面把「发布帧」的表现参数一次传进来；老调用方不传 = 不描边、无已通过片区、体型按 1。 */
export interface ITerritoryPatrolRenderOptions {
    readonly redSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    /** `null` = shader 没加载到 ⇒ 只压暗、不画描边（别退化成一只放大的红怪）。 */
    readonly outlineMaterial?: Material | null;
    /** 巡逻野怪的体型系数（`monsterCard.prefabSize`，键 = `monsterCard.id`）。 */
    readonly prefabSizes?: ReadonlyMap<number, number>;
    /** 巡逻区「已挑战成功」的格子；命中的怪取消暗色与红描边。 */
    readonly clearedCells?: ReadonlySet<number>;
    /** 头顶对话气泡的底图（米白 `decor_bubble`，与装饰建筑说明气泡同一张）。 */
    readonly bubbleFrame?: SpriteFrame | null;
}

/** 页面持有的巡逻模型展示；资源在章节加载阶段就绪，帧循环只写位置和朝向。 */
export class TerritoryMonsterPatrolView {
    private readonly visuals = new Map<number, ITerritoryPatrolVisual>();
    private map: object | null = null;
    private layout: ITerritoryMapLayout | null = null;
    private bubbleFrame: SpriteFrame | null = null;

    /** 同一层，天然压在怪物与地块之上）。缺省 = 与本体同层：老调用方不传也不崩。 */
    constructor(
        private readonly parent: Node,
        private readonly bubbleLayer: Node = parent,
        private readonly bubblePrefab: Prefab | null = null,
    ) {}

    sync(map: object, layout: ITerritoryMapLayout, patrols: readonly ITerritoryMonsterPatrol[],
        prefabs: ReadonlyMap<number, Prefab>, now: number,
        options: ITerritoryPatrolRenderOptions = {}): void {
        if (this.map !== map) this.clear();
        this.map = map;
        this.layout = layout;
        const clearedCells = options.clearedCells;
        const material = options.outlineMaterial ?? null;
        const prefabSizes = options.prefabSizes;
        // 底图可能比模型晚到（章节加载是并行的）：每拍都跟着 options 走
        const nextBubbleFrame = options.bubbleFrame ?? null;
        if (this.bubbleFrame !== nextBubbleFrame) {
            this.bubbleFrame = nextBubbleFrame;
            this.destroyBubbles();
        }
        const seen = new Set<number>();
        for (const patrol of patrols) {
            seen.add(patrol.cellId);
            const cleared = clearedCells?.has(patrol.cellId) ?? false;
            const redData = options.redSkeletons?.get(patrol.monsterId) ?? null;
            const prefabSize = prefabSizes?.get(patrol.monsterId) ?? 1;
            let visual = this.visuals.get(patrol.cellId);
            // 体型系数也参与「能不能复用」：同一格换成另一只怪要重建
            if (visual && (visual.monsterId !== patrol.monsterId || visual.prefabSize !== prefabSize)) {
                this.destroyVisual(visual);
                this.visuals.delete(patrol.cellId);
                visual = undefined;
            }
            if (!visual) {
                const prefab = prefabs.get(patrol.monsterId);
                if (!prefab) continue;
                const node = instantiate(prefab);
                const skeleton = node.getComponentInChildren(sp.Skeleton);
                if (!skeleton || !skeleton.skeletonData) {
                    node.destroy();
                    throw new Error(`[Territory] 巡逻野怪 ${patrol.monsterId} 缺少骨骼`);
                }
                const originalData = skeleton.skeletonData;
                if (!cleared && redData) skeleton.skeletonData = redData;
                const runtime = skeleton.skeletonData.getRuntimeData(true);
                let hasIdle = false;
                let hasMove = false;
                if (runtime && runtime.animations) {
                    for (let i = 0; i < runtime.animations.length; i++) {
                        const name = runtime.animations[i].name;
                        if (name === 'idle') hasIdle = true;
                        else if (name === 'move') hasMove = true;
                    }
                }
                if (!(runtime.height > 0) || !hasIdle || !hasMove) {
                    node.destroy();
                    throw new Error(`[Territory] 巡逻野怪 ${patrol.monsterId} 缺少 idle/move 动画或有效尺寸`);
                }
                ensureUiLayerRecursive(node, this.parent.layer, UITransform);
                node.setParent(this.parent);
                // 技术归一（塞进六边格）之后再乘策划的体型系数 —— 顺序不能反
                const scale = HEX_GRID_FACE_HEIGHT * 0.8 / runtime.height * prefabSize;
                const clip = patrol.route.length > 1 ? 'move' : 'idle';
                skeleton.setAnimation(0, clip, true);
                visual = {
                    node, skeleton, originalData, monsterId: patrol.monsterId, prefabSize, scale,
                    outline: this.attachOutline(node, prefab, material, clip, redData),
                    // 气泡按归一后身高 × 体型系数抬：大体型怪的气泡要跟着往上走
                    bubble: null,
                    bubbleLift: territoryMonsterBubbleLift(HEX_GRID_FACE_HEIGHT * 0.8 * prefabSize),
                    footOffset: (Number.isFinite(runtime.y) ? runtime.y : 0) * scale,
                    cleared: false,
                    route: patrol.route, startedAt: now,
                };
                this.visuals.set(patrol.cellId, visual);
            }
            // 底图晚到 / 中途换图：给已经站着的怪补一个气泡（建一次，不再重建）。
            if (!visual.bubble && this.bubbleFrame) {
                visual.bubble = this.createBubble(now, patrol.cellId, patrol.monsterId);
            }
            this.applyLook(visual, cleared, redData);
        }
        for (const [id, visual] of this.visuals) {
            if (seen.has(id)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(id);
        }
        this.step(now);
    }

    /** 构建怪物头顶气泡：实例化 `TerritoryMonsterBubble.prefab` 并委托组件自身渲染。 */
    private createBubble(now: number, cellId: number, monsterId: number): ITerritoryPatrolBubble | null {
        const frame = this.bubbleFrame;
        const prefab = this.bubblePrefab;
        if (!frame || !prefab) return null;
        const node = instantiate(prefab);
        const view = node.getComponent(TerritoryMonsterBubbleView);
        if (!view) {
            node.destroy();
            return null;
        }
        node.layer = this.bubbleLayer.layer;
        node.setParent(this.bubbleLayer);
        view.render(TERRITORY_TEXTS.monsterTaunt, frame);
        const phaseMs = territoryMonsterBubblePhaseSeconds(cellId, monsterId) * 1000;
        return { node, view, startedAt: now - phaseMs };
    }

    /** 建「整体外轮廓」副本 —— 与 `ZCUnitView.attachOutlineCopy` 同一形式 */
    private attachOutline(
        node: Node, prefab: Prefab, material: Material | null, clip: string, redData: sp.SkeletonData | null,
    ): ITerritoryPatrolOutline | null {
        if (!material) return null;
        const copy = instantiate(prefab);
        const skeleton = copy.getComponentInChildren(sp.Skeleton);
        if (!skeleton) {
            copy.destroy();
            return null;
        }
        if (redData) skeleton.skeletonData = redData;
        ensureUiLayerRecursive(copy, this.parent.layer, UITransform);
        copy.setParent(node);
        copy.setSiblingIndex(0);
        copy.setPosition(0, 0, 0);
        copy.setScale(TERRITORY_PATROL_OUTLINE_SCALE, TERRITORY_PATROL_OUTLINE_SCALE, 1);
        skeleton.customMaterial = material;
        // shader 按预乘口径输出（见 effect 顶部注释）；钉死，别依赖美术 prefab 上的勾选。
        skeleton.premultipliedAlpha = true;
        skeleton.color = PATROL_EDGE;
        skeleton.setAnimation(0, clip, true);
        return { node: copy, skeleton };
    }

    private applyLook(visual: ITerritoryPatrolVisual, cleared: boolean, redData: sp.SkeletonData | null): void {
        const data = cleared || !redData ? visual.originalData : redData;
        const skeleton = visual.skeleton;
        if (skeleton.skeletonData !== data) {
            // 诅咒菇等新旧骨架画布不同。换色时保留巡逻进度和动作相位，按新画布重新对齐脚底。
            const time = skeleton.getCurrent(0)?.trackTime ?? 0;
            skeleton.skeletonData = data;
            const runtime = data.getRuntimeData(true);
            visual.scale = HEX_GRID_FACE_HEIGHT * 0.8 / runtime.height * visual.prefabSize;
            visual.footOffset = (Number.isFinite(runtime.y) ? runtime.y : 0) * visual.scale;
            const entry = skeleton.setAnimation(0, visual.route.length > 1 ? 'move' : 'idle', true);
            if (entry) entry.trackTime = time;
        }
        skeleton.color = cleared || redData ? Color.WHITE : PATROL_DIM;
        if (visual.outline) visual.outline.node.active = !cleared;
        // 这句挑衅只在还挡着路的时候说：通关片区那只怪已经转成原色
        visual.cleared = cleared;
    }

    /** 一只怪连同它的头顶气泡一起收掉。 */
    private destroyVisual(visual: ITerritoryPatrolVisual): void {
        if (visual.outline?.skeleton && visual.outline.skeleton.isValid !== false) {
            visual.outline.skeleton.customMaterial = null;
        }
        if (visual.node.isValid) visual.node.destroy();
        const bubble = visual.bubble;
        if (bubble && bubble.node.isValid) bubble.node.destroy();
        visual.bubble = null;
    }

    /** 底图缺席（切章 / 换图）：把已经建好的气泡全收掉，别留半透明的空壳。 */
    private destroyBubbles(): void {
        for (const visual of this.visuals.values()) {
            const bubble = visual.bubble;
            if (bubble && bubble.node.isValid) bubble.node.destroy();
            visual.bubble = null;
        }
    }

    /** 当前是否有在渲染的巡逻怪（供更新循环判断是否需要推进）。 */
    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    /**
     * 这一格巡逻怪**脚底**相对格心的纵向偏移（地图像素）；这一格没怪 ⇒ `null`。
     *
     * 走「格心 + 固定偏移」而不是读 `node.position`：巡逻怪每帧沿 route 插值，读实时位置会让
     * 挂在承载格上的进度条跟着上下跳；而它待在承载格时又恰好就是「格心 + 脚底偏移」。
     */
    footOffsetOf(cellId: number): number | null {
        const visual = this.visuals.get(cellId);
        if (!visual) return null;
        return HEX_GRID_CONTENT_LIFT + visual.footOffset;
    }

    step(now: number): void {
        if (this.visuals.size === 0 || !this.layout) return;
        for (const visual of this.visuals.values()) {
            if (visual.route.length === 0) continue;
            const elapsed = Math.max(0, now - visual.startedAt);
            const index = Math.floor(elapsed / TERRITORY_MONSTER_PATROL_STEP_MS) % visual.route.length;
            const from = this.layout.points.get(visual.route[index]);
            const to = this.layout.points.get(visual.route[(index + 1) % visual.route.length]);
            if (!from || !to) continue;
            const progress = elapsed % TERRITORY_MONSTER_PATROL_STEP_MS / TERRITORY_MONSTER_PATROL_STEP_MS;
            const x = from.x + (to.x - from.x) * progress;
            const y = from.y + (to.y - from.y) * progress + HEX_GRID_CONTENT_LIFT;
            visual.node.setPosition(x, y, 0);
            visual.node.setScale(to.x < from.x ? -visual.scale : visual.scale, visual.scale, visual.scale);
            // 头顶气泡按同一拍的落点算：由气泡 Item 组件自身写位置与显隐。
            if (visual.bubble) {
                visual.bubble.view.setPosition(x, y + visual.bubbleLift);
                visual.bubble.view.setVisible(!visual.cleared
                    && territoryMonsterBubbleVisible((now - visual.bubble.startedAt) / 1000));
            }
            // 副本与本体锁相：两套 spine 各自按 dt 推进，隐藏 / 补建过一帧就会错拍
            const outline = visual.outline;
            if (!outline || !outline.node.active) continue;
            const mainEntry = visual.skeleton.getCurrent?.(0);
            const copyEntry = outline.skeleton.getCurrent?.(0);
            if (mainEntry && copyEntry) copyEntry.trackTime = mainEntry.trackTime;
        }
    }

    clear(): void {
        // 副本是本体子节点，destroy 本体时一并收掉，不要在这里再 destroy 一次；
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
        this.map = null;
        this.layout = null;
    }
}
