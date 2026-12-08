#!/usr/bin/env python3
"""Fresh suite invocations, separate counts/artifacts; never hide an earlier failure."""
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[2]
def main():
    codes=[]
    for name,script in [('api','test:api'),('anonymous','test:e2e'),('authenticated','test:e2e:auth')]:
        codes.append(subprocess.run([sys.executable,str(ROOT/'scripts/ci/run.py'),'--kind','browser','--cwd','frontend','--timeout','1200','nightly-'+name,'--','npm','run',script],cwd=ROOT,env={**os.environ,'CI':'true'}).returncode)
    return int(any(codes))
if __name__=='__main__':
    sys.exit(main())
