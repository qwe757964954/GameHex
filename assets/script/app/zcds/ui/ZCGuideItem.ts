/**
 * ZCGuideItem —— 战斗指南列表的单个条目视图（挂在 ZCGuideItem.prefab 根节点上）。
 *
 * 结构：list_01 条目底图（含标题栏与竖分隔线）；TitleLab 标题；HexIcon 绿色六边形
 * （img_land_01）；CostIcon/CostLab 左下角消耗；icon_question 六边形图标槽位；
 * Reward0~3 奖励文字栅格（2 列，行优先）。旧版 zd_line_02 分隔线节点已停用、资源已删除，线条由底图提供。
 *
 * 静态布局以 prefab 为唯一真源：列位、行距、整块中心在 onLoad 从 4 个槽位的
 * 预摆坐标读取一次，代码不再保存设计值副本；奖励行数超过预摆行数时才按 Label
 * 行高压缩。图标按「只缩小不放大」适配，问号保持原图尺寸。
 * 所有子节点引用通过 @property 在 Inspector 拖拽绑定，不在运行时按名字查找。
 */

import { _decorator, CCFloat, CCInteger, Component, Label, Sprite, SpriteFrame, UITransform } from 'cc';
import type { ZCGuideEntry, ZCGuideParams, ZCGuideReward } from '../model/ZCGuideConfig';
import { ZC_GUIDE_RARITY_COLORS } from '../view/ZCTheme';

const { ccclass, property } = _decorator;

/** 百分比去尾零：100 → '100'，8.5 → '8.5'。*/
function formatRate(rate: number): string {
    return String(Math.round(rate * 100) / 100);
}

/**
 * 奖励栅格版面：从 prefab 预摆的 4 个槽位反推，代码只读不写设计值。
 * 4 个槽位在 prefab 里摆成 2 列 × 2 行，因此列位、行距、整块中心都能直接取。
 */
interface ZCRewardGrid {
    /** 每列左边界（Label 锚点 x=0）。*/
    readonly columnX: readonly number[];
    /** 两行布局的实际行距；压紧布局的基准。*/
    readonly rowPitch: number;
    /** 整块奖励文字的垂直中心。*/
    readonly centerY: number;
    /** prefab 预摆的行数；超过它才需要压紧。*/
    readonly rowCount: number;
    /** Label 行高；压紧时按「行高 × 缩放」排下一行。*/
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

    // 奖励槽位拆成 4 个显式 @property，方便在 Inspector 逐个拖拽绑定
    // （cc 的组件数组属性在编辑器脚本里不便批量赋值，显式字段更稳）。
    @property({ type: Label, group: '奖励', tooltip: 'Reward0：奖励文字槽位 1（行优先，左列）' })
    reward0: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward1：奖励文字槽位 2（行优先，右列）' })
    reward1: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward2：奖励文字槽位 3（行优先，左列第二行）' })
    reward2: Label = null!;

    @property({ type: Label, group: '奖励', tooltip: 'Reward3：奖励文字槽位 4（行优先，右列第二行）' })
    reward3: Label = null!;

    /** 奖励超过 prefab 预摆行数时的整体缩放；prefab 序列化后以 Inspector 值为准。*/
    @property({ type: CCFloat, group: '奖励', tooltip: '奖励行数超过 prefab 预摆行数时的文字缩放（建议 0~1）' })
    compactScale = 0.8;

    /** 4 个奖励槽位，按「行优先」顺序展开；懒建一次，避免每次 render 重新分配。*/
    private readonly slots: Label[] = [];
    private grid: ZCRewardGrid | null = null;

    private get rewardSlots(): readonly Label[] {
        if (this.slots.length === 0) {
            this.slots.push(this.reward0, this.reward1, this.reward2, this.reward3);
        }
        return this.slots;
    }

    protected onLoad(): void {
        // 条目由虚拟列表先挂载、首帧 render 时仍未激活，onLoad 会晚于第一次渲染；
        // 这里必须走一次性入口，不能重读已被 render 改写的槽位坐标。
        this.ensureGrid();
    }

    /**
     * 用一条指南数据刷新卡片。
     * @param entry 指南条目
     * @param iconFrame 当前条目的预加载图标
     * @param rewardColumns 奖励列数（来自 zcGuideParams）
    */
    render(entry: ZCGuideEntry, iconFrame: SpriteFrame | null, rewardColumns: ZCGuideParams['rewardColumns']): void {
        this.titleLabel.string = entry.title;
        this.costLabel.string = String(Math.max(0, Math.floor(entry.price)));
        this.renderIcon(iconFrame);
        this.renderRewards(entry.rewards, rewardColumns);
    }

    
    // 内部实现
    

    /**
     * 刷新六边形里的图标槽位。
     * 位置由 prefab 决定（图标偏六边形上半部，左下角留给金币徽章），
     * 代码只换 SpriteFrame 并统一尺寸，避免建筑图标撑破六边形。
    */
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
        // 压紧时行距跟 Label 行高走，保证多出来的行仍落在正文区内。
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

    /**
     * 抓取 prefab 预摆的奖励栅格，作为布局唯一真源；只抓一次。
     * Reward0/Reward1 是两列的基准，Reward0/Reward2 是同一列的两行（谁在上不影响中心与行距）。
     * `render` 可能早于 `onLoad`，晚到的 onLoad 不能再读已被 render 改写的位置。
     */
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

/**
 * 在给定框内等比缩放，返回应使用的显示尺寸。
 * 只缩小、不放大（scale 上限 1）：问号原图小于框，保持原生尺寸；
 * 建筑图标大于框，缩到框内。
*/
function fitInside(frame: SpriteFrame, boxWidth: number, boxHeight: number): { width: number; height: number } {
    const rawWidth = frame.originalSize.width || frame.rect.width || boxWidth;
    const rawHeight = frame.originalSize.height || frame.rect.height || boxHeight;
    const scale = Math.min(1, boxWidth / rawWidth, boxHeight / rawHeight);
    return {
        width: Math.round(rawWidth * scale),
        height: Math.round(rawHeight * scale),
    };
}
