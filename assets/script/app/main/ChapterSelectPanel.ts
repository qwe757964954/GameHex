import { _decorator, Button, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { ChapterSelectItem } from './ChapterSelectItem';
import type { IChapterSelectRow } from '../territory/model/ChapterSelectRows';

const { ccclass, property } = _decorator;

/** 弹窗内容：行数据由 `loadChapterSelectRows` 组装好再传进来（弹窗自己不解表）。 */
export interface IChapterSelectContent {
    readonly rows: readonly IChapterSelectRow[];
    /** 当前章节在 `rows` 里的位置；`-1` 表示不在列表内（不滚动）。 */
    readonly currentIndex: number;
}

/** 时间轴由下向上推进，列表顶端是最后一章。 */
@ccclass('ChapterSelectPanel')
export class ChapterSelectPanel extends PopupBase {
    /** 目录名必须与磁盘一致（assets/resources/ui/main/）。 */
    static prefabPath = 'ui/main/ChapterSelectPanel';

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'List：虚拟列表（Mask 挂在它身上）' })
    private list: VirtualScrollView = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'BackBtn：左下角返回键' })
    private backBtn: Button = null!;

    /** 本次打开要铺的行（已倒序；renderItemFn 是长驻回调，必须现取） */
    private rows: readonly IChapterSelectRow[] = [];

    protected onInit(): void {
        this.backBtn.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.list.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected onOpen(userData?: IChapterSelectContent): void {
        if (!userData) return;
        this.rows = Array.from(userData.rows).reverse();
        // 先归零再改数量：复用实例若上次滚到底，_recomputeContentSize 的贴底 snap 会顶掉第一行。
        this.list.content?.setPosition(0, 0, 0);
        this.list.setTotalCount(this.rows.length);
    }

    /** 等虚拟列表测量完模板，再把当前章底边对齐视口底部。 */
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

    /** 虚拟列表的单行渲染（slot 复用 ⇒ 每次全量重铺）。 */
    private renderRow(node: Node, index: number): void {
        const row = this.rows[index];
        if (!row) return;
        node.getComponent(ChapterSelectItem).render(row, index > 0 && this.rows[index - 1].reached);
    }
}
