import { _decorator, Button, Color, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Widget } from 'cc';
import { CARD_THEME_COLORS } from './CardTheme';

const { ccclass, property } = _decorator;

/**
 * 技能解锁演出（2026-11-27 用户口径）。
 *
 * 「卡牌升级成功、返回详情界面后，满足技能解锁条件时」按三步走：
 * ① 锁摇晃放大、变透消失 → ② 技能图标点亮 → ③ 弹出「<技能名>已解锁」。
 * ①② 在这里（这一格自己的锁与图标），③ 由页面排（`CardUpgradePage`），因为 toast 是页面级反馈。
 */
export const SKILL_UNLOCK_SECONDS = 0.78;
/** 「<技能名>已解锁」相对演出起点的延迟：落在「锁淡完、图标正好亮到顶」那一拍。 */
export const SKILL_UNLOCK_TIP_DELAY = 0.52;

const LOCK_SCALE_PEAK = 1.34;
/** 锁开始变透的进度（此前只摇、不透明）。 */
const LOCK_FADE_START = 0.42;
const LOCK_SHAKE_DEGREES = 8;
const LOCK_SHAKE_TURNS = 3;
const ICON_LIT_START = 0.22;
const ICON_LIT_END = 0.62;
const ICON_POP = 0.14;

/** 未点亮时的图标 / 底色（压暗去彩）；点亮后回到原色。 */
const DIM_TINT = CARD_THEME_COLORS.hexSlotDimTint;

function clamp01(value: number): number {
    return value > 0 ? (value >= 1 ? 1 : value) : 0;
}

/** 纯函数：进度 → 锁的缩放 / 摆动角度 / 不透明度（0 已消失）。 */
export function lockUnlockAt(progress: number): { scale: number; degrees: number; alpha: number } {
    const p = clamp01(progress);
    const scale = 1 + (LOCK_SCALE_PEAK - 1) * (p < 0.5 ? p / 0.5 : 1);
    // 衰减正弦：越接近消失摆幅越收，别在淡出时还在大幅甩
    const degrees = Math.sin(p * Math.PI * 2 * LOCK_SHAKE_TURNS) * LOCK_SHAKE_DEGREES * (1 - p);
    const alpha = 1 - clamp01((p - LOCK_FADE_START) / (1 - LOCK_FADE_START));
    return { scale, degrees, alpha };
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

    @property({ type: Label, tooltip: 'BadgeLabel：角标数字（解锁等级，可空）' })
    badgeLabel: Label | null = null;

    @property({ type: Color })
    unlockedColor: Color = new Color(255, 239, 202, 255);

    /** 解锁演出还要多久结束（`performance.now()` 毫秒）；`0` = 没在演。 */
    private unlockEndAt = 0;
    private unlockSkillId = 0;
    private lockOpacity: UIOpacity | null = null;
    /** 每帧复用的颜色，别在 `update` 里 new（每秒 60 个垃圾对象）。 */
    private readonly tint = new Color(255, 255, 255, 255);

    /**
     * 播「解锁」演出（锁摇晃放大变透 + 图标点亮）。`skillId` 用来识别换格：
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

    /** 收尾：锁复位并藏起来，图标颜色还原（下一帧 `renderHexSlot` 会按数据重画）。 */
    stopUnlock(): void {
        this.unlockEndAt = 0;
        this.unlockSkillId = 0;
        if (this.lockRoot?.isValid) {
            this.lockRoot.active = false;
            this.lockRoot.setScale(1, 1, 1);
            this.lockRoot.angle = 0;
        }
        if (this.lockOpacity?.isValid) this.lockOpacity.opacity = 255;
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
