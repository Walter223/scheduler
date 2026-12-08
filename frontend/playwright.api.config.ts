import {defineConfig} from '@playwright/test'
import anonymous from './playwright.config'

// HTTP only. Its invocation creates/cleans fixtures independently of browser E2E.
export default defineConfig({...anonymous,
  testDir:'./api',
  globalTeardown:'./api/teardown.ts',
  projects:[{name:'api'}],
  use:{baseURL:'http://127.0.0.1:5174',trace:'off',screenshot:'off',video:'off'},
})
