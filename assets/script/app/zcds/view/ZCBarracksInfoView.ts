import { _decorator, Button, Component, Label, Node, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
import { formatSkillDescMarkup, type SkillDescColors } from '../../card/CardSkillDescMarkup';
import type { IZCBarracksInfoPresentation } from '../model/ZCBarracksInfo';
import { ZCBarracksSkillItemView } from './ZCBarracksSkillItemView';

const { ccclass, property } = _decorator;

/**
 * 技能描述里数字的蓝色 `#5FB0FF`。
 *
 * 卡牌详情是浅底深蓝 `#1C4AA8`；这个气泡是深色底（`#3C3C3C`），深蓝压上去只有 1.6:1 的对比度，
 * 屏上基本看不见。所以保留「数字上蓝」这个语义，只把明度提上去（同色相）。要跟卡牌详情完全同一个值，
 * 改这一个常量即可 —— 富文本逻辑本身是同一个 `formatSkillDescMarkup`。
 */
export const ZC_BARRACKS_TIP_NUMBER_COLOR = '#5FB0FF';

/**
 * 气泡描述的两色表。口径「涉及数字部分用蓝色」⇒ 增益百分比与普通数字同色（卡牌详情是增益绿 + 普通蓝）；
 * 哪天要给「提高18%」单独上色，只改 `boost`，不动 `plain`。
 */
export const ZC_BARRACKS_TIP_DESC_COLORS: SkillDescColors = Object.freeze({
    boost: ZC_BARRACKS_TIP_NUMBER_COLOR,
    plain: ZC_BARRACKS_TIP_NUMBER_COLOR,
});

/**
 * 气泡描述区的排版预算（**定值，不读节点**）。
 *
 * `Desc` 的 `UITransform` 是 185×72，但 RichText 赋完串会把节点高度改成内容高度 ——
 * 拿节点高度当预算，第二次点开就会以「上一次的矮框」为基准越缩越小。所以预算写死，
 * prefab 改了尺寸由 `tests/zcds-barracks-info-prefab.test.ts` 拦住。
 */
export const ZC_BARRACKS_TIP_DESC_WIDTH = 185;
export const ZC_BARRACKS_TIP_DESC_HEIGHT = 72;
/** 字号上限（设计稿原值 14）与行高 = 字号 + 6（14/20 的比例）。*/
const TIP_FONT_MAX = 14;
const TIP_LINE_GAP = 6;
/** 字号下限：`147` 字的长描述在 185×72 里只有这个量级才塞得下，不能再大。*/
const TIP_FONT_MIN = 6;

/** 单字宽度（以字号为单位）：汉字与全角标点 1em，数字/字母/半角标点 0.5em。*/
function tipCharEm(char: string): number {
    const code = char.charCodeAt(0);
    return code >= 0x2e80 && code <= 0xffef ? 1 : 0.5;
}

/** 按 `width` 折行后的估算高度（`size` 为字号）。*/
function estimateTipTextHeight(text: string, size: number, width: number): number {
    let lines = 1;
    let used = 0;
    for (const char of text) {
        if (char === '\n') {
            lines += 1;
            used = 0;
            continue;
        }
        const em = tipCharEm(char) * size;
        if (used + em > width) {
            lines += 1;
            used = em;
        } else {
            used += em;
        }
    }
    return lines * (size + TIP_LINE_GAP);
}

/**
 * 气泡里塞得下的最大字号。
 *
 * 🔴 RichText **没有** Label 的 `SHRINK`：`maxWidth` 只管换行，超高的部分不会自己缩，会直接溢出
 * 定高的气泡底图（这张图是整张位图 + 上方尖角，不是九宫格，拉高会把圆角和尾巴拉变形）。
 * 所以按「汉字 1em、半角 0.5em」估行数，从 14 往下找到第一个塞得下的字号 —— 与改造前
 * Label（`SHRINK`）的手感一致：短描述 14px，`一人成军` 那类 147 字的老长描述仍会缩到 6px。
 */
export function fitZCBarracksTipFontSize(
    desc: string,
    width: number = ZC_BARRACKS_TIP_DESC_WIDTH,
    height: number = ZC_BARRACKS_TIP_DESC_HEIGHT,
): number {
    const text = String(desc ?? '');
    if (!(width > 0) || !(height > 0)) return TIP_FONT_MAX;
    for (let size = TIP_FONT_MAX; size > TIP_FONT_MIN; size -= 1) {
        if (estimateTipTextHeight(text, size, width) <= height) return size;
    }
    return TIP_FONT_MIN;
}

/**
 * 战斗 HUD 左上角的「兵营信息」面板（点击地图兵营弹出）。
 *
 * 纯展示：数据由 `buildZCBarracksInfo` 装配后经 `show()` 灌进来，本组件不读配置、不碰模型。
 * 四个技能格由 `ZCBarracksSkillItemView` 各自渲染，prefab 上的 `cc.Button`（NONE、target=null）只监听 CLICK。
 * 技能气泡（`Tip`）的名字走 Label 的橙色（`_color` 在 prefab 上），描述走 RichText + 卡牌详情同一套
 * `formatSkillDescMarkup`：数字单独上蓝，其余文字吃 `_fontColor`（白）。
*/
@ccclass('ZCBarracksInfoView')
export class ZCBarracksInfoView extends Component {
    @property(Sprite) portraitSprite: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property([Label]) statValues: Label[] = [];
    @property([Label]) statGains: Label[] = [];
    @property([ZCBarracksSkillItemView]) skillItems: ZCBarracksSkillItemView[] = [];
    @property(Node) tipNode: Node = null!;
    @property(Label) tipTitle: Label = null!;
    @property({ type: RichText, tooltip: 'Desc：技能描述（富文本，数字上蓝）' })
    tipDesc: RichText = null!;

    private info: IZCBarracksInfoPresentation | null = null;

    onLoad(): void {
        for (let index = 0; index < this.skillItems.length; index++) {
            this.skillItems[index].node.on(Button.EventType.CLICK, () => this.showSkill(index), this);
        }
    }

    show(
        info: IZCBarracksInfoPresentation,
        portrait: SpriteFrame | null,
        skillIcons: readonly (SpriteFrame | null)[] = [],
    ): void {
        this.info = info;
        this.node.active = true;
        this.portraitSprite.spriteFrame = portrait;
        this.nameLabel.string = info.name || '兵营';
        for (let index = 0; index < this.statValues.length; index++) {
            const row = info.stats[index];
            this.statValues[index].string = row?.value ?? '';
        }
        //  战斗 HUD 只读当前值：升级增量（`+160`）一律不展示，prefab 上的 Gain 标签保持绑定但整体收起。
        //  `buildZCBarracksInfo` 仍算着 gain，回退设计时把这里换回逐行赋值即可。
        for (const gain of this.statGains) {
            gain.string = '';
            gain.node.active = false;
        }
        for (let index = 0; index < this.skillItems.length; index++) {
            this.skillItems[index].render(info.skills[index], skillIcons[index] ?? null);
        }
        this.tipNode.active = false;
    }

    hide(): void {
        this.info = null;
        this.tipNode.active = false;
        this.node.active = false;
    }

    private showSkill(index: number): void {
        const skill = this.info?.skills[index];
        if (!skill || skill.empty) return;
        //  气泡只讲技能做什么：未解锁与否都读同一段描述，解锁等级只在卡牌详情里说。
        this.tipTitle.string = skill.name || '技能';
        const description = skill.description || '暂无技能说明';
        //  `maxWidth` 必须赶在赋串之前写：RichText 靠它换行，写完串再改不会重排（卡牌详情同一处理）。
        //  节点宽是固定点（RichText 会把算出来的宽写回节点），所以只在与当前不一致时才写。
        const width = this.tipDesc.node.getComponent(UITransform).width;
        if (width > 0 && this.tipDesc.maxWidth !== width) this.tipDesc.maxWidth = width;
        //  先定字号再赋串：超长描述按估算折行缩字，别溢出定高的气泡底图（见 `fitZCBarracksTipFontSize`）。
        const size = fitZCBarracksTipFontSize(description, width > 0 ? width : ZC_BARRACKS_TIP_DESC_WIDTH);
        this.tipDesc.fontSize = size;
        this.tipDesc.lineHeight = size + TIP_LINE_GAP;
        //  与卡牌详情同一个格式化函数；原来这行是纯 Label 的直接赋值，屏上数字与正文同色。
        this.tipDesc.string = formatSkillDescMarkup(description, ZC_BARRACKS_TIP_DESC_COLORS, true);
        this.tipNode.active = true;
    }
}
