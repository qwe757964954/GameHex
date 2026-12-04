import { _decorator, Button, Color, Label, Node, Sprite, SpriteFrame, UITransform, view } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { TowerEvent, type TowerIntent } from './TowerEvents';
import { canPerformTowerAction, type TowerViewState } from './TowerModel';

const { ccclass, property } = _decorator;
const WHITE = new Color(255, 255, 255);
const LOCKED = new Color(140, 140, 140);

@ccclass('TowerPage')
export class TowerPage extends PopupBase {
    static prefabPath = 'ui/Tower/TowerPage';

    @property(UITransform) viewport: UITransform = null!;
    @property(UITransform) content: UITransform = null!;
    @property(Node) details: Node = null!;
    @property(Button) back: Button = null!;
    @property(Button) retry: Button = null!;
    @property(Label) status: Label = null!;
    @property(Label) title: Label = null!;
    @property(Label) level: Label = null!;
    @property(Label) skill: Label = null!;
    @property(Label) effect: Label = null!;
    @property(Sprite) preview: Sprite = null!;
    @property(Button) levelButton: Button = null!;
    @property(Button) gradeButton: Button = null!;
    @property(Button) deployButton: Button = null!;
    @property(Label) gradeText: Label = null!;
    @property(Label) deployText: Label = null!;
    @property(Label) levelCost: Label = null!;
    @property(Label) gradeCost: Label = null!;
    @property([Button]) cardButtons: Button[] = [];
    @property([Label]) cardNames: Label[] = [];
    @property([Label]) cardStates: Label[] = [];
    @property([Sprite]) cardImages: Sprite[] = [];
    @property([Node]) cardSelected: Node[] = [];
    @property([Node]) cardLocks: Node[] = [];
    @property([Button]) slotButtons: Button[] = [];
    @property([Sprite]) slotImages: Sprite[] = [];
    @property([Label]) slotLabels: Label[] = [];
    @property([SpriteFrame]) towerFrames: SpriteFrame[] = [];

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.levelButton.node.on(Button.EventType.CLICK, this.onLevel, this);
        this.gradeButton.node.on(Button.EventType.CLICK, this.onGrade, this);
        this.deployButton.node.on(Button.EventType.CLICK, this.onDeploy, this);
        for (const button of this.cardButtons) button.node.on(Button.EventType.CLICK, this.onCard, this);
        for (const button of this.slotButtons) button.node.on(Button.EventType.CLICK, this.onSlot, this);
        this.node.on(Node.EventType.SIZE_CHANGED, this.fit, this);
        this.fit();
        this.render(null, true);
    }

    protected onViewReady(): void {
        this.fit();
    }

    render(state: TowerViewState | null, pending: boolean): void {
        this.details.active = !!state;
        this.status.node.active = !state;
        this.status.string = pending ? '正在加载防御塔…' : '防御塔数据加载失败';
        this.retry.node.active = !state && !pending;
        if (!state) return;
        const tower = state.selected;
        this.title.string = tower.name;
        this.level.string = tower.level ? `Lv.${tower.level}   ★${tower.stars}` : '未激活';
        this.skill.string = tower.skill;
        this.effect.string = tower.effect;
        this.preview.spriteFrame = this.frame(tower.frame);
        this.preview.color = tower.level ? WHITE : LOCKED;

        this.levelButton.node.active = tower.level > 0;
        this.levelButton.interactable = !pending && canPerformTowerAction(state, 'level');
        this.levelCost.string = tower.upgrade
            ? `图纸 ${state.items.get(String(tower.upgrade.costItemId)) ?? 0}/${tower.upgrade.costNum} · 金币 ${tower.upgrade.costGold}`
            : '已满级';
        this.gradeButton.interactable = !pending && canPerformTowerAction(state, tower.level ? 'grade' : 'activate');
        this.gradeText.string = tower.level ? '升星' : '激活';
        this.gradeCost.string = tower.level && tower.gradeCost === undefined ? '已满星'
            : `碎片 ${tower.pieces}/${tower.level ? tower.gradeCost : tower.activationCost}`;
        this.deployButton.node.active = tower.level > 0;
        this.deployButton.interactable = !pending && (!!tower.slot || state.slots.some(slot => !slot));
        this.deployText.string = tower.slot ? '下阵' : '上阵';

        for (const [index, button] of this.cardButtons.entries()) {
            const card = state.cards[index];
            button.node.active = !!card;
            button.interactable = !pending;
            if (!card) continue;
            this.cardNames[index].string = card.name;
            this.cardStates[index].string = card.slot ? `上阵中 · ${card.slot}`
                : card.level ? `Lv.${card.level}` : `${card.pieces}/${card.activationCost}`;
            this.cardImages[index].spriteFrame = this.frame(card.frame);
            this.cardImages[index].color = card.level ? WHITE : LOCKED;
            this.cardSelected[index].active = card.id === tower.id;
            this.cardLocks[index].active = !card.level;
        }
        for (const [index, button] of this.slotButtons.entries()) {
            const occupant = state.slots[index];
            button.interactable = !pending && (!!occupant || !!tower.level);
            this.slotImages[index].spriteFrame = occupant ? this.frame(occupant.frame) : null;
            this.slotLabels[index].string = occupant ? occupant.name : '空位';
        }
    }

    private fit(): void {
        const size = this.viewport.contentSize;
        const visible = view.getVisibleSize();
        const art = this.content.contentSize;
        const scale = Math.min(size.width / art.width, size.height / art.height, visible.width / art.width, visible.height / art.height);
        this.content.node.setScale(scale, scale, 1);
    }

    private frame(name: string): SpriteFrame | null {
        return this.towerFrames.find(frame => frame.name === name) ?? null;
    }

    private onRetry(): void {
        this.emit({ kind: 'retry' });
    }

    private onLevel(): void {
        this.emit({ kind: 'level' });
    }

    private onGrade(): void {
        this.emit({ kind: 'grade' });
    }

    private onDeploy(): void {
        this.emit({ kind: 'deployment' });
    }

    private onCard(button: Button): void {
        this.emit({ kind: 'select', index: this.cardButtons.indexOf(button) });
    }

    private onSlot(button: Button): void {
        this.emit({ kind: 'slot', index: this.slotButtons.indexOf(button) });
    }

    private emit(intent: TowerIntent): void {
        EventMgr.instance.emit(TowerEvent.Intent, intent, this);
    }
}
