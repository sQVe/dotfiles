export type Context = {
  repository: string
  home: string
  realHome: string
  state: string
  stateKey: string
}

export type Link = { target: string; source: string }

// Plans and records are keyed by targetKey, so two spellings of one path
// share an entry.
export type Plan = {
  problems: string[]
  links: Map<string, Link>
}

export type Situation = {
  context: Context
  plan: Plan
  recorded: Map<string, Link>
}

export type Action = Link & { kind: 'link' | 'adopt' | 'replace' | 'prune' }
