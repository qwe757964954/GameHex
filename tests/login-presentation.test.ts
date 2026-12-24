import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const prefab = JSON.parse(readFileSync('assets/resources/ui/login/LoginRoot.prefab', 'utf8'));
const node = (name: string) => prefab.find(value => value.__type__ === 'cc.Node' && value._name === name);
const component = (name: string, type: string) => node(name)._components
    .map((ref: { __id__: number }) => prefab[ref.__id__]).find(value => value.__type__ === type);

test('account login keeps controls within the panel and prebinds visible agreement/password controls', () => {
    const card = node('LoginCard');
    const size = component('LoginCard', 'cc.UITransform')._contentSize;
    assert.equal(component('LoginCard', 'cc.Widget')._enabled, false);
    assert.equal(node('PlatformLoginBtn')._active, false);
    assert.equal(node('AgreementCheck')._active, false);
    assert.ok(component('PanelBg', 'cc.Sprite')._spriteFrame);
    assert.ok(component('AgreementMark', 'cc.Sprite')._spriteFrame);
    assert.ok(component('AgreementBox', 'cc.Sprite')._spriteFrame);
    assert.ok(component('PasswordEye', 'cc.Sprite')._spriteFrame);
    assert.equal(component('PasswordEye', 'cc.Sprite')._spriteFrame.__uuid__, 'ec0742f2-e57e-4912-bd10-d59c1912d8cd@f9941');
    const script = prefab.find(value => value.accountInput);
    assert.equal(prefab[script.passwordEye.__id__], component('PasswordEye', 'cc.Sprite'));
    assert.equal(prefab[script.serverStatusLabel.__id__], component('ServerStatusText', 'cc.Label'));
    assert.equal(script.passwordToggleLabel, undefined);
    assert.equal(component('PasswordAccount', 'cc.EditBox')._inputFlag, 0);
    for (const name of ['AccountEdit', 'PasswordAccount', 'LoginBtn', 'RegisterBtn', 'ServerBtn', 'AgreementToggle', 'PasswordToggleBtn']) {
        const child = node(name), bounds = component(name, 'cc.UITransform')._contentSize;
        assert.equal(prefab[child._parent.__id__], card, name);
        assert.ok(Math.abs(child._lpos.x) + bounds.width / 2 <= size.width / 2, `${name} horizontal bounds`);
        assert.ok(Math.abs(child._lpos.y) + bounds.height / 2 <= size.height / 2, `${name} vertical bounds`);
    }
    const status = node('StatusLabel'), statusBounds = component('StatusLabel', 'cc.UITransform')._contentSize;
    assert.ok(Math.abs(status._lpos.y) - statusBounds.height / 2 >= size.height / 2, 'StatusLabel below panel');
    for (const name of ['LoginBtn', 'RegisterBtn', 'ServerBtn', 'AgreementToggle', 'PasswordToggleBtn']) {
        const button = component(name, 'cc.Button');
        assert.equal(button._transition, 0, name);
        assert.equal(button._target, null, name);
    }
    for (const sprite of prefab.filter(value => value.__type__ === 'cc.Sprite' && value._sizeMode === 0)) {
        assert.equal(sprite._isTrimmedMode, false);
    }
});

test('account login typography and password frame match the Lanhu 720x1610 rendering', () => {
    const label = (name: string) => component(name, 'cc.Label');
    // Cocos 系统字墨迹比 Photoshop 同字号小 10%~15%，字号按 618 宽面板实测校准
    const specs: Array<[string, number, number, boolean]> = [
        ['TitleText', 37, 2, true],
        ['LoginLab', 34, 2, true],
        ['RegisterLab', 34, 2, true],
        ['LabelAccount', 30, 0, true],
        ['LabelPassword', 30, 0, true],
        ['AgreementLabel', 22, 0, true],
        ['ServerLab', 25, 0, true],
        ['ServerStatusText', 25, 0, true],
    ];
    for (const [name, size, outlineWidth, bold] of specs) {
        const style = label(name);
        assert.equal(style._fontFamily, 'Microsoft YaHei', `${name} font`);
        assert.equal(style._actualFontSize, size, `${name} rendered size`);
        assert.ok(style._fontSize >= size && style._fontSize <= size + 2, `${name} configured size`);
        assert.equal(style._isBold, bold, `${name} bold`);
        assert.equal(style._enableOutline, outlineWidth > 0, `${name} outline flag`);
        assert.equal(style._outlineWidth, outlineWidth, `${name} outline width`);
    }
    for (const placeholder of prefab.filter(value => value.__type__ === 'cc.Label' && value._string.startsWith('请输入'))) {
        assert.equal(placeholder._fontSize, 26);
        assert.equal(placeholder._actualFontSize, 26);
        assert.equal(placeholder._isBold, true);
    }
    // 设计稿密码框图层 332×50；login_input_password 已缩为 23×23 九宫母图，SLICED 拉伸到节点尺寸，边框与设计稿一致
    const frame = component('PasswordAccountFrame', 'cc.UITransform')._contentSize;
    assert.deepEqual([frame.width, frame.height], [332, 50]);
});

test('browser, WeChat and Douyin all expose account login while channel login is unconfigured', () => {
    const source = ts.transpileModule(readFileSync('assets/script/app/bootstrap/login/LoginComposition.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    for (const platform of ['browser', 'wechat', 'douyin']) {
        const exports: { resolve?: () => { platformLoginVisible: boolean; gmVisible: boolean } } = {};
        runInNewContext(source + '\nexports.resolve = resolveChannelConfig;', { exports, require(name: string) {
            if (name.endsWith('/ControllerBase')) return { ControllerBase: class {} };
            if (name.endsWith('/EngineMain')) return { EngineMain: { isMiniGameWeiXin: platform === 'wechat', isMiniGameDouyin: platform === 'douyin' } };
            if (name.endsWith('/WxUtil')) return { WxUtil: { isDevelop: () => false, isTrial: () => false } };
            if (name.endsWith('/TTUtil')) return { TTUtil: { isDevelop: () => false, isTrial: () => false } };
            return {};
        } });
        const config = exports.resolve();
        assert.equal(config.platformLoginVisible, false, platform);
        assert.equal(config.gmVisible, platform === 'browser', platform);
    }
});
