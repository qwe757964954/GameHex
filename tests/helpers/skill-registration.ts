import assert from 'node:assert/strict';
import { ZC_SKILL_BEHAVIORS, ZC_SKILL_BEHAVIOR_KEYS } from '../../assets/script/app/zcds/model/ZCSkillBehaviors';
import { ZCSkillRuntimeRegistry } from '../../assets/script/app/zcds/model/ZCSkillRuntime';

/** 编译真实绑定，不能在测试里调用 register 给自己补齐缺失的行为。 */
export function assertRegisteredSkill(behaviorKey: string) {
    assert.ok(ZC_SKILL_BEHAVIOR_KEYS.has(behaviorKey), behaviorKey + ' 不在配置白名单');
    const entry = ZC_SKILL_BEHAVIORS.find(item => item.key === behaviorKey);
    assert.ok(entry, behaviorKey + ' 缺少运行时登记');
    const runtime = new ZCSkillRuntimeRegistry().compile({
        targetUnitId: '1', pvpSkillId: 1, behaviorKey, stateMode: entry.stateMode,
    }, []);
    assert.equal(runtime.behaviorKey, behaviorKey);
    return runtime;
}
