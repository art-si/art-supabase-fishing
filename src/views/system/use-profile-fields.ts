import type { FormItem } from '@/components/core/forms/art-form/index.vue'
import type { Profile } from '@fishing/api/catalog'
import { requiredText } from '@fishing/domain/form-validation'
import { useDictionaryOptions } from '@/hooks/core/useDictionaryOptions'
import { fetchRegionOptions, type RegionOption } from '@/api/region-options'

export type ProfileForm = Omit<Profile, 'method'> & { method: string[] }
export const parseMethods = (text: string) =>
  text
    .split(/[、,，;；\n]/)
    .map((v) => v.trim())
    .filter(Boolean)

export function useProfileFields(original: () => Profile | undefined, draft: () => ProfileForm) {
  const methods = useDictionaryOptions('fishingMethod')
  const regions = shallowRef<RegionOption[]>([])
  const regionError = ref('')
  async function readRegions() {
    regionError.value = ''
    try {
      regions.value = await fetchRegionOptions()
    } catch {
      regionError.value = '行政区划暂时无法加载，已保留原城市。'
    }
  }
  // The mobile profile stores a city name, not a district or a full address.
  const cityTree = computed(() =>
    regions.value.map((province) => {
      const names = province.name.endsWith('市')
        ? [province.name]
        : (province.children || []).flatMap((city) =>
            city.name.endsWith('直辖县级行政区划')
              ? (city.children || []).map((c) => c.name)
              : [city.name]
          )
      return {
        value: province.code,
        label: province.name,
        children: names.map((name) => ({ value: name, label: name }))
      }
    })
  )
  const cities = computed(() => {
    const saved = original()?.city
    if (!saved || cityTree.value.some((p) => p.children.some((c) => c.value === saved)))
      return cityTree.value
    return [{ label: saved, value: saved }, ...cityTree.value]
  })
  function profileFields(disabled: boolean): FormItem[] {
    return [
      {
        key: 'nickname',
        formItemProps: requiredText('请填写昵称'),
        label: '昵称',
        type: 'input',
        props: { placeholder: '请输入钓友昵称', maxlength: 30, showWordLimit: true, disabled }
      },
      {
        key: 'city',
        label: '城市',
        type: 'cascader',
        props: {
          placeholder: '请选择省份和城市',
          options: cities.value,
          props: { emitPath: false },
          filterable: true,
          clearable: true,
          showAllLevels: false,
          disabled: disabled || !cityTree.value.length
        }
      },
      {
        key: 'method',
        label: '常用钓法',
        type: 'select',
        props: {
          placeholder: '选择钓法（最多 6 项）',
          options: methods,
          multiple: true,
          multipleLimit: 6,
          collapseTags: true,
          maxCollapseTags: 3,
          collapseTagsTooltip: true,
          clearable: true,
          filterable: true,
          disabled: disabled || !methods.length
        }
      },
      {
        key: 'bio',
        label: '个人简介',
        type: 'textarea',
        props: {
          placeholder: '请输入个人简介',
          rows: 2,
          maxlength: 200,
          showWordLimit: true,
          wordLimitPosition: 'outside',
          disabled
        }
      }
    ]
  }
  const profile = computed(() => {
    const { nickname, city, method, bio } = draft()
    const old = original()?.method || ''
    const selected = (method || []).join('、')
    return {
      nickname: (nickname || '').trim(),
      city: (city || '').trim(),
      method: selected === parseMethods(old).join('、') ? old : selected,
      bio: (bio || '').trim()
    }
  })
  return { profileFields, profile, readRegions, regionError }
}
