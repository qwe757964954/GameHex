import { Color } from 'cc';
import { MAIN_TASK_THEME_COLORS } from './MainTaskPalette';

export function createMainTaskInk(): Color {
    return new Color(...MAIN_TASK_THEME_COLORS.claimEdge, 255);
}
