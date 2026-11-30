import { _decorator, Component, Label } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 洗炼对比弹窗的单行词条（对应 `EquipWash.prefab` 的 `item`：装饰圆点 `Dot` + 文字 `Label` + 分隔线 `Line`）。
 *
 * 行内 `Dot` 自身也是 `cc.Label`（内容是 `●`，20×26）。所以文字**只能靠 prefab 绑定的 `label` 写**：
 * `getComponentInChildren(Label)` 会先命中圆点，把词条写进装饰符号里、真正的文字节点一直为空。
 */
@ccclass('EquipWashAttrItem')
export class EquipWashAttrItem extends Component {
    @property({ type: Label, tooltip: '词条文字（行内 Label，不是装饰圆点 Dot）' })
    label: Label = null!;

    /** 空串 = 该行没有词条：整行收起（行被复用时靠自身幂等，不靠外部补 active）。 */
    setEffect(text: string): void {
        this.label.string = text;
        this.node.active = text !== '';
    }
}
