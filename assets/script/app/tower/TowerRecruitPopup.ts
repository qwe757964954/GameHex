import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import type { PopupCloseReason } from '../../framework/ui/PopupDef';
import {
    TowerRecruitEvent, TowerRecruitIntent, type RecruitArt, type TowerRecruitIntentEvent,
} from './TowerRecruitEvents';
import { RecruitAction, RecruitItemTone, type RecruitDialog } from './TowerRecruitModel';
import { TOWER_MODAL_TONES, TOWER_RECRUIT_COLORS } from './TowerTheme';

const { ccclass, property } = _decorator;

export interface ITowerRecruitPopupData {
    readonly dialog: RecruitDialog;
    readonly selectedFrame: string;
    readonly art: RecruitArt;
    readonly frames: readonly SpriteFrame[];
}

/** 招募弹窗（普通池概率 / 招募结算 / 招募说明 / 补给提示），继承 PopupBase 支持弹出动画与点击空白关闭。 */
@ccclass('TowerRecruitPopup')
export class TowerRecruitPopup extends PopupBase {
    static prefabPath = 'ui/Tower/TowerRecruitPopup';

    @property(Node) panel: Node = null!;
    @property(Label) heading: Label = null!;
    @property(Label) body: Label = null!;
    @property(Sprite) prize: Sprite = null!;
    @property(Button) dismiss: Button = null!;
    @property(Button) confirm: Button = null!;
    @property(Label) confirmText: Label = null!;
    @property(Button) done: Button = null!;
    @property(Node) rewards: Node = null!;
    @property(Label) summary: Label = null!;
    @property([Node]) slots: Node[] = [];
    @property([Sprite]) icons: Sprite[] = [];
    @property([Label]) captions: Label[] = [];
    @property([Sprite]) slotBgs: Sprite[] = [];
    @property([Sprite]) slotPuzzles: Sprite[] = [];
    @property(Sprite) modalRibbon: Sprite = null!;
    @property(SpriteFrame) ribbonGoldFrame: SpriteFrame = null!;
    @property(SpriteFrame) ribbonRedFrame: SpriteFrame = null!;
    @property(Node) modalStageBg: Node = null!;
    @property(Node) modalRatesBox: Node = null!;
    @property(Label) modalFootnote: Label = null!;
    @property([Node]) rateRows: Node[] = [];
    @property([Sprite]) rateRowBgs: Sprite[] = [];
    @property([Sprite]) rateRowPuzzles: Sprite[] = [];
    @property([Sprite]) rateRowIcons: Sprite[] = [];
    @property([Label]) rateRowNames: Label[] = [];
    @property([Label]) rateRowPcts: Label[] = [];
    @property(Node) modalDeltaRow: Node = null!;
    @property(Label) modalBeforeLabel: Label = null!;
    @property(Label) modalAfterLabel: Label = null!;
    @property(Node) modalProgRow: Node = null!;
    @property(Sprite) modalProgFill: Sprite = null!;
    @property(Label) modalProgLabel: Label = null!;
    @property(Node) modalReadyBadge: Node = null!;
    @property(Label) modalReadyLabel: Label = null!;
    @property(SpriteFrame) beer: SpriteFrame = null!;

    private confirmAction = RecruitAction.Dismiss;
    private actionSettled = false;

    protected onInit(): void {
        this.contentNodes = [this.panel];
        this.dismiss.node.on(Button.EventType.CLICK, this.onDismiss, this);
        this.done.node.on(Button.EventType.CLICK, this.onDismiss, this);
        this.confirm.node.on(Button.EventType.CLICK, this.onConfirm, this);
    }

    protected onOpen(userData?: ITowerRecruitPopupData): void {
        this.actionSettled = false;
        if (userData) this.renderData(userData);
    }

    protected onClose(_reason: PopupCloseReason): void {
        if (this.actionSettled) return;
        this.actionSettled = true;
        this.emitAction(RecruitAction.Dismiss);
    }

    closeSilently(): void {
        this.actionSettled = true;
        this.close();
    }

    renderData(data: ITowerRecruitPopupData): void {
        const { dialog, selectedFrame, art, frames } = data;
        this.actionSettled = false;
        this.heading.string = dialog.title;
        this.body.string = dialog.body;
        this.modalRibbon.spriteFrame = dialog.celebratory ? this.ribbonRedFrame : this.ribbonGoldFrame;
        this.modalStageBg.active = !!dialog.celebratory;

        const towerFrame = dialog.tower
            ? frames.find(frame => frame.name === dialog.tower.frame) ?? null
            : frames.find(frame => frame.name === selectedFrame) ?? null;
        this.prize.spriteFrame = dialog.supply ? this.beer : towerFrame;

        const hasRates = !!(dialog.rateItems && dialog.rateItems.length > 0);
        const hasLoot = !!(dialog.loot && dialog.loot.length > 0);
        this.modalRatesBox.active = hasRates;
        this.modalFootnote.node.active = hasRates;
        this.modalFootnote.string = dialog.rateFootnote ?? '';
        this.rewards.active = hasLoot;
        this.body.node.active = !hasRates && !hasLoot;

        if (hasRates && dialog.rateItems) {
            for (let i = 0; i < this.rateRows.length; i++) {
                const item = dialog.rateItems[i];
                this.rateRows[i].active = !!item;
                if (!item) continue;
                const palette = TOWER_MODAL_TONES[item.tone];
                this.rateRowBgs[i].color = palette.row;
                this.rateRowPuzzles[i].node.active = item.isPiece;
                this.rateRowPuzzles[i].color = palette.puzzle;
                this.rateRowIcons[i].spriteFrame = this.resolveRewardFrame(item.frame, art, frames);
                this.rateRowNames[i].string = item.name;
                this.rateRowPcts[i].string = item.percent;
            }
        }

        if (hasLoot && dialog.loot) {
            const hasDelta = dialog.summaryBefore !== undefined && dialog.summaryAfter !== undefined
                && dialog.summaryAfter > dialog.summaryBefore;
            this.summary.string = hasDelta ? (dialog.summaryName ?? '') : (dialog.summary ?? '');
            this.modalDeltaRow.active = hasDelta;
            if (hasDelta) {
                this.modalBeforeLabel.string = String(dialog.summaryBefore);
                this.modalAfterLabel.string = String(dialog.summaryAfter);
            }
            const goal = dialog.summaryGoal;
            const after = dialog.summaryAfter ?? 0;
            this.modalProgRow.active = goal !== undefined;
            if (goal !== undefined) {
                const ratio = goal > 0 ? Math.min(1, after / goal) : 1;
                if (this.modalProgFill.fillRange !== ratio) {
                    this.modalProgFill.fillRange = ratio;
                }
                this.modalProgFill.color = after >= goal
                    ? TOWER_RECRUIT_COLORS.progressReady
                    : TOWER_RECRUIT_COLORS.progressDefault;
                this.modalProgLabel.string = `${after} / ${goal}`;
                this.modalReadyBadge.active = !!dialog.summaryReadyText;
                this.modalReadyLabel.string = dialog.summaryReadyText ?? '';
            }
            for (let i = 0; i < this.slots.length; i++) {
                const reward = dialog.loot[i];
                this.slots[i].active = !!reward;
                if (!reward) continue;
                const palette = TOWER_MODAL_TONES[reward.tone ?? RecruitItemTone.Gray];
                this.slotBgs[i].color = palette.card;
                this.slotPuzzles[i].node.active = !!reward.isPiece;
                this.slotPuzzles[i].color = palette.puzzle;
                this.icons[i].spriteFrame = this.resolveRewardFrame(reward.frame, art, frames);
                this.captions[i].string = reward.caption;
            }
        }

        this.confirmAction = dialog.action ?? RecruitAction.Dismiss;
        this.done.node.active = !dialog.action;
        this.dismiss.node.active = !!dialog.action;
        this.confirm.node.active = !!dialog.action;
        this.confirmText.string = dialog.confirm ?? '';
    }

    private resolveRewardFrame(
        name: string, art: RecruitArt, frames: readonly SpriteFrame[],
    ): SpriteFrame | null {
        if (name === 'gold') return art.gold;
        if (name === 'blueprint') return art.blueprint;
        return frames.find(frame => frame.name === name) ?? null;
    }

    private emitAction(action: RecruitAction): void {
        const event: TowerRecruitIntentEvent = { kind: TowerRecruitIntent.Action, action };
        EventMgr.instance.emit(TowerRecruitEvent.Intent, event);
    }

    private onDismiss(): void {
        this.closeByButton();
    }

    private onConfirm(): void {
        this.actionSettled = true;
        this.emitAction(this.confirmAction);
        this.closeByButton();
    }
}
