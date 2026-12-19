import { createClient } from '@supabase/supabase-js'

export const fishing = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_KEY,
  {
    auth: {
      storageKey: 'fishing-console-auth',
      storage: window.sessionStorage,
      flowType: 'pkce',
      detectSessionInUrl: false
    }
  }
)

const errors: Record<string, string> = {
  user_banned: '账号已停用，请联系站点管理员。',
  ACCOUNT_DISABLED: '账号已停用或会话已撤销，请重新登录或联系站点管理员。',
  LAST_OPTION: '请至少保留一个启用中的选项。',
  DELETE_BLOCKED: '该账号仍持有存储文件，请先核查文件归属。',
  HANDLE_MISMATCH: '钓友号不匹配，请重新核对。',
  FORBIDDEN: '当前钓友账号没有管理权限，请联系站点管理员。',
  NOT_AUTHENTICATED: '登录已失效，请重新登录。',
  NOT_FOUND: '内容已撤回或不可见，请刷新列表。',
  BLOCKED_IMAGE: '含已确认违规的图片，不能发布。请移除或更换后重新提交。',
  IMAGE_CHECK_UNAVAILABLE: '无法核对图片，请稍后重试，或取消标记后仅处理本条内容。',
  REVIEW_CONFLICT: '内容或权限已经变化，请重新读取后再处理。',
  ZONE_CONFLICT: '提醒已变化，请重新读取。',
  INVALID_TRANSITION: '当前状态不支持这项操作，请刷新后重试。',
  PASSWORD_RESET_UNAVAILABLE: '无法重置密码，请核对账号状态和手机号或邮箱的验证情况。',
  INVALID_RESET_PASSWORD: '密码至少需要 6 位，且不超过 72 字节。',
  PASSWORD_IN_REASON: '处理说明会记入操作记录，请移除其中的新密码。',
  SELF_REVIEW: '不能处理自己的内容或权限。',
  SELF_REPORT_REVIEW: '相关举报须交给其他审核员处理。',
  COMMENTS_DISABLED: '全站评论已关闭，暂时无法执行此操作。',
  ZONE_EXPIRED: '此禁钓提醒已过期，请核实有效期。',
  CONFIGURATION_FORBIDDEN: '只有内置平台管理员可以修改菜单和字典。',
  MENU_FORBIDDEN: '当前账号不能维护菜单。',
  ROLE_CONFLICT: '角色或菜单目录已被更新，请刷新后重新分配。',
  ROLE_FORBIDDEN: '当前账号不能读取或修改角色配置。',
  ROLE_MENU_OUTSIDE_BASE: '自定义角色只能选择审核员已有的菜单。',
  ROLE_NAME_EXISTS: '已有同名角色，请换一个名称。',
  ROLE_MEMBER_UNAVAILABLE: '所选人员已不是可分配的审核员，请刷新后核对。',
  ROLE_MEMBER_CONFLICT: '所选审核员已有其他自定义角色，请先解除原分配。',
  ROLE_IN_USE: '该角色仍有成员，请先移出成员再删除。',
  MENU_NOT_EMPTY: '目录还有下属菜单，请先移走后再删除。',
  MENU_EXISTS: '菜单地址或目录标识已被占用，请换一个。',
  MENU_REFERENCED: '该目录仍有关联记录，不能删除。',
  MENU_CONFLICT: '该菜单已在其他会话修改，请刷新后重新编辑。',
  MENU_PROTECTED: '该入口始终保留，不能隐藏或停用。',
  NO_CHANGES: '内容没有变化。',
  SPOT_LOCATION_PROHIBITED: '此处已被标记为禁钓，请重新选择水域。',
  PHONE_CONFIRMATION_REQUIRED: '请先在移动端完成手机号验证。',
  AVATAR_UNAVAILABLE: '头像已失效，请重新选择一张图片。',
  POST_LOCATION_REQUIRED: '请选择出钓位置。',
  COMPOSITION_EMPTY: '请填写正文或上传附件。',
  EDIT_CONFLICT: '内容已在其他设备修改，请关闭并重新打开。',
  EDIT_REQUEST_REUSED: '提交内容已变更，请核对列表后重新发起。',
  INVALID_INPUT: '请核对输入内容，再试一次。',
  RATE_LIMIT: '操作过于频繁，请稍后再试。',
  invalid_credentials: '账号或密码不正确，请重新输入。',
  email_not_confirmed: '请先在邮箱完成验证。',
  email_exists: '该邮箱已关联其他账号。',
  email_address_invalid: '请检查邮箱地址。',
  otp_expired: '验证码或链接已过期，请重新发送。',
  over_email_send_rate_limit: '邮件已达发送上限，请稍后再试。',
  over_sms_send_rate_limit: '请稍后再获取验证码。',
  over_request_rate_limit: '请求过于频繁，请稍后再试。',
  PASSWORD_INCORRECT: '钓友号或密码不正确。'
}
export class FishingError extends Error {
  constructor(
    public code: string,
    fallback: string
  ) {
    super(Object.hasOwn(errors, code) ? errors[code] : fallback)
  }
}
export function feedback(error: unknown, fallback = '请求未完成，请检查网络后重试。') {
  return error instanceof FishingError ? error.message : fallback
}
export async function rpc(
  name:
    | 'fishing_admin'
    | 'fishing_console_menus'
    | 'fishing_console_roles'
    | 'fishing_read'
    | 'fishing_write'
    | 'fishing_spot_community'
    | 'fishing_zone_feedback'
    | 'fishing_moderation'
    | 'fishing_reports'
    | 'fishing_water_cases'
    | 'fishing_zones_write',
  action: string,
  payload: Record<string, unknown> = {},
  signal?: AbortSignal
): Promise<unknown> {
  const request = fishing.rpc(name, { action, payload })
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error) {
    const code = Object.hasOwn(errors, error.message) ? error.message : error.code
    if (
      ['ACCOUNT_DISABLED', 'FORBIDDEN', 'NOT_AUTHENTICATED', 'PGRST301', 'PGRST303'].includes(code)
    )
      window.dispatchEvent(new Event('fishing-access-changed'))
    throw new FishingError(code, '操作没有完成，请重新加载数据后重试。')
  }
  return data
}
export const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
export const str = (value: unknown) => (typeof value === 'string' ? value : '')
