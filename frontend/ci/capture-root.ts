import {tmpdir} from 'node:os'
export const captureRoot=process.env.MAGNUM_CAPTURE_ROOT || (process.env.CI ? tmpdir() : '/private/tmp')
