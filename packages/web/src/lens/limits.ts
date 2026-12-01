/** The most light (dark) or the least (light) the backdrop may keep: on the open page, under a panel, under a notice bar. */
export const LIMITS = {
  dark: { open: 0.132, panel: 0.042, notice: 0.096 },
  light: { open: 0.246, panel: 0.75, notice: 0.22 },
} as const;

/** What a drawn pixel may pass a limit by: one 8-bit step. */
export const MARGIN = 0.002;

/** WCAG relative luminance of the first three values, 0-255 sRGB. */
export function luminance(rgb: readonly number[]): number {
  const [r, g, b] = rgb.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
