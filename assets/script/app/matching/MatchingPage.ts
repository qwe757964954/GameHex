import { _decorator, Button, Component, game, Label, Node, UIOpacity } from 'cc';
import type { IIconLoader } from '../common/SpriteFrameCache';
import { MatchPlayerItem } from './MatchPlayerItem';
import { matchRevealDelays } from './MatchReveal';
import { MATCH_TEXT, MatchPhase, type MatchPlayerData } from './MatchTypes';
import type { IMatchingViewState } from './MatchingModel';
import { matchingTipOffsetY, matchingTipOpacity, matchingTipProgress, matchingWaveOffset } from './MatchingTimeline';
const { ccclass, property } = _decorator;

const TIP_INTERVAL_SECONDS = 3;

@ccclass('MatchingPage')
export class MatchingPage extends Component {
    @property({ type: Label, tooltip: 'StatusLabel：顶部状态标题' })
    statusLabel: Label = null!;

    @property({
        type: Node,
        tooltip: 'ItemList：展示席位的信息条容器（0 号是我方）',
    })
    itemList: Node = null!;

    @property({ type: Label, tooltip: 'TipText：提示条正文当前页，翻页时淡入淡出与垂直微浮动' })
    tipText: Label = null!;

    @property({ type: Node, tooltip: 'TipArrowL：提示条左箭头，点击切到上一条' })
    tipArrowL: Node = null!;

    @property({ type: Node, tooltip: 'TipArrowR：提示条右箭头，点击切到下一条' })
    tipArrowR: Node = null!;

    @property({ type: UIOpacity, tooltip: 'TipOpacity：提示条文本透明度组件，挂载于 TipText 节点' })
    tipOpacity: UIOpacity = null!;

    private phase: MatchPhase = MatchPhase.Searching;
    private opponents: readonly MatchPlayerData[] = [];
    private itemViews: MatchPlayerItem[] = [];
    private loadIcon: IIconLoader = null!;
    private tips: readonly string[] = [];
    private tipIndex = 0;
    private tipNextAt = 0;
    private tipTransition: { startedAt: number; direction: number; targetIndex: number; switched: boolean } | null = null;
    private waveStartedAt = 0;
    private waveNodes: { node: Node; x: number; y: number }[] = [];
    private revealToken = 0;
    private revealed: boolean[] = [];
    private revealSlots = 0;
    get currentPhase(): MatchPhase { return this.phase; }
    get matchedOpponents(): readonly MatchPlayerData[] { return this.opponents; }
    get tipCount(): number { return this.tips.length; }
    initialize(tips: readonly string[], loader: IIconLoader): void {
        this.tips = tips;
        this.loadIcon = loader;
    }
    protected onLoad(): void {
        this.itemViews = this.itemList.children.map(node => node.getComponent(MatchPlayerItem));
        this.revealed = this.itemViews.map(() => false);
        this.itemViews.forEach((view, index) => {
            view.initialize(this.loadIcon);
            void view.applySlot(index);
        });
        this.tipArrowL.on(Button.EventType.CLICK, this.previousTip, this);
        this.tipArrowR.on(Button.EventType.CLICK, this.nextTip, this);
        this.tipText.node.active = this.tips.length > 0;
        this.tipArrowL.active = this.tipArrowR.active = this.tips.length > 1;
        this.tipText.string = this.tips[0] ?? '';
        this.waveNodes = this.statusLabel.node.children.map(node => ({ node, x: node.position.x, y: node.position.y }));
        this.waveStartedAt = this.frameSeconds();
        this.tipNextAt = this.waveStartedAt + TIP_INTERVAL_SECONDS;
    }
    render(state: IMatchingViewState): void {
        this.phase = state.phase;
        this.opponents = state.opponents;
        this.layout(state.slots);
        this.statusLabel.enabled = state.phase !== MatchPhase.Searching;
        this.statusLabel.string = MATCH_TEXT[state.phase];
        for (const wave of this.waveNodes) {
            wave.node.active = state.phase === MatchPhase.Searching;
            if (state.phase !== MatchPhase.Searching) wave.node.setPosition(wave.x, wave.y, 0);
        }
        void this.itemViews[0].refresh(state.mine);
        if (state.phase !== MatchPhase.Matched) {
            this.revealToken += 1;
            this.revealed = this.itemViews.map(() => false);
            for (let i = 1; i < this.itemViews.length; i++) {
                this.itemViews[i].setSearching(true);
                this.itemViews[i].clear();
            }
            return;
        }
        if (this.revealed.some(Boolean)) {
            for (let i = 1; i < this.itemViews.length; i++) {
                const data = this.opponents[i - 1];
                if (!data) { this.itemViews[i].setSearching(true); continue; }
                if (i > this.revealSlots) { this.revealSlot(i); continue; }
                if (!this.revealed[i]) this.itemViews[i].setSearching(true);
            }
            return;
        }
        this.scheduleReveals();
    }

    private scheduleReveals(): void {
        const token = ++this.revealToken;
        this.revealed = this.itemViews.map(() => false);
        this.revealed[0] = true;
        this.revealSlots = this.opponents.length;
        const delays = matchRevealDelays(this.opponents.length);
        delays.forEach((delay, index) => {
            const slot = index + 1;
            const reveal = (): void => {
                if (token !== this.revealToken) return;
                this.revealSlot(slot);
            };
            if (delay <= 0) reveal();
            else this.scheduleOnce(reveal, delay);
        });
    }

    private revealSlot(slot: number): void {
        const view = this.itemViews[slot];
        const data = this.opponents[slot - 1];
        if (!view || !data) return;
        this.revealed[slot] = true;
        view.setSearching(false);
        void view.refresh(data);
        view.popIn();
    }

    update(): void {
        const now = this.frameSeconds();
        if (this.phase === MatchPhase.Searching) {
            const waves = this.waveNodes;
            for (let index = 0; index < waves.length; index += 1) {
                const wave = waves[index];
                wave.node.setPosition(wave.x, wave.y + matchingWaveOffset(now - this.waveStartedAt, index), 0);
            }
        }
        const transition = this.tipTransition;
        if (transition) {
            const progress = matchingTipProgress(now - transition.startedAt);
            if (progress >= 0.5 && !transition.switched) {
                this.tipIndex = transition.targetIndex;
                this.tipText.string = this.tips[this.tipIndex] ?? '';
                transition.switched = true;
            }
            this.tipOpacity.opacity = matchingTipOpacity(progress);
            this.tipText.node.setPosition(0, matchingTipOffsetY(progress, transition.direction), 0);
            if (progress === 1) {
                this.tipOpacity.opacity = 255;
                this.tipText.node.setPosition(0, 0, 0);
                this.tipTransition = null;
                this.tipNextAt = now + TIP_INTERVAL_SECONDS;
            }
        } else if (this.tips.length > 1 && now >= this.tipNextAt) this.stepTip(1);
    }
    private previousTip(): void {
        this.stepTip(-1);
    }
    private nextTip(): void {
        this.stepTip(1);
    }
    private stepTip(step: number): void {
        if (this.tipTransition || this.tips.length < 2) return;
        const targetIndex = (this.tipIndex + step + this.tips.length) % this.tips.length;
        this.tipTransition = {
            startedAt: this.frameSeconds(),
            direction: step > 0 ? 1 : -1,
            targetIndex,
            switched: false,
        };
    }
    private frameSeconds(): number {
        return game.totalTime / 1000;
    }
    protected onDestroy(): void {
        this.revealToken += 1;
        this.waveNodes = []; this.itemViews = []; this.tipTransition = null;
    }
    private layout(count: number): void {
        const visibleCount = Math.min(this.itemViews.length, count);
        this.itemList.children.forEach((node, index) => {
            node.active = index < visibleCount;
        });
    }

}
