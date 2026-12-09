/**
 * 「解锁新角色」全屏展示的数据（2026-12-08）。
 *
 * 只带三样：按品阶换的整屏背景、角色立绘、角色名。
 * 解锁是 0 → 1，没有「旧属性 → 新属性」可比，所以不摆升级弹窗那套属性框 / 进度条 /
 * 技能链 —— 用户口径「内容只有标题、立绘、名字、点击关闭提示」。
 */
import type { SpriteFrame } from 'cc';

export interface ICardUnlockedContent {
    /**
     * 按品阶切换的 720×1610 整屏背景（`image/carddetail_bg/kpxx_bg_01..04`）。
     * 与升级成功弹窗**同一组图**（用户：「界面背景颜色使用对应卡牌品阶的颜色」）。
     */
    readonly background: SpriteFrame | null;
    /** 角色立绘；为空时整块立绘收起（背景与名字仍显示）。 */
    readonly hero: SpriteFrame | null;
    readonly name: string;
}
