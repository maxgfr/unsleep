import packageJson from '../package.json';

// Stand-in for robotjs: the tests must never move the real mouse.
const fakeRobot = (allowed: boolean | null = true) => ({
  getScreenSize: jest.fn(() => ({ width: 100, height: 50 })),
  getAccessibilityPermission: jest.fn(() => allowed),
  moveMouse: jest.fn(),
  mouseClick: jest.fn(),
});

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

  it('should keep each delay when moving and clicking together', async () => {
    const robot = fakeRobot();
    await start(['-m', '-md', '8000', '-a', '-ad', '5000'], () => robot);
    await jest.advanceTimersByTimeAsync(40000);
    expect(robot.moveMouse).toHaveBeenCalledTimes(5);
    expect(robot.mouseClick).toHaveBeenCalledTimes(8);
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

  it.each([true, null])(
    'should not warn when the permission is %s',
    async (allowed) => {
      await start([], () => fakeRobot(allowed));
      expect(errors).not.toHaveBeenCalled();
    },
  );
});
