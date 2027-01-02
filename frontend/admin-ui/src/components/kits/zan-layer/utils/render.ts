import type { VNodeTypes } from 'vue'
import type { PropsContentType } from '../types'
import { h } from 'vue'

export const renderContent = function (content: PropsContentType): VNodeTypes {
  if (typeof content === 'function') {
    return (content as () => VNodeTypes)()
  }
  if (typeof content === 'string') {
    return h('span', content)
  }
  return content
}
