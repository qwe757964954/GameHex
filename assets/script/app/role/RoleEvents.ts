import type { EquipEvolveTab, IRoleDecomposeResult, IRoleSnapshot, RoleBagTabId, RoleNavId } from './RoleTypes';

export const RoleEvent = {
    PageActiveChanged: 'role:page-active-changed',
    Intent: 'role:intent',
    Output: 'role:output',
    WashConfirmed: 'role:washConfirmed',
    GemChanged: 'role:gemChanged',
    /** 锻造写入已落地，控制器据此刷新角色页的红点、装备栏和背包。 */
    EquipChanged: 'role:equipChanged',
    /**
     * 禁军天赋激活落地（2026-12-10 第 181 批）。
     *
     * 只给「战力变化横幅」用：天赋页是老风格（`PopupBase` 直接调仓库），没有控制器可广播，
     * 所以在写入成功那一拍补一个事件；不要指望它承担角色页刷新（那边走自己的 `refresh()`）。
     */
    TalentChanged: 'role:talentChanged',
    /** 装备分解模式进入 / 退出 / 筛选变化：角色页据此切换顶部三个功能按钮的文案与显隐。 */
    DecomposeModeChanged: 'role:decomposeModeChanged',
    /** 装备分解弹窗的装备格点击。载荷为装备唯一 ID，来源为点击的格子实例。 */
    DecomposeItemClick: 'role:decomposeItemClick',
} as const;
/** IRoleIntent 的 kind 取值。 */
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
}


/** 角色页派发给控制器的交互意图，涵盖导航、背包和养成操作。 */
export type RoleIntentEvent =
    | { readonly kind: RoleIntent.Bag; readonly tab: RoleBagTabId }
    | { readonly kind: RoleIntent.Nav; readonly navId: RoleNavId }
    | { readonly kind: RoleIntent.Gem; readonly id: string }
    | { readonly kind: RoleIntent.Socket; readonly partId: number; readonly order: number }
    | { readonly kind: RoleIntent.Compose }
    | { readonly kind: RoleIntent.Decompose; readonly ids: readonly string[] }
    | { readonly kind: RoleIntent.Forge; readonly partId?: number }
    | { readonly kind: RoleIntent.Equip; readonly id: string; readonly manage?: boolean }
    | { readonly kind: RoleIntent.EquipPart; readonly partId: number }
    | { readonly kind: RoleIntent.GemFilter };
/** RoleOutput 的 kind 取值。 */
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
    | { readonly kind: RoleOutput.OpenMine }
    | ({ readonly kind: RoleOutput.DecomposeDone } & IRoleDecomposeResult)
    | { readonly kind: RoleOutput.Tip; readonly text: string }
    | { readonly kind: RoleOutput.Failed; readonly error: unknown };
