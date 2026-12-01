/**
 * 单位主动技能施法动作窗口与停顿控制规则（不依赖引擎运行时）。
 * 主动技能释放时写入 castActionUntil 令视图在动作窗内切播攻击动作，不影响当前移动与攻击状态；
 * 自施增益车道额外写入 castHoldUntil，在动作窗内令单位原地停顿但仍可正常索敌普攻，动作时长固定取自表现片段长度而不读取增益持续秒数。
 */

/** 施法动作窗口（秒）。*/
export const ZC_SKILL_CAST_ACTION_SECONDS = 0.5;

/** buff 类施法时原地站定的时长（秒）。*/
export const ZC_SELF_CAST_HOLD_SECONDS = 0.5;
