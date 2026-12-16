/** Token alpha tint (0–100%): single helper so components never duplicate color-mix(). */
export const tint = (color: string, amount: number) => `color-mix(in srgb, ${color} ${amount}%, transparent)`;

/** Two-token blend (0–100% of `a` into `b`). */
export const mix = (a: string, amount: number, b: string) => `color-mix(in srgb, ${a} ${amount}%, ${b})`;
