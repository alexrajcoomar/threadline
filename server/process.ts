import { spawn } from 'node:child_process'

export type RunResult = {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  aborted: boolean
  spawnCode?: string
}

const alive = new Set<number>()
function killTree(pid: number) {
  // A detached child leads its own process group, so its helpers stop with it.
  try {
    if (process.platform === 'win32') process.kill(pid, 'SIGKILL')
    else process.kill(-pid, 'SIGKILL')
  } catch {
    // Already gone.
  }
}
process.on('exit', () => alive.forEach(killTree))

/** Run one child with a hard limit. On expiry or cancel the whole process group is killed. */
export function run(
  bin: string,
  args: string[],
  opts: {
    stdin?: string
    cwd?: string
    env: NodeJS.ProcessEnv
    ms: number
    signal?: AbortSignal
  },
): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let aborted = false
    let settled = false
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      env: opts.env,
      shell: false,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    if (child.pid) alive.add(child.pid)
    const done = (code: number | null, spawnCode?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', cancel)
      if (child.pid) alive.delete(child.pid)
      resolve({ code, stdout, stderr, timedOut, aborted, spawnCode })
    }
    const stop = () => {
      if (child.pid) killTree(child.pid)
      // Do not wait on pipes that a stray grandchild might still hold open.
      setTimeout(() => done(null), 300)
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, opts.ms)
    const cancel = () => {
      aborted = true
      stop()
    }
    if (opts.signal?.aborted) cancel()
    else opts.signal?.addEventListener('abort', cancel, { once: true })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 512000) stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 128000) stderr += chunk
    })
    child.on('error', (err: NodeJS.ErrnoException) => done(null, err.code || 'ERROR'))
    child.on('close', (code) => done(code))
    child.stdin.on('error', () => {})
    child.stdin.end(opts.stdin ?? '', 'utf8')
  })
}
