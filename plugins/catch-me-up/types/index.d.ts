export type CatchTask = { id: string; subject: string; status: 'pending' | 'in_progress' | 'completed' }

declare module 'claude-code' {
  interface PluginState {
    'catch-me-up': {
      goal: string | null
      lastAsk: string | null
      tasks: CatchTask[]
      todos: CatchTask[]
      touched: string[]
    }
  }
}
