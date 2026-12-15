// drizzle-kit exits 0 even when it fails, so this exits 1 when its output shows an error.
import { spawnSync } from 'node:child_process';

const { status, stdout, stderr } = spawnSync(
  'drizzle-kit',
  ['generate', ...process.argv.slice(2)],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
);
const output = `${stdout}${stderr}`;
console.log(
  output
    .split('\n')
    .filter((line) => !/^\s+at /.test(line))
    .join('\n')
    .trim()
);
if (/Interactive prompts require a TTY/.test(output)) {
  console.log(
    'This change looks like a rename. Do it in three steps instead: see "Database" in AGENTS.md.'
  );
  process.exit(1);
}
if (status !== 0 || /Error/.test(output)) process.exit(1);
