import { _decorator, Component, Node } from 'cc';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { TerritoryBattleCover } from './TerritoryBattleCover';
import type { TerritoryBattleCoverLayer } from './TerritoryBattleCoverLayer';
import { territoryBattleIntroInFx } from './TerritoryBattleIntro';
import { sanitizeDelta } from './TerritoryViewUtil';

const { ccclass } = _decorator;

const TERRITORY_BATTLE_COVER_RELEASE_DELAY = 0.1;

const TERRITORY_BATTLE_COVER_RELEASE_MAX_WAIT = 3;

@ccclass('TerritoryBattleCoverOverlay')
export class TerritoryBattleCoverOverlay extends Component {
    private cover: TerritoryBattleCover | null = null;
    private layerComp: TerritoryBattleCoverLayer | null = null;
    private armedAt = -1;
    private settledAt = -1;
    private releaseElapsed = -1;
    private elapsed = 0;
    private stopSwitchWatch: (() => void) | null = null;
    private anchor: Node | null = null;
    private readonly handleTakeover = (): void => {
        this.cleanup();
    };

    static create(
        host: Node,
        cover: TerritoryBattleCover,
    ): TerritoryBattleCoverOverlay | null {
        const layerComp = cover?.layerComponent;
        const layer = cover?.layerNode;
        if (!host?.isValid || !cover?.built || !layerComp?.isValid || !layer?.isValid) return null;
        const overlay = layer.getComponent(TerritoryBattleCoverOverlay);
        if (!overlay) return null;
        overlay.cleanup();
        layerComp.placeRelativeTo(host, 'above');
        overlay.layerComp = layerComp;
        overlay.anchor = host;
        overlay.cover = cover;
        layerComp.registerOverlayTakeover(overlay.handleTakeover);
        overlay.enabled = true;
        return overlay;
    }

    get covering(): boolean {
        return !!this.cover?.built && !!this.node?.isValid;
    }

    arm(): void {
        if (this.armedAt >= 0 || !this.node?.isValid) return;
        this.armedAt = this.elapsed;
        this.keepOnTop();

        if (!ProcedureManager.instance.switching) {
            this.settledAt = this.elapsed;
            return;
        }
        this.stopSwitchWatch = ProcedureManager.onSwitchSettled((entered) => {
            this.stopSwitchWatch?.();
            this.stopSwitchWatch = null;
            if (!entered) {
                this.triggerRelease();
                return;
            }
            if (this.settledAt < 0) this.settledAt = this.elapsed;
            this.keepOnTop();
        });
    }

    update(dt: number): void {
        const cover = this.cover;
        if (!cover) {
            this.finish();
            return;
        }
        if (this.settledAt < 0) this.keepOnTop();

        const step = sanitizeDelta(dt);
        this.elapsed += step;

        if (this.armedAt >= 0 && this.releaseElapsed < 0) {
            const settled = this.settledAt >= 0 && this.elapsed - this.settledAt >= TERRITORY_BATTLE_COVER_RELEASE_DELAY;
            const expired = this.elapsed - this.armedAt >= TERRITORY_BATTLE_COVER_RELEASE_MAX_WAIT;
            if (settled || expired) this.triggerRelease();
        }

        cover.step(step);
        if (this.releaseElapsed >= 0) {
            this.releaseElapsed += step;
            const fx = territoryBattleIntroInFx(this.releaseElapsed);
            cover.apply(fx.coverSpread, fx.coverOpacity, fx.coverRelease);
            if (fx.done) {
                cover.clear();
                this.finish();
            }
        }
    }

    private triggerRelease(): void {
        if (this.releaseElapsed >= 0 || !this.cover) return;
        this.stopSwitchWatch?.();
        this.stopSwitchWatch = null;
        this.releaseElapsed = 0;
    }

    protected onDestroy(): void {
        this.cleanup();
    }

    private finish(): void {
        this.cleanup();
    }

    private cleanup(): void {
        this.stopSwitchWatch?.();
        this.stopSwitchWatch = null;
        this.layerComp?.registerOverlayTakeover(null);
        this.layerComp = null;
        this.anchor = null;
        this.armedAt = -1;
        this.settledAt = -1;
        this.releaseElapsed = -1;
        this.elapsed = 0;
        if (this.isValid) this.enabled = false;
        const cover = this.cover;
        this.cover = null;
        cover?.dispose();
    }

    private keepOnTop(): void {
        this.layerComp?.placeRelativeTo(this.anchor, 'above');
    }
}
