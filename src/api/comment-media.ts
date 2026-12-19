import { fishing, isObject, str } from './client'

// The mobile Storage policy intentionally hides closed conversations. The
// console can request short-lived links by attached media ID only.
export async function commentLinks(input: string[]) {
  const ids = [...new Set(input.filter(Boolean))]
  const urls = new Map<string, string>()
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100)
    try {
      const { data, error } = await fishing.functions.invoke('admin-comment-media', {
        body: { ids: batch },
        signal: AbortSignal.timeout(10000)
      })
      if (error || !isObject(data) || !Array.isArray(data.files)) continue
      for (const file of data.files) {
        if (isObject(file) && batch.includes(str(file.id)) && str(file.url))
          urls.set(str(file.id), str(file.url))
      }
    } catch {
      // Missing links block edits and approval while keeping text readable.
    }
  }
  return urls
}
