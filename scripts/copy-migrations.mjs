import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 构建产物不含 `.sql`（tsc 只复制 JS）。迁移文件是运行期输入，
 * 必须与编译后的 `db/migrate.js` 相邻，否则容器启动时找不到迁移。
 */

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, 'src/server/db/migrations');
const target = join(root, 'dist/server/db/migrations');

mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });

console.log(`copied migrations: ${source} -> ${target}`);
