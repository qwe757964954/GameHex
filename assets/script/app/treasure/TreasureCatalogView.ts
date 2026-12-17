import { _decorator, Component, instantiate, Label, ScrollView, SpriteFrame, UITransform } from 'cc';
import { TreasureCell } from './TreasureCell';
import type { ITreasureCard } from './TreasureModel';
import { TreasureQualityHeading, TREASURE_HEADING_TOGGLE } from './TreasureQualityHeading';

const { ccclass, property } = _decorator;

/** 藏品图鉴：收集进度、按品质分组、模板实例化、网格排版与展开/收起。 */
@ccclass('TreasureCatalogView')
export class TreasureCatalogView extends Component {
    @property(Label) collectionProgress: Label = null!;
    @property(ScrollView) list: ScrollView = null!;
    @property(TreasureQualityHeading) headingTemplate: TreasureQualityHeading = null!;
    @property(TreasureCell) cellTemplate: TreasureCell = null!;
    @property(SpriteFrame) fallback: SpriteFrame = null!;

    private readonly cells = new Map<number, TreasureCell>();
    private readonly headings = new Map<number, TreasureQualityHeading>();
    private readonly expanded = new Set<number>();
    private cards: readonly ITreasureCard[] = [];
    private icons: ReadonlyMap<string, SpriteFrame> = new Map();

    render(cards: readonly ITreasureCard[], icons: ReadonlyMap<string, SpriteFrame>): void {
        this.cards = cards;
        this.icons = icons;
        this.renderCatalog();
    }

    private renderCatalog(): void {
        const ownedTotal = this.cards.filter(card => card.star > 0).length;
        this.collectionProgress.string = `收集进度 ${ownedTotal}/${this.cards.length}`;
        const content = this.list.content;
        for (const view of this.cells.values()) view.node.active = false;
        for (const view of this.headings.values()) view.node.active = false;
        const grouped = new Map<number, ITreasureCard[]>();
        for (const card of this.cards) {
            const quality = card.definition.quality;
            const entries = grouped.get(quality) ?? [];
            if (!grouped.has(quality)) grouped.set(quality, entries);
            entries.push(card);
        }
        const contentTransform = content.getComponent(UITransform);
        const cell = this.cellTemplate.node.getComponent(UITransform);
        const heading = this.headingTemplate.node.getComponent(UITransform);
        const columns = 4;
        const previewCount = columns * 2;
        const gap = (contentTransform.width - cell.width * columns) / (columns + 1);
        let top = gap;
        for (const [quality, entries] of grouped) {
            let view = this.headings.get(quality);
            if (!view) {
                const node = instantiate(this.headingTemplate.node);
                node.setParent(content);
                view = node.getComponent(TreasureQualityHeading);
                this.headings.set(quality, view);
                node.on(TREASURE_HEADING_TOGGLE, this.onToggleQuality, this);
                node.active = true;
            }
            const expanded = this.expanded.has(quality);
            const count = expanded ? entries.length : Math.min(previewCount, entries.length);
            const toggle = entries.length > previewCount ? (expanded ? '  ▲' : '  ▼') : '';
            const header = view.node;
            header.active = true;
            header.setPosition(0, -top - heading.height / 2);
            const ownedInGroup = entries.filter(entry => entry.star > 0).length;
            view.render(quality, `品质 ${quality}   |   ${ownedInGroup}/${entries.length}${toggle}`, !!toggle);
            top += heading.height + gap;
            for (const [index, entry] of entries.entries()) {
                const id = entry.definition.id;
                let cellView = this.cells.get(id);
                if (index >= count) {
                    if (cellView) cellView.node.active = false;
                    continue;
                }
                if (!cellView) {
                    const node = instantiate(this.cellTemplate.node);
                    node.setParent(content);
                    cellView = node.getComponent(TreasureCell);
                    this.cells.set(id, cellView);
                }
                const x = -contentTransform.width / 2 + gap + cell.width / 2 + (index % columns) * (gap + cell.width);
                const y = -top - cell.height / 2 - Math.floor(index / columns) * (gap + cell.height);
                cellView.node.setPosition(x, y);
                cellView.render(entry, this.frame(entry));
                cellView.node.active = true;
            }
            top += Math.ceil(count / columns) * (cell.height + gap);
        }
        contentTransform.height = top;
    }

    private onToggleQuality(quality: number): void {
        if (!this.expanded.delete(quality)) this.expanded.add(quality);
        this.list.stopAutoScroll();
        this.renderCatalog();
        const offset = this.list.getScrollOffset();
        offset.y = Math.min(offset.y, this.list.getMaxScrollOffset().y);
        this.list.scrollToOffset(offset);
    }

    private frame(card: ITreasureCard): SpriteFrame {
        return this.icons.get(card.definition.advisorName) ?? this.fallback;
    }
}
