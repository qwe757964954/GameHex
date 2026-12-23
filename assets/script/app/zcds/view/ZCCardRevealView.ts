import { _decorator, Component, Label, Sprite, SpriteFrame, UIOpacity } from 'cc';
import { GuideFocusAnchor } from '../../guide/ui/GuideFocusAnchor';
import type { IZCBattlePresentationArt } from '../application/ZCBattleRuntimeContract';
import { ZC_CARD_FADE_START_PROGRESS } from '../model/ZCBattlePresentationQueue';
import { rarityOfTier, ZCCardRarity } from '../model/ZCCombatCatalog';
import { ZCBuildingType, type ZCCardReveal } from '../model/ZCGameTypes';
import type { ZCOwner } from '../model/ZCMapConfig';
import { elasticPopScale, mapToViewX, mapToViewY, POP_FROM_SCALE, zcBuildingArt } from './ZCGameViewUtil';
import { ZC_EFFECT_COLORS } from './ZCTheme';

const { ccclass, property } = _decorator;

export const ZC_CARD_REVEAL_UI_SCALE = 1.25;

@ccclass('ZCCardRevealView')
export class ZCCardRevealView extends Component {
    @property(GuideFocusAnchor) guideAnchor: GuideFocusAnchor = null!;

    private static readonly POP_PROGRESS = 0.1;

    private static readonly LUCK_DELAY_SECONDS = 0.13;

    private static readonly LUCK_FADE_IN_SECONDS = 0.08;

    private static readonly CARD_NAME_COLOR = ZC_EFFECT_COLORS.cardRevealName;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Frame：品级卡框（按品级换图）。设计稿 103x126，底部有一条 27px 深色横条承载卡名' })
    frameSprite: Sprite | null = null;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Icon：卡面。**角色卡牌图**（卡表 headIcon → icons/cardHead/**，与卡牌阵容同一张）；取不到才回退建筑图' })
    iconSprite: Sprite | null = null;

    @property({ type: Sprite, group: '节点引用', tooltip: 'LuckSprite：卡牌上方那行字，**美术切图**（运气评语：小有收获！/ 大吉大利！/ 欧皇降临！）。恒显，唯一例外是品级没有对应评语' })
    luckSprite: Sprite | null = null;

    @property({ type: Label, group: '节点引用', tooltip: 'NameLabel：卡名（卡表 name，如「精灵弓箭手」），落在卡框底部那条深色横条里' })
    nameLabel: Label | null = null;

    @property({ type: SpriteFrame, group: '建筑图', tooltip: '金矿：mine' })
    mineFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '品级卡框', tooltip: '绿品级（普通）：common_img_pzk_03' })
    greenFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '品级卡框', tooltip: '蓝品级（稀有）：common_img_pzk_04' })
    blueFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '品级卡框', tooltip: '紫品级（史诗）：common_img_pzk_02' })
    purpleFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '品级卡框', tooltip: '金品级（传说）：common_img_pzk_01' })
    goldFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '品级卡框', tooltip: '资源点专用（灰蓝，设计稿 kp_01）：common_img_pzk_05。优先于品级色 —— 金矿这类「不是卡牌」的地块用它' })
    resourceFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '运气评语切图', tooltip: '绿品级 问号地块：小有收获！' })
    luckTextGreenFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '运气评语切图', tooltip: '紫品级 问号地块：大吉大利！' })
    luckTextPurpleFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, group: '运气评语切图', tooltip: '金品级 问号地块：欧皇降临！' })
    luckTextGoldFrame: SpriteFrame | null = null;

    @property({ group: '卡牌表现', tooltip: '卡牌中心相对地块中心的向上偏移（像素）。参考图里卡牌正压在地块上，所以默认 0' })
    offsetY = 0;

    @property({ group: '卡牌表现', tooltip: '起手缩放（0.2 = 由小放大；1 = 不弹）。生成动画先过冲 1.2、回落穿过 1、再落位' })
    popScale = POP_FROM_SCALE;

    @property({ group: '卡牌表现', tooltip: '从哪个进度开始淡出（0~1）。 与 ZCBattlePresentationQueue.ZC_CARD_FADE_START_PROGRESS 同值 —— 地块正是在这一刻原尺寸回场' })
    fadeStartProgress = ZC_CARD_FADE_START_PROGRESS;

    private contentKey = '';

    private hasLuckText = false;
    @property({ type: UIOpacity, group: '节点引用', tooltip: '根节点：整卡淡出级联到所有子节点' })
    cardOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: 'LuckSprite：评语延迟淡入，淡出仍随根节点级联' })
    luckOpacityComp: UIOpacity = null!;

    invalidateArt(): void {

        this.contentKey = '';
    }

    private presentationArt: IZCBattlePresentationArt | null = null;

    setPresentationArt(art: IZCBattlePresentationArt): void { this.presentationArt = art; }

    render(reveal: Readonly<ZCCardReveal>, now: number): void {
        const duration = Math.max(0.001, reveal.durationSeconds);
        const elapsedSeconds = now - reveal.startedAt;
        this.guideAnchor.setFocus(
            reveal.owner === 'player' && reveal.building !== ZCBuildingType.Mine
            && elapsedSeconds >= 0 && elapsedSeconds < duration
                ? 'Battle/DrawnCard' : '',
            { priority: reveal.startedAt },
        );

        if (elapsedSeconds < 0) {
            this.node.active = false;
            return;
        }
        this.node.active = true;
        const progress = Math.min(1, elapsedSeconds / duration);
        this.renderContent(reveal);

        this.node.setPosition(
            mapToViewX(reveal.x),
            mapToViewY(reveal.y) + this.offsetY,
            0,
        );

        const scale = this.popScaleAt(progress) * ZC_CARD_REVEAL_UI_SCALE;
        this.node.setScale(scale, scale, 1);
        this.applyAlpha(progress, elapsedSeconds);
    }

    private popScaleAt(progress: number): number {
        const t = progress / ZCCardRevealView.POP_PROGRESS;
        return t >= 1 ? 1 : elasticPopScale(t, this.popScale);
    }

    private renderContent(reveal: Readonly<ZCCardReveal>): void {
        const key = `${reveal.cardId}|${reveal.building}|${reveal.tier}|${reveal.owner}|${reveal.unitId ?? ''}|${reveal.cardName}|${reveal.luckText}`;
        if (key === this.contentKey) return;
        this.contentKey = key;
        this.setSprite(this.frameSprite, this.frameFor(reveal));
        this.setSprite(this.iconSprite, this.frameForArt(reveal));

        this.hasLuckText = reveal.luckText !== '';
        this.setSprite(this.luckSprite, this.hasLuckText ? this.luckTextFrameForTier(reveal.tier) : null);
        if (this.nameLabel) {
            this.nameLabel.string = reveal.cardName;

            this.nameLabel.enabled = reveal.cardName !== '';
            this.nameLabel.color = ZCCardRevealView.CARD_NAME_COLOR;
        }
    }

    private applyAlpha(progress: number, elapsedSeconds: number): void {
        const fade = progress <= this.fadeStartProgress
            ? 1
            : Math.max(0, 1 - (progress - this.fadeStartProgress) / (1 - this.fadeStartProgress));
        this.cardOpacity.opacity = Math.round(255 * fade);

        const luck = this.luckOpacityComp;
        if (!this.hasLuckText) {
            luck.opacity = 0;
            return;
        }
        const show = Math.max(0, Math.min(1,
            (elapsedSeconds - ZCCardRevealView.LUCK_DELAY_SECONDS) / ZCCardRevealView.LUCK_FADE_IN_SECONDS));
        luck.opacity = Math.round(255 * show);
    }

    private setSprite(sprite: Sprite | null, frame: SpriteFrame | null): void {
        if (!sprite) return;
        sprite.spriteFrame = frame;
        sprite.enabled = frame !== null;
    }

    private frameFor(reveal: Readonly<ZCCardReveal>): SpriteFrame | null {
        if (reveal.building === ZCBuildingType.Mine && this.resourceFrame) return this.resourceFrame;
        return this.frameForTier(reveal.tier);
    }

    private frameForTier(tier: number): SpriteFrame | null {
        switch (rarityOfTier(tier)) {
            case ZCCardRarity.Green: return this.greenFrame;
            case ZCCardRarity.Blue: return this.blueFrame;
            case ZCCardRarity.Purple: return this.purpleFrame;
            case ZCCardRarity.Gold: return this.goldFrame;
            default: return null;
        }
    }

    private frameForArt(reveal: Readonly<ZCCardReveal>): SpriteFrame | null {
        const art = this.presentationArt;
        const cardArt = art ? art.cardArtFrames.get(reveal.cardId) ?? null : null;
        if (cardArt) return cardArt;
        const configured = this.presentationArt ? zcBuildingArt(this.presentationArt, reveal.cardId, reveal.building) : null;
        return configured ?? this.frameForBuilding(reveal.building, reveal.owner);
    }

    private frameForBuilding(building: ZCBuildingType, _owner: ZCOwner): SpriteFrame | null {
        switch (building) {
            case ZCBuildingType.Mine: return this.mineFrame;
            default: return null;
        }
    }

    private luckTextFrameForTier(tier: number): SpriteFrame | null {
        switch (rarityOfTier(tier)) {
            case ZCCardRarity.Green:
            case ZCCardRarity.Blue: return this.luckTextGreenFrame;
            case ZCCardRarity.Purple: return this.luckTextPurpleFrame;
            case ZCCardRarity.Gold: return this.luckTextGoldFrame;
            default: return null;
        }
    }
}
