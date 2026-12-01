import { _decorator, Component, Label, Sprite } from 'cc';
import type { SpriteFrame } from 'cc';
import { ICON_ART_ROOT, MATCH_ART_ROOT, MATCH_CARD_FRAME_ART } from '../ArtPaths';
import type { IIconLoader } from '../common/SpriteFrameCache';
import { MATCH_CARD_LEVEL_SUFFIX, type MatchCardData } from './MatchTypes';

const { ccclass, property } = _decorator;

@ccclass('MatchCardSlot')
export class MatchCardSlot extends Component {
    @property(Sprite)
    hero: Sprite = null!;

    @property(Sprite)
    frame: Sprite = null!;

    @property(Sprite)
    badge: Sprite = null!;

    @property({ type: Label, tooltip: 'LevelLabel：卡牌右下角等级（0 = 服务端还没下发，整块隐藏）' })
    levelLabel: Label = null!;

    private revision = 0;

    async render(card: MatchCardData, loader: IIconLoader): Promise<void> {
        const revision = ++this.revision;
        // 等级同步上屏：图还要等加载，等级不该跟着图一起迟到（服务端没给就是隐藏）。
        this.applyLevel(card.level);
        this.applyArt(null, null, null);

        const [frame, hero, badge] = await Promise.all([
            loader(MATCH_CARD_FRAME_ART[card.rarity], MATCH_ART_ROOT),
            loader(card.headIcon, card.headRoot),
            loader(card.roleIcon, ICON_ART_ROOT),
        ]);
        if (!this.isValid || revision !== this.revision) return;
        this.applyArt(frame, hero, badge);
    }

    /** 等级只认服务端快照；0 / 非数字整块隐藏，不留空白角标。 */
    private applyLevel(level: number): void {
        const value = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
        this.levelLabel.node.active = value > 0;
        this.levelLabel.string = value > 0 ? `${value}${MATCH_CARD_LEVEL_SUFFIX}` : '';
    }

    private applyArt(frame: SpriteFrame | null, hero: SpriteFrame | null, badge: SpriteFrame | null): void {
        const visible = frame !== null && hero !== null;
        this.frame.spriteFrame = visible ? frame : null;
        this.hero.spriteFrame = visible ? hero : null;
        this.badge.spriteFrame = visible ? badge : null;
        this.badge.node.active = visible && badge !== null;
    }
}
