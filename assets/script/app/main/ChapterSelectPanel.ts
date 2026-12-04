import { _decorator, Button, Label, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { TerritoryUiEvent, TerritoryIntent } from '../territory/application/TerritoryEvents';
import { ChapterSelectItem } from './ChapterSelectItem';
import type { IChapterSelectRow } from '../territory/model/ChapterSelectRows';

const { ccclass, property } = _decorator;

/** 弹窗内容：行数据由 `loadChapterSelectRows` 组装好再传进来（弹窗自己不解表）。 */
export interface IChapterSelectContent {
    readonly rows: readonly IChapterSelectRow[];
    /** 当前章节在 `rows` 里的位置；`-1` 表示不在列表内（不滚动）。 */
    readonly currentIndex: number;
}

/**
 * 「章节选择」弹窗：行数据由 loadChapterSelectRows 组装，本类只铺虚拟列表并派发 selectChapter 意图，
 * 尺寸 / 遮罩 / 层级交给 PopupManager。Content 不能挂 cc.Layout，slot 复用前先 targetOff。
 */
@ccclass('ChapterSelectPanel')
export class ChapterSelectPanel extends PopupBase {
    /** 目录名必须与磁盘一致（assets/resources/ui/main/）。 */
    static prefabPath = 'ui/main/ChapterSelectPanel';

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'List：虚拟列表（Mask 挂在它身上）' })
    private list: VirtualScrollView = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'TitlePlank/TitleLabel：标题「章节选择」' })
    private titleLabel: Label = null!;

    /** 本次打开要铺的行（renderItemFn 是长驻回调，必须现取） */
    private rows: readonly IChapterSelectRow[] = [];

    protected onOpen(userData?: IChapterSelectContent): void {
        const content = userData;
        if (!content) return;
        this.titleLabel.string = '章节选择';
        this.rows = content.rows;
        // renderItemFn 是普通属性赋值，弹窗复用后再打开写同一组回调。
        this.list.renderItemFn = (node, index) => this.renderRow(node, index);
        // 先归零再改数量：复用实例若上次滚到底，_recomputeContentSize 的贴底 snap 会顶掉第一行。
        this.list.content?.setPosition(0, 0, 0);
        this.list.setTotalCount(this.rows.length);
        // 滚到当前章再延后一帧：slot 与 content 高度要等列表自己 `_updateVisible` 才算出来。
        this.scheduleOnce(() => this.scrollToCurrent(content.currentIndex));
    }

    /** 当前章首屏能装下就不滚，装不下才 scrollToIndex（无条件滚会裁掉第一行）。 */
    private scrollToCurrent(index: number): void {
        if (index < 0 || this.rows.length === 0) return;
        const view = this.list.node.getComponent(UITransform);
        const content = this.list.content?.getComponent(UITransform);
        if (!view || !content) return;
        // 内容高 = n × 行高 + (n − 1) × 间距 ⇒ 反推 stride，别在脚本里硬编码行高
        const stride = (content.height + this.list.spacing) / this.rows.length;
        if (stride <= 0) return;
        if (index < Math.floor(view.height / stride)) return;
        this.list.scrollToIndex(index, false);
    }

    protected onClose(): void {
        this.rows = [];
    }

    /** 虚拟列表的单行渲染（slot 复用 ⇒ 每次全量重铺）。 */
    private renderRow(node: Node, index: number): void {
        const row = this.rows[index];
        if (!row) return;
        const item = node.getComponent(ChapterSelectItem);
        item.render(row);
        // slot 会被回收复用：先摘掉自己上一次绑的监听，避免同一个节点堆积多个闭包
        node.targetOff(this);
        node.on(Button.EventType.CLICK, () => this.onRowSelect(row.chapterId), this);
    }

    private onRowSelect(chapterId: number): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.SelectChapter, chapterId } });
        this.close();
    }
}
