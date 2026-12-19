import { ElTag } from 'element-plus'
export function tags(names: string[], inline = false) {
  return names.length ? (
    <div
      class={inline ? 'contents' : 'flex flex-wrap items-center gap-1'}
      title={names.join(' · ')}
    >
      {names.slice(0, 3).map((name) => (
        <ElTag size="small" type={name === '推荐' ? 'warning' : 'info'} key={name}>
          <span class="inline-block max-w-36 truncate align-middle">{name}</span>
        </ElTag>
      ))}
      {names.length > 3 && <span class="text-xs text-g-700">+{names.length - 3}</span>}
    </div>
  ) : inline ? null : (
    '—'
  )
}
