export type ProgramOptions = {
  mouse: boolean | undefined;
  autoclick: boolean | undefined;
  autoclickDelay: string | undefined;
  mouseDelay: string | undefined;
  duration?: string | undefined;
};

export type ResolvedOptions = {
  mouse: boolean;
  autoclick: boolean;
  mouseDelayMs: number;
  autoclickDelayMs: number;
  durationMs: number | undefined;
};

const DEFAULT_DELAY_MS = 5000;
// setTimeout holds a 32-bit delay: anything longer fires after 1 ms.
const MAX_DELAY_MS = 2 ** 31 - 1;

export const randomIntFromInterval = (min: number, max: number): number =>
  Math.floor(Math.random() * (max - min + 1) + min);

export const generateDelay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// Runs the action every delayMs. Counted from the start, not from the end of the
// previous action: its duration is not added to the delay. An action that
// outlasts the delay skips the times it missed, rather than catching up.
export const every = async (
  delayMs: number,
  action: () => void,
): Promise<void> => {
  let due = performance.now();
  for (;;) {
    const missed = Math.ceil((performance.now() - due) / delayMs);
    due += delayMs * Math.max(1, missed);
    // Never above delayMs, even by a rounding error: see MAX_DELAY_MS.
    await generateDelay(Math.min(delayMs, Math.ceil(due - performance.now())));
    action();
  }
};

// Shows control characters (line breaks, terminal escape sequences) instead of
// letting an error message send them to the terminal.
export const printable = (text: string): string =>
  text.replace(
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    (char) =>
      ({ '\n': '\\n', '\r': '\\r', '\t': '\\t' })[char] ??
      `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );

// commander has no two-letter short option: it would read "-ad30s" as "-a -d 30s",
// and "-mad30s" as "-m -a -d 30s".
export const splitGluedDelay = (arg: string): string[] => {
  const [, flags, option, value] = /^-([am]*)(ad|md)(.+)$/.exec(arg) ?? [];
  if (!option || !value) return [arg];
  return [...(flags ? [`-${flags}`] : []), `-${option}`, value];
};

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

// "2h", "90m", "1h30m", "45s". A number alone is refused: hours or minutes?
export const parseDuration = (value: string): number => {
  const [, h, m, s] =
    /^(?=\d)(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(value) ?? [];
  const ms =
    (Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0)) * 1000;
  if (ms <= 0 || ms > MAX_DELAY_MS) {
    throw new Error(
      `Invalid duration value: "${value}". Must be hours, minutes or seconds, such as 2h, 90m or 1h30m, up to 24 days.`,
    );
  }
  return ms;
};

export const resolveOptions = (options: ProgramOptions): ResolvedOptions => {
  const autoclick = options.autoclick ?? false;
  const mouse = options.mouse || !autoclick;
  const mouseDelayMs = parseDelay(options.mouseDelay);
  const autoclickDelayMs = parseDelay(options.autoclickDelay);

  const durationMs =
    options.duration === undefined
      ? undefined
      : parseDuration(options.duration);

  return { mouse, autoclick, mouseDelayMs, autoclickDelayMs, durationMs };
};
