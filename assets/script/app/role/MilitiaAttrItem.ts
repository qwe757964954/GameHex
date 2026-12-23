import { _decorator, Component, Label } from 'cc';

const { ccclass, property } = _decorator;

const ATTR_VALUE_PATTERN = /^(.*?)([+-]\d+(?:\.\d+)?(?:%|s)?)$/;
const COMPOUND_DESC_PATTERN = /[，,；;]|[+-]\d/;
const FIRST_VALUE_PATTERN = /[+-]\d+(?:\.\d+)?(?:%|s)?/;

export function splitTalentAttr(text: string): { name: string; value: string } {
    const matched = ATTR_VALUE_PATTERN.exec(text);
    if (!matched) return { name: text, value: '' };
    if (COMPOUND_DESC_PATTERN.test(matched[1])) {
        const first = FIRST_VALUE_PATTERN.exec(text);
        return { name: text, value: first ? first[0] : '' };
    }
    return { name: matched[1], value: matched[2] };
}

@ccclass('MilitiaAttrItem')
export class MilitiaAttrItem extends Component {
    @property({ type: Label, tooltip: 'Desc：属性名' })
    desc: Label = null!;

    @property({ type: Label, tooltip: 'Value：属性值（属性加成行与特殊属性行均可绑定）' })
    value: Label | null = null;

    render(text: string): void {
        if (!this.value) {
            this.desc.string = text;
            return;
        }
        const attr = splitTalentAttr(text);
        this.desc.string = attr.name;
        this.value.string = attr.value;
    }
}