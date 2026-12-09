export type SavedChars = number

declare module 'claude-code' {
  interface PluginState {
    'output-trimmer': { savedChars: SavedChars }
  }
}
