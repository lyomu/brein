// Starts `next dev` in preview mode: the app shell with sample data and no backend, for design
// reviews. Works the same on Windows, macOS and Linux.
import { spawn } from 'node:child_process';

const child = spawn('next', ['dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, NEXT_PUBLIC_PREVIEW: '1' },
});
child.on('exit', (code) => process.exit(code ?? 0));
