import { _decorator, Component } from 'cc';

import { EventMgr } from '../../framework/event/EventMgr';
import { StoreEvent, type IStoreActionEvent } from './StoreEvents';

const { ccclass } = _decorator;

/**
 * 商城页主控（Store.prefab）。商城是主界面底部第 0 格，整页实例化、切走即销毁，
 * 没有弹窗语义，所以直接继承 Component。
 *
 * 版面由 Bg、ShopPanel、Npc、ResBar 和 ScrollView 组成；ScrollView 的 content
 * 依次放 5 个分段 prefab。资源条复用公共 ResBar，显示哪几格由 prefab 的 resKeys 决定
 * （商城 = 铜币 + 体力 + 幻灵玉，前两格与主界面 HUD 同一套货币）。
 *
 * 5 个分段是**嵌套 prefab 实例**：它们不能反向引用本页（编辑器不支持跨 prefab 反向引用），
 * 所以分段页把点击意图发到 `StoreEvent.SectionAction`，由本页补上自身身份再转发给控制器 ——
 * 控制器只认本页这一个来源，多实例不会互相消费。
 */
@ccclass('StorePage')
export class StorePage extends Component {
    /** 目录名大小写必须和磁盘一致；真机热更包对路径大小写敏感。 */
    static prefabPath = 'ui/Store/Store';

    onLoad(): void {
        EventMgr.instance.on(StoreEvent.SectionAction, this.onSectionAction, this);
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
    }

    /** 段页发来的意图：补上本页作为来源，控制器才认（见 `StoreController.onAction`）。 */
    private onSectionAction(event: IStoreActionEvent): void {
        EventMgr.instance.emit(StoreEvent.Action, event, this);
    }
}
