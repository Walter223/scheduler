import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type {FullResult,Reporter,TestCase,TestResult} from '@playwright/test/reporter'
export default class SafeCIReporter implements Reporter {
 private tests:{test:string;status:string;id:string;failureLocation?:string}[]=[]
 onTestEnd(test:TestCase,result:TestResult){
  // Only fixed suite/file identifiers and outcomes; never error messages or stacks.
  // Export only a source location from the stack, never its message/arguments.
  const file=test.location.file.split('/').pop()
  const site=result.error?.stack?.split(test.location.file+':')[1]?.match(/^(\d+):\d+/)
  this.tests.push({test:`${file}:${test.location.line}`,status:result.status,id:test.id,...(site?{failureLocation:`${file}:${site[1]}`}:{})})
 }
 onEnd(result:FullResult){
  const folder=process.env.MAGNUM_CI_REPORT_DIR
  if(!folder)throw Error('CI browser report directory required')
  mkdirSync(folder,{recursive:true})
  const failed=this.tests.filter(t=>!['passed','skipped'].includes(t.status)).length
  const skipped=this.tests.filter(t=>t.status==='skipped').length
  writeFileSync(join(folder,'browser.json'),JSON.stringify({total:this.tests.length,failed,skipped,status:result.status,tests:this.tests},null,2))
  return {status:this.tests.length===0||failed>0||skipped>0?'failed' as const:result.status}
 }
}
