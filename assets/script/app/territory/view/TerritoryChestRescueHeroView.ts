import { instantiate, Node, sp, UITransform, type Prefab } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT, HEX_GRID_IMAGE_WIDTH } from '../../../core/hex/HexGridLayout';
import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../model/TerritoryConditionBubble';
import {
    TERRITORY_RESCUE_HERO_POP_SECONDS,
    territoryRescueHeroPopScale,
    type ITerritoryChestRescueHero,
} from '../model/TerritoryChestRescueHero';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import {
    createTerritoryCardIdleAttackState,
    stepTerritoryCardIdleAttack,
    territoryCardAttackSecondsOf,
    type ITerritoryCardIdleAttackState,
} from '../model/TerritoryCardIdleAttack';
import { bossGuardVisibleTop } from './TerritoryBossGuardView';
import {
    ensureUiLayerRecursive,
    resolveAttackSkeletonClip,
    resolveIdleSkeletonClip,
    skeletonClipSeconds,
} from './TerritoryViewUtil';

/**
 * 技术归一基线：与 `TerritoryBossGuardView` / `TerritoryMonsterPatrolView` 同一套
 * 「先把骨架塞进六边格」的系数，再乘 `pvpCard.prefabSize`（策划体型）。
 */
const RESCUE_HERO_FACE_FILL = 0.8;

/**
 * 主角相对格心的横向偏移（地图像素）：宝箱居中，主角站它右侧 —— 「就在宝箱旁边」。
 *
 * 取 `0.24` 格宽（≈31px）：再往右就踩到相邻格的边了（格宽 130、可视区约 112），
 * 而 0 会让主角与宝箱完全重叠（宝箱盖住半个人，看起来像没站上去）。
 */
export const TERRITORY_RESCUE_HERO_OFFSET_X = HEX_GRID_IMAGE_WIDTH * 0.24;

interface ITerritoryRescueHeroVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    readonly cardId: number;
    readonly prefabSize: number;
    readonly scale: number;
    /** 渲染高度（地图像素）：缩放后骨架顶到脚的距离。 */
    readonly height: number;
    /**
     * 可见顶相对**格心**的距离（地图像素，2026-12-11 第 186f 批）。
     *
     * 建实例时按骨架 artboard 量一次（`bossGuardVisibleTop`，与 BOSS 守卫同源），
     * 再叠上落点自身的 `HEX_GRID_CONTENT_LIFT`；条件气泡 / 「救救我」按它躲开角色头顶。
     * prefab 里挂了 `bubbleAnchor` 就以那个空节点为准（美术逐模型微调的口子）。
     */
    readonly top: number;
    /** 待机（呼吸）动画名（缺省 `idle`，没有则退回骨架首条）。 */
    readonly idleClip: string;
    /** `attack` 动画名；空串 = 该模型没有攻击动画（永远待机）。 */
    readonly attackClip: string;
    /** 一次攻击动画的秒数；0 = 没有攻击动画。 */
    readonly attackSeconds: number;
    /** 呼吸 10s ↔ 攻击 1 次的切段状态（时间轴只在这里）。 */
    readonly anim: ITerritoryCardIdleAttackState;
    /** 「跳出箱」已播的秒数；`popping=false` 时忽略。 */
    popElapsed: number;
    /** 正在播弹出动画（只播一次，播完就把它按回基准 scale）。 */
    popping: boolean;
}

/**
 * 巡逻宝箱「救援主角」的常驻形象（`spine`，只播待机）。
 *
 * 需求（2026-12-07）：「通过后主角形象在地图上永久保留，就在宝箱旁边播放呼吸动画，
 * 在宝箱的上层」。三条与 BOSS 守卫不同的地方：
 * ① **数据只认救援表**（`monsterBoxRescue.cellId`）：不是所有巡逻宝箱都站人 ——
 *    用户明确「只要第一个巡逻宝箱（战斗 1001）特殊处理」，同组另外三格必须是空箱子；
 * ② **不摘建筑**：BOSS 是「替换建筑」，主角是「宝箱旁边多一个人」，箱盖照旧；
 * ③ **层级压在宝箱之上**：节点排在 `StationIconLayer` 末尾，`sync` 每拍再提一次
 *    （站点节点池化复用时会重新 `addChild`，不提就会被盖住）。
 *
 * 🔴 缺骨骼 / 骨架尺寸无效 ⇒ 这一格只留宝箱（warn 一次），不抛 —— 地图是只读表现，
 * 主角形象缺资源不该让整章地图打不开。
 *
 * 2026-12-10 起**两处复用**这一个类（位移动画 / 待机 / 缩放 / 层级全都一样，只差横向偏移）：
 * ① 巡逻宝箱旁的救援主角（默认偏移 `TERRITORY_RESCUE_HERO_OFFSET_X`，站到箱子右边）；
 * ② 预告格上的卡牌形象（偏移传 `0`，站在格心）。换卡 / 换体型都按 `cardId + prefabSize`
 *    重建节点，两处不会共用同一个 `visuals` 表（各自一个实例）。
 */
export class TerritoryChestRescueHeroView {
    private readonly visuals = new Map<number, ITerritoryRescueHeroVisual>();
    /** 弹出动画播完的回调（页面拿它接「感谢你的解救」那句）。 */
    private popSettled: ((cellId: number) => void) | null = null;

    constructor(
        private readonly parent: Node,
        /** 相对格心的横向偏移（px）；`0` = 站格心（预告格上的卡牌形象用这一档）。 */
        private readonly offsetX = TERRITORY_RESCUE_HERO_OFFSET_X,
    ) {}

    /** 注册「跳出箱播完」回调；传 `null` 摘掉。 */
    setPopSettledHandler(handler: ((cellId: number) => void) | null): void {
        this.popSettled = handler;
    }

    sync(
        layout: ITerritoryMapLayout,
        heroes: readonly ITerritoryChestRescueHero[],
        prefabs: ReadonlyMap<number, Prefab> | undefined,
        prefabSizes: ReadonlyMap<number, number> | undefined,
    ): void {
        const seen = new Set<number>();
        for (const hero of heroes) {
            const prefab = prefabs?.get(hero.cardId);
            if (!prefab) continue;
            const prefabSize = prefabSizes?.get(hero.cardId) ?? 1;
            const point = layout.points.get(hero.cellId);
            if (!point) continue;
            seen.add(hero.cellId);
            let visual = this.visuals.get(hero.cellId);
            // 同一格换了张卡（表改了 / 切章）或体型变了 ⇒ 重建，不复用旧骨架。
            if (visual && (visual.cardId !== hero.cardId || visual.prefabSize !== prefabSize)) {
                this.destroyVisual(visual);
                this.visuals.delete(hero.cellId);
                visual = undefined;
            }
            if (!visual) {
                visual = this.createVisual(hero, prefab, prefabSize);
                if (!visual) continue;
                this.visuals.set(hero.cellId, visual);
            }
            // 位置每拍写一次（换章 / 换布局 / 单元格尺寸变化都跟着走）。
            visual.node.setPosition(point.x + this.offsetX, point.y + HEX_GRID_CONTENT_LIFT, 0);
        }
        for (const [cellId, visual] of this.visuals) {
            if (seen.has(cellId)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(cellId);
        }
        // 压到最上面：`syncStations` 这一拍可能把池化的站点节点重新 `addChild` 过。
        for (const visual of this.visuals.values()) {
            if (!visual.node.isValid || visual.node.parent !== this.parent) continue;
            if (visual.node.getSiblingIndex() !== this.parent.children.length - 1) {
                visual.node.setSiblingIndex(this.parent.children.length - 1);
            }
        }
    }

    /** 当前是否有在渲染的主角（供更新循环判「这一帧要不要推进骨骼」）。 */
    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    /**
     * 这一格角色模型的可见顶（相对**格心**，地图像素）；这一格没有角色 ⇒ `null`。
     *
     * 气泡落点要比「宝箱 + 站在旁边的角色」都高 —— 角色比宝箱高一截时，
     * 只按宝箱量出来的顶会把气泡压在角色身上（用户截图）。
     */
    modelTopOffset(cellId: number): number | null {
        const visual = this.visuals.get(cellId);
        if (!visual || visual.node.isValid === false) return null;
        return Number.isFinite(visual.top) ? visual.top : null;
    }

    /**
     * 点名让某一格的主角「从宝箱里跳出来」（`0 → 1.15 → 1`）。
     *
     * 只由页面在**开箱交棒**那一拍调一次；重复调同一格会被忽略（正在播 / 已经播完），
     * 免得「开箱表演收尾又重放一次、主角原地蹦两下」。
     *
     * 那一格主角还没建出来（片区刚通过、`render` 还没跑到）⇒ 返回 `false`，
     * 由调用方（`TerritoryMapView`）留着下一拍再点 —— 队列只有一份，别两边各存一份。
     */
    playPop(cellId: number): boolean {
        const visual = this.visuals.get(cellId);
        if (!visual) return false;
        // 正在播 / 已经播完：算「已受理」，别让调用方无限重试。
        if (visual.popping || visual.popElapsed > 0) return true;
        this.startPop(visual);
        return true;
    }

    /** 这一格的主角是否已经站在地图上（`playPop` 的前置：没节点就没得弹）。 */
    hasVisual(cellId: number): boolean {
        return this.visuals.has(cellId);
    }

    /** 推进弹出动画与「呼吸待机 ↔ 攻击」交替；播完把 scale 精确写回基准并回调一次。 */
    step(dt: number): void {
        if (!(dt > 0)) return;
        this.stepIdleAttack(dt);
        let settled: number[] | null = null;
        for (const [cellId, visual] of this.visuals) {
            if (!visual.popping) continue;
            visual.popElapsed += dt;
            const factor = territoryRescueHeroPopScale(visual.popElapsed);
            const done = visual.popElapsed >= TERRITORY_RESCUE_HERO_POP_SECONDS;
            const scale = done ? visual.scale : visual.scale * factor;
            visual.node.setScale(scale, scale, 1);
            if (!done) continue;
            visual.popping = false;
            (settled ??= []).push(cellId);
        }
        // 回调放循环外：页面拿它去播台词，回调里可能顺手 `render` 一次（改 `visuals`）。
        if (!settled) return;
        for (const cellId of settled) this.popSettled?.(cellId);
    }

    /**
     * 呼吸待机 10s → 攻击 1 次 → 回呼吸 10s（用户 2026-12-17）。
     *
     * 只在**切段那一帧**调 `setAnimation`（别每帧调：那会把播放头钉回第 0 帧）；
     * 没有 `attack` / 没有待机片名的模型不切段，保持原来的待机循环。
     */
    private stepIdleAttack(dt: number): void {
        for (const visual of this.visuals.values()) {
            if (!visual.idleClip || !visual.attackClip) continue;
            if (!stepTerritoryCardIdleAttack(visual.anim, dt, visual.attackSeconds)) continue;
            const attacking = visual.anim.clip === 'attack';
            visual.skeleton.setAnimation(0, attacking ? visual.attackClip : visual.idleClip, !attacking);
        }
    }

    private startPop(visual: ITerritoryRescueHeroVisual): void {
        visual.popping = true;
        visual.popElapsed = 0;
        // 第一帧就从 0 起：别让玩家先看到一帧"站好的人"再缩回去。
        visual.node.setScale(0, 0, 1);
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
    }

    private createVisual(
        hero: ITerritoryChestRescueHero, prefab: Prefab, prefabSize: number,
    ): ITerritoryRescueHeroVisual | null {
        const node = instantiate(prefab);
        const skeleton = node.getComponentInChildren(sp.Skeleton);
        if (!skeleton || !skeleton.skeletonData) {
            node.destroy();
            console.warn(`[Territory] 救援主角卡 ${hero.cardId} 缺少骨骼，这一格只留宝箱`);
            return null;
        }
        const runtime = skeleton.skeletonData.getRuntimeData(true);
        if (!runtime || !(runtime.height > 0)) {
            node.destroy();
            console.warn(`[Territory] 救援主角卡 ${hero.cardId} 骨架尺寸无效，这一格只留宝箱`);
            return null;
        }
        ensureUiLayerRecursive(node, this.parent.layer, UITransform);
        node.setParent(this.parent);
        // 与 BOSS / 巡逻怪同一套乘法顺序：格子多大 → 策划体型。
        const scale = HEX_GRID_FACE_HEIGHT * RESCUE_HERO_FACE_FILL / runtime.height * prefabSize;
        node.setScale(scale, scale, 1);
        const clip = resolveIdleSkeletonClip(skeleton);
        if (clip) skeleton.setAnimation(0, clip, true);
        const attackClip = resolveAttackSkeletonClip(skeleton);
        const attackSeconds = attackClip
            ? territoryCardAttackSecondsOf(skeletonClipSeconds(skeleton, attackClip))
            : 0;
        const height = HEX_GRID_FACE_HEIGHT * RESCUE_HERO_FACE_FILL * prefabSize;
        // 模型 prefab 里挂了 `bubbleAnchor` ⇒ 听美术的；否则按骨架 artboard 实测
        // （`bossGuardVisibleTop` 的兜底 `height / 2` = 「原点在骨架中心」的老口径）。
        const anchor = typeof node.getChildByName === 'function'
            ? node.getChildByName(TERRITORY_MODEL_BUBBLE_ANCHOR) : null;
        const anchorY = anchor ? anchor.position.y : 0;
        const measured = Number.isFinite(anchorY) && anchorY > 0
            ? anchorY * scale : bossGuardVisibleTop(runtime, scale, height / 2);
        return {
            node, skeleton, cardId: hero.cardId, prefabSize, scale, height,
            top: HEX_GRID_CONTENT_LIFT + measured,
            idleClip: clip, attackClip, attackSeconds,
            anim: createTerritoryCardIdleAttackState(),
            popElapsed: 0, popping: false,
        };
    }

    /** 只收自己的节点；`isValid` 必须判（`onDestroy → clear` 时引擎已先收过子节点）。 */
    private destroyVisual(visual: ITerritoryRescueHeroVisual): void {
        if (visual.node.isValid) visual.node.destroy();
    }
}
