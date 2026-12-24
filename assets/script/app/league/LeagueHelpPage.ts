import { _decorator, Button, Label, Node, RichText, UITransform } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';

const { ccclass, property } = _decorator;

/** 单条玩法规则：标题（粗体）+ 正文，同一段 RichText 混排。 */
export interface ILeagueHelpRule {
    readonly title: string;
    readonly body: string;
}

/** 联盟帮助整页内容（文案由 LeagueHelp 表驱动）。 */
export interface ILeagueHelpContent {
    readonly title: string;
    readonly sectionTitle: string;
    readonly intro: string;
    readonly rules: readonly ILeagueHelpRule[];
}

export interface ILeagueHelpParams {
    readonly content?: ILeagueHelpContent;
}

const RULE_TEXT_NODE = 'Text';
const RULE_BULLET_NODE = 'Bullet';
const RULE_DIVIDER_NODE = 'Divider';

/** 规则行内文本区（RichText 换行宽）。 */
const RULE_TEXT_WIDTH = 484;
/** 文本区距行左边界（行宽 520，居中后行左边界在 x=-260）。 */
const RULE_TEXT_X = -230;
/** 菱形符号中心 x（行左边界内缩 31.5）。 */
const RULE_BULLET_X = -248.5;
/** 首行行高（35）的一半：菱形符号对齐首行中线。 */
const RULE_FIRST_LINE_HALF = 12.5;
/** 文本底部到分隔线的间距。 */
const RULE_DIVIDER_GAP_TOP = 7;
/** 分隔线高度。 */
const RULE_DIVIDER_HEIGHT = 4;
/** 分隔线到下一行文本的间距。 */
const RULE_DIVIDER_GAP_BOTTOM = 16;
/** cc.RichText 的节点高 = (行数 + BASELINE_RATIO) * lineHeight，多出的一段是基线留白，不计入排版高度。 */
const RICH_TEXT_BASELINE_RATIO = 0.26;
/** 规则项标题 / 正文颜色（与效果图一致）。 */
const RULE_TITLE_COLOR = '#40210C';
const RULE_BODY_COLOR = '#4B2912';

@ccclass('LeagueHelpPage')
export class LeagueHelpPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueHelp';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Label, tooltip: 'SectionTitle：小节标题（玩法说明）' })
    sectionTitle: Label = null!;

    @property({ type: Label, tooltip: 'Intro：顶部总览正文' })
    introLabel: Label = null!;

    @property({ type: Node, tooltip: 'RuleBox/RuleList：规则项容器（顶中锚点，行自上而下排布）' })
    ruleList: Node = null!;

    @property({ type: [Node], tooltip: 'RuleBox/RuleList 下预置的规则行（行内 Bullet/Text/Divider）' })
    ruleRows: Node[] = [];

    @property({ type: Node, tooltip: 'ConfirmBtn：确定按钮' })
    confirmButton: Node = null!;

    protected onInit(): void {
        this.header.bindClose(this.onCloseClick);
        this.confirmButton.on(Button.EventType.CLICK, this.onConfirmClick, this);
    }

    protected onOpen(userData?: ILeagueHelpParams): void {
        const content = userData?.content;
        if (!content) {
            this.closeByButton();
            return;
        }
        this.present(content);
    }

    protected onClose(): void {
    }

    onDestroy(): void {
        super.onDestroy();
    }

    present(content: ILeagueHelpContent): void {
        this.header.setTitle(content.title);
        this.sectionTitle.string = content.sectionTitle;
        this.introLabel.string = content.intro;
        this.renderRules(content.rules);
    }

    /** 逐行写入富文本并按实际行高向下堆叠；多余规则行隐藏，最后一行不画分隔线。 */
    private renderRules(rules: readonly ILeagueHelpRule[]): void {
        let cursor = 0;
        for (let i = 0; i < this.ruleRows.length; i += 1) {
            const row = this.ruleRows[i];
            if (!row) continue;
            const rule = rules[i];
            if (!rule) {
                row.active = false;
                continue;
            }
            row.active = true;
            const last = i === rules.length - 1;
            const height = this.layoutRule(row, rule, last);
            row.setPosition(0, -cursor, 0);
            cursor += height;
        }
        const listUi = this.ruleList.getComponent(UITransform);
        if (listUi) listUi.height = cursor;
    }

    private layoutRule(row: Node, rule: ILeagueHelpRule, last: boolean): number {
        const textHeight = this.layoutRuleText(row, rule);
        const bullet = row.getChildByName(RULE_BULLET_NODE);
        if (bullet) bullet.setPosition(RULE_BULLET_X, -RULE_FIRST_LINE_HALF, 0);

        const gap = last ? 0 : RULE_DIVIDER_GAP_TOP + RULE_DIVIDER_HEIGHT + RULE_DIVIDER_GAP_BOTTOM;
        const rowHeight = textHeight + gap;
        const divider = row.getChildByName(RULE_DIVIDER_NODE);
        if (divider) {
            divider.active = !last;
            divider.setPosition(0, -(textHeight + RULE_DIVIDER_GAP_TOP + RULE_DIVIDER_HEIGHT / 2), 0);
        }
        const rowUi = row.getComponent(UITransform);
        if (rowUi) rowUi.height = rowHeight;
        return rowHeight;
    }

    private layoutRuleText(row: Node, rule: ILeagueHelpRule): number {
        const textNode = row.getChildByName(RULE_TEXT_NODE);
        const textUi = textNode ? textNode.getComponent(UITransform) : null;
        const rich = textNode ? textNode.getComponent(RichText) : null;
        if (!textNode || !textUi || !rich) return 0;
        // maxWidth 要在赋文本之前定好：RichText 换行宽度靠它，改晚了这一帧量到的高度是错的。
        if (rich.maxWidth !== RULE_TEXT_WIDTH) rich.maxWidth = RULE_TEXT_WIDTH;
        rich.string = `<b><color=${RULE_TITLE_COLOR}>${rule.title}</color><color=${RULE_BODY_COLOR}>${rule.body}</color></b>`;
        textNode.setPosition(RULE_TEXT_X, 0, 0);
        const lineHeight = rich.lineHeight;
        const lines = Math.max(1, Math.round(textUi.height / lineHeight - RICH_TEXT_BASELINE_RATIO));
        return lines * lineHeight;
    }

    private readonly onCloseClick = (): void => {
        this.closeByButton();
    };

    private readonly onConfirmClick = (): void => {
        this.closeByButton();
    };
}