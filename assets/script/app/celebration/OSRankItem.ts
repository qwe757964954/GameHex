import { _decorator, Component, Label } from 'cc';
import { rankSegmentOf } from './CelebrationTable';
import { OS_THEME_COLORS } from './CelebrationTheme';
import { OSArtStrip } from './OSArtStrip';
import { OSRewardSlot } from './OSRewardSlot';
import { isRankReached, rankConditionTextOf, rankRowTextOf, type ICelebrationRankRow, type ICelebrationSnapshot } from './CelebrationRepository';
import type { CelebrationFrames } from './CelebrationFrames';

const { ccclass, property } = _decorator;

@ccclass('OSRankItem')
export class OSRankItem extends Component {
    @property({ type: Label, tooltip: 'RankText：第1名 / 2-3名 / 21-50名（FGUI 文本_排名）' })
    rankText: Label = null!;

    @property({ type: OSArtStrip, tooltip: 'RewardList：横向奖励条（吃 rewards1）' })
    strip: OSArtStrip = null!;

    @property({ type: OSRewardSlot, tooltip: 'Goods：右侧单个奖励格（吃 rewards2[0]，FGUI com_goods）' })
    goods: OSRewardSlot = null!;

    @property({ type: Label, tooltip: 'PowerText：{战力口径}达{N}（FGUI lab_power）' })
    powerText: Label = null!;

    render(snapshot: ICelebrationSnapshot, row: ICelebrationRankRow, frames: CelebrationFrames): void {
        this.rankText.string = rankRowTextOf(row);
        this.rankText.color = OS_THEME_COLORS.rankText[rankSegmentOf(row.start, row.end)];
        this.rankText.outlineColor = OS_THEME_COLORS.rankTextStroke;

        const reached = isRankReached(snapshot, row);
        this.powerText.string = rankConditionTextOf(snapshot, row);
        this.powerText.color = reached ? OS_THEME_COLORS.powerTextReached : OS_THEME_COLORS.powerTextUnreached;
        this.powerText.outlineColor = OS_THEME_COLORS.powerTextStroke;

        this.strip.render(snapshot, row.rewards1, frames);

        const first = row.rewards2.length > 0 ? row.rewards2[0] : null;
        if (!first) {
            this.goods.hide();
            return;
        }
        this.goods.render(
            frames.iconOf(snapshot, first.resId),
            frames.qualityOf(snapshot, first.resId),
            first.number,
        );
        const tint = reached ? OS_THEME_COLORS.tintNormal : OS_THEME_COLORS.tintGray;
        this.goods.frame.color = tint;
        this.goods.icon.color = tint;
        this.goods.num.color = tint;
    }
}
