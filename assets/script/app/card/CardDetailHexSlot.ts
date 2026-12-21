import { _decorator, Button, Color, Graphics, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Widget } from 'cc';
import { getSharedRingFrame } from '../common/CommonPrimitiveFrames';
import { CARD_THEME_COLORS } from './CardTheme';

const { ccclass, property } = _decorator;

/**
 * 技能解锁演出（2026-11-27 首版 → 2026-12-02 按参考视频改成「碎开」）。
 *
 * 「卡牌升级成功、返回详情界面后，满足技能解锁条件时」按三步走：
 * ① 锁摇晃蓄力 → **碎成若干片，向外甩开、受重力下坠、边掉边变透**（重点：不是整颗淡出）
 * ② 技能图标点亮（碎开的同一拍开始，锁没了刚好露出图标）
 * ③ 弹出「<技能名>已解锁」
 * ①② 在这里（这一格自己的锁与图标），③ 由页面排（`CardUpgradePage`），因为 toast 是页面级反馈。
 */
export const SKILL_UNLOCK_SECONDS = 1.0;
/** 「<技能名>已解锁」相对演出起点的延迟：落在「碎片掉到一半、图标亮到顶」那一拍。 */
export const SKILL_UNLOCK_TIP_DELAY = 0.72;

const LOCK_SCALE_PEAK = 1.18;
/** 锁碎开的那一拍（进度）；此前只有蓄力摇晃，此后整颗锁换成碎片。 */
export const LOCK_SHATTER_AT = 0.34;
const LOCK_SHAKE_DEGREES = 9;
const LOCK_SHAKE_TURNS = 3;
const ICON_LIT_START = 0.3;
const ICON_LIT_END = 0.72;
const ICON_POP = 0.14;

// ---- 碎片 ----

/** 碎片片数：7 片刚好铺满一圈又不显得碎成渣（奇数是故意的，转起来不像对称图形）。 */
export const LOCK_SHARD_COUNT = 7;
/** 环的外/内半径（相对锁图标 35×46 的体量；锁是「环 + 锁体」，所以用环切片而不是扇形）。 */
const SHARD_OUTER_RADIUS = 24;
const SHARD_INNER_RADIUS = 9;
/** 相邻碎片之间留的缝（度）：不留缝看着像一个完整的环被整体推开，不像「碎」。 */
const SHARD_GAP_DEGREES = 8;
/** 碎片甩出去的水平距离（逻辑 px）与重力下坠量。 */
const SHARD_FLY_PX = 24;
const SHARD_GRAVITY_PX = 58;
/** 碎片自转总角度（度）与末段收缩比例。 */
const SHARD_SPIN_DEGREES = 200;
const SHARD_SHRINK = 0.25;
/** 碎片从什么时候开始变透（占「碎开之后」的进度），到结束时必须全透。 */
const SHARD_FADE_START = 0.45;

/** 未点亮时的图标 / 底色（压暗去彩）；点亮后回到原色。 */
const DIM_TINT = CARD_THEME_COLORS.hexSlotDimTint;

function clamp01(value: number): number {
    return value > 0 ? (value >= 1 ? 1 : value) : 0;
}

/**
 * 纯函数：进度 → 锁的缩放 / 摆动角度 / 不透明度。
 *
 * `alpha` 在碎开那一拍**直接归零**（不是渐隐）：锁整颗消失，视觉由碎片接着演。
 * 碎片出现的那一帧锁还在，就会看到「碎片是从一颗完整的锁里长出来的」。
 */
export function lockUnlockAt(progress: number): { scale: number; degrees: number; alpha: number } {
    const p = clamp01(progress);
    const charge = clamp01(p / LOCK_SHATTER_AT);
    const scale = 1 + (LOCK_SCALE_PEAK - 1) * charge;
    // 衰减正弦：越接近碎开摆幅越收，别在炸开前一帧还在大幅甩
    const degrees = Math.sin(charge * Math.PI * 2 * LOCK_SHAKE_TURNS) * LOCK_SHAKE_DEGREES * (1 - 0.6 * charge);
    return { scale, degrees, alpha: p < LOCK_SHATTER_AT ? 1 : 0 };
}

/** 纯函数：碎片时钟 —— 碎开之前恒 0，碎开后 0→1。 */
export function lockShardProgressAt(progress: number): number {
    const p = clamp01(progress);
    return p <= LOCK_SHATTER_AT ? 0 : clamp01((p - LOCK_SHATTER_AT) / (1 - LOCK_SHATTER_AT));
}

/** 第 `index` 片的角度区间（度，0° = 正右，逆时针为正；从正上方开始铺）。 */
function shardSliceOf(index: number): { readonly from: number; readonly to: number; readonly middle: number } {
    const step = 360 / LOCK_SHARD_COUNT;
    const start = -90 + step * (((index % LOCK_SHARD_COUNT) + LOCK_SHARD_COUNT) % LOCK_SHARD_COUNT);
    const from = start + SHARD_GAP_DEGREES / 2;
    const to = start + step - SHARD_GAP_DEGREES / 2;
    return { from, to, middle: (from + to) / 2 };
}

const SHARD_SEGMENTS = 4;

/**
 * 纯函数：第 `index` 片的多边形轮廓（局部坐标，中心 = 锁心）。
 *
 * 环形切片：外弧 → 内弧，两点之间用 `SHARD_SEGMENTS` 段折线近似，
 * 片与片之间留 `SHARD_GAP_DEGREES` 的缝。所有点的半径都落在 `[inner, outer]`。
 */
export function lockShardOutline(index: number): readonly (readonly [number, number])[] {
    const { from, to } = shardSliceOf(index);
    // 外半径逐片微差（±6%）：七片等半径排一圈像齿轮，差一点才像「碎下来的」
    const outer = SHARD_OUTER_RADIUS * (0.94 + 0.12 * ((index * 53) % 10) / 10);
    const points: [number, number][] = [];
    const push = (radius: number, degrees: number): void => {
        const radians = degrees * Math.PI / 180;
        points.push([Math.cos(radians) * radius, Math.sin(radians) * radius]);
    };
    for (let step = 0; step <= SHARD_SEGMENTS; step += 1) push(outer, from + (to - from) * step / SHARD_SEGMENTS);
    for (let step = SHARD_SEGMENTS; step >= 0; step -= 1) push(SHARD_INNER_RADIUS, from + (to - from) * step / SHARD_SEGMENTS);
    return points;
}

/**
 * 纯函数：第 `index` 片在「碎开之后」的位移 / 旋转 / 缩放 / 透明度。
 *
 * 位移 = 沿本片方向甩出去（easeOutQuad，起手最快）+ 重力下坠（t²，越掉越快）；
 * 透明度在末段线性收到 0 —— 用户口径「掉落（变透消失）」。
 */
export function lockShardAt(progress: number, index: number): { x: number; y: number; angle: number; scale: number; alpha: number } {
    const t = lockShardProgressAt(progress);
    const { middle } = shardSliceOf(index);
    const radians = middle * Math.PI / 180;
    const fly = 1 - (1 - t) * (1 - t);
    const distance = SHARD_FLY_PX * fly;
    const fall = SHARD_GRAVITY_PX * t * t;
    const spin = SHARD_SPIN_DEGREES * (index % 2 === 0 ? 1 : -1) * (0.7 + 0.3 * ((index * 37) % 10) / 10);
    return {
        x: Math.cos(radians) * distance,
        y: Math.sin(radians) * distance - fall,
        angle: spin * t,
        scale: 1 - SHARD_SHRINK * t,
        alpha: 1 - clamp01((t - SHARD_FADE_START) / (1 - SHARD_FADE_START)),
    };
}


// ---- 冲击环（碎开那一拍的白环）----

/** 冲击环窗口：碎开那一拍起、占整体进度的长度（0.34s 收完，比碎片短，才不会拖着一条白圈）。 */
const SHOCK_PROGRESS = 0.34;
const SHOCK_FROM_RADIUS = 10;
const SHOCK_TO_RADIUS = 52;
const SHOCK_LINE_WIDTH = 7;
const SHOCK_PEAK_ALPHA = 0.92;

/**
 * 纯函数：碎开那一拍的白环 —— 半径由内向外炸开、同时变细变透。
 *
 * 窗口外恒 `alpha 0`（视图据此不画），所以碎开前后各只画 20 来帧。
 */
export function lockShockRingAt(progress: number): { radius: number; alpha: number; lineWidth: number } {
    const t = clamp01((clamp01(progress) - LOCK_SHATTER_AT) / SHOCK_PROGRESS);
    if (!(t > 0)) return { radius: SHOCK_FROM_RADIUS, alpha: 0, lineWidth: SHOCK_LINE_WIDTH };
    // 先快后慢地扩（冲击波一上来就该到半途），透明度二次收尾，尾巴不留白圈
    const grow = 1 - (1 - t) * (1 - t);
    const fade = (1 - t) * (1 - t);
    return {
        radius: SHOCK_FROM_RADIUS + (SHOCK_TO_RADIUS - SHOCK_FROM_RADIUS) * grow,
        alpha: SHOCK_PEAK_ALPHA * fade,
        lineWidth: SHOCK_LINE_WIDTH * (1 - 0.75 * t),
    };
}

/** 纯函数：进度 → 图标点亮程度（0 暗 / 1 原色）与弹跳倍数。 */
export function iconUnlockAt(progress: number): { lit: number; scale: number } {
    const p = clamp01(progress);
    const lit = clamp01((p - ICON_LIT_START) / (ICON_LIT_END - ICON_LIT_START));
    return { lit, scale: 1 + ICON_POP * Math.sin(lit * Math.PI) };
}

/**
 * 详情页技能链滚动列表的一格。
 *
 * 填写由 `CardUpgradePage.renderDetail` 统一做，拖动交给外层列表。
 * 点击由宿主页在创建条目时绑定，格子不持有业务回调。
 */
@ccclass('CardDetailHexSlot')
export class CardDetailHexSlot extends Button {
    skillId = 0;
    @property({ type: Sprite, tooltip: 'HexSprite：六边形底（hex_open / hex_lock）' })
    hexSprite: Sprite = null!;

    @property(Sprite)
    skillArt: Sprite = null!;

    @property(Node)
    lockRoot: Node = null!;

    @property(Sprite)
    namePlate: Sprite = null!;

    @property(SpriteFrame)
    normalNamePlateFrame: SpriteFrame = null!;

    @property(SpriteFrame)
    activeNamePlateFrame: SpriteFrame = null!;

    @property(UITransform)
    namePlateTransform: UITransform = null!;

    @property(UITransform)
    badgeTransform: UITransform = null!;

    @property(Widget)
    badgeWidget: Widget = null!;

    @property({ type: Label, tooltip: 'NameLabel：格内技能名 / 未解锁' })
    nameLabel: Label = null!;

    @property(UITransform)
    nameTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: 'Badge：左上角数字角标（hex_num_badge，可空）' })
    badgeSprite: Sprite | null = null;

    @property({ type: Label, tooltip: 'BadgeLabel：角标数字（技能阶数，可空）' })
    badgeLabel: Label | null = null;

    @property({ type: Color })
    unlockedColor: Color = new Color(255, 239, 202, 255);

    /** 解锁演出还要多久结束（`performance.now()` 毫秒）；`0` = 没在演。 */
    private unlockEndAt = 0;
    private unlockSkillId = 0;
    private lockOpacity: UIOpacity | null = null;
    /** 碎片容器（运行时懒建，挂在锁的**同级**：碎片不该跟着锁的摇晃一起抖）。 */
    private shardRoot: Node | null = null;
    private readonly shards: { readonly node: Node; readonly opacity: UIOpacity }[] = [];
    /** 碎开那一拍的白环（也是 `shardRoot` 的孩子，原点天然对齐锁心）。 */
    private shockRing: Node | null = null;
    private shockSprite: Sprite | null = null;
    /** 白环每帧复用的颜色（`Sprite` 的 setter 会拷贝，复用安全）。 */
    private readonly shockColor = CARD_THEME_COLORS.normal.clone();
    /** 每帧复用的颜色，别在 `update` 里 new（每秒 60 个垃圾对象）。 */
    private readonly tint = CARD_THEME_COLORS.normal.clone();

    /**
     * 播「解锁」演出（锁摇晃蓄力 → 碎开掉落 → 图标点亮）。`skillId` 用来识别换格：
     * 同一格换了另一张技能时演出要立刻收，否则新技能会顶着旧演出。
     */
    playUnlock(skillId: number): void {
        if (!this.lockRoot?.isValid) return;
        const opacity = this.ensureLockOpacity();
        this.unlockSkillId = skillId;
        this.unlockEndAt = performance.now() + SKILL_UNLOCK_SECONDS * 1000;
        this.lockRoot.active = true;
        this.lockRoot.setScale(1, 1, 1);
        this.lockRoot.angle = 0;
        if (opacity) opacity.opacity = 255;
        if (this.shardRoot?.isValid) this.shardRoot.active = false;
        this.applyUnlock(0);
    }

    /**
     * 这一格是否正在演解锁。
     *
     * `nextSkillId` 与演出中的不一致 ⇒ 当场收掉并返回 `false`，让重渲染照常进行
     * （换卡 / 换格时最怕锁节点被动画霸着不放）。
     */
    isPlayingUnlock(nextSkillId: number): boolean {
        if (!this.unlockEndAt) return false;
        if (nextSkillId !== this.unlockSkillId) {
            this.stopUnlock();
            return false;
        }
        return true;
    }

    // `Component.update` 是 public，这里不能收窄成 protected（Button 继承链会直接报 TS2415）。
    update(): void {
        if (!this.unlockEndAt) return;
        const remain = this.unlockEndAt - performance.now();
        if (remain <= 0) {
            this.stopUnlock();
            return;
        }
        this.applyUnlock(1 - remain / (SKILL_UNLOCK_SECONDS * 1000));
    }

    /** 收尾：锁复位并藏起来、碎片清掉，图标颜色还原（下一帧 `renderHexSlot` 会按数据重画）。 */
    stopUnlock(): void {
        this.unlockEndAt = 0;
        this.unlockSkillId = 0;
        if (this.lockRoot?.isValid) {
            this.lockRoot.active = false;
            this.lockRoot.setScale(1, 1, 1);
            this.lockRoot.angle = 0;
        }
        if (this.lockOpacity?.isValid) this.lockOpacity.opacity = 255;
        // 碎片节点留着复用（下一张卡解锁时不用重建 Graphics），只收起来。
        if (this.shockRing?.isValid) {
            this.shockRing.active = false;
        }
        if (this.shardRoot?.isValid) this.shardRoot.active = false;
        this.clearTint();
    }

    private applyUnlock(progress: number): void {
        const lockRoot = this.lockRoot;
        if (lockRoot?.isValid) {
            const lock = lockUnlockAt(progress);
            lockRoot.setScale(lock.scale, lock.scale, 1);
            lockRoot.angle = lock.degrees;
            const opacity = this.ensureLockOpacity();
            if (opacity) opacity.opacity = Math.round(255 * lock.alpha);
        }
        this.applyShards(progress);
        const icon = iconUnlockAt(progress);
        const lit = icon.lit;
        this.tint.set(
            Math.round(DIM_TINT.r + (255 - DIM_TINT.r) * lit),
            Math.round(DIM_TINT.g + (255 - DIM_TINT.g) * lit),
            Math.round(DIM_TINT.b + (255 - DIM_TINT.b) * lit),
            255,
        );
        if (this.hexSprite?.isValid) this.hexSprite.color = this.tint;
        if (this.skillArt?.isValid) {
            this.skillArt.color = this.tint;
            const scale = icon.scale;
            this.skillArt.node.setScale(scale, scale, 1);
        }
    }

    /** 碎片的逐帧写入：碎开之前整组隐藏，之后按 `lockShardAt` 摆位 + 变透。 */
    private applyShards(progress: number): void {
        const elapsed = lockShardProgressAt(progress);
        const root = this.ensureShardRoot();
        if (!root) return;
        if (elapsed <= 0) {
            root.active = false;
            return;
        }
        root.active = true;
        for (let index = 0; index < this.shards.length; index += 1) {
            const shard = this.shards[index];
            if (!shard.node.isValid) continue;
            const visual = lockShardAt(progress, index);
            shard.node.setPosition(visual.x, visual.y, 0);
            shard.node.angle = visual.angle;
            shard.node.setScale(visual.scale, visual.scale, 1);
            shard.opacity.opacity = Math.round(255 * visual.alpha);
        }
        this.applyShockRing(progress);
    }

    /**
     * 碎开那一拍的白环：使用共享环图 Sprite 按半径缩放 + 透明度衰减，不再每帧重画 Graphics。
     */
    private applyShockRing(progress: number): void {
        const ring = this.shockRing;
        const sprite = this.shockSprite;
        if (!ring?.isValid || !sprite?.isValid) return;
        const visual = lockShockRingAt(progress);
        if (visual.alpha <= 0.004) {
            ring.active = false;
            return;
        }
        ring.active = true;
        const scale = visual.radius / SHOCK_TO_RADIUS;
        ring.setScale(scale, scale, 1);
        this.shockColor.a = Math.round(255 * visual.alpha);
        sprite.color = this.shockColor;
    }

    /**
     * 懒建碎片容器 + 7 片环形切片（每片一个 `Graphics`，只画一次，之后只动节点）。
     *
     * 挂在 `lockRoot` 的**同级**：碎片要留在原地被甩出去，不能跟着蓄力阶段的摇晃一起抖。
     * 原点对齐**锁图标**（`lockRoot` 的第一个子节点）而不是底盘中心，否则碎片会从
     * 底盘中心（比锁低一点）冒出来，看着像「底下的东西在炸」。
     */
    private ensureShardRoot(): Node | null {
        if (this.shardRoot?.isValid) return this.shardRoot;
        const lockRoot = this.lockRoot;
        const parent = lockRoot?.parent;
        if (!lockRoot?.isValid || !parent?.isValid) return null;
        const root = new Node('LockShards');
        root.layer = lockRoot.layer;
        const transform = root.addComponent(UITransform);
        transform.setContentSize(SHARD_OUTER_RADIUS * 2, SHARD_OUTER_RADIUS * 2);
        const icon = lockRoot.children.length > 0 ? lockRoot.children[0] : null;
        root.setPosition(
            lockRoot.position.x + (icon?.position.x ?? 0),
            lockRoot.position.y + (icon?.position.y ?? 0),
            0,
        );
        root.active = false;
        // 排到最后：碎片要压在格子内容之上（锁已经没了，碎片是此刻最该看见的东西）。
        parent.addChild(root);
        this.shardRoot = root;
        for (let index = 0; index < LOCK_SHARD_COUNT; index += 1) {
            const node = new Node(`Shard${index}`);
            node.layer = lockRoot.layer;
            node.addComponent(UITransform).setContentSize(SHARD_OUTER_RADIUS * 2, SHARD_OUTER_RADIUS * 2);
            const graphics = node.addComponent(Graphics);
            const outline = lockShardOutline(index);
            graphics.fillColor = CARD_THEME_COLORS.lockShardFill;
            graphics.strokeColor = CARD_THEME_COLORS.lockShardStroke;
            graphics.lineWidth = 2;
            graphics.moveTo(outline[0][0], outline[0][1]);
            for (let point = 1; point < outline.length; point += 1) {
                graphics.lineTo(outline[point][0], outline[point][1]);
            }
            graphics.close();
            graphics.fill();
            graphics.stroke();
            root.addChild(node);
            this.shards.push({ node, opacity: node.addComponent(UIOpacity) });
        }
        // 白环也挂在 shardRoot 下：锁心就是碎片容器原点，冲击环天然对齐，不用再算一遍偏移。
        const ring = new Node('LockShock');
        ring.layer = lockRoot.layer;
        ring.addComponent(UITransform).setContentSize(SHOCK_TO_RADIUS * 2, SHOCK_TO_RADIUS * 2);
        const shockSprite = ring.addComponent(Sprite);
        shockSprite.type = Sprite.Type.SIMPLE;
        shockSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        shockSprite.trim = false;
        shockSprite.spriteFrame = getSharedRingFrame();
        shockSprite.color = this.shockColor;
        this.shockSprite = shockSprite;
        ring.active = false;
        root.addChild(ring);
        this.shockRing = ring;
        return root;
    }

    private clearTint(): void {
        this.tint.set(255, 255, 255, 255);
        if (this.hexSprite?.isValid) this.hexSprite.color = this.tint;
        if (this.skillArt?.isValid) {
            this.skillArt.color = this.tint;
            this.skillArt.node.setScale(1, 1, 1);
        }
    }

    private ensureLockOpacity(): UIOpacity | null {
        if (this.lockOpacity?.isValid) return this.lockOpacity;
        const node = this.lockRoot;
        if (!node?.isValid) return null;
        this.lockOpacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
        return this.lockOpacity;
    }
}
