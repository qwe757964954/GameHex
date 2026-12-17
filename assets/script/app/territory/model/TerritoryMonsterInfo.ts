/**
 * 守护怪卡属性（巡逻宝箱面板里点开的小卡详情）。
 *
 * 纯模型：只把 `monsterCard` 的 `unit*` 列格式化成面板能直接写的字符串，
 * 不碰节点 / 资源 / 表单（立绘、图标、行名都在 prefab 里固定，模型只给数值）。
 *
 * ## 为什么是这五行
 *
 * 战斗里点兵营弹出的面板（`ZCBarracksInfo`）给的是「血量 / 攻击 / 攻击间隔 /
 * 产兵间隔 / 射程 / 移速」六行。守护怪是**敌方单位**，没有产兵间隔（
 * `monsterCard.buildSeconds` 恒 0），所以去掉那一行，剩下五行与兵营同序：
 *
 * | 行 | 列 |
 * | --- | --- |
 * | 0 | `unitMaxHp` |
 * | 1 | `unitAttack` |
 * | 2 | `unitAttackInterval` |
 * | 3 | `unitAttackRange` |
 * | 4 | `unitMoveSpeed` |
 *
 * 顺序是面板属性行下标的唯一真源（视图按下标写值，不按名字找节点）。
 */
export interface ITerritoryMonsterInfo {
    readonly monsterId: number;
    /** `monsterCard.name`（如「菇八戒」）；空串 = 表里没名字，面板写占位。 */
    readonly name: string;
    /** 数值文案，长度恒为 {@link TERRITORY_MONSTER_INFO_ROW_COUNT}，顺序见文件头。 */
    readonly stats: readonly string[];
    /** 技能栏唯一一格的标题（恒为 {@link TERRITORY_MONSTER_ATTACK_NAME}）。 */
    readonly attackName: string;
    /**
     * 该格的说明文案：取对应卡牌普攻行的 `pvpSkill.desc`（如「挥锤砸击并配合盾击，命中处带出反击气刃。」）；
     * 表里没填 / 查不到时退回 {@link territoryMonsterAttackDescription}（卡名 + 普攻）。
     */
    readonly attackDescription: string;
}

/** 技能栏那一格的名字：守护怪只有普通攻击，所有怪物卡统一用这一个名字。 */
export const TERRITORY_MONSTER_ATTACK_NAME = '普通攻击';

/** 表里没名字时的占位（面板名牌与技能说明共用）。 */
export const TERRITORY_MONSTER_NAME_FALLBACK = '守护怪';

/**
 * 技能说明兜底 = **卡名 + 普攻**（如 `菇八戒普攻`）。
 *
 * `pvpSkill.desc` 没配（新卡还没写描述 / 表缺列）时用它，不留空描述
 * （气泡会整块不弹）。卡名缺失走占位。
 */
export function territoryMonsterAttackDescription(name: string): string {
    const trimmed = name.trim();
    return `${trimmed || TERRITORY_MONSTER_NAME_FALLBACK}普攻`;
}

/** 属性行数（面板 `Stats/Row0..Row4` 的格子数）。 */
export const TERRITORY_MONSTER_INFO_ROW_COUNT = 5;

/** 构造入参：全部是 `monsterCard` 原始列（缺列时调用方给 0，这里不再兜底）。 */
export interface ITerritoryMonsterInfoSource {
    readonly monsterId: number;
    readonly name: string;
    readonly unitMaxHp: number;
    readonly unitAttack: number;
    readonly unitAttackInterval: number;
    readonly unitAttackRange: number;
    readonly unitMoveSpeed: number;
    /** 对应卡牌普攻行的 `pvpSkill.desc`（可选；空 / 缺省退回卡名 + 普攻）。 */
    readonly attackDescription?: string;
}

/** 与 `ZCBarracksInfo.trimNumber` 同一套写法：去掉无意义的尾零（`1.80` ⇒ `1.8`）。 */
function trimNumber(value: number, digits = 0): string {
    if (!Number.isFinite(value)) return '0';
    return value.toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

/**
 * 取整后写值：血量 / 攻击 / 射程 / 移速是整数语义，攻速保留两位（`1.8`）。
 * 负值按 0（表里不会出现，但别让面板写出 `-1`）。
 */
export function buildTerritoryMonsterInfo(source: ITerritoryMonsterInfoSource): ITerritoryMonsterInfo {
    const positive = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
    return {
        monsterId: source.monsterId,
        name: source.name,
        stats: [
            trimNumber(Math.round(positive(source.unitMaxHp))),
            trimNumber(Math.round(positive(source.unitAttack))),
            trimNumber(positive(source.unitAttackInterval), 2),
            trimNumber(Math.round(positive(source.unitAttackRange))),
            trimNumber(Math.round(positive(source.unitMoveSpeed))),
        ],
        attackName: TERRITORY_MONSTER_ATTACK_NAME,
        attackDescription: (source.attackDescription ?? '').trim() || territoryMonsterAttackDescription(source.name ?? ''),
    };
}
