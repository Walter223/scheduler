#!/usr/bin/env python3
"""Fresh suite invocations, separate counts/artifacts; never hide an earlier failure."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[2]
SUITES={'api':'test:api','anonymous':'test:e2e','authenticated':'test:e2e:auth'}
def main(argv=None):
    parser=argparse.ArgumentParser()
    parser.add_argument('--suite',choices=SUITES)
    args=parser.parse_args(argv)
    codes=[]
    for name,script in SUITES.items():
        if args.suite and args.suite!=name:
            continue
        codes.append(subprocess.run([sys.executable,str(ROOT/'scripts/ci/run.py'),'--kind','browser','--cwd','frontend','--timeout','1200','nightly-'+name,'--','npm','run',script],cwd=ROOT,env={**os.environ,'CI':'true'}).returncode)
    return int(any(codes))
if __name__=='__main__':
    sys.exit(main())
