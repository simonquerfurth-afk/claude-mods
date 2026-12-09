export type ContextReading = { percent: number; tokens: number; window: number }

declare module 'claude-code' {
  interface PluginState {
    'context-meter': { reading: ContextReading | null; warned: number; isCompacting: boolean }
  }
}
