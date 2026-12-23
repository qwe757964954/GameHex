import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { RallyNotice } from '../assets/script/app/rally/application/RallyEvents';
import { rallyNoticeText } from '../assets/script/app/rally/view/RallyText';

const ROOT = 'assets/script/app/rally/';

function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function code(path: string): string {
    return stripComments(readFileSync(path, 'utf8'));
}

function collect(directory: string, into: string[] = []): string[] {
    for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) collect(path, into);
        else if (name.endsWith('.ts')) into.push(path.replace(/\\/g, '/'));
    }
    return into;
}

const modelFiles = collect(ROOT + 'model');
const applicationFiles = collect(ROOT + 'application');
const viewFiles = collect(ROOT + 'view');

test('护栏自检：模型/应用/视图文件都被扫到，防止空扫恒绿', () => {
    assert.ok(modelFiles.length >= 6, `model 只扫到 ${modelFiles.length} 个`);
    assert.ok(applicationFiles.length >= 6, `application 只扫到 ${applicationFiles.length} 个`);
    assert.ok(viewFiles.length >= 4, `view 只扫到 ${viewFiles.length} 个`);
    for (const file of ['RallyTypes.ts', 'RallyProtocol.ts', 'RallyConfig.ts', 'RallyRules.ts', 'RallyTeamModel.ts', 'RallyAutoJoinModel.ts']) {
        assert.ok(modelFiles.some(path => path.endsWith('/' + file)), file);
    }
    for (const file of ['RequestRallyMsg.ts', 'GameNetRallyGateway.ts', 'RallyRepository.ts', 'RallyController.ts', 'RallyEvents.ts', 'RallyViewState.ts', 'RallyEntry.ts']) {
        assert.ok(applicationFiles.some(path => path.endsWith('/' + file)), file);
    }
    for (const file of ['RallyTeamPopup.ts', 'RallyListPopup.ts', 'AutoJoinPopup.ts', 'RallyText.ts', 'RallyInvitePopup.ts', 'RallyInviteAnswerPopup.ts']) {
        assert.ok(viewFiles.some(path => path.endsWith('/' + file)), file);
    }
});

test('MVC：model 纯逻辑不依赖 cc/framework/application/view 与网络单例', () => {
    for (const file of modelFiles) {
        const source = code(file);
        assert.doesNotMatch(source, /from\s+['"]cc['"]/, file);
        assert.doesNotMatch(source, /from\s+['"][^'"]*(?:\/framework\/|\/application\/|\/view\/)[^'"]*['"]/, file);
        assert.doesNotMatch(source, /GameNet|EventMgr|requestBattleStart|PopupManager|\bresources\.load\b|\bfetch\s*\(/, file);
    }
});

test('MVC：网络广播只在 RallyController 绑定；网关/仓库/入口不自行订阅', () => {
    const controller = code(ROOT + 'application/RallyController.ts');
    assert.match(controller, /bindNetworkEvents/);
    assert.match(controller, /GameNet\.instance\.addEvent\('CmdRallyTeamBroMsg',\s*this,\s*this\.onTeamBro\)/);
    assert.match(controller, /GameNet\.instance\.addEvent\('CmdAutoJoinBroMsg',\s*this,\s*this\.onAutoJoinBro\)/);
    assert.match(controller, /GameNet\.instance\.addEvent\('CmdTeamInviteBroMsg',\s*this,\s*this\.onTeamInviteBro\)/);
    assert.match(controller, /GameNet\.instance\.removeCaller\(this\)/);
    for (const file of applicationFiles.filter(path => !path.endsWith('/RallyController.ts'))) {
        assert.doesNotMatch(code(file), /\.addEvent\(|removeCaller\(/, file);
    }
    const repo = code(ROOT + 'application/RallyRepository.ts');
    assert.match(repo, /this\.scope\.defer\(/, '仓库必须绑定页面生命周期释放');
    assert.match(repo, /this\.gateway\.dispose\?\.\(\)/, '仓库释放时需释放网关');
    assert.doesNotMatch(repo, /EventMgr|GameNet\.instance/, '仓库不直接碰事件总线与网络单例');
    const gateway = code(ROOT + 'application/GameNetRallyGateway.ts');
    assert.match(gateway, /new ScopedNetSender\(/);
    assert.doesNotMatch(gateway, /\.addEvent\(/, '网关只处理请求不订阅广播');
});

test('MVC：视图只派发意图，不持有 Controller/仓库、不直调资源加载或网络，按钮用具名方法绑定', () => {
    for (const file of viewFiles) {
        const source = code(file);
        if (file.endsWith('/RallyText.ts')) {
            assert.doesNotMatch(source, /from\s+['"]cc['"]|RallyController|GameNet|resources\.load|assets\.load|\bfetch\s*\(|PopupBase/, file);
            continue;
        }
        assert.doesNotMatch(source, /RallyController|RallyRepository|RallyEntry|GameNet|RequestRally|requestBattleStart/, file);
        assert.doesNotMatch(source, /resources\.load|assets\.load|\bfetch\s*\(/, file);
        assert.doesNotMatch(source, /Button\.EventType\.CLICK,\s*(?:\(|function|[\w.]+\.bind\()/, `${file} 禁止匿名或 bind 按钮回调`);
        assert.match(source, /node\.on\(Button\.EventType\.CLICK,\s*this\.\w+,\s*this\)/, `${file} 按钮需用具名方法 + this 绑定`);
        assert.doesNotMatch(source, /\?\.[A-Za-z]*[Oo]n[A-Z][A-Za-z]*\?\.\(/, file);
        assert.match(source, /EventMgr\.instance\.offTarget\(this\)/, `${file} 关闭时需解绑事件`);
        assert.match(source, /RallyUiEvent\.Intent/, `${file} 必须经事件派发意图`);
        assert.match(source, /RallyViewEvent\.Render/, `${file} 需订阅渲染快照`);
    }
});

test('组合层：RallyEntry 创建完整依赖并在释放时关闭弹窗、解绑事件与释放模型', () => {
    const entry = code(ROOT + 'application/RallyEntry.ts');
    for (const token of [
        'new GameNetRallyGateway(', 'new RallyRepository(', 'new RallyTeamModel(', 'new RallyAutoJoinModel(', 'new RallyController(',
        'EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this)', 'EventMgr.instance.offTarget(this)',
        "PopupManager.inst.closeByClass(RallyTeamPopup, PopupCloseReason.Force)",
        "PopupManager.inst.closeByClass(RallyListPopup, PopupCloseReason.Force)",
        "PopupManager.inst.closeByClass(AutoJoinPopup, PopupCloseReason.Force)",
        "PopupManager.inst.closeByClass(RallyInvitePopup, PopupCloseReason.Force)",
        "PopupManager.inst.closeByClass(RallyInviteAnswerPopup, PopupCloseReason.Force)",
        'this.controller.dispose()', 'this.teamModel.dispose()', 'this.autoJoinModel.dispose()', 'this.repository.dispose()',
        'RallyTeamPopup.open(', 'RallyListPopup.open(', 'AutoJoinPopup.open(', 'RallyInvitePopup.open(', 'RallyInviteAnswerPopup.open(',
    ]) {
        assert.ok(entry.includes(token), `RallyEntry 缺少：${token}`);
    }
    assert.match(entry, /syncPopups/, '弹窗显隐由渲染快照驱动');
});

test('文案字典覆盖所有 RallyNotice，提醒包括退还与邮件口径', () => {
    for (const notice of Object.values(RallyNotice)) {
        assert.ok(rallyNoticeText(notice as RallyNotice).length > 0, `缺少提示文案：${notice}`);
    }
    const text = code(ROOT + 'view/RallyText.ts');
    assert.match(text, /暂无符合条件的队伍/);
    assert.match(text, /请先停止自动加入再重新开启/);
    assert.match(text, /奖励已通过邮件发放/);
});

test('BigMap 接入最小改动：主按钮分叉派发集结意图，Entry 持有 RallyEntry 并释放，不改写集结业务', () => {
    const controller = code('assets/script/app/bigmap/application/BigMapController.ts');
    assert.match(controller, /BIGMAP_OPEN_RALLY/);
    assert.match(controller, /primaryMonster/);
    assert.doesNotMatch(controller, /RallyController|RallyRepository|GameNetRallyGateway|CmdRallyCreate/, 'BigMapController 不写集结逻辑');
    const content = code('assets/script/app/bigmap/view/BigMapPageContent.ts');
    assert.match(content, /if \(!monster \|\| monster\.rallyOpen\) return null;/);
    assert.match(content, /buildBigMapMonsterPopupContent/);
    assert.match(content, /monster\.canAttack \? '攻打' : monster\.respawnInSeconds > 0 \? '等待刷新' : '暂不可挑战'/);
    const monsterPopup = code('assets/script/app/bigmap/view/BigMapMonsterPopup.ts');
    assert.match(monsterPopup, /BigMapIntent\.Primary/);
    assert.match(monsterPopup, /BigMapIntent\.Clear/);
    const page = code('assets/script/app/bigmap/view/BigMapPage.ts');
    assert.match(page, /showMonsterPopup\(/);
    assert.match(page, /closeMonsterPopup\(/);
    assert.match(page, /buildBigMapMonsterPopupContent\(/);
    const presenter = code('assets/script/app/bigmap/application/BigMapCampPresenter.ts');
    assert.match(presenter, /rallyEntryOpen\(/);
    const entry = readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8');
    for (const token of ['loadRallyConfig(', 'new RallyEntry(', 'BIGMAP_OPEN_RALLY', 'this.rallyEntry?.dispose()', 'rallyBattle: rally === true']) {
        assert.ok(entry.includes(token), `BigMapEntry 缺少：${token}`);
    }
    const model = readFileSync('assets/script/app/bigmap/application/BigMapModel.ts', 'utf8');
    assert.match(model, /rallyConfig\?: IRallyConfig/);
    assert.match(model, /staminaAmount\(\)/);
});

test('结算衔接：rallyBattle 经开战参数传入 zcds，结算面板追加邮件固定提示', () => {
    const entry = readFileSync('assets/script/app/zcds/application/ZCGameEntry.ts', 'utf8');
    assert.match(entry, /rallyBattle\?: boolean/);
    const builder = readFileSync('assets/script/app/zcds/application/ZCBattleEntryBuilder.ts', 'utf8');
    assert.match(builder, /rallyBattle:\s*!!\(entry && entry\.rallyBattle\)/);
    const runtime = readFileSync('assets/script/app/zcds/application/ZCBattleRuntimeController.ts', 'utf8');
    assert.match(runtime, /rallyBattle:\s*entry\.rallyBattle === true/);
    const settlement = readFileSync('assets/script/app/zcds/application/ZCBattleSettlementController.ts', 'utf8');
    assert.match(settlement, /rallyBattle\?: boolean/);
    assert.match(settlement, /奖励已通过邮件发放/);
});