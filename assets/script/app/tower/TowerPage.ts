import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { TowerActionBar } from './TowerActionBar';
import { TowerCard } from './TowerCard';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import { canPerformTowerAction, TowerAction, type TowerViewState } from './TowerModel';
import { TowerSlot } from './TowerSlot';

const { ccclass, property } = _decorator;
const WHITE = COMMON_THEME_COLORS.white;
const LOCKED = COMMON_THEME_COLORS.tabDisabledTint;

@ccclass('TowerPage')
export class TowerPage extends PopupBase {
    static prefabPath = 'ui/Tower/TowerPage';

    @property(Node) details: Node = null!;
    @property(Button) back: Button = null!;
    @property(Button) retry: Button = null!;
    @property(Label) status: Label = null!;
    @property(Label) title: Label = null!;
    @property(Label) level: Label = null!;
    @property(Label) skill: Label = null!;
    @property(Label) effect: Label = null!;
    @property(Sprite) preview: Sprite = null!;
    @property(TowerActionBar) actionBar: TowerActionBar = null!;
    @property([TowerCard]) cardViews: TowerCard[] = [];
    @property([TowerSlot]) slotViews: TowerSlot[] = [];
    @property([SpriteFrame]) towerFrames: SpriteFrame[] = [];

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.render(null, true);
    }

    render(state: TowerViewState | null, pending: boolean): void {
        this.details.active = !!state;
        this.status.node.active = !state && pending;
        this.retry.node.active = !state && !pending;
        if (!state) return;
        const tower = state.selected;
        this.title.string = tower.name;
        this.level.string = tower.level ? `Lv.${tower.level}   ★${tower.stars}` : '未激活';
        this.skill.string = tower.skill;
        this.effect.string = tower.effect;
        this.preview.spriteFrame = this.frame(tower.frame);
        this.preview.color = tower.level ? WHITE : LOCKED;

        this.actionBar.render({
            showLevel: tower.level > 0,
            canLevel: !pending && canPerformTowerAction(state, TowerAction.Level),
            levelCost: tower.upgrade
                ? `图纸 ${state.items.get(String(tower.upgrade.costItemId)) ?? 0}/${tower.upgrade.costNum} · 金币 ${tower.upgrade.costGold}`
                : '已满级',
            canGrade: !pending && canPerformTowerAction(state, tower.level ? TowerAction.Grade : TowerAction.Activate),
            gradeText: tower.level ? '升星' : '激活',
            gradeCost: tower.level && tower.gradeCost === undefined ? '已满星'
                : `碎片 ${tower.pieces}/${tower.level ? tower.gradeCost : tower.activationCost}`,
            showDeploy: tower.level > 0,
            canDeploy: !pending && (!!tower.slot || state.slots.some(slot => !slot)),
            deployText: tower.slot ? '下阵' : '上阵',
        });

        for (let i = 0; i < this.cardViews.length; i += 1) {
            const card = state.cards[i];
            const view = this.cardViews[i];
            view.node.active = !!card;
            if (!card) continue;
            view.render(card, i, card.id === tower.id, pending, this.frame(card.frame));
        }
        for (let i = 0; i < this.slotViews.length; i += 1) {
            const occupant = state.slots[i];
            this.slotViews[i].render(occupant, i, pending, tower.level > 0, occupant ? this.frame(occupant.frame) : null);
        }
    }

    private frame(name: string): SpriteFrame | null {
        return this.towerFrames.find(frame => frame.name === name) ?? null;
    }

    private onRetry(): void {
        this.emit({ kind: TowerIntent.Retry });
    }

    private emit(intent: TowerIntentEvent): void {
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
