import { _decorator, Button, instantiate, Label, Node, ScrollView, Sprite, SpriteFrame, UITransform, view } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { TreasureCell } from './TreasureCell';
import { TreasureEvent, type ITreasureViewState, type TreasureIntent } from './TreasureEvents';
import { TreasureTab, type ITreasureCard, type TreasureDetail } from './TreasureModel';

const { ccclass, property } = _decorator;

@ccclass('TreasurePage')
export class TreasurePage extends PopupBase {
    static prefabPath = 'ui/Treasure/TreasurePage';

    @property(UITransform) layout: UITransform = null!;
    @property(Node) catalog: Node = null!;
    @property(ScrollView) list: ScrollView = null!;
    @property(Node) headingTemplate: Node = null!;
    @property(TreasureCell) cellTemplate: TreasureCell = null!;
    @property(Node) detail: Node = null!;
    @property(Label) message: Label = null!;
    @property(Button) retry: Button = null!;
    @property(Button) back: Button = null!;
    @property(Button) levelTab: Button = null!;
    @property(Button) starTab: Button = null!;
    @property(Button) submit: Button = null!;
    @property([Sprite]) tabArt: Sprite[] = [];
    @property(Sprite) submitArt: Sprite = null!;
    @property([SpriteFrame]) buttonFrames: SpriteFrame[] = [];
    @property(Label) action: Label = null!;
    @property(Label) title: Label = null!;
    @property(Label) stats: Label = null!;
    @property(Label) costs: Label = null!;
    @property(Label) progress: Label = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(SpriteFrame) fallback: SpriteFrame = null!;

    private readonly cells = new Map<number, TreasureCell>();
    private readonly headings = new Map<number, Label>();
    private readonly expanded = new Set<number>();
    private catalogCards: readonly ITreasureCard[] = [];
    private catalogIcons: ReadonlyMap<string, SpriteFrame> = new Map();

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.onBack, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.levelTab.node.on(Button.EventType.CLICK, this.onLevel, this);
        this.starTab.node.on(Button.EventType.CLICK, this.onStar, this);
        this.submit.node.on(Button.EventType.CLICK, this.onSubmit, this);
        this.node.on(Node.EventType.SIZE_CHANGED, this.fit, this);
        this.fit();
    }

    protected onViewReady(): void {
        this.fit();
    }

    render(state: ITreasureViewState, icons: ReadonlyMap<string, SpriteFrame>): void {
        this.catalog.active = state.cards.length > 0 && !state.detail;
        this.detail.active = !!state.detail;
        this.message.string = state.loading ? '藏品加载中…' : state.error;
        this.message.node.active = !!this.message.string;
        this.retry.node.active = !!state.error;
        this.back.interactable = !state.pending;
        this.catalogCards = state.cards;
        this.catalogIcons = icons;
        if (this.catalog.active) this.renderCatalog();
        if (state.detail) this.renderDetail(state, state.detail, icons);
    }

    private renderCatalog(): void {
        const content = this.list.content;
        const grouped = new Map<number, ITreasureCard[]>();
        for (const card of this.catalogCards) {
            const quality = card.definition.quality;
            const entries = grouped.get(quality) ?? [];
            if (!grouped.has(quality)) grouped.set(quality, entries);
            entries.push(card);
        }
        const cell = this.cellTemplate.node.getComponent(UITransform);
        const heading = this.headingTemplate.getComponent(UITransform);
        const columns = 4;
        const previewCount = columns * 2;
        const gap = (this.layout.width - cell.width * columns) / (columns + 1);
        let top = gap;
        for (const [quality, entries] of grouped) {
            let label = this.headings.get(quality);
            if (!label) {
                const node = instantiate(this.headingTemplate);
                node.setParent(content);
                label = node.getChildByName('Text').getComponent(Label);
                this.headings.set(quality, label);
                node.on(Button.EventType.CLICK, this.onToggleQuality, this);
                node.active = true;
            }
            const expanded = this.expanded.has(quality);
            const count = expanded ? entries.length : Math.min(previewCount, entries.length);
            const toggle = entries.length > previewCount ? (expanded ? '  ▲' : '  ▼') : '';
            const header = label.node.parent;
            header.setPosition(0, -top - heading.height / 2);
            header.getComponent(Button).interactable = !!toggle;
            label.string = `品质 ${quality}   |   ${entries.filter(entry => entry.star > 0).length}/${entries.length}${toggle}`;
            top += heading.height + gap;
            for (const [index, entry] of entries.entries()) {
                const id = entry.definition.id;
                let view = this.cells.get(id);
                if (index >= count) {
                    if (view) view.node.active = false;
                    continue;
                }
                if (!view) {
                    const node = instantiate(this.cellTemplate.node);
                    node.setParent(content);
                    view = node.getComponent(TreasureCell);
                    this.cells.set(id, view);
                }
                const x = -this.layout.width / 2 + gap + cell.width / 2 + (index % columns) * (gap + cell.width);
                const y = -top - cell.height / 2 - Math.floor(index / columns) * (gap + cell.height);
                view.node.setPosition(x, y);
                view.render(entry, this.frame(entry, this.catalogIcons), this);
                view.node.active = true;
            }
            top += Math.ceil(count / columns) * (cell.height + gap);
        }
        const transform = content.getComponent(UITransform);
        const viewportHeight = content.parent.getComponent(UITransform).height;
        const height = Math.max(viewportHeight, top);
        if (transform.height !== height) transform.setContentSize(transform.width, height);
    }

    private onToggleQuality(button: Button): void {
        for (const [quality, label] of this.headings) {
            if (label.node.parent !== button.node) continue;
            if (!this.expanded.delete(quality)) this.expanded.add(quality);
            this.list.stopAutoScroll();
            this.renderCatalog();
            const offset = this.list.getScrollOffset();
            offset.y = Math.min(offset.y, this.list.getMaxScrollOffset().y);
            this.list.scrollToOffset(offset);
            return;
        }
    }

    private renderDetail(state: ITreasureViewState, detail: TreasureDetail, icons: ReadonlyMap<string, SpriteFrame>): void {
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

    private fit(): void {
        const size = view.getVisibleSize();
        const scale = Math.min(size.width / this.layout.width, size.height / this.layout.height);
        if (scale > 0) this.layout.node.setScale(scale, scale, 1);
    }

    private emit(intent: TreasureIntent): void {
        EventMgr.instance.emit(TreasureEvent.Intent, intent, this);
    }

    private onBack(): void {
        this.emit({ kind: 'back' });
    }

    private onRetry(): void {
        this.emit({ kind: 'retry' });
    }

    private onLevel(): void {
        this.emit({ kind: 'tab', tab: TreasureTab.Level });
    }

    private onStar(): void {
        this.emit({ kind: 'tab', tab: TreasureTab.Star });
    }

    private onSubmit(): void {
        this.emit({ kind: 'submit' });
    }
}
