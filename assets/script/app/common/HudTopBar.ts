import { _decorator, Component, type SpriteFrame } from 'cc';
import { ResBar, type IResBarEntry } from './ResBar';
import { MainResBar } from '../main/MainResBar';

const { ccclass, property } = _decorator;

/**
 * 顶栏公共件：玩家卡（头像/等级/名字/战力/经验条）+ 资源栏。
 * 领地页 TopHud 与大地图 TopHud 共用同一份 prefab；内部排版只在这里维护一次，
 * 两侧只通过嵌套实例覆写区分：顶栏高度/位置、资源栏布局（领地 2 格横排 / 大地图 2 列网格）、
 * 经验条语义（领地章节开地进度 / 大地图等级经验）与槽位图标。
 */
@ccclass('HudTopBar')
export class HudTopBar extends Component {
    @property({ type: MainResBar, tooltip: 'PlayerCard：玩家卡（头像/昵称/等级/经验条/战力，走 CmdRole 数据链）' })
    playerCard: MainResBar = null!;

    @property({ type: ResBar, tooltip: 'ResBar：资源栏（领地 2 格横排；大地图基地 4 格 / 世界 5 格 2 列网格）' })
    resBar: ResBar = null!;

    setPortraitFrame(frame: SpriteFrame | null): void {
        this.playerCard.setPortraitFrame(frame);
    }

    renderEntries(entries: readonly IResBarEntry[]): void {
        this.resBar.renderEntries(entries);
    }
}