import { _decorator, Component, Node, Label, Sprite, Button, SpriteFrame } from 'cc';
import { FW } from '../../framework/FW';
import { RedDot } from '../common/RedDot';
import { LeagueDiscountPage } from './LeagueDiscountPage';
import { LeagueDonatePage } from './LeagueDonatePage';
import { LeagueHallPage } from './LeagueHallPage';
import { LeagueStorePage } from './LeagueStorePage';
import { LeagueNorthExpeditionPage } from './LeagueNorthExpeditionPage';
import { LeagueTaskPage } from './LeagueTaskPage';
import { LEAGUE_MAIN_ART } from './LeagueArt';
import { loadLeagueBannerFrames } from './LeagueBannerArt';
import { leagueRepository, type ILeagueEntryRedDots, type ILeagueRepository } from './LeagueRepository';
import {
    LEAGUE_ENTRANCES,
    LEAGUE_ENTRANCE_RED_DOT,
    LEAGUE_ENTRANCE_RED_DOT_SOURCE,
    LEAGUE_INFO_PLACEHOLDER,
    leagueEntranceByNode,
    type ILeagueEntrance,
    type ILeagueUnionRow,
    LeagueEntranceRedDotSource, LeagueEntranceKey
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { openLeagueHelp } from './LeagueHelp';

const { ccclass, property } = _decorator;

export function leagueEntranceRedDotOn(source: LeagueEntranceRedDotSource, dots: ILeagueEntryRedDots): boolean {
    switch (source) {
        case LeagueEntranceRedDotSource.Discount: return dots.discount;
        case LeagueEntranceRedDotSource.Task: return dots.task;
        case LeagueEntranceRedDotSource.North: return dots.north;
        case LeagueEntranceRedDotSource.None: return false;
        default: return false;
    }
}

@ccclass('LeaguePage')
export class LeaguePage extends Component {
    static prefabPath = 'ui/League/League';

    @property({ type: Node, tooltip: 'Banner：联盟旗帜容器（底 / 外框 / 旗面）' })
    banner: Node = null;

    @property({ type: Sprite, tooltip: 'Banner/ColorIcon：旗面（随联盟颜色切图）' })
    bannerColor: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Banner/Frame：选中态外框（未选中时隐藏）' })
    bannerFrame: Sprite = null!;

    @property({ type: Label, tooltip: 'LabName：联盟名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabLv：联盟等级' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabUserCount：成员数' })
    memberLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnHelp：玩法说明（未落地 ⇒ 提示）' })
    helpButton: Node = null!;

    private bannerColorIndex = 0;

    private bannerFrames: (SpriteFrame | null)[] | null = null;
    private bannerRevision = 0;

    private readonly entranceRedDots = new Map<string, Node>();

    private revision = 0;

    onLoad(): void {
        this.bindEntrances();
        this.applyInfoTexts(null);
        void this.applyBannerColor(this.bannerColorIndex);
        void this.refresh();
    }

    onDestroy(): void {
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    async refresh(): Promise<void> {
        const revision = ++this.revision;
        const [snapshot, redDots] = await Promise.all([
            this.repository.load(),
            this.repository.loadLeagueEntryRedDots(),
        ]);
        if (!this.alive || revision !== this.revision) return;
        this.applyInfoTexts(snapshot.myUnion);
        if (snapshot.myUnion) void this.applyBannerColor(snapshot.myUnion.icon);
        this.applyEntranceRedDots(redDots);
    }

    private applyInfoTexts(union: ILeagueUnionRow | null | undefined): void {
        this.nameLabel.string = union?.name || LEAGUE_INFO_PLACEHOLDER.name;
        this.levelLabel.string = union
            ? `${union.level}${LEAGUE_TEXTS.hall.lvSuffix}`
            : LEAGUE_INFO_PLACEHOLDER.level;
        this.memberLabel.string = union
            ? `${LEAGUE_TEXTS.union.memberPrefix}${union.count}/${union.maxCount}`
            : LEAGUE_INFO_PLACEHOLDER.memberCount;
    }

    private bindEntrances(): void {
        for (let index = 0; index < LEAGUE_ENTRANCES.length; index += 1) {
            const entrance = LEAGUE_ENTRANCES[index];
            const node = this.node.getChildByName(entrance.node);
            if (!node) {
                console.warn(`[League] 找不到节点：${entrance.node}（入口「${entrance.label}」点击不会生效）`);
                continue;
            }
            const button = node.getComponent(Button);
            if (!button) {
                console.warn(`[League] ${entrance.node} 上没有 cc.Button，点击不会生效`);
                continue;
            }
            button.node.on(Button.EventType.CLICK, this.onEntranceButtonClick, this);

            const redDot = node.getChildByName(LEAGUE_ENTRANCE_RED_DOT);
            if (redDot) this.entranceRedDots.set(entrance.key, redDot);
            else if (LEAGUE_ENTRANCE_RED_DOT_SOURCE[entrance.key] !== LeagueEntranceRedDotSource.None) {
                console.warn(`[League] ${entrance.node} 下找不到 ${LEAGUE_ENTRANCE_RED_DOT}，该入口红点不会生效`);
            }
        }

        const help = this.helpButton.getComponent(Button);
        help.node.on(Button.EventType.CLICK, this.onHelpClick, this);
    }

    private onEntranceButtonClick(button?: Button): void {
        const nodeName = button?.node?.name;
        if (nodeName) this.onEntranceClick(nodeName);
    }

    private onEntranceClick(nodeName: string): void {
        const entrance = leagueEntranceByNode(nodeName);
        if (!entrance) return;
        if (!entrance.landed) {
            FW.showTip(LEAGUE_TEXTS.tip.notOpen);
            return;
        }
        switch (entrance.key) {
            case LeagueEntranceKey.LayerLeagueHall:
                void LeagueHallPage.open({});
                return;
            case LeagueEntranceKey.LayerLeagueStore:
                void LeagueStorePage.open({});
                return;
            case LeagueEntranceKey.LayerLeagueDiscount:
                void LeagueDiscountPage.open({});
                return;
            case LeagueEntranceKey.LayerLeagueDonate:
                void LeagueDonatePage.open({});
                return;
            case LeagueEntranceKey.LayerLeagueTask:
                void LeagueTaskPage.open({});
                return;
            case LeagueEntranceKey.LayerLeagueNorthernExpedition:
                void LeagueNorthExpeditionPage.open({});
                return;
            default:
                console.warn(`[League] 入口 ${entrance.node}（${entrance.key}）标了 landed 但还没有分发分支`);
                FW.showTip(LEAGUE_TEXTS.tip.notOpen);
        }
    }

    applyEntranceRedDots(dots: ILeagueEntryRedDots): void {
        for (const entrance of LEAGUE_ENTRANCES) {
            const node = this.entranceRedDots.get(entrance.key);
            if (!node) continue;
            const on = leagueEntranceRedDotOn(LEAGUE_ENTRANCE_RED_DOT_SOURCE[entrance.key], dots);
            const redDot = node.getComponent(RedDot);
            if (redDot) redDot.setRedDot(on ? 1 : 0);
            else node.active = on;
        }
    }

    redDotEntrances(): readonly ILeagueEntrance[] {
        return LEAGUE_ENTRANCES.filter((entrance) => this.entranceRedDots.has(entrance.key));
    }

    private onHelpClick(): void {
        openLeagueHelp('league');
    }

    async applyBannerColor(colorIndex: number): Promise<void> {
        this.bannerColorIndex = colorIndex;
        const revision = ++this.bannerRevision;

        if (!this.bannerFrames) {
            const frames = await loadLeagueBannerFrames();
            if (!this.alive || revision !== this.bannerRevision) return;
            this.bannerFrames = frames;
        }
        const frame = this.bannerFrames[colorIndex] ?? null;
        this.bannerColor.spriteFrame = frame;
    }

    private get alive(): boolean {
        return !!this.node && this.node.isValid;
    }

    static bannerBaseArt(): string {
        return LEAGUE_MAIN_ART.bannerBase;
    }

    static bannerFrameArt(): string {
        return LEAGUE_MAIN_ART.bannerFrame;
    }
}

