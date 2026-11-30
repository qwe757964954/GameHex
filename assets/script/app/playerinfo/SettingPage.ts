import { _decorator, Button, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import { Toast } from '../common/Toast';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { VolumeSlider } from './VolumeSlider';

const { ccclass, property } = _decorator;

/**
 * 「设置」面板：音乐 / 音效的开关、音量条、数值。
 *
 * 音量与开关状态以 `AudioMgr` 为唯一真源：`present()` 每次从它读取并全量铺界面，
 * 交互只改 `AudioMgr`，不自己维护第二份状态。
 *
 * 版面：弹窗底 + 标题 + 关闭 → 「声音」小标题 → 音乐 / 音效各一组（图标 + 开关 + 音量条 + 数值）
 * → 设计期隐藏的用户协议 / 隐私协议。
 */
@ccclass('SettingPage')
export class SettingPage extends PopupBase {
    /** 预制体路径（与磁盘目录名一致，热更 zip 内大小写敏感）。 */
    static prefabPath = 'ui/PlayerInfo/Setting';

    // ---------- 弹窗框 ----------
    @property({ type: Node, tooltip: 'PopBg/CloseBtn：关闭按钮' })
    closeButton: Node = null!;

    // ---------- 音乐 ----------
    @property({ type: Node, tooltip: 'MusicSwitch：「音乐开关」整块（挂 cc.Button）' })
    musicSwitch: Node = null!;

    @property({ type: Node, tooltip: 'MusicSwitch/OffKnob：关态滑块（靠左）' })
    musicOffKnob: Node = null!;
    @property({ type: Node, tooltip: 'MusicSwitch/OnKnob：开态滑块（靠右）' })
    musicOnKnob: Node = null!;
    @property({ type: Node, tooltip: 'MusicSwitch/OffLabel：「关」字' })
    musicOffLabel: Node = null!;
    @property({ type: Node, tooltip: 'MusicSwitch/OnLabel：「开」字' })
    musicOnLabel: Node = null!;

    @property({ type: VolumeSlider, tooltip: 'MusicSlider：音乐音量滑动条' })
    musicSlider: VolumeSlider = null!;

    @property({ type: Label, tooltip: 'MusicVolumeValue：音乐音量数值文本' })
    musicVolumeValue: Label = null!;

    // ---------- 音效 ----------
    @property({ type: Node, tooltip: 'SoundSwitch：「音效开关」整块' })
    soundSwitch: Node = null!;

    @property({ type: Node, tooltip: 'SoundSwitch/OffKnob：关态滑块' })
    soundOffKnob: Node = null!;
    @property({ type: Node, tooltip: 'SoundSwitch/OnKnob：开态滑块' })
    soundOnKnob: Node = null!;
    @property({ type: Node, tooltip: 'SoundSwitch/OffLabel：「关」字' })
    soundOffLabel: Node = null!;
    @property({ type: Node, tooltip: 'SoundSwitch/OnLabel：「开」字' })
    soundOnLabel: Node = null!;

    @property({ type: VolumeSlider, tooltip: 'SoundSlider：音效音量滑动条' })
    soundSlider: VolumeSlider = null!;

    @property({ type: Label, tooltip: 'SoundVolumeValue：音效音量数值文本' })
    soundVolumeValue: Label = null!;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.musicSwitch.on(Button.EventType.CLICK, this.onMusicSwitchClick, this);
        this.soundSwitch.on(Button.EventType.CLICK, this.onSoundSwitchClick, this);

        // 回调只绑一次（`onInit` 只跑一次）；拖滑动条时 `onChanged` 会被高频调用。
        this.musicSlider.onChanged = (v: number) => this.onVolumeChanged(v, true);
        this.soundSlider.onChanged = (v: number) => this.onVolumeChanged(v, false);
    }

    protected onOpen(): void {
        // 每次打开都从 `AudioMgr`（= 存档）重新读，换号后不沿用别人的音量。
        AudioMgr.instance.init();
        this.present();
    }

    // ============================================================
    // 铺界面
    // ============================================================

    /**
     * 铺全部状态。一律全量写：开关与滑动条是双向驱动的控件，
     * 「只在翻转时写」会让另一侧停在旧值。
     */
    private present(): void {
        const mgr = AudioMgr.instance;

        const musicOn = mgr.isMusicOn();
        const soundOn = mgr.isSoundOn();
        const musicVolume = mgr.getMusicVolume();
        const soundVolume = mgr.getSoundVolume();

        this.presentSwitch(musicOn, this.musicOnKnob, this.musicOffKnob, this.musicOnLabel, this.musicOffLabel);
        this.presentSwitch(soundOn, this.soundOnKnob, this.soundOffKnob, this.soundOnLabel, this.soundOffLabel);

        // 第二参 `notify = false`：这里是外部驱动，回调再打回来会自激。
        this.musicSlider.setValue(musicVolume, false);
        this.soundSlider.setValue(soundVolume, false);

        this.musicVolumeValue.string = mgr.getMusicVolumeText();
        this.soundVolumeValue.string = mgr.getSoundVolumeText();
    }

    /** 一个开关的四个节点。`on` 为真 = 滑块靠右 + 显示「开」。 */
    private presentSwitch(
        on: boolean,
        onKnob: Node,
        offKnob: Node,
        onLabel: Node,
        offLabel: Node,
    ): void {
        onKnob.active = on;
        offKnob.active = !on;
        onLabel.active = on;
        offLabel.active = !on;
    }

    // ============================================================
    // 交互
    // ============================================================

    /** 关闭按钮。 */
    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    /** 音乐开关。 */
    private onMusicSwitchClick(): void {
        this.onSwitchToggle(true);
    }

    /** 音效开关。 */
    private onSoundSwitchClick(): void {
        this.onSwitchToggle(false);
    }

    /**
     * 点开关：把当前值取反写入 `AudioMgr`，再全量铺界面把滑动条与文本同步过去。
     *
     * `cc.Button` 没有 `selected` 状态，所以「点完的新状态」由当前值取反得到。
     */
    private onSwitchToggle(isMusic: boolean): void {
        const mgr = AudioMgr.instance;
        if (isMusic) mgr.setMusicOn(!mgr.isMusicOn());
        else mgr.setSoundOn(!mgr.isSoundOn());
        this.present();
    }

    /** 拖动滑动条：写 `AudioMgr` 并立即生效。 */
    private onVolumeChanged(volume: number, isMusic: boolean): void {
        const mgr = AudioMgr.instance;
        if (isMusic) mgr.setMusicVolume(volume);
        else mgr.setSoundVolume(volume);
        this.present();
    }

    /** 点空白处可关闭。 */
    protected canCloseOnBlank(): boolean {
        return true;
    }

    /** 未接入的跳转提示（协议按钮将来接线时复用）。 */
    showNotWired(): void {
        Toast.show(PLAYER_INFO_TEXTS.jumpNotWired);
    }

    /** 探针用：当前音乐 / 音效音量（直接读 `AudioMgr`，绕过界面）。 */
    get volumes(): { music: number; sound: number; musicOn: boolean; soundOn: boolean } {
        const mgr = AudioMgr.instance;
        return {
            music: mgr.getMusicVolume(),
            sound: mgr.getSoundVolume(),
            musicOn: mgr.isMusicOn(),
            soundOn: mgr.isSoundOn(),
        };
    }
}
