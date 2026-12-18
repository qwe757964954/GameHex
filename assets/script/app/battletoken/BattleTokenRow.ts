import { _decorator, CCInteger, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { BT_ART_NAMES, btSpriteType } from './BattleTokenArt';
import { jointState, rewardSlotState, type ILevelRow, type IPlanRow } from './BattleTokenTable';
import { BattleTokenRewardSlot } from './BattleTokenRewardSlot';

const { ccclass, property } = _decorator;

export interface IRowContext {
    readonly rows: readonly ILevelRow[];
    readonly plans: readonly IPlanRow[];
    readonly level: number;
    readonly opened: readonly boolean[];
    readonly takenLevels: readonly (readonly number[] | null)[];
    readonly qualityOf: (resId: number) => number;
    readonly iconOf: (resId: number) => SpriteFrame | null;
    readonly frameOf: (quality: number) => SpriteFrame | null;
    readonly onTake: (order: number, index: number, resId: number) => void;
}

@ccclass('BattleTokenRow')
export class BattleTokenRow extends Component {
    @property({ type: Sprite, tooltip: '行底板（三方案 bt_row_bg_3 / 两方案 bt_row_bg_2，生成器写入）' })
    background: Sprite = null!;

    @property({ type: [BattleTokenRewardSlot], tooltip: '奖励格（三方案 3 个 / 两方案 2 个）' })
    slots: BattleTokenRewardSlot[] = [];

    @property({ type: Node, tooltip: '上方连接段容器（FGUI group n105「头」）' })
    lineTop: Node = null!;

    @property({ type: Sprite, tooltip: '上方连接段的填充（FGUI n104「上」）' })
    lineTopFill: Sprite = null!;

    @property({ type: Node, tooltip: '下方连接段容器（FGUI group n102「尾」）' })
    lineBottom: Node = null!;

    @property({ type: Sprite, tooltip: '下方连接段的填充（FGUI n98「下」）' })
    lineBottomFill: Sprite = null!;

    @property({ type: Label, tooltip: '等级数字（FGUI 文本_等级）' })
    levelLabel: Label = null!;

    @property({ type: CCInteger, tooltip: '格子数：3 = 三方案模板，2 = 两方案模板' })
    slotCount = 3;

    @property({ type: SpriteFrame, tooltip: '行底板图（生成器写入）' })
    backgroundFrame: SpriteFrame = null!;

    render(index: number, ctx: IRowContext): void {
        const row = ctx.rows[index];
        if (!row) {
            this.node.active = false;
            return;
        }
        this.node.active = true;

        const joints = jointState(index, row.max, ctx.level);
        this.lineTop.active = joints.topExist;
        this.lineTopFill.type = btSpriteType(BT_ART_NAMES.lineFill);
        this.lineTopFill.node.active = joints.topLit;
        this.lineBottom.active = joints.bottomExist;
        this.lineBottomFill.type = btSpriteType(BT_ART_NAMES.lineFill);
        this.lineBottomFill.node.active = joints.bottomLit;
        this.levelLabel.string = `${index + 1}`;

        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            if (!slot) continue;
            if (i >= this.slotCount || i >= row.resIds.length) {
                slot.hide();
                continue;
            }
            slot.node.active = true;

            const resId = row.resIds[i];
            const opened = !!ctx.opened[i];
            const taken = ctx.takenLevels[i] ?? null;
            const state = rewardSlotState(opened, taken, ctx.level, index);

            const quality = ctx.qualityOf(resId);
            slot.render(
                state,
                ctx.frameOf(quality),
                ctx.iconOf(resId),
            );
            slot.bindTake(state.canTake ? () => ctx.onTake(i + 1, index, ctx.plans[i]?.resId ?? 0) : null);
        }
    }
}
