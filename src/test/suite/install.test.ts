import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { EnvironmentManager } from '../../environment';
import { PixiManager } from '../../pixi';
import { brand } from '../../brand';

// Mock exec
const mockExec = async (cmd: string, opts: any) => {
    if (cmd.indexOf('info') !== -1) {
        return { stdout: JSON.stringify({ environments_info: [{ name: 'default' }, { name: 'test' }] }), stderr: '' };
    }
    if (cmd.indexOf('shell-hook') !== -1) {
        return { stdout: JSON.stringify({ environment_variables: { FOO: "BAR" } }), stderr: '' };
    }
    return { stdout: '', stderr: '' };
};

suite('Install Task Integration Test Suite', () => {
    let sandboxDir: string;
    let cacheDir: string;

    setup(async () => {
        // Create a separate temp cache dir to force download behavior
        sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixi-vscode-testing-'));
        cacheDir = path.join(sandboxDir, '.cache');
        fs.mkdirSync(cacheDir, { recursive: true });

        // It is difficult to force the Extension Host process to change its env var for the *child* task
        // unless passed in ShellExecution options.
        // So this test validates the logic, but might not prove "Progress Bar" visually.
    });

    teardown(() => {
        try {
            fs.rmSync(sandboxDir, { recursive: true, force: true });
        } catch { }
    });

    test('Activate triggers pixi install terminal', async function () {
        this.timeout(10000);
        const outputChannel = vscode.window.createOutputChannel("Pixi Test");
        const pixiManager = new PixiManager(outputChannel);

        // Mock context
        const mockContext = {
            workspaceState: {
                get: () => undefined,
                update: () => Promise.resolve()
            },
            environmentVariableCollection: {
                replace: () => { },
                clear: () => { }
            },
            subscriptions: []
        } as unknown as vscode.ExtensionContext;

        const envManager = new EnvironmentManager(pixiManager, mockContext, outputChannel, mockExec);

        envManager.getWorkspaceFolderURI = () => vscode.Uri.file(sandboxDir);
        pixiManager.isPixiInstalled = async () => true;
        pixiManager.getPixiPath = () => 'pixi';

        // Detect the install task itself: task terminal names are not stable across VS Code
        // versions (1.150 opens the task terminal with an empty name).
        const installStarted = new Promise<vscode.Task>(resolve => {
            const disposable = vscode.tasks.onDidStartTask(e => {
                const def = e.execution.task.definition;
                if (def.type === brand.prefix && def.task === 'install') {
                    disposable.dispose();
                    e.execution.terminate();
                    resolve(e.execution.task);
                }
            });
        });

        // Force install. Not awaited: it waits for the task to end.
        (envManager as any).doActivate("test", false, true);

        const timeout = new Promise<undefined>(r => setTimeout(() => r(undefined), 8000));
        const task = await Promise.race([installStarted, timeout]);

        assert.ok(task, 'Install task should have been started');
        assert.strictEqual(task.name, 'Install (test)');
        const execution = task.execution as vscode.ShellExecution;
        assert.ok(String(execution.commandLine ?? execution.command).includes('install -e'),
            'Install task should install the requested environment');
    });


});
