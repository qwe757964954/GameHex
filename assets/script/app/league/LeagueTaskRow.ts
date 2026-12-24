import {_decorator, Button, Component, Label, Node, Sprite, UITransform} from 'cc';
import { RedDot } from '../common/RedDot';
import { RewardItemView } from '../common/RewardItemView';
import type { ILeagueReward, ILeagueTaskRowView } from './LeagueTable';
import { leagueAdPlaybackAvailable } from './LeagueAd';
import { LeagueTaskState } from './LeagueTable';

const { ccclass, property } = _decorator;

/** 行内进度填充满宽（轨道 202 − 左右各 4 内边距）。 */
export const LEAGUE_TASK_ROW_PROGRESS_FULL_WIDTH = 194;

/** 任务奖励数量前缀：效果图是大写 `X`（同 `X10` / `X50`）。 */
export const LEAGUE_TASK_REWARD_COUNT_PREFIX = 'X';

@ccclass('LeagueTaskRow')
export class LeagueTaskRow extends Component {
    @property({ type: Label, tooltip: 'Title：任务名（26px 左对齐）' })
    titleLabel: Label = null!;

    @property({ type: Node, tooltip: 'Reward：公共 RewardItem.prefab 实例（奖励 1，缺位整格隐藏）' })
    rewardItem: Node = null;

    @property({ type: Node, tooltip: 'Reward1：公共 RewardItem.prefab 实例（奖励 2，缺位整格隐藏）' })
    rewardItem1: Node = null;

    @property({ type: Node, tooltip: 'Progress：整条进度（「已领取」页整块不显示）' })
    progressNode: Node = null!;

    @property({ type: Sprite, tooltip: 'Progress/Track/Fill：填充（按 value/max 改宽度）' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'Progress/Track/Label：百分比文案（18px 描边）' })
    progressLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnGet：领取按钮（仅「可领取」页）' })
    getButton: Node = null!;

    @property({ type: Node, tooltip: 'BtnGet/RedDot：可领取红点（与按钮可见性同源）' })
    getRedDot: Node = null!;

    @property({ type: Node, tooltip: 'BtnGo：前往按钮（仅「未完成」页）' })
    goButton: Node = null!;

    @property({ type: Node, tooltip: 'BtnAdv：看广告按钮（仅「未完成」+ 有广告次数 + 广告能力可用）' })
    advButton: Node = null!;

    @property({ type: Node, tooltip: 'DoneTag：整幅「已领取」标（仅「已领取」页）' })
    doneTag: Node = null!;

    onGet: ((view: ILeagueTaskRowView) => void) | null = null;
    onGo: ((view: ILeagueTaskRowView) => void) | null = null;
    onAdv: ((view: ILeagueTaskRowView) => void) | null = null;

    private current: ILeagueTaskRowView | null = null;
    private bound = false;
    private rewardView: RewardItemView | null = null;
    private rewardView1: RewardItemView | null = null;

    protected onLoad(): void {
        this.rewardView = this.rewardItem ? this.rewardItem.getComponent(RewardItemView) : null;
        this.rewardView1 = this.rewardItem1 ? this.rewardItem1.getComponent(RewardItemView) : null;
        this.bind();
    }

    protected onDestroy(): void {
        this.unbind(this.getButton, this.onGetClick);
        this.unbind(this.goButton, this.onGoClick);
        this.unbind(this.advButton, this.onAdvClick);
    }

    get taskResId(): number {
        return this.current?.resId ?? 0;
    }

    render(
        view: ILeagueTaskRowView | null,
        showAd: boolean,
        framePathOf: (resId: number) => string | undefined,
    ): void {
        this.current = view;

        if (!view) {
            this.hide();
            return;
        }

        this.titleLabel.string = view.title;

        const canReward = view.state === LeagueTaskState.CanReward;
        const undone = view.state === LeagueTaskState.Undone;
        const rewarded = view.state === LeagueTaskState.Rewarded;

        const reward = view.rewards[0] ?? null;
        const reward1 = view.rewards[1] ?? null;
        this.renderReward(this.rewardItem, this.rewardView, reward, reward ? framePathOf(reward.resId) : undefined);
        this.renderReward(this.rewardItem1, this.rewardView1, reward1, reward1 ? framePathOf(reward1.resId) : undefined);

        this.applyProgress(view.value, view.maxValue, view.percentText);

        this.getButton.active = canReward;
        this.goButton.active = undone;
        this.advButton.active = undone && showAd && leagueAdPlaybackAvailable;
        this.doneTag.active = rewarded;
        this.progressNode.active = !rewarded;

        const dot = this.getRedDot ? this.getRedDot.getComponent(RedDot) : null;
        if (dot) dot.setRedDot(canReward ? 1 : 0);
        else this.getRedDot.active = canReward;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }

    private renderReward(slot: Node | null, item: RewardItemView | null, reward: ILeagueReward | null, framePath: string | undefined): void {
        if (!slot) return;
        if (!reward) {
            slot.active = false;
            return;
        }
        slot.active = true;
        if (!item) return;
        const amount = Number.isFinite(reward.number) ? Math.trunc(reward.number) : 0;
        item.render({
            resId: reward.resId,
            amount,
            amountText: amount > 0 ? `${LEAGUE_TASK_REWARD_COUNT_PREFIX}${amount}` : '',
            framePath,
        });
    }

    private applyProgress(value: number, maxValue: number, percentText: string): void {
        this.progressLabel.string = percentText;
        const uit = this.progressFill.node.getComponent(UITransform);
        const ratio = maxValue > 0 ? Math.max(0, Math.min(1, value / maxValue)) : 0;
        uit.setContentSize(Math.max(LEAGUE_TASK_ROW_PROGRESS_FULL_WIDTH * ratio, 1), uit.contentSize.height);
    }

    private bind(): void {
        if (this.bound) return;
        this.bound = true;
        this.wire(this.getButton, this.onGetClick, 'BtnGet');
        this.wire(this.goButton, this.onGoClick, 'BtnGo');
        this.wire(this.advButton, this.onAdvClick, 'BtnAdv');
    }

    private wire(node: Node | null, handler: () => void, label: string): void {
        if (!node) {
            console.warn(`[LeagueTaskRow] ${label} 缺失，点击不会生效`);
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn(`[LeagueTaskRow] ${label} 缺少 cc.Button，点击不会生效`);
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private unbind(node: Node | null, handler: () => void): void {
        if (!node || !node.isValid) return;
        const button = node.getComponent(Button);
        if (button) button.node.off(Button.EventType.CLICK, handler, this);
    }

    private readonly onGetClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onGet) this.onGet(view);
    };

    private readonly onGoClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onGo) this.onGo(view);
    };

    private readonly onAdvClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onAdv) this.onAdv(view);
    };
}