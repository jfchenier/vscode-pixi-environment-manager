import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { brand, brandId, brandStateKey } from '../../brand';

// Keeps package.json and the code in step, so that a rebranded build (a different "brand" field and
// contribution ids in package.json) cannot ship with ids that the code or the manifest no longer match.

const root = path.resolve(__dirname, '..', '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const contributes = pkg.contributes;

function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { return e.name === 'test' ? [] : sourceFiles(p); }
        return e.name.endsWith('.ts') ? [p] : [];
    });
}

/** Names passed to brandId('...') anywhere in src/, outside the tests. */
function brandIdNamesInSource(): Set<string> {
    const names = new Set<string>();
    for (const file of sourceFiles(path.join(root, 'src'))) {
        for (const m of fs.readFileSync(file, 'utf8').matchAll(/brandId\('(\w+)'\)/g)) {
            names.add(m[1]);
        }
    }
    return names;
}

/** Context keys and setting keys referenced by when-clauses. */
function whenClauseKeys(): string[] {
    const keys: string[] = [];
    JSON.stringify(contributes, (k, v) => {
        if ((k === 'when' || k === 'enablement') && typeof v === 'string') {
            keys.push(...(v.match(/[\w-]+(\.[\w-]+)+/g) ?? []));
        }
        return v;
    });
    return keys;
}

suite('Brand Test Suite', () => {

    test('brand is read from package.json', () => {
        assert.deepStrictEqual(brand, pkg.brand);
        assert.strictEqual(brandId('activate'), `${pkg.brand.prefix}.activate`);
    });

    test('state keys use statePrefix when set, the brand prefix otherwise', () => {
        assert.strictEqual(brandStateKey('cachedEnv'), `${pkg.brand.statePrefix ?? pkg.brand.prefix}.cachedEnv`);
    });

    test('every contributed command, setting and task type uses the brand prefix', () => {
        const prefix = `${brand.prefix}.`;
        for (const c of contributes.commands) {
            assert.ok(c.command.startsWith(prefix), `command ${c.command}`);
        }
        for (const key of Object.keys(contributes.configuration.properties)) {
            assert.ok(key.startsWith(prefix), `setting ${key}`);
        }
        for (const t of contributes.taskDefinitions) {
            assert.strictEqual(t.type, brand.prefix, 'task definition type');
        }
        for (const menu of Object.values<any[]>(contributes.menus)) {
            for (const item of menu) {
                assert.ok(item.command.startsWith(prefix), `menu command ${item.command}`);
            }
        }
    });

    test('every when-clause key is a brand key the code sets, or a brand setting', () => {
        const codeNames = brandIdNamesInSource();
        const settings = new Set(Object.keys(contributes.configuration.properties));
        for (const key of whenClauseKeys()) {
            if (key.startsWith('config.')) {
                assert.ok(settings.has(key.slice('config.'.length)), `when-clause setting ${key}`);
            } else {
                assert.ok(key.startsWith(`${brand.prefix}.`), `when-clause key ${key}`);
                assert.ok(codeNames.has(key.slice(brand.prefix.length + 1)), `when-clause key ${key} is never set by the code`);
            }
        }
    });

    test('every command the code registers is contributed', () => {
        const contributed = new Set(contributes.commands.map((c: any) => c.command));
        const registered = new Set<string>();
        for (const file of sourceFiles(path.join(root, 'src'))) {
            for (const m of fs.readFileSync(file, 'utf8').matchAll(/registerCommand\(brandId\('(\w+)'\)/g)) {
                registered.add(brandId(m[1]));
            }
        }
        assert.ok(registered.size > 0, 'no registered commands found');
        for (const id of registered) {
            assert.ok(contributed.has(id), `registered command ${id} is not in package.json`);
        }
    });

    test('src/ has no hard-coded brand ids', () => {
        // Ids must go through brandId() or brand.prefix. File names such as pixi.toml are fine.
        // The upstream prefix is checked too: a rebranded build must not keep upstream ids.
        const prefixes = [...new Set([brand.prefix, 'pixi'])].map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const hardCoded = new RegExp(`['"\`](?:${prefixes.join('|')})\\.(?!toml\\b|lock\\b|exe\\b)[a-zA-Z]+|getConfiguration\\(\\s*['"\`]`);
        for (const file of sourceFiles(path.join(root, 'src'))) {
            if (path.basename(file) === 'brand.ts') { continue; }
            fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
                if (line.trim().startsWith('//')) { return; }
                assert.ok(!hardCoded.test(line), `${path.relative(root, file)}:${i + 1}: ${line.trim()}`);
            });
        }
    });
});
