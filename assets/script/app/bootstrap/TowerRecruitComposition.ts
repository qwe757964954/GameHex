import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { PopupManager } from '../../framework/ui/PopupManager';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from '../tower/TowerEvents';
import { TowerPage } from '../tower/TowerPage';
import { TowerRecruitController } from '../tower/TowerRecruitController';
import {
    TowerRecruitEvent, TowerRecruitOutput, type ITowerRecruitOpenData, type TowerRecruitOutputEvent,
} from '../tower/TowerRecruitEvents';
import { TowerRecruitPage } from '../tower/TowerRecruitPage';
import { TowerRecruitPopup, type ITowerRecruitPopupData } from '../tower/TowerRecruitPopup';

class TowerRecruitComposition extends PopupSession<TowerRecruitPage, TowerRecruitController, TowerRecruitOutputEvent> {
    private disposed = false;
    private openingPopup = false;
    private pendingPopupData: ITowerRecruitPopupData | null = null;

    constructor(context: IControllerContext, view: TowerRecruitPage) {
        super(context, view, TowerRecruitEvent.Output);
    }

    protected createController(userData: unknown): TowerRecruitController {
        const data = userData as Partial<ITowerRecruitOpenData> | undefined;
        return new TowerRecruitController(this.context, this.view, data?.towerId ?? 0);
    }

    protected handleOutput(output: TowerRecruitOutputEvent): void {
        switch (output.kind) {
            case TowerRecruitOutput.Render:
                this.view.render(output.state, output.pending, output.recruit, output.art);
                this.syncPopup(output);
                break;
            case TowerRecruitOutput.OpenTower:
                this.openTower(output.towerId);
                break;
            case TowerRecruitOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }

    protected onDispose(): void {
        this.disposed = true;
        this.pendingPopupData = null;
        PopupManager.inst.get(TowerRecruitPopup)?.closeSilently();
    }

    private openTower(towerId: number): void {
        if (PopupManager.inst.get(TowerPage)) {
            const intent: TowerIntentEvent = { kind: TowerIntent.FocusTower, towerId };
            EventMgr.instance.emit(TowerEvent.Intent, intent);
        } else {
            void PopupManager.inst.openAsync(TowerPage, { userData: { towerId } });
        }
        this.view.closeByButton();
    }

    private syncPopup(output: Extract<TowerRecruitOutputEvent, { kind: TowerRecruitOutput.Render }>): void {
        const dialog = output.recruit?.dialog ?? null;
        if (!dialog || !output.state || !output.art) {
            this.pendingPopupData = null;
            PopupManager.inst.get(TowerRecruitPopup)?.closeSilently();
            return;
        }
        const data: ITowerRecruitPopupData = {
            dialog,
            selectedFrame: output.state.selected.frame,
            art: output.art,
            frames: this.view.towerFrames,
        };
        this.pendingPopupData = data;
        const existing = PopupManager.inst.get(TowerRecruitPopup);
        if (existing) {
            existing.renderData(data);
            return;
        }
        if (this.openingPopup) return;
        this.openingPopup = true;
        void this.openPopup(data);
    }

    private async openPopup(initial: ITowerRecruitPopupData): Promise<void> {
        try {
            const popup = await PopupManager.inst.openAsync(TowerRecruitPopup, {
                userData: initial,
                closeOnBlank: true,
            });
            if (this.disposed || !this.view.isValid) {
                popup?.closeSilently();
                return;
            }
            if (!this.pendingPopupData) {
                popup?.closeSilently();
                return;
            }
            if (popup && this.pendingPopupData !== initial) {
                popup.renderData(this.pendingPopupData);
            }
        } finally {
            this.openingPopup = false;
        }
    }
}

export function createTowerRecruitComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof TowerRecruitPage ? new TowerRecruitComposition(context, view) : null;
}