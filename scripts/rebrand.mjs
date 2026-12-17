#!/usr/bin/env node
// Rebrands this extension by rewriting package.json from a brand overlay file.
//
//   node scripts/rebrand.mjs <overlay.json> [package.json]
//
// The code reads every id and product name from the "brand" field of package.json (src/brand.ts),
// so a rebranded build needs no source change: this script renames the contribution ids
// (commands, settings, menus, when-clauses, task type) from the current brand prefix to the
// overlay's, then applies the overlay's fields. Overlay format:
//
// {
//   "brand": { "prefix": "acme", "label": "ACME", "outputChannel": "ACME SDK" },
//   "package": { "name": "...", "displayName": "...", "publisher": "...", ... },  // top-level fields
//   "configurationTitle": "ACME SDK",
//   "commandCategory": "ACME",
//   "commands": { "createEnvironment": { "title": "Create ACME Environment" } }   // by name, without prefix
// }
import { readFileSync, writeFileSync } from 'node:fs';

const [overlayPath, pkgPath = 'package.json'] = process.argv.slice(2);
if (!overlayPath) {
    console.error('usage: node scripts/rebrand.mjs <overlay.json> [package.json]');
    process.exit(2);
}

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const overlay = JSON.parse(readFileSync(overlayPath, 'utf8'));
const from = pkg.brand?.prefix;
const to = overlay.brand?.prefix;
if (!from || !to) {
    console.error('package.json and the overlay both need brand.prefix');
    process.exit(2);
}

const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const renameId = id => (id.startsWith(`${from}.`) ? `${to}.${id.slice(from.length + 1)}` : id);
// In when-clauses, rename "<from>.key" and "config.<from>.key" tokens only.
const renameWhen = when => when.replace(new RegExp(`(^|[^\\w.-])(config\\.)?${escaped}\\.`, 'g'), `$1$2${to}.`);

const c = pkg.contributes;
for (const cmd of c.commands ?? []) {
    cmd.command = renameId(cmd.command);
    if (cmd.enablement) { cmd.enablement = renameWhen(cmd.enablement); }
}
if (c.configuration?.properties) {
    c.configuration.properties = Object.fromEntries(
        Object.entries(c.configuration.properties).map(([key, value]) => [renameId(key), value]));
}
for (const items of Object.values(c.menus ?? {})) {
    for (const item of items) {
        if (item.command) { item.command = renameId(item.command); }
        if (item.when) { item.when = renameWhen(item.when); }
    }
}
for (const task of c.taskDefinitions ?? []) {
    if (task.type === from) { task.type = to; }
}

pkg.brand = { ...pkg.brand, ...overlay.brand };
Object.assign(pkg, overlay.package ?? {});
if (overlay.configurationTitle && c.configuration) { c.configuration.title = overlay.configurationTitle; }
for (const cmd of c.commands ?? []) {
    if (overlay.commandCategory) { cmd.category = overlay.commandCategory; }
    Object.assign(cmd, overlay.commands?.[cmd.command.slice(to.length + 1)] ?? {});
}

writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log(`Rebranded ${pkgPath}: ${from} -> ${to}`);
