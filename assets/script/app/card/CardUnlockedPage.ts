/**
 * 「恭喜解锁新角色」全屏页（2026-12-08）。
 *
 * ## 为什么单独一页
 *
 * 0 级卡点「解锁」成功后原本走 `CardUpgradedPage`（升级成功弹窗：左右属性框 + 刷光 +
 * 进度条换档 + 技能链）。解锁是 0 → 1，没有「旧属性 → 新属性」可比，那套演出读不懂
 * ——用户口径：「点击解锁按钮不弹出升级界面，弹出的是解锁卡牌界面」。
 *
 * ## 版式与配色
 *
 * 照「获得英雄」页（标题在上 / 立绘居中 / 名字牌在立绘下方 / 底部一行提示），
 * 背景直接用品阶背景 `image/carddetail_bg/kpxx_bg_01..04`（与升级弹窗同一组图，
 * 按 `pvpCard.rarity` 换），所以这页不需要自己的底图资源。
 *
 * ## 关闭方式
 *
 * 整屏 `Touch` 挂 `cc.Button`，`onInit` 绑 `closeByButton`。
 * 🔴 不走 `PopupBase` 的「点空白关闭」：这一页整屏都是内容（立绘 + 名字 + 背景），
 *    没有「空白」可点，`closeOnBlank` 在 prefab 里关掉。
 *
 * ```ts
 * await CardUnlockedPage.open({ userData: { background, hero, name } });
 * ```
 */
import { _decorator, Button, Label, Node, Sprite } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { ICardUnlockedContent } from './CardUnlockedPresentation';

const { ccclass, property } = _decorator;

@ccclass('CardUnlockedPage')
export class CardUnlockedPage extends PopupBase {
    static prefabPath = 'ui/card/CardUnlocked';

    @property({ type: Sprite, tooltip: 'Bg：720×1610 品阶背景（kpxx_bg_01..04，与升级弹窗同一组）' })
    background: Sprite = null!;

    @property({ type: Label, tooltip: 'Stage/Title：「恭喜解锁新角色」' })
    titleLabel: Label = null!;

    @property({ type: Node, tooltip: 'Stage/HeroRoot：立绘根（无立绘时整块收起）' })
    heroRoot: Node = null!;

    @property({ type: Sprite, tooltip: 'Stage/HeroRoot/Hero：角色立绘' })
    hero: Sprite = null!;

    @property({ type: Label, tooltip: 'Stage/Name：角色名（白字 + 深色描边，压在名字底板上）' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'Stage/Hint：底部「点击任意地方关闭」' })
    hintLabel: Label = null!;

    @property({ type: Button, tooltip: 'Touch：整屏点击（任意处关闭）' })
    touchButton: Button = null!;

    protected onInit(): void {
        this.touchButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
    }

    protected onOpen(userData?: unknown): void {
        const data = (userData ?? {}) as ICardUnlockedContent;
        // 背景空（图没加载到）时保留 prefab 默认图，别闪成白块。
        if (data.background) this.background.spriteFrame = data.background;
        // 立绘全量写（null 也写）：这一页每次打开都换角色，跳过赋值会留着上一张。
        this.hero.spriteFrame = data.hero ?? null;
        // 没立绘就整块收起 —— 留个空框读起来像「加载失败」。
        this.heroRoot.active = !!data.hero;
        this.titleLabel.string = CARD_LINEUP_TEXTS.unlockedTitle;
        this.nameLabel.string = data.name;
        this.hintLabel.string = CARD_LINEUP_TEXTS.unlockedHint;
    }
}
