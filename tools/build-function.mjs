// Copies the screening rules into the server function so both always match.
// Run from the project folder: node tools/build-function.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const rules = readFileSync(new URL('../docs/rankverify.js', import.meta.url), 'utf8')
  .replace(/^\/\/.*\n/gm, '')
  .replace(/^export /gm, '');
const template = readFileSync(new URL('./function-template.ts', import.meta.url), 'utf8');
if (!template.includes('// @@RANKVERIFY@@')) throw new Error('marker missing');
const out = template.replace('// @@RANKVERIFY@@', () => rules.trim());
mkdirSync(new URL('../supabase/functions/api/', import.meta.url), { recursive: true });
writeFileSync(new URL('../supabase/functions/api/index.ts', import.meta.url), out);
console.log('Wrote supabase/functions/api/index.ts');
