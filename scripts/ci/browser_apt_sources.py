#!/usr/bin/env python3
"""Exclude only the unused Microsoft Ubuntu 24.04 prod feed on disposable CI."""
import argparse
import os
from pathlib import Path
import re
import sys

URI='https://packages.microsoft.com/ubuntu/24.04/prod'
ENTRY=re.compile(r'^\s*deb(?:-src)?\s+(?:\[[^\]]+\]\s+)?'+re.escape(URI)+r'/?\s+noble\s+main\s*(?:#.*)?$')

def filtered(text, suffix):
    count=0
    if suffix=='.list':
        lines=[]
        for line in text.splitlines(keepends=True):
            if ENTRY.fullmatch(line.rstrip('\n')):
                line='# Magnum CI: unused Microsoft prod feed disabled. '+line
                count+=1
            elif line.lstrip().startswith(('deb ','deb-src ')) and URI in line:
                raise ValueError('Cannot safely isolate Microsoft source entry')
            lines.append(line)
        return ''.join(lines),count
    # Deb822: change a single-purpose stanza only, preserving signing and other feeds.
    blocks=re.split(r'(\n[ \t]*\n)',text)
    for i,block in enumerate(blocks):
        fields={}
        key=None
        for line in block.splitlines():
            if not line.strip() or line.lstrip().startswith('#'):
                continue
            if line[0].isspace() and key:
                fields[key]+=' '+line.strip()
            elif ':' in line:
                key,value=line.split(':',1)
                key=key.lower()
                if key in fields:
                    raise ValueError('Duplicate Deb822 field')
                fields[key]=value.strip()
        uris=fields.get('uris','').split()
        if not any(uri.rstrip('/')==URI for uri in uris) or fields.get('enabled','yes').lower()=='no':
            continue
        if (len(uris)!=1 or fields.get('suites')!='noble' or
            fields.get('components')!='main' or
            not fields.get('types','').split() or
            not set(fields['types'].split())<= {'deb','deb-src'}):
            raise ValueError('Cannot safely isolate mixed Microsoft source stanza')
        if 'enabled' in fields:
            blocks[i]=re.sub(r'(?im)^Enabled:.*$', 'Enabled: no', block)
        else:
            blocks[i]=block.rstrip('\n')+'\nEnabled: no\n'
        count+=1
    return ''.join(blocks),count

def check_runner():
    if not (os.environ.get('GITHUB_ACTIONS')=='true' and
            os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted' and
            os.environ.get('RUNNER_OS')=='Linux'):
        raise ValueError('APT isolation is restricted to disposable GitHub-hosted Linux')
    release=dict(line.split('=',1) for line in Path('/etc/os-release').read_text().splitlines() if '=' in line)
    if release.get('ID','').strip('"')!='ubuntu' or release.get('VERSION_ID','').strip('"')!='24.04':
        raise ValueError('APT isolation requires Ubuntu 24.04')

def isolate(directory, apply=False):
    changes=[]
    for path in sorted(directory.iterdir()):
        if path.suffix not in ('.list','.sources'):
            continue
        if path.is_symlink():
            raise ValueError('Refusing APT source symlink')
        original=path.read_text()
        updated,count=filtered(original,path.suffix)
        if count:
            changes.append((path,original,updated,count))
    # Validate every file before modifying any. Retain originals on the ephemeral VM.
    if apply:
        for path,original,updated,_ in changes:
            backup=path.with_name(path.name+'.magnum-ci-backup')
            if backup.exists():
                raise ValueError('Refusing to overwrite APT source backup')
        for path,original,updated,_ in changes:
            path.with_name(path.name+'.magnum-ci-backup').write_text(original)
            path.write_text(updated)
    return sum(item[3] for item in changes)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    try:
        check_runner()
        count=isolate(Path('/etc/apt/sources.list.d'),args.apply)
    except (OSError,ValueError):
        print('APT source isolation failed safely; inspect the runner source format.',file=sys.stderr)
        return 1
    print(f"{'Disabled' if args.apply else 'Would disable'} {count} unused Microsoft Ubuntu prod entries; required repositories and signature checks unchanged.")
    return 0

if __name__=='__main__':
    sys.exit(main())
