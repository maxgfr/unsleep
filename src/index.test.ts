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
  let errors: jest.SpyInstance;
  let exit: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(process.stdout, 'write').mockReturnValue(true);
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
