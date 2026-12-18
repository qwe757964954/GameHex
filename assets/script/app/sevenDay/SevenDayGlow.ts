import { _decorator, Component, game } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('SevenDayGlow')
export class SevenDayGlow extends Component {
    @property({ tooltip: '每秒旋转角度（负值 = 顺时针）' })
    degreesPerSecond: number = -90;

    private startedAtMs = 0;
    private baseAngle = 0;

    protected onEnable(): void {
        this.startedAtMs = game.totalTime;
        this.baseAngle = this.node.angle;
    }

    protected update(_deltaTime: number): void {
        const elapsedSeconds = Math.max(0, game.totalTime - this.startedAtMs) / 1000;
        this.node.angle = this.baseAngle + this.degreesPerSecond * elapsedSeconds;
    }
}