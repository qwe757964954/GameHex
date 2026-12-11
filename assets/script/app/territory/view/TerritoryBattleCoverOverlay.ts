import { _decorator, Component, Node } from 'cc';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { TerritoryBattleCover } from './TerritoryBattleCover';
import type { TerritoryBattleCoverLayer } from './TerritoryBattleCoverLayer';
import { territoryBattleIntroInFx } from './TerritoryBattleIntro';
import { sanitizeDelta } from './TerritoryViewUtil';

const { ccclass } = _decorator;

/** 切换落定后等待首帧战场渲染的缓冲时长（秒）。 */
const TERRITORY_BATTLE_COVER_RELEASE_DELAY = 0.1;

/** 切换长时间未落定时的兜底散场超时（秒）。 */
const TERRITORY_BATTLE_COVER_RELEASE_MAX_WAIT = 3;

/**
 * 跨流程云盖层宿主组件（与 `TerritoryBattleCoverLayer` 同挂于 `Root.scene/Canvas/TerritoryBattleCover`，默认禁用）。
 * 切场景交接时直接将全局转场层提到流程宿主之上并启用本组件，直至目标流程落定后驱动 `in` 段散尽并复位常驻节点。
 */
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

    /** 在发起 navigate 之后调用，监听本次流程切换结果并在落定或超时后散云。 */
    arm(): void {
        if (this.armedAt >= 0 || !this.node?.isValid) return;
        this.armedAt = this.elapsed;
        this.keepOnTop();

        // 没有进行中的切换 = 已经落定（dispose 发生在 settle 之后），别再等一个不会来的回调。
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
