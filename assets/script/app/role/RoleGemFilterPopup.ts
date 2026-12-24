import { _decorator, instantiate, Label, Node, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { RoleGemFilterOption, RoleGemFilterPickEvent } from './RoleGemFilterOption';
import { ROLE_TEXTS } from './RoleTexts';

const { ccclass, property } = _decorator;

export interface IRoleGemFilterItem {
    readonly id: number;
    readonly name: string;
}

export interface IRoleGemFilterSection {
    readonly title: string;
    readonly filters: readonly IRoleGemFilterItem[];
}

export interface IRoleGemFilterPopupData {
    readonly filters?: readonly IRoleGemFilterItem[];
    readonly sections?: readonly IRoleGemFilterSection[];
    readonly selectedId?: number;
    readonly title?: string;
}

@ccclass('RoleGemFilterPopup')
export class RoleGemFilterPopup extends PopupBase {
    static prefabPath = 'ui/Role/RoleGemFilterPopup';

    private static readonly PanelWidth = 580;
    private static readonly PanelTop = -19;
    private static readonly PanelX = 56;
    private static readonly HeadingLeft = -272;
    private static readonly HeadingTop = 43;
    private static readonly HeadingToRow = 44;
    private static readonly RowGap = 58;
    private static readonly RowHalf = 25;
    private static readonly SectionGap = 31;
    private static readonly BottomPadding = 21;
    private static readonly ColumnX = [-210, -70, 70, 210] as const;

    @property({ type: Node })
    panel: Node = null!;

    @property({ type: UITransform })
    panelTransform: UITransform = null!;

    @property({ type: Label })
    sectionTitleTemplate: Label = null!;

    @property({ type: RoleGemFilterOption })
    optionTemplate: RoleGemFilterOption = null!;

    protected onInit(): void {
        this.node.on(RoleGemFilterPickEvent.TYPE, this.onPick, this);
        this.sectionTitleTemplate.node.active = false;
        this.optionTemplate.node.active = false;
    }

    protected onOpen(data?: IRoleGemFilterPopupData): void {
        const sections = RoleGemFilterPopup.normalizeSections(data);
        if (sections.length === 0) {
            this.close();
            return;
        }
        this.clearContent();
        const height = RoleGemFilterPopup.layoutHeight(sections);
        this.panelTransform.setContentSize(RoleGemFilterPopup.PanelWidth, height);
        this.panel.setPosition(RoleGemFilterPopup.PanelX, RoleGemFilterPopup.PanelTop - height / 2, 0);
        const selectedId = data?.selectedId ?? 0;
        const columns = RoleGemFilterPopup.ColumnX.length;
        let headingTop = RoleGemFilterPopup.HeadingTop;
        for (const section of sections) {
            this.renderSectionTitle(section.title, height, headingTop);
            for (let index = 0; index < section.filters.length; index++) {
                const filter = section.filters[index];
                const nodeY = height / 2 - (headingTop + RoleGemFilterPopup.HeadingToRow + Math.floor(index / columns) * RoleGemFilterPopup.RowGap);
                this.renderOption(nodeY, RoleGemFilterPopup.ColumnX[index % columns], filter, filter.id === selectedId);
            }
            headingTop += RoleGemFilterPopup.sectionAdvance(section.filters.length);
        }
    }

    protected onClose(): void {
        this.clearContent();
    }

    private static normalizeSections(data?: IRoleGemFilterPopupData): readonly IRoleGemFilterSection[] {
        const sections = data?.sections ?? [{
            title: data?.title ?? ROLE_TEXTS.gemFilterPart,
            filters: data?.filters ?? [],
        }];
        return sections.filter(section => section.filters.length > 0);
    }

    private static sectionRows(count: number): number {
        return Math.ceil(count / RoleGemFilterPopup.ColumnX.length);
    }

    private static sectionAdvance(count: number): number {
        return RoleGemFilterPopup.HeadingToRow
            + (RoleGemFilterPopup.sectionRows(count) - 1) * RoleGemFilterPopup.RowGap
            + RoleGemFilterPopup.RowHalf
            + RoleGemFilterPopup.SectionGap;
    }

    private static layoutHeight(sections: readonly IRoleGemFilterSection[]): number {
        let headingTop = RoleGemFilterPopup.HeadingTop;
        for (let index = 0; index < sections.length - 1; index++) {
            headingTop += RoleGemFilterPopup.sectionAdvance(sections[index].filters.length);
        }
        const last = sections[sections.length - 1];
        return headingTop
            + RoleGemFilterPopup.HeadingToRow
            + (RoleGemFilterPopup.sectionRows(last.filters.length) - 1) * RoleGemFilterPopup.RowGap
            + RoleGemFilterPopup.RowHalf
            + RoleGemFilterPopup.BottomPadding;
    }

    private renderSectionTitle(title: string, height: number, headingTop: number): void {
        const node = instantiate(this.sectionTitleTemplate.node);
        node.setParent(this.panel);
        node.setPosition(RoleGemFilterPopup.HeadingLeft, height / 2 - headingTop, 0);
        node.active = true;
        const label = node.getComponent(Label);
        if (!label) throw new Error('SectionTitleTemplate 缺少 Label 组件');
        label.string = title;
    }

    private renderOption(y: number, x: number, filter: IRoleGemFilterItem, selected: boolean): void {
        const node = instantiate(this.optionTemplate.node);
        node.setParent(this.panel);
        node.setPosition(x, y, 0);
        node.active = true;
        const option = node.getComponent(RoleGemFilterOption);
        if (!option) throw new Error('OptionTemplate 缺少 RoleGemFilterOption 组件');
        option.render(filter.id, filter.name, selected);
    }

    private clearContent(): void {
        for (const child of this.panel.children.slice()) {
            if (child === this.sectionTitleTemplate.node || child === this.optionTemplate.node) continue;
            child.removeFromParent();
            child.destroy();
        }
    }

    private onPick(event: RoleGemFilterPickEvent): void {
        EventMgr.instance.emit(RoleEvent.Intent, {
            kind: RoleIntent.GemFilterPick,
            id: event.id,
            name: event.name,
        });
        this.close();
    }
}