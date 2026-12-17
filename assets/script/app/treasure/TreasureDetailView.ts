import { _decorator, Button, Component, Label, Node, RichText, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TreasureEvent, TreasureIntent, type ITreasureViewState, type TreasureIntentEvent } from './TreasureEvents';
import { TreasureTab, type ITreasureCard, type TreasureDetail } from './TreasureModel';

const { ccclass, property } = _decorator;
const POSITIVE_HEX = '#5ee860';
const DEFICIT_HEX = '#ff6b57';

function highlightStatLine(line: string): string {
    return line.replace(/(\+[\d.]+%?)/g, ` <color=${POSITIVE_HEX}>$1</color>`).replace(/  +/g, ' ');
}

/** 藏品详情：品质底座展示、状态/操作/材料、属性与描述及等级/升星页签。 */
@ccclass('TreasureDetailView')
export class TreasureDetailView extends Component {
    @property(Sprite) icon: Sprite = null!;
    @property(Sprite) pedestal: Sprite = null!;
    @property(SpriteFrame) redPedestal: SpriteFrame = null!;
    @property(SpriteFrame) goldPedestal: SpriteFrame = null!;
    @property(Label) title: Label = null!;
    @property(Sprite) qualityBadge: Sprite = null!;
    @property(SpriteFrame) redBadge: SpriteFrame = null!;
    @property(SpriteFrame) goldBadge: SpriteFrame = null!;
    @property(Label) qualityLabel: Label = null!;
    @property(Label) headerMeta: Label = null!;
    @property(Label) progress: Label = null!;
    @property(RichText) stats: RichText = null!;
    @property(Label) desc: Label = null!;
    @property(Node) costPill: Node = null!;
    @property(RichText) costs: RichText = null!;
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
        const isRed = card.definition.quality >= 6;
        const starCount = Math.min(5, card.star);
        const starsText = '★'.repeat(starCount) + '☆'.repeat(5 - starCount);
        this.icon.spriteFrame = this.frame(card, icons);
        this.pedestal.spriteFrame = isRed ? this.redPedestal : this.goldPedestal;
        this.title.string = card.definition.advisorName;
        this.qualityBadge.spriteFrame = isRed ? this.redBadge : this.goldBadge;
        this.qualityLabel.string = `品质${card.definition.quality}`;
        this.headerMeta.node.active = card.star > 0;
        this.headerMeta.string = card.star > 0 ? `Lv.${card.level}  ${starsText}` : '';
        this.progress.string = card.star > 0 ? `Lv.${card.level}  ${'★'.repeat(starCount)}` : '未拥有';

        const lines: string[] = [];
        if (detail.attack !== undefined) {
            const delta = detail.nextAttack === undefined ? '' : ` → +${detail.nextAttack}`;
            lines.push(highlightStatLine(`${card.definition.attribute1}（等级） +${detail.attack}${delta}`));
        }
        detail.attributes.forEach((text, index) => {
            const next = detail.nextAttributes[index];
            lines.push(highlightStatLine(next ? `${text} → ${next}` : text));
        });
        this.stats.string = lines.join('\n');
        this.desc.string = card.definition.desc ?? '';

        this.costPill.active = detail.costs.length > 0;
        this.costs.string = detail.costs.map(cost => {
            const name = cost.name === 'gold' ? '铜钱' : state.names.get(cost.id) ?? String(cost.id);
            const color = cost.owned >= cost.count ? POSITIVE_HEX : DEFICIT_HEX;
            return `${name} <color=${color}>${cost.owned}/${cost.count}</color>`;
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
