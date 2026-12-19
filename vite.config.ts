import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import { brandLoaderSvg } from './node_modules/art-supabase-pro/src/assets/svg/loading.ts'
const applicationRoot = fileURLToPath(new URL('.', import.meta.url))
const platformRoot = realpathSync(path.join(applicationRoot, 'node_modules/art-supabase-pro'))
const tool = (file: string) => pathToFileURL(path.join(platformRoot, 'scripts', file)).href
if (process.argv.includes('--typecheck')) {
  const { typecheckModule } = await import(tool('module-typecheck.mjs'))
  process.exitCode = typecheckModule({ applicationRoot, platformRoot })
}
export default defineConfig(async ({ mode, command }) => {
  const { createModuleViteConfig } = await import(tool('module-vite-config.mjs'))
  const env = loadEnv(mode, applicationRoot, 'VITE_')
  if (
    env.VITE_SUPABASE_URL !== 'https://jupuypvmgjpnpntfetqv.supabase.co' ||
    !env.VITE_SUPABASE_KEY?.startsWith('sb_publishable_')
  )
    throw new Error('请配置 Fishing 项目的地址和可公开密钥')
  // The mobile H5 proxy owns the origin checks, request limits and server-only AMap code.
  const mobileRoot = loadEnv(mode, applicationRoot, 'FISHING_MOBILE_ROOT').FISHING_MOBILE_ROOT
  const localMap = command === 'serve' && !!mobileRoot && !env.VITE_AMAP_SERVICE_HOST
  const config = await createModuleViteConfig({
    appCode: 'fishing',
    applicationRoot,
    platformRoot,
    mode,
    defaultPort: 3026,
    inheritPlatformEnv: false,
    // Pro delegates account and permissions to the host. Fishing owns its own Auth client.
    authSessionMode: 'server'
  })
  return {
    ...config,
    define: {
      ...config.define,
      'import.meta.env.FISHING_LOCAL_MAP': JSON.stringify(Boolean(mobileRoot))
    },
    plugins: [
      localMap &&
        (
          await import(pathToFileURL(path.join(mobileRoot, 'scripts/amap-proxy.ts')).href)
        ).amapProxy(
          env.VITE_AMAP_KEY || '',
          loadEnv(mode, mobileRoot, 'AMAP_SECURITY_JS_CODE').AMAP_SECURITY_JS_CODE || ''
        ),
      ...config.plugins,
      {
        name: 'pro-startup',
        transformIndexHtml: {
          order: 'post',
          handler(html: string) {
            const shell = html.replace('<!-- pro-loader -->', brandLoaderSvg)
            // Paint the inline loader before waiting for the app styles, in their original order.
            const styles = /<link rel="stylesheet"[^>]*>/g
            const links = shell.match(styles)
            if (!links) return shell
            return shell
              .replace(styles, '')
              .replace('<div id="app">', () => links.join('\n') + '\n    <div id="app">')
          }
        }
      }
    ],
    resolve: {
      ...config.resolve,
      alias: [
        {
          find: /^@\/router(?:\/index)?$/,
          replacement: path.join(applicationRoot, 'src/router/index.ts')
        },
        {
          find: /^@\/api\/data-center$/,
          replacement: path.join(applicationRoot, 'src/api/pro-dictionary-source.ts')
        },
        ...Object.entries(config.resolve.alias as Record<string, string>).map(
          ([find, replacement]) => ({ find, replacement })
        )
      ]
    },
    optimizeDeps: {
      ...config.optimizeDeps,
      exclude: [...config.optimizeDeps.exclude, 'art-supabase-pro']
    },
    build: { ...config.build, outDir: env.VITE_OUT_DIR || 'dist' }
  }
})
