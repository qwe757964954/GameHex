import { _decorator, Component } from 'cc';
import { RoleBagTabItem } from './RoleBagTabItem';
import type { RoleBagTabId } from './RoleTypes';

const { ccclass, property } = _decorator;

@ccclass('RoleBagTabGroup')
export class RoleBagTabGroup extends Component {
    @property({ type: [RoleBagTabItem], tooltip: '三个背包页签：BagTabGem / BagTabEquip / BagTabItem' })
    items: RoleBagTabItem[] = [];

    select(tab: RoleBagTabId | null): void {
        for (const item of this.items) item.setSelected(item.tabId === tab);
    }

    item(tab: RoleBagTabId): RoleBagTabItem {
        const found = this.items.find(entry => entry.tabId === tab);
        if (!found) throw new Error(`[RoleBagTabGroup] 缺页签实例: tab=${tab}`);
        return found;
    }

    clearRedDots(): void {
        for (const item of this.items) item.setRedDot(0);
    }
}
