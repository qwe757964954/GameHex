/**
 * 引导台词与角色立绘配置，纯 TS，不 import cc。
 * 台词来自 remoteRef/guideDialog.json；立绘用代码映射，只有艾莉丝（静图）与豌豆射手（骨骼）两套资源
 * （豌豆射手同时挂「卡牌系统」这个说话人别名），不走配表，写错角色名会编译报错。
 * 未登记角色返回 null，表现层只显示台词 —— 「冒险家」（玩家本人）说话不配立绘，
 * 女主角的静图只给艾莉丝专用（用户 2026-12-15）。
 */

import { spriteFramePathOf } from '../../ArtPaths';

/** 一句台词。 */
export interface GuideDialogLine {
    /** 句 id，数字：组序号 × 100 + 句序号，例如 D01a 为 101。 */
    readonly id: number;
    /** 组 id（`D01`），与 `guideStep.dialogId` 对齐。 */
    readonly group: string;
    /** 组内顺序，从 1 开始。 */
    readonly order: number;
    /** 说话人显示名。 */
    readonly speaker: string;
    readonly content: string;
    /**
     * 选项键（`a`/`b`/`c`…）；空串 = 普通台词。
     *
     * 非空表示这句是**玩家的选项**：不播进对话条，而是变成一颗按钮；同组内连续多条
     * = 一屏并列的按钮，表里的先后就是按钮自上而下的顺序。
     */
    readonly optionKey: string;
    /** 点了这个选项之后播哪一句（台词 id）；0 = 直接接下一条。 */
    readonly replyId: number;
    /**
     * 这句台词播放时引导光圈要指向的焦点（`GuideFocusAnchor.key`）；空串 = 沿用所在步骤的焦点。
     *
     * 收窄成「逐句」而不是「每步一个」的原因：巡逻宝箱的救援对话要在**同一组台词里**
     * 先把光圈挪到「奖励说明」、再挪到「守护怪」，而 `guideStep.focusNode` 一步只能有一个。
     * 写在台词行上，策划改一句的指向不用新开一步、也不用改步骤链。
     */
    readonly focusNode: string;
}

/**
 * 玩家选项按钮的九宫格底图（用户 2026-12-07：「对话框按钮用现有的按钮做九宫格拉伸」）。
 *
 * 就是公共亮黄主按钮（90×90 极简九宫，边框 24/44/20/40）：黑描边 + 圆角 + 左上高光，
 * 拉宽只重复中段，边角不变形。走 `resources` 包，实际加载路径由 `spriteFramePathOf` 拼。
 */
export const GUIDE_OPTION_BUTTON_FRAME = 'image/common/ui/button/btn_primary_yellow';

/**
 * 说话人的立绘来源：sprite 是单张静图，prefab 是骨骼动画，两者都不需要单独出立绘。
 */
export interface GuidePortraitAsset {
    readonly kind: 'sprite' | 'prefab';
    /** `sprite` = 图片资源路径（不带 `/spriteFrame`）；`prefab` = prefab 路径。 */
    readonly asset: string;
}

const GUIDE_PORTRAITS = {
    // 女主角。2026-12-14 起台词表统一写「艾莉丝」（用户口径），旧表写的是「埃莉斯」——
    // 两个名字都登记，别让换名字变成「对话条只剩名字、没有立绘」。同一张图，两条键。
    艾莉丝: { kind: 'sprite', asset: 'image/guide/guide_elis' },
    埃莉斯: { kind: 'sprite', asset: 'image/guide/guide_elis' },
    // 「卡牌系统」是豌豆游侠本尊（土里躺了五百年的那位）改的口径，立绘仍是同一套骨骼；
    // 台词表 2026-12-04 起统一写 `卡牌系统`，这里给它一条别名，别让对话条只剩名字没有角色。
    卡牌系统: { kind: 'prefab', asset: 'skel/豌豆射手/豌豆射手' },
    豌豆游侠: { kind: 'prefab', asset: 'skel/豌豆射手/豌豆射手' },
    // 「冒险家」= 玩家本人，**不登记立绘**（用户 2026-12-15：「冒险家讲话时不用展示女主角的形象，
    // 女主角的形象是艾莉丝讲话专用的」）。他的台词大多是选项按钮，少数普通台词（如 D19 收尾）
    // 只显示名字与台词，不借女主的图；`getGuidePortraitAsset('冒险家')` 走未登记分支返回 null。
} as const;

/** 已登记的说话人。写错名字编译期就报错。 */
export type GuidePortraitSpeaker = keyof typeof GUIDE_PORTRAITS;

/** 已登记的立绘清单（`speaker` + 来源描述），供 application 层批量预加载。 */
export const GUIDE_PORTRAIT_ENTRIES: readonly ({ readonly speaker: string } & GuidePortraitAsset)[] =
    (Object.keys(GUIDE_PORTRAITS) as GuidePortraitSpeaker[]).map((speaker) => ({
        speaker,
        ...GUIDE_PORTRAITS[speaker],
    }));

/** 立绘来源；未登记 / 空名返回 `null`（表现层据此藏立绘，不留白框）。 */
export function getGuidePortraitAsset(speaker: string): GuidePortraitAsset | null {
    return speaker in GUIDE_PORTRAITS ? GUIDE_PORTRAITS[speaker as GuidePortraitSpeaker] : null;
}

/**
 * 资源加载路径。sprite 必须带 /spriteFrame，裸路径会报 Bundle resources doesn't contain。
 */
export function getGuidePortraitLoadPath(speaker: string): string | null {
    const portrait = getGuidePortraitAsset(speaker);
    if (!portrait) return null;
    return portrait.kind === 'sprite' ? spriteFramePathOf(portrait.asset) : portrait.asset;
}

/** 解析台词表。缺 `id` / `content` 的行丢弃（半行数据无法播放）。 */
export function parseGuideDialogLines(rows: readonly unknown[]): GuideDialogLine[] {
    const out: GuideDialogLine[] = [];
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const raw = row as Record<string, unknown>;
        const id = Number(raw.id);
        const content = typeof raw.content === 'string' ? raw.content : '';
        if (!Number.isSafeInteger(id) || id <= 0 || !content) continue;
        const order = Number(raw.order);
        const replyId = Number(raw.replyId);
        out.push({
            id,
            // 缺 group 时从数字 id 反推：101 → D01
            group: typeof raw.group === 'string' && raw.group
                ? raw.group
                : `D${String(Math.floor(id / 100)).padStart(2, '0')}`,
            order: Number.isFinite(order) ? order : 0,
            speaker: typeof raw.speaker === 'string' ? raw.speaker : '',
            content,
            optionKey: typeof raw.optionKey === 'string' ? raw.optionKey : '',
            replyId: Number.isSafeInteger(replyId) && replyId > 0 ? replyId : 0,
            focusNode: typeof raw.focusNode === 'string' ? raw.focusNode.trim() : '',
        });
    }
    return out;
}

/**
 * 一个选项：玩家那句（按钮文案）+ 选完后系统那句反馈。
 *
 * `reply` 为 `null` = 表里没填 `replyId`（或指向了不存在的句子），选完直接接下一条，
 * 不挡住流程。多条选项指向同一句时各自持有同一个 `reply`（同一段反馈被共用）。
 */
export interface GuideDialogChoice {
    readonly key: string;
    readonly line: GuideDialogLine;
    readonly reply: GuideDialogLine | null;
}

/** 播放脚本的一拍：一句台词，或一屏选项（玩家必须点一个）。 */
export type GuideDialogBeat =
    | { readonly kind: 'line'; readonly line: GuideDialogLine }
    | { readonly kind: 'choice'; readonly options: readonly GuideDialogChoice[] };

/**
 * 把一组的台词编译成播放脚本（用户 2026-12-07 的分支对话）。
 *
 * 表结构是「线性行 + 两条引用列」，规则很短：
 *  · 组内连续的多条 `optionKey` 行 ⇒ 合成**一屏选项**（顺序＝表序）；
 *  · 被任何选项 `replyId` 指到的行 ⇒ 从主序列里摘掉，只在玩家选完之后播；
 *  · 其余行照旧按顺序线性播。
 *
 * 于是 D01（系统一句 → 玩家 a/b → 两条系统反馈）编成
 * `[line101, choice(a→104, b→105)]`，两条反馈都不会自作主张先播出来。
 */
export function buildGuideDialogScript(lines: readonly GuideDialogLine[]): GuideDialogBeat[] {
    const byId = new Map<number, GuideDialogLine>();
    const replies = new Set<number>();
    for (const line of lines) {
        byId.set(line.id, line);
        if (line.replyId) replies.add(line.replyId);
    }
    const beats: GuideDialogBeat[] = [];
    let pending: GuideDialogChoice[] = [];
    const flush = (): void => {
        if (!pending.length) return;
        beats.push({ kind: 'choice', options: pending });
        pending = [];
    };
    for (const line of lines) {
        if (line.optionKey) {
            pending.push({ key: line.optionKey, line, reply: byId.get(line.replyId) ?? null });
            continue;
        }
        flush();
        // 被选项引用的行是「反馈」：它由玩家点选触发，不能混进主序列。
        if (replies.has(line.id)) continue;
        beats.push({ kind: 'line', line });
    }
    flush();
    return beats;
}

/**
 * 按组切分，组内按 order 升序；表里行序已经是播出序，这里排序只是防止策划插行错位。
 */
export function groupGuideDialogLines(
    lines: readonly GuideDialogLine[],
): Map<string, readonly GuideDialogLine[]> {
    const groups = new Map<string, GuideDialogLine[]>();
    for (const line of lines) {
        const bucket = groups.get(line.group);
        if (bucket) bucket.push(line);
        else groups.set(line.group, [line]);
    }
    for (const bucket of groups.values()) {
        bucket.sort((a, b) => a.order - b.order || a.id - b.id);
    }
    return groups;
}
