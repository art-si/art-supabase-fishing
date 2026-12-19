import type { Component } from 'vue'

export const views = import.meta.glob<{ default: Component }>([
  '/src/views/**/index.vue',
  '!/src/views/auth/**',
  '!/src/views/**/modules/**',
  '!/src/views/**/components/**'
])

export function hasPublishedView(component: string) {
  const entry = component.replace(/^\/fishing\//, '/src/views/')
  return Object.hasOwn(views, entry + '/index.vue') || Object.hasOwn(views, entry + '.vue')
}
