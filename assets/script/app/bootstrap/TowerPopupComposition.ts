import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { PopupManager } from '../../framework/ui/PopupManager';
import { TowerController } from '../tower/TowerController';
import { TowerEvent, TowerOutput, type TowerOutputEvent } from '../tower/TowerEvents';
import { TowerPage } from '../tower/TowerPage';
import { TowerRecruitPopup, type ITowerRecruitPopupData } from '../tower/TowerRecruitPopup';

class TowerPopupComposition extends PopupSession<TowerPage, TowerController, TowerOutputEvent> {
    private disposed = false;
    private openingRecruitPopup = false;
    private pendingPopupData: ITowerRecruitPopupData | null = null;

    constructor(context: IControllerContext, view: TowerPage) {
        super(context, view, TowerEvent.Output);
    }

    protected createController(): TowerController {
        return new TowerController(this.context, this.view);
    }

    protected handleOutput(output: TowerOutputEvent): void {
        switch (output.kind) {
            case TowerOutput.Render:
                this.view.render(output.state, output.pending, output.recruit, output.art, output.growth);
                this.syncRecruitPopup(output);
                break;
            case TowerOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }

    protected onDispose(): void {
        this.disposed = true;
        this.pendingPopupData = null;
        PopupManager.inst.get(TowerRecruitPopup)?.closeSilently();
    }

    private syncRecruitPopup(output: Extract<TowerOutputEvent, { kind: TowerOutput.Render }>): void {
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
        if (this.openingRecruitPopup) return;
        this.openingRecruitPopup = true;
        void this.openRecruitPopup(data);
    }

    private async openRecruitPopup(initial: ITowerRecruitPopupData): Promise<void> {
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
            this.openingRecruitPopup = false;
        }
    }
}

export function createTowerPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof TowerPage ? new TowerPopupComposition(context, view) : null;
}
