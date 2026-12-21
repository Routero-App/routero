/* Declarations that only the classic-script runtime needs (app/public/js), on top of the shared globals of lp.d.ts.

   Used by tsconfig.runtime.json (npm run typecheck:runtime), which checks runtime files with JSDoc. It is excluded from
   tsconfig.json on purpose: the page shell is checked with the real Node types, and these names would be declared twice. */

/** The runtime tests a date with isNaN(fecha): a Date is converted to its time value, which is NaN when the date is not valid. */
declare function isNaN(fecha: Date): boolean;

/* js/receipt.js is also loaded in Node by the tests. It checks these names with typeof before it uses them, so in the browser
   they are simply not there. */
declare var module: { exports: any } | undefined;
declare var require: ((id: string) => any) | undefined;
declare var __dirname: string;
/* The two Node modules that block requires, with only what it calls. */
declare module "fs" {
  export function readFileSync(ruta: string, codificacion: string): string;
}
declare module "path" {
  export function join(...partes: string[]): string;
}
