import { easing, _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import type { ZCDefenceWaveProgress } from '../model/ZCGameModel';
import {
    ZCBossHpBars,
    ZC_BOSS_HP_BAR_HEIGHT,
    ZC_BOSS_HP_BAR_WIDTH,
} from './ZCBossHpBars';
import { ZCHealthBarDamageTrail, type ZCHealthBarTrailGeometry } from './ZCHealthBarDamageTrail';

const { ccclass, property } = _decorator;

export interface IZCHudBossWaveText {
    text: string;
    fontSize: number;
    lineHeight: number;
    outlineWidth: number;
}

const ZC_BOSS_WAVE_FONT_SIZE = 32;

const ZC_BOSS_LABEL_OUTLINE_WIDTH = 3;

export function formatZCDefenceWaveText(progress: Readonly<ZCDefenceWaveProgress>): IZCHudBossWaveText {

    const spawned = Math.max(1, Math.min(progress.spawnedWaves, progress.totalWaves));
    return {
        text: `第${spawned}/${progress.totalWaves}波`,
        fontSize: ZC_BOSS_WAVE_FONT_SIZE,
        lineHeight: ZC_BOSS_WAVE_FONT_SIZE + 6,
        outlineWidth: ZC_BOSS_LABEL_OUTLINE_WIDTH,
    };
}

/** 每条血按 1000 实际血量折算（向上取整得到总条数）。*/
export const ZC_DEFENCE_HP_PER_BAR = 1000;

export interface ZCDefenceHpBarsLayout {
    /** 本波总血条数 = ceil(上限血量 / 1000)。*/
    readonly totalBars: number;
    /** 当前还站着的条数（= 剩余血量 / 每条实际血量，向上取整）。*/
    readonly remainingBars: number;
    /** 每条实际血量 = 上限血量 / 总条数（4500 → 5 条 → 900）。*/
    readonly perBarHp: number;
    /** 最高一条（正在被打的那条）的剩余比例 0~1。*/
    readonly topRatio: number;
}

export interface ZCBossHpBarSlot {
    /** 每条占的竖向槽高（21 / 总条数）。*/
    readonly slotHeight: number;
    /** 槽内实际画出来的条高（留 1px 缝，条太密时不留缝）。*/
    readonly stripHeight: number;
}

/**
 * 首领大血条分层口径（用户 2026-12-18）：
 * - 总条数 = ceil(上限血量 / 1000)；每条实际血量 = 上限血量 / 总条数（例 4500 → 5 条 × 900）；
 * - 剩余条数 = ceil(当前血量 / 每条实际血量)，界面数字就写 `×剩余条数`；
 * - 最高一条按当前血量比例收短，下面各条满条；打空后最高一条消失，红条留到最后。
 */
export function zcDefenceHpBarsLayout(hp: number, maxHp: number): ZCDefenceHpBarsLayout {
    const max = Number.isFinite(maxHp) ? Math.max(0, maxHp) : 0;
    if (max <= 0) return { totalBars: 0, remainingBars: 0, perBarHp: 0, topRatio: 0 };
    const totalBars = Math.max(1, Math.ceil(max / ZC_DEFENCE_HP_PER_BAR - 1e-9));
    const perBarHp = max / totalBars;
    const current = Number.isFinite(hp) ? Math.max(0, Math.min(max, hp)) : 0;
    if (current <= 0) return { totalBars, remainingBars: 0, perBarHp, topRatio: 0 };
    const bars = current / perBarHp;
    const remainingBars = Math.min(totalBars, Math.max(1, Math.ceil(bars - 1e-9)));
    const topRatio = Math.max(0, Math.min(1, bars - (remainingBars - 1)));
    return { totalBars, remainingBars, perBarHp, topRatio };
}

/** 血条旁的数字：`×5`（剩余条数）；上限没记下来（还没出怪）时给空串。*/
export function formatZCDefenceHpBars(layout: Readonly<ZCDefenceHpBarsLayout>): string {
    if (layout.totalBars <= 0) return '';
    return `×${layout.remainingBars}`;
}

export function zcBossHpBarSlot(totalBars: number): ZCBossHpBarSlot {
    if (!Number.isFinite(totalBars) || totalBars < 1) return { slotHeight: 0, stripHeight: 0 };
    const slotHeight = ZC_BOSS_HP_BAR_HEIGHT / totalBars;
    const gap = totalBars > 1
        ? (slotHeight >= 5 ? 1 : slotHeight >= 2 ? 0.5 : 0)
        : 0;
    return { slotHeight, stripHeight: Math.max(0.05, slotHeight - gap) };
}

/** 第 index 条（从下往上，0 起）在 `Bar` 里的中心 y。*/
export function zcBossHpBarCenterY(index: number, slotHeight: number): number {
    return -ZC_BOSS_HP_BAR_HEIGHT / 2 + (index + 0.5) * slotHeight;
}

export const ZC_BOSS_HP_DRAIN_SECONDS = 0.5;

export function bossHpDrainRatio(from: number, to: number, elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return from;
    if (elapsed >= ZC_BOSS_HP_DRAIN_SECONDS) return to;
    const progress = elapsed / ZC_BOSS_HP_DRAIN_SECONDS;
    return from + (to - from) * easing.smooth(progress);
}

@ccclass('ZCHudBossPanel')
export class ZCHudBossPanel extends Component {
    @property({ type: Label, group: '节点引用', tooltip: 'WaveText：第N/M波（白字黑描边，压在沙地上）' })
    waveLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Portrait/Icon：首领头像（当前波那波的怪）' })
    portraitIcon: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BossName：首领名字' })
    nameLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Bar/Fill：本波血条填充（FILLED 横条）' })
    hpFill: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Bar/HpText：本波还剩几条血（×5，= ceil(当前血量/1000)）' })
    hpLabel: Label = null!;

    private displayedRatio = 1;

    private targetRatio = 1;

    private drainFrom = 0;
    private drainElapsed = 0;
    private draining = false;

    private barVisible = true;

    private hpMax = 0;

    private readonly damageTrail = new ZCHealthBarDamageTrail();

    private readonly hpBars = new ZCBossHpBars();

    private trailClock = 0;

    private trailGeometry: ZCHealthBarTrailGeometry | null = null;

    setBossBarVisible(visible: boolean): void {
        const portrait = this.portraitIcon.node.parent ?? this.portraitIcon.node;
        portrait.active = visible;
        this.nameLabel.node.active = visible;
        const bar = this.hpFill.node.parent;
        if (bar) bar.active = visible;

        this.barVisible = visible;

        if (!visible) this.damageTrail.reset();
    }

    advance(dt: number): void {
        if (!Number.isFinite(dt) || dt <= 0) return;
        this.trailClock += dt;
        this.renderDamageTrail(zcDefenceHpBarsLayout(this.displayedRatio * this.hpMax, this.hpMax));
    }

    render(progress: Readonly<ZCDefenceWaveProgress>, name: string, portrait: SpriteFrame | null): void {
        const wave = formatZCDefenceWaveText(progress);
        this.waveLabel.string = wave.text;
        this.waveLabel.fontSize = wave.fontSize;
        this.waveLabel.lineHeight = wave.lineHeight;
        this.waveLabel.outlineWidth = wave.outlineWidth;

        this.nameLabel.string = name;
        this.portraitIcon.spriteFrame = portrait;

        this.hpMax = progress.currentWaveMaxHp > 0 ? progress.currentWaveMaxHp : 0;
        const ratio = this.hpMax > 0 ? progress.currentWaveHp / this.hpMax : 0;
        this.targetRatio = Math.max(0, Math.min(1, ratio));
        if (!this.draining) this.applyHpRatio(this.targetRatio);
    }

    beginHpDrain(): void {
        this.drainFrom = this.displayedRatio;
        this.drainElapsed = 0;
        this.draining = true;
    }

    advanceHpDrain(dt: number): boolean {
        if (!this.draining) return false;

        if (!this.barVisible || !(this.targetRatio < this.drainFrom - 1e-4)) {
            this.draining = false;
            this.applyHpRatio(this.targetRatio);
            return false;
        }
        this.drainElapsed += Math.max(0, dt);
        const done = this.drainElapsed >= ZC_BOSS_HP_DRAIN_SECONDS;
        this.applyHpRatio(done
            ? this.targetRatio
            : bossHpDrainRatio(this.drainFrom, this.targetRatio, this.drainElapsed));
        this.draining = !done;
        return this.draining;
    }

    private applyHpRatio(ratio: number): void {
        this.displayedRatio = ratio;
        const layout = zcDefenceHpBarsLayout(ratio * this.hpMax, this.hpMax);
        this.hpBars.render(this.hpFill, layout, zcBossHpBarSlot(layout.totalBars));

        this.hpLabel.string = formatZCDefenceHpBars(layout);
        this.renderDamageTrail(layout);
    }

    private renderDamageTrail(layout: Readonly<ZCDefenceHpBarsLayout>): void {
        const fillNode = this.hpFill ? this.hpFill.node : null;
        const parent = fillNode ? fillNode.parent : null;
        if (!parent) return;
        if (!this.trailGeometry || this.trailGeometry.parent !== parent) {
            this.trailGeometry = {
                parent,
                left: -ZC_BOSS_HP_BAR_WIDTH / 2,
                totalLength: ZC_BOSS_HP_BAR_WIDTH,
                height: ZC_BOSS_HP_BAR_HEIGHT,
            };
        }
        if (layout.remainingBars <= 0 || layout.totalBars <= 0) {
            this.damageTrail.renderWithGeometry(null, 0, this.trailClock);
            return;
        }
        const slot = zcBossHpBarSlot(layout.totalBars);
        // 白条只跟「正在被打的那条」（最高的剩余条）：定位到它的槽位，按它自己的剩余比例铺白段。
        const activeIndex = layout.remainingBars - 1;
        this.trailGeometry.height = slot.stripHeight;
        this.trailGeometry.y = zcBossHpBarCenterY(activeIndex, slot.slotHeight);
        this.damageTrail.renderWithGeometry(this.trailGeometry, layout.topRatio, this.trailClock);
    }
}
