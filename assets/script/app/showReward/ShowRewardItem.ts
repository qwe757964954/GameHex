import { _decorator, Color, Component, Sprite, UIOpacity } from 'cc';
import { RewardItemView, type IRewardItemData } from '../common/RewardItemView';
import {
    SR_ITEM_APPEAR_START_SCALE,
    SR_ITEM_APPEAR_TOTAL_SECONDS,
    SR_STAR_TRACKS,
    showRewardGlowAlpha,
    showRewardItemScale,
    showRewardStarActive,
    showRewardStarScale,
    showRewardStarTravelRatio,
} from './ShowRewardTable';

const { ccclass, property } = _decorator;

@ccclass('ShowRewardItem')
export class ShowRewardItem extends Component {
    @property({ type: Sprite, tooltip: 'Glow：闪光（FGUI n1），入场时 alpha 1→0 淡出' })
    glow: Sprite = null!;

    @property({ type: [Sprite], tooltip: 'Stars：5 个星点（FGUI n2~n6，按顺序传入，与 SR_STAR_TRACKS 对应）' })
    stars: Sprite[] = [];

    @property(UIOpacity)
    opacity: UIOpacity = null!;

    @property({ type: RewardItemView, tooltip: 'RewardItem：公共奖励格（品质框 + 图标 + 数量）' })
    private rewardItem: RewardItemView = null!;

    dataIndex = -1;

    private appearing = false;
    private appearElapsed = 0;
    private readonly scratchColor = new Color(255, 255, 255, 255);

    render(data: IRewardItemData): void {
        this.rewardItem.render(data);
    }

    resetAppear(): void {
        this.stopAnim();
        this.node.setScale(SR_ITEM_APPEAR_START_SCALE, SR_ITEM_APPEAR_START_SCALE, 1);

        this.glow.node.active = true;
        this.applyGlowAlpha(255);

        for (let i = 0; i < this.stars.length; i += 1) {
            const star = this.stars[i];
            if (!star) continue;
            star.node.active = true;
            star.node.setScale(0, 0, 1);
            const track = SR_STAR_TRACKS[i];
            if (track) star.node.setPosition(track.from[0], track.from[1], 0);
        }
    }

    prepareAppear(): void {
        this.resetAppear();
        this.rewardItem.node.active = false;
        this.opacity.opacity = 0;
    }

    settle(): void {
        this.stopAnim();
        this.node.setScale(1, 1, 1);
        this.glow.node.active = false;
        for (const star of this.stars) {
            if (!star) continue;
            star.node.active = false;
            star.node.setScale(0, 0, 1);
        }
        this.opacity.opacity = 255;
        this.rewardItem.node.active = true;
    }

    appear(): void {
        this.rewardItem.node.active = true;
        this.opacity.opacity = 255;
        this.resetAppear();
        for (let i = 0; i < this.stars.length; i += 1) {
            const star = this.stars[i];
            const track = SR_STAR_TRACKS[i];
            if (!star || !track) continue;
            star.node.setPosition(track.mid[0], track.mid[1], 0);
            star.node.setScale(0, 0, 1);
        }
        this.appearing = true;
        this.appearElapsed = 0;
        this.applyAppearFrame(0);
    }

    protected update(dt: number): void {
        if (!this.appearing) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.appearElapsed += step;
        if (this.appearElapsed >= SR_ITEM_APPEAR_TOTAL_SECONDS) {
            this.appearElapsed = SR_ITEM_APPEAR_TOTAL_SECONDS;
            this.applyAppearFrame(this.appearElapsed);
            this.appearing = false;
            return;
        }
        this.applyAppearFrame(this.appearElapsed);
    }

    private applyAppearFrame(elapsed: number): void {
        const scale = showRewardItemScale(elapsed);
        this.node.setScale(scale, scale, 1);
        this.applyGlowAlpha(Math.round(255 * showRewardGlowAlpha(elapsed)));
        const ratio = showRewardStarTravelRatio(elapsed);
        const starScale = showRewardStarScale(elapsed);
        const active = showRewardStarActive(elapsed);
        for (let i = 0; i < this.stars.length; i += 1) {
            const star = this.stars[i];
            const track = SR_STAR_TRACKS[i];
            if (!star || !track) continue;
            const node = star.node;
            node.active = active;
            node.setPosition(
                track.mid[0] + (track.to[0] - track.mid[0]) * ratio,
                track.mid[1] + (track.to[1] - track.mid[1]) * ratio,
                0,
            );
            node.setScale(starScale, starScale, 1);
        }
    }

    stopAnim(): void {
        this.appearing = false;
        this.appearElapsed = 0;
    }

    private applyGlowAlpha(alpha: number): void {
        const current = this.glow.color;
        this.scratchColor.set(current.r, current.g, current.b, alpha);
        this.glow.color = this.scratchColor;
    }
}
