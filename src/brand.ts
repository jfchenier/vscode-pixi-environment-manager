import * as path from 'path';

/**
 * The extension's identity, read from the "brand" field of package.json.
 *
 * Every identifier the code shares with package.json (commands, settings section, context keys,
 * task type) and every product name shown to the user comes from here. A rebranded build of this
 * extension changes package.json only: its "brand" field and the matching contribution ids.
 */
export interface Brand {
    /** Prefix of command ids, settings, context keys and the task type, e.g. "pixi". */
    prefix: string;
    /** Product name in messages, e.g. "Pixi" in "Pixi environment 'default' activated." */
    label: string;
    /** Name of the output channel. */
    outputChannel: string;
}

const DEFAULT_BRAND: Brand = { prefix: 'pixi', label: 'Pixi', outputChannel: 'Pixi' };

function loadBrand(): Brand {
    // Compiled to out/brand.js, next to which ../package.json is the extension's manifest.
    const pkg = require(path.join(__dirname, '..', 'package.json'));
    return { ...DEFAULT_BRAND, ...(pkg.brand ?? {}) };
}

export const brand: Brand = loadBrand();

/** A command id, settings key or context key: `brandId('activate')` is "pixi.activate". */
export function brandId(name: string): string {
    return `${brand.prefix}.${name}`;
}
