import { COMMON_TEXTS } from '../common/CommonTexts';

/**
 * 个人信息五弹窗 + 设置面板的文案唯一出口（零 `cc`）。
 *
 * 硬编常量、不引文案表服务；面板标题与界面静态标签也在这里。
 */
export const PLAYER_INFO_TEXTS = {
    // ---------- 面板标题 ----------
    playerTitle: '个人信息',
    playerInfoSection: '玩家信息',
    otherTitle: '玩家信息',
    changeHeadTitle: '更换头像',
    changeHeadHint: '点击头像可直接更换',
    changeHeadUsingBadge: '使用中',
    renameTitle: '改名',
    settingTitle: '设置',
    settingSection: '系统设置',
    settingSoundSection: '声音',
    redeemSection: '兑换码',

    // ---------- 个人信息 ----------
    changeHeadButton: '更换头像',
    settingButton: '设置',
    powerKey: '战力: ',
    levelKey: '等级: ',
    uidKey: 'UID: ',
    serverKey: '区服: ',
    redeemButton: COMMON_TEXTS.sure,
    logoutButton: '切换角色',
    /** 等级 / UID 取不到时的占位。 */
    emptyValue: '',
    /** 头像区的引导文案。 */
    headPlaceholderHint: '点击选择头像',
    /** 「切换角色」未接入时的提示。 */
    logoutNotWired: '切换角色未接入',
    /** 头像列表为空时的提示。 */
    headListEmpty: '暂无可选头像',

    /** 断线：请求压根没发出去。与 `xxxFailed`（发出去了没成）必须分开。 */
    offlineTip: '网络未连接，请稍后重试',

    // ---------- 兑换码 ----------
    redeemEmpty: '兑换码不能为空',
    redeemPlaceholder: '请输入兑换码',
    /** 兑换成功反馈。 */
    redeemSuccess: '兑换成功',
    redeemFailed: '兑换失败',

    // ---------- 改名 ----------
    renameSuccess: '修改成功',
    /** 输入为空（含被过滤成空）。 */
    renameEmpty: '昵称不能为空哦~',
    /** 与当前名相同。 */
    renameSame: '请填写新的昵称~',
    /** `{0}` 是金币数。 */
    renameCostConfirm: '本次改名需要花费{0}金币，是否确认修改？',
    renameNotEnough: '改名所需金币不足',
    renameSensitive: '玩家名称包含敏感字',
    /** 发请求失败 / 离线。 */
    renameRequestFailed: '改名失败，请稍后重试',
    renameFreeButton: '免费',
    /** 底部「剩余免费次数」的前缀。 */
    renameFreeTipsPrefix: '剩余免费次数：',
    /** 命中敏感词后替换输入框的占位串。 */
    renameSensitiveMask: '***',
    /** 输入框提示文案。 */
    renamePlaceholder: '请输入新的名称',
    /** 合法字符说明（非法字符会被静默过滤，这句是额外提示）。 */
    renameInputHint: '仅支持中英文、数字、下划线与连字符',

    // ---------- 更换头像 ----------
    /** 该头像还没解锁。 */
    changeHeadLocked: '还没获得该头像哦~',
    /** 选中平台头像时的描述。 */
    changeHeadPlatformDesc: '自定义头像',
    changeHeadConfirm: '确认',
    /** 发请求失败 / 离线。 */
    changeHeadFailed: '更换头像失败，请稍后重试',
    /** 头像名为空时的兜底。 */
    changeHeadNoName: '',

    // ---------- 他人信息 ----------
    otherSearchPlaceholder: '输入玩家名 / ID',
    otherAttackKey: '攻击力：',
    otherUidKey: '玩家ID：',
    otherBattleLevelKey: '关卡进度：',
    otherUnionKey: '联盟信息：',
    otherBlackButton: '拉黑',
    otherBlackButtonActive: '解除拉黑',
    otherFriendButton: '添加好友',
    otherFriendButtonActive: '删除好友',
    otherChatButton: '私聊',
    /** `CmdRoleInfoViewReqMsg` 请求失败 / 离线。 */
    otherLoadFailed: '玩家信息获取失败',
    /** 不能私聊自己。 */
    otherNotChatSelf: '不能私聊自己',
    /** 非好友 / 已拉黑时不能私聊。 */
    otherNotPrivateChat: '请先添加对方为好友',
    /** 语义是「我已把对方拉黑，想加好友得先解除」，不是「对方拉黑了我」。 */
    otherBlackTargetFriend: '您已拉黑对方，请先从黑名单移除',
    /** 好友 / 拉黑 / 私聊请求失败。 */
    otherActionFailed: '操作失败，请稍后重试',
    /** 跳转链路未接入的通用提示。 */
    jumpNotWired: '跳转未接入',

    // ---------- 设置面板 ----------
    settingMusicLabel: '背景音乐:',
    settingSoundLabel: '背景音效:',
    settingMusicSwitch: '音乐开关',
    settingMusicVolume: '音乐音量',
    settingSoundSwitch: '音效开关',
    settingSoundVolume: '音效音量',
} as const;

export type PlayerInfoTexts = typeof PLAYER_INFO_TEXTS;
