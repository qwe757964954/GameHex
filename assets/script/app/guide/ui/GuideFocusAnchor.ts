import { _decorator, Component } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('GuideFocusAnchor')
export class GuideFocusAnchor extends Component {
    @property({ tooltip: 'guideStep.focusNode 中的焦点标识' })
    key = '';
    @property({ tooltip: '同时挖孔的第二个焦点标识（空 = 只有一个孔）' })
    alsoKey = '';
    @property({ tooltip: '手指指向的焦点标识（空 = 跟主焦点）' })
    handKey = '';
    @property({ tooltip: '不要手指指示（纯展示区域）' })
    hideHand = false;
    shownAt = 0;
}
