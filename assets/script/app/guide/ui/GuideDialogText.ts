/** 引导对话富文本高亮格式化（UI 层，含 Cocos 富文本色号）。 */
export function formatGuideContent(content: string): string {
    return content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/点它/g, '<color=#FFD129>点它</color>');
}
