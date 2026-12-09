export type UsageReading = { usd?: number; fiveHour?: number; week?: number; cache?: string }

declare module 'claude-code' {
  interface PluginState {
    'usage-meter': { reading: UsageReading | null }
  }
}
