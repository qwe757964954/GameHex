export enum CmdTurntableLotteryType {
        Type1 = 1,
        Type2 = 2,
        Type3 = 3,
        Type4 = 4
    }
export enum CmdActivityTypeEnum {
        limit_skin = 102,
        limit_time = 101
    }
export enum CmdBattleType {
        CHAPTER = 1,
        LOCK_MONSTER = 2,
        SECRET_REALM = 3
    }
export enum CmdClientAppendDataModelEnum {
        CmdGuideList = 1
    }
export enum CmdCommonState {
        FINISH = 1,
        REWARDED = 2,
        UNDONE = 0
    }
export enum CmdFuBenType {
        CHAPTER = 1,
        DAILY = 3,
        MONEY = 2
    }
export enum CmdRankType {
        CHAPTER_FULL_RANK = 1,
        CHAPTER_SERVER_RANK = 2,
        LOCK_MONSTER_FULL_RANK = 3,
        LOCK_MONSTER_SERVER_RANK = 4,
        SECRET_REALM_FULL_RANK = 5,
        SECRET_REALM_SERVER_RANK = 6,
        OATH_ALLIANCE_FULL_RANK = 7,
        OATH_ALLIANCE_SERVER_RANK = 8,
        GUARDS_JIANGE_FULL_RANK = 9,
        GUARDS_JIANGE_SERVER_RANK = 10,
        NORTH_EXPEDITION_FULL_RANK = 21,
        NORTH_EXPEDITION_SERVER_RANK = 22,
        NORTH_EXPEDITION_UNION_FULL_RANK = 23,
        NORTH_EXPEDITION_UNION_SERVER_RANK = 24,
        CELEBRATION_POWER_FULL_RANK = 31,
        CELEBRATION_POWER_SERVER_RANK = 32,
        CELEBRATION_END_FULL_RANK = 33,
        CELEBRATION_END_SERVER_RANK = 34,
        CELEBRATION_EQUIP_FULL_RANK = 35,
        CELEBRATION_EQUIP_SERVER_RANK = 36,
        CELEBRATION_GEM_FULL_RANK = 37,
        CELEBRATION_GEM_SERVER_RANK = 38,
        CELEBRATION_TELENT_FULL_RANK = 39,
        CELEBRATION_TELENT_SERVER_RANK = 40,
        CELEBRATION_ARMY_FULL_RANK = 41,
        CELEBRATION_ARMY_SERVER_RANK = 42,
        CELEBRATION_CHAPTER_STAR_FULL_RANK = 43,
        CELEBRATION_CHAPTER_STAR_SERVER_RANK = 44,
        CELEBRATION_GUARDS_LEVEL_FULL_RANK = 45,
        CELEBRATION_GUARDS_LEVEL_SERVER_RANK = 46,
        CELEBRATION_WALL_LEVEL_FULL_RANK = 47,
        CELEBRATION_WALL_LEVEL_SERVER_RANK = 48,
        CELEBRATION_LOCK_MONSTER_FULL_RANK = 49,
        CELEBRATION_LOCK_MONSTER_SERVER_RANK = 50,
        CELEBRATION_OATH_ALLIANCE_FULL_RANK = 51,
        CELEBRATION_OATH_ALLIANCE_SERVER_RANK = 52,
        SLG_CAMP_ROLE_HARM_RANK = 53,
        RANK_MATCH_RANK = 54
    }
export enum CmdRedDotType {
        TEST = 1,
        MAil = 2,
        continuity_days = 3,
        GEM_COMPOSE = 4,
        SEVEN_DAY = 5,
        limit_time_activity = 6,
        signin = 7,
        SPIRIT_ANIMAL_BOX = 8,
        FIRST_RECHARGE = 9
    }
export enum CmdShopType {
        box = 1,
        resource = 2,
        diamond = 3,
        gold = 4,
        gift = 5,
        spiritAnimal = 6,
        chapter = 7,
        union = 8,
        god = 9,
        jianGe = 10,
        lottery = 11,
        lotteryChange1 = 12,
        lotteryChange2 = 13,
        lotteryChange3 = 14,
        lotteryChange4 = 15
    }
export enum CmdTaskType {
        ACT_DAY_CHALLENGE_TASK = 1,
        SEVEN_DAY_TASK = 2,
        LIMIT_TIME_TASK = 3,
        SIGN_IN_TASK = 4,
        MAIN_TASK = 5,
        UNION_TASK = 6,
        TURNTABLE_LOTTERY_TASK = 7
    }
export enum LoginStatus {
        BAN = 3,
        SUCCESS = 1,
        WEI_HU = 2
    }
export enum ChatChannelType {
        CHAT_CHANNEL_RECRUIT = 0,
        CHAT_CHANNEL_THEATER = 1,
        CHAT_CHANNEL_WORLD = 2,
        CHAT_CHANNEL_PRIVATE = 3,
        CHAT_CHANNEL_UNION = 4
    }
export enum CmdUnionState {
        FORMAL = 1,
        DISBAND = 2
    }
export enum CmdUnionEditType {
        NAME = 1,
        VXCHAT = 2,
        NOTICE = 3,
        DECLARATION = 4
    }
export enum CmdUnionJoinState {
        QUIT = 0,
        JOIN = 1
    }
export enum CmdUnionPosition {
        LEADER = 1,
        DEPUTY = 2,
        MEMBER = 3
    }
export enum CmdUnionActType {
        BARGAIN = 1,
        NORTH_EXPEDITION = 2
    }
export enum CmdBattleTokenType {
        battleToken_end = 1,
        battleToken_signIn = 2,
        battleToken_levelFund = 3,
        battleToken_pass = 4,
        battleToken_lottery1 = 5,
        battleToken_lottery2 = 6,
        battleToken_max = 7
    }
export enum CmdRankMatchTargetType {
        RANK_MATCH_TARGET_REAL = 1,
        RANK_MATCH_TARGET_NPC = 2
    }
export enum CmdRankMatchReportType {
        RANK_MATCH_REPORT_ATTACK = 1,
        RANK_MATCH_REPORT_DEFEND = 2
    }
