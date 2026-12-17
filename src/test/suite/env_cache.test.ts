import * as assert from 'assert';
import * as vscode from 'vscode';
import { EnvironmentManager as RealEnvironmentManager } from '../../environment';
import { brandStateKey } from '../../brand';
import { PixiManager } from '../../pixi';
const proxyquire = require('proxyquire').noCallThru();

// Environment cache: the variables of the last activation are applied at the next start before activation runs,
// so that extensions starting in parallel (e.g. CMake Tools looking up cmake) already see them.

let installedEnvs = new Set<string>();
const mockFs = {
    ...require('fs'),
    existsSync: (p: string) => {
        const m = p.replace(/\\/g, '/').match(/\/\.pixi\/envs\/([^/]+)$/);
        return m ? installedEnvs.has(m[1]) : true;
    }
};
const { EnvironmentManager } = proxyquire('../../environment', { 'fs': mockFs, 'vscode': vscode });
const MockedEnvironmentManager = EnvironmentManager as typeof RealEnvironmentManager;

class MockPixiManager extends PixiManager {
    public override async isPixiInstalled(): Promise<boolean> { return true; }
    public override getPixiPath(): string { return '/mock/ws/.pixi/bin/pixi'; }
}

class TestEnvironmentManager extends MockedEnvironmentManager {
    public override getWorkspaceFolderURI(): vscode.Uri { return vscode.Uri.file('/mock/ws'); }
    // A missing environment is installed first, in a terminal task; not needed here.
    public override async runInstallInTerminal(): Promise<void> { }
}

const VAR = 'PIXI_ENV_CACHE_TEST_VAR';
const CACHE_KEY = brandStateKey('cachedEnv');

function makeContext(state: Map<string, any>, applied: Map<string, string>): any {
    return {
        environmentVariableCollection: {
            replace: (k: string, v: string) => { applied.set(k, v); },
            clear: () => { applied.clear(); },
            prepend: () => { },
            persistent: true
        },
        workspaceState: {
            get: (k: string) => state.get(k),
            update: (k: string, v: any) => { state.set(k, v); return Promise.resolve(); }
        },
        subscriptions: []
    };
}

interface ShellHookCall { varInHost: string | undefined; varInChild: string | undefined; }

/** A fake pixi: `info --json` lists the environments, `shell-hook --json` returns `freshValue` for VAR. */
function makeExec(calls: ShellHookCall[], freshValue: string) {
    return async (cmd: string, opts: any) => {
        if (cmd.includes('info --json')) {
            return { stdout: JSON.stringify({ environments_info: [{ name: 'default' }, { name: 'my-env' }] }), stderr: '' };
        }
        if (cmd.includes('shell-hook')) {
            calls.push({ varInHost: process.env[VAR], varInChild: opts?.env ? opts.env[VAR] : process.env[VAR] });
            return { stdout: JSON.stringify({ environment_variables: { [VAR]: freshValue } }), stderr: '' };
        }
        return { stdout: '', stderr: '' };
    };
}

suite('Environment Cache Test Suite', () => {
    setup(() => {
        delete process.env[VAR];
        installedEnvs = new Set(['my-env']);
    });
    teardown(() => {
        delete process.env[VAR];
    });

    test('activation caches the variables it applied', async () => {
        const state = new Map<string, any>([['pixiSelectedEnvironment', 'my-env']]);
        const applied = new Map<string, string>();
        const envManager = new TestEnvironmentManager(new MockPixiManager(), makeContext(state, applied), undefined, makeExec([], 'fresh'));

        await envManager.activate(true);

        const cached = state.get(CACHE_KEY);
        assert.ok(cached, `nothing cached under ${CACHE_KEY}`);
        assert.strictEqual(cached.envName, 'my-env');
        assert.strictEqual(cached.envVars[VAR], 'fresh');
    });

    test('startup applies the cached variables before pixi shell-hook runs, then refreshes them', async () => {
        const state = new Map<string, any>([
            ['pixiSelectedEnvironment', 'my-env'],
            [CACHE_KEY, { envName: 'my-env', envVars: { [VAR]: 'cached' }, timestamp: 1 }]
        ]);
        const applied = new Map<string, string>();
        const calls: ShellHookCall[] = [];
        const envManager = new TestEnvironmentManager(new MockPixiManager(), makeContext(state, applied), undefined, makeExec(calls, 'fresh'));

        await envManager.activate(true);

        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].varInHost, 'cached', 'cached value should be in the extension host while shell-hook runs');
        assert.strictEqual(process.env[VAR], 'fresh', 'value should be refreshed after shell-hook');
        assert.strictEqual(applied.get(VAR), 'fresh');
        assert.strictEqual(state.get(CACHE_KEY).envVars[VAR], 'fresh', 'cache should hold the fresh value');
    });

    test('pixi shell-hook runs from the environment before any activation', async () => {
        const state = new Map<string, any>([
            ['pixiSelectedEnvironment', 'my-env'],
            [CACHE_KEY, { envName: 'my-env', envVars: { [VAR]: 'cached' }, timestamp: 1 }]
        ]);
        const calls: ShellHookCall[] = [];
        const envManager = new TestEnvironmentManager(new MockPixiManager(), makeContext(state, new Map()), undefined, makeExec(calls, 'fresh'));

        await envManager.activate(true);

        assert.strictEqual(calls[0].varInChild, undefined, 'cached variables must not reach pixi (PATH would grow at every start)');
    });

    test('the cache of another environment is not applied', async () => {
        const state = new Map<string, any>([
            ['pixiSelectedEnvironment', 'my-env'],
            [CACHE_KEY, { envName: 'other-env', envVars: { [VAR]: 'other' }, timestamp: 1 }]
        ]);
        const calls: ShellHookCall[] = [];
        const envManager = new TestEnvironmentManager(new MockPixiManager(), makeContext(state, new Map()), undefined, makeExec(calls, 'fresh'));

        await envManager.activate(true);

        assert.strictEqual(calls[0].varInHost, undefined);
        assert.strictEqual(process.env[VAR], 'fresh');
    });

    test('the cache is not applied when the environment is no longer installed', async () => {
        installedEnvs = new Set();
        const state = new Map<string, any>([
            ['pixiSelectedEnvironment', 'my-env'],
            [CACHE_KEY, { envName: 'my-env', envVars: { [VAR]: 'cached' }, timestamp: 1 }]
        ]);
        const calls: ShellHookCall[] = [];
        const envManager = new TestEnvironmentManager(new MockPixiManager(), makeContext(state, new Map()), undefined, makeExec(calls, 'fresh'));

        await envManager.activate(true);

        assert.strictEqual(calls[0].varInHost, undefined);
    });
});
