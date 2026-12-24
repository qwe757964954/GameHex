import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import type { ILeagueLevelView } from './LeagueTable';

const { ccclass, property } = _decorator;

/**
 * 联盟等级预览单行：普通级暖白卡 / 当前级金边高亮卡 +「当前」飘带 + 分级盾徽 + 右侧 `+Δ` 胶囊。
 *
 * 虚拟列表会 clone 复用槽位 ⇒ `render()` 里每个字段都必须绝对赋值（`enabled` / `active` 也要写回）。
 */
@ccclass('LeagueLevelRow')
export class LeagueLevelRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：普通等级行底卡（`alliance_shop_item_card_bg` 九宫格）' })
    normalBg: Sprite = null!;

    @property({ type: Sprite, tooltip: 'CurrentBg：当前等级金边高亮行底卡（`alliance_level_level_card_current_bg`）' })
    currentBg: Sprite = null!;

    @property({ type: Node, tooltip: 'CurrentTag：左上角「当前」飘带（仅当前级显示）' })
    currentTag: Node = null!;

    @property({ type: Sprite, tooltip: 'Shield：分级盾徽（Lv.1 绿叶 / Lv.2~3 青铜 / Lv.4~5 银 / Lv.6+ 金冠）' })
    shield: Sprite = null!;

    @property({ type: Label, tooltip: 'Shield/Lv：盾徽内等级 `Lv.N`' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'Benefit：「最大可加入人数」' })
    benefitLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'PillNormal：普通级右侧浅金胶囊底图' })
    pillNormal: Sprite = null!;

    @property({ type: Sprite, tooltip: 'PillCurrent：当前级右侧暖金胶囊底图' })
    pillCurrent: Sprite = null!;

    @property({ type: Label, tooltip: 'BonusLabel：右侧 `+Δ` 数值' })
    bonusLabel: Label = null!;

    render(view: ILeagueLevelView, shieldFrame: SpriteFrame | null): void {
        this.normalBg.enabled = !view.current;
        this.currentBg.enabled = view.current;
        this.pillNormal.enabled = !view.current;
        this.pillCurrent.enabled = view.current;
        this.currentTag.active = view.current;
        this.levelLabel.string = view.lvText;
        this.benefitLabel.string = view.benefitText;
        this.bonusLabel.string = view.bonusText;
        if (shieldFrame) this.shield.spriteFrame = shieldFrame;
    }

    hide(): void {
        this.node.active = false;
    }
}