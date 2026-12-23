import { _decorator, Button, Node, UITransform } from 'cc';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { showRewardQueued } from '../showReward/ShowRewardLauncher';
import { ChapterTitleRewardGateway } from '../territory/application/ChapterTitleRewardGateway';
import { withChapterClaimedIndexes, type IChapterSelectRow } from '../territory/model/ChapterSelectRows';
import type { IChapterTitleRewardClaim } from '../territory/model/ChapterTitleReward';
import { ChapterSelectItem } from './ChapterSelectItem';
import { CHAPTER_SELECT_TEXTS } from './ChapterSelectTexts';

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

    private readonly rewards = new ChapterTitleRewardGateway();
    private readonly claiming = new Map<number, Set<number>>();
    private rows: readonly IChapterSelectRow[] = [];
    private loadRevision = 0;

    private get alive(): boolean {
        return this.isPopupOpen && this.isValid;
    }

    protected onInit(): void {
        this.backBtn.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.list.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected onOpen(userData?: IChapterSelectContent): void {
        if (!userData) return;
        this.loadRevision += 1;
        this.claiming.clear();
        this.rows = Array.from(userData.rows).reverse();
        this.list.content?.setPosition(0, 0, 0);
        this.list.setTotalCount(this.rows.length);
        void this.loadClaimedIndexes(this.loadRevision);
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
        this.loadRevision += 1;
        this.claiming.clear();
        this.rows = [];
    }

    private renderRow(node: Node, index: number): void {
        const row = this.rows[index];
        if (!row) return;
        const item = node.getComponent(ChapterSelectItem);
        item.onClaim = this.claimChest;
        item.render(row, index > 0 && this.rows[index - 1].reached, this.claiming.get(row.chapterId));
    }

    private async loadClaimedIndexes(revision: number): Promise<void> {
        const chapters: number[] = [];
        for (let i = 0; i < this.rows.length; i++) {
            const row = this.rows[i];
            if (row.reached) chapters.push(row.chapterId);
        }
        await Promise.all(chapters.map(async (chapterId) => {
            const claimed = await this.rewards.fetchClaimedIndexes(chapterId, this);
            if (!this.alive || revision !== this.loadRevision || !claimed) return;
            this.mergeClaimedIndexes(chapterId, claimed);
        }));
    }

    private readonly claimChest = (chapterId: number, index: number): void => {
        void this.claimTitleReward(chapterId, index);
    };

    private async claimTitleReward(chapterId: number, index: number): Promise<void> {
        let pending = this.claiming.get(chapterId);
        if (pending?.has(index)) return;
        if (!pending) {
            pending = new Set<number>();
            this.claiming.set(chapterId, pending);
        }
        pending.add(index);
        this.refreshChapterRow(chapterId);
        let claim: IChapterTitleRewardClaim | null = null;
        try {
            claim = await this.rewards.claim(chapterId, index, this);
        } finally {
            pending.delete(index);
            if (pending.size === 0) this.claiming.delete(chapterId);
        }
        if (!this.alive) return;
        if (!claim) {
            this.refreshChapterRow(chapterId);
            FW.showTip(CHAPTER_SELECT_TEXTS.claimFailed);
            return;
        }
        this.mergeClaimedIndexes(chapterId, [claim.index]);
        if (claim.goods.length > 0) showRewardQueued(claim.goods);
    }

    private mergeClaimedIndexes(chapterId: number, indexes: readonly number[]): void {
        const row = this.rows.find((item) => item.chapterId === chapterId);
        if (!row) return;
        this.rows = withChapterClaimedIndexes(this.rows, chapterId, row.claimedIndexes.concat(indexes));
        this.refreshChapterRow(chapterId);
    }

    private refreshChapterRow(chapterId: number): void {
        const index = this.rows.findIndex((row) => row.chapterId === chapterId);
        if (index >= 0) this.list.refreshIndex(index);
    }
}