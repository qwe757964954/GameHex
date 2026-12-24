# 新手引导旧立绘源图

2026-12-24 切图体积优化时，从 `assets/bundles/main-pages/image/guide/` 移出的未引用旧立绘，
仅用于回退参考，不参与 `main-pages` 打包与自动图集：

- `guide_elis.png`（762×1107，2026-12-22 前的旧艾莉丝立绘）
- `guide_adventurer.png`（719×1589，上一版冒险家 Q 版立绘）

回退配置与步骤见 `docs/agent/新手引导立绘替换记录.md`；恢复使用时把 PNG 放回
`assets/bundles/main-pages/image/guide/`，由 Cocos Creator 刷新资源库生成新 `.meta`。