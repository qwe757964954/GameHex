import { Button } from 'cc';
import type { Node } from 'cc';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import { VolumeSlider } from './VolumeSlider';

export interface IPlayerInfoAudioView {
    readonly musicSlider: VolumeSlider;
    readonly musicSwitch: Node;
    readonly musicSwitchOnBg: Node;
    readonly musicSwitchOffBg: Node;
    readonly musicSwitchOnThumb: Node;
    readonly musicSwitchOffThumb: Node;
    readonly soundSlider: VolumeSlider;
    readonly soundSwitch: Node;
    readonly soundSwitchOnBg: Node;
    readonly soundSwitchOffBg: Node;
    readonly soundSwitchOnThumb: Node;
    readonly soundSwitchOffThumb: Node;
}

export interface IPlayerInfoVolumes {
    readonly music: number;
    readonly sound: number;
    readonly musicOn: boolean;
    readonly soundOn: boolean;
}

export class PlayerInfoAudioSection {
    private readonly view: IPlayerInfoAudioView;

    constructor(view: IPlayerInfoAudioView) {
        this.view = view;
    }

    bind(): void {
        this.view.musicSwitch.on(Button.EventType.CLICK, this.onMusicSwitchClick, this);
        this.view.soundSwitch.on(Button.EventType.CLICK, this.onSoundSwitchClick, this);
        this.view.musicSlider.onChanged = (v: number) => this.onVolumeChanged(v, true);
        this.view.soundSlider.onChanged = (v: number) => this.onVolumeChanged(v, false);
    }

    present(): void {
        const mgr = AudioMgr.instance;
        this.presentSwitch(
            mgr.isMusicOn(),
            this.view.musicSwitchOnBg,
            this.view.musicSwitchOffBg,
            this.view.musicSwitchOnThumb,
            this.view.musicSwitchOffThumb,
        );
        this.presentSwitch(
            mgr.isSoundOn(),
            this.view.soundSwitchOnBg,
            this.view.soundSwitchOffBg,
            this.view.soundSwitchOnThumb,
            this.view.soundSwitchOffThumb,
        );
        this.view.musicSlider.setValue(mgr.getMusicVolume(), false);
        this.view.soundSlider.setValue(mgr.getSoundVolume(), false);
    }

    get volumes(): IPlayerInfoVolumes {
        const mgr = AudioMgr.instance;
        return {
            music: mgr.getMusicVolume(),
            sound: mgr.getSoundVolume(),
            musicOn: mgr.isMusicOn(),
            soundOn: mgr.isSoundOn(),
        };
    }

    private presentSwitch(on: boolean, onBg: Node, offBg: Node, onThumb: Node, offThumb: Node): void {
        onBg.active = on;
        offBg.active = !on;
        onThumb.active = on;
        offThumb.active = !on;
    }

    private onMusicSwitchClick(): void {
        const mgr = AudioMgr.instance;
        mgr.setMusicOn(!mgr.isMusicOn());
        this.present();
    }

    private onSoundSwitchClick(): void {
        const mgr = AudioMgr.instance;
        mgr.setSoundOn(!mgr.isSoundOn());
        this.present();
    }

    private onVolumeChanged(volume: number, isMusic: boolean): void {
        const mgr = AudioMgr.instance;
        if (isMusic) mgr.setMusicVolume(volume);
        else mgr.setSoundVolume(volume);
        this.present();
    }
}