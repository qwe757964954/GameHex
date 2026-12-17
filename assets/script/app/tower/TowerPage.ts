import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { ResBar } from '../common/ResBar';
import { TowerActionBar } from './TowerActionBar';
import { TowerCard } from './TowerCard';
import { TowerEvent, TowerIntent, type RecruitArt, type TowerIntentEvent } from './TowerEvents';
import { TowerFormationCard } from './TowerFormationCard';
import { TowerGrowthPopup } from './TowerGrowthPopup';
import {
    canPerformTowerAction, formatTowerBadgeText, TowerAction, towerQualityFrameIndex,
    type TowerCardState, type TowerGrowthView, type TowerViewState,
} from './TowerModel';
import { TowerSlot } from './TowerSlot';
import { TowerRecruitPanel } from './TowerRecruitPanel';
import { RECRUIT_BEER_ID, RecruitAction, type RecruitViewState } from './TowerRecruitModel';

const { ccclass, property } = _decorator;
const WHITE = COMMON_THEME_COLORS.white;
const LOCKED = COMMON_THEME_COLORS.tabDisabledTint;
const TOWER_BLUEPRINT_ID = 10902;

@ccclass('TowerPage')
export class TowerPage extends PopupBase {
    static prefabPath = 'ui/Tower/TowerPage';

    @property(Node) content: Node = null!;
    @property(Node) main: Node = null!;
    @property(Node) formation: Node = null!;
    @property(Button) back: Button = null!;
    @property(Button) retry: Button = null!;
    @property(Label) status: Label = null!;
    @property(Label) title: Label = null!;
    @property(Label) tagLabel: Label = null!;
    @property(Node) topResBarNode: Node = null!;
    private topResBar: ResBar = null!;
    @property(Button) beerCell: Button = null!;
    @property(Sprite) preview: Sprite = null!;
    @property(Sprite) rewardFrame: Sprite = null!;
    @property(Sprite) rewardIcon: Sprite = null!;
    @property(Label) rewardLabel: Label = null!;
    @property([SpriteFrame]) rewardFrames: SpriteFrame[] = [];
    @property(Button) infoButton: Button = null!;
    @property(Node) infoModal: Node = null!;
    @property(Sprite) infoIcon: Sprite = null!;
    @property(Label) infoName: Label = null!;
    @property(Label) infoTag: Label = null!;
    @property(Label) infoDesc: Label = null!;
    @property(Button) infoShade: Button = null!;
    @property(VirtualScrollView) formationCardList: VirtualScrollView = null!;
    @property(Button) formationSaveButton: Button = null!;
    @property(TowerActionBar) actionBar: TowerActionBar = null!;
    @property([TowerCard]) cardViews: TowerCard[] = [];
    @property([TowerSlot]) slotViews: TowerSlot[] = [];
    @property([SpriteFrame]) towerFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) qualityFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) formationQualityFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) pieceFrames: SpriteFrame[] = [];
    @property(Button) towerTab: Button = null!;
    @property(Button) lineupTab: Button = null!;
    @property([Sprite]) tabSprites: Sprite[] = [];
    @property([SpriteFrame]) tabFrames: SpriteFrame[] = [];
    @property([Sprite]) tabIconSprites: Sprite[] = [];
    @property([SpriteFrame]) tabIconFrames: SpriteFrame[] = [];
    @property(Button) recruitButton: Button = null!;
    @property(Button) rewardButton: Button = null!;
    @property(TowerRecruitPanel) recruitPanel: TowerRecruitPanel = null!;
    @property(TowerGrowthPopup) growthPopup: TowerGrowthPopup = null!;

    private formationTab = false;
    private state: TowerViewState | null = null;
    private pending = false;
    private recruit: RecruitViewState | null = null;
    private art: RecruitArt | null = null;
    private growthView: TowerGrowthView | null = null;

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.towerTab.node.on(Button.EventType.CLICK, this.onTowerTab, this);
        this.lineupTab.node.on(Button.EventType.CLICK, this.onLineupTab, this);
        this.recruitButton.node.on(Button.EventType.CLICK, this.onRecruit, this);
        this.topResBar = this.topResBarNode.getComponent(ResBar);
        this.beerCell.node.on(Button.EventType.CLICK, this.onBeerCell, this);
        this.rewardButton.node.on(Button.EventType.CLICK, this.onInfo, this);
        this.infoButton.node.on(Button.EventType.CLICK, this.onInfo, this);
        this.formationSaveButton.node.on(Button.EventType.CLICK, this.onFormationSave, this);
        this.infoShade.node.on(Button.EventType.CLICK, this.onInfoClose, this);
        this.formationCardList.renderItemFn = this.renderFormationCard;
        this.formationCardList.onItemClickFn = this.onFormationCardClick;
        this.render(null, true);
    }

    render(state: TowerViewState | null, pending: boolean, recruit: RecruitViewState | null = null,
        art: RecruitArt | null = null, growth: TowerGrowthView | null = null): void {
        this.state = state;
        this.pending = pending;
        this.recruit = recruit;
        this.art = art;
        this.growthView = growth;
        const showing = !!(recruit && state && art);
        this.content.active = !showing;
        this.recruitPanel.node.active = showing;
        this.topResBarNode.active = !!state;
        const selected = state?.selected;
        this.growthPopup.render(showing ? null : growth, pending,
            selected ? this.towerFrame(selected.frame) : null, selected ? this.pieceFrame(selected.pieceId) : null);
        if (growth) this.infoModal.active = false;
        const navigable = !!state && !pending && !recruit?.dialog;
        const activeTab = showing ? 2 : this.formationTab ? 1 : 0;
        this.back.interactable = !recruit?.dialog;
        this.towerTab.interactable = navigable && activeTab !== 0;
        this.lineupTab.interactable = navigable && activeTab !== 1;
        this.recruitButton.interactable = navigable && !showing;
        this.rewardButton.interactable = navigable && !showing;
        this.beerCell.interactable = navigable;
        for (let i = 0; i < this.tabSprites.length; i++) {
            const offset = i === activeTab ? 0 : 1;
            this.tabSprites[i].spriteFrame = this.tabFrames[offset];
            this.tabIconSprites[i].spriteFrame = this.tabIconFrames[2 * i + offset];
        }
        if (state) {
            this.topResBar.renderEntries([
                { key: 'gold', amount: state.gold, iconArt: '图标_铜币', showPlus: true },
                { key: String(RECRUIT_BEER_ID), amount: state.items.get(String(RECRUIT_BEER_ID)) ?? 0, showPlus: true },
                { key: String(TOWER_BLUEPRINT_ID), amount: state.items.get(String(TOWER_BLUEPRINT_ID)) ?? 0, showPlus: true },
            ]);
        }
        if (recruit && state && art) {
            this.infoModal.active = false;
            this.recruitPanel.render(state, recruit, pending, art, this.towerFrames, this.qualityFrames);
            return;
        }
        this.status.node.active = !state && pending;
        this.retry.node.active = !state && !pending;
        const showingFormation = !!state && this.formationTab;
        this.main.active = !showingFormation;
        this.formation.active = showingFormation;
        if (!state) {
            this.infoModal.active = false;
            return;
        }
        const tower = state.selected;
        this.title.string = tower.level > 0 ? `${tower.name} Lv.${tower.level}` : tower.name;
        this.tagLabel.string = tower.qualityName;
        this.preview.spriteFrame = this.towerFrame(tower.frame);
        this.preview.color = tower.level ? WHITE : LOCKED;
        this.rewardFrame.spriteFrame = this.rewardFrames[towerQualityFrameIndex(tower.quality)] ?? null;
        this.rewardIcon.spriteFrame = this.towerFrame(tower.frame);
        this.rewardLabel.string = formatTowerBadgeText(tower);
        if (this.infoModal.active) this.renderInfo(tower);

        const canGrade = canPerformTowerAction(state, tower.level ? TowerAction.Grade : TowerAction.Activate);
        const ownedBlueprints = tower.upgrade ? (state.items.get(String(tower.upgrade.costItemId)) ?? 0) : 0;
        this.actionBar.render({
            showLevel: tower.level > 0,
            canLevel: !pending,
            hasLevelCost: !!tower.upgrade,
            levelBlueprintAffordable: !tower.upgrade || ownedBlueprints >= tower.upgrade.costNum,
            levelGoldAffordable: !tower.upgrade || state.gold >= tower.upgrade.costGold,
            levelBlueprintText: tower.upgrade ? `${ownedBlueprints}/${tower.upgrade.costNum}` : '',
            levelGoldText: tower.upgrade ? String(tower.upgrade.costGold) : '',
            levelMaxText: '已满级',
            canGrade: !pending,
            hasGradeCost: tower.level ? tower.gradeCost !== undefined : true,
            gradeAffordable: canGrade,
            gradeText: tower.level ? '升星' : '激活',
            gradeCost: tower.level && tower.gradeCost === undefined
                ? ''
                : `${tower.pieces}/${tower.level ? tower.gradeCost : tower.activationCost}`,
            gradeCostIcon: this.pieceFrame(tower.pieceId),
            gradeMaxText: '已满星',
            showGradeReady: canGrade,
            gradeReadyText: tower.level ? '可升星' : '可激活',
        });

        for (let i = 0; i < this.cardViews.length; i += 1) {
            const card = state.cards[i];
            const view = this.cardViews[i];
            view.node.active = !!card;
            if (!card) continue;
            view.render(card, i, card.id === tower.id, pending, this.towerFrame(card.frame),
                this.qualityFrames[towerQualityFrameIndex(card.quality)] ?? this.qualityFrames[i] ?? null);
        }

        this.formationSaveButton.interactable = !pending;
        this.formationCardList.refreshList(state.cards.length);
        for (let i = 0; i < this.slotViews.length; i += 1) {
            const occupant = state.formationSlots[i];
            this.slotViews[i].render(occupant, i, pending, occupant ? this.towerFrame(occupant.frame) : null);
        }
    }

    private readonly renderFormationCard = (node: Node, index: number): void => {
        const state = this.state;
        const card = state?.cards[index];
        if (!card) return;
        const view = node.getComponent(TowerFormationCard);
        if (!view) return;
        const deployed = state.formationSlots.some(slot => slot?.id === card.id);
        const qIdx = towerQualityFrameIndex(card.quality);
        view.render(card, index, deployed, this.pending, this.towerFrame(card.frame),
            this.formationQualityFrames[qIdx] ?? this.formationQualityFrames[0] ?? null);
    };

    private readonly onFormationCardClick = (_node: Node, index: number): void => {
        this.emit({ kind: TowerIntent.FormationCard, index });
    };

    private towerFrame(name: string): SpriteFrame | null {
        return this.towerFrames.find(frame => frame.name === name) ?? null;
    }

    private pieceFrame(pieceId: number): SpriteFrame | null {
        return this.pieceFrames.find(frame => frame.name === `tower_${pieceId}`) ?? null;
    }

    private renderInfo(tower: TowerCardState): void {
        this.infoName.string = tower.name;
        this.infoTag.string = tower.skill;
        this.infoDesc.string = tower.skillDesc || tower.effect;
        this.infoIcon.spriteFrame = this.towerFrame(tower.frame);
    }

    private onRetry(): void {
        this.emit({ kind: TowerIntent.Retry });
    }

    private onTowerTab(): void {
        this.showGrowth(false);
    }

    private onLineupTab(): void {
        this.showGrowth(true);
    }

    private showGrowth(formation: boolean): void {
        const leavingFormation = this.formationTab && !formation;
        this.formationTab = formation;
        if (leavingFormation) this.emit({ kind: TowerIntent.DiscardFormation });
        if (this.recruit) {
            this.emit({ kind: TowerIntent.Recruit, action: RecruitAction.Back });
            return;
        }
        this.render(this.state, this.pending, this.recruit, this.art, this.growthView);
    }

    private onInfo(): void {
        if (!this.state) return;
        this.infoModal.active = true;
        this.renderInfo(this.state.selected);
    }

    private onInfoClose(): void {
        this.infoModal.active = false;
    }

    private onFormationSave(): void {
        this.emit({ kind: TowerIntent.SaveFormation });
    }

    private onBeerCell(): void {
        if (this.recruit) {
            this.emit({ kind: TowerIntent.Recruit, action: RecruitAction.Supply });
            return;
        }
        this.onRecruit();
    }

    private onRecruit(): void {
        if (this.formationTab) this.emit({ kind: TowerIntent.DiscardFormation });
        this.formationTab = false;
        this.emit({ kind: TowerIntent.Recruit, action: RecruitAction.Open });
    }

    private emit(intent: TowerIntentEvent): void {
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
