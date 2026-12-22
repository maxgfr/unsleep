export type ProgramOptions = {
  mouse: boolean | undefined;
  autoclick: boolean | undefined;
  autoclickDelay: string | undefined;
  mouseDelay: string | undefined;
};

export type ResolvedOptions = {
  mouse: boolean;
  autoclick: boolean;
  mouseDelayMs: number;
  autoclickDelayMs: number;
};

const DEFAULT_DELAY_MS = 5000;
// setTimeout holds a 32-bit delay: anything longer fires after 1 ms.
const MAX_DELAY_MS = 2 ** 31 - 1;

export const randomIntFromInterval = (min: number, max: number): number =>
  Math.floor(Math.random() * (max - min + 1) + min);

export const generateDelay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const parseDelay = (
  value: string | undefined,
  defaultValue: number = DEFAULT_DELAY_MS,
): number => {
  if (value === undefined) return defaultValue;
  const parsed = /^\d+$/.test(value) ? Number(value) : 0;
  if (parsed <= 0 || parsed > MAX_DELAY_MS) {
    throw new Error(
      `Invalid delay value: "${value}". Must be a whole number of milliseconds between 1 and ${MAX_DELAY_MS}.`,
    );
  }
  return parsed;
};

export const resolveOptions = (options: ProgramOptions): ResolvedOptions => {
  const autoclick = options.autoclick ?? false;
  const mouse = options.mouse || !autoclick;
  const mouseDelayMs = parseDelay(options.mouseDelay);
  const autoclickDelayMs = parseDelay(options.autoclickDelay);

  return { mouse, autoclick, mouseDelayMs, autoclickDelayMs };
};
