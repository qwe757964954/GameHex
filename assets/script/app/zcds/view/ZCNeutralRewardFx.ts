import { easing, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { ZCOwner } from '../model/ZCMapConfig';
import {
    ZC_NEUTRAL_REWARD_COIN_COUNT,
    ZC_NEUTRAL_REWARD_COIN_STAGGER,
    ZC_NEUTRAL_REWARD_FLY_SECONDS,
    ZC_NEUTRAL_REWARD_RISE_SECONDS,
} from '../model/ZCBattlePresentationQueue';
import { neutralResourceVisualOf, ZCNeutralResourceVisual } from '../model/ZCNeutralResourceGroup';
import type { ZCNeutralReward } from '../model/ZCGameTypes';
import { sinNoise01 as pseudoRandom } from '../../../core/math/DeterministicNoise';
import { ZC_EFFECT_COLORS } from './ZCTheme';

const ZC_NEUTRAL_REWARD_COIN_SIZE = 34;

const ZC_NEUTRAL_REWARD_COIN_JITTER_PX = 14;

const ZC_NEUTRAL_REWARD_ARC_PX = 42;

export const ZC_NEUTRAL_REWARD_COIN_FADE_SECONDS = 0.12;

export const ZC_NEUTRAL_REWARD_RISE_LIFT_PX = 40;
const ZC_NEUTRAL_REWARD_LABEL_FONT_SIZE = 26;
const ZC_NEUTRAL_REWARD_LABEL_WIDTH = 160;
const ZC_NEUTRAL_REWARD_LABEL_HEIGHT = 36;
const ZC_NEUTRAL_REWARD_ARTIFACT_SIZE = 40;

const ZC_NEUTRAL_REWARD_ARTIFACT_FADE_SECONDS = 0.2;

export const ZC_NEUTRAL_REWARD_ARTIFACT_POP = 0.35;

export const ZC_ARTIFACT_CLAIM_BURST_FPS = 24;

export const ZC_ARTIFACT_CLAIM_BURST_SIZE = 90;

export const ZC_ARTIFACT_CLAIM_BURST_FADE_SECONDS = 0.1;

export function artifactClaimBurstTotalSeconds(frameCount: number): number {
    if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
    return Math.floor(frameCount) / ZC_ARTIFACT_CLAIM_BURST_FPS;
}

export interface IZCArtifactClaimBurstFrame {

    readonly index: number;
    readonly opacity: number;
    readonly visible: boolean;
}

export function artifactClaimBurstFrame(
    frameCount: number,
    startedAt: number,
    now: number,
): IZCArtifactClaimBurstFrame {
    const total = artifactClaimBurstTotalSeconds(frameCount);
    if (total <= 0) return { index: -1, opacity: 0, visible: false };
    const local = now - startedAt;
    if (!Number.isFinite(local) || local < 0 || local >= total) return { index: -1, opacity: 0, visible: false };
    const count = Math.floor(frameCount);
    const index = Math.min(count - 1, Math.floor(local * ZC_ARTIFACT_CLAIM_BURST_FPS));
    const tail = total - local;
    const opacity = tail < ZC_ARTIFACT_CLAIM_BURST_FADE_SECONDS
        ? tail / ZC_ARTIFACT_CLAIM_BURST_FADE_SECONDS
        : 1;
    return { index, opacity, visible: true };
}

export function neutralRewardJitter(seed: number, index: number): { x: number; y: number } {
    return {
        x: (pseudoRandom(seed, index * 2) - 0.5) * 2 * ZC_NEUTRAL_REWARD_COIN_JITTER_PX,
        y: (pseudoRandom(seed, index * 2 + 1) - 0.5) * 2 * ZC_NEUTRAL_REWARD_COIN_JITTER_PX,
    };
}

export function neutralRewardArcPoint(
    start: Readonly<{ x: number; y: number }>,
    target: Readonly<{ x: number; y: number }>,
    t: number,
): { x: number; y: number } {
    const controlX = (start.x + target.x) / 2;
    const controlY = (start.y + target.y) / 2 + ZC_NEUTRAL_REWARD_ARC_PX;
    const u = 1 - t;
    return {
        x: u * u * start.x + 2 * u * t * controlX + t * t * target.x,
        y: u * u * start.y + 2 * u * t * controlY + t * t * target.y,
    };
}

export function neutralRewardCoinPoint(
    seed: number,
    index: number,
    start: Readonly<{ x: number; y: number }>,
    target: Readonly<{ x: number; y: number }>,
    t: number,
): { x: number; y: number } {
    const jitter = neutralRewardJitter(seed, index);
    return neutralRewardArcPoint({ x: start.x + jitter.x, y: start.y + jitter.y }, target, t);
}

export interface IZCNeutralRewardCoinFrame {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly opacity: number;
    readonly visible: boolean;
}

export function neutralRewardCoinFrame(
    seed: number,
    index: number,
    startedAt: number,
    now: number,
    start: Readonly<{ x: number; y: number }>,
    target: Readonly<{ x: number; y: number }>,
): IZCNeutralRewardCoinFrame {
    const local = now - startedAt - index * ZC_NEUTRAL_REWARD_COIN_STAGGER;
    if (local < 0 || local > ZC_NEUTRAL_REWARD_FLY_SECONDS + ZC_NEUTRAL_REWARD_COIN_FADE_SECONDS) {
        return { x: start.x, y: start.y, scale: 0, opacity: 0, visible: false };
    }
    const t = Math.min(local / ZC_NEUTRAL_REWARD_FLY_SECONDS, 1);
    const point = neutralRewardCoinPoint(seed, index, start, target, t);
    const after = local - ZC_NEUTRAL_REWARD_FLY_SECONDS;
    const opacity = after > 0 ? 1 - after / ZC_NEUTRAL_REWARD_COIN_FADE_SECONDS : 1;
    return { ...point, scale: 1 - 0.3 * t, opacity, visible: true };
}

export interface IZCNeutralRewardRiseFrame {
    readonly y: number;
    readonly opacity: number;
    readonly visible: boolean;
}

export function neutralRewardRiseFrame(startedAt: number, now: number): IZCNeutralRewardRiseFrame {
    const labelStart = ZC_NEUTRAL_REWARD_FLY_SECONDS
        + ZC_NEUTRAL_REWARD_COIN_STAGGER * (ZC_NEUTRAL_REWARD_COIN_COUNT - 1);
    const local = now - startedAt - labelStart;
    if (local < 0 || local > ZC_NEUTRAL_REWARD_RISE_SECONDS) {
        return { y: 0, opacity: 0, visible: false };
    }
    const t = Math.min(local / ZC_NEUTRAL_REWARD_RISE_SECONDS, 1);
    const easeOut = easing.cubicOut(t);
    const fadeIn = Math.min(1, t / 0.15);
    const fadeOut = Math.min(1, (1 - t) / 0.3);
    return { y: ZC_NEUTRAL_REWARD_RISE_LIFT_PX * easeOut, opacity: Math.min(fadeIn, fadeOut), visible: true };
}

export interface IZCNeutralRewardArtifactFrame {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly opacity: number;
    readonly visible: boolean;
}

export function neutralRewardArtifactFrame(
    startedAt: number,
    now: number,
    start: Readonly<{ x: number; y: number }>,
    target: Readonly<{ x: number; y: number }>,
): IZCNeutralRewardArtifactFrame {
    const local = now - startedAt;
    if (local < 0 || local > ZC_NEUTRAL_REWARD_FLY_SECONDS + ZC_NEUTRAL_REWARD_ARTIFACT_FADE_SECONDS) {
        return { x: start.x, y: start.y, scale: 1, opacity: 0, visible: false };
    }
    const t = Math.min(local / ZC_NEUTRAL_REWARD_FLY_SECONDS, 1);
    const point = neutralRewardArcPoint(start, target, t);
    const after = local - ZC_NEUTRAL_REWARD_FLY_SECONDS;
    let opacity = t < 0.15 ? t / 0.15 : 1;
    let scale = 1;
    if (after > 0) {
        const fade = Math.min(after / ZC_NEUTRAL_REWARD_ARTIFACT_FADE_SECONDS, 1);
        opacity = Math.min(opacity, 1 - fade);
        scale = 1 + ZC_NEUTRAL_REWARD_ARTIFACT_POP * fade;
    }
    return { ...point, scale, opacity, visible: true };
}

export interface IZCNeutralRewardFxTargets {
    readonly coinPanel: Readonly<{ x: number; y: number }> | null;
    readonly artifactSlot: Readonly<{ x: number; y: number }> | null;
}

interface IZCNeutralRewardFxCoin {
    readonly node: Node;
    readonly opacity: UIOpacity;
    readonly index: number;
}

enum ZCNeutralRewardFxEntry {
    Gold = 'gold',
    Artifact = 'artifact',
}

interface IZCNeutralRewardFxEntry {
    readonly root: Node;
    readonly id: number;
    readonly startedAt: number;
    readonly kind: ZCNeutralRewardFxEntry.Gold | ZCNeutralRewardFxEntry.Artifact;
    readonly seed: number;
    readonly start: Readonly<{ x: number; y: number }>;
    readonly target: Readonly<{ x: number; y: number }>;
    readonly coins: readonly IZCNeutralRewardFxCoin[];
    readonly label: Label | null;
    readonly labelNode: Node | null;
    readonly labelOpacity: UIOpacity | null;
    readonly artifact: Sprite | null;
    readonly artifactNode: Node | null;
    readonly artifactOpacity: UIOpacity | null;

    readonly burst: Sprite | null;
    readonly burstNode: Node | null;
    readonly burstOpacity: UIOpacity | null;
}

export class ZCNeutralRewardFx {
    private readonly entries = new Map<number, IZCNeutralRewardFxEntry>();

    private readonly activeIds = new Set<number>();

    constructor(
        private readonly host: Node | null,
        private readonly goldCoinFrame: SpriteFrame | null,
        private readonly artifactFrame: SpriteFrame | null,

        private burstFrames: readonly SpriteFrame[] = [],
    ) {}

    setBurstFrames(frames: readonly SpriteFrame[]): void { this.burstFrames = frames; }

    get size(): number {
        return this.entries.size;
    }

    render(
        events: readonly Readonly<ZCNeutralReward>[],
        now: number,
        resolveStart: (hexId: number) => Readonly<{ x: number; y: number }> | null,
        targets: Readonly<IZCNeutralRewardFxTargets>,
    ): void {
        if (!this.host) return;
        this.activeIds.clear();
        for (const event of events) this.activeIds.add(event.id);
        for (const [id, entry] of this.entries) {
            if (!this.activeIds.has(id)) {
                if (entry.root.isValid) entry.root.destroy();
                this.entries.delete(id);
            }
        }
        for (const event of events) {

            if (event.owner !== ZCOwner.Player) continue;
            const kind = this.kindOf(event.itemId);
            if (!kind) continue;
            let entry = this.entries.get(event.id);
            if (!entry) {
                const start = resolveStart(event.hexId);
                if (!start) continue;
                const target = kind === ZCNeutralRewardFxEntry.Gold ? targets.coinPanel : targets.artifactSlot;
                if (!target) continue;
                entry = this.buildEntry(event, kind, start, target);
                if (!entry) continue;
                this.entries.set(event.id, entry);
            }
            this.stepEntry(entry, now);
        }
    }

    clear(): void {
        for (const entry of this.entries.values()) {
            if (entry.root.isValid) entry.root.destroy();
        }
        this.entries.clear();
    }

    private kindOf(itemId: number): ZCNeutralRewardFxEntry | null {
        const visual = neutralResourceVisualOf(itemId);
        if (visual === ZCNeutralResourceVisual.Gold || visual === ZCNeutralResourceVisual.Chest) return ZCNeutralRewardFxEntry.Gold;
        if (visual === ZCNeutralResourceVisual.ArtifactCharge) return ZCNeutralRewardFxEntry.Artifact;
        return null;
    }

    private buildEntry(
        event: Readonly<ZCNeutralReward>,
        kind: ZCNeutralRewardFxEntry,
        start: Readonly<{ x: number; y: number }>,
        target: Readonly<{ x: number; y: number }>,
    ): IZCNeutralRewardFxEntry | null {
        const host = this.host;
        if (!host) return null;
        const root = new Node(`NeutralReward_${event.id}`);
        root.setParent(host);
        root.layer = host.layer;
        root.active = true;
        let coins: readonly IZCNeutralRewardFxCoin[] = [];
        let label: Label | null = null;
        let labelNode: Node | null = null;
        let labelOpacity: UIOpacity | null = null;
        let artifact: Sprite | null = null;
        let artifactNode: Node | null = null;
        let artifactOpacity: UIOpacity | null = null;
        let burst: Sprite | null = null;
        let burstNode: Node | null = null;
        let burstOpacity: UIOpacity | null = null;
        if (kind === ZCNeutralRewardFxEntry.Gold) {
            const built: IZCNeutralRewardFxCoin[] = [];
            for (let index = 0; index < ZC_NEUTRAL_REWARD_COIN_COUNT; index += 1) {
                built.push(this.createCoin(root, index));
            }
            coins = built;
            const labelView = this.createLabel(root, event.gold);
            label = labelView.label;
            labelNode = labelView.node;
            labelOpacity = labelView.opacity;
        } else {

            if (this.burstFrames.length > 0) {
                const burstView = this.createSprite(root, this.burstFrames[0], ZC_ARTIFACT_CLAIM_BURST_SIZE);
                burstView.node.name = 'ArtifactClaimBurst';

                burstView.node.setPosition(start.x, start.y, 0);
                burst = burstView.sprite;
                burstNode = burstView.node;
                burstOpacity = burstView.opacity;
            }
            const spriteView = this.createSprite(root, this.artifactFrame, ZC_NEUTRAL_REWARD_ARTIFACT_SIZE);
            artifact = spriteView.sprite;
            artifactNode = spriteView.node;
            artifactOpacity = spriteView.opacity;
        }
        return {
            root,
            id: event.id,
            startedAt: event.startedAt,
            kind,
            seed: event.id,
            start,
            target,
            coins,
            label,
            labelNode,
            labelOpacity,
            artifact,
            artifactNode,
            artifactOpacity,
            burst,
            burstNode,
            burstOpacity,
        };
    }

    private createCoin(root: Node, index: number): IZCNeutralRewardFxCoin {
        const sprite = this.createSprite(root, this.goldCoinFrame, ZC_NEUTRAL_REWARD_COIN_SIZE);
        sprite.node.name = `NeutralRewardCoin_${index}`;
        return { node: sprite.node, opacity: sprite.opacity, index };
    }

    private createSprite(
        root: Node,
        frame: SpriteFrame | null,
        size: number,
    ): { node: Node; sprite: Sprite; opacity: UIOpacity } {
        const node = new Node();
        node.setParent(root);
        node.layer = root.layer;
        const transform = node.getComponent(UITransform) ?? node.addComponent(UITransform);
        const sprite = node.addComponent(Sprite);

        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;

        sprite.spriteFrame = frame;

        transform.setContentSize(size, size);
        const opacity = node.addComponent(UIOpacity);
        opacity.opacity = 0;
        node.active = false;
        return { node, sprite, opacity };
    }

    private createLabel(root: Node, amount: number): { node: Node; label: Label; opacity: UIOpacity } {
        const node = new Node('NeutralRewardLabel');
        node.setParent(root);
        node.layer = root.layer;
        const transform = node.getComponent(UITransform) ?? node.addComponent(UITransform);
        transform.setContentSize(ZC_NEUTRAL_REWARD_LABEL_WIDTH, ZC_NEUTRAL_REWARD_LABEL_HEIGHT);
        const label = node.addComponent(Label);
        label.string = `+${Math.max(0, Math.round(amount))}`;
        label.fontSize = ZC_NEUTRAL_REWARD_LABEL_FONT_SIZE;
        label.lineHeight = ZC_NEUTRAL_REWARD_LABEL_HEIGHT;
        label.color = ZC_EFFECT_COLORS.neutralRewardLabel;
        const opacity = node.addComponent(UIOpacity);
        opacity.opacity = 0;
        node.active = false;
        return { node, label, opacity };
    }

    private stepEntry(entry: IZCNeutralRewardFxEntry, now: number): void {
        if (entry.kind === ZCNeutralRewardFxEntry.Gold) {
            let anyVisible = false;
            for (const coin of entry.coins) {
                const frame = neutralRewardCoinFrame(entry.seed, coin.index, entry.startedAt, now, entry.start, entry.target);
                if (!frame.visible) {
                    coin.node.active = false;
                    continue;
                }
                anyVisible = true;
                coin.node.active = true;
                coin.node.setPosition(frame.x, frame.y, 0);
                coin.node.setScale(frame.scale, frame.scale, 1);
                coin.opacity.opacity = Math.round(frame.opacity * 255);
            }
            const rise = neutralRewardRiseFrame(entry.startedAt, now);
            if (entry.label && entry.labelNode && entry.labelOpacity) {
                if (!rise.visible) {
                    entry.labelNode.active = false;
                } else {
                    anyVisible = true;
                    entry.labelNode.active = true;
                    entry.labelNode.setPosition(entry.target.x, entry.target.y + rise.y, 0);
                    entry.labelOpacity.opacity = Math.round(rise.opacity * 255);
                }
            }
            entry.root.active = anyVisible;
            return;
        }
        if (!entry.artifactNode && !entry.burstNode) return;
        const burstVisible = this.stepBurst(entry, now);
        let flyingVisible = false;
        if (entry.artifact && entry.artifactNode && entry.artifactOpacity) {
            const frame = neutralRewardArtifactFrame(
                entry.startedAt, now, entry.start, entry.target,
            );
            if (frame.visible) {
                flyingVisible = true;
                entry.artifactNode.active = true;
                entry.artifactNode.setPosition(frame.x, frame.y, 0);
                entry.artifactNode.setScale(frame.scale, frame.scale, 1);
                entry.artifactOpacity.opacity = Math.round(frame.opacity * 255);
            } else {
                entry.artifactNode.active = false;
            }
        }
        entry.root.active = burstVisible || flyingVisible;
    }

    private stepBurst(entry: IZCNeutralRewardFxEntry, now: number): boolean {
        if (!entry.burst || !entry.burstNode || !entry.burstOpacity) return false;
        const frame = artifactClaimBurstFrame(this.burstFrames.length, entry.startedAt, now);
        if (!frame.visible) {
            entry.burstNode.active = false;
            return false;
        }
        const spriteFrame = this.burstFrames[frame.index];
        if (spriteFrame) entry.burst.spriteFrame = spriteFrame;
        entry.burstNode.active = true;
        entry.burstOpacity.opacity = Math.round(frame.opacity * 255);
        return true;
    }
}
