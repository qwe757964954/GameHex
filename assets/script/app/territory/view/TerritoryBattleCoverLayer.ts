import { _decorator, Component, UIOpacity, UITransform } from 'cc';
import { applyUiOpacity } from './TerritoryViewUtil';

const { ccclass, property } = _decorator;

/**
 * 过场云盖层容器组件（挂于 `TerritoryBattleCover.prefab` 根节点）。
 * 自洽管理容器尺寸、整层透明度与显隐，避免外部直接操作内部 UITransform 与 UIOpacity。
 */
@ccclass('TerritoryBattleCoverLayer')
export class TerritoryBattleCoverLayer extends Component {
    @property({ type: UITransform, tooltip: '根节点 UITransform' })
    viewTransform: UITransform = null!;

    @property({ type: UIOpacity, tooltip: '整层淡入淡出用的 UIOpacity' })
    layerOpacity: UIOpacity = null!;

    resize(width: number, height: number): void {
        if (this.viewTransform?.isValid) this.viewTransform.setContentSize(width, height);
    }

    setOpacity(alpha: number): void {
        applyUiOpacity(this.layerOpacity, alpha);
    }

    setVisible(visible: boolean): void {
        if (this.node?.isValid && this.node.active !== visible) this.node.active = visible;
    }
}
