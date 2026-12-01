import { defineConfig } from 'wxt'

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  outDir: process.env.X_TREE_EXTENSION_OUT || '.output',
  manifest: {
    name: 'X 关系树',
    description: '在本机整理 X 列表、回复、主动回访和时间线记录。',
    permissions: ['storage', 'scripting'],
    optional_host_permissions: ['https://x.com/*'],
    action: { default_title: '打开 X 关系树' },
    icons: { 16: 'icon-16.png', 32: 'icon-32.png', 48: 'icon-48.png', 128: 'icon-128.png' },
  },
  hooks: {
    'build:manifestGenerated': (_context, manifest) => {
      // WXT gives runtime entrypoints required host permissions by default.
      // The released extension instead requests access when the user enables recording.
      if (process.env.X_TREE_TEST_HOST === '1') {
        delete manifest.optional_host_permissions
      } else {
        const required = manifest.host_permissions?.filter((host: string) => host !== 'https://x.com/*')
        if (required?.length) manifest.host_permissions = required
        else delete manifest.host_permissions
      }
    },
  },
})
