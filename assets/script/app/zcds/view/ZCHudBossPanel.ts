import { easing, _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import type { ZCDefenceWaveProgress } from '../model/ZCGameModel';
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

const ZC_DEFENCE_HP_UNITS: readonly (readonly [number, string])[] = [
    [1e3, 'k'],
    [1e6, 'M'],
    [1e9, 'B'],
    [1e12, 'T'],
];

export function formatZCDefenceHpAmount(value: number): string {
    const amount = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    let unitIndex = -1;
    for (let index = 0; index < ZC_DEFENCE_HP_UNITS.length; index += 1) {
        if (amount >= ZC_DEFENCE_HP_UNITS[index][0]) unitIndex = index;
    }
    if (unitIndex < 0) return String(amount);
    for (let index = unitIndex; index < ZC_DEFENCE_HP_UNITS.length; index += 1) {
        const [divisor, suffix] = ZC_DEFENCE_HP_UNITS[index];
        const scaled = amount / divisor;
        const text = scaled >= 100
            ? String(Math.round(scaled))
            : scaled >= 10
                ? (Math.round(scaled * 10) / 10).toFixed(1).replace(/\.0$/, '')
                : (Math.round(scaled * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
        if (Number(text) >= 1000 && index + 1 < ZC_DEFENCE_HP_UNITS.length) continue;
        return `${text}${suffix}`;
    }
    return String(amount);
}

export function formatZCDefenceHpText(hp: number, maxHp: number): string {
    const max = Number.isFinite(maxHp) ? Math.max(0, Math.round(maxHp)) : 0;
    if (max <= 0) return '';
    const current = Number.isFinite(hp) ? Math.max(0, Math.min(max, Math.round(hp))) : 0;
    return `${formatZCDefenceHpAmount(current)}/${formatZCDefenceHpAmount(max)}`;
}

export const ZC_BOSS_HP_DRAIN_SECONDS = 0.5;

export function bossHpDrainRatio(from: number, to: number, elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return from;
    if (elapsed >= ZC_BOSS_HP_DRAIN_SECONDS) return to;
    const progress = elapsed / ZC_BOSS_HP_DRAIN_SECONDS;
    return from + (to - from) * easing.smooth(progress);
}

const ZC_BOSS_HP_FILL_WIDTH = 363;
const ZC_BOSS_HP_FILL_HEIGHT = 21;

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

    @property({ type: Label, group: '节点引用', tooltip: 'Bar/HpText：本波剩余血量 / 总血量（591189/900000）' })
    hpLabel: Label = null!;

    private displayedRatio = 1;

    private targetRatio = 1;

    private drainFrom = 0;
    private drainElapsed = 0;
    private draining = false;

    private barVisible = true;

    private hpMax = 0;

    private readonly damageTrail = new ZCHealthBarDamageTrail();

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
        this.renderDamageTrail();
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
        this.hpFill.fillRange = ratio;

        this.hpLabel.string = formatZCDefenceHpText(ratio * this.hpMax, this.hpMax);
        this.renderDamageTrail();
    }

    private renderDamageTrail(): void {
        const fillNode = this.hpFill ? this.hpFill.node : null;
        const parent = fillNode ? fillNode.parent : null;
        if (!parent) return;
        if (!this.trailGeometry || this.trailGeometry.parent !== parent) {
            this.trailGeometry = {
                parent,
                left: -ZC_BOSS_HP_FILL_WIDTH / 2,
                totalLength: ZC_BOSS_HP_FILL_WIDTH,
                height: ZC_BOSS_HP_FILL_HEIGHT,
            };
        }
        this.damageTrail.renderWithGeometry(this.trailGeometry, this.displayedRatio, this.trailClock);
    }
}
