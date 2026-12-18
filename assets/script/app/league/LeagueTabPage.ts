import { _decorator, Component, instantiate, Node, Prefab, Vec3 } from 'cc';
import { LeagueJoinPage } from './LeagueJoinPage';

import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueTabEvent } from './LeagueTabEvents';

const { ccclass, property } = _decorator;

@ccclass('LeagueTabPage')
export class LeagueTabPage extends Component {
    static prefabPath = 'ui/League/LeagueTab';

    @property({ type: Prefab, tooltip: '已入盟页预制体（ui/League/League，主页外壳）' })
    joinedPage: Prefab = null!;

    @property({ type: Prefab, tooltip: '未入盟页预制体（ui/League/LeagueJoin）' })
    joinPage: Prefab = null!;

    private currentPage: Node | null = null;

    private showingJoined: boolean | null = null;
    refresh(force = false): void { EventMgr.instance.emit(LeagueTabEvent.Refresh, { force }); }

    showPage(joined: boolean): LeagueJoinPage | null {
        this.showingJoined = joined;
        const prefab = joined ? this.joinedPage : this.joinPage;
        this.currentPage?.destroy();
        this.currentPage = instantiate(prefab);
        this.currentPage.setParent(this.node);
        this.currentPage.setPosition(Vec3.ZERO);

        return this.currentPage.getComponent(LeagueJoinPage);
    }

    get isShowingJoinPage(): boolean {
        return this.showingJoined === false;
    }

    get currentPageNode(): Node | null {
        return this.currentPage;
    }

}
