/**
 * 个人信息五弹窗（个人信息 / 他人信息 / 更换头像 / 改名）+ 设置面板美术的对账表
 * （纯数据、零 `cc`）。
 *
 * 公共图直接指 `image/common/**`（不另存第二份）；本模块自有图在 `image/playerinfo/**`、
 * `image/setting/**`。注释里的尺寸是原图尺寸，是否需要九宫见 `PI_ART_SLICED`。
 */

/**
 * 全部图的 key → 相对 `assets/resources/image/` 的路径（不带扩展名）。
 */
const PI_ART_NAMES: Readonly<Record<string, string>> = {
    // ---------- 公共（`image/common`，与主线任务 / 物品详情共用同一份）----------
    /** 公共弹窗底 394×307（九宫）。 */
    panelWindow: 'common/ui/panel/cu_panel_window_01_9gong',
    /** 标题缎带 344×81（九宫）。 */
    titleBrown: 'common/ui/panel/cu_title_brown',
    /** 关闭按钮 60×60（无九宫）。 */
    btnClose: 'common/ui/close/cu_btn_close_01',
    /** 小标题条 233×31（九宫）。 */
    sectionBar: 'common/cu_bb_img03',
    /** 9Gone 系按钮底 83×77（九宫）。 */
    btn9Gone: 'common/cu_ty_btn07',
    /** 灰色按钮底 210×77（九宫）。 */
    btn2Gray: 'common/cu_ty_btn10',
    /** 「一级按钮」绿底 218×69（无九宫）；换昵称界面的「免费」用它。 */
    btnPrimaryGreen: 'common/cu_ty_btn28',
    /** 「一级按钮」黄底 224×79（九宫）；换头像界面的「确认」用它。 */
    btnPrimaryYellow: 'common/ui/button/cu_ty_btn21',
    /** 红点 29×28。 */
    redDot: 'common/cm_red_dot',
    /** 头像项底 84×77（九宫）。 */
    headItemBg: 'common/cu_bb_pic21',
    /** 选中框 110×110（九宫）。 */
    headSelected: 'common/cu_icon_fg_selected',
    /** 装备格底 620×656（九宫）。 */
    equipBg: 'common/ui/panel/cu_tybg',
    /** 宝石底 20×20（无九宫）。 */
    gemBg: 'common/cu_icon_fw_s_bg',

    // ---------- 个人信息（主界面）----------
    /** 头像框底 73×73（无九宫，prefab 里直接拉伸）。 */
    headFrame: 'playerinfo/pi_head_frame',
    /** 名字底条 616×71（九宫）。 */
    nameBg: 'playerinfo/pi_name_bg',
    /** 改名铅笔 64×64（无九宫）。 */
    editIcon: 'playerinfo/pi_btn_edit',
    /** 经验条底 384×22（九宫）。 */
    progressBg: 'playerinfo/pi_progress_bg',
    /** 经验条填充 384×22（九宫）。 */
    progressFg: 'playerinfo/pi_progress_fg',
    /** 兑换码输入框底 90×47（九宫）。 */
    inputBg: 'playerinfo/pi_input_bg',
    /** 输入框九宫底 30×30（九宫）。 */
    input9g: 'playerinfo/pi_9g_input',
    /** 内容底框九宫 30×30（九宫）。 */
    content9g: 'playerinfo/pi_9g_content',

    // ---------- 他人信息 ----------
    /** 他人信息弹窗底 600×464（九宫）。 */
    otherPanel: 'playerinfo/pi_other_panel',
    /** 内嵌大图 543×461（无九宫）。 */
    otherPic: 'playerinfo/pi_other_pic',
    /** 顶部标题牌 458×112（九宫）。 */
    otherTitle: 'playerinfo/pi_other_title',
    /** 联盟底 511×129（无九宫）。 */
    otherUnion: 'playerinfo/pi_other_union',
    /** 拉黑图标 45×53（无九宫）。 */
    otherBlack: 'playerinfo/pi_other_black',
    /** 属性条 345×83（九宫，只左 2px）。 */
    otherBar: 'playerinfo/pi_other_bar',
    /** 私聊图标 64×64（无九宫）。 */
    chatIcon: 'playerinfo/pi_btn_chat',

    // ---------- 设置 ----------
    /** 开关底槽 370×292（九宫；实例 180×40）。 */
    switchBg: 'setting/st_switch_bg',
    /** 开关滑块 92×44（无九宫）。 */
    switchKnob: 'setting/st_switch_knob',
    /** 音量条底 66×22（九宫；实例 246×22）。 */
    sliderBg: 'setting/st_slider_bg',
    /** 音量条填充 66×22（九宫）。 */
    sliderFg: 'setting/st_slider_fg',
    /** 音量滑块头 40×40（无九宫）。 */
    sliderGrip: 'setting/st_slider_grip',
    /** 音乐图标 80×80（无九宫）。 */
    iconMusic: 'setting/st_icon_music',
    /** 音效图标 80×80（无九宫）。 */
    iconSound: 'setting/st_icon_sound',
};

/**
 * 需要 `cc.Sprite._type = SLICED(1)` 的图（= `.png.meta` 的 border 有任意一条非 0）。
 * 应与 `.meta` 的 border 保持一致。
 */
const PI_ART_SLICED: ReadonlySet<string> = new Set<string>([
    'panelWindow',
    'titleBrown',
    'sectionBar',
    'btn9Gone',
    'btn2Gray',
    'btnPrimaryYellow',
    // `btnPrimaryGreen`（cu_ty_btn28）不进本名单：`.meta` 四条 border 全 0。
    'headItemBg',
    'headSelected',
    'equipBg',
    'nameBg',
    'progressBg',
    'progressFg',
    'inputBg',
    'input9g',
    'content9g',
    'otherPanel',
    'otherTitle',
    'otherBar',
    'switchBg',
    'sliderBg',
    'sliderFg',
]);

/** 平铺图：本模块没有。 */
const PI_ART_TILED: ReadonlySet<string> = new Set<string>([]);
