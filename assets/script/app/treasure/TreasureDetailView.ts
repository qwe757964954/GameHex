import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TreasureEvent, TreasureIntent, type ITreasureViewState, type TreasureIntentEvent } from './TreasureEvents';
import { TreasureTab, type ITreasureCard, type TreasureDetail } from './TreasureModel';

const { ccclass, property } = _decorator;

/** 藏品详情：等级/升星页签、属性、消耗与提交按钮。 */
@ccclass('TreasureDetailView')
export class TreasureDetailView extends Component {
    @property(Sprite) icon: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Label) progress: Label = null!;
    @property(Label) stats: Label = null!;
    @property(Label) costs: Label = null!;
    @property(Button) levelTab: Button = null!;
    @property(Button) starTab: Button = null!;
    @property(Button) submit: Button = null!;
    @property([Sprite]) tabArt: Sprite[] = [];
    @property(Sprite) submitArt: Sprite = null!;
    @property([SpriteFrame]) buttonFrames: SpriteFrame[] = [];
    @property(Label) action: Label = null!;
    @property(SpriteFrame) fallback: SpriteFrame = null!;

    protected onLoad(): void {
        this.levelTab.node.on(Button.EventType.CLICK, this.onLevel, this);
        this.starTab.node.on(Button.EventType.CLICK, this.onStar, this);
        this.submit.node.on(Button.EventType.CLICK, this.onSubmit, this);
    }

    render(state: ITreasureViewState, detail: TreasureDetail, icons: ReadonlyMap<string, SpriteFrame>): void {
        const { card, tab, action } = detail;
        this.icon.spriteFrame = this.frame(card, icons);
        this.title.string = card.definition.advisorName;
        this.progress.string = card.star ? `Lv.${card.level}     ${'★'.repeat(Math.min(5, card.star))}` : '未拥有';
        const lines: string[] = [];
        if (detail.attack !== undefined) {
            const delta = detail.nextAttack === undefined ? '' : ` → +${detail.nextAttack}`;
            lines.push(`${card.definition.attribute1}（等级） +${detail.attack}${delta}`);
        }
        detail.attributes.forEach((text, index) => {
            const next = detail.nextAttributes[index];
            lines.push(next ? `${text} → ${next}` : text);
        });
        this.stats.string = lines.join('\n');
        this.costs.string = detail.costs.map(cost => {
            const name = cost.name === 'gold' ? '铜钱' : state.names.get(cost.id) ?? String(cost.id);
            return `${name}  ${cost.owned}/${cost.count}`;
        }).join(action === 'unlock' ? '  或  ' : '    ');
        this.levelTab.node.active = card.star > 0;
        this.starTab.node.active = card.star > 0;
        this.levelTab.interactable = !state.pending && tab !== TreasureTab.Level;
        this.starTab.interactable = !state.pending && tab !== TreasureTab.Star;
        this.tabArt[0].spriteFrame = this.buttonFrames[tab === TreasureTab.Level ? 0 : 1];
        this.tabArt[1].spriteFrame = this.buttonFrames[tab === TreasureTab.Star ? 0 : 1];
        this.action.string = state.pending ? '处理中…' : state.awaitingSync ? '等待同步'
            : !detail.hasNext ? (action === 'level' ? '已满级' : '已满星')
            : !detail.affordable ? '材料不足' : action === 'level' ? '升 1 级' : action === 'star' ? '升星' : '解锁';
        this.submit.interactable = detail.hasNext && detail.affordable && !state.pending && !state.awaitingSync;
        this.submitArt.spriteFrame = this.buttonFrames[this.submit.interactable ? 0 : 1];
    }

    private frame(card: ITreasureCard, icons: ReadonlyMap<string, SpriteFrame>): SpriteFrame {
        return icons.get(card.definition.advisorName) ?? this.fallback;
    }

    private onLevel(): void {
        this.emit({ kind: TreasureIntent.Tab, tab: TreasureTab.Level });
    }

    private onStar(): void {
        this.emit({ kind: TreasureIntent.Tab, tab: TreasureTab.Star });
    }

    private onSubmit(): void {
        this.emit({ kind: TreasureIntent.Submit });
    }

    private emit(intent: TreasureIntentEvent): void {
        EventMgr.instance.emit(TreasureEvent.Intent, intent);
    }
}
