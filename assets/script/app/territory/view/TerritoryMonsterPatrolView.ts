import { Color, instantiate, Label, Node, Prefab, sp, Sprite, UITransform, type Material, type SpriteFrame } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_MONSTER_PATROL_STEP_MS,
    TERRITORY_PATROL_OUTLINE_SCALE,
    type ITerritoryMonsterPatrol,
} from '../model/TerritoryMonsterPatrol';
import {
    TERRITORY_MONSTER_BUBBLE_FONT_SIZE,
    TERRITORY_MONSTER_BUBBLE_HEIGHT,
    TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT,
    territoryMonsterBubbleLift,
    territoryMonsterBubblePhaseSeconds,
    territoryMonsterBubbleVisible,
    territoryMonsterBubbleWidth,
} from '../model/TerritoryMonsterBubble';
import { TERRITORY_TEXTS } from '../application/TerritoryTexts';
import {
    TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
    TERRITORY_DECORATION_BUBBLE_PADDING_X,
    TERRITORY_DECORATION_BUBBLE_TEXT_Y,
} from '../model/TerritoryLevelBubble';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TERRITORY_PATROL_COLORS } from './TerritoryTheme';

/**
 * 「没挑战成功」的暗色叠加，数值只认 model 的 `TERRITORY_PATROL_DIM_RGB`
 * （与 `ZCUnitView.OTHER_PLAYER_TINT` 同源）。走 `sp.Skeleton.color`（顶点色相乘），
 * 不是给节点盖一层黑 Sprite —— 后者会把怪外面的透明区域也涂黑，读成一块黑板
 * 而不是「这只怪暗下来了」。
 */
const PATROL_DIM = TERRITORY_PATROL_COLORS.dim;
/** 描边副本染红，数值只认 model 的 `TERRITORY_PATROL_EDGE_RGB`（与 `ZC_CLIENT_COLORS.enemyEdge` 同源）。 */
const PATROL_EDGE = TERRITORY_PATROL_COLORS.edge;

/** 「整体外轮廓」放大副本：同一份 prefab 的第二个实例，挂 `unit-outline-copy` shader。 */
interface ITerritoryPatrolOutline {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
}

/**
 * 头顶的对话气泡：白底（九宫格）+ 一行**黑字**（不描边）。
 *
 * 它**不挂在怪物节点下面** —— 怪物节点每帧都会被 `setScale(±s, s)` 翻面，
 * 挂进去等于让文字跟着镜像、字号跟着体型缩放。这里单独放一层（地图的徽标层，
 * 与关卡编号气泡同一层），位置由 `step` 按怪物当前位置算。
 *
 * 显隐也由 `step` 管：一轮 15 秒里露 3 秒、藏 12 秒（见 `territoryMonsterBubbleVisible`），
 * 不再常驻 —— 一直挂着会压住地块上的奖励数字。每只的**起始相位**按格子散开
 * （`territoryMonsterBubblePhaseSeconds`），同一屏几只怪不会在进图那一帧一起弹。
 */
interface ITerritoryPatrolBubble {
    readonly node: Node;
    /**
     * 显隐节奏的起点（ms）：**已按相位往前推过** `phase × 1000`（第 118 批）。
     *
     * 所以 `now - startedAt` 一出生就等于 `phase`，直接喂 `territoryMonsterBubbleVisible`
     * 就是「这只怪已经说了 phase 秒」；不要再单独存一份相位（两处各减一次就会减成两倍）。
     */
    readonly startedAt: number;
}

interface ITerritoryPatrolVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    readonly outline: ITerritoryPatrolOutline | null;
    /** 头顶气泡：底图没加载到 / 已通关 / 处在「间歇」时为 `null` 或不显示。 */
    bubble: ITerritoryPatrolBubble | null;
    /** 气泡中心相对怪物节点的高度（已按体型系数算好，见 `territoryMonsterBubbleLift`）。 */
    readonly bubbleLift: number;
    /**
     * 这片区是否已挑战成功（`applyLook` 每次 sync 写回）。
     *
     * 气泡的 `active` 由 `step` 独占：它要同时看「是不是敌人」与「是不是露脸那 3 秒」，
     * 两处各写一半就会被对方掰回去（`sync` 里 `applyLook` 之后紧跟 `step`，谁后写谁算数）。
     */
    cleared: boolean;
    readonly monsterId: number;
    /** `monsterCard.prefabSize`（体型系数），建节点时按它算 `scale`；同一只怪不会中途变。 */
    readonly prefabSize: number;
    readonly scale: number;
    readonly route: readonly number[];
    readonly startedAt: number;
}

/** 由页面把「发布帧」的表现参数一次传进来；老调用方不传 = 不描边、无已通过片区、体型按 1。 */
export interface ITerritoryPatrolRenderOptions {
    /** `null` = shader 没加载到 ⇒ 只压暗、不画描边（别退化成一只放大的红怪）。 */
    readonly outlineMaterial?: Material | null;
    /**
     * 巡逻野怪的体型系数（`monsterCard.prefabSize`，键 = `monsterCard.id`）。
     *
     * 缺项 ⇒ 1。它与 `HEX_GRID_FACE_HEIGHT / runtime.height` 的技术归一是**相乘**关系
     * （同 `ZCUnitView.applyVisualSize`）：归一负责「塞进格子」，它负责「策划要多大」。
     */
    readonly prefabSizes?: ReadonlyMap<number, number>;
    /** 巡逻区「已挑战成功」的格子；命中的怪取消暗色与红描边。 */
    readonly clearedCells?: ReadonlySet<number>;
    /**
     * 头顶对话气泡的底图（米白 `decor_bubble`，与装饰建筑说明气泡同一张）。
     *
     * 缺省 / `null` ⇒ **不建气泡**（图没加载到就不要冒一个半透明方块）。
     */
    readonly bubbleFrame?: SpriteFrame | null;
}

/** 页面持有的巡逻模型展示；资源在章节加载阶段就绪，帧循环只写位置和朝向。 */
export class TerritoryMonsterPatrolView {
    private readonly visuals = new Map<number, ITerritoryPatrolVisual>();
    private map: object | null = null;
    private layout: ITerritoryMapLayout | null = null;
    private bubbleFrame: SpriteFrame | null = null;

    /**
     * @param parent 怪物本体所在的层（地图的 `StationIconLayer`）。
     * @param bubbleLayer 头顶对话气泡所在的层（地图的 `StationBadgeLayer` —— 与关卡编号气泡
     *        同一层，天然压在怪物与地块之上）。缺省 = 与本体同层：老调用方不传也不崩。
     */
    constructor(private readonly parent: Node, private readonly bubbleLayer: Node = parent) {}

    sync(map: object, layout: ITerritoryMapLayout, patrols: readonly ITerritoryMonsterPatrol[],
        prefabs: ReadonlyMap<number, Prefab>, now: number,
        options: ITerritoryPatrolRenderOptions = {}): void {
        if (this.map !== map) this.clear();
        this.map = map;
        this.layout = layout;
        const clearedCells = options.clearedCells;
        const material = options.outlineMaterial ?? null;
        const prefabSizes = options.prefabSizes;
        // 底图可能比模型晚到（章节加载是并行的）：每拍都跟着 options 走，
        // 后半拍的图到了，下一拍就给已存在的怪补上气泡。
        this.bubbleFrame = options.bubbleFrame ?? null;
        if (!this.bubbleFrame) this.destroyBubbles();
        const seen = new Set<number>();
        for (const patrol of patrols) {
            seen.add(patrol.cellId);
            const prefabSize = prefabSizes?.get(patrol.monsterId) ?? 1;
            let visual = this.visuals.get(patrol.cellId);
            // 体型系数也参与「能不能复用」：同一格换成另一只怪要重建，
            // 同一只怪但表里改了 prefabSize（热更 / 重新发布章节）同样要按新值长。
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
                this.prepare(node);
                node.setParent(this.parent);
                // 技术归一（塞进六边格）之后再乘策划的体型系数 —— 顺序不能反：
                // 反了等于让「格子多大」跟着美术体量走，巨型怪的格子会撑爆。
                const scale = HEX_GRID_FACE_HEIGHT * 0.8 / runtime.height * prefabSize;
                const clip = patrol.route.length > 1 ? 'move' : 'idle';
                skeleton.setAnimation(0, clip, true);
                visual = {
                    node, skeleton, monsterId: patrol.monsterId, prefabSize, scale,
                    outline: this.attachOutline(node, prefab, material, clip),
                    // 气泡按**归一后身高 × 体型系数**抬：大体型怪的气泡要跟着往上走，
                    // 否则巨型怪的胸腔会把气泡整个吞掉。
                    bubble: null,
                    bubbleLift: territoryMonsterBubbleLift(HEX_GRID_FACE_HEIGHT * 0.8 * prefabSize),
                    cleared: false,
                    route: patrol.route, startedAt: now,
                };
                this.visuals.set(patrol.cellId, visual);
            }
            // 底图晚到 / 中途换图：给已经站着的怪补一个气泡（建一次，不再重建）。
            if (!visual.bubble && this.bubbleFrame) {
                visual.bubble = this.createBubble(now, patrol.cellId, patrol.monsterId);
            }
            // 未通关为暗色与红描边，通关后恢复原色并收起副本轮廓；全量写回防状态残留。
            this.applyLook(visual, clearedCells?.has(patrol.cellId) ?? false);
        }
        for (const [id, visual] of this.visuals) {
            if (seen.has(id)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(id);
        }
        this.step(now);
    }

    /**
     * 建头顶的对话气泡：米白九宫格底图 + 一行**纯黑字、不描边**（只有一种长相）。
     *
     * 🔴 宽度按实测文本宽撑开（`NONE` + `updateRenderData` 同帧读真实宽，与
     * `TerritoryStationView.applyDecorationBubbleLayout` 同手法）：8 个字 ≈ 128px，
     * 不撑开就会挤在 94 宽的原图里、圆角被字压住。
     *
     * 🔴 `startedAt` 要**减掉这一格的相位**（`territoryMonsterBubblePhaseSeconds`）：
     * 同一拍 `sync` 会把全图的怪一起建出来，不减相位就是所有气泡在第 0 帧一起弹
     * （2026-12-04 用户：「不要同时弹出，给个随机延时」）。
     */
    private createBubble(now: number, cellId: number, monsterId: number): ITerritoryPatrolBubble | null {
        const frame = this.bubbleFrame;
        if (!frame) return null;
        const node = new Node('MonsterBubble');
        node.layer = this.bubbleLayer.layer;
        node.setParent(this.bubbleLayer);
        const transform = node.addComponent(UITransform);
        // 先给最小宽占位，量完文字再按实测宽重写（下面 `setContentSize(width, ...)`）。
        transform.setContentSize(TERRITORY_DECORATION_BUBBLE_MIN_WIDTH, TERRITORY_MONSTER_BUBBLE_HEIGHT);
        const sprite = node.addComponent(Sprite);
        sprite.spriteFrame = frame;
        // 九宫格：圆角与下方尖角留在固定区，只拉中间那段（原图 94 宽装不下 8 个字）。
        sprite.type = Sprite.Type.SLICED;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;

        const textNode = new Node('Text');
        textNode.layer = node.layer;
        textNode.setParent(node);
        const textTransform = textNode.addComponent(UITransform);
        textTransform.setContentSize(TERRITORY_DECORATION_BUBBLE_MIN_WIDTH - TERRITORY_DECORATION_BUBBLE_PADDING_X * 2,
            TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT);
        // 字块落在**白框主体**的正中，而不是气泡节点中心（节点中心含下方尖角 ⇒ 字会矮 4px）。
        // 与装饰建筑那只说明气泡同一个常量：两者共用一张底图，字就必须坐在同一条线上
        // （2026-12-04 用户：「野怪的文案……要和推土机的一致」，指的就是这个偏下）。
        textNode.setPosition(0, TERRITORY_DECORATION_BUBBLE_TEXT_Y, 0);
        const label = textNode.addComponent(Label);
        label.string = TERRITORY_TEXTS.monsterTaunt;
        label.fontSize = TERRITORY_MONSTER_BUBBLE_FONT_SIZE;
        label.lineHeight = TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT;
        label.isBold = true;
        // 字距显式写 0：编号胶囊是 -1（给 `1-1` 收紧用），气泡这一族不许继承那个口径。
        label.spacingX = 0;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        // 白底上黑字本来就有足够对比：不描边（描边会把 16 号字的笔画糊成一团）。
        label.color = Color.BLACK;
        label.enableOutline = false;
        label.outlineWidth = 0;
        label.overflow = Label.Overflow.NONE;
        const update = label.updateRenderData;
        if (typeof update === 'function') update.call(label, true);
        const width = territoryMonsterBubbleWidth(textTransform.contentSize.width);
        transform.setContentSize(width, TERRITORY_MONSTER_BUBBLE_HEIGHT);
        // 文字框按「气泡宽 − 左右留白」重写；量完切回 `SHRINK` 兜底（字体比预期宽时缩字不溢出）。
        textTransform.setContentSize(Math.max(0, width - TERRITORY_DECORATION_BUBBLE_PADDING_X * 2),
            TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT);
        label.overflow = Label.Overflow.SHRINK;
        // 相位往前推：这一只的世界里「已经说了 phase 秒」，于是首次露脸自然被推迟到
        // CYCLE − phase 秒后（phase < SHOW 的那几只当场就露）—— 同屏才不是一起弹。
        const phaseMs = territoryMonsterBubblePhaseSeconds(cellId, monsterId) * 1000;
        return { node, startedAt: now - phaseMs };
    }

    /** 每个子节点都要有 UITransform，否则 spine 在 UI 层不渲染（怪物 prefab 未必带）。 */
    private prepare(child: Node): void {
        child.layer = this.parent.layer;
        if (!child.getComponent(UITransform)) child.addComponent(UITransform);
        for (const item of child.children) this.prepare(item);
    }

    /**
     * 建「整体外轮廓」副本 —— 与 `ZCUnitView.attachOutlineCopy` 同一形式：
     * 同一份 prefab 的第二个实例、放大 1.08、只画不透明像素、排在本体后面。
     *
     * 子序：Cocos 2D 按树深度优先画，副本插到本体子节点第 0 位 ⇒ 先画副本、
     * 后画原骨架，大出来的那一圈才是「边」；顺序反了整只怪会变成一个红色块。
     */
    private attachOutline(
        node: Node, prefab: Prefab, material: Material | null, clip: string,
    ): ITerritoryPatrolOutline | null {
        if (!material) return null;
        const copy = instantiate(prefab);
        const skeleton = copy.getComponentInChildren(sp.Skeleton);
        if (!skeleton) {
            copy.destroy();
            return null;
        }
        this.prepare(copy);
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

    private applyLook(visual: ITerritoryPatrolVisual, cleared: boolean): void {
        // 通关 = 原色（`Color.WHITE`，与 `ZCUnitView.applyVisualTint` 的「正常态」同一份白），
        // 未通关 = 压暗；每次 sync 都写绝对值，节点按 cellId 复用，不许残留上一次的状态。
        visual.skeleton.color = cleared ? Color.WHITE : PATROL_DIM;
        if (visual.outline) visual.outline.node.active = !cleared;
        // 这句挑衅只在**还挡着路**的时候说：通关片区那只怪已经转成原色、
        // 不再是敌人了，再把这句话挂在它头上就是自相矛盾（2026-11-20 口径：怪还在，只是不凶了）。
        //
        // 只记状态、不碰 `active` —— 气泡还要叠一条「露 3 秒 / 藏 12 秒」的时间闸，
        // 那个只有 `step` 有 `now`（下面 `step` 里用 `cleared` 一起算）。
        visual.cleared = cleared;
    }

    /**
     * 一只怪连同它的头顶气泡一起收掉。
     *
     * 气泡**不是**怪物节点的子节点（那会被翻面 / 缩放），所以 `node.destroy()` 收不到它，
     * 必须在这里单独 destroy —— 漏一次就是切章后地图上飘着一句没主的话。
     *
     * 🔴 必须判 `isValid`：这两个节点都挂在地图节点树里，`TerritoryMapView.onDestroy → clear`
     * 跑到时引擎已经先收完了子节点（`Node._onPreDestroyBase` 先 `_destroyImmediate` children、
     * 再销毁组件），此时再 `destroy()` 就是「destroy a object twice」（warnID 5000）。
     */
    private destroyVisual(visual: ITerritoryPatrolVisual): void {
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

    step(now: number): void {
        if (this.visuals.size === 0) return;
        for (const visual of this.visuals.values()) {
            const elapsed = Math.max(0, now - visual.startedAt);
            const index = Math.floor(elapsed / TERRITORY_MONSTER_PATROL_STEP_MS) % visual.route.length;
            const from = this.layout.points.get(visual.route[index]);
            const to = this.layout.points.get(visual.route[(index + 1) % visual.route.length]);
            const progress = elapsed % TERRITORY_MONSTER_PATROL_STEP_MS / TERRITORY_MONSTER_PATROL_STEP_MS;
            const x = from.x + (to.x - from.x) * progress;
            const y = from.y + (to.y - from.y) * progress + HEX_GRID_CONTENT_LIFT;
            visual.node.setPosition(x, y, 0);
            visual.node.setScale(to.x < from.x ? -visual.scale : visual.scale, visual.scale, visual.scale);
            // 头顶气泡按**同一拍**的落点算：怪物每帧都在走，气泡要是自己算一套就会脱拍。
            // 不判 `active`：藏起来的那 12 秒也要跟着挪，免得下一轮露脸时停在老位置。
            if (visual.bubble) {
                visual.bubble.node.setPosition(x, y + visual.bubbleLift, 0);
                // 显隐 = 「还挡着路」× 「处在露脸的那 3 秒」：每帧写绝对值。
                // `startedAt` 里已经减过相位（建气泡时），所以这里一出生就不是 0 ——
                // 同屏几只怪各说各的节奏，不会在第 0 帧一起弹。
                visual.bubble.node.active = !visual.cleared
                    && territoryMonsterBubbleVisible((now - visual.bubble.startedAt) / 1000);
            }
            // 副本与本体锁相：两套 spine 各自按 dt 推进，隐藏 / 补建过一帧就会错拍，
            // 看起来像「红边慢半拍跟着怪跑」。`getCurrent?.` 兼容骨架尚未起播。
            const outline = visual.outline;
            if (!outline || !outline.node.active) continue;
            const mainEntry = visual.skeleton.getCurrent?.(0);
            const copyEntry = outline.skeleton.getCurrent?.(0);
            if (mainEntry && copyEntry) copyEntry.trackTime = mainEntry.trackTime;
        }
    }

    clear(): void {
        // 副本是本体子节点，destroy 本体时一并收掉，不要在这里再 destroy 一次；
        // 气泡不是子节点 ⇒ 走 `destroyVisual` 一起收。
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
        this.map = null;
        this.layout = null;
    }
}
