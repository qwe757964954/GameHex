/**
 * 地块预告表（`territoryPreview`）的解析。
 *
 * ## 这张表解决什么
 *
 * 「关卡预告」原本是代码里写死的一条推导链（本章第 1 关 + 全部首领，前一项通过才披露下一项，
 * 见 `TerritoryPreview.ts` 的旧口径）。它有两个致命限制：
 *
 * - 披露哪几关、先后顺序**全由 `levelInfo.levelMod` / `chapterStage` 推**，
 *   策划改不动；地图里 `configId` 与关卡行对不上时，整条链静默变空（= 「预告没了」）；
 * - 只能按**整关**披露，没法只露某一格，也没法让 A 关的预告等 B 关（而不是上一关）解锁。
 *
 * 这张表把「露哪些格、等谁解锁」交回配置：
 *
 * | 列 | 含义 |
 * | --- | --- |
 * | `previewId` | 本条预告的 id，供 `requirePreviewId` 引用 |
 * | `previewType` | `1` = 关卡（填关卡 id，整关 footprint 全部展示）；`2` = 地块（填格子 id，只展示这一格） |
 * | `previewTarget` | 按类型填关卡 id / 格子 id |
 * | `requirePreviewId` | 前置预告 id：**不填（0）= 直接展示**；填了则要等那条预告的目标「已解锁 / 已通关」 |
 * | `previewCardId` | 地块类型专用：这一格上站的卡牌形象（`pvpCard.id`），`0` / 留空 = 不站人 |
 *
 * 表里没有的章节 ⇒ 该章节不预告（不再靠自动推导补位）；整张表缺失 / 为空 ⇒
 * `TerritoryPreview.ts` 回退旧推导，老章节不会因为这次改造突然一格都不预告。
 */

export const TERRITORY_PREVIEW_TABLE = 'territoryPreview';

/** `previewType` 的取值。与表里第 4 行说明一一对应。 */
export const TERRITORY_PREVIEW_TYPE = {
    /** 关卡：`previewTarget` 是 `levelInfo.levelId`，该 `configId` 下**所有站点**的 footprint 并集全部展示。 */
    Level: 1,
    /** 地块：`previewTarget` 是地图格子 id，只展示这一格（不带同关的其他格）。 */
    Cell: 2,
} as const;

/** 一条预告规则。 */
export interface ITerritoryPreviewRule {
    readonly id: number;
    /** 见 {@link TERRITORY_PREVIEW_TYPE}；解析阶段已过滤成只会是 1 / 2。 */
    readonly type: number;
    /** 关卡 id 或格子 id，按 `type` 解释。 */
    readonly target: number;
    /** 前置预告 id；`0` = 直接展示。 */
    readonly requireId: number;
    /**
     * 这一格上要站的**卡牌形象**（`pvpCard.id`，如 68014 = 分裂菇、68011 = 水手菇）：`0` / 未配 = 不站人。
     *
     * 只对 `type = Cell` 有意义（整关披露没有「每格站谁」的语义）。2026-12-10 用户定案：
     * 卡牌挂在**预告表**而不是地图站点上 —— 地图是编辑器产物、还要发布给策划服务端，
     * 而「这一格长什么样」本来就是表现层的事。
     */
    readonly cardId: number;
}

/** 表可能出现的脏值：非整数一律当 `fallback`，不抛。 */
function readInt(value: unknown, fallback = 0): number {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : fallback;
}

/**
 * 解析 `territoryPreview` 表。
 *
 * 容错口径（都是**静默跳过**，不让一张表的某一行挡住整章领地）：
 * - `previewId` / `previewTarget` 非正整数 ⇒ 丢这一行；
 * - `previewType` 不是 1 / 2 ⇒ 丢这一行（别把未知类型当成关卡）；
 * - 同一个 `previewId` 出现多行 ⇒ **取首行**（后行忽略，与表「一行一条」的语义一致）；
 * - `requirePreviewId` 指向不存在的行 / 指向自己 ⇒ 按**直接展示**处理
 *   （「没填前置就直接展示」的延伸：配错了也宁可露出来，而不是整条静默消失）；
 * - `previewCardId` 非正整数 ⇒ 当 0（这一格不站人），不影响别的行。
 *
 * 不在这里判「前置是否已满足」——那要读进度，是 `TerritoryPreview.ts` 的事。
 */
export function readTerritoryPreviewRules(input: unknown): ITerritoryPreviewRule[] {
    if (!Array.isArray(input)) return [];
    const byId = new Map<number, ITerritoryPreviewRule>();
    for (let i = 0; i < input.length; i++) {
        const row = input[i];
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const record = row as Record<string, unknown>;
        const id = readInt(record.previewId);
        const target = readInt(record.previewTarget);
        const type = readInt(record.previewType);
        if (id <= 0 || target <= 0) continue;
        if (type !== TERRITORY_PREVIEW_TYPE.Level && type !== TERRITORY_PREVIEW_TYPE.Cell) continue;
        if (byId.has(id)) continue;
        byId.set(id, {
            id,
            type,
            target,
            requireId: Math.max(0, readInt(record.requirePreviewId)),
            // 整关披露没有「这一格站谁」的语义 ⇒ 非地块类型一律 0，免得脏配置把卡牌挂到整关上。
            cardId: type === TERRITORY_PREVIEW_TYPE.Cell ? Math.max(0, readInt(record.previewCardId)) : 0,
        });
    }
    if (byId.size === 0) return [];
    const rules: ITerritoryPreviewRule[] = [];
    for (const rule of byId.values()) {
        // 悬空 / 自引 ⇒ 直接展示：配错前置不该让整条预告消失。
        const requireId = rule.requireId === rule.id || !byId.has(rule.requireId) ? 0 : rule.requireId;
        rules.push({ ...rule, requireId });
    }
    rules.sort((a, b) => a.id - b.id);
    return rules;
}
