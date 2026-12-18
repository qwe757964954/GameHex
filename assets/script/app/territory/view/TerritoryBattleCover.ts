import { Color, Node, type SpriteFrame } from 'cc';
import {
    TERRITORY_BATTLE_INTRO_COVER_FRAME_SECONDS,
    TERRITORY_BATTLE_INTRO_COVER_HEIGHT,
    TERRITORY_BATTLE_INTRO_COVER_SPREAD,
    TERRITORY_BATTLE_INTRO_COVER_WIDTH,
    territoryBattleIntroCoverAlpha,
    territoryBattleIntroCoverFrameStep,
    territoryBattleIntroCoverPuffs,
    type ITerritoryBattleIntroCover,
} from './TerritoryBattleIntro';
import { TerritoryBattleCoverLayer, type TerritoryBattleCoverPlacement } from './TerritoryBattleCoverLayer';
import { TerritoryCloudItemView } from './TerritoryCloudItemView';
import { sanitizeDelta } from './TerritoryViewUtil';

export interface ITerritoryBattleCoverOptions {
    readonly layer?: TerritoryBattleCoverLayer | null;
    readonly anchor?: Node | null;
}

export class TerritoryBattleCover {
    private readonly explicitLayer: TerritoryBattleCoverLayer | null;
    private readonly anchor: Node | null;
    private layer: Node | null = null;
    private layerView: TerritoryBattleCoverLayer | null = null;
    private clouds: ITerritoryBattleIntroCover[] | null = null;
    private readonly items: TerritoryCloudItemView[] = [];
    private held: SpriteFrame[] = [];
    private readonly tint = new Color(255, 255, 255, 255);
    private clock = 0;
    private writtenStep = -1;
    private width = 0;
    private height = 0;

    constructor(
        frames: readonly SpriteFrame[] = [],
        options?: ITerritoryBattleCoverOptions,
    ) {
        this.explicitLayer = options?.layer ?? null;
        this.anchor = options?.anchor ?? null;
        this.retainExact(frames);
    }

    private isLayerOwned(): boolean {
        return !!this.layerView?.isValid && this.layerView.isOwnedBy(this);
    }

    private resolveLayer(): TerritoryBattleCoverLayer | null {
        const candidate = this.explicitLayer ?? TerritoryBattleCoverLayer.instance;
        return candidate?.isValid ? candidate : null;
    }

    get built(): boolean {
        return this.items.length > 0 && !!this.layerNode;
    }

    get count(): number {
        return this.items.length;
    }

    get layerComponent(): TerritoryBattleCoverLayer | null {
        return this.isLayerOwned() ? this.layerView : null;
    }

    get layerNode(): Node | null {
        return this.isLayerOwned() && this.layer?.isValid ? this.layer : null;
    }

    get frameStep(): number {
        return this.writtenStep;
    }

    get size(): { readonly width: number; readonly height: number } {
        return { width: this.width, height: this.height };
    }

    setFrames(frames: readonly SpriteFrame[]): void {
        const next = Array.isArray(frames) ? frames : [];
        const hasNext = next.some((frame) => !!frame?.isValid);
        if (!hasNext && this.isLayerOwned() && this.layer?.isValid) {
            for (const item of this.items) {
                if (item?.isValid) item.setFrame(null);
            }
            this.clear();
        }
        this.retainExact(next);
        if (!this.isLayerOwned() || !this.layer?.isValid) return;
        this.writtenStep = -1;
        this.writeFrames(territoryBattleIntroCoverFrameStep(this.clock));
    }

    private retainExact(next: readonly SpriteFrame[]): void {
        const keep: SpriteFrame[] = [];
        for (const frame of next) {
            if (frame?.isValid && !keep.includes(frame)) keep.push(frame);
        }
        for (let index = this.held.length - 1; index >= 0; index -= 1) {
            const frame = this.held[index];
            if (keep.includes(frame)) continue;
            this.held.splice(index, 1);
            if (frame.isValid) frame.decRef();
        }
        for (const frame of keep) {
            if (this.held.includes(frame)) continue;
            frame.addRef();
            this.held.push(frame);
        }
    }

    build(width: number, height: number, placement: TerritoryBattleCoverPlacement = 'above'): boolean {
        if (!this.held.length) return false;
        if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return false;
        const layerComp = this.resolveLayer();
        if (!layerComp?.node?.isValid || !layerComp.layerOpacity?.isValid || !layerComp.viewTransform?.isValid) {
            return false;
        }

        layerComp.claim(this);
        layerComp.placeRelativeTo(this.anchor, placement);
        this.layerView = layerComp;
        this.layer = layerComp.node;

        const reusable = layerComp.getReusablePuffs(width, height);
        if (reusable) {
            this.width = width;
            this.height = height;
            this.clouds = reusable.clouds;
            this.items.length = 0;
            for (let index = 0; index < reusable.items.length; index += 1) {
                this.items.push(reusable.items[index]);
            }
            layerComp.setVisible(true);
            this.resetVisualState();
            return true;
        }

        layerComp.clearPuffs();
        layerComp.setVisible(true);
        layerComp.setOpacity(0);
        this.items.length = 0;
        this.width = width;
        this.height = height;
        this.clouds = territoryBattleIntroCoverPuffs(width, height);
        const frameCount = this.held.length;
        const initialSpread = TERRITORY_BATTLE_INTRO_COVER_SPREAD * 2;
        for (let index = 0; index < this.clouds.length; index += 1) {
            const cloud = this.clouds[index];
            const phase = Number.isFinite(cloud?.frame) ? cloud.frame : 0;
            const initialFrame = this.held[((phase % frameCount) + frameCount) % frameCount];
            const item = this.createPuffItem(layerComp.node, cloud, initialFrame, initialSpread);
            if (!item) {
                this.destroy();
                return false;
            }
            this.items.push(item);
        }
        layerComp.storePuffs(width, height, this.clouds, this.items);
        this.writeOpacity(0);
        this.writtenStep = 0;
        return true;
    }

    private resetVisualState(): void {
        this.applySpread(TERRITORY_BATTLE_INTRO_COVER_SPREAD * 2);
        this.applyRelease(0);
        this.writeOpacity(0);
        this.writtenStep = -1;
        this.writeFrames(territoryBattleIntroCoverFrameStep(this.clock));
    }

    step(dt: number): void {
        if (!this.isLayerOwned() || !this.layer?.isValid || !this.layer.active) return;
        this.clock += sanitizeDelta(dt);
        this.writeFrames(territoryBattleIntroCoverFrameStep(this.clock));
    }

    setBaseStep(step: number): void {
        const value = Number.isFinite(step) && step > 0 ? step : 0;
        this.clock = (value + 0.001) * TERRITORY_BATTLE_INTRO_COVER_FRAME_SECONDS;
        this.writtenStep = -1;
        this.writeFrames(territoryBattleIntroCoverFrameStep(this.clock));
    }

    apply(spread: number, opacity: number, release: number = 0): void {
        if (!this.isLayerOwned() || !this.layer?.isValid) return;
        this.applySpread(Number.isFinite(spread) && spread > 0 ? spread : 1);
        this.applyRelease(Number.isFinite(release) ? release : 0);
        this.writeOpacity(Number.isFinite(opacity) ? opacity : 0);
    }

    clear(): void {
        if (!this.isLayerOwned() || !this.layer?.isValid) return;
        this.layerView.setVisible(false);
        this.writeOpacity(0);
    }

    destroy(): void {
        if (this.isLayerOwned()) {
            this.layerView.clearPuffs();
            this.layerView.releaseOwnership(this);
        }
        this.layer = null;
        this.layerView = null;
        this.items.length = 0;
        this.clouds = null;
        this.writtenStep = -1;
        this.width = 0;
        this.height = 0;
    }

    dispose(): void {
        this.destroy();
        this.retainExact([]);
    }

    private applySpread(spread: number): void {
        const clouds = this.clouds;
        if (!clouds) return;
        for (let index = 0; index < clouds.length; index += 1) {
            const item = this.items[index];
            if (!item?.isValid) continue;
            const cloud = clouds[index];
            item.setPosition(Math.round(cloud.x * spread), Math.round(cloud.y * spread));
        }
    }

    private applyRelease(release: number): void {
        const clouds = this.clouds;
        if (!clouds) return;
        for (let index = 0; index < clouds.length; index += 1) {
            const item = this.items[index];
            if (!item?.isValid) continue;
            item.setAlpha(territoryBattleIntroCoverAlpha(clouds[index], release), this.tint);
        }
    }

    private writeFrames(step: number): void {
        const count = this.held.length;
        if (!count || !this.isLayerOwned() || !this.layer?.isValid) return;
        if (step === this.writtenStep) return;
        this.writtenStep = step;
        const clouds = this.clouds;
        if (!clouds) return;
        for (let index = 0; index < this.items.length; index += 1) {
            const item = this.items[index];
            if (!item?.isValid) continue;
            const phase = Number.isFinite(clouds[index]?.frame) ? clouds[index].frame : 0;
            const frame = this.held[((step + phase) % count + count) % count];
            if (!frame) continue;
            item.setFrame(frame);
        }
    }

    private writeOpacity(value: number): void {
        if (this.isLayerOwned()) this.layerView.setOpacity(value);
    }

    private createPuffItem(
        parent: Node,
        cloud: ITerritoryBattleIntroCover,
        frame: SpriteFrame,
        initialSpread: number,
    ): TerritoryCloudItemView | null {
        const item = TerritoryCloudItemView.create(parent, 'BattleCoverCloud');
        if (!item?.sprite || !item.viewTransform) return null;
        const scale = Number.isFinite(cloud.scale) && cloud.scale > 0 ? cloud.scale : 1;
        item.configureCover(
            TERRITORY_BATTLE_INTRO_COVER_WIDTH,
            TERRITORY_BATTLE_INTRO_COVER_HEIGHT,
            frame,
            cloud.flip ? -scale : scale,
            scale,
            Math.round(cloud.x * initialSpread),
            Math.round(cloud.y * initialSpread),
            cloud.alpha,
            this.tint,
        );
        return item;
    }
}
