#!/usr/bin/env python3
"""Also leave a diagnostic when dependency installation fails before test discovery."""
import json
import os
from pathlib import Path

root=Path('ci-artifacts')
root.mkdir(exist_ok=True)
reports=[json.loads(p.read_text()) for p in root.glob('*/result.json')]
status=os.environ['MAGNUM_JOB_STATUS']
summary=f"## Job outcome: {status}\n\n"
summary+='| Suite | Status | Tests | Failed | Skipped |\n|---|---|---:|---:|---:|\n'
for report in reports:
    summary+=f"| {report['suite']} | {report['status']} | {report['tests']} | {report['failures']} | {report['skipped']} |\n"
if not reports:
    summary+='\nNo suite report was produced. Setup failed or tests were not reached; this is not a passing test result.\n'
if (root/'nightly-status.md').exists():
    summary+='\n'+(root/'nightly-status.md').read_text()
(root/'job.json').write_text(json.dumps({'status':status,'reports':reports},indent=2))
(root/'summary.md').write_text(summary)
with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as stream:stream.write(summary)
