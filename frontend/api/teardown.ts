import {readFile} from 'node:fs/promises'
import {fixtures} from '../e2e/runner'
import teardown from '../e2e/teardown'
export default async function cleanup() {
  const file=process.env.MAGNUM_E2E_MANIFEST
  if(!file)return
  const {runId}=JSON.parse(await readFile(file,'utf8'))
  await fixtures('api-cleanup-all',runId)
  await teardown()
}
