
import * as assert from 'assert';
import * as vscode from 'vscode';
import { EnvironmentManager as RealEnvironmentManager } from '../../environment'; // Import real type
const proxyquire = require('proxyquire').noCallThru();

export let dynamicMockFsReadFileSync: any = () => '';
export let dynamicMockFsPromises: any = {
    mkdtemp: async () => '',
    writeFile: async () => {},
    rm: async () => {}
};

// Mock dependencies
const mockFs = {
    existsSync: (path: string) => {
        if (path.includes('.pixi/envs/default')) { return true; }
        if (path.includes('.pixi/envs/pixi')) { return true; } // Mock pixi env existence
        return true; // Default to true for legacy tests unless specific path needed
    },
    readFileSync: (...args: any[]) => dynamicMockFsReadFileSync(...args),
    promises: {
        mkdtemp: (...args: any[]) => dynamicMockFsPromises.mkdtemp(...args),
        writeFile: (...args: any[]) => dynamicMockFsPromises.writeFile(...args),
        rm: (...args: any[]) => dynamicMockFsPromises.rm(...args)
    }
};

// Load EnvironmentManager with mocks
const { EnvironmentManager } = proxyquire('../../environment', {
    'fs': mockFs,
    'vscode': vscode // Pass real vscode to allow normal behavior
});

// Import PixiManager normally
import { PixiManager } from '../../pixi';
import { brand } from '../../brand';

class MockPixiManager extends PixiManager {
    public override async isPixiInstalled(): Promise<boolean> {
        return true;
    }
    public override getPixiPath(): string {
        return '/mock/pixi';
    }
}

// Helper to cast the proxied class to the real type for TS
const MockedEnvironmentManager = EnvironmentManager as typeof RealEnvironmentManager;

suite('Environment Manager Test Suite', () => {

    test('Activate parses shell-hook output and updates environment', async () => {
        const envVarsReference = new Map<string, string>();
        const mockContext: any = {
            environmentVariableCollection: {
                replace: (key: string, value: string) => {
                    envVarsReference.set(key, value);
                },
                clear: () => { },
                persistent: true
            },
            workspaceState: {
                update: () => Promise.resolve(),
                get: () => undefined
            },
            subscriptions: []
        };

        const mockExec = async (cmd: string, opts: any) => {
            if (cmd.includes('info --json')) {
                return {
                    stdout: JSON.stringify({ environments_info: [{ name: 'default' }, { name: 'pixi' }] }),
                    stderr: ''
                };
            }
            if (cmd.includes('shell-hook')) {
                return {
                    stdout: JSON.stringify({
                        environment_variables: {
                            PATH: "/pixi/env/bin:/usr/bin",
                            CONDA_PREFIX: "/pixi/env"
                        }
                    }),
                    stderr: ''
                };
            }
            return {
                stdout: 'export PATH="/pixi/env/bin:/usr/bin"\nexport CONDA_PREFIX="/pixi/env"',
                stderr: ''
            };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/workspace/.pixi/bin/pixi';

        class TestEnvironmentManager extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI(): vscode.Uri {
                return vscode.Uri.file('/mock/workspace');
            }
        }

        const envManager = new TestEnvironmentManager(mockPixi, mockContext, undefined, mockExec);

        await envManager.activate(true);

        assert.strictEqual(envVarsReference.get('CONDA_PREFIX'), '/pixi/env');

        // Verify pixi bin is in PATH
        const pathVar = envVarsReference.get('PATH');
        assert.ok(pathVar?.includes('/mock/workspace/.pixi/bin'), 'PATH should include pixi bin directory');
    });

    test('AutoActivate restores environment from state', async () => {
        const envVarsReference = new Map<string, string>();
        let storedEnv = 'pixi';
        const mockContext: any = {
            environmentVariableCollection: {
                replace: (key: string, value: string) => {
                    envVarsReference.set(key, value);
                },
                clear: () => { },
                persistent: true
            },
            workspaceState: {
                get: (key: string) => {
                    if (key === 'pixiSelectedEnvironment') { return storedEnv; }
                    return undefined;
                },
                update: (key: string, value: string) => {
                    storedEnv = value;
                    return Promise.resolve();
                }
            },
            subscriptions: []
        };

        const mockExec = async (cmd: string, opts: any) => {
            return {
                stdout: JSON.stringify({
                    environment_variables: {
                        PATH: "/pixi/env/pixi/bin:/usr/bin",
                        CONDA_PREFIX: "/pixi/env/pixi"
                    }
                }),
                stderr: ''
            };
        };

        const mockPixi = new MockPixiManager();

        class TestEnvironmentManager extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI(): vscode.Uri {
                return vscode.Uri.file('/mock/workspace');
            }
        }

        const envManager = new TestEnvironmentManager(mockPixi, mockContext, undefined, mockExec);
        await envManager.autoActivate();

        assert.strictEqual(envVarsReference.get('CONDA_PREFIX'), '/pixi/env/pixi');
    });

    test('getEnvironments respects showDefaultEnvironment setting', async () => {
        const mockExec = async (cmd: string) => {
            return {
                stdout: JSON.stringify({
                    environments_info: [
                        { name: 'default' },
                        { name: 'other' }
                    ]
                }),
                stderr: ''
            };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/workspace/.pixi/bin/pixi';

        const mockContext: any = {
            environmentVariableCollection: {
                replace: () => { },
                clear: () => { },
                persistent: true
            },
            workspaceState: {
                get: () => undefined,
                update: () => Promise.resolve()
            },
            subscriptions: []
        };

        class TestEnvironmentManager extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI(): vscode.Uri {
                return vscode.Uri.file('/mock/workspace');
            }
        }

        const envManager = new TestEnvironmentManager(mockPixi, mockContext, undefined);
        (envManager as any)._exec = mockExec;

        // Ensure config is false initially
        const config = vscode.workspace.getConfiguration(brand.prefix);
        await config.update('showDefaultEnvironment', false, vscode.ConfigurationTarget.Global);

        // Test Default (False)
        const envsFiltered = await (envManager as any).getEnvironments();
        assert.ok(!envsFiltered.includes('default'), 'Should filter default by default');
        assert.ok(envsFiltered.includes('other'), 'Should keep other');

        // Update Config to True
        await config.update('showDefaultEnvironment', true, vscode.ConfigurationTarget.Global);

        // Test True
        const envsShown = await (envManager as any).getEnvironments();
        assert.ok(envsShown.includes('default'), 'Should show default if configured');
        assert.ok(envsShown.includes('other'), 'Should keep other');

        // Cleanup
        await config.update('showDefaultEnvironment', undefined, vscode.ConfigurationTarget.Global);
    });

    test('getEnvironments includes default if it is the only environment, even if showDefaultEnvironment is false', async () => {
        const mockExec = async (cmd: string) => {
            return {
                stdout: JSON.stringify({
                    environments_info: [
                        { name: 'default' }
                    ]
                }),
                stderr: ''
            };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/workspace/.pixi/bin/pixi';

        const mockContext: any = {
            environmentVariableCollection: {
                replace: () => { },
                clear: () => { },
                persistent: true
            },
            workspaceState: {
                get: () => undefined,
                update: () => Promise.resolve()
            },
            subscriptions: []
        };

        class TestEnvironmentManager extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI(): vscode.Uri {
                return vscode.Uri.file('/mock/workspace');
            }
        }

        const envManager = new TestEnvironmentManager(mockPixi, mockContext, undefined);
        (envManager as any)._exec = mockExec;

        // Ensure config is false
        const config = vscode.workspace.getConfiguration(brand.prefix);
        await config.update('showDefaultEnvironment', false, vscode.ConfigurationTarget.Global);

        // Test Default (False) but ONLY default env exists
        const envsFiltered = await (envManager as any).getEnvironments();
        assert.ok(envsFiltered.includes('default'), 'Should always show default if it is the only environment');
        assert.strictEqual(envsFiltered.length, 1, 'Should return exactly one environment');

        // Cleanup
        await config.update('showDefaultEnvironment', undefined, vscode.ConfigurationTarget.Global);
    });

    test('Deactivate clears environment and state', async () => {
        let storedEnv: string | undefined = 'pixi';
        let clearCalled = false;

        const mockContext: any = {
            environmentVariableCollection: {
                clear: () => {
                    clearCalled = true;
                },
                replace: () => { },
                persistent: true
            },
            workspaceState: {
                get: () => storedEnv,
                update: (key: string, value: any) => {
                    if (key === 'pixiSelectedEnvironment') { storedEnv = value; }
                    return Promise.resolve();
                }
            },
            subscriptions: []
        };

        const mockPixi = new MockPixiManager();
        const mockExec = async () => ({ stdout: '', stderr: '' }); // Unused for deactivate

        class TestEnvironmentManager extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI(): vscode.Uri {
                return vscode.Uri.file('/mock/workspace');
            }
        }
        const envManager = new TestEnvironmentManager(mockPixi, mockContext, undefined, mockExec);

        await envManager.deactivate(true);

        assert.strictEqual(clearCalled, true, 'Collection should be cleared');
        assert.strictEqual(storedEnv, undefined, 'State should be cleared');
    });

    test('checkAndPromptForUpdate prompts if lockfile check fails', async () => {
        let promptShown = false;
        let activateCalled = false;


        const showInfoOriginal = vscode.window.showInformationMessage;

        // Stub real vscode.window
        (vscode.window as any).showInformationMessage = async (msg: string, ...items: string[]) => {
            if (msg.includes('out of sync')) {
                promptShown = true;
                return 'Yes';
            }
            return undefined;
        };

        const mockExec = async (cmd: string) => {
            if (cmd.includes('lock --check')) {

                throw new Error('Lockfile out of sync');
            }
            return { stdout: '', stderr: '' };
        };

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, update: () => Promise.resolve() },
            subscriptions: []
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override async activate(silent: boolean, forceEnv?: string) {
                activateCalled = true;
            }
            public override getCurrentEnvName() { return 'default'; }
        }

        const envMgr = new TestEnvMgr(new MockPixiManager(), mockContext, undefined, mockExec);

        await envMgr.checkAndPromptForUpdate();

        // Restore
        (vscode.window as any).showInformationMessage = showInfoOriginal;

        assert.ok(promptShown, 'Should prompt user');
        assert.ok(activateCalled, 'Should activate if user selects Yes');
    });

    test('checkAndPromptForUpdate DOES NOT prompt if environment directory is missing', async () => {
        let promptShown = false;

        // Use any to bypass strict overload matching for the mock
        (vscode.window as any).showInformationMessage = async (msg: string) => {
            promptShown = true;
            return undefined;
        };

        const mockExec = async () => ({ stdout: '', stderr: '' });

        // Mock fs.existsSync to return FALSE for env path (default behavior of our mock above is true, needs override?)
        // Our mockFs helper above:
        // if (path.includes('.pixi/envs/pixi')) return true;
        // return true; 

        // Override mock for this specific test
        // Proxyquire uses the SAME mock instance if defined at top level?
        // 'mockFs' is const, but properties can be modified.
        // const mockFs = { existsSync: ... }

        const originalExists = mockFs.existsSync;
        mockFs.existsSync = (p: string) => false; // Return false for everything

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, subscription: [] }, // No saved state -> defaults to 'default'
            subscriptions: []
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override getCurrentEnvName() { return 'default'; }
        }

        const envMgr = new TestEnvMgr(new MockPixiManager(), mockContext, undefined, mockExec);

        const result = await envMgr.checkAndPromptForUpdate();

        // Restore
        mockFs.existsSync = originalExists;

        assert.strictEqual(result, false);
        assert.strictEqual(promptShown, false, 'Should NOT prompt');
    });

    test('autoActivate should respect defaultEnvironment setting (if no saved state)', async () => {
        const capturedState: { [key: string]: any } = {};
        const mockContext: any = {
            workspaceState: {
                get: (key: string) => capturedState[key],
                update: (key: string, value: any) => {
                    capturedState[key] = value;
                    return Promise.resolve();
                }
            },
            environmentVariableCollection: { clear: () => { }, replace: () => { } },
            subscriptions: []
        };

        const mockExec = async (cmd: string) => {
            if (cmd.includes('info --json')) {
                return {
                    stdout: JSON.stringify({
                        environments_info: [{ name: 'default' }, { name: 'prod' }]
                    }),
                    stderr: ''
                };
            }
            return { stdout: '', stderr: '' };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/workspace/.pixi/bin/pixi';

        // Partial mock of vscode to inject defaultEnvironment config just for this test
        const originalGetConfig = vscode.workspace.getConfiguration;
        // @ts-expect-error: Mock implementation doesn't match full VS Code API surface
        vscode.workspace.getConfiguration = (section: string) => {
            if (section === brand.prefix) {
                return {
                    get: (key: string, def?: any) => {
                        if (key === 'defaultEnvironment') { return 'prod'; }
                        if (key === 'environment') { return undefined; }
                        return def;
                    },
                    update: () => Promise.resolve()
                } as any;
            }
            return originalGetConfig(section);
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            // Stub activate to avoid side effects
            public override async activate(silent: boolean, forceEnv?: string) {
                // Do nothing, just verify state update in autoActivate
            }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined, mockExec);
        await envMgr.autoActivate();

        // Restore
        vscode.workspace.getConfiguration = originalGetConfig;

        assert.strictEqual(capturedState['pixiSelectedEnvironment'], 'prod', 'Should select prod');
    });

    test('autoActivate should override saved state if flag is passed', async () => {
        let savedState = 'dev';
        const capturedState: { [key: string]: any } = {};

        const mockContext: any = {
            workspaceState: {
                get: (key: string) => savedState,
                update: (key: string, value: any) => {
                    savedState = value;
                    capturedState[key] = value;
                    return Promise.resolve();
                }
            },
            environmentVariableCollection: { clear: () => { }, replace: () => { } },
            subscriptions: []
        };

        const mockExec = async (cmd: string) => {
            if (cmd.includes('info --json')) {
                return {
                    stdout: JSON.stringify({
                        environments_info: [{ name: 'default' }, { name: 'prod' }, { name: 'dev' }]
                    }),
                    stderr: ''
                };
            }
            return { stdout: '', stderr: '' };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/pixi';

        // Mock config
        const originalGetConfig2 = vscode.workspace.getConfiguration;
        // @ts-expect-error: Mock implementation doesn't match full VS Code API surface
        vscode.workspace.getConfiguration = (section: string) => {
            if (section === brand.prefix) {
                return {
                    get: (key: string, def?: any) => {
                        if (key === 'defaultEnvironment') { return 'prod'; }
                        return def;
                    },
                    update: () => Promise.resolve()
                } as any;
            }
            return originalGetConfig2(section);
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override async activate(silent: boolean, forceEnv?: string) { }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined, mockExec);

        // 1. autoActivate() -> should stay 'dev'
        await envMgr.autoActivate();
        assert.strictEqual(savedState, 'dev'); // Unchanged

        // 2. autoActivate(true) -> should switch to 'prod'
        await envMgr.autoActivate(true);
        // Verify state updated
        assert.strictEqual(savedState, 'prod', 'State should be updated to prod');

        // Restore
        vscode.workspace.getConfiguration = originalGetConfig2;
    });
    test('getEnvironments respects ignoredEnvironments regex setting', async () => {
        const mockExec = async (cmd: string) => {
            return {
                stdout: JSON.stringify({
                    environments_info: [
                        { name: 'default' },
                        { name: 'prod' },
                        { name: 'test-env' },
                        { name: 'ci-env' }
                    ]
                }),
                stderr: ''
            };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/pixi';

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, update: () => Promise.resolve() },
            subscriptions: []
        };

        // Stub config
        const originalGetConfig = vscode.workspace.getConfiguration;
        // @ts-expect-error: Mock implementation
        vscode.workspace.getConfiguration = (section: string) => {
            if (section === brand.prefix) {
                return {
                    get: (key: string, def?: any) => {
                        if (key === 'showDefaultEnvironment') { return true; }
                        if (key === 'ignoredEnvironments') { return ['^test-.*', 'ci-env']; }
                        return def;
                    },
                    update: () => Promise.resolve()
                } as any;
            }
            return originalGetConfig(section);
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined);
        (envMgr as any)._exec = mockExec;

        const envs = await envMgr.getEnvironments();

        // Restore
        vscode.workspace.getConfiguration = originalGetConfig;

        assert.ok(envs.includes('default'), 'Should include default');
        assert.ok(envs.includes('prod'), 'Should include prod');
        assert.ok(!envs.includes('test-env'), 'Should ignore test-env (regex match)');
        assert.ok(!envs.includes('ci-env'), 'Should ignore ci-env (exact match)');
    });

    test('activate should NOT override forceEnv with default environment (fresh clone scenario)', async () => {
        let activatedEnv: string | undefined;
        let infoCallCount = 0;

        const mockExec = async (cmd: string) => {
            if (cmd.includes('info --json')) {
                infoCallCount++;
                if (infoCallCount === 1) {
                    // First call (in autoActivate) - simulate no environments found yet (or pixi not installed)
                    return {
                        stdout: JSON.stringify({ environments_info: [] }),
                        stderr: ''
                    };
                } else {
                    // Second call (in activate) - after ensurePixi, environments are found
                    return {
                        stdout: JSON.stringify({ environments_info: [{ name: 'default' }, { name: 'prod' }] }),
                        stderr: ''
                    };
                }
            }
            if (cmd.includes('shell-hook')) {
                const match = cmd.match(/-e "([^"]+)"/);
                activatedEnv = match ? match[1] : 'default';
                return { stdout: '{}', stderr: '' };
            }
            return { stdout: '', stderr: '' };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/pixi';
        // Simulate ensurePixi doing nothing but succeeding
        mockPixi.ensurePixi = async () => { };
        mockPixi.isPixiInstalled = async () => true; // Always true for this flow?
        // Wait, autoActivate calls ensurePixi. 
        // We need to simulate autoActivate, not just activate.

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, update: () => Promise.resolve() },
            subscriptions: []
        };

        // Stub config
        const originalGetConfig = vscode.workspace.getConfiguration;
        // @ts-expect-error: Mock implementation
        vscode.workspace.getConfiguration = (section: string) => {
            if (section === brand.prefix) {
                return {
                    get: (key: string, def?: any) => {
                        if (key === 'defaultEnvironment') { return 'prod'; }
                        if (key === 'environment') { return 'default'; }
                        return def;
                    },
                    update: () => Promise.resolve()
                } as any;
            }
            return originalGetConfig(section);
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override async runInstallInTerminal() { return Promise.resolve(); }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined);
        (envMgr as any)._exec = mockExec;

        // Call autoActivate instead of activate directly
        await envMgr.autoActivate();

        // Restore
        vscode.workspace.getConfiguration = originalGetConfig;

        assert.strictEqual(activatedEnv, 'prod', 'Should activate forced environment (prod)');
    });

    test('activate selects the only available environment without prompting', async function () {
        this.timeout(5000);
        let activatedEnv: string | undefined;
        let quickPickCalled = false;

        // Stub showQuickPick to detect if called
        const originalShowQuickPick = vscode.window.showQuickPick;
        (vscode.window as any).showQuickPick = async (items: any) => {
            quickPickCalled = true;
            return items[0]; // Mimic selection if called (fail safe, but assertion checks call count)
        };

        // Stub showInformationMessage to avoid blocking
        const originalShowInfo = vscode.window.showInformationMessage;
        (vscode.window as any).showInformationMessage = async (msg: string) => {
            return undefined; // Simulate no action/dismiss
        };

        // Stub withProgress to execute callback immediately
        const originalWithProgress = vscode.window.withProgress;
        (vscode.window as any).withProgress = async (options: any, task: any) => {
            return await task();
        };

        // Stub getConfiguration
        const originalGetConfig = vscode.workspace.getConfiguration;
        (vscode.workspace as any).getConfiguration = (section: string) => {
            if (section === brand.prefix) {
                return {
                    get: (key: string, def?: any) => {
                        if (key === 'showDefaultEnvironment') { return false; }
                        if (key === 'ignoredEnvironments') { return []; }
                        return def;
                    }
                } as any;
            }
            return originalGetConfig(section);
        };

        // Override mockFs.existsSync to return false for offline env directory
        const originalExistsSync = mockFs.existsSync;
        mockFs.existsSync = (path: string) => {
            // Return false for offline env to prevent it being added to envs list
            if (path.includes('.pixi/envs/env')) { return false; }
            return originalExistsSync(path);
        };

        const mockExec = async (cmd: string) => {
            if (cmd.includes('info --json')) {
                return {
                    stdout: JSON.stringify({
                        environments_info: [{ name: 'only_env' }]
                    }),
                    stderr: ''
                };
            }
            if (cmd.includes('shell-hook')) {
                const match = cmd.match(/-e "([^"]+)"/);
                activatedEnv = match ? match[1] : 'default';
                return { stdout: '{}', stderr: '' };
            }
            return { stdout: '', stderr: '' };
        };

        const mockPixi = new MockPixiManager();
        mockPixi.getPixiPath = () => '/mock/pixi';
        mockPixi.isPixiInstalled = async () => true;

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, update: () => Promise.resolve() },
            subscriptions: []
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override async runInstallInTerminal() { return Promise.resolve(); }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined);
        (envMgr as any)._exec = mockExec;

        // Activate NOT silent, so it WOULD prompt if multiple envs existed
        await envMgr.activate(false);

        // Restore
        vscode.window.showQuickPick = originalShowQuickPick;
        vscode.window.showInformationMessage = originalShowInfo;
        vscode.window.withProgress = originalWithProgress;
        vscode.workspace.getConfiguration = originalGetConfig;
        mockFs.existsSync = originalExistsSync;

        assert.strictEqual(quickPickCalled, false, 'Should NOT call showQuickPick for single environment');
        assert.strictEqual(activatedEnv, 'only_env', 'Should activate the only available environment');
    });

    test('activate stops if pixi is outdated and user cancels', async () => {
        let promptShown = false;
        let updateCalled = false;
        let installCalled = false;

        const originalShowWarning = vscode.window.showWarningMessage;
        (vscode.window as any).showWarningMessage = async (msg: string, ...items: string[]) => {
            promptShown = true;
            return 'Cancel Activation';
        };

        const mockExec = async (cmd: string) => {
            if (cmd.includes('lock --check')) {
                return { stdout: 'Maximum supported version: 6 (pixi v0.67.2)', stderr: '' };
            }
            return { stdout: '{}', stderr: '' };
        };

        const originalReadFileSync = dynamicMockFsReadFileSync;
        const originalPromises = dynamicMockFsPromises;

        dynamicMockFsReadFileSync = (path: string) => {
            if (path.endsWith('pixi.lock')) {
                return 'version: 7';
            }
            return '';
        };
        dynamicMockFsPromises = {
            mkdtemp: async () => '/mock/tmpdir',
            writeFile: async () => {},
            rm: async () => {}
        };

        const mockPixi = new MockPixiManager();
        mockPixi.updatePixi = async () => { updateCalled = true; return true; };

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, update: () => Promise.resolve() },
            subscriptions: []
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override async runInstallInTerminal() { installCalled = true; return Promise.resolve(); }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined);
        (envMgr as any)._exec = mockExec;

        await envMgr.activate(false, 'default');

        // Restore
        vscode.window.showWarningMessage = originalShowWarning;
        dynamicMockFsReadFileSync = originalReadFileSync;
        dynamicMockFsPromises = originalPromises;

        assert.strictEqual(promptShown, true, 'Should warn about outdated pixi');
        assert.strictEqual(updateCalled, false, 'Should not update pixi if canceled');
        assert.strictEqual(installCalled, false, 'Should halt activation');
    });

    test('activate updates pixi and proceeds if pixi is outdated and user accepts', async () => {
        let promptShown = false;
        let updateCalled = false;
        let installCalled = false;

        const originalShowWarning = vscode.window.showWarningMessage;
        (vscode.window as any).showWarningMessage = async (msg: string, ...items: string[]) => {
            promptShown = true;
            return 'Update Pixi';
        };

        const mockExec = async (cmd: string) => {
            if (cmd.includes('lock --check')) {
                return { stdout: 'Maximum supported version: 6 (pixi v0.67.2)', stderr: '' };
            }
            if (cmd.includes('info --json')) {
                return { stdout: JSON.stringify({ environments_info: [{ name: 'default' }] }), stderr: '' };
            }
            return { stdout: '{}', stderr: '' };
        };

        const originalReadFileSync = dynamicMockFsReadFileSync;
        const originalPromises = dynamicMockFsPromises;

        dynamicMockFsReadFileSync = (path: string) => {
            if (path.endsWith('pixi.lock')) {
                return 'version: 7';
            }
            return '';
        };
        dynamicMockFsPromises = {
            mkdtemp: async () => '/mock/tmpdir',
            writeFile: async () => {},
            rm: async () => {}
        };

        const mockPixi = new MockPixiManager();
        mockPixi.updatePixi = async () => { updateCalled = true; return true; };

        const mockContext: any = {
            environmentVariableCollection: { replace: () => { }, clear: () => { } },
            workspaceState: { get: () => undefined, update: () => Promise.resolve() },
            subscriptions: []
        };

        class TestEnvMgr extends MockedEnvironmentManager {
            public override getWorkspaceFolderURI() { return vscode.Uri.file('/mock/ws'); }
            public override async runInstallInTerminal() { installCalled = true; return Promise.resolve(); }
        }

        const envMgr = new TestEnvMgr(mockPixi, mockContext, undefined);
        (envMgr as any)._exec = mockExec;

        await envMgr.activate(false, 'default');

        // Restore
        vscode.window.showWarningMessage = originalShowWarning;
        dynamicMockFsReadFileSync = originalReadFileSync;
        dynamicMockFsPromises = originalPromises;

        assert.strictEqual(promptShown, true, 'Should warn about outdated pixi');
        assert.strictEqual(updateCalled, true, 'Should update pixi');
        assert.strictEqual(installCalled, true, 'Should proceed with activation');
    });

    // On Windows machines with an AMD Radeon driver, the HIP runtime loaded by Pixi (>= 0.82.0) for
    // `__amdgpu` detection prints this line on stdout before the JSON (ROCm/TheRock#1118).
    const HIP_LINE = 'HIP Library Path: C:\\Windows\\System32\\amdhip64_7.dll';

    function makeSavedEnvContext(savedEnv: string, envVars: Map<string, string>): any {
        return {
            environmentVariableCollection: {
                replace: (key: string, value: string) => { envVars.set(key, value); },
                clear: () => { },
                persistent: true
            },
            workspaceState: {
                get: (key: string) => (key === 'pixiSelectedEnvironment' ? savedEnv : undefined),
                update: () => Promise.resolve()
            },
            subscriptions: []
        };
    }

    class AmdTestEnvironmentManager extends MockedEnvironmentManager {
        public override getWorkspaceFolderURI(): vscode.Uri {
            return vscode.Uri.file('/mock/workspace');
        }
    }

    test('autoActivate activates the saved environment when Pixi prints the AMD HIP line before its JSON', async () => {
        const envVars = new Map<string, string>();
        const shellHookCommands: string[] = [];

        const mockExec = async (cmd: string) => {
            if (cmd.includes('info --json')) {
                return {
                    stdout: `${HIP_LINE}\r\n${JSON.stringify({ environments_info: [{ name: 'default' }, { name: 'my-env' }] })}\r\n`,
                    stderr: ''
                };
            }
            if (cmd.includes('shell-hook')) {
                shellHookCommands.push(cmd);
                return {
                    stdout: `${HIP_LINE}\r\n${JSON.stringify({
                        environment_variables: { CONDA_PREFIX: '/mock/workspace/.pixi/envs/my-env', PATH: '/x' }
                    })}\r\n`,
                    stderr: ''
                };
            }
            return { stdout: '', stderr: '' };
        };

        const envManager = new AmdTestEnvironmentManager(
            new MockPixiManager(), makeSavedEnvContext('my-env', envVars), undefined, mockExec);
        await envManager.autoActivate();

        assert.strictEqual(shellHookCommands.length, 1, 'shell-hook should run once');
        assert.ok(shellHookCommands[0].includes('-e "my-env"'), `should activate my-env, ran: ${shellHookCommands[0]}`);
        assert.strictEqual(envVars.get('CONDA_PREFIX'), '/mock/workspace/.pixi/envs/my-env');
    });

    test('activate keeps the saved environment when the environment list cannot be read', async () => {
        const envVars = new Map<string, string>();
        const shellHookCommands: string[] = [];

        const mockExec = async (cmd: string) => {
            if (cmd.includes('info --json')) {
                return { stdout: 'unexpected output, no JSON', stderr: '' };
            }
            if (cmd.includes('shell-hook')) {
                shellHookCommands.push(cmd);
                return {
                    stdout: JSON.stringify({ environment_variables: { CONDA_PREFIX: '/mock/workspace/.pixi/envs/my-env' } }),
                    stderr: ''
                };
            }
            return { stdout: '', stderr: '' };
        };

        const envManager = new AmdTestEnvironmentManager(
            new MockPixiManager(), makeSavedEnvContext('my-env', envVars), undefined, mockExec);
        await envManager.activate(true);

        assert.strictEqual(shellHookCommands.length, 1, 'shell-hook should run once');
        assert.ok(shellHookCommands[0].includes('-e "my-env"'), `should not fall back to default, ran: ${shellHookCommands[0]}`);
        assert.strictEqual(envVars.get('CONDA_PREFIX'), '/mock/workspace/.pixi/envs/my-env');
    });
});
