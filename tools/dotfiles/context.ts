export type Context = {
  repository: string
  home: string
  realHome: string
  host: string
  state: string
  stateKey: string
  trackedFiles: string[]
}

export type Plan = {
  problems: string[]
  sourceByKey: Map<string, string>
  plannedSource: Map<string, string>
}

export type Situation = {
  context: Context
  plan: Plan
  recorded: Map<string, string>
}

export type Action = { kind: 'link' | 'replace' | 'prune'; target: string }
