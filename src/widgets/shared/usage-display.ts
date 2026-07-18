/**
 * Pure slider-bar renderer shared by the Context Bar widget and the context
 * slider helper.
 *
 * Upstream ccstatusline's `usage-display` module also carried the time/locale/
 * timezone editor helpers for the Anthropic usage and reset-timer widgets. Those
 * widgets are cut from the pi port, so only the pure `makeSliderBar` renderer is
 * kept here.
 */
const SLIDER_WIDTH = 10;

interface SliderBarOptions { cursorPercent?: number }

export function makeSliderBar(percent: number, width: number = SLIDER_WIDTH, options?: SliderBarOptions): string {
    const clamped = Math.max(0, Math.min(100, percent));
    const filled = Math.round((clamped / 100) * width);
    const cursorPos = options?.cursorPercent !== undefined
        ? Math.min(Math.floor((Math.max(0, Math.min(100, options.cursorPercent)) / 100) * width), width - 1)
        : -1;

    let bar = '';
    for (let i = 0; i < width; i++) {
        if (i === cursorPos) {
            bar += '│';
        } else if (i < filled) {
            bar += '▓';
        } else {
            bar += '░';
        }
    }

    return bar;
}
