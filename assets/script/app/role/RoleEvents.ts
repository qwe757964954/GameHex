import type { EquipEvolveTab, IRoleDecomposeResult, IRoleSnapshot, RoleBagTabId, RoleNavId } from './RoleTypes';

export const RoleEvent = {
    PageActiveChanged: 'role:page-active-changed',
    Intent: 'role:intent',
    Output: 'role:output',
    WashConfirmed: 'role:washConfirmed',
    GemChanged: 'role:gemChanged',
    EquipChanged: 'role:equipChanged',
    TalentChanged: 'role:talentChanged',
    DecomposeItemClick: 'role:decomposeItemClick',
} as const;
export enum RoleIntent {
    Bag = 'bag',
    Nav = 'nav',
    Gem = 'gem',
    Socket = 'socket',
    Compose = 'compose',
    Decompose = 'decompose',
    Forge = 'forge',
    Equip = 'equip',
    EquipPart = 'equipPart',
    GemFilter = 'gemFilter',
    GemFilterPick = 'gemFilterPick',
    PowerTip = 'powerTip',
}

/** 背包装备详情弹窗上的直接操作：分解 / 穿戴（不再经过二级选择弹窗）。 */
export type RoleEquipBagAction = 'decompose' | 'wear';

export type RoleIntentEvent =
    | { readonly kind: RoleIntent.Bag; readonly tab: RoleBagTabId }
    | { readonly kind: RoleIntent.Nav; readonly navId: RoleNavId }
    | { readonly kind: RoleIntent.Gem; readonly id: string }
    | { readonly kind: RoleIntent.Socket; readonly partId: number; readonly order: number }
    | { readonly kind: RoleIntent.Compose }
    | { readonly kind: RoleIntent.Decompose; readonly ids: readonly string[] }
    | { readonly kind: RoleIntent.Forge; readonly partId?: number }
    | { readonly kind: RoleIntent.Equip; readonly id: string; readonly action?: RoleEquipBagAction }
    | { readonly kind: RoleIntent.EquipPart; readonly partId: number }
    | { readonly kind: RoleIntent.GemFilter }
    | { readonly kind: RoleIntent.GemFilterPick; readonly id: number; readonly name: string }
    | { readonly kind: RoleIntent.PowerTip };
export enum RoleOutput {
    Render = 'render',
    SelectBag = 'selectBag',
    ShowBag = 'showBag',
    OpenTalent = 'openTalent',
    OpenSkin = 'openSkin',
    OpenWall = 'openWall',
    OpenTreasure = 'openTreasure',
    OpenTower = 'openTower',
    OpenEquipInfo = 'openEquipInfo',
    OpenEquipEvolve = 'openEquipEvolve',
    OpenGemInfo = 'openGemInfo',
    OpenGemFilter = 'openGemFilter',
    OpenMine = 'openMine',
    Tip = 'tip',
    Failed = 'failed',
    DecomposeDone = 'decomposeDone',
}

export type RoleOutputEvent<T = IRoleSnapshot> =
    | { readonly kind: RoleOutput.Render; readonly snapshot: T }
    | { readonly kind: RoleOutput.SelectBag; readonly tab: RoleBagTabId }
    | { readonly kind: RoleOutput.ShowBag; readonly tab: RoleBagTabId; readonly filter?: number; readonly filterName?: string }
    | { readonly kind: RoleOutput.OpenTalent }
    | { readonly kind: RoleOutput.OpenSkin }
    | { readonly kind: RoleOutput.OpenWall }
    | { readonly kind: RoleOutput.OpenTreasure }
    | { readonly kind: RoleOutput.OpenTower }
    | { readonly kind: RoleOutput.OpenEquipInfo; readonly partId: number; readonly bagUniqueId?: string }
    | { readonly kind: RoleOutput.OpenEquipEvolve; readonly partId?: number; readonly tab?: EquipEvolveTab }
    | { readonly kind: RoleOutput.OpenGemInfo; readonly gemId: string }
    | {
        readonly kind: RoleOutput.OpenGemFilter;
        readonly filters: readonly { readonly id: number; readonly name: string }[];
        readonly selectedId: number;
    }
    | { readonly kind: RoleOutput.OpenMine }
    | ({ readonly kind: RoleOutput.DecomposeDone } & IRoleDecomposeResult)
    | { readonly kind: RoleOutput.Tip; readonly text: string }
    | { readonly kind: RoleOutput.Failed; readonly error: unknown };
