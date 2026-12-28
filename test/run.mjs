// npm test                      thử mã nguồn
// npm test -- "đường/dẫn.exe"   thử bản đã đóng gói
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dir = import.meta.dirname, exe = process.argv[2];
if (exe && !fs.existsSync(exe)) { console.error('Không thấy file ' + exe); process.exit(1); }
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.mjs')).map(f => path.join(dir, f));
const r = spawnSync(process.execPath, ['--test', '--test-timeout=180000', ...files], { stdio: 'inherit', env: { ...process.env, HUB_EXE: exe ? path.resolve(exe) : '' } });
process.exit(r.status ?? 1);
