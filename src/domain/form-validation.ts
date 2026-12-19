// All of these fields submit strings. Reject whitespace just as the submit handlers do.
export function requiredText(message: string) {
  return { rules: { required: true, whitespace: true, message } }
}
