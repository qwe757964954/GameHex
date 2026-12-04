/**
 * `CardDetailHexSlot` 的渲染桩：页面 `renderHexSlot` 认的全部字段与两个行为方法。
 *
 * 行为签名用 `Pick<CardDetailHexSlot, …>` 约束 —— 真组件改名或改参数时这里先红，
 * 而不是等运行时 `isPlayingUnlock` 不见了、解锁演出被重渲染静默冲掉。
 * `import type` 只进类型层，node 里跑用例不会拖 `cc`。
 */
import type { CardDetailHexSlot } from '../../assets/script/app/card/CardDetailHexSlot';

type SlotBehavior = Pick<CardDetailHexSlot, 'skillId' | 'isPlayingUnlock' | 'playUnlock'>;

export type SlotStubOptions = {
    /** 让这一格「正在演」某个技能的解锁；不传 = 没在演出。 */
    playingSkillId?: number;
    /** `playUnlock` 的调用记录（按顺序），用例直接断言这个数组。 */
    played?: number[];
};

export function createSlotStub(options: SlotStubOptions = {}): CardDetailHexSlot {
    const played = options.played ?? [];
    const playingSkillId = options.playingSkillId ?? 0;
    const behavior: SlotBehavior = {
        skillId: 0,
        // 与真组件同口径：不认这个 id 就是「没在演」，这一帧交回渲染。
        isPlayingUnlock: (nextSkillId: number) => nextSkillId !== 0 && nextSkillId === playingSkillId,
        playUnlock: (skillId: number) => { played.push(skillId); },
    };
    const stub = {
        ...behavior,
        node: { name: 'pooled-slot' },
        interactable: false,
        unlockedColor: 'unlocked',
        hexSprite: { spriteFrame: 'gray', color: null },
        skillArt: { node: { active: true }, color: null },
        lockRoot: { active: false },
        namePlate: { spriteFrame: '', node: { active: true } },
        normalNamePlateFrame: 'blue',
        activeNamePlateFrame: 'purple',
        nameTransform: { width: 0 },
        nameLabel: { string: '', color: null },
        namePlateTransform: {
            width: 0, height: 0,
            setContentSize(width: number, height: number) { this.width = width; this.height = height; },
        },
        badgeTransform: {
            width: 0, height: 0,
            setContentSize(width: number, height: number) { this.width = width; this.height = height; },
        },
        badgeWidget: { left: 73, updateAlignment() {} },
        badgeSprite: { node: { active: true } },
        badgeLabel: { string: '' },
    };
    return stub as unknown as CardDetailHexSlot;
}
