import { create } from 'zustand'
import type { MediaLayer } from './model'
export type Options = { tab: 'file' | 'link' | 'library'; replace?: MediaLayer }
export const modal = create<{ options?: Options }>(() => ({}))
export const mediaDialog = (options?: Options) => modal.setState({ options })
