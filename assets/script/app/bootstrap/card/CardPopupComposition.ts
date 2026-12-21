import type { IControllerContext } from '../../../framework/controller/ControllerBase';
import { PopupSession, type IPopupComposition } from '../../../framework/ui/PopupCompositionHost';
import type { PopupBase } from '../../../framework/ui/PopupBase';
import { CardSkillPhase, CardUpgradePhase } from '../../card/CardPresentations';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { CardUpgradeModel } from '../../card/CardUpgradeModel';
import { CardUpgradeController } from '../../card/CardUpgradeController';
import {
    CardPopupEvent,
    CardSkillOutput,
    CardUpgradeOutput,
    LineupBoardOutput,
    type CardSkillOutputEvent,
    type CardUpgradeOutputEvent,
    type LineupBoardOutputEvent,
} from '../../card/CardPopupEvents';
import { CardUpgradedPage } from '../../card/CardUpgradedPage';
import { CardUnlockedPage } from '../../card/CardUnlockedPage';
import { loadCardUpgradedArt } from '../../card/CardUpgradedLoader';
import { LineupBoardPage } from '../../card/LineupBoardPage';
import { LineupBoardModel } from '../../card/LineupBoardModel';
import { LineupBoardController } from '../../card/LineupBoardController';
import { LineupQualityBonusPage } from '../../card/LineupQualityBonusPage';
import { cardRepository } from '../../card/CardRepository';
import type { ICardUpgradeOpenData, ICardSkillOpenData } from '../../card/CardPresentations';
import { CardSkillPage } from '../../card/CardSkillPage';
import { CardSkillController } from '../../card/CardSkillController';
import { COMMON_TEXTS } from '../../common/CommonTexts';
import { LoadingPopup } from '../../common/LoadingPopup';
import { Toast } from '../../common/Toast';
import { reportGuideComplete } from '../../guide/application/GuideEvents';

class CardUpgradeSession extends PopupSession<CardUpgradePage, CardUpgradeController, CardUpgradeOutputEvent> {
    private selectedCardId = '';
    private showingUpgradeLoading = false;

    constructor(context: IControllerContext, view: CardUpgradePage) {
        super(context, view, CardPopupEvent.UpgradeOutput);
    }

    protected createController(userData: unknown): CardUpgradeController {
        return new CardUpgradeController(this.context, {
            model: new CardUpgradeModel(userData as ICardUpgradeOpenData),
            repository: cardRepository,
            loadUpgradedArt: loadCardUpgradedArt.bind(null, this.context.assets),
        });
    }

    protected handleOutput(output: CardUpgradeOutputEvent): void {
        switch (output.kind) {
            case CardUpgradeOutput.Render: {
                const { state } = output;
                this.view.render(state);
                // 合并打开请求时，仅对实际渲染且就绪的卡牌上报选卡。
                if (state.phase === CardUpgradePhase.Ready && state.cardId !== this.selectedCardId) {
                    this.selectedCardId = state.cardId;
                    reportGuideComplete('cardSelected', state.cardId);
                }
                break;
            }
            case CardUpgradeOutput.Loading:
                if (output.level === null) {
                    this.hideUpgradeLoading();
                } else if (!this.showingUpgradeLoading) {
                    this.showingUpgradeLoading = true;
                    LoadingPopup.show(output.level === 0 ? COMMON_TEXTS.upgradeUnlocking : COMMON_TEXTS.upgradeSending);
                }
                break;
            case CardUpgradeOutput.Failed:
                reportCardPopupFailure(output.error);
                break;
            case CardUpgradeOutput.OpenSkills:
                void CardSkillPage.open({ userData: output.data }).catch(reportCardPopupFailure);
                break;
            case CardUpgradeOutput.HoldSkillUnlock:
                // 成功弹窗要盖上来：详情页先把解锁演出押后，等弹窗关掉、页面重新露出再播。
                this.view.holdSkillUnlock();
                break;
            case CardUpgradeOutput.OpenUpgraded:
                void CardUpgradedPage.open({ userData: output.data }).catch(reportCardPopupFailure);
                break;
            case CardUpgradeOutput.OpenUnlocked:
                // 0 → 1 解锁：独立展示页（背景 + 立绘 + 名字 + 点击关闭），不是升级弹窗。
                void CardUnlockedPage.open({ userData: output.data }).catch(reportCardPopupFailure);
                break;
        }
    }

    protected onDispose(): void {
        this.selectedCardId = '';
        this.hideUpgradeLoading();
    }

    private hideUpgradeLoading(): void {
        if (!this.showingUpgradeLoading) {
            return;
        }
        this.showingUpgradeLoading = false;
        LoadingPopup.hide();
    }
}

class LineupBoardSession extends PopupSession<LineupBoardPage, LineupBoardController, LineupBoardOutputEvent> {
    constructor(context: IControllerContext, view: LineupBoardPage) {
        super(context, view, CardPopupEvent.BoardOutput);
    }

    protected createController(): LineupBoardController {
        return new LineupBoardController(this.context, {
            model: new LineupBoardModel(this.view.presetBar.children.length, this.view.defaultPreset),
            repository: cardRepository,
            autoLoadDecks: this.view.autoLoadDecks,
            closeAfterSave: this.view.closeAfterSave,
        });
    }

    protected handleOutput(output: LineupBoardOutputEvent): void {
        switch (output.kind) {
            case LineupBoardOutput.Render:
                void Promise.resolve(this.view.render(output.state)).catch(reportCardPopupFailure);
                break;
            case LineupBoardOutput.Tip:
                Toast.show(output.text);
                break;
            case LineupBoardOutput.Close:
                this.view.close();
                break;
            case LineupBoardOutput.OpenQualityBonus:
                void LineupQualityBonusPage.open({ userData: output.view }).catch(reportCardPopupFailure);
                break;
            case LineupBoardOutput.Failed:
                reportCardPopupFailure(output.error);
                break;
        }
    }
}

class CardSkillSession extends PopupSession<CardSkillPage, CardSkillController, CardSkillOutputEvent> {
    constructor(context: IControllerContext, view: CardSkillPage) {
        super(context, view, CardPopupEvent.SkillOutput);
    }

    protected createController(userData: unknown): CardSkillController {
        return this.createSkillController(this.view, userData as ICardSkillOpenData);
    }

    private createSkillController(view: CardSkillPage, data: ICardSkillOpenData): CardSkillController {
        return new CardSkillController(this.context, {
            data,
            repository: cardRepository,
        });
    }

    protected handleOutput(output: CardSkillOutputEvent): void {
        switch (output.kind) {
            case CardSkillOutput.Render:
                this.view.render(output.state);
                break;
            case CardSkillOutput.Notify:
                Toast.show(output.status === CardSkillPhase.Offline ? COMMON_TEXTS.skillUpgradeOffline : COMMON_TEXTS.skillUpgradeFailed);
                break;
            case CardSkillOutput.Close:
                this.view.close();
                break;
            case CardSkillOutput.Failed:
                reportCardPopupFailure(output.error);
                break;
        }
    }
}

export function createCardPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    if (view instanceof CardUpgradePage) {
        return new CardUpgradeSession(context, view);
    }
    if (view instanceof LineupBoardPage) {
        return new LineupBoardSession(context, view);
    }
    if (view instanceof CardSkillPage) {
        return new CardSkillSession(context, view);
    }
    return null;
}

function reportCardPopupFailure(error: unknown): void {
    console.error('[CardPopupComposition] 卡牌会话失败', error);
}
