/**
 * This package's version, as a constant: no package.json read at run time, so the server
 * also starts in runtimes without node:module. scripts/check-versions.mjs fails when it
 * differs from package.json; change both together.
 */
export const VERSION = "1.3.0";
