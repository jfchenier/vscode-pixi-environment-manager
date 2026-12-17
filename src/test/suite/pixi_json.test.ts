import * as assert from 'assert';
import { parsePixiJson } from '../../pixiJson';

const HIP_LINE = 'HIP Library Path: C:\\Windows\\System32\\amdhip64_7.dll';

suite('parsePixiJson Test Suite', () => {

    test('parses pure JSON with no prefix', () => {
        const { value, prefix } = parsePixiJson('{"a":1}\n');
        assert.deepStrictEqual(value, { a: 1 });
        assert.strictEqual(prefix, '');
    });

    test('skips the AMD HIP line before an object (CRLF)', () => {
        const { value, prefix } = parsePixiJson(`${HIP_LINE}\r\n{"environment_variables":{"X":"1"}}\r\n`);
        assert.deepStrictEqual(value, { environment_variables: { X: '1' } });
        assert.strictEqual(prefix, HIP_LINE);
    });

    test('skips several lines before pretty-printed JSON', () => {
        const stdout = `warning one\n${HIP_LINE}\n{\n  "environments_info": [\n    { "name": "spark-sdk" }\n  ]\n}\n`;
        const { value, prefix } = parsePixiJson(stdout);
        assert.deepStrictEqual(value, { environments_info: [{ name: 'spark-sdk' }] });
        assert.strictEqual(prefix, `warning one\n${HIP_LINE}`);
    });

    test('skips a prefix before an array', () => {
        const { value } = parsePixiJson(`${HIP_LINE}\n[{"environment":"default","tasks":[]}]`);
        assert.deepStrictEqual(value, [{ environment: 'default', tasks: [] }]);
    });

    test('skips a prefix line that itself starts with a brace', () => {
        const { value, prefix } = parsePixiJson('{not json}\n{"a":1}');
        assert.deepStrictEqual(value, { a: 1 });
        assert.strictEqual(prefix, '{not json}');
    });

    test('throws when there is no JSON', () => {
        assert.throws(() => parsePixiJson(HIP_LINE), SyntaxError);
    });
});
