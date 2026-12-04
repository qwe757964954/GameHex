import type { Node } from 'cc';
import type { IMainNavBarBorrow } from '../../main/MainTabHost';

/**
 * 世界页里挂底栏的落点。
 *
 * `dock` 是 `BigMapPageLayout` 在 Inspector 上绑定的 `DesignDock`，`pageHeight` 也由该组件提供；
 * 这里不再按节点名在页面层级里找「页面渲染面」和「建造面板」。
 */
export interface IBigMapNavigationAnchor {
    readonly dock: Node;
    readonly pageHeight: number;
}

/**
 * 把主界面底栏临时借进世界页：挂到 `DesignDock` 的父节点上、排在它前面，贴页面底边。
 *
 * 导航节点属于主界面（`MainTabHost`），它的 `Widget` 停用与恢复由借用句柄 `bar.release` 负责；
 * 本函数只做「换父节点 / 排顺序 / 贴底」，返回的 `restore` 幂等。
 */
export function mountBigMapNavigation(bar: IMainNavBarBorrow, anchor: IBigMapNavigationAnchor): { restore: () => void } {
    const navigation = bar.node;
    const parent = navigation.parent;
    const index = navigation.getSiblingIndex();
    const position = navigation.position.clone();
    // 与 `DesignDock` 同父同层：底栏排在它前面，页面自己的建造面板仍然盖住底栏。
    navigation.setParent(anchor.dock.parent);
    navigation.setSiblingIndex(anchor.dock.getSiblingIndex());
    navigation.setPosition(0, -anchor.pageHeight / 2 + bar.height / 2, 0);
    let restored = false;
    return {
        restore: () => {
            if (restored) return;
            restored = true;
            if (navigation.isValid) {
                navigation.setParent(parent?.isValid ? parent : null);
                navigation.setSiblingIndex(index);
                navigation.setPosition(position);
            }
            bar.release();
        },
    };
}
