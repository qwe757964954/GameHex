"""战斗兵营信息面板：把六行属性的小字增量（Gain）在 prefab 里直接收起并清空占位文字。

设计口径：战斗 HUD 的兵营信息只读当前值，不展示「升到下一级 +N」。
`ZCBarracksInfoView.show()` 每次渲染也会把 Gain 整体置灰，这里负责让资产本身
（编辑器预览 / 任何绕过 show 的调试路径）不再露出「+160」占位。

幂等：已经是收起 + 空串时直接退出；`--check` 只报告不改。

用法：
    python tools/ui/hide_barracks_gain.py [--check]
"""

import json
import sys

PREFAB = 'assets/bundles/battle/ui/ZCBarracksInfo.prefab'


def main() -> int:
    check = '--check' in sys.argv
    with open(PREFAB, encoding='utf-8') as fh:
        objects = json.load(fh)

    # 只认 Stats 行下的 Gain：技能格、说明气泡里没有同名 Label。
    stats = next((o for o in objects if o.get('_name') == 'Stats'), None)
    if stats is None:
        print('FAIL: 找不到 Stats 容器')
        return 1
    rows = [objects[ref['__id__']] for ref in stats.get('_children', [])]

    pending = []
    for row in rows:
        gains = [objects[ref['__id__']] for ref in row.get('_children', [])]
        gain = next((node for node in gains if node.get('_name') == 'Gain'), None)
        if gain is None:
            print(f'FAIL: {row.get("_name")} 缺少 Gain 节点')
            return 1
        label = next(
            (objects[ref['__id__']] for ref in gain.get('_components', [])
             if objects[ref['__id__']].get('__type__') == 'cc.Label'),
            None,
        )
        if gain.get('_active') is not False or (label and label.get('_string') != ''):
            pending.append((row.get('_name'), gain, label))

    if not pending:
        print(f'OK: {len(rows)} 行 Gain 已收起')
        return 0
    if check:
        for name, _, _ in pending:
            print(f'PENDING: {name}/Gain 仍是显示状态或残留文字')
        return 1

    for _, gain, label in pending:
        gain['_active'] = False
        if label is not None:
            label['_string'] = ''
    with open(PREFAB, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(objects, fh, ensure_ascii=False, indent=2)
    for name, _, _ in pending:
        print(f'FIXED: {name}/Gain 收起并清空')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
