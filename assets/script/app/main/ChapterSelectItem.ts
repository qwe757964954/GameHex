import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { CHAPTER_SELECT_STATE, type IChapterSelectRow } from '../territory/model/ChapterSelectRows';

const { ccclass, property } = _decorator;

/**
 * 「章节选择」弹窗的一行（列表模板，由面板 clone 后渲染）：锁定 / 进行中 / 已通关三套切图，
 * 当前章切换金色华丽底框并显示左上角「进行中」彩带；行点击由面板统一绑，模板不自己订阅。
 */
@ccclass('ChapterSelectItem')
export class ChapterSelectItem extends Component {
    @property({ type: Sprite, group: '节点引用', tooltip: 'RowBg：普通/锁定行底板' })
    private rowBg: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'CurrentRing：当前章节金色华丽底框与星光' })
    private currentRing: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'CurrentRibbon：当前章节左上角「进行中」彩带' })
    private currentRibbon: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'NumBlock：序号块底板' })
    private numBlock: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'NumBlock/IndexLabel：序号（1 起）' })
    private indexLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'NameLabel：章节名' })
    private titleLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'StatusBlock：完成度状态块（锁定时整块隐藏）' })
    private statusBlock: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'StatusBlock：状态块底板（绿 / 金）' })
    private statusBg: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'StatusBlock/PercentLabel：完成度百分比' })
    private percentLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'StatusBlock/CompleteLabel：「完成度」小字' })
    private completeLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'LockIcon：挂锁（仅锁定行显示）' })
    private lockIcon: Node = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '普通解锁行底板 row_base' })
    private rowBaseFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '锁定行底板 row_locked' })
    private rowLockedFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '金色序号块 num_block' })
    private numBlockFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '灰米序号块 num_block_lock' })
    private numBlockLockFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '翠绿状态块 status_green（未通关）' })
    private statusGreenFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '美术', tooltip: '金黄状态块 status_gold（已通关）' })
    private statusGoldFrame: SpriteFrame = null!;

    /** 幂等渲染：全量赋值，不做差异比较（列表最多 8 行，开销可忽略）。 */
    render(row: IChapterSelectRow): void {
        const locked = row.state === CHAPTER_SELECT_STATE.Locked;
        this.rowBg.node.active = !row.current;
        if (!row.current) {
            this.rowBg.spriteFrame = locked ? this.rowLockedFrame : this.rowBaseFrame;
        }
        this.currentRing.node.active = row.current;
        this.currentRibbon.active = row.current;
        this.numBlock.spriteFrame = locked ? this.numBlockLockFrame : this.numBlockFrame;
        this.indexLabel.string = String(row.index);
        this.indexLabel.color = locked
            ? COMMON_THEME_COLORS.chapterNumLocked
            : COMMON_THEME_COLORS.chapterNumUnlocked;
        this.indexLabel.outlineColor = locked
            ? COMMON_THEME_COLORS.chapterNumLockedOutline
            : COMMON_THEME_COLORS.chapterNumUnlockedOutline;
        this.titleLabel.string = row.title;
        this.titleLabel.color = locked
            ? COMMON_THEME_COLORS.chapterTitleLocked
            : COMMON_THEME_COLORS.chapterTitleUnlocked;
        this.titleLabel.outlineColor = locked
            ? COMMON_THEME_COLORS.chapterTitleLockedOutline
            : COMMON_THEME_COLORS.chapterTitleUnlockedOutline;
        this.statusBlock.active = !locked;
        this.lockIcon.active = locked;
        if (locked) return;
        const cleared = row.state === CHAPTER_SELECT_STATE.Cleared;
        this.statusBg.spriteFrame = cleared ? this.statusGoldFrame : this.statusGreenFrame;
        const ink = cleared ? COMMON_THEME_COLORS.chapterInkGold : COMMON_THEME_COLORS.chapterInkGreen;
        const outline = cleared
            ? COMMON_THEME_COLORS.chapterInkGoldOutline
            : COMMON_THEME_COLORS.chapterInkGreenOutline;
        this.percentLabel.color = ink;
        this.percentLabel.outlineColor = outline;
        this.completeLabel.color = ink;
        this.completeLabel.outlineColor = outline;
        this.percentLabel.string = `${row.percent}%`;
        this.completeLabel.string = '完成度';
    }
}
