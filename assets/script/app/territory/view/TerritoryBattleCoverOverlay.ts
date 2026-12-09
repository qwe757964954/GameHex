import { _decorator, Component, Node, Vec3 } from 'cc';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { TerritoryBattleCover } from './TerritoryBattleCover';
import { territoryBattleIntroInFx } from './TerritoryBattleIntro';
import { sanitizeDelta } from './TerritoryViewUtil';

const { ccclass } = _decorator;

/** 切换落定后等待首帧战场渲染的缓冲时长（秒）。 */
const TERRITORY_BATTLE_COVER_RELEASE_DELAY = 0.1;

/** 切换长时间未落定时的兜底散场超时（秒）。 */
const TERRITORY_BATTLE_COVER_RELEASE_MAX_WAIT = 3;

/**
 * 跨流程云盖层宿主组件（与 `TerritoryBattleCoverLayer` 合并挂于 `TerritoryBattleCover.prefab` 根节点，默认禁用）。
 * 切场景交接时直接把已有云盖层节点提到流程宿主同级并启用本组件，直至目标流程落定后驱动 `in` 段散尽。
 */
@ccclass('TerritoryBattleCoverOverlay')
export class TerritoryBattleCoverOverlay extends Component {
    private cover: TerritoryBattleCover | null = null;
    private armedAt = -1;
    private settledAt = -1;
    private releaseElapsed = -1;
    private elapsed = 0;
    private stopSwitchWatch: (() => void) | null = null;
    private anchor: Node | null = null;

    static create(
        host: Node,
        cover: TerritoryBattleCover,
    ): TerritoryBattleCoverOverlay | null {
        const layer = cover?.layerNode;
        if (!host?.isValid || !cover?.built || !layer?.isValid) return null;
        const overlay = layer.getComponent(TerritoryBattleCoverOverlay);
        if (!overlay) return null;
        const hostParent = host.parent;
        const isSibling = !!hostParent?.isValid;
        const parent = isSibling ? hostParent : host;
        layer.layer = parent.layer;
        layer.setParent(parent, true);
        layer.setPosition(Vec3.ZERO);
        if (isSibling) {
            layer.setSiblingIndex(Math.min(parent.children.length - 1, host.getSiblingIndex() + 1));
        } else {
            layer.setSiblingIndex(Math.max(0, parent.children.length - 1));
        }
        overlay.anchor = isSibling ? host : null;
        overlay.cover = cover;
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
        if (this.node?.isValid) this.node.destroy();
    }

    private cleanup(): void {
        this.stopSwitchWatch?.();
        this.stopSwitchWatch = null;
        const cover = this.cover;
        this.cover = null;
        cover?.dispose();
    }

    private keepOnTop(): void {
        const node = this.node;
        const anchor = this.anchor;
        const parent = node?.parent;
        if (!node?.isValid || !parent?.isValid) return;
        if (anchor?.isValid && anchor.parent === parent) {
            const target = Math.min(parent.children.length - 1, anchor.getSiblingIndex() + 1);
            if (node.getSiblingIndex() !== target) node.setSiblingIndex(target);
            return;
        }
        const last = parent.children.length - 1;
        if (node.getSiblingIndex() !== last) node.setSiblingIndex(last);
    }
}
