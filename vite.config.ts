import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { defineConfig, loadEnv, normalizePath, type Plugin } from 'vite'
const fishingUrl = 'https://jupuypvmgjpnpntfetqv.supabase.co'
const fishingPublishableKey = 'sb_publishable_ft6IPlNf39dW9HTTIyuScA_jAtOyaHn'
const applicationRoot = fileURLToPath(new URL('.', import.meta.url))
const platformRoot = realpathSync(path.join(applicationRoot, 'node_modules/art-supabase-pro'))
// pnpm changes the real path of Pro on upgrades. Vite needs to resolve its
// aliases again even if the previous package still exists in the pnpm store.
const watchPlatformVersion: Plugin = {
  name: 'fishing:watch-platform-version',
  apply: 'serve',
  configResolved(config) {
    config.configFileDependencies.push(normalizePath(path.join(applicationRoot, 'pnpm-lock.yaml')))
  }
}
const tool = (file: string) => pathToFileURL(path.join(platformRoot, 'scripts', file)).href
if (process.argv.includes('--typecheck')) {
  const { typecheckModule } = await import(tool('module-typecheck.mjs'))
  process.exitCode = typecheckModule({ applicationRoot, platformRoot })
}
export default defineConfig(async ({ mode, command }) => {
  const { createSessionViteConfig } = await import(tool('module-vite-config.mjs'))
  const env = loadEnv(mode, applicationRoot, ['VITE_', 'FISHING_MOBILE_ROOT'])
  const key = env.VITE_SUPABASE_KEY || fishingPublishableKey
  if (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_URL !== fishingUrl)
    throw new Error('VITE_SUPABASE_URL 仅允许使用 Fishing 项目地址')
  if (!/^sb_publishable_[\w-]+$/.test(key))
    throw new Error('VITE_SUPABASE_KEY 仅允许使用 Fishing 项目的可公开密钥')
  // The mobile H5 proxy owns the origin checks, request limits and server-only AMap code.
  const mobileRoot = env.FISHING_MOBILE_ROOT
  const proxyFile = mobileRoot && path.join(mobileRoot, 'scripts/amap-proxy.ts')
  const localMap =
    command === 'serve' && !env.VITE_AMAP_SERVICE_HOST && !!proxyFile && existsSync(proxyFile)
  const config = await createSessionViteConfig({
    appCode: 'fishing',
    applicationRoot,
    platformRoot,
    mode,
    defaultPort: 3026,
    appName: '钓友集'
  })
  return {
    ...config,
    define: {
      ...config.define,
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(fishingUrl),
      'import.meta.env.VITE_SUPABASE_KEY': JSON.stringify(key),
      'import.meta.env.FISHING_LOCAL_MAP': JSON.stringify(localMap)
    },
    plugins: [
      watchPlatformVersion,
      localMap &&
        (await import(pathToFileURL(proxyFile).href)).amapProxy(
          env.VITE_AMAP_KEY || '',
          loadEnv(mode, mobileRoot, 'AMAP_SECURITY_JS_CODE').AMAP_SECURITY_JS_CODE || ''
        ),
      ...config.plugins
    ]
  }
})
