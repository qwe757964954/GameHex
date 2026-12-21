import { _decorator, Button, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { ChapterSelectItem } from './ChapterSelectItem';
import type { IChapterSelectRow } from '../territory/model/ChapterSelectRows';

const { ccclass, property } = _decorator;

export interface IChapterSelectContent {
    readonly rows: readonly IChapterSelectRow[];
    readonly currentIndex: number;
}

@ccclass('ChapterSelectPanel')
export class ChapterSelectPanel extends PopupBase {
    static prefabPath = 'ui/main/ChapterSelectPanel';

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'List：虚拟列表（Mask 挂在它身上）' })
    private list: VirtualScrollView = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'BackBtn：左下角返回键' })
    private backBtn: Button = null!;

    private rows: readonly IChapterSelectRow[] = [];

    protected onInit(): void {
        this.backBtn.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.list.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected onOpen(userData?: IChapterSelectContent): void {
        if (!userData) return;
        this.rows = Array.from(userData.rows).reverse();
        this.list.content?.setPosition(0, 0, 0);
        this.list.setTotalCount(this.rows.length);
    }

    protected onViewReady(userData?: IChapterSelectContent): void {
        if (!userData) return;
        const currentIndex = userData.currentIndex;
        if (currentIndex < 0 || currentIndex >= this.rows.length) return;
        const index = this.rows.length - 1 - currentIndex;
        const view = this.list.node.getComponent(UITransform);
        const itemHeight = this.list.itemHeight;
        const stride = itemHeight + this.list.spacing;
        const target = this.list.headerSpacing + index * stride + itemHeight - view.height;
        this.list.scrollToPosition(Math.max(0, target));
    }

    protected onClose(): void {
        this.rows = [];
    }

    private renderRow(node: Node, index: number): void {
        const row = this.rows[index];
        if (!row) return;
        node.getComponent(ChapterSelectItem).render(row, index > 0 && this.rows[index - 1].reached);
    }
}
