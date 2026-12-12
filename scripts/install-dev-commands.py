#!/usr/bin/env python3
"""Dry-run by default; preserve old commands/config before installing local symlinks."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import sys

ROOT = Path(__file__).resolve().parents[1]
COMMANDS = ('start_all_the_things', 'stop_all_the_things', 'migrate_magnum_safely')
OLD_PATH_LINE = 'export PATH="$HOME/.local/bin:$PATH"'
PATH_BLOCK = '''# Magnum development commands: add once, including repeated source ~/.zshrc.
if [[ ":$PATH:" != *":$HOME/.local/bin:"* ]]; then
  export PATH="$HOME/.local/bin:$PATH"
fi'''


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def zsh_config(text):
    if PATH_BLOCK in text:
        return text
    # Only replace a standalone unconditional line, never another managed block.
    lines = text.splitlines()
    if lines and lines[-1] == OLD_PATH_LINE and lines.count(OLD_PATH_LINE) == 1:
        return '\n'.join(lines[:-1]) + '\n' + PATH_BLOCK + '\n'
    if any('.local/bin' in line and not line.lstrip().startswith('#') for line in lines):
        return text  # Existing custom PATH setup: verify resolution rather than overwrite it.
    return text.rstrip('\n') + '\n\n' + PATH_BLOCK + '\n'


def install(home, apply=False):
    directory = home / '.local/bin'
    config = home / '.zshrc'
    if directory.is_symlink() or config.is_symlink():
        raise ValueError('Custom symlinked bin/ZSH configuration requires manual review')
    original = config.read_text() if config.exists() else ''
    updated = zsh_config(original)
    plan = []
    for name in COMMANDS:
        target = ROOT / 'scripts' / name
        if not target.is_file() or not os.access(target, os.X_OK):
            raise ValueError('Reviewed repository command is missing or not executable')
        path = directory / name
        correct = path.is_symlink() and path.resolve() == target.resolve()
        if (path.exists() or path.is_symlink()) and not (path.is_file() or path.is_symlink()):
            raise ValueError('Existing command is not a regular file/symlink')
        plan.append({'name':name, 'path':str(path), 'target':str(target), 'unchanged':correct,
                     'old_sha256':digest(path) if path.is_file() and not correct else None})
    result = {'apply':apply, 'commands':plan, 'zsh_change':original != updated}
    if not apply or (all(p['unchanged'] for p in plan) and original == updated):
        return result
    backup = ROOT / '.local/command-backups' / datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    backup.mkdir(parents=True, mode=0o700)
    # Back up and verify everything before replacing any user file.
    for item in plan:
        path = Path(item['path'])
        if item['unchanged'] or not (path.exists() or path.is_symlink()):
            continue
        if path.is_symlink():
            (backup / (item['name']+'.symlink')).write_text(os.readlink(path))
        else:
            saved = backup / item['name']
            shutil.copy2(path, saved)
            if digest(saved) != item['old_sha256'] or digest(path) != item['old_sha256']:
                raise ValueError('Command changed during backup; no installation performed')
            saved.chmod(0o600)
    if original != updated and config.exists():
        shutil.copy2(config, backup / 'zshrc')
        (backup / 'zshrc').chmod(0o600)
        if (backup / 'zshrc').read_text() != original:
            raise ValueError('ZSH configuration backup failed')
    (backup / 'manifest.json').write_text(json.dumps(result, indent=2))
    (backup / 'manifest.json').chmod(0o600)
    directory.mkdir(parents=True, exist_ok=True)
    for item in plan:
        if item['unchanged']:
            continue
        path = Path(item['path'])
        temporary = directory / ('.'+item['name']+'.magnum-install')
        if temporary.exists() or temporary.is_symlink():
            raise ValueError('Stale installation symlink; inspect it before retrying')
        temporary.symlink_to(item['target'])
        os.replace(temporary, path)
    if original != updated:
        if config.exists() and config.read_text() != original:
            raise ValueError('ZSH configuration changed concurrently; symlinks installed, config preserved')
        mode = stat.S_IMODE(config.stat().st_mode) if config.exists() else 0o600
        temporary = config.with_name('.zshrc.magnum-install')
        if temporary.exists() or temporary.is_symlink():
            raise ValueError('Stale ZSH installation file; config preserved')
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
        with os.fdopen(fd, 'w') as stream:
            stream.write(updated)
        os.replace(temporary, config)
    result['backup'] = str(backup)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        print(json.dumps(install(Path.home(), args.apply), indent=2))
    except (ValueError, OSError):
        sys.exit('ERROR: local command installation failed safely; inspect backups before retrying')
