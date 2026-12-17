/**
 * Parses the JSON printed by a `pixi ... --json` command.
 *
 * Pixi's stdout is not always pure JSON: libraries loaded inside the Pixi process can print to it.
 * On Windows, the AMD HIP runtime (`amdhip64_7.dll`), loaded by Pixi's `__amdgpu` virtual package
 * detection since Pixi 0.82.0, prints `HIP Library Path: ...` before the JSON (ROCm/TheRock#1118).
 *
 * The JSON is taken from the first line that starts with `{` or `[` and parses to the end of the
 * output. The lines skipped before it are returned as `prefix`, so callers can log them.
 */
export function parsePixiJson<T = any>(stdout: string): { value: T; prefix: string } {
    try {
        return { value: JSON.parse(stdout) as T, prefix: '' };
    } catch (firstError) {
        const lines = stdout.split(/\r?\n/);
        for (let i = 1; i < lines.length; i++) {
            const start = lines[i].trimStart();
            if (!start.startsWith('{') && !start.startsWith('[')) { continue; }
            try {
                const value = JSON.parse(lines.slice(i).join('\n')) as T;
                return { value, prefix: lines.slice(0, i).join('\n').trim() };
            } catch {
                // Not the start of the JSON document; keep looking.
            }
        }
        throw firstError;
    }
}
