import { _decorator, Button, Component, Label, Node, type SpriteFrame } from 'cc';
import { type IBigMapViewState, BigMapMode } from '../application/BigMapViewState';
import { HudTopBar } from '../../common/HudTopBar';
import type { IResBarEntry } from '../../common/ResBar';
import { BigMapResType } from '../model/BigMapTypes';
import { buildBigMapTopHudView, formatBigMapResourceAmount } from './BigMapTopHudTypes';

const { ccclass, property } = _decorator;

/** 槽位顺序（Res0..Res4）：大地图顶栏 2 列网格 = 粮 木 / 铁 行动力 / 金币（金币格仅世界模式显示） */
const SLOT_RES_TYPES: readonly BigMapResType[] = Object.freeze([
    BigMapResType.Grain,
    BigMapResType.Wood,
    BigMapResType.Iron,
    BigMapResType.Stamina,
    BigMapResType.Coin,
]);

@ccclass('BigMapTopHud')
export class BigMapTopHud extends Component {
    @property({ type: HudTopBar, tooltip: 'HudTopBar：玩家卡 + 资源栏公共件（与领地页顶栏同一份 prefab，本页只改实例覆写）' })
    private hudTopBar: HudTopBar = null!;

    @property({ type: Node, tooltip: 'QueueCard：基地模式的建造队列卡；世界模式隐藏' })
    private queueCard: Node = null!;

    @property({ type: Button, tooltip: 'QueueButton：基地建造队列按钮（点击呼出/收起底部建造面板）' })
    private queueButton: Button = null!;

    @property({ type: Label, tooltip: 'QueueBuildValue：建造队列摘要（忙/已解锁）' })
    private buildQueueValue: Label = null!;

    @property({ type: Label, tooltip: 'QueueResearchValue：研究队列占位（大地图暂无研究业务）' })
    private researchQueueValue: Label = null!;

    render(data: IBigMapViewState): void {
        const view = buildBigMapTopHudView(data.resources, data.queues, data.actionRecoverSeconds);
        const base = data.ui.mode === BigMapMode.Base;
        this.hudTopBar.renderEntries(this.buildEntries(view, base));
        this.buildQueueValue.string = view.buildQueueText;
        this.researchQueueValue.string = view.researchQueueText;
        this.queueCard.active = base;
    }

    step(_dt: number): boolean {
        // 数值增减反馈由 ResBar.update 统一心跳驱动，这里不再另起一套
        return false;
    }

    setPlayerPortrait(frame: SpriteFrame | null): void {
        this.hudTopBar.setPortraitFrame(frame);
    }

    get queueCardButton(): Button {
        return this.queueButton ?? this.queueCard?.getComponent(Button) ?? null!;
    }

    private buildEntries(view: ReturnType<typeof buildBigMapTopHudView>, base: boolean): IResBarEntry[] {
        const entries: IResBarEntry[] = [];
        for (const type of SLOT_RES_TYPES) {
            if (base && type === BigMapResType.Coin) continue;
            const slot = view.slots.find((item) => item.type === type) ?? null;
            const source = slot ? slot.source : null;
            const known = source !== null && source.amountKnown !== false;
            const stamina = type === BigMapResType.Stamina;
            const cap = known && stamina && Number.isFinite(source.cap) ? Math.floor(source.cap) : Number.NaN;
            entries.push({
                key: type,
                amount: known ? Math.floor(source.amount) : 0,
                cap,
                valueText: slot ? slot.text : '—',
                amountKnown: known,
                showPlus: base,
                formatAmount: known
                    ? (value: number, valueCap: number): string => formatBigMapResourceAmount(value)
                        + (stamina && Number.isFinite(valueCap) ? `/${Math.floor(valueCap)}` : '')
                    : undefined,
            });
        }
        return entries;
    }
}