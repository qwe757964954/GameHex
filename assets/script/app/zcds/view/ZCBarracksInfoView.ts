import { _decorator, Button, Component, Label, Node, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
import { formatSkillDescMarkup, type SkillDescColors } from '../../card/CardSkillDescMarkup';
import type { IZCBarracksInfoPresentation } from '../model/ZCBarracksInfo';
import { ZCBarracksSkillItemView } from './ZCBarracksSkillItemView';

const { ccclass, property } = _decorator;

const ZC_BARRACKS_TIP_NUMBER_COLOR = '#5FB0FF';

const ZC_BARRACKS_TIP_DESC_COLORS: SkillDescColors = Object.freeze({
    boost: ZC_BARRACKS_TIP_NUMBER_COLOR,
    plain: ZC_BARRACKS_TIP_NUMBER_COLOR,
});

export const ZC_BARRACKS_TIP_DESC_WIDTH = 185;
export const ZC_BARRACKS_TIP_DESC_HEIGHT = 72;

const TIP_FONT_MAX = 14;
const TIP_LINE_GAP = 6;

const TIP_FONT_MIN = 6;

function tipCharEm(char: string): number {
    const code = char.charCodeAt(0);
    return code >= 0x2e80 && code <= 0xffef ? 1 : 0.5;
}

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
        for (const item of this.skillItems) {
            item.node.on(Button.EventType.CLICK, this.onSkillItemClick, this);
        }
    }

    private onSkillItemClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const index = this.skillItems.findIndex(item => item.node === node);
        if (index >= 0) this.showSkill(index);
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

        this.tipTitle.string = skill.name || '技能';
        const description = skill.description || '暂无技能说明';

        const width = this.tipDesc.node.getComponent(UITransform).width;
        if (width > 0 && this.tipDesc.maxWidth !== width) this.tipDesc.maxWidth = width;

        const size = fitZCBarracksTipFontSize(description, width > 0 ? width : ZC_BARRACKS_TIP_DESC_WIDTH);
        this.tipDesc.fontSize = size;
        this.tipDesc.lineHeight = size + TIP_LINE_GAP;

        this.tipDesc.string = formatSkillDescMarkup(description, ZC_BARRACKS_TIP_DESC_COLORS, true);
        this.tipNode.active = true;
    }
}
