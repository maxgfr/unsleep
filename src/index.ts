#!/usr/bin/env node

import type Robot from 'robotjs';
import { program } from 'commander';
import packageJson from '../package.json';
import {
  every,
  printable,
  randomIntFromInterval,
  resolveOptions,
  splitGluedDelay,
  ProgramOptions,
} from './utils';

program
  .name('unsleep')
  .description('Prevent your computer from sleeping')
  .version(packageJson.version)
  .option('-a, --autoclick', 'Enable auto clicker')
  .option(
    '-ad, --autoclick-delay <value>',
    'Delay between auto clicks in ms (default: 5000)',
  )
  .option('-m, --mouse', 'Enable mouse movement')
  .option(
    '-md, --mouse-delay <value>',
    'Delay between mouse movements in ms (default: 5000)',
  )
  .option(
    '-d, --duration <value>',
    'Stop after this time, such as 2h, 90m or 1h30m (default: until Ctrl+C)',
  )
  // "1 000" is two arguments: ignoring the second would click every millisecond.
  .allowExcessArguments(false)
  // No valid argument has a control character: showing it changes no meaning.
  .parse([
    ...process.argv.slice(0, 2),
    ...process.argv.slice(2).map(printable).flatMap(splitGluedDelay),
  ]);

let resolved;
try {
  resolved = resolveOptions(program.opts<ProgramOptions>());
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const { mouse, autoclick, mouseDelayMs, autoclickDelayMs, durationMs } =
  resolved;
const { duration } = program.opts<ProgramOptions>();

const features = [
  mouse && `mouse movement every ${mouseDelayMs}ms`,
  autoclick && `auto click every ${autoclickDelayMs}ms`,
]
  .filter(Boolean)
  .join(', ');

// Loaded late: --help and --version must work without the native module.
const loadRobot = async (): Promise<typeof Robot> => {
  try {
    return (await import('robotjs')).default;
  } catch (err) {
    console.error(
      `Unable to load robotjs, which moves the mouse: ${(err as Error).message}`,
    );
    return process.exit(1);
  }
};

process.on('SIGINT', () => {
  console.log('\nunsleep stopped.');
  process.exit(0);
});

(async function () {
  const robot = await loadRobot();

  // Checked before each action: the permission can be removed at any time.
  let allowed = true;
  let refused = false;
  const checkPermission = () => {
    const wasAllowed = allowed;
    allowed = robot.getAccessibilityPermission() !== false;
    refused ||= !allowed;
    if (wasAllowed && !allowed) {
      console.error(
        'macOS is ignoring the mouse events: allow your terminal in System Settings > Privacy & Security > Accessibility, then start unsleep again.',
      );
    }
  };

  const until = duration ? ` for ${duration}` : '';
  console.log(
    `unsleep is running${until} (${features}). Press Ctrl+C to stop.`,
  );
  const stop = () => {
    console.log(`unsleep stopped after ${duration}.`);
    // The computer may have slept: do not let a script think otherwise.
    process.exit(refused ? 1 : 0);
  };
  const deadline = performance.now() + (durationMs ?? Infinity);
  if (durationMs !== undefined) setTimeout(stop, durationMs);
  checkPermission();

  // An action that blocks delays the timer above: nothing starts after the end.
  const act = (action: () => void) => () => {
    if (performance.now() >= deadline) return stop();
    checkPermission();
    action();
  };

  // One timer each, so that one delay is not added to the other.
  if (mouse) {
    every(
      mouseDelayMs,
      act(() => {
        // Read each time: the display can change.
        const { width, height } = robot.getScreenSize();
        robot.moveMouse(
          randomIntFromInterval(0, width - 1),
          randomIntFromInterval(0, height - 1),
        );
      }),
    );
  }
  if (autoclick) {
    every(
      autoclickDelayMs,
      act(() => robot.mouseClick()),
    );
  }
})();
