export type Advice = { model: 'haiku' | 'sonnet' | 'opus'; effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; reason: string }

declare module 'claude-code' {
  interface PluginState {
    'model-advisor': { advice: Advice | null }
  }
}
