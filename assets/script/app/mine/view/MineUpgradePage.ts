import { _decorator, Button, Color, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import type { ZCUpgradeRequirement } from '../../card/CardUpgradeCost';
import { RedDot } from '../../common/RedDot';
import { MineEvent, MineIntent, type MineIntentEvent } from '../MineEvents';
import type { MineViewState } from '../model/MineModel';

const { ccclass, property } = _decorator;

const TEXT = {
    defaultTitle: '金矿',
    placeholder: '—',
    levelSuffix: '级',
    seconds: '秒',
    loading: '金矿加载中…',
    loadFailed: '金矿数据加载失败',
    loadingButton: '加载中…',
    retry: '重试',
    upgradeConfirm: '升级',
    upgrading: '升级中…',
    upgradeMaxed: '已满级',
} as const;

@ccclass('MineUpgradePage')
export class MineUpgradePage extends PopupBase {
    static prefabPath = 'ui/card/MineUpgrade';

    @property(Label) title: Label = null!;
    @property(Label) badge: Label = null!;
    @property(Label) level: Label = null!;
    @property(Label) nextLevel: Label = null!;
    @property(Node) levelArrow: Node = null!;
    @property(Label) hp: Label = null!;
    @property(Label) nextHp: Label = null!;
    @property(Node) hpArrow: Node = null!;
    @property(Label) interval: Label = null!;
    @property(Label) gold: Label = null!;
    @property(Label) nextGold: Label = null!;
    @property(Node) goldArrow: Node = null!;
    @property(Node) materials: Node = null!;
    @property(Label) cardCost: Label = null!;
    @property(Label) coinCost: Label = null!;
    @property(Label) hint: Label = null!;
    @property(Button) upgradeButton: Button = null!;
    @property(Sprite) upgradeSprite: Sprite = null!;
    @property(Label) upgradeLabel: Label = null!;
    @property(RedDot) upgradeDot: RedDot = null!;
    @property(Button) backButton: Button = null!;
    @property(Color) enoughColor: Color = null!;
    @property(Color) lackColor: Color = null!;

    private loadFailed = false;

    protected onInit(): void {
        this.backButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.upgradeButton.node.on(Button.EventType.CLICK, this.onUpgrade, this);
        this.render(null, true);
    }

    render(state: MineViewState | null, pending: boolean): void {
        const texts = TEXT;
        this.loadFailed = !state && !pending;
        if (!state) {
            this.title.string = texts.defaultTitle;
            this.badge.string = texts.placeholder;
            this.level.string = texts.placeholder;
            this.nextLevel.string = '';
            this.levelArrow.active = false;
            this.hp.string = texts.placeholder;
            this.nextHp.string = '';
            this.hpArrow.active = false;
            this.interval.string = texts.placeholder;
            this.gold.string = texts.placeholder;
            this.nextGold.string = '';
            this.goldArrow.active = false;
            this.materials.active = false;
            this.cardCost.string = '';
            this.coinCost.string = '';
            this.hint.string = pending ? texts.loading : texts.loadFailed;
            this.upgradeButton.interactable = !pending;
            this.upgradeSprite.grayscale = pending;
            this.upgradeLabel.string = pending ? texts.loadingButton : texts.retry;
            this.upgradeDot.setRedDot(false);
            return;
        }

        const showTarget = state.configured && !state.maxed;
        const next = showTarget ? state.next : null;
        const showNextStats = !!next;
        const enabled = showTarget && !!state.current && state.canUpgrade && !pending;
        const currentLevel = `${state.level}${texts.levelSuffix}`;

        this.title.string = state.name;
        this.badge.string = currentLevel;
        this.level.string = currentLevel;
        this.nextLevel.string = showTarget ? `${state.targetLevel}${texts.levelSuffix}` : '';
        this.levelArrow.active = showTarget;
        this.hp.string = state.current ? `${state.current.hp}` : texts.placeholder;
        this.nextHp.string = next ? `${next.hp}` : '';
        this.hpArrow.active = showNextStats;
        this.interval.string = `${state.interval} ${texts.seconds}`;
        this.gold.string = state.current ? `${state.current.gold}` : texts.placeholder;
        this.nextGold.string = next ? `${next.gold}` : '';
        this.goldArrow.active = showNextStats;

        this.materials.active = showTarget;
        this.renderCost(this.cardCost, showTarget ? state.cardCost : null);
        this.renderCost(this.coinCost, showTarget ? state.coinCost : null);
        this.hint.string = showTarget ? state.blockedReason : '';
        this.upgradeButton.interactable = enabled;
        this.upgradeSprite.grayscale = !enabled;
        this.upgradeLabel.string = state.maxed ? texts.upgradeMaxed : pending ? texts.upgrading : texts.upgradeConfirm;
        this.upgradeDot.setRedDot(enabled);
    }

    private renderCost(label: Label, row: ZCUpgradeRequirement | null): void {
        label.string = row ? `${row.owned.toLocaleString('zh-CN')} / ${row.need.toLocaleString('zh-CN')}` : '';
        label.color = row?.enough ? this.enoughColor : this.lackColor;
    }

    private onUpgrade(): void {
        const intent: MineIntentEvent = { kind: this.loadFailed ? MineIntent.Retry : MineIntent.Submit };
        EventMgr.instance.emit(MineEvent.Intent, intent);
    }
}
