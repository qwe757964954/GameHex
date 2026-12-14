import { instantiate, Node, sp, UITransform, type Material, type Prefab } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';
import type { ITerritoryBossGuard } from '../model/TerritoryBossGuard';
import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../model/TerritoryConditionBubble';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TERRITORY_PATROL_OUTLINE_SCALE } from '../model/TerritoryMonsterPatrol';
import { TERRITORY_PATROL_COLORS } from './TerritoryTheme';
import { ensureUiLayerRecursive, resolveIdleSkeletonClip } from './TerritoryViewUtil';

/** BOSS 形象的体型倍率上限。 */
export const TERRITORY_BOSS_GUARD_SCALE_MAX = 2;

/**
 * 模型 prefab 里可选的「编号气泡锚点」子节点名（2026-12-09 第 160 批）。
 *
 * 默认不用：顶端按**骨架 artboard**（`SkeletonData.y / height`）逐模型实测。
 * 某个模型的 artboard 跟可见像素差得多（美术把叶子 / 装饰画到画框外）时，在**模型 prefab**
 * 里加一个空节点改名 `bubbleAnchor`，把它拖到「气泡底边该在的位置」即可 —— 不用改代码，
 * 也不用重新导表。值读的是 `node.position.y`（prefab 单位，与骨架同一坐标系）。
 */
export const TERRITORY_BOSS_BUBBLE_ANCHOR = TERRITORY_MODEL_BUBBLE_ANCHOR;

/** 技术归一基线：与 PatrolView 的 `HEX_GRID_FACE_HEIGHT * 0.8` 同值 */
const BOSS_GUARD_FACE_FILL = 0.8;

/** 「整体外轮廓」放大副本：同一份 prefab 的第二个实例，挂 `unit-outline-copy` shader。 */
interface ITerritoryBossOutline {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
}

interface ITerritoryBossVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    /**
     * 红描边放大副本（2026-12-08 第 158 批）。`null` = 材质没加载到 ⇒ 只压暗、不描边，
     * 绝不退化成「一只放大的红 BOSS」；材质比模型晚到时由 {@link sync} 补挂，不重建节点。
     */
    outline: ITerritoryBossOutline | null;
    /** 本体播的那段待机动画名（补挂描边副本时按同一段起播）。 */
    readonly clip: string;
    readonly monsterId: number;
    /** `monsterCard.prefabSize`（策划体型）；同表同列，与巡逻野怪同一口径。 */
    readonly prefabSize: number;
    /** `defenceModWave.monsterSize`（已封顶）。 */
    readonly monsterSize: number;
    readonly scale: number;
    /** 渲染高度（地图像素）：缩放后骨架顶到脚的距离。 */
    readonly height: number;
    /**
     * **脚底**相对节点位置的纵向偏移（地图像素，负数 = 在节点下方）：骨架 artboard 的
     * `y × scale`。进度条按它贴到 BOSS 脚下（2026-12-10 第 182d 批）。
     */
    readonly footOffset: number;
    /**
     * 可见顶端到**节点位置**的距离（地图像素）—— 编号气泡按它抬（第 157 / 160 批）。
     *
     * 不是 `height / 2`：`sp.Skeleton` 把骨架挂在节点原点上，原点在哪取决于骨架 artboard 的
     * `y`（脚底对齐时原点在脚，居中时在一半）⇒ 顶端 = `(y + height) × scale`（见 {@link measureTop}）。
     * 早先按「居中」写死半高，碰上脚底对齐的骨架就把气泡放到胸腹上（用户看到的「气泡压头顶」）。
     */
    readonly top: number;
}

/**
 * BOSS 关承载格上的 BOSS 待机形象（`spine`，只播待机）。
 *
 * 2026-12-08 第 158 批用户：「boss 也要叠暗和描边」—— 站在地图上的 BOSS 同样是**还没打穿的敌人**，
 * 与巡逻宝箱怪同一形式：主骨架压暗 `#828282` + 整只放大 `1.08` 的红色描边副本
 * （`shaders/unit-outline-copy`）。数值、配色、缩放全部读 `model/TerritoryMonsterPatrol` /
 * `view/TerritoryTheme` 的真源，**不在这里写魔数**（改一处两边一起走）。
 */
export class TerritoryBossGuardView {
    private readonly visuals = new Map<number, ITerritoryBossVisual>();

    constructor(private readonly parent: Node) {}

    /**
     * @param outlineMaterial 描边副本的 `unit-outline-copy` 材质（`art.monsterOutlineMaterial`）。
     *   `null` / 缺省 = shader 没加载到 ⇒ 只压暗，不描边（与巡逻野怪同一条降级口径）。
     */
    sync(
        layout: ITerritoryMapLayout,
        guards: readonly ITerritoryBossGuard[],
        prefabs: ReadonlyMap<number, Prefab> | undefined,
        prefabSizes: ReadonlyMap<number, number> | undefined,
        outlineMaterial: Material | null = null,
    ): void {
        const seen = new Set<number>();
        for (const guard of guards) {
            const prefab = prefabs?.get(guard.monsterId);
            if (!prefab) continue;
            const prefabSize = prefabSizes?.get(guard.monsterId) ?? 1;
            const sizeScale = bossGuardSizeScale(guard.monsterSize);
            const point = layout.points.get(guard.cellId);
            if (!point) continue;
            seen.add(guard.cellId);
            let visual = this.visuals.get(guard.cellId);
            // 同一格换成另一只 BOSS（切章 / 表改了）或体型变了 ⇒ 重建，不复用旧骨架。
            if (visual && (visual.monsterId !== guard.monsterId
                || visual.prefabSize !== prefabSize || visual.monsterSize !== sizeScale)) {
                this.destroyVisual(visual);
                this.visuals.delete(guard.cellId);
                visual = undefined;
            }
            if (!visual) {
                visual = this.createVisual(guard, prefab, prefabSize, sizeScale);
                if (!visual) continue;
                this.visuals.set(guard.cellId, visual);
            }
            // 材质比模型晚到（章节加载是并行的）：补挂副本，不重建骨架 —— 重建会让待机重新起播一下。
            if (!visual.outline) {
                visual.outline = this.attachOutline(visual.node, prefab, outlineMaterial, visual.clip);
            }
            // 位置每拍写一次（换章 / 换布局 / 单元格尺寸变化都跟着走），与建筑落点同源。
            visual.node.setPosition(point.x, point.y + HEX_GRID_CONTENT_LIFT, 0);
        }
        for (const [cellId, visual] of this.visuals) {
            if (seen.has(cellId)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(cellId);
        }
    }

    /** 当前是否有在渲染的 BOSS（供更新循环 / 页面判「这一帧要不要推进骨骼」）。 */
    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    /** 这一格 BOSS 的渲染高度（地图像素）：缩放后骨架顶到脚的距离。 */
    heightOf(cellId: number): number {
        return this.visuals.get(cellId)?.height ?? 0;
    }

    /**
     * 这一格 BOSS 的**可见顶端**（地图像素，从节点位置往上算）—— 编号气泡抬到它头顶。
     *
     * 与 {@link heightOf} 分开：高度是「骨架总高」，顶端还要看骨架原点落在哪儿。
     * 这一格没有 BOSS 时返回 0（地图据此走「按建筑帧估高」的老路）。
     */
    topOf(cellId: number): number {
        return this.visuals.get(cellId)?.top ?? 0;
    }

    /**
     * 这一格 BOSS **脚底**相对格心的纵向偏移（地图像素）；这一格没有 BOSS ⇒ `null`。
     *
     * `HEX_GRID_CONTENT_LIFT + artboard.y × scale`：BOSS 的节点本身就落在 `格心 + LIFT`，
     * 脚底再按骨架原点往下让一档（脚底对齐的骨架这档是 0）。进度条贴它（第 182d 批）。
     */
    footOffsetOf(cellId: number): number | null {
        const visual = this.visuals.get(cellId);
        if (!visual) return null;
        return HEX_GRID_CONTENT_LIFT + visual.footOffset;
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
    }

    private createVisual(
        guard: ITerritoryBossGuard, prefab: Prefab, prefabSize: number, sizeScale: number,
    ): ITerritoryBossVisual | null {
        const node = instantiate(prefab);
        const skeleton = node.getComponentInChildren(sp.Skeleton);
        if (!skeleton || !skeleton.skeletonData) {
            node.destroy();
            console.warn(`[Territory] BOSS 形象 ${guard.monsterId} 缺少骨骼，这一格保留建筑样式`);
            return null;
        }
        const runtime = skeleton.skeletonData.getRuntimeData(true);
        if (!runtime || !(runtime.height > 0)) {
            node.destroy();
            console.warn(`[Territory] BOSS 形象 ${guard.monsterId} 骨架尺寸无效，这一格保留建筑样式`);
            return null;
        }
        ensureUiLayerRecursive(node, this.parent.layer, UITransform);
        node.setParent(this.parent);
        // 缩放顺序：先按六边格高度归一，再乘 prefab 体型与关卡通配倍率。
        const scale = HEX_GRID_FACE_HEIGHT * BOSS_GUARD_FACE_FILL / runtime.height * prefabSize * sizeScale;
        node.setScale(scale, scale, 1);
        const clip = resolveIdleSkeletonClip(skeleton);
        if (clip) skeleton.setAnimation(0, clip, true);
        // 站在图上的 BOSS **一定还没打穿**（`buildTerritoryBossGuards` 口径 ③：通关即收），
        // 所以这里恒压暗、恒挂红描边 —— 与「没挑战成功的巡逻怪」完全同一形式。
        skeleton.color = TERRITORY_PATROL_COLORS.dim;
        const height = HEX_GRID_FACE_HEIGHT * BOSS_GUARD_FACE_FILL * prefabSize * sizeScale;
        return {
            node, skeleton, outline: null, clip,
            monsterId: guard.monsterId, prefabSize, monsterSize: sizeScale, scale,
            height,
            footOffset: (Number.isFinite(runtime.y) ? runtime.y : 0) * scale,
            top: this.measureTop(node, runtime, scale, height),
        };
    }

    /**
     * 建「整体外轮廓」放大副本 —— 与 `ZCUnitView.attachOutlineCopy` / 巡逻野怪同一形式。
     *
     * 四条缺一条就「结算正常、画面全无」：材质缺失整支不建、副本排 `siblingIndex = 0`（先画才有边）、
     * 挂 `customMaterial`、钉死 `premultipliedAlpha`（shader 按预乘口径输出）。
     */
    private attachOutline(
        node: Node, prefab: Prefab, material: Material | null, clip: string,
    ): ITerritoryBossOutline | null {
        if (!material) return null;
        const copy = instantiate(prefab);
        const skeleton = copy.getComponentInChildren(sp.Skeleton);
        if (!skeleton) {
            copy.destroy();
            return null;
        }
        ensureUiLayerRecursive(copy, this.parent.layer, UITransform);
        copy.setParent(node);
        copy.setSiblingIndex(0);
        copy.setPosition(0, 0, 0);
        // 副本是本体子节点 ⇒ 这个 1.08 叠在本体缩放之上，整只角色（含体型倍率）一起放大。
        copy.setScale(TERRITORY_PATROL_OUTLINE_SCALE, TERRITORY_PATROL_OUTLINE_SCALE, 1);
        skeleton.customMaterial = material;
        skeleton.premultipliedAlpha = true;
        skeleton.color = TERRITORY_PATROL_COLORS.edge;
        if (clip) skeleton.setAnimation(0, clip, true);
        return { node: copy, skeleton };
    }

    /**
     * 编号气泡的锚高：可见顶端到节点位置的距离（地图像素，2026-12-09 第 160 批）。
     *
     * 🔴 读数走**骨架 artboard**（`SkeletonData.y / height`），不读 prefab 里序列化的
     * `UITransform.getBoundingBox()`：模型 prefab 大量是从别的模型复制出来的，里面留着
     * `942×769` 的旧框（与 `.skel` 头对不上），而 `sp.Skeleton._updateUITransform` 只在
     * `skeletonData` 走 setter 时才写 —— 拿到旧框算出来的顶端只到半身，气泡就压在 BOSS 身上
     * （12-08 用户截图，实测正好落在「半高」那一档，逐模型都一样错）。
     *
     * 可见顶端 = `(artboard.y + artboard.height) × 缩放 × 描边倍率`：
     * 红描边是整只 BOSS 放大 `TERRITORY_PATROL_OUTLINE_SCALE`，轮廓的最上沿比本体还高一档，
     * 气泡不躲开就会被那圈红边啃掉半个底。
     *
     * prefab 里配了 `bubbleAnchor` 就以它的 `y` 为准 —— 逐模型人工微调的口子，
     * 见 {@link TERRITORY_BOSS_BUBBLE_ANCHOR}。
     */
    private measureTop(
        node: Node,
        runtime: { readonly y: number; readonly height: number },
        scale: number,
        height: number,
    ): number {
        const anchor = typeof node.getChildByName === 'function'
            ? node.getChildByName(TERRITORY_BOSS_BUBBLE_ANCHOR) : null;
        const anchorY = anchor ? anchor.position.y : 0;
        if (Number.isFinite(anchorY) && anchorY > 0) return anchorY * scale;
        return bossGuardVisibleTop(runtime, scale * TERRITORY_PATROL_OUTLINE_SCALE, height / 2);
    }

    private destroyVisual(visual: ITerritoryBossVisual): void {
        // 先解绑动态描边材质再销毁节点，防止后续材质释放触发渲染层空指针。
        if (visual.outline?.skeleton && visual.outline.skeleton.isValid !== false) {
            visual.outline.skeleton.customMaterial = null;
        }
        // 副本是本体子节点，destroy 本体时一并收掉，不要在这里再 destroy 一次。
        if (visual.node.isValid) visual.node.destroy();
    }
}

/** `monsterSize` → 体型倍率：缺省或 <=1 按 1，超过上限封顶。 */
export function bossGuardSizeScale(monsterSize: number | null | undefined): number {
    const size = Number(monsterSize);
    if (!Number.isFinite(size) || size <= 1) return 1;
    return Math.min(TERRITORY_BOSS_GUARD_SCALE_MAX, size);
}

/**
 * 骨架可见顶端到节点位置的距离（地图像素，2026-12-08 第 157 批 / 第 160 批改输入）。
 *
 * @param box 骨架 **artboard**：`sp.SkeletonData.getRuntimeData()`（`y` 是画框下边、
 *   `y + height` 是上边）。原点在脚底时 `y = 0`；居中时 `y = -height / 2`。
 *   🔴 别传 `UITransform.getBoundingBox()`：模型 prefab 里的序列化框大量是复制来的旧值
 *   （`942×769`），按它算出来的顶端只到半身（12-08 用户截图的现象）。
 * @param scale 渲染缩放（骨架尺寸归一 × 体型倍率，调用方自己乘描边倍率）。
 * @param fallback 拿不到 artboard 时的兜底（调用方传 `height / 2`，与旧口径逐像素一致）。
 *
 * 早先气泡按 `height / 2`（默认骨架居中）抬，碰上脚底对齐的骨架就只抬到胸口 ——
 * 屏上表现为「编号气泡压在 BOSS 头顶」，而且零报错。这里只算这一个量。
 */
export function bossGuardVisibleTop(
    box: { readonly y: number; readonly height: number } | null | undefined,
    scale: number,
    fallback: number,
): number {
    if (!box || !(box.height > 0)) return fallback;
    const top = (box.y + box.height) * scale;
    // artboard 整体落在节点下方（`y + height <= 0`）不是正常骨架，退回兜底而不是给负数。
    return Number.isFinite(top) && top > 0 ? top : fallback;
}
