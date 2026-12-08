import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type {FullResult,Reporter,TestCase,TestResult} from '@playwright/test/reporter'
export default class SafeCIReporter implements Reporter {
 private tests:{test:string;status:string}[]=[]
 onTestEnd(test:TestCase,result:TestResult){
  // Only fixed suite/file identifiers and outcomes; never error messages or stacks.
  this.tests.push({test:`${test.location.file.split('/').pop()}:${test.location.line}`,status:result.status})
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
