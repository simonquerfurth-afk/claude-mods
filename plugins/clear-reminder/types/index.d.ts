export type ClearHint = { percent: number; tokens: number }

declare module 'claude-code' {
  interface PluginState {
    'clear-reminder': { hint: ClearHint | null; topic: string[]; dismissed: boolean }
  }
}
