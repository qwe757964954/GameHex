import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RECHARGE_TEXTS, formatText } from './GiftTexts';
import type { IGiftSlotFrame } from './GiftRewardSlot';
import { RechargeDailyRow, type IRechargeDailyButtonTexts } from './RechargeDailyRow';
import { RechargeDailyStage, RechargeStageState } from './RechargeDailyStage';
import { RechargeProgressBar } from './RechargeProgressBar';
import { RechargeDailyButtonKey } from './RechargeDailyTable';

const { ccclass, property } = _decorator;

export interface IRechargeDailyRowPresent {
    readonly desc: string;
    readonly days: number;
    readonly buttonKey: RechargeDailyButtonKey;
    readonly currentCoin: number;
    readonly targetCoin: number;
    readonly slots: readonly IGiftSlotFrame[];
}

export interface IRechargeDailyStagePresent {
    readonly days: number;
    readonly label: string;
    readonly state: RechargeStageState;
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

export interface IRechargeDailyPresentData {
    readonly rounds: readonly number[];
    readonly selectedRound: number;
    readonly roundLabels: ReadonlyMap<number, string>;
    readonly accProgress: number;
    readonly accTotal: number;
    readonly stages: readonly IRechargeDailyStagePresent[];
    readonly rows: readonly IRechargeDailyRowPresent[];
}

@ccclass('RechargeDailyView')
export class RechargeDailyView extends Component {
    @property({ type: [Node], tooltip: 'Tab60/Tab300：两个档位页签（按 x 排序）' })
    roundTabs: Node[] = [];

    @property({ type: RechargeProgressBar, tooltip: 'DailyTopProgress：顶部累计进度条' })
    topProgress: RechargeProgressBar = null!;

    @property({ type: [RechargeDailyStage], tooltip: 'Reward0/1/2：顶部三个累计阶段格' })
    stages: RechargeDailyStage[] = [];

    @property({ type: VirtualScrollView, tooltip: 'List：每日行列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    onSwitchRound: ((round: number) => void) | null = null;

    onClaimDay: ((round: number, day: number) => void) | null = null;

    onClaimAcc: ((round: number, day: number) => void) | null = null;

    onGoto: ((round: number) => void) | null = null;

    private rowViews: IRechargeDailyRowPresent[] = [];

    private stageViews: readonly IRechargeDailyStagePresent[] = [];

    private rounds: readonly number[] = [];

    private selectedRound = 0;

    private tabOnFrame: SpriteFrame | null = null;

    private tabOffFrame: SpriteFrame | null = null;

    protected onLoad(): void {
        this.captureTabFrames();
        const tabs = this.tabs;
        for (let index = 0; index < tabs.length; index++) {
            tabs[index].on(Button.EventType.CLICK, this.onTabButtonClick, this);
        }

        for (let index = 0; index < this.stages.length; index++) {
            this.stages[index].onAction = () => this.emitClaimAcc(index);
        }
        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    present(data: IRechargeDailyPresentData): void {
        this.presentRounds(data);
        this.presentTop(data);
        this.presentStages(data.stages);
        this.presentRows(data.rows);
    }

    private get tabs(): Node[] {
        return this.roundTabs.slice().sort((a, b) => a.position.x - b.position.x);
    }

    private captureTabFrames(): void {
        const tabs = this.tabs;
        this.tabOnFrame = tabs[0]?.getComponent(Sprite)?.spriteFrame ?? null;
        this.tabOffFrame = tabs[1]?.getComponent(Sprite)?.spriteFrame ?? null;
    }

    private presentRounds(data: IRechargeDailyPresentData): void {
        this.rounds = data.rounds;
        this.selectedRound = data.selectedRound;
        const tabs = this.tabs;
        for (let index = 0; index < tabs.length; index++) {
            const round = data.rounds[index];
            const node = tabs[index];
            if (round === undefined) {
                node.active = false;
                continue;
            }
            node.active = true;
            const selected = round === data.selectedRound;
            const sprite = node.getComponent(Sprite);
            const frame = selected ? this.tabOnFrame : this.tabOffFrame;
            if (sprite && frame) sprite.spriteFrame = frame;
            const label = node.getChildByName('Label')?.getComponent(Label);
            if (label) label.string = data.roundLabels.get(round) ?? '';
        }
    }

    private onTabButtonClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const index = this.tabs.indexOf(node);
        if (index >= 0) this.emitSwitch(index);
    }

    private emitSwitch(index: number): void {
        const round = this.rounds[index];
        if (round === undefined || round === this.selectedRound) return;
        this.onSwitchRound?.(round);
    }

    private presentTop(data: IRechargeDailyPresentData): void {
        this.topProgress.render(data.accProgress, data.accTotal);
    }

    private presentStages(stages: readonly IRechargeDailyStagePresent[]): void {
        this.stageViews = Array.from(stages);
        for (let index = 0; index < this.stages.length; index++) {
            const view = stages[index];
            if (!view) {
                this.stages[index].hide();
                continue;
            }
            this.stages[index].render(view.label, view.state, view.qualityFrame, view.iconFrame);
        }
    }

    private emitClaimAcc(index: number): void {
        const view = this.stageViews[index];
        if (!view) return;
        if (view.state !== RechargeStageState.Claimable) return;
        this.onClaimAcc?.(this.selectedRound, view.days);
    }

    private presentRows(rows: readonly IRechargeDailyRowPresent[]): void {
        this.rowViews = Array.from(rows);
        this.rowList.refreshList(this.rowViews);
        this.rowList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const view = node.getComponent(RechargeDailyRow);
        view.onAction = () => {
            const row = this.rowViews[index];
            if (!row) return;
            const round = this.selectedRound;
            if (row.buttonKey === RechargeDailyButtonKey.Claim) this.onClaimDay?.(round, row.days);
            else if (row.buttonKey === RechargeDailyButtonKey.Goto) this.onGoto?.(round);
        };

        const row = this.rowViews[index];
        if (!row) {
            view.hide();
            return;
        }
        view.render(
            row.desc,
            row.buttonKey,
            row.currentCoin,
            row.targetCoin,
            RECHARGE_DAILY_BUTTON_TEXTS,
            row.slots,
        );
    }

    static accStageLabel(days: number): string {
        return formatText(RECHARGE_TEXTS.dailyAccDay, days);
    }

    static roundLabel(round: number): string {
        if (round === 1) return RECHARGE_TEXTS.tabDailyRound1;
        if (round === 2) return RECHARGE_TEXTS.tabDailyRound2;
        return '';
    }

    static rowDesc(days: number, targetCoin: number): string {
        return formatText(RECHARGE_TEXTS.dailyRowTitle, days, targetCoin);
    }
}

const RECHARGE_DAILY_BUTTON_TEXTS: IRechargeDailyButtonTexts = {
    locked: RECHARGE_TEXTS.dailyLocked,
    goto: RECHARGE_TEXTS.dailyGoto,
    claim: RECHARGE_TEXTS.btnClaim,
    taken: RECHARGE_TEXTS.taken,
};
