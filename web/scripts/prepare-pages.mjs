import { existsSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';

// Pages mounts the artifact at /<repository>/; vinext writes this prefix to disk.
// Move only the generated chunk directory, keeping public runtime files at root.
const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
if (base) {
  if (!/^\/[a-zA-Z0-9_-]+$/.test(base)) throw new Error('Expected one repository path segment');
  const root = resolve('dist/client');
  const nested = join(root, base.slice(1), '_next');
  if (existsSync(nested)) renameSync(nested, join(root, '_next'));
}
