import { existsSync } from 'node:fs'

const required = [
  '../node_modules/vite/bin/vite.js',
  '../node_modules/art-supabase-pro/tsconfig.consumer.json'
]

if (required.some((path) => !existsSync(new URL(path, import.meta.url)))) {
  console.error(
    '钓友集 Web 依赖未装完整。请在项目根目录运行 pnpm install --frozen-lockfile，再运行 npm run dev。'
  )
  process.exitCode = 1
}
