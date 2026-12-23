export const PLAYER_INFO_TEXTS = {
    powerKey: '战力: ',
    levelKey: '等级: ',
    uidKey: 'UID: ',
    serverKey: '区服: ',
    logoutNotWired: '切换角色未接入',

    offlineTip: '网络未连接，请稍后重试',

    redeemEmpty: '兑换码不能为空',
    redeemSuccess: '兑换成功',
    redeemFailed: '兑换失败',

    renameSuccess: '修改成功',
    renameEmpty: '昵称不能为空哦~',
    renameSame: '请填写新的昵称~',
    renameCostConfirm: '本次改名需要花费{0}钻石，是否确认修改？',
    renameRequestFailed: '改名失败，请稍后重试',
    renameFreeTipsPrefix: '剩余免费次数: ',

    changeHeadLocked: '还没获得该头像哦~',
    changeHeadFailed: '更换头像失败，请稍后重试',

    otherBlackButton: '拉黑',
    otherBlackButtonActive: '解除拉黑',
    otherFriendButton: '添加好友',
    otherFriendButtonActive: '删除好友',
    otherFriendButtonApplied: '已申请',
    otherNoUnion: '暂无',
    otherLoadFailed: '玩家信息获取失败',
    otherNotChatSelf: '不能私聊自己',
    otherNotPrivateChat: '请先添加对方为好友',
    otherBlackTargetFriend: '您已拉黑对方，请先从黑名单移除',
    otherActionFailed: '操作失败，请稍后重试',
} as const;

export type PlayerInfoTexts = typeof PLAYER_INFO_TEXTS;
