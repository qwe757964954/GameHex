import { _decorator, Color, Component, Graphics, instantiate, lerp, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import {
    territoryChestBeamAlpha,
    territoryChestBodyFx,
    territoryChestCameraFx,
    territoryChestCameraZoomOf,
    territoryChestEndSeconds,
    territoryChestFlyCount,
    territoryChestFlyArriveAt,
    territoryChestFlyFx,
    territoryChestFountainFx,
    territoryChestOpenFrame,
    territoryChestPlacement,
    territoryChestRainbowFx,
    territoryChestRayFx,
    territoryChestStarFx,
    territoryChestTailFade,
    TERRITORY_CHEST_ART_METRICS,
    TERRITORY_CHEST_SPECS,
    type ITerritoryChestSpec,
} from './TerritoryChestAnimation';
import type { TERRITORY_CHEST_TIER } from '../model/TerritoryChestTier';
import type {
    ITerritoryMonsterBoxSettleReadout,
    TERRITORY_MONSTER_BOX_SETTLE_TIER,
} from '../model/TerritoryMonsterBoxSettle';
import { isTerritoryHeroRewardResId } from './TerritoryHeroReward';
import { BUILDING_VISIBLE_WIDTH } from './TerritoryStationView';
import { TERRITORY_FIXED_CHEST_ART_SCALE } from '../model/TerritoryMapConfig';
import { TerritoryChestSettleBarView } from './TerritoryChestSettleBarView';
import { TerritoryChestSlotView } from './TerritoryChestSlotView';
import { TERRITORY_CHEST_FX_COLORS } from './TerritoryTheme';

const { ccclass, property } = _decorator;

const CHEST_VISIBLE_WIDTH = BUILDING_VISIBLE_WIDTH * TERRITORY_FIXED_CHEST_ART_SCALE;

const RAY_COLOR = TERRITORY_CHEST_FX_COLORS.ray;
const STAR_COLORS = TERRITORY_CHEST_FX_COLORS.stars;
const RAINBOW_COLORS = TERRITORY_CHEST_FX_COLORS.rainbow;

export interface ITerritoryChestIconEntry {
    readonly resId: number;
    readonly amount: number;
    readonly frame: SpriteFrame | null;
}

export interface ITerritoryChestArt {
    readonly frames: readonly (SpriteFrame | null)[];
}


@ccclass('TerritoryChestView')
export class TerritoryChestView extends Component {

    @property({ type: UITransform, group: '根节点', tooltip: '根节点 UITransform：按视口写覆盖层尺寸' })
    rootTransform: UITransform = null!;

    @property({ type: Sprite, group: '绘制层', tooltip: 'Backdrop：暗角' })
    backdrop: Sprite = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Beam：光柱 / 落点光环' })
    beam: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Rainbow：六段彩虹光束' })
    rainbow: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Stars：四角星光' })
    stars: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Rays：金色放射光条' })
    rays: Graphics = null!;

    @property({ type: Sprite, group: '绘制层', tooltip: 'Glow：箱口光晕' })
    glow: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Stage：镜头层（光效 / 宝箱 / 喷泉的父节点）' })
    stage: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Chest：动画缩放层' })
    chest: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'ChestArt：宝箱美术（一张图换帧）' })
    chestArt: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'ChestArt 的 Sprite' })
    chestSprite: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'ChestArt 的 UITransform（按帧 rect 写尺寸）' })
    chestTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: 'Chest 的 UIOpacity（收尾淡出）' })
    chestOpacity: UIOpacity = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Fountain：喷泉粒子的父节点' })
    fountain: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Fly：飞向资源栏粒子的父节点' })
    flyLayer: Node = null!;

    @property({ type: Node, group: '模板', tooltip: 'Fly/FlySlot：飞行粒子模板（active=false）' })
    flyTemplate: Node = null!;

    @property({ type: Node, group: '模板', tooltip: 'Fountain/FountainSlot：喷泉粒子模板（active=false）' })
    fountainTemplate: Node = null!;

    @property({ type: Node, group: '巡逻读条', tooltip: 'Stage 里的读条 prefab 实例根节点（自身 initial active=false）' })
    settleBarNode: Node = null!;

    @property({ group: '飞行', tooltip: '飞行默认落点距屏幕上沿（像素）；页面可再用 setCatchPoint 覆盖' })
    catchTopInset = 46;

    private readonly fountainSlots: TerritoryChestSlotView[] = [];
    private readonly flySlots: TerritoryChestSlotView[] = [];

    private settleBar: TerritoryChestSettleBarView = null!;

    private readonly size = { width: 1, height: 1 };
    private catchX = 0;
    private catchY = 0;
    private readonly catchPoints = new Map<number, { x: number; y: number }>();
    private onLanded: ((resId: number, amount: number) => void) | null = null;
    private readonly landedResIds = new Set<number>();

    private art: ITerritoryChestArt = { frames: [] };
    private appliedFrame = -1;
    private chestAnchorX = 0;
    private chestAnchorY = 0;

    private spec: ITerritoryChestSpec | null = null;
    private rewards: readonly ITerritoryChestIconEntry[] = [];
    private origin = new Vec3();
    private seed = 0;
    private elapsed = -1;
    private onDone: (() => void) | null = null;
    private flyStartHook: (() => void) | null = null;
    private flyStartFired = false;
    private tailFade = 1;
    private cameraFocus = 0;
    private cameraHook: ((scale: number, focus: number) => void) | null = null;
    private flyCount = 0;
    private cameraZoom = 1;
    private readonly scratchColor = new Color(255, 255, 255, 255);


    private settleReadout: ITerritoryMonsterBoxSettleReadout | null = null;

    mount(size: { width: number; height: number }): void {
        this.size.width = Math.max(1, size.width);
        this.size.height = Math.max(1, size.height);
        this.rootTransform.setContentSize(this.size.width, this.size.height);
        this.catchX = 0;
        this.catchY = this.size.height / 2 - this.catchTopInset;
        this.settleBar = this.resolveSettleBar();
        this.resetFxLayers();
        this.node.active = false;
    }

    setArt(art: ITerritoryChestArt): void {
        this.art = art;
        this.applyChestFrames();
    }

    setCatchPoint(x: number, y: number): void {
        this.catchX = x;
        this.catchY = y;
    }

    setCatchPointOf(resId: number, x: number, y: number): void {
        const id = Number(resId);
        if (!Number.isFinite(id) || id <= 0) return;
        this.catchPoints.set(id, { x, y });
    }

    clearCatchPoints(): void {
        this.catchPoints.clear();
    }

    clearCatchPointOf(resId: number): void {
        this.catchPoints.delete(Number(resId));
    }

    setLandedHandler(handler: ((resId: number, amount: number) => void) | null): void {
        this.onLanded = handler;
    }

    setFlyStartHook(hook: (() => void) | null): void {
        this.flyStartHook = hook;
    }

    get isPlaying(): boolean {
        return this.elapsed >= 0;
    }

    get flyingCount(): number {
        return this.flyCount;
    }

    setCameraHook(hook: ((scale: number, focus: number) => void) | null): void {
        this.cameraHook = hook;
    }

    setSettleBarArt(frame: SpriteFrame | null): void {
        this.resolveSettleBar().setArt(frame);
    }

    setSettleTierArt(frames: Partial<Record<TERRITORY_MONSTER_BOX_SETTLE_TIER, SpriteFrame | null>> | null): void {
        this.resolveSettleBar().setTierFrames(frames);
    }

    private applySettleBar(t: number): void {
        const settleBar = this.resolveSettleBar();
        const readout = this.settleReadout;
        if (!readout) {
            settleBar.hide();
            return;
        }
        settleBar.render(readout, t, this.tailFade, this.origin, this.stage.scale.x);
    }

    private resolveSettleBar(): TerritoryChestSettleBarView {
        if (this.settleBar) return this.settleBar;
        const settleBar = this.settleBarNode?.getComponent(TerritoryChestSettleBarView);
        if (!settleBar) throw new Error('TerritoryChest 的读条节点缺 TerritoryChestSettleBarView 组件');
        this.settleBar = settleBar;
        return settleBar;
    }

    play(
        tier: TERRITORY_CHEST_TIER,
        origin: Vec3,
        rewards: readonly ITerritoryChestIconEntry[],
        onDone?: () => void,
        readout?: ITerritoryMonsterBoxSettleReadout | null,
    ): void {
        this.spec = TERRITORY_CHEST_SPECS[tier];
        this.rewards = rewards;
        let total = 0;
        for (const reward of rewards) {
            const amount = reward?.amount;
            if (Number.isFinite(amount) && amount > 0) total += amount;
        }
        this.flyCount = territoryChestFlyCount(total);
        this.cameraZoom = territoryChestCameraZoomOf(total);
        this.origin = new Vec3(origin.x, origin.y, 0);
        this.seed = (this.seed + 1) | 0;
        this.elapsed = 0;
        this.onDone = onDone ?? null;
        this.settleReadout = readout ?? null;
        this.landedResIds.clear();
        this.flyStartFired = false;
        this.node.active = true;
        this.applyChestFrames();
        this.chest.active = true;
        this.apply(0);
    }

    stop(): void {
        this.elapsed = -1;
        this.onDone = null;
        this.flyStartFired = false;
        this.resetFxLayers();
        if (this.node && this.node.isValid !== false) this.node.active = false;
        for (const slot of this.fountainSlots) slot.hide();
        for (const slot of this.flySlots) slot.hide();
        this.cameraFocus = 0;
        this.cameraZoom = 1;
        this.cameraHook?.(1, 0);
    }

    private resetFxLayers(): void {
        if (this.backdrop?.node?.isValid !== false && this.backdrop?.node) this.backdrop.node.active = false;
        if (this.glow?.node?.isValid !== false && this.glow?.node) this.glow.node.active = false;
        for (const g of [this.beam, this.rainbow, this.rays, this.stars]) {
            if (!g) continue;
            g.clear();
            g.enabled = false;
        }
    }

    step(dt: number): void {
        if (this.elapsed < 0 || !this.spec) return;
        const spec = this.spec;
        this.elapsed += dt;
        if (!this.flyStartFired && this.elapsed >= spec.flyStart) {
            this.flyStartFired = true;
            this.flyStartHook?.();
        }
        this.fireLandings(this.elapsed);
        if (this.elapsed >= territoryChestEndSeconds(spec, this.flyCount)) {
            const done = this.onDone;
            this.stop();
            done?.();
            return;
        }
        this.apply(this.elapsed);
    }


    private fireLandings(t: number): void {
        const handler = this.onLanded;
        const spec = this.spec;
        if (!handler || !spec || this.rewards.length === 0 || this.flyCount <= 0) return;
        if (this.landedResIds.size >= this.rewards.length) return;
        for (let index = 0; index < this.flyCount; index += 1) {
            const resId = Number(this.rewards[index % this.rewards.length]?.resId);
            if (!Number.isFinite(resId) || resId <= 0 || this.landedResIds.has(resId)) continue;
            if (isTerritoryHeroRewardResId(resId)) continue;
            if (t < territoryChestFlyArriveAt(spec, index, this.flyCount)) continue;
            this.landedResIds.add(resId);
            handler(resId, this.amountOfResId(resId));
        }
    }

    private amountOfResId(resId: number): number {
        let total = 0;
        for (const reward of this.rewards) {
            if (Number(reward?.resId) !== resId) continue;
            const amount = Number(reward.amount);
            if (Number.isFinite(amount) && amount > 0) total += amount;
        }
        return total;
    }

    private apply(t: number): void {
        const spec = this.spec;
        if (!spec) return;
        this.tailFade = territoryChestTailFade(spec, t);
        this.applyChest(spec, t);
        this.applyCamera(spec, t);
        this.applySettleBar(t);
        this.applyBeam(spec, t);
        this.applyRainbow(spec, t);
        this.applyRays(spec, t);
        this.applyGlow(spec, t);
        this.applyFountain(spec, t);
        this.applyStars(spec, t);
        this.applyFly(spec, t);
    }

    private applyChest(spec: ITerritoryChestSpec, t: number): void {
        const fx = territoryChestBodyFx(spec, t);
        this.chest.active = fx.visible;
        if (!fx.visible) return;
        this.chestOpacity.opacity = Math.round(Math.max(0, Math.min(1, this.tailFade)) * 255);
        this.chest.setPosition(
            this.origin.x + this.chestAnchorX * fx.scale,
            this.origin.y + this.chestAnchorY * fx.scale + fx.offsetY,
            0,
        );
        this.chest.setScale(fx.scale, fx.scale * fx.scaleY, 1);
        this.applyChestFrame(territoryChestOpenFrame(spec, t));
    }

    private applyChestFrame(index: number): void {
        const frames = this.art.frames;
        if (!frames.length) return;
        const clamped = index < 0 ? 0 : index > frames.length - 1 ? frames.length - 1 : index;
        if (clamped === this.appliedFrame) return;
        this.appliedFrame = clamped;
        this.chestSprite.spriteFrame = frames[clamped] ?? null;
    }

    private applyCamera(spec: ITerritoryChestSpec, t: number): void {
        const fx = territoryChestCameraFx(spec, t, this.cameraZoom);
        this.cameraFocus = fx.focus;
        const shift = 1 - fx.focus - fx.scale;
        this.stage.setScale(fx.scale, fx.scale, 1);
        this.stage.setPosition(this.origin.x * shift, this.origin.y * shift, 0);
        this.cameraHook?.(fx.scale, fx.focus);
        this.drawVignette(fx.vignette * this.tailFade);
    }

    private applyBeam(spec: ITerritoryChestSpec, t: number): void {
        const raw = territoryChestBeamAlpha(spec, t);
        const alpha = raw === null ? null : raw * this.tailFade;
        const g = this.beam;
        g.clear();
        if (alpha === null || alpha <= 0.004) {
            g.enabled = false;
            return;
        }
        g.enabled = true;
        const topY = this.size.height / 2;
        const mouthY = this.origin.y;
        const topHalf = 74;
        const bottomHalf = 18;
        this.scratchColor.set(255, 250, 226, Math.round(Math.min(1, alpha) * 235));
        g.fillColor = this.scratchColor;
        g.moveTo(this.origin.x - bottomHalf, mouthY - 26);
        g.lineTo(this.origin.x + bottomHalf, mouthY - 26);
        g.lineTo(this.origin.x + topHalf, topY);
        g.lineTo(this.origin.x - topHalf, topY);
        g.close();
        g.fill();
        const ring = territoryChestBeamRing(spec, t) * this.tailFade;
        if (ring > 0) {
            this.scratchColor.set(255, 246, 210, Math.round(ring * 220));
            g.strokeColor = this.scratchColor;
            g.lineWidth = 5;
            const rx = 34 + 86 * (1 - ring);
            const ry = rx * 0.32;
            for (let step = 0; step < 28; step += 1) {
                const a = (step / 28) * Math.PI * 2;
                const b = ((step + 1) / 28) * Math.PI * 2;
                g.moveTo(this.origin.x + Math.cos(a) * rx, mouthY + Math.sin(a) * ry);
                g.lineTo(this.origin.x + Math.cos(b) * rx, mouthY + Math.sin(b) * ry);
            }
            g.stroke();
        }
    }

    private applyRainbow(spec: ITerritoryChestSpec, t: number): void {
        const raw = territoryChestRainbowFx(spec, t);
        const fx = raw ? { alpha: raw.alpha * this.tailFade, spinDeg: raw.spinDeg } : null;
        const g = this.rainbow;
        g.clear();
        if (!fx || fx.alpha <= 0.004) {
            g.enabled = false;
            return;
        }
        g.enabled = true;
        const mouthY = this.origin.y;
        const length = this.size.height * 0.9;
        const bandAngle = 7;
        for (let index = 0; index < RAINBOW_COLORS.length; index += 1) {
            const color = RAINBOW_COLORS[index];
            const center = fx.spinDeg + index * bandAngle - (RAINBOW_COLORS.length - 1) * bandAngle / 2;
            const rad = (center * Math.PI) / 180;
            const spread = (bandAngle / 2) * (Math.PI / 180);
            const x1 = this.origin.x + Math.sin(rad - spread) * 16;
            const y1 = mouthY + Math.cos(rad - spread) * 16;
            const x2 = this.origin.x + Math.sin(rad + spread) * 16;
            const y2 = mouthY + Math.cos(rad + spread) * 16;
            const x3 = this.origin.x + Math.sin(rad + spread) * length;
            const y3 = mouthY + Math.cos(rad + spread) * length;
            const x4 = this.origin.x + Math.sin(rad - spread) * length;
            const y4 = mouthY + Math.cos(rad - spread) * length;
            this.scratchColor.set(color.r, color.g, color.b, Math.round(fx.alpha * 168));
            g.fillColor = this.scratchColor;
            g.moveTo(x1, y1);
            g.lineTo(x2, y2);
            g.lineTo(x3, y3);
            g.lineTo(x4, y4);
            g.close();
            g.fill();
        }
    }

    private applyRays(spec: ITerritoryChestSpec, t: number): void {
        const raw = territoryChestRayFx(spec, t);
        const fx = raw ? { scale: raw.scale, alpha: raw.alpha * this.tailFade } : null;
        const g = this.rays;
        g.clear();
        if (!fx || fx.alpha <= 0.004) {
            g.enabled = false;
            return;
        }
        g.enabled = true;
        const mouthY = this.origin.y;
        const count = spec.rayCount;
        this.scratchColor.set(RAY_COLOR.r, RAY_COLOR.g, RAY_COLOR.b, Math.round(fx.alpha * 210));
        g.fillColor = this.scratchColor;
        for (let index = 0; index < count; index += 1) {
            const angle = (index / count) * Math.PI * 2 + (index % 2 ? 0.11 : 0);
            const length = (74 + (index % 2 ? 26 : 0)) * fx.scale;
            const halfWidth = 3.2;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            g.moveTo(this.origin.x + cos * halfWidth, mouthY + sin * halfWidth);
            g.lineTo(this.origin.x - cos * halfWidth, mouthY - sin * halfWidth);
            g.lineTo(this.origin.x + cos * length, mouthY + sin * length);
            g.close();
            g.fill();
        }
    }


    private applyGlow(spec: ITerritoryChestSpec, t: number): void {
        const sprite = this.glow;
        const openRatio = spec.lidSeconds > 0
            ? Math.max(0, Math.min(1, (t - spec.lidStart) / spec.lidSeconds))
            : (t >= spec.lidStart ? 1 : 0);
        if (openRatio <= 0.01) {
            sprite.node.active = false;
            return;
        }
        const alpha = openRatio * this.tailFade;
        if (alpha <= 0.004) {
            sprite.node.active = false;
            return;
        }
        sprite.node.active = true;
        sprite.node.setPosition(this.origin.x, this.origin.y + 6, 0);
        const transform = sprite.node.getComponent(UITransform);
        if (transform) transform.setContentSize(156, 156);
        this.scratchColor.set(255, 224, 150, Math.round(Math.min(1, alpha) * 180));
        sprite.color = this.scratchColor;
    }

    private applyFountain(spec: ITerritoryChestSpec, t: number): void {
        const count = spec.fountainCount;
        if (count <= 0) {
            for (const slot of this.fountainSlots) slot.hide();
            return;
        }
        this.ensureFountainSlots(count);
        for (let index = 0; index < this.fountainSlots.length; index += 1) {
            const slot = this.fountainSlots[index];
            const fx = index < count ? territoryChestFountainFx(spec, this.seed, index, t) : null;
            if (!fx) {
                slot.hide();
                continue;
            }
            const alpha = Math.round(Math.max(0, Math.min(1, fx.opacity * this.tailFade)) * 255);
            slot.renderFountain(this.origin.x + fx.x, this.origin.y + 10 + fx.y, fx.scale, fx.rotationDeg, alpha);
        }
    }

    private applyStars(spec: ITerritoryChestSpec, t: number): void {
        const g = this.stars;
        g.clear();
        const count = spec.starCount;
        if (count <= 0) {
            g.enabled = false;
            return;
        }
        let drawn = false;
        for (let index = 0; index < count; index += 1) {
            const fx = territoryChestStarFx(spec, this.seed, index, t);
            if (!fx || fx.opacity <= 0.02) continue;
            if (!drawn) {
                drawn = true;
                g.enabled = true;
            }
            const color = STAR_COLORS[index % STAR_COLORS.length];
            const x = this.origin.x + fx.x;
            const y = this.origin.y + fx.y;
            const size = 5 * fx.scale;
            const alpha = Math.round(fx.opacity * this.tailFade * 230);
            this.scratchColor.set(color.r, color.g, color.b, alpha);
            g.fillColor = this.scratchColor;
            const rad = (fx.rotationDeg * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            for (const [ax, ay] of [[1, 0], [0, 1]] as const) {
                const px = ax * cos - ay * sin;
                const py = ax * sin + ay * cos;
                g.moveTo(x + px * size, y + py * size);
                g.lineTo(x - py * size * 0.32, y + px * size * 0.32);
                g.lineTo(x - px * size, y - py * size);
                g.lineTo(x + py * size * 0.32, y - px * size * 0.32);
                g.close();
                g.fill();
            }
        }
        if (!drawn) g.enabled = false;
    }

    private applyFly(spec: ITerritoryChestSpec, t: number): void {
        const count = this.flyCount;
        if (count <= 0 || this.rewards.length === 0) {
            for (const slot of this.flySlots) slot.hide();
            return;
        }
        this.ensureFlySlots(count);
        const originX = this.origin.x * (1 - this.cameraFocus);
        const originY = this.origin.y * (1 - this.cameraFocus);
        for (let index = 0; index < this.flySlots.length; index += 1) {
            const slot = this.flySlots[index];
            const fx = index < count ? territoryChestFlyFx(spec, index, t, count) : null;
            if (!fx) {
                slot.hide();
                continue;
            }
            if (isTerritoryHeroRewardResId(this.rewards[index % this.rewards.length]?.resId)) {
                slot.hide();
                continue;
            }
            const jitterX = (index % 2 === 0 ? -1 : 1) * (6 + (index % 5) * 2.5);
            const startX = originX + jitterX;
            const startY = originY + 16 + (index % 6) * 5;
            const point = this.catchPoints.get(Number(this.rewards[index % this.rewards.length]?.resId));
            const targetX = point ? point.x : this.catchX;
            const targetY = point ? point.y : this.catchY;
            const dx = targetX - startX;
            const dy = targetY - startY;
            const controlX = startX + dx * 0.3;
            const controlY = startY + Math.abs(dy) * fx.arcRatio;
            const p = fx.progress;
            const x = lerp(lerp(startX, controlX, p), lerp(controlX, targetX, p), p);
            const y = lerp(lerp(startY, controlY, p), lerp(controlY, targetY, p), p);
            const alpha = Math.round(Math.max(0, Math.min(1, fx.opacity * this.tailFade)) * 255);
            const amount = this.rewards[index % this.rewards.length]?.amount ?? 0;
            const text = `+${Math.max(0, Math.round(amount))}`;
            slot.renderFly(x, y, fx.scale, alpha, text);
        }
    }


    private applyChestFrames(): void {
        const frames = this.art.frames;
        let width = 0;
        let height = 0;
        for (const frame of frames) {
            const size = frame?.rect;
            if (size && size.width > 0 && size.height > 0) {
                width = size.width;
                height = size.height;
                break;
            }
        }
        this.appliedFrame = -1;
        if (!(width > 0 && height > 0)) {
            this.chestSprite.spriteFrame = null;
            this.chestSprite.enabled = false;
            this.chestAnchorX = 0;
            this.chestAnchorY = 0;
            return;
        }
        this.chestSprite.enabled = true;
        const placement = territoryChestPlacement(TERRITORY_CHEST_ART_METRICS, CHEST_VISIBLE_WIDTH, width, height);
        this.chestTransform.setContentSize(width, height);
        this.chestArt.setScale(placement.scale, placement.scale, 1);
        this.chestAnchorX = placement.offsetX;
        this.chestAnchorY = placement.offsetY;
        this.applyChestFrame(0);
    }

    private ensureFountainSlots(count: number): void {
        while (this.fountainSlots.length < count) {
            const index = this.fountainSlots.length;
            const node = instantiate(this.fountainTemplate);
            const slot = node.getComponent(TerritoryChestSlotView);
            if (!slot) {
                node.destroy();
                throw new Error('[TerritoryChestView] fountainTemplate 缺少 TerritoryChestSlotView 组件');
            }
            slot.mount(this.fountain, `FountainSlot_${index}`, false);
            this.fountainSlots.push(slot);
        }
        for (let index = 0; index < this.fountainSlots.length; index += 1) {
            const entry = this.rewards.length ? this.rewards[index % this.rewards.length] : null;
            this.fountainSlots[index].setFrame(entry?.frame ?? null);
        }
    }

    private ensureFlySlots(count: number): void {
        while (this.flySlots.length < count) {
            const index = this.flySlots.length;
            const node = instantiate(this.flyTemplate);
            const slot = node.getComponent(TerritoryChestSlotView);
            if (!slot?.hasAmountLabel) {
                node.destroy();
                throw new Error('[TerritoryChestView] flyTemplate 缺少 TerritoryChestSlotView 或 amountLabel 组件');
            }
            slot.mount(this.flyLayer, `FlySlot_${index}`, false);
            this.flySlots.push(slot);
        }
        for (let index = 0; index < this.flySlots.length; index += 1) {
            const entry = this.rewards.length ? this.rewards[index % this.rewards.length] : null;
            this.flySlots[index].setFrame(entry?.frame ?? null);
        }
    }

    private drawVignette(alpha: number): void {
        const sprite = this.backdrop;
        if (alpha <= 0.004) {
            sprite.node.active = false;
            return;
        }
        sprite.node.active = true;
        const transform = sprite.node.getComponent(UITransform);
        if (transform) transform.setContentSize(this.size.width, this.size.height);
        this.scratchColor.set(10, 7, 5, Math.round(Math.min(1, alpha) * 0.65 * 255));
        sprite.color = this.scratchColor;
    }
}

function territoryChestBeamRing(spec: ITerritoryChestSpec, t: number): number {
    if (!(spec.beamDownSeconds > 0)) return 0;
    const start = spec.beamStart + spec.beamDownSeconds;
    const seconds = 0.35;
    if (t < start || t > start + seconds) return 0;
    return 1 - (t - start) / seconds;
}
