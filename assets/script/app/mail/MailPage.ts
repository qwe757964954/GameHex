import {_decorator, Button, Label, Node, UITransform} from 'cc';
import { loadArt } from '../card/CardLineupIcons';
import { CommonTips } from '../common/CommonTips';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { mailRowIconRef } from './MailArt';
import { type IMailRowArt, MailRow } from './MailRow';
import { IMailSnapshot, IMailRepository, mailRepository } from './MailRepository';
import { MailDetailPage } from './MailDetailPage';
import {
    autoDeleteArgs,
    buildMailRowView,
    IMailRowView,
    MAIL_STATE_READ,
    MAIL_STATE_UNREAD,
    pickDeletableIds,
    pickTakeIds,
} from './MailTable';
import {
    formatText,
    MAIL_TEXTS,
} from './MailTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('MailPage')
export class MailPage extends PopupBase {
    static prefabPath = 'ui/Mail/Mail';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'RowView：邮件列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    @property({ type: UITransform, tooltip: 'RowView：邮件列表视口' })
    scrollViewport: UITransform = null!;

    @property({ type: UITransform, tooltip: 'RowView/content：邮件列表内容' })
    scrollContent: UITransform = null!;

    @property({ type: UITransform, tooltip: 'ListBg/ScrollTrack：滚动条轨道' })
    scrollTrack: UITransform = null!;

    @property({ type: UITransform, tooltip: 'ScrollTrack/ScrollThumb：滚动条滑块' })
    scrollThumb: UITransform = null!;

    @property({ type: Button, tooltip: 'BatchRemoveBtn：一键删除' })
    batchRemoveButton: Button = null!;

    @property({ type: Label, tooltip: 'BatchRemoveBtn/Label：文案' })
    batchRemoveLabel: Label = null!;

    @property({ type: Button, tooltip: 'GetOneKeyBtn：一键领取' })
    getOneKeyButton: Button = null!;

    @property({ type: Label, tooltip: 'GetOneKeyBtn/Label：文案' })
    getOneKeyLabel: Label = null!;

    @property({ type: Label, tooltip: 'EmptyLabel：邮箱内没有任何信件' })
    emptyLabel: Label = null!;

    @property({ type: Label, tooltip: 'AutoDeleteLabel：自动删除提示（带配置占位）' })
    autoDeleteLabel: Label = null!;

    @property({ type: Label, tooltip: 'MailBanner/BannerSub：收件箱摘要（共 N 封 · M 封可领取）' })
    bannerSubLabel: Label = null!;

    @property({ type: Node, tooltip: 'MailBanner/UnreadChip：未读药丸（未读为 0 时隐藏）' })
    unreadChip: Node = null!;

    @property({ type: Label, tooltip: 'MailBanner/UnreadChipLabel：未读数' })
    unreadChipLabel: Label = null!;

    private repo: IMailRepository = mailRepository;

    private snapshot: IMailSnapshot | null = null;
    private rows: IMailRowView[] = [];
    private rowArt: IMailRowArt = { unread: null, read: null };
    private busy = false;
    private reloadPending = false;
    private acting = false;

    setRepository(repository: IMailRepository): void {
        this.repo = repository;
    }

    protected onInit(): void {
        this.header.setTitle(MAIL_TEXTS.title);
        this.batchRemoveLabel.string = MAIL_TEXTS.buttons.deleteOneKey;
        this.getOneKeyLabel.string = MAIL_TEXTS.buttons.takeOneKey;
        this.emptyLabel.string = MAIL_TEXTS.empty;
        this.header.bindClose(() => this.onCloseClick());
        this.batchRemoveButton.node.on(Button.EventType.CLICK, this.onBatchRemove, this);
        this.getOneKeyButton.node.on(Button.EventType.CLICK, this.onGetOneKey, this);

        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.scrollContent.node.on(Node.EventType.TRANSFORM_CHANGED, this.updateScrollThumb, this);
        this.scrollContent.node.on(Node.EventType.SIZE_CHANGED, this.updateScrollThumb, this);
        this.scrollViewport.node.on(Node.EventType.SIZE_CHANGED, this.updateScrollThumb, this);
    }

    private updateScrollThumb(): void {
        const viewportHeight = this.scrollViewport.height;
        const contentHeight = this.scrollContent.height;
        const trackHeight = this.scrollTrack.height;
        const range = Math.max(0, contentHeight - viewportHeight);
        const progress = range > 0 ? Math.min(1, Math.max(0, this.scrollContent.node.position.y / range)) : 0;
        const ratio = contentHeight > 0 ? Math.min(1, viewportHeight / contentHeight) : 1;
        const inset = (this.scrollTrack.width - this.scrollThumb.width) / 2;
        const thumbRange = trackHeight - inset * 2;
        const height = Math.min(thumbRange, Math.max(this.scrollThumb.width * 2, thumbRange * ratio));

        this.scrollThumb.height = height;
        this.scrollThumb.node.setPosition(0, -inset - (thumbRange - height) * progress, 0);
    }

    protected async onViewReady(): Promise<void> {
        await this.reload();
    }

    protected onCover(): void {
        this.node.active = false;
    }

    protected onReveal(): void {
        this.node.active = true;
        void this.reload();
    }

    async reload(): Promise<void> {
        if (this.busy) {
            this.reloadPending = true;
            return;
        }
        this.busy = true;
        try {
            const snapshot = await this.repo.load(this);
            if (!this.isValid) return;
            this.snapshot = snapshot;

            await this.loadRowArt();
            if (!this.isValid) return;

            this.present(snapshot);
            if (snapshot.listStatus !== NetRequestStatus.Ok) {
                FW.showTip(snapshot.listStatus === NetRequestStatus.Offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
            }
        } catch (error) {
            console.error('[Mail] 刷新失败', error);
        } finally {
            this.busy = false;
            if (this.reloadPending) {
                this.reloadPending = false;
                if (this.isValid) void this.reload();
            }
        }
    }

    private async loadRowArt(): Promise<void> {
        if (this.rowArt.unread && this.rowArt.read) return;
        const unreadRef = mailRowIconRef(MAIL_STATE_UNREAD);
        const readRef = mailRowIconRef(MAIL_STATE_READ);
        const [unread, read] = await Promise.all([
            loadArt(unreadRef.name, unreadRef.root),
            loadArt(readRef.name, readRef.root),
        ]);
        this.rowArt = { unread, read };
        if (!unread) console.warn('[Mail] 未读信封图标取不到');
        if (!read) console.warn('[Mail] 已读信封图标取不到');
    }

    private present(snapshot: IMailSnapshot): void {
        const texts = {
            remainingDays: MAIL_TEXTS.templates.remainingDays,
            takenText: MAIL_TEXTS.templates.taken,
            rowStatus: MAIL_TEXTS.templates.rowStatus,
            timeDays: MAIL_TEXTS.time.days,
            timeHours: MAIL_TEXTS.time.hours,
            timeMinutes: MAIL_TEXTS.time.minutes,
            timeJustNow: MAIL_TEXTS.time.justNow,
        };
        const validDays = snapshot.config.validDays;
        this.rows = snapshot.rows.map((row) => buildMailRowView(row, texts, snapshot.now, validDays));

        this.rowList.refreshList(this.rows);
        this.rowList.scrollToTop(false);
        this.updateScrollThumb();

        const loaded = snapshot.listStatus === NetRequestStatus.Ok;
        const empty = loaded && this.rows.length === 0;
        this.emptyLabel.node.active = empty;
        this.autoDeleteLabel.node.active = loaded && !empty;
        this.autoDeleteLabel.string = formatText(MAIL_TEXTS.templates.autoDelete, ...autoDeleteArgs(snapshot.config));

        const total = this.rows.length;
        const takeable = this.rows.filter((row) => row.takeable).length;
        const unread = snapshot.rows.filter((row) => !row.read).length;
        this.bannerSubLabel.string = formatText(MAIL_TEXTS.templates.bannerSub, total, takeable);
        this.unreadChip.active = unread > 0;
        this.unreadChipLabel.string = formatText(MAIL_TEXTS.templates.unread, unread);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(MailRow);
        if (!row) return;
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        row.node.active = true;
        row.onOpen = (id) => this.openDetail(id);
        row.onClaim = (id) => void this.takeOne(id);
        row.render(view, this.rowArt);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private onBatchRemove(): void {
        if (this.acting) return;
        const ids = pickDeletableIds(this.snapshot?.rows ?? []);
        if (ids.length === 0) {
            FW.showTip(MAIL_TEXTS.tips.noDeletable);
            return;
        }
        void CommonTips.open({
            userData: {
                content: MAIL_TEXTS.deleteConfirm.content,
                sureText: MAIL_TEXTS.deleteConfirm.ok,
                cancelText: MAIL_TEXTS.deleteConfirm.cancel,
                onSure: () => {
                    void this.runDelete(ids);
                },
            },
        });
    }

    private async runDelete(ids: readonly string[]): Promise<void> {
        if (this.acting) return;
        this.acting = true;
        try {
            const result = await this.repo.deleteMails(ids, this);
            if (!this.isValid) return;
            if (result === NetRequestStatus.Ok) {
                FW.showTip(MAIL_TEXTS.tips.deleteOk);
                await this.reload();
                return;
            }
            FW.showTip(result === NetRequestStatus.Offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
        } finally {
            this.acting = false;
        }
    }

    private async onGetOneKey(): Promise<void> {
        if (this.acting) return;
        const ids = pickTakeIds(this.snapshot?.rows ?? []);
        if (ids.length === 0) {
            FW.showTip(MAIL_TEXTS.tips.takeNone);
            return;
        }
        this.acting = true;
        try {
            const outcome = await this.repo.takeRewards(ids, this);
            if (!this.isValid) return;
            if (outcome.result !== NetRequestStatus.Ok) {
                FW.showTip(outcome.result === NetRequestStatus.Offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
                return;
            }
            FW.showTip(MAIL_TEXTS.tips.takeOk);
            await this.reload();
        } finally {
            this.acting = false;
        }
    }

    private async takeOne(id: string): Promise<void> {
        if (this.acting) return;
        this.acting = true;
        try {
            const outcome = await this.repo.takeRewards([id], this);
            if (!this.isValid) return;
            if (outcome.result !== NetRequestStatus.Ok) {
                FW.showTip(outcome.result === NetRequestStatus.Offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
                return;
            }
            FW.showTip(MAIL_TEXTS.tips.takeOk);
            await this.reload();
        } finally {
            this.acting = false;
        }
    }

    private openDetail(id: string): void {
        void MailDetailPage.open({
            userData: { id },
            onClose: () => {
                void this.reload();
            },
        });
    }
}
