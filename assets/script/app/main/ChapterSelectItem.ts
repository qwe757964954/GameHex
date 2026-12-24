import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { TerritoryIntent, TerritoryUiEvent } from '../territory/application/TerritoryEvents';
import { CHAPTER_SELECT_TEXTS } from './ChapterSelectTexts';
import {
    CHAPTER_SELECT_CHEST_COUNT,
    CHAPTER_SELECT_STATE,
    chapterChestClaimable,
    chapterClaimableIndexes,
    type IChapterSelectRow,
} from '../territory/model/ChapterSelectRows';

const { ccclass, property } = _decorator;

@ccclass('ChapterSelectItem')
export class ChapterSelectItem extends Component {
    @property({ type: PopupBase, group: '节点引用' })
    private panel: PopupBase = null!;

    @property({ type: Button, group: '节点引用' })
    private selectButton: Button = null!;

    @property({ type: UITransform, group: '节点引用' })
    private axis: UITransform = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: '底部对齐的黄色竖轴' })
    private axisFill: UITransform = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Dot：轴上圆点（当前章金 / 其它灰）' })
    private dot: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: '时间轴章节序号' })
    private dotLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'TitleBg：章节名黑底条' })
    private titleBg: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: '章节名称与状态' })
    private titleLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Scene：章节场景图' })
    private scene: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Scene/Lock：未开放章节压在场景图上的挂锁' })
    private lockIcon: Node = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Card/CountLabel：卡片左侧大数字' })
    private countLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: '通关格数说明' })
    private countCaption: Label = null!;

    @property({ type: [Sprite], group: '节点引用', tooltip: 'Card/Chest1..4：四个宝箱（同一个开/关帧集合）' })
    private chestSprites: Sprite[] = [];

    @property({ type: [Node], group: '节点引用', tooltip: 'Card/Chest1..4/Glow：达成那一档的宝箱光效' })
    private chestGlows: Node[] = [];

    @property({ type: Button, group: '节点引用', tooltip: 'Card：奖励框整框点击领取（点框一次领完该章可领档位）' })
    private rewardBoxButton: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Card/Track/TrackFill：横进度条黄色填充（FILLED 横向）' })
    private trackFill: Sprite = null!;

    @property({ type: [Sprite], group: '节点引用', tooltip: 'Card/Track/TrackDot1..4：刻度圆点' })
    private trackDots: Sprite[] = [];

    @property({ type: [Label], group: '节点引用', tooltip: 'Card/Tier1..4：各档所需通关格数' })
    private tierLabels: Label[] = [];

    @property({ type: SpriteFrame, group: '美术', tooltip: '当前章金色圆点 dot_on' })
    private dotOnFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '其它章节灰色圆点 dot_off' })
    private dotOffFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '已领取宝箱（开着）chest_on' })
    private chestOnFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '未领取宝箱（关着）chest_off' })
    private chestOffFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '已达成的刻度点 track_dot_on' })
    private trackDotOnFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '未达成的刻度点 track_dot_off' })
    private trackDotOffFrame: SpriteFrame = null!;

    @property({ type: [SpriteFrame], group: '美术', tooltip: '各章场景图，按 chapterId - 1 取；缺项回落第 1 张' })
    private chapterScenes: SpriteFrame[] = [];

    private chapterId = 0;
    private row: IChapterSelectRow | null = null;

    onClaim: ((chapterId: number) => void) | null = null;

    protected onLoad(): void {
        this.selectButton.node.on(Button.EventType.CLICK, this.selectChapter, this);
        this.rewardBoxButton.node.on(Button.EventType.CLICK, this.claimRewardBox, this);
    }

    private selectChapter(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, {
            intent: { kind: TerritoryIntent.SelectChapter, chapterId: this.chapterId },
        });
        this.panel.close();
    }

    private claimRewardBox(): void {
        const row = this.row;
        if (!row || !this.onClaim) return;
        if (chapterClaimableIndexes(row.chestLevel, row.claimedIndexes).length === 0) return;
        this.onClaim(row.chapterId);
    }

    render(row: IChapterSelectRow, nextReached: boolean, pending: boolean = false): void {
        const locked = row.state === CHAPTER_SELECT_STATE.Locked;
        this.chapterId = row.chapterId;
        this.row = row;
        this.selectButton.interactable = row.reached;
        const status = locked ? CHAPTER_SELECT_TEXTS.notUnlocked
            : row.current ? CHAPTER_SELECT_TEXTS.currentChapter
            : row.state === CHAPTER_SELECT_STATE.Cleared ? CHAPTER_SELECT_TEXTS.stagePassClaimed : '';
        this.titleLabel.string = status ? `${row.title}  ·  ${status}` : row.title;
        this.titleLabel.color = row.current && !locked ? COMMON_THEME_COLORS.chapterHighlight : COMMON_THEME_COLORS.white;
        this.titleBg.color = locked ? COMMON_THEME_COLORS.chapterStripLocked : COMMON_THEME_COLORS.chapterSceneNormal;
        this.scene.color = locked ? COMMON_THEME_COLORS.chapterSceneLocked : COMMON_THEME_COLORS.chapterSceneNormal;
        this.scene.spriteFrame = this.chapterScenes[row.chapterId - 1] ?? this.chapterScenes[0] ?? null;

        const showProgress = !locked && row.total > 0;
        this.countLabel.string = locked ? '—' : showProgress ? `${row.count}/${row.total}` : String(row.count);
        this.countLabel.color = showProgress ? COMMON_THEME_COLORS.chapterHighlight : COMMON_THEME_COLORS.white;
        this.countCaption.string = showProgress
            ? CHAPTER_SELECT_TEXTS.chapterCompletion(row.percent) : CHAPTER_SELECT_TEXTS.chapterPassedCells;
        this.dotLabel.string = String(row.index);
        this.dot.spriteFrame = row.current && !locked ? this.dotOnFrame : this.dotOffFrame;
        this.axisFill.node.active = row.reached;
        this.axisFill.height = nextReached ? this.axis.height : this.axis.height / 2 + this.dot.node.position.y;
        this.lockIcon.active = locked;
        this.applyChests(row, pending);
    }

    private applyChests(row: IChapterSelectRow, pending: boolean): void {
        const level = row.chestLevel;
        for (let i = 0; i < CHAPTER_SELECT_CHEST_COUNT; i++) {
            const index = i + 1;
            const reached = i < level;
            this.tierLabels[i].string = String(row.chestTargets[i] ?? '—');
            this.tierLabels[i].color = reached ? COMMON_THEME_COLORS.chapterHighlight : COMMON_THEME_COLORS.white;
            // 开着只在领取后展示；已达成的可领取档位仍显示关箱（配发光提示）。
            const claimed = row.claimedIndexes.includes(index);
            this.chestSprites[i].spriteFrame = claimed ? this.chestOnFrame : this.chestOffFrame;
            this.trackDots[i].spriteFrame = reached ? this.trackDotOnFrame : this.trackDotOffFrame;
            // 只有已达成且未领取的档位发光；已领取/未达成都不发光。
            this.chestGlows[i].active = chapterChestClaimable(level, row.claimedIndexes, index);
        }
        // 整框一个按钮：该章还有可领档位且未在领奖中才可点（一次领完该章全部可领档位）。
        this.rewardBoxButton.interactable = !pending
            && chapterClaimableIndexes(level, row.claimedIndexes).length > 0;
        this.trackFill.fillRange = this.trackProgress(row);
    }

    private trackProgress(row: IChapterSelectRow): number {
        const tiers = row.chestTargets;
        if (!tiers.length) return 0;
        const level = row.chestLevel;
        if (level >= tiers.length) return 1;
        const start = level === 0 ? 0 : tiers[level - 1];
        return (level + (row.count - start) / (tiers[level] - start)) / tiers.length;
    }
}
