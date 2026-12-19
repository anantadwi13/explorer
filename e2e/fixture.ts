import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const sampleRepo = resolve(__dirname, '../testdata/sample-repo')

// Commit ids depend on every byte scripts/sample-repo.sh writes, so look them
// up by subject instead of hardcoding them.
function commitSha(subjectPrefix: string): string {
  const log = execFileSync('git', ['-C', sampleRepo, 'log', '--format=%H %s', 'main'], {
    encoding: 'utf8',
  })
  const line = log.split('\n').find((l) => l.slice(41).startsWith(subjectPrefix))
  if (!line) throw new Error(`no "${subjectPrefix}" commit in ${sampleRepo}; run \`make sample-repo\``)
  return line.slice(0, 40)
}

export const RENAME_SHA = commitSha('Third commit')
export const BIN_SHA = commitSha('Second commit')
