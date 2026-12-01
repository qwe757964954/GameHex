import { _decorator, Component, Graphics, Node, Sprite, UIOpacity, UITransform } from 'cc';

const { ccclass, property } = _decorator;

/**
 * `TerritoryChest.prefab` 的固定引用表。
 *
 * 开箱视图是纯类（不长在组件树上），拿不到 Inspector 引用；结构、模板与静态尺寸
 * 全部以 prefab 为真源，这里只把节点/组件翻译给 `TerritoryChestView`，
 * 不持有状态、不写业务、不做查询。
 */
@ccclass('TerritoryChestViewBinding')
export class TerritoryChestViewBinding extends Component {
    @property({ type: UITransform, group: '根节点', tooltip: '根节点 UITransform：按视口写覆盖层尺寸' })
    rootTransform: UITransform = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Backdrop：暗角' })
    backdrop: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Beam：光柱 / 落点光环' })
    beam: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Rainbow：六段彩虹光束' })
    rainbow: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Stars：四角星光' })
    stars: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Rays：金色放射光条' })
    rays: Graphics = null!;

    @property({ type: Graphics, group: '绘制层', tooltip: 'Glow：箱口光晕' })
    glow: Graphics = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Stage：镜头层（光效 / 宝箱 / 喷泉的父节点）' })
    stage: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Chest：动画缩放层' })
    chest: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'ChestArt：宝箱美术（一张图换帧）' })
    chestArt: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'ChestArt 的 Sprite' })
    chestSprite: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'ChestArt 的 UITransform（按帧 rect 写尺寸）' })
    chestTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: 'Chest 的 UIOpacity（收尾淡出）' })
    chestOpacity: UIOpacity = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Fountain：喷泉粒子的父节点' })
    fountain: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Fly：飞向资源栏粒子的父节点' })
    flyLayer: Node = null!;

    @property({ type: Node, group: '模板', tooltip: 'Fly/FlySlot：飞行粒子模板（active=false）' })
    flyTemplate: Node = null!;

    @property({ type: Node, group: '模板', tooltip: 'Fountain/FountainSlot：喷泉粒子模板（active=false）' })
    fountainTemplate: Node = null!;

    @property({ tooltip: '飞行默认落点距屏幕上沿（像素）；页面可再用 setCatchPoint 覆盖' })
    catchTopInset = 46;
}
