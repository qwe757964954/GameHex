/**
 * 邮件详情弹窗：正文用多行 Label（长文本不做滚动列表）。
 * 有奖励时正文高 400，无奖励时拉到 580；奖励走横向虚拟列表，按钮按领取状态显示「领取 / 删除」。
 */

import { _decorator, Button, Label, Node, SpriteFrame, UITransform } from 'cc';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { PanelHeader } from '../common/PanelHeader';
import { toIdString } from '../net/RequestGuard';
import { MAIL_QUALITY_FRAME_ROOT, mailRewardIconRef, qualityFrameName } from './MailArt';
import { MailRewardSlot } from './MailRewardSlot';
import { IMailRepository, mailRepository } from './MailRepository';
import {
    detailButtonText,
    IMailDetail,
    MAIL_CONTENT_HEIGHT_NO_REWARD,
    MAIL_CONTENT_HEIGHT_WITH_REWARD,
    MAIL_REWARD_SLOT_COUNT,
    plainMailContent,
} from './MailTable';
import { MAIL_TEXTS } from './MailTexts';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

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

    @property({ type: Node, tooltip: 'RewardBox：奖励底框（有奖励才显示）' })
    rewardBox: Node = null!;

    /** `RewardBox/RewardList`：横向虚拟列表，item 模板为 `content/RewardSlotTemplate`（挂 `MailRewardSlot`）。 */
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
    /** 每格预取的 [品质框, 图标]，`renderItemFn` 按 index 同步取用。 */
    private rewardFrames: readonly (readonly [SpriteFrame | null, SpriteFrame | null])[] = [];

    /** 测试 / 探针注入替身 Repository。 */
    setRepository(repository: IMailRepository): void {
        this.repo = repository;
    }

    /** 当前详情（探针用）。 */
    get currentDetail(): IMailDetail | null {
        return this.detail;
    }

    // PopupBase 生命周期

    protected onInit(): void {
        this.header.setTitle(MAIL_TEXTS.detailTitle);
        this.titleLabel.string = '';
        this.header.bindClose(() => this.onCloseClick());
        this.takeButton.node.on(Button.EventType.CLICK, this.onTakeOrDelete, this);

        // 属性赋值而非事件订阅；onInit 只执行一次，直接绑。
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

    // 数据 → 界面

    private async loadDetail(mailId: string): Promise<void> {
        // 先读详情（服务端顺带标记已读），再取表索引（已拉过列表时 load() 不再发包）
        const detail = await this.repo.readMail(mailId, this);
        if (!this.isValid) return;
        if (!detail) {
            FW.showTip(MAIL_TEXTS.tips.requestFailed);
            this.close();
            return;
        }
        this.detail = detail;

        const snapshot = await this.repo.load(this);
        if (!this.isValid) return;

        await this.loadRewardArt(detail, snapshot.items, snapshot.resources);
        if (!this.isValid) return;

        this.present(detail);
    }

    /**
     * 全量预取每格要用的品质框与图标。
     * `renderItemFn` 是同步回调，图必须先取完再铺，否则会闪上一帧的图（`loadArt` 自带缓存）。
     */
    private async loadRewardArt(
        detail: IMailDetail,
        items: Parameters<typeof mailRewardIconRef>[1],
        resources: Parameters<typeof mailRewardIconRef>[2],
    ): Promise<void> {
        const out: (readonly [SpriteFrame | null, SpriteFrame | null])[] = [];
        for (const reward of detail.rewards) {
            const quality = await loadArt(qualityFrameName(reward.quality), MAIL_QUALITY_FRAME_ROOT);
            const ref = mailRewardIconRef(reward.resId, items, resources);
            const icon = ref ? await loadArt(ref.name, ref.root) : null;
            if (!ref) console.warn(`[Mail] 奖励图标解析不出：resId=${reward.resId}（该格只剩品质框）`);
            out.push([quality, icon]);
        }
        this.rewardFrames = out;
    }

    private present(detail: IMailDetail): void {
        this.titleLabel.string = detail.title;
        this.contentLabel.string = plainMailContent(detail.content);
        this.takeLabel.string = detailButtonText(detail.take, MAIL_TEXTS.buttons.take, MAIL_TEXTS.buttons.delete);
        this.takenStamp.active = detail.take;

        const count = detail.rewards.length;
        const hasReward = count > 0;
        this.applyContentHeight(hasReward);

        // RewardBox 出厂 active=false；激活后列表会在首次 start() 时铺上待处理条数。
        this.rewardBox.active = hasReward;
        if (!hasReward) return;

        // 超过 FGUI 预摆的 8 格只告警：横向可拖，不截断。
        if (count > MAIL_REWARD_SLOT_COUNT) {
            console.warn(`[Mail] 奖励 ${count} 项，超过 FGUI 预摆的 ${MAIL_REWARD_SLOT_COUNT} 格（横向可拖，不截断）`);
        }

        this.rewardList.refreshList(count);
    }

    /** 列表 item 回调：index 限定在 [0, count)，直接取预取好的两张图；`MailRewardSlot` 由模板保证存在。 */
    private renderRewardSlot(node: Node, index: number): void {
        const frames = this.rewardFrames[index];
        node.getComponent(MailRewardSlot).render(frames[0], frames[1]);
    }

    /** 正文框高度：有奖励 400、无奖励 580（FGUI `gearSize` 两页）。 */
    private applyContentHeight(hasReward: boolean): void {
        const ut = this.contentNode.getComponent(UITransform);
        ut.setContentSize(
            ut.contentSize.width,
            hasReward ? MAIL_CONTENT_HEIGHT_WITH_REWARD : MAIL_CONTENT_HEIGHT_NO_REWARD,
        );
    }

    // 交互

    private onCloseClick(): void {
        this.closeByButton();
    }

    /** 已领取 ⇒ 删除；未领取 ⇒ 领取。成功后关窗（老端 `closeUI()`）。 */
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
