/**
 * 「激活一格 ⇒ 一枚地块小图标（带白色三角拖尾）飞进条件气泡」的轻量飞行
 * （2026-12-11 第 186d 批起，第 186e 批加拖尾与恒速）。
 *
 * 用户原话：
 * > 「激活地块后，地块小图标（类似卡牌碎片图标大小，可以小一点）飞到气泡上，数字跳动变化」
 * > 「多个气泡同时存在，就复制多个粒子，分别飞向不同的气泡（气泡播放受击抖动），
 * >  飞向气泡的粒子增加一个白色三角形拖尾，呈贝塞尔曲线飞行，飞行速度约为100px」
 *
 * 形态照 `main/ChestDropFlightView`：**非 Component**、逐帧 `step(dt)`、节点池化、不建 tween
 * （页面重建后 tween 会继续写已回收的节点）。三处差异：
 * ① 终点逐枚不同（每颗气泡各接一枚，起点按气泡序号轮转）；
 * ② 拖尾**沿贝塞尔轨迹**回采样（不是直线段），白色三角、逐段收窄；
 * ③ 时长按距离算（`territoryConditionFlightSecondsOf`，恒速 100px/s），不写死。
 *
 * 层级：挂在 `StationBadgeLayer`（调用方给的 `parent`），与条件气泡同层 ⇒ 坐标直接可用，
 * 不跟手势缩放换算，也不会被站点/宝箱的缩放带着抖。
 *
 * 节点结构：`ConditionIconFlight`（Graphics 拖尾，跟位置）
 * └ `Icon`（Sprite + UIOpacity；缩放走拖尾那个根节点，图标不单独缩）
 * 父先子后渲染 ⇒ 拖尾天然压在图标**下面**，不会糊住图标的脸。
 */
import { Color, Graphics, Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import {
    TERRITORY_CONDITION_FLIGHT_ARC_RATIO,
    TERRITORY_CONDITION_FLIGHT_ICON_SIZE,
    TERRITORY_CONDITION_TRAIL_SEGMENTS,
    territoryConditionFlightSecondsOf,
    writeTerritoryConditionFlightFx,
    writeTerritoryConditionFlightPoint,
    writeTerritoryConditionTrailQuads,
    type ITerritoryConditionFlightFxSink,
    type ITerritoryConditionFlightPath,
    type ITerritoryConditionFlightPoint,
    type ITerritoryConditionTrailQuad,
} from '../model/TerritoryConditionBubble';

/** 拖尾是纯白（用户口径「白色三角形拖尾」）。 */
const TRAIL_RGB = { r: 255, g: 255, b: 255 } as const;

interface ITerritoryConditionFlightSlot {
    /** 根节点：位置 = 粒子当前位置，带 Graphics 拖尾（图标是它的子节点）。 */
    readonly node: Node;
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
    readonly trail: Graphics;
    /** < 0 = 还没出发（池化后未启用）；`active === false` 才是真空闲。 */
    elapsed: number;
    /** 本枚的总时长（按起飞距离算出来的，恒速 100px/s）。 */
    seconds: number;
    targetCellId: number;
    /** 静态几何：起点 / 控制点 / 终点；逐帧只改 `controlY`。 */
    readonly path: ITerritoryConditionFlightPath;
    /** 终点气泡的节点：气泡先消失时据它取消本枚（别飞向空处）。 */
    targetNode: Node | null;
    onArrive: ((cellId: number) => void) | null;
    active: boolean;
}

export class TerritoryConditionFlightView {
    private readonly slots: ITerritoryConditionFlightSlot[] = [];
    /** 逐帧复用的帧数据：`step` 里绝不 `new` 对象。 */
    private readonly frame: ITerritoryConditionFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    /** 逐帧复用的贝塞尔求值结果。 */
    private readonly point: ITerritoryConditionFlightPoint = { x: 0, y: 0 };
    /** 逐帧复用的拖尾段（长度对齐段数，`writeTerritoryConditionTrailQuads` 只写不建）。 */
    private readonly quads: ITerritoryConditionTrailQuad[] = [];
    /** 逐帧复用的拖尾色：`Graphics.fillColor` 会复制一份，这里只改 alpha（别每段 new Color）。 */
    private readonly trailColor = new Color(TRAIL_RGB.r, TRAIL_RGB.g, TRAIL_RGB.b, 255);
    private activeCount = 0;

    constructor(private readonly parent: Node) {
        for (let i = 0; i < TERRITORY_CONDITION_TRAIL_SEGMENTS; i += 1) {
            this.quads.push({ ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, dx: 0, dy: 0, alpha: 0 });
        }
    }

    /** 还有几枚在飞。 */
    get hasFlights(): boolean {
        return this.activeCount > 0;
    }

    /**
     * 起飞一枚。
     *
     * @param origin 起点（被激活那格的格心，徽标层坐标）。
     * @param target 终点气泡的节点（读它当前的 `position`，同一层坐标系）。
     * @param onArrive 落地那一帧回调一次，参数是目标气泡的 `cellId`。
     */
    play(
        origin: ITerritoryConditionFlightPoint,
        target: Node,
        frame: SpriteFrame | null,
        targetCellId: number,
        onArrive: (cellId: number) => void,
    ): boolean {
        if (!this.parent || this.parent.isValid === false) return false;
        if (!target || target.isValid === false) return false;
        const slot = this.acquire();
        slot.targetCellId = targetCellId;
        slot.targetNode = target;
        slot.onArrive = onArrive;
        slot.elapsed = 0;
        const targetPoint = target.position;
        const path = slot.path;
        path.startX = origin.x;
        path.startY = origin.y;
        path.controlX = origin.x + (targetPoint.x - origin.x) * 0.35;
        path.controlY = origin.y + Math.abs(targetPoint.y - origin.y) * TERRITORY_CONDITION_FLIGHT_ARC_RATIO;
        // 终点随起飞定死：气泡在飞行这零点几秒里不会移动（格位与镜头都不在这条链上）。
        path.targetX = targetPoint.x;
        path.targetY = targetPoint.y;
        // 用户口径「飞行速度约为 100px」⇒ 时长 = 距离 / 速度，近的慢一点、远的不至于一闪而过。
        slot.seconds = territoryConditionFlightSecondsOf(
            Math.hypot(path.targetX - path.startX, path.targetY - path.startY));
        if (slot.sprite.spriteFrame !== frame) slot.sprite.spriteFrame = frame;
        slot.active = true;
        this.activeCount += 1;
        // 先把这一帧的进度写进 `this.frame` 再落节点：`this.frame` 是逐帧复用的，
        // 直接 `apply` 会拿上一条飞行的残留帧（表现为刚起飞就跳到半路）。
        const flying = writeTerritoryConditionFlightFx(slot.elapsed, this.frame, slot.seconds);
        if (slot.node.active !== flying) slot.node.active = flying;
        if (flying) this.apply(slot);
        return true;
    }

    /** 每帧推进；落地回调在这一帧触发（气泡据此才改数字 / 抖一下）。 */
    step(dt: number): void {
        if (this.activeCount === 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        for (const slot of this.slots) {
            if (!slot.active) continue;
            slot.elapsed += step;
            if (slot.elapsed >= slot.seconds) {
                // 按显式到达时刻判落地，掉帧也不会漏；回调里可能重入 `play`，所以先把状态收干净。
                slot.active = false;
                if (slot.node.active) slot.node.active = false;
                this.activeCount -= 1;
                const arrived = slot.onArrive;
                const cellId = slot.targetCellId;
                slot.onArrive = null;
                slot.targetNode = null;
                arrived?.(cellId);
                continue;
            }
            const flying = writeTerritoryConditionFlightFx(slot.elapsed, this.frame, slot.seconds);
            if (slot.node.active !== flying) slot.node.active = flying;
            if (!flying) continue;
            this.apply(slot);
        }
    }

    /** 立刻收尾（换章 / 地图重建前调）：所有枚收起，节点留着给下次复用。 */
    clear(): void {
        for (const slot of this.slots) {
            slot.active = false;
            slot.onArrive = null;
            slot.targetNode = null;
            if (slot.node.isValid !== false && slot.node.active) slot.node.active = false;
        }
        this.activeCount = 0;
    }

    /**
     * 取消飞向某个节点的那几枚（目标气泡先消失时调）：不再落地回调，直接收起。
     *
     * 解锁那一格自己就带条件气泡时会走到这里 —— 它的气泡随解锁一起消失，
     * 留下的图标继续飞过去只能撞在空处。
     */
    cancel(target: Node): void {
        if (!target) return;
        for (const slot of this.slots) {
            if (!slot.active || slot.targetNode !== target) continue;
            slot.active = false;
            slot.onArrive = null;
            slot.targetNode = null;
            if (slot.node.isValid !== false && slot.node.active) slot.node.active = false;
            this.activeCount -= 1;
        }
    }

    /** 取一个空闲槽，没有就新建（父层销毁时跟着走，不需要单独 dispose）。 */
    private acquire(): ITerritoryConditionFlightSlot {
        for (const slot of this.slots) {
            if (!slot.active) return slot;
        }
        const node = new Node('ConditionIconFlight');
        node.layer = this.parent.layer;
        node.setParent(this.parent);
        node.addComponent(UITransform)
            .setContentSize(TERRITORY_CONDITION_FLIGHT_ICON_SIZE, TERRITORY_CONDITION_FLIGHT_ICON_SIZE);
        // 拖尾挂在根节点上：根节点先画、子节点图标后画 ⇒ 白三角永远在图标下面。
        const trail = node.addComponent(Graphics);

        const icon = new Node('Icon');
        icon.layer = this.parent.layer;
        icon.setParent(node);
        icon.addComponent(UITransform)
            .setContentSize(TERRITORY_CONDITION_FLIGHT_ICON_SIZE, TERRITORY_CONDITION_FLIGHT_ICON_SIZE);
        const sprite = icon.addComponent(Sprite);
        sprite.trim = false;
        // 运行时 new Sprite 必须显式 CUSTOM：TRIMMED 会跟着帧改节点大小。
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        const opacity = icon.addComponent(UIOpacity);
        node.active = false;
        const slot: ITerritoryConditionFlightSlot = {
            node,
            sprite,
            opacity,
            trail,
            elapsed: -1,
            seconds: 0,
            targetCellId: 0,
            path: { startX: 0, startY: 0, controlX: 0, controlY: 0, targetX: 0, targetY: 0 },
            targetNode: null,
            onArrive: null,
            active: false,
        };
        this.slots.push(slot);
        return slot;
    }

    /** 把这一帧写进节点：根节点定位 + 拖尾（相对根节点的局部坐标）。 */
    private apply(slot: ITerritoryConditionFlightSlot): void {
        const frame = this.frame;
        const path = slot.path;
        path.controlY = path.startY + Math.abs(path.targetY - path.startY) * frame.arcRatio;
        writeTerritoryConditionFlightPoint(frame.progress, path, this.point);
        slot.node.setPosition(this.point.x, this.point.y, 0);
        if (slot.node.scale.x !== frame.scale) slot.node.setScale(frame.scale, frame.scale, 1);
        const alpha = Math.max(0, Math.min(255, Math.round(frame.opacity * 255)));
        if (slot.opacity.opacity !== alpha) slot.opacity.opacity = alpha;

        const trail = slot.trail;
        if (!trail.isValid) return;
        trail.clear();
        const count = writeTerritoryConditionTrailQuads(path, frame.progress, frame.opacity, this.quads);
        if (count <= 0) return;
        for (let i = 0; i < count; i += 1) {
            const quad = this.quads[i];
            if (quad.alpha <= 0.004) continue;
            // 拖尾画在根节点坐标系里 ⇒ 减掉粒子当前位置。
            this.trailColor.a = Math.round(255 * quad.alpha);
            trail.fillColor = this.trailColor;
            trail.moveTo(quad.ax - this.point.x, quad.ay - this.point.y);
            trail.lineTo(quad.bx - this.point.x, quad.by - this.point.y);
            trail.lineTo(quad.cx - this.point.x, quad.cy - this.point.y);
            trail.lineTo(quad.dx - this.point.x, quad.dy - this.point.y);
            trail.close();
            trail.fill();
        }
    }
}
