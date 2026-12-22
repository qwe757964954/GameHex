import { easing, _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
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

/** 每格显示血量的缺省兜底（章表未导 / 配置缺失时沿用旧口径 1000）；实际值取 `progress.bossHpShow`（章节配置 chapterBossHpShow）。*/
export const ZC_DEFENCE_HP_PER_BAR = 1000;

export interface ZCDefenceHpBarsLayout {
    /** 本波总血条数 = ceil(上限血量 / 每格显示血量)。*/
    readonly totalBars: number;
    /** 当前还站着的条数（= 剩余血量 / 每条实际血量，向上取整）。*/
    readonly remainingBars: number;
    /** 每条实际血量 = 上限血量 / 总条数（4500 → 5 条 → 900）。*/
    readonly perBarHp: number;
    /** 最高一条（正在被打的那条）的剩余比例 0~1。*/
    readonly topRatio: number;
}

/**
 * 首领大血条分层口径（用户 2026-12-18 / 12-21 重叠 / 12-22 改配置值）：
 * - 每格显示血量 = 章节配置 `chapterName.chapterBossHpShow`（如第一章 20000），缺省兜底 1000；
 * - 总条数 = ceil(上限血量 / 每格显示血量)；每条实际血量 = 上限血量 / 总条数（例 4500 / 1000 → 5 条 × 900）；
 * - 剩余条数 = ceil(当前血量 / 每条实际血量)，界面数字就写 `×剩余条数`；
 * - 各条重叠在同一块 363×21 里（不切竖槽）：最高一条按当前血量比例收短，露出下面一条的右缘；
 *   打空后最高一条消失、下一条顶上，红条留到最后。
 */
export function zcDefenceHpBarsLayout(
    hp: number,
    maxHp: number,
    hpPerBar: number = ZC_DEFENCE_HP_PER_BAR,
): ZCDefenceHpBarsLayout {
    const perBar = Number.isFinite(hpPerBar) && hpPerBar > 0 ? hpPerBar : ZC_DEFENCE_HP_PER_BAR;
    const max = Number.isFinite(maxHp) ? Math.max(0, maxHp) : 0;
    if (max <= 0) return { totalBars: 0, remainingBars: 0, perBarHp: 0, topRatio: 0 };
    const totalBars = Math.max(1, Math.ceil(max / perBar - 1e-9));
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

    @property({ type: Label, group: '节点引用', tooltip: 'Bar/HpText：本波还剩几条血（×5 = 剩余条数，按章节 chapterBossHpShow 折算）' })
    hpLabel: Label = null!;

    private displayedRatio = 1;

    private targetRatio = 1;

    private drainFrom = 0;
    private drainElapsed = 0;
    private draining = false;

    private barVisible = true;

    private hpMax = 0;

    /** 每格显示血量（章节配置 chapterBossHpShow，缺省回退 1000）。*/
    private hpPerBar = ZC_DEFENCE_HP_PER_BAR;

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
        this.renderDamageTrail(zcDefenceHpBarsLayout(this.displayedRatio * this.hpMax, this.hpMax, this.hpPerBar));
    }

    render(progress: Readonly<ZCDefenceWaveProgress>, name: string, portrait: SpriteFrame | null): void {
        const wave = formatZCDefenceWaveText(progress);
        this.waveLabel.string = wave.text;
        this.waveLabel.fontSize = wave.fontSize;
        this.waveLabel.lineHeight = wave.lineHeight;
        this.waveLabel.outlineWidth = wave.outlineWidth;

        this.nameLabel.string = name;
        this.portraitIcon.spriteFrame = portrait;

        const bossHpShow = Number(progress.bossHpShow);
        this.hpPerBar = Number.isFinite(bossHpShow) && bossHpShow > 0 ? bossHpShow : ZC_DEFENCE_HP_PER_BAR;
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
        const layout = zcDefenceHpBarsLayout(ratio * this.hpMax, this.hpMax, this.hpPerBar);
        this.hpBars.render(this.hpFill, layout);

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
        // 各条重叠在同一块 363×21：白条压在各层之上（HpText 之下），只按最高条的剩余比例铺白段。
        this.damageTrail.renderWithGeometry(this.trailGeometry, layout.topRatio, this.trailClock);
        this.raiseDamageTrail(parent);
    }

    /** 多层血条重叠后下层会盖住白条：把白条挪到各层条上面、HpText 下面。*/
    private raiseDamageTrail(parent: Node): void {
        const trail = parent.getChildByName('ZCDamageTrail');
        const hpText = parent.getChildByName('HpText');
        if (!trail || !hpText) return;
        const index = hpText.getSiblingIndex() - 1;
        if (index >= 0 && trail.getSiblingIndex() !== index) trail.setSiblingIndex(index);
    }
}
