import { _decorator, Button, Node, UITransform } from 'cc';
import { FW } from '../../framework/FW';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { showRewardQueued } from '../showReward/ShowRewardLauncher';
import { ChapterTitleRewardGateway } from '../territory/application/ChapterTitleRewardGateway';
import { TerritoryUiEvent } from '../territory/application/TerritoryEvents';
import {
    withChapterClaimedIndexes, withChapterPassedCells, chapterClaimableIndexes, type IChapterSelectRow,
} from '../territory/model/ChapterSelectRows';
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
    private readonly claimingChapters = new Set<number>();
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
        this.claimingChapters.clear();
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
        this.claimingChapters.clear();
        this.rows = [];
    }

    updatePassedCells(chapterId: number, passedCells: readonly number[]): void {
        const index = this.rows.findIndex(row => row.chapterId === chapterId);
        if (index < 0) return;
        const row = this.rows[index];
        const next = withChapterPassedCells(row, passedCells);
        if (next === row) return;
        const rows = this.rows.slice();
        rows[index] = next;
        this.rows = rows;
        this.list.refreshIndex(index);
    }

    private renderRow(node: Node, index: number): void {
        const row = this.rows[index];
        if (!row) return;
        const item = node.getComponent(ChapterSelectItem);
        item.onClaim = this.claimAllRewards;
        item.render(row, index > 0 && this.rows[index - 1].reached, this.claimingChapters.has(row.chapterId));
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

    private readonly claimAllRewards = (chapterId: number): void => {
        void this.claimChapterRewards(chapterId);
    };

    /** 点奖励框一次领完该章全部可领档位：按档位升序逐条领取，全部成功后统一飘奖。 */
    private async claimChapterRewards(chapterId: number): Promise<void> {
        if (this.claimingChapters.has(chapterId)) return;
        const row = this.rows.find((item) => item.chapterId === chapterId);
        if (!row) return;
        const indexes = chapterClaimableIndexes(row.chestLevel, row.claimedIndexes);
        if (indexes.length === 0) return;
        this.claimingChapters.add(chapterId);
        this.refreshChapterRow(chapterId);
        const goods: unknown[] = [];
        let failed = false;
        try {
            for (let i = 0; i < indexes.length; i++) {
                const claim: IChapterTitleRewardClaim | null = await this.rewards.claim(chapterId, indexes[i], this);
                if (!claim) {
                    failed = true;
                    break;
                }
                if (claim.goods.length > 0) goods.push(...claim.goods);
                EventMgr.instance.emit(TerritoryUiEvent.ChapterTitleRewardClaimed, {
                    chapterId,
                    indexes: [claim.index],
                });
                if (this.alive) this.mergeClaimedIndexes(chapterId, [claim.index]);
            }
        } finally {
            this.claimingChapters.delete(chapterId);
            if (this.alive) this.refreshChapterRow(chapterId);
        }
        if (goods.length > 0) showRewardQueued(goods);
        if (failed && this.alive) {
            FW.showTip(CHAPTER_SELECT_TEXTS.claimFailed);
            void this.reloadClaimedIndexes(chapterId);
        }
    }

    private async reloadClaimedIndexes(chapterId: number): Promise<void> {
        const revision = this.loadRevision;
        const claimed = await this.rewards.fetchClaimedIndexes(chapterId, this);
        if (!this.alive || revision !== this.loadRevision || !claimed) return;
        this.rows = withChapterClaimedIndexes(this.rows, chapterId, claimed);
        this.refreshChapterRow(chapterId);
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