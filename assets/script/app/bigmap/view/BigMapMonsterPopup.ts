import { _decorator, Button, Color, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { BigMapIntent, BigMapUiEvent, type BigMapIntentEvent } from '../application/BigMapEvents';
import type { IBigMapInfoPopupAction } from './BigMapInfoPopup';
import { BIGMAP_BUTTON_COLORS } from './BigMapTheme';
import { CardUnitPreview } from '../../card/CardUnitPreview';
import { loadBigMapMonsterModel, loadBigMapRewardArt } from '../application/BigMapArtLoader';

const { ccclass, property } = _decorator;

const DROP_SLOT_COUNT = 5;
const DROP_SLOT_PITCH = 104;
const STAMINA_SHORT_COLOR = new Color(190, 49, 32, 255);

export interface IBigMapMonsterDropView {
    readonly count: string;
    readonly resId: number;
}

export interface IBigMapMonsterPopupContent {
    readonly eventScope?: string;
    readonly title: string;
    readonly name: string;
    readonly coordText: string;
    readonly portrait: SpriteFrame | null;
    readonly modelPath: string;
    readonly fogHint: string;
    readonly firstKillDrops: readonly IBigMapMonsterDropView[];
    readonly normalDrops: readonly IBigMapMonsterDropView[];
    readonly staminaText: string;
    readonly staminaShort: boolean;
    readonly powerText: string;
    readonly action: IBigMapInfoPopupAction;
}

@ccclass('BigMapMonsterPopup')
export class BigMapMonsterPopup extends PopupBase {
    static prefabPath = 'ui/BigMapMonsterPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Button) private closeButton: Button = null!;
    @property(Node) private portraitCard: Node = null!;
    @property(Sprite) private portraitSprite: Sprite = null!;
    @property(Label) private nameLabel: Label = null!;
    @property(Node) private coordTag: Node = null!;
    @property(Label) private coordLabel: Label = null!;
    @property(Label) private fogHintLabel: Label = null!;
    @property(Label) private firstKillTitleLabel: Label = null!;
    @property({ type: [Node] }) private firstKillSlots: Node[] = [];
    @property({ type: [Sprite] }) private firstKillIcons: Sprite[] = [];
    @property({ type: [Label] }) private firstKillCountLabels: Label[] = [];
    @property(Label) private normalTitleLabel: Label = null!;
    @property({ type: [Node] }) private normalSlots: Node[] = [];
    @property({ type: [Sprite] }) private normalIcons: Sprite[] = [];
    @property({ type: [Label] }) private normalCountLabels: Label[] = [];
    @property(Label) private staminaLabel: Label = null!;
    @property(Label) private powerLabel: Label = null!;
    @property(Button) private rallyButton: Button = null!;
    @property(Label) private rallyLabel: Label = null!;

    private eventScope = '';
    private action: IBigMapInfoPopupAction = { text: '', enabled: false };
    private staminaBaseColor: Color = null!;
    private rallyBaseColor: Color = null!;
    private preview: CardUnitPreview | null = null;
    private modelPath = '';
    private readonly shownRewards = new Map<Node, number>();

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.rallyButton.node.on(Button.EventType.CLICK, this.onRallyButton, this);
        this.staminaBaseColor = this.staminaLabel.color.clone();
        this.rallyBaseColor = this.rallyLabel.color.clone();
        this.preview = new CardUnitPreview(this.portraitSprite, 220);
    }

    protected onOpen(content?: IBigMapMonsterPopupContent): void {
        if (content?.eventScope) this.eventScope = content.eventScope;
        this.render(content ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        this.preview?.clear();
        this.modelPath = '';
        this.shownRewards.clear();
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }

    setEventScope(scope: string): void { this.eventScope = scope; }

    render(content: IBigMapMonsterPopupContent | null): void {
        if (!content) return;
        this.action = content.action;
        this.titleLabel.string = content.title;
        this.nameLabel.string = content.name;
        this.coordLabel.string = content.coordText;
        this.coordTag.active = content.coordText !== '';
        this.fogHintLabel.string = content.fogHint;
        this.portraitSprite.spriteFrame = content.portrait;
        if (this.modelPath !== content.modelPath) {
            this.modelPath = content.modelPath;
            this.preview?.clear();
            this.portraitSprite.enabled = true;
            this.portraitSprite.node.active = content.portrait !== null || !!content.modelPath;
            if (content.modelPath) void this.loadMonster(content.modelPath);
        }
        this.renderDrops(this.firstKillSlots, this.firstKillIcons, this.firstKillCountLabels, content.firstKillDrops);
        this.renderDrops(this.normalSlots, this.normalIcons, this.normalCountLabels, content.normalDrops);
        this.staminaLabel.string = content.staminaText;
        this.staminaLabel.color = content.staminaShort ? STAMINA_SHORT_COLOR : this.staminaBaseColor;
        this.powerLabel.string = content.powerText;
        this.rallyLabel.string = content.action.text;
        this.rallyButton.interactable = content.action.enabled;
        this.rallyLabel.color = content.action.enabled ? this.rallyBaseColor : BIGMAP_BUTTON_COLORS.disabledText;
    }

    private renderDrops(slots: Node[], icons: Sprite[], labels: Label[], drops: readonly IBigMapMonsterDropView[]): void {
        const count = Math.min(drops.length, DROP_SLOT_COUNT);
        for (let index = 0; index < DROP_SLOT_COUNT; index += 1) {
            const drop = drops[index];
            const slot = slots[index];
            slot.active = !!drop;
            if (!drop) {
                this.shownRewards.delete(slot);
                icons[index].node.active = false;
                labels[index].string = '';
                continue;
            }
            slot.setPosition((index - (count - 1) / 2) * DROP_SLOT_PITCH, slot.position.y, 0);
            labels[index].string = drop.count;
            if (this.shownRewards.get(slot) !== drop.resId) {
                this.shownRewards.set(slot, drop.resId);
                icons[index].node.active = false;
                void this.loadReward(slot, icons[index], drop.resId);
            }
        }
    }

    private async loadMonster(path: string): Promise<void> {
        const scope = this.resourceScope;
        try {
            const prefab = await loadBigMapMonsterModel(this.assets, scope, path);
            if (scope.disposed || this.modelPath !== path || !this.isValid) return;
            this.preview?.show(prefab);
        } catch (error) {
            if (!scope.disposed && this.modelPath === path) console.warn('[BigMapMonsterPopup] 怪物模型加载失败', error);
        }
    }

    private async loadReward(slot: Node, icon: Sprite, resId: number): Promise<void> {
        const scope = this.resourceScope;
        const current = () => !scope.disposed && this.isValid && this.shownRewards.get(slot) === resId;
        try {
            const { frame, icon: picture } = await loadBigMapRewardArt(this.assets, scope, resId);
            if (!current()) return;
            if (frame) slot.getComponent(Sprite).spriteFrame = frame;
            icon.spriteFrame = picture;
            icon.node.active = picture !== null;
        } catch (error) {
            if (current()) console.warn('[BigMapMonsterPopup] 奖励图标加载失败', resId, error);
        }
    }

    private onRallyButton(): void {
        if (this.action.enabled) this.sendIntent({ kind: BigMapIntent.Primary });
    }

    private sendIntent(intent: BigMapIntentEvent): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }
}
