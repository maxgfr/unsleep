import packageJson from '../package.json';

// Stand-in for robotjs: the tests must never move the real mouse.
const fakeRobot = (allowed: boolean | null = true) => ({
  getScreenSize: jest.fn(() => ({ width: 100, height: 50 })),
  getAccessibilityPermission: jest.fn(() => allowed),
  moveMouse: jest.fn(),
  mouseClick: jest.fn(),
});

// The times, in ms since now, at which a mocked action starts. Like the real one,
// it blocks for the given durations: time passes, but no timer runs meanwhile.
const recordTimes = (action: jest.Mock, durations: number[]) => {
  const clock = performance.now.bind(performance);
  const origin = clock();
  let blocked = 0;
  const now = () => clock() - origin + blocked;
  jest.spyOn(performance, 'now').mockImplementation(now);
  const times: number[] = [];
  action.mockImplementation(() => {
    times.push(Math.round(now()));
    blocked += durations.shift() ?? 0;
  });
  return times;
};

const start = async (args: string[], loadRobot: () => unknown) => {
  jest.resetModules();
  jest.doMock('robotjs', loadRobot, { virtual: true });
  process.argv = ['node', 'unsleep', ...args];
  await import('./index');
  await jest.advanceTimersByTimeAsync(0);
};

describe('cli', () => {
  const argv = process.argv;
  let stdout: jest.SpyInstance;
  let stderr: jest.SpyInstance;
  let errors: jest.SpyInstance;
  let exit: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation();
    stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    stderr = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    errors = jest.spyOn(console, 'error').mockImplementation();
    exit = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
  });

  afterEach(() => {
    process.argv = argv;
    process.removeAllListeners('SIGINT');
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('should move the mouse every 5 seconds by default, without clicking', async () => {
    const robot = fakeRobot();
    await start([], () => robot);
    await jest.advanceTimersByTimeAsync(20000);
    expect(robot.moveMouse).toHaveBeenCalledTimes(4);
    expect(robot.mouseClick).not.toHaveBeenCalled();
  });

  it('should only click with -a', async () => {
    const robot = fakeRobot();
    await start(['-a', '-ad', '1000'], () => robot);
    await jest.advanceTimersByTimeAsync(3000);
    expect(robot.mouseClick).toHaveBeenCalledTimes(3);
    expect(robot.moveMouse).not.toHaveBeenCalled();
  });

  it('should read a delay glued to its option', async () => {
    const robot = fakeRobot();
    await start(['-a', '-ad1000', '-m', '-md3000'], () => robot);
    await jest.advanceTimersByTimeAsync(3000);
    expect(robot.mouseClick).toHaveBeenCalledTimes(3);
    expect(robot.moveMouse).toHaveBeenCalledTimes(1);
  });

  // Not "-a -d 30s": -ad is the delay, with or without a space after it.
  it.each([
    [['-a', '-ad', '30s']],
    [['-ad30s']],
    [['-md30s']],
    [['-mad', '30s']],
    [['-mad30s']],
    [['-amd30s']],
  ])('should not take the delay of %j for a duration', async (args) => {
    const load = jest.fn(() => fakeRobot());
    await expect(start(args, load)).rejects.toThrow('exit 1');
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('Invalid delay value: "30s"'),
    );
    expect(load).not.toHaveBeenCalled();
  });

  it('should keep each delay when moving and clicking together', async () => {
    const robot = fakeRobot();
    await start(['-m', '-md', '8000', '-a', '-ad', '5000'], () => robot);
    await jest.advanceTimersByTimeAsync(40000);
    expect(robot.moveMouse).toHaveBeenCalledTimes(5);
    expect(robot.mouseClick).toHaveBeenCalledTimes(8);
  });

  it('should not add the duration of a click to the delay', async () => {
    const robot = fakeRobot();
    const times = recordTimes(robot.mouseClick, [10, 10, 10, 10, 10]);
    await start(['-a', '-ad', '20'], () => robot);
    await jest.advanceTimersByTimeAsync(100);
    expect(times.slice(0, 5)).toEqual([20, 40, 60, 80, 100]);
  });

  it('should skip the clicks it missed instead of catching up', async () => {
    const robot = fakeRobot();
    const times = recordTimes(robot.mouseClick, [50, 0, 25, 0]);
    await start(['-a', '-ad', '20'], () => robot);
    await jest.advanceTimersByTimeAsync(140);
    // The first click ends at 70, after 40 and 60; the third at 125, after 120.
    expect(times.slice(0, 4)).toEqual([20, 80, 100, 140]);
  });

  it('should stop by itself after the duration', async () => {
    exit.mockImplementation(() => undefined as never);
    const robot = fakeRobot();
    await start(['-d', '1m30s'], () => robot);
    await jest.advanceTimersByTimeAsync(89_999);
    expect(robot.moveMouse).toHaveBeenCalledTimes(17);
    expect(exit).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  // A script that waits for the end must not take the computer for kept awake.
  it.each([
    ['from the start', false],
    ['meanwhile', true],
  ])(
    'should fail at the end when the permission was refused %s',
    async (_when, first) => {
      exit.mockImplementation(() => undefined as never);
      const robot = fakeRobot(first);
      await start(['-d', '19s'], () => robot);
      await jest.advanceTimersByTimeAsync(5000);
      robot.getAccessibilityPermission.mockReturnValue(false);
      await jest.advanceTimersByTimeAsync(5000);
      robot.getAccessibilityPermission.mockReturnValue(true);
      await jest.advanceTimersByTimeAsync(9000);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
    },
  );

  it('should not start an action after the duration', async () => {
    exit.mockImplementation(() => undefined as never);
    const robot = fakeRobot();
    // The movement started at 980 ends at 1020: the click due at 990 comes too late.
    recordTimes(robot.moveMouse, [40]);
    const args = ['-m', '-md', '980', '-a', '-ad', '990', '-d', '1s'];
    await start(args, () => robot);
    await jest.advanceTimersByTimeAsync(995);
    expect(robot.moveMouse).toHaveBeenCalledTimes(1);
    expect(robot.mouseClick).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('should follow a change of screen size', async () => {
    const robot = fakeRobot();
    jest.spyOn(Math, 'random').mockReturnValue(0.999999);
    await start([], () => robot);
    await jest.advanceTimersByTimeAsync(5000);
    expect(robot.moveMouse).toHaveBeenLastCalledWith(99, 49);
    robot.getScreenSize.mockReturnValue({ width: 80, height: 60 });
    await jest.advanceTimersByTimeAsync(5000);
    expect(robot.moveMouse).toHaveBeenLastCalledWith(79, 59);
  });

  it('should stay inside the screen', async () => {
    const robot = fakeRobot();
    jest.spyOn(Math, 'random').mockReturnValue(0.999999);
    await start(['-md', '1'], () => robot);
    await jest.advanceTimersByTimeAsync(1);
    expect(robot.moveMouse).toHaveBeenCalledWith(99, 49);
  });

  it('should print the help when the native module is not usable', async () => {
    const load = () => {
      throw new Error('No native build was found');
    };
    await expect(start(['--help'], load)).rejects.toThrow('exit 0');
    const printed = stdout.mock.calls.map(([text]) => text).join('');
    expect(printed).toContain('Usage: unsleep [options]');
    for (const option of [
      '-V, --version',
      '-a, --autoclick ',
      '-ad, --autoclick-delay <value>',
      '-m, --mouse ',
      '-md, --mouse-delay <value>',
      '-d, --duration <value>',
      '-h, --help',
    ]) {
      expect(printed).toContain(option);
    }
  });

  it('should print its version', async () => {
    await expect(start(['--version'], fakeRobot)).rejects.toThrow('exit 0');
    expect(stdout).toHaveBeenCalledWith(`${packageJson.version}\n`);
  });

  // "1 000" is two arguments: a click every millisecond, if the second is dropped.
  it.each([
    [['-a', '-ad', '1', '000']],
    [['-a', '-ad', '1', 's']],
    [['--autoclick', 'false']],
    [['1000']],
  ])('should refuse the stray argument of %j', async (args) => {
    const load = jest.fn(() => fakeRobot());
    await expect(start(args, load)).rejects.toThrow('exit 1');
    expect(stderr).toHaveBeenCalledWith(
      expect.stringContaining('too many arguments'),
    );
    expect(load).not.toHaveBeenCalled();
  });

  it.each([
    [['-a', '-ad', '10\nDONE\n'], '"10\\nDONE\\n"'],
    [['-md', '\u001b[31m5\u009b0m'], '"\\u001b[31m5\\u009b0m"'],
    [['--nope\r\u001b[2K'], "'--nope\\r\\u001b[2K'"],
  ])('should show the control characters of %j', async (args, shown) => {
    await expect(start(args, fakeRobot)).rejects.toThrow('exit 1');
    const printed = [...errors.mock.calls, ...stderr.mock.calls]
      .map(([text]) => text)
      .join('');
    expect(printed).toContain(shown);
    // eslint-disable-next-line no-control-regex
    expect(printed.trimEnd()).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });

  it('should explain that the native module is not usable', async () => {
    exit.mockReturnValue(new Promise(() => undefined));
    await start([], () => {
      throw new Error('No native build was found');
    });
    expect(errors).toHaveBeenCalledWith(
      expect.stringMatching(/robotjs.*No native build was found/s),
    );
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('should warn when macOS drops the mouse events', async () => {
    await start([], () => fakeRobot(false));
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('Accessibility'),
    );
  });

  it.each([[[]], [['-a']]])(
    'should warn once each time the permission is lost with %j',
    async (args) => {
      const robot = fakeRobot();
      await start(args, () => robot);
      await jest.advanceTimersByTimeAsync(5000);
      expect(errors).not.toHaveBeenCalled();
      robot.getAccessibilityPermission.mockReturnValue(false);
      await jest.advanceTimersByTimeAsync(15000);
      expect(errors).toHaveBeenCalledTimes(1);
      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining('Accessibility'),
      );
      robot.getAccessibilityPermission.mockReturnValue(true);
      await jest.advanceTimersByTimeAsync(5000);
      robot.getAccessibilityPermission.mockReturnValue(false);
      await jest.advanceTimersByTimeAsync(10000);
      expect(errors).toHaveBeenCalledTimes(2);
    },
  );

  it.each([true, null])(
    'should not warn when the permission is %s',
    async (allowed) => {
      await start([], () => fakeRobot(allowed));
      expect(errors).not.toHaveBeenCalled();
    },
  );
});
