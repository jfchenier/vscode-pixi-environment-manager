# Development Guide

This document provides instructions on how to set up the environment, build the extension, and run it locally.

## Prerequisites
- **Node.js**: Version 20 or higher.
- **npm**: Included with Node.js.

## Setup

1.  **Clone the repository**:
    ```bash
    git clone https://github.com/jfchenier/vscode-pixi-environment-manager.git
    cd vscode-pixi-environment-manager
    ```

2.  **Install dependencies**:
    ```bash
    npm install
    ```

## Building

To compile the source code:
```bash
npm run compile
```

To watch for changes (useful during development):
```bash
npm run watch
```

## Running the Extension

1.  Open the project directory in VS Code.
2.  Press **F5** (or go to `Run` -> `Start Debugging`).
3.  This will launch a new VS Code window (Extension Development Host) with the extension loaded.

## Testing

Run the full test suite:
```bash
npm run test
```

Run linter:
```bash
npm run lint
```

## Rebranding

The code takes every identifier it shares with `package.json` (command ids, the settings section, context
keys, the task type) and every product name it shows from the `brand` field of `package.json`, through
`src/brand.ts`. A rebranded build therefore changes `package.json` only, never `src/`.

`scripts/rebrand.mjs` produces that `package.json` from an overlay file: it renames the contribution ids from
the current prefix to the overlay's, then applies the overlay's fields (name, publisher, display name, command
category and titles). See the comment at the top of the script for the overlay format.

```bash
node scripts/rebrand.mjs path/to/brand.json   # rewrites ./package.json
npm test                                      # the Brand Test Suite checks package.json against the code
```

The `brand` field can also set `statePrefix`: the prefix of the keys under which state is stored in the
workspace (for example the cached environment). It defaults to `prefix`. A build that changes its `prefix` can
keep its previous one there, so that state stored by earlier versions is still found after an update.

Do not hard-code ids such as `'pixi.activate'` or `getConfiguration('pixi')` in `src/`: use `brandId('activate')`
and `brand.prefix`. The Brand Test Suite fails on hard-coded ids and on `package.json` entries the code does not
match.
