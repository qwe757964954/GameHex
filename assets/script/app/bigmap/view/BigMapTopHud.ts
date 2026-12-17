import { _decorator, Button, Component, Label, Node, Sprite, type SpriteFrame } from 'cc';
import { type IBigMapViewState, BigMapMode } from '../application/BigMapViewState';
import { MainResBar } from '../../main/MainResBar';
import { BigMapResourceFeedback } from './BigMapResourceFeedback';
import { buildBigMapTopHudView } from './BigMapTopHudTypes';

const { ccclass, property } = _decorator;

@ccclass('BigMapTopHud')
export class BigMapTopHud extends Component {
    @property({ type: MainResBar, tooltip: 'PlayerCard：玩家卡（头像/昵称/等级/经验/战力），复用主界面 CmdRole 数据链' })
    private playerCard: MainResBar = null!;

    @property({ type: Node, tooltip: 'QueueCard：基地模式的建造队列卡；世界模式隐藏' })
    private queueCard: Node = null!;

    @property({ type: Button, tooltip: 'QueueButton：基地建造队列按钮（点击呼出/收起底部建造面板）' })
    private queueButton: Button = null!;

    @property({ type: Label, tooltip: 'QueueBuildValue：建造队列摘要（忙/已解锁）' })
    private buildQueueValue: Label = null!;

    @property({ type: Label, tooltip: 'QueueResearchValue：研究队列占位（大地图暂无研究业务）' })
    private researchQueueValue: Label = null!;

    @property({ type: [Sprite], tooltip: '5 个资源图标，顺序 = 粮/木/铁/金币/行动力' })
    private resourceIcons: Sprite[] = [];

    @property({ type: [Label], tooltip: '5 个资源数值，顺序 = 粮/木/铁/金币/行动力' })
    private resourceValues: Label[] = [];

    @property({ type: [Node], tooltip: 'CoinPanel / CoinIcon / CoinValue（CoinPlus 永久隐藏）' })
    private coinNodes: Node[] = [];

    @property({ type: [Node], tooltip: 'GrainPlus / WoodPlus / IronPlus / StaminaPlus' })
    private plusNodes: Node[] = [];

    private readonly feedback: BigMapResourceFeedback[] = [];

    onLoad(): void {
        for (let index = 0; index < this.resourceIcons.length; index += 1) {
            const icon = this.resourceIcons[index];
            if (!icon) continue;

            icon.trim = false;
            icon.sizeMode = Sprite.SizeMode.CUSTOM;
        }
        for (let index = 0; index < this.resourceValues.length; index += 1) {
            const label = this.resourceValues[index];
            if (label) this.feedback.push(new BigMapResourceFeedback(label));
        }
    }

    onDisable(): void {
        for (const item of this.feedback) item.cancel();
    }

    render(data: IBigMapViewState): void {
        const view = buildBigMapTopHudView(data.resources, data.queues, data.actionRecoverSeconds);
        for (let index = 0; index < this.resourceValues.length; index += 1) {
            const label = this.resourceValues[index];
            const slot = view.slots[index];
            if (!label || !slot) continue;
            const feedback = this.feedback[index];
            if (feedback && feedback.sync(slot.source)) continue;
            label.string = slot.text;
        }
        this.buildQueueValue.string = view.buildQueueText;
        this.researchQueueValue.string = view.researchQueueText;

        const base = data.ui.mode === BigMapMode.Base;

        for (const node of this.coinNodes) node.active = !base;
        for (const node of this.plusNodes) node.active = base;
        this.queueCard.active = base;
    }

    step(dt: number): boolean {
        let busy = false;
        for (const item of this.feedback) {
            if (item.step(dt)) busy = true;
        }
        return busy;
    }

    setPlayerPortrait(frame: SpriteFrame | null): void {
        this.playerCard.setPortraitFrame(frame);
    }

    get queueCardButton(): Button {
        return this.queueButton ?? this.queueCard?.getComponent(Button) ?? null!;
    }
}
