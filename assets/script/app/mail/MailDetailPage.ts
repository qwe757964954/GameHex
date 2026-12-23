import { _decorator, Button, Label, Node, SpriteFrame, UITransform } from 'cc';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { PanelHeader } from '../common/PanelHeader';
import { toIdString, NetRequestStatus } from '../net/RequestGuard';
import { mailRewardIconRef, mailStampVisible } from './MailArt';
import { MailRewardSlot } from './MailRewardSlot';
import { IMailRepository, mailRepository } from './MailRepository';
import {
    detailButtonText,
    IMailDetail,
    MAIL_CONTENT_HEIGHT_NO_REWARD,
    MAIL_CONTENT_HEIGHT_WITH_REWARD,
    MAIL_LETTER_HEIGHT_NO_REWARD,
    MAIL_LETTER_HEIGHT_WITH_REWARD,
    MAIL_LETTER_WIDTH,
    MAIL_REWARD_SLOT_COUNT,
    MAIL_STATE_READ,
    MAIL_STATE_TAKEN,
    mailRemainOf,
    plainMailContent,
} from './MailTable';
import { formatText, MAIL_TEXTS } from './MailTexts';

const { ccclass, property } = _decorator;

interface IMailRewardArt {
    readonly icon: SpriteFrame | null;
    readonly amount: number;
}

@ccclass('MailDetailPage')
export class MailDetailPage extends PopupBase {
    static prefabPath = 'ui/Mail/MailDetail';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 面板标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Label, tooltip: 'MailTitle：邮件标题' })
    titleLabel: Label = null!;

    @property({ type: Node, tooltip: 'ContentView：正文（无奖励时拉高）' })
    contentNode: Node = null!;

    @property({ type: Label, tooltip: 'ContentView 上的 cc.Label：正文' })
    contentLabel: Label = null!;

    @property({ type: Node, tooltip: 'LetterPaper：信纸底框（无奖励时拉高）' })
    letterPaper: Node = null!;

    @property({ type: Label, tooltip: 'SenderLabel：发件人' })
    senderLabel: Label = null!;

    @property({ type: Label, tooltip: 'RemainLabel：剩余有效期' })
    remainLabel: Label = null!;

    @property({ type: Node, tooltip: 'AttachTitle：邮件附件分隔标题（有奖励才显示）' })
    attachTitle: Node = null!;

    @property({ type: Node, tooltip: 'RewardBox：奖励底框（有奖励才显示）' })
    rewardBox: Node = null!;

    @property({ type: VirtualScrollView, tooltip: 'RewardList：奖励横向列表' })
    rewardList: VirtualScrollView = null!;

    @property({ type: Button, tooltip: 'TakeBtn：领取 / 删除' })
    takeButton: Button = null!;

    @property({ type: Label, tooltip: 'TakeBtn/Label：按钮文案' })
    takeLabel: Label = null!;

    @property({ type: Node, tooltip: 'TakenStamp：「已领取」印章' })
    takenStamp: Node = null!;

    private repo: IMailRepository = mailRepository;
    private detail: IMailDetail | null = null;
    private busy = false;
    private rewardFrames: readonly IMailRewardArt[] = [];

    setRepository(repository: IMailRepository): void {
        this.repo = repository;
    }

    get currentDetail(): IMailDetail | null {
        return this.detail;
    }

    protected onInit(): void {
        this.header.setTitle(MAIL_TEXTS.detailTitle);
        this.titleLabel.string = '';
        this.header.bindClose(() => this.onCloseClick());
        this.takeButton.node.on(Button.EventType.CLICK, this.onTakeOrDelete, this);

        this.rewardList.renderItemFn = (node, index) => this.renderRewardSlot(node, index);
    }

    protected async onOpen(userData?: any): Promise<void> {
        const mailId = toIdString(userData?.id);
        if (!mailId) {
            console.warn('[Mail] 详情弹窗没拿到邮件 id');
            this.close();
            return;
        }
        await this.loadDetail(mailId);
    }

    private async loadDetail(mailId: string): Promise<void> {
        const outcome = await this.repo.readMail(mailId, this);
        if (!this.isValid) return;
        if (outcome.result !== NetRequestStatus.Ok || !outcome.detail) {
            const offline = outcome.result === NetRequestStatus.Offline;
            FW.showTip(offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
            this.close();
            return;
        }
        const detail = outcome.detail;
        this.detail = detail;

        const snapshot = await this.repo.load(this);
        if (!this.isValid) return;

        await this.loadRewardArt(detail, snapshot.items, snapshot.resources);
        if (!this.isValid) return;

        this.present(detail, snapshot.config.validDays, snapshot.now);
    }

    private async loadRewardArt(
        detail: IMailDetail,
        items: Parameters<typeof mailRewardIconRef>[1],
        resources: Parameters<typeof mailRewardIconRef>[2],
    ): Promise<void> {
        const out = await Promise.all(detail.rewards.map(async (reward) => {
            const ref = mailRewardIconRef(reward.resId, items, resources);
            if (!ref) console.warn(`[Mail] 奖励图标解析不出：resId=${reward.resId}`);
            const icon = ref ? await loadArt(ref.name, ref.root) : null;
            return { icon, amount: reward.number } as IMailRewardArt;
        }));
        this.rewardFrames = out;
    }

    private present(detail: IMailDetail, validDays: number, nowMs: number): void {
        this.titleLabel.string = detail.title;
        this.contentLabel.string = plainMailContent(detail.content);
        this.senderLabel.string = MAIL_TEXTS.sender;
        const remain = mailRemainOf(detail.sendTime, nowMs, validDays);
        this.remainLabel.string = formatText(MAIL_TEXTS.templates.remainDetail, remain.days, remain.hours);
        this.takeLabel.string = detailButtonText(detail.take, MAIL_TEXTS.buttons.take, MAIL_TEXTS.buttons.delete);
        this.takenStamp.active = mailStampVisible(detail.take ? MAIL_STATE_TAKEN : MAIL_STATE_READ);

        const count = detail.rewards.length;
        const hasReward = count > 0;
        this.applyContentHeight(hasReward);

        this.attachTitle.active = hasReward;
        this.rewardBox.active = hasReward;
        if (!hasReward) return;

        if (count > MAIL_REWARD_SLOT_COUNT) {
            console.warn(`[Mail] 奖励 ${count} 项，超过预摆的 ${MAIL_REWARD_SLOT_COUNT} 格（横向可拖，不截断）`);
        }

        this.rewardList.refreshList(count);
    }

    private renderRewardSlot(node: Node, index: number): void {
        const frames = this.rewardFrames[index];
        if (!frames) return;
        const slot = node.getComponent(MailRewardSlot);
        if (!slot) return;
        slot.render(frames.icon, frames.amount);
    }

    private applyContentHeight(hasReward: boolean): void {
        const contentHeight = hasReward ? MAIL_CONTENT_HEIGHT_WITH_REWARD : MAIL_CONTENT_HEIGHT_NO_REWARD;
        const letterHeight = hasReward ? MAIL_LETTER_HEIGHT_WITH_REWARD : MAIL_LETTER_HEIGHT_NO_REWARD;

        const contentUt = this.contentNode.getComponent(UITransform);
        contentUt.setContentSize(contentUt.contentSize.width, contentHeight);

        const letterUt = this.letterPaper.getComponent(UITransform);
        letterUt.setContentSize(MAIL_LETTER_WIDTH, letterHeight);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private async onTakeOrDelete(): Promise<void> {
        const detail = this.detail;
        if (!detail || this.busy) return;
        this.busy = true;
        try {
            if (detail.take) {
                const result = await this.repo.deleteMails([detail.id], this);
                if (!this.isValid) return;
                if (result !== NetRequestStatus.Ok) {
                    FW.showTip(result === NetRequestStatus.Offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
                    return;
                }
                FW.showTip(MAIL_TEXTS.tips.deleteOk);
            } else {
                const outcome = await this.repo.takeRewards([detail.id], this);
                if (!this.isValid) return;
                if (outcome.result !== NetRequestStatus.Ok) {
                    FW.showTip(outcome.result === NetRequestStatus.Offline ? MAIL_TEXTS.tips.offline : MAIL_TEXTS.tips.requestFailed);
                    return;
                }
                FW.showTip(MAIL_TEXTS.tips.takeOk);
            }
            this.close();
        } finally {
            this.busy = false;
        }
    }
}