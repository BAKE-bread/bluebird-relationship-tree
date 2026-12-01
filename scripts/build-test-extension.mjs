import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const result = spawnSync(process.execPath, [resolve('node_modules/wxt/bin/wxt.mjs'), 'build', '-b', 'chrome', '--mv3'], {
  env: { ...process.env, X_TREE_TEST_HOST: '1', X_TREE_EXTENSION_OUT: '.test-extension' },
  stdio: 'inherit',
})

if (result.error) throw result.error
process.exitCode = result.status ?? 1
