import { _decorator, Button, instantiate, Label, Layout, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { StoreProbabilityRow } from './StoreProbabilityRow';
import type { IStoreProbabilityView } from './StoreProbability';
import { STORE_TEXTS } from './StoreTexts';

const { ccclass, property } = _decorator;

const PANEL_WIDTH = 600;
const PANEL_MIN_HEIGHT = 460;
const PANEL_CHROME_HEIGHT = 246;
const TITLE_TOP_INSET = 11;
const CONTENT_TOP_INSET = 104;
const CONFIRM_BOTTOM_INSET = 72;
const EMPTY_TOP_INSET = 150;

@ccclass('StoreProbabilityPage')
export class StoreProbabilityPage extends PopupBase {
    static prefabPath = 'ui/Store/StoreProbability';

    @property({ type: Node, tooltip: '弹窗内容面板（点击外部空白关闭）' })
    panel: Node = null!;

    @property({ type: UITransform, tooltip: '弹窗面板尺寸' })
    panelTransform: UITransform = null!;

    @property({ type: Node, tooltip: '木牌标题节点' })
    titleNode: Node = null!;

    @property({ type: Label, tooltip: '木牌标题文字' })
    titleLabel: Label = null!;

    @property({ type: Node, tooltip: '内容容器' })
    content: Node = null!;

    @property({ type: UITransform, tooltip: '内容容器尺寸' })
    contentTransform: UITransform = null!;

    @property({ type: Layout, tooltip: '内容容器竖向 Layout' })
    contentLayout: Layout = null!;

    @property({ type: Node, tooltip: '必得奖励分组' })
    mustSection: Node = null!;

    @property({ type: Label, tooltip: '必得奖励标题' })
    mustHeading: Label = null!;

    @property({ type: Layout, tooltip: '必得奖励行列表' })
    mustList: Layout = null!;

    @property({ type: Node, tooltip: '稀有奖励分组' })
    rareSection: Node = null!;

    @property({ type: Label, tooltip: '稀有奖励标题' })
    rareHeading: Label = null!;

    @property({ type: Layout, tooltip: '稀有奖励行列表' })
    rareList: Layout = null!;

    @property({ type: Node, tooltip: '保底说明分组' })
    guaranteeSection: Node = null!;

    @property({ type: Label, tooltip: '保底说明标题' })
    guaranteeHeading: Label = null!;

    @property({ type: Layout, tooltip: '保底说明行列表' })
    guaranteeList: Layout = null!;

    @property({ type: Node, tooltip: '奖励行模板（按数据动态克隆）' })
    rowTemplate: Node = null!;

    @property({ type: Label, tooltip: '无配置奖励时的兜底文字' })
    emptyLabel: Label = null!;

    @property({ type: Button, tooltip: '确定按钮' })
    confirmButton: Button = null!;

    @property({ type: Label, tooltip: '确定按钮文字' })
    confirmLabel: Label = null!;

    protected onInit(): void {
        this.confirmButton.node.on(Button.EventType.CLICK, this.onConfirmClick, this);
        this.titleLabel.string = STORE_TEXTS.probabilityTitle;
        this.confirmLabel.string = STORE_TEXTS.probabilityConfirm;
        this.emptyLabel.string = STORE_TEXTS.probabilityEmpty;
    }

    protected onOpen(view?: IStoreProbabilityView): void {
        if (!view) {
            this.close();
            return;
        }
        this.contentNodes = [this.panel];
        this.renderView(view);
    }

    private renderView(view: IStoreProbabilityView): void {
        this.renderSection(this.mustSection, this.mustHeading, this.mustList, view.must);
        this.renderSection(this.rareSection, this.rareHeading, this.rareList, view.rare);
        this.renderSection(this.guaranteeSection, this.guaranteeHeading, this.guaranteeList, view.guarantee);
        const hasContent = view.must !== null || view.rare !== null || view.guarantee !== null;
        this.emptyLabel.node.active = !hasContent;
        this.mustList.updateLayout();
        this.rareList.updateLayout();
        this.guaranteeList.updateLayout();
        this.updateSectionLayout(this.mustSection);
        this.updateSectionLayout(this.rareSection);
        this.updateSectionLayout(this.guaranteeSection);
        this.contentLayout.updateLayout();
        this.applyPanelLayout();
    }

    private renderSection(
        section: Node,
        heading: Label,
        list: Layout,
        model: IStoreProbabilityView['must'],
    ): void {
        const rows = model ? model.rows : [];
        section.active = rows.length > 0;
        if (model) heading.string = model.heading;
        const listNode = list.node;
        for (const child of [...listNode.children]) {
            child.removeFromParent();
            child.destroy();
        }
        for (const row of rows) {
            const node = instantiate(this.rowTemplate);
            node.active = true;
            listNode.addChild(node);
            const rowView = node.getComponent(StoreProbabilityRow);
            if (rowView) rowView.render(row, this);
        }
    }

    private updateSectionLayout(section: Node): void {
        const layout = section.getComponent(Layout);
        if (layout) layout.updateLayout();
    }

    private applyPanelLayout(): void {
        const contentHeight = this.contentTransform.height;
        const panelHeight = Math.max(PANEL_MIN_HEIGHT, contentHeight + PANEL_CHROME_HEIGHT);
        this.panelTransform.setContentSize(PANEL_WIDTH, panelHeight);
        this.titleNode.setPosition(0, panelHeight / 2 - TITLE_TOP_INSET, 0);
        this.content.setPosition(0, panelHeight / 2 - CONTENT_TOP_INSET, 0);
        this.confirmButton.node.setPosition(0, -panelHeight / 2 + CONFIRM_BOTTOM_INSET, 0);
        this.emptyLabel.node.setPosition(0, panelHeight / 2 - EMPTY_TOP_INSET, 0);
    }

    private onConfirmClick(): void {
        this.closeByButton();
    }
}