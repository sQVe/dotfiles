// A failure that stops the run before or during a change. The entry point
// prints its message and exits 1.
export class DotfilesError extends Error {}

export function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function isMissingPathError(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : ''

  return code === 'ENOENT' || code === 'ENOTDIR'
}
