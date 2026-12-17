import { _decorator, CCFloat, CCInteger, Component, Label, Sprite, SpriteFrame, UITransform } from 'cc';
import type { ZCGuideEntry, ZCGuideParams, ZCGuideReward } from '../model/ZCGuideConfig';
import { ZC_GUIDE_RARITY_COLORS } from '../view/ZCTheme';

const { ccclass, property } = _decorator;

function formatRate(rate: number): string {
    return String(Math.round(rate * 100) / 100);
}

interface ZCRewardGrid {

    readonly columnX: readonly number[];

    readonly rowPitch: number;

    readonly centerY: number;

    readonly rowCount: number;

    readonly lineHeight: number;
}

@ccclass('ZCGuideItem')
export class ZCGuideItem extends Component {
    @property({ type: Label, group: '标题', tooltip: 'TitleLab：卡片标题，如「获得一座金矿」' })
    titleLabel: Label = null!;

    @property({ type: Sprite, group: '图标', tooltip: 'HexIcon：绿色六边形地块底图' })
    hexIcon: Sprite = null!;

    @property({ type: Sprite, group: '图标', tooltip: 'HexIcon/icon_question：六边形里的图标槽位（金矿/兵营/问号）' })
    iconSprite: Sprite = null!;

    @property({ type: CCInteger, group: '图标', tooltip: '图标最大显示宽度；只缩小不放大' })
    iconMaxWidth = 62;

    @property({ type: CCInteger, group: '图标', tooltip: '图标最大显示高度；只缩小不放大' })
    iconMaxHeight = 58;

    @property({ type: Sprite, group: '消耗', tooltip: 'HexIcon/CostIcon：金币图标' })
    costIcon: Sprite = null!;

    @property({ type: Label, group: '消耗', tooltip: 'HexIcon/CostLab：开发消耗金币' })
    costLabel: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward0：奖励文字槽位 1（行优先，左列）' })
    reward0: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward1：奖励文字槽位 2（行优先，右列）' })
    reward1: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward2：奖励文字槽位 3（行优先，左列第二行）' })
    reward2: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward3：奖励文字槽位 4（行优先，右列第二行）' })
    reward3: Label = null!;

    @property({ type: CCFloat, group: '奖励', tooltip: '奖励行数超过 prefab 预摆行数时的文字缩放（建议 0~1）' })
    compactScale = 0.8;

    private readonly slots: Label[] = [];
    private grid: ZCRewardGrid | null = null;

    private get rewardSlots(): readonly Label[] {
        if (this.slots.length === 0) {
            this.slots.push(this.reward0, this.reward1, this.reward2, this.reward3);
        }
        return this.slots;
    }

    protected onLoad(): void {

        this.ensureGrid();
    }

    render(entry: ZCGuideEntry, iconFrame: SpriteFrame | null, rewardColumns: ZCGuideParams['rewardColumns']): void {
        this.titleLabel.string = entry.title;
        this.costLabel.string = String(Math.max(0, Math.floor(entry.price)));
        this.renderIcon(iconFrame);
        this.renderRewards(entry.rewards, rewardColumns);
    }

    private renderIcon(frame: SpriteFrame | null): void {
        const sprite = this.iconSprite;
        sprite.node.active = !!frame;
        sprite.spriteFrame = frame;
        if (!frame) return;

        const size = fitInside(frame, this.iconMaxWidth, this.iconMaxHeight);
        sprite.node.getComponent(UITransform).setContentSize(size.width, size.height);
    }

    private renderRewards(rewards: readonly ZCGuideReward[], columns: ZCGuideParams['rewardColumns']): void {
        const slots = this.rewardSlots;
        const grid = this.ensureGrid();
        const rows = Math.ceil(rewards.length / columns);
        const compact = rows > grid.rowCount;
        const scale = compact ? this.compactScale : 1;

        const pitch = compact ? grid.lineHeight * scale : grid.rowPitch;
        const topY = grid.centerY + ((rows - 1) * pitch) / 2;

        for (let i = 0; i < slots.length; i += 1) {
            const label = slots[i];
            const reward = rewards[i];
            if (!reward) {
                label.string = '';
                label.node.active = false;
                continue;
            }
            const column = i % columns;
            const row = Math.floor(i / columns);
            label.node.setPosition(grid.columnX[column], Math.round(topY - row * pitch), 0);
            label.node.setScale(scale, scale, 1);
            label.node.active = true;
            label.string = `${reward.name}:${formatRate(reward.rate)}%`;
            label.color = ZC_GUIDE_RARITY_COLORS[reward.rarity];
        }
    }

    private ensureGrid(): ZCRewardGrid {
        if (this.grid) return this.grid;
        const slots = this.rewardSlots;
        const first = slots[0].node.position;
        const secondColumn = slots[1].node.position;
        const secondRow = slots[2].node.position;
        const rowPitch = Math.abs(first.y - secondRow.y);
        const lineHeight = slots[0].lineHeight > 0 ? slots[0].lineHeight : rowPitch;
        const grid: ZCRewardGrid = {
            columnX: [first.x, secondColumn.x],
            rowPitch,
            centerY: (first.y + secondRow.y) / 2,
            rowCount: rowPitch > 0 ? 2 : 1,
            lineHeight,
        };
        this.grid = grid;
        return grid;
    }
}

function fitInside(frame: SpriteFrame, boxWidth: number, boxHeight: number): { width: number; height: number } {
    const rawWidth = frame.originalSize.width || frame.rect.width || boxWidth;
    const rawHeight = frame.originalSize.height || frame.rect.height || boxHeight;
    const scale = Math.min(1, boxWidth / rawWidth, boxHeight / rawHeight);
    return {
        width: Math.round(rawWidth * scale),
        height: Math.round(rawHeight * scale),
    };
}
