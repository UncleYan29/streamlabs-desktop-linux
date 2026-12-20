"""Fails when a packaged binary needs a library that is neither packaged nor in depends.txt.

Usage: check-depends.py <app folder> <depends.txt>
Looks up which Debian package owns a library with dpkg, or with the downloaded
build packages (linux/.work/debs) for libraries that are not installed here.
"""
import collections
import os
import re
import subprocess
import sys

app, depends_file = sys.argv[1:3]
work = os.environ['WORK']


def output(*command):
    return subprocess.run(command, capture_output=True, text=True).stdout


files = [os.path.join(d, f) for d, _, names in os.walk(app) for f in names]
packaged = {os.path.basename(f) for f in files}
needed = collections.defaultdict(set)
for file in files:
    if os.path.islink(file):
        continue
    with open(file, 'rb') as handle:
        if handle.read(4) != b'\x7fELF':
            continue
        handle.seek(18)
        if handle.read(2) != b'\x3e\x00':  # prebuilt files for other processors
            continue
    dynamic = output('readelf', '-d', file)
    for library in re.findall(r'NEEDED.*\[(.*?)\]', dynamic):
        if library not in packaged and 'musl' not in file and 'musl' not in library:
            needed[library].add(os.path.relpath(file, app))

owners = {}
for line in output('dpkg', '-S', *(f'*/{library}' for library in needed)).splitlines():
    packages, path = line.rsplit(': ', 1)
    owners.setdefault(os.path.basename(path), set()).update(
        p.strip().split(':')[0] for p in packages.split(','))
debs = os.path.join(work, 'debs')
if not needed.keys() <= owners.keys() and os.path.isdir(debs):
    for deb in os.listdir(debs):
        if '-dev_' in deb:
            continue
        for path in re.findall(r'\./(\S+)', output('dpkg-deb', '-c', os.path.join(debs, deb))):
            if os.path.basename(path) in needed:
                owners.setdefault(os.path.basename(path), set()).add(deb.split('_')[0])

with open(depends_file) as handle:
    declared = {re.split(r'[ (]', p.strip())[0]
                for line in handle if line.strip() and not line.startswith('#') for p in line.split('|')}
problems = [(library, owners.get(library), users) for library, users in sorted(needed.items())
            if not owners.get(library, set()) & declared]
for library, owner, users in problems:
    print(f'{library} from {owner or "an unknown package"} is not in depends.txt, needed by {sorted(users)[:3]}')
used = {p for library in needed for p in owners.get(library, set())}
print(f'{len(needed)} libraries from {len(used & declared)} declared packages')
print('Declared without being linked:', ' '.join(sorted(declared - used)) or 'none')
sys.exit(bool(problems))
