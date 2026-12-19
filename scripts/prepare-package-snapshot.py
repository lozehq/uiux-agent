#!/usr/bin/env python3
"""Prepare source-only registry JSON from a pinned official GitHub ZIP.

Download https://codeload.github.com/<repository>/zip/<revision> into a fresh
empty directory. Run python -I prepare-package-snapshot.py SOURCE REVISION ZIP
OUT from a trusted directory. OUT must be new and outside the ZIP directory.
Archive members are only opened as data, never extracted or executed.
"""

import argparse
from collections import defaultdict
from dataclasses import dataclass
from fnmatch import fnmatchcase
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import stat
import sys
import tempfile
from urllib.parse import quote
from zipfile import BadZipFile, ZipFile


@dataclass(frozen=True)
class Family:
    root: str
    prefix: str = ''
    kind: str = 'component'
    files: bool = False  # Also treat a direct child file as a single item.


@dataclass(frozen=True)
class Source:
    repo: str
    pin: str
    manifests: tuple
    notices: tuple
    families: tuple
    libraries: dict  # Named records containing exact paths or directory trees.
    license: str = 'MIT'


ASTRYX_THEMES = ('butter', 'chocolate', 'gothic', 'matcha', 'neutral', 'stone', 'y2k')

SOURCES = {
    'untitled-ui': Source('untitleduico/react', 'bff7606f3ce705f0ba5984f383f11f865024e1f7',
        ('package.json',), ('LICENSE',),
        tuple(Family('components/' + area, area + '-', files=True)
              for area in ('base', 'application', 'foundations')),
        {'shared': ('package.json', 'tsconfig.json', 'postcss.config.js', 'hooks', 'utils', 'styles',
                    'components/shared-assets')}),
    'heroui': Source('heroui-inc/heroui', '4d13b2bef0ade086e17bc699cf36f39f73d99520',
        ('packages/react/package.json', 'packages/styles/package.json'), ('LICENSE',),
        (Family('packages/react/src/components'), Family('packages/styles/src/components'),
         Family('packages/styles/components', files=True)),
        {'entry-points': ('packages/react/src/index.ts', 'packages/react/src/components/index.ts',
                          'packages/styles/src/index.ts', 'packages/styles/src/components/index.ts',
                          'packages/styles/components/index.css', 'packages/styles/index.css', 'packages/react/src/styles.css'),
         'shared': ('packages/react/package.json', 'packages/styles/package.json', 'packages/react/tsconfig.json',
                    'packages/styles/tsconfig.json', 'packages/standard/tsconfig', 'packages/standard/package.json',
                    'packages/react/rollup.config.mjs', 'packages/react/scripts/build.mjs', 'packages/react/scripts/generate-types.mjs',
                    'packages/styles/rollup.config.mjs', 'packages/styles/scripts/build.mjs',
                    'packages/styles/scripts/copy-css.mjs', 'packages/styles/scripts/fix-css-attributes.js',
                    'packages/react/src/components/icons.tsx', 'packages/react/src/components/rac',
                    'packages/react/src/hooks', 'packages/react/src/utils', 'packages/react/src/version.ts',
                    'packages/styles/src/utils', 'packages/styles/base', 'packages/styles/themes',
                    'packages/styles/utilities', 'packages/styles/variants')}, 'Apache-2.0'),
    'sakaniui': Source('samzydd/Sakaniui', 'f4dbc477760b1ef7a2f2b14f541c30ae1b48e63b',
        ('package.json', 'cli/package.json'), ('LICENSE', 'THIRD_PARTY_NOTICES.md'),
        (Family('src/components'), Family('src/blocks', 'block-', 'block'), Family('cli/templates', 'cli-', 'block')),
        {'entry-points': ('src/index.ts', 'src/blocks/index.ts'), 'icons': ('src/icons',), 'emoji': ('src/emoji',),
         'regions': ('src/regions',), 'cli-manifest': ('cli/templates/manifest.json', 'cli/package.json'),
         'shared': ('package.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', 'vite.lib.config.ts',
                    'vite.sets.config.ts', 'src/lib', 'src/styles', 'src/assets/marketing/brands')}),
    'appica-ui': Source('appica-dev/appica-ui', '7b910295abaeab8c4e23f8fcff8a7e13f490ec2e',
        ('packages/react/package.json',), ('packages/react/LICENSE',), (Family('packages/react/src/components'),),
        {'entry-points': ('packages/react/src/index.ts',),
         'shared': ('tsconfig.json', 'packages/react/package.json', 'packages/react/styles.css',
                    'packages/react/rollup.config.mjs', 'packages/react/scripts/build-css.mjs',
                    'packages/react/scripts/sync-exports.mjs',
                    'packages/react/tsconfig.json', 'packages/react/tsconfig.build.json', 'packages/react/src/globals.d.ts',
                    'packages/react/src/hooks', 'packages/react/src/internal', 'packages/react/src/lib',
                    'packages/react/src/providers')}),
    'ant-design-x': Source('ant-design/x', 'da08db16714b608d7f5db248c2b2fcc30a756660',
        ('packages/x/package.json',), ('packages/x/LICENSE',), (Family('packages/x/components'),),
        {'entry-points': ('packages/x/index.js', 'packages/x/components/index.ts'),
         'shared': ('packages/x/package.json', 'packages/x/tsconfig.json', 'tsconfig.base.json', 'packages/x/alias',
                    'packages/x/typings/index.d.ts', 'packages/x/typings/custom-typings.d.ts',
                    'packages/x/components/_util', 'packages/x/components/style', 'packages/x/components/theme',
                    'packages/x/components/locale', 'packages/x/components/version', 'packages/x/.fatherrc.ts',
                    'packages/x/scripts/generate-version.ts')}),
    'astryx': Source('meta/astryx', '0a54ff5674a4fa748a12122fdf1cfd3aa06303ce',
        ('packages/core/package.json', *(f'packages/themes/{t}/package.json' for t in ASTRYX_THEMES)),
        ('LICENSE', 'packages/core/src/theme/syntax/THIRD_PARTY_LICENSES.md', 'packages/themes/*/fonts/*.LICENSE.txt'),
        (Family('packages/core/src'),),
        {**{'theme-' + t: ('packages/themes/' + t,) for t in ASTRYX_THEMES},
         'entry-points': ('packages/core/src/index.ts',),
         'shared': ('packages/core/package.json', 'tsconfig.json', 'packages/core/tsconfig.json',
                    'packages/core/tsconfig.build.json', 'packages/core/babel.config.json', 'packages/core/locales',
                    'packages/core/babel-plugin-add-extensions.cjs', 'packages/core/scripts/build-pseudo-locale.mjs',
                    'scripts/generate-i18n-runtime.mjs', 'scripts/i18n-english-fallback.mjs', 'scripts/build-css.mjs',
                    'scripts/stylex-module-resolution.cjs', 'scripts/lib/stylex-generated-variable.mjs',
                    'packages/core/src/BaseProps.ts', 'packages/core/src/InteractiveRoleContext',
                    'packages/core/src/SizeContext', 'packages/core/src/NavItem', 'packages/core/src/*.ts',
                    'packages/core/src/*.css', 'packages/core/src/[a-z]*/')}),
}

TEXT = {'.ts', '.tsx', '.js', '.jsx', '.css', '.mjs', '.cjs', '.json', '.svg'}
SKIP_DIR = {'__tests__', '__snapshots__', '__fixtures__', '__mocks__', 'demo', 'test', 'tests', 'stories', 'docs'}
SKIP_NAME = re.compile(r'\.(?:test|testing|render-testing|spec|stories|story|doc|bench)\.|(?:^|\.)doc-mjs\.d\.ts$')
IMPORT = re.compile(r'''(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*|@(?:import|plugin)\s*)["']([^"'\s]+)["']''')
EXTENSIONS = ('.ts', '.tsx', '.js', '.jsx', '.mjs', '.css', '.json', '.d.ts')


def matches(path, pattern):
    # Match globs per path segment. A trailing slash selects matching subtrees.
    parts = path.split('/')
    prefix = pattern.rstrip('/').split('/')
    return len(parts) >= len(prefix) and all(fnmatchcase(a, b) for a, b in zip(parts, prefix))


def slug(text):
    text = re.sub(r'([A-Z]+)([A-Z][a-z])', r'\1-\2', text)
    return re.sub(r'([a-z0-9])([A-Z])', r'\1-\2', text).lower().replace('_', '-')


def classify(path, source):
    parts = PurePosixPath(path)
    if parts.suffix not in TEXT or SKIP_DIR.intersection(parts.parts) or SKIP_NAME.search(parts.name):
        return None
    for name, patterns in source.libraries.items():
        if any(matches(path, p) for p in patterns):
            return name, 'lib', None
    for family in source.families:
        prefix = family.root + '/'
        if not path.startswith(prefix):
            continue
        child, directory, _ = path[len(prefix):].partition('/')
        if not directory and not family.files:
            continue
        stem = child if directory else PurePosixPath(child).stem
        return family.prefix + slug(stem), family.kind, prefix + child
    return None


def members(archive, source):
    root = source.repo.split('/')[1] + '-' + source.pin
    if archive.comment != source.pin.encode('ascii'):
        raise ValueError('ZIP commit comment differs from the pinned revision')
    entries = {}
    for info in archive.infolist():
        parts = info.filename.rstrip('/').split('/')
        if parts[0] != root or set(parts) & {'', '.', '..'} or re.search(r'[\\:\x00-\x1f]', info.filename):
            raise ValueError(f'Unexpected ZIP member {info.filename!r}')
        if info.is_dir():
            continue
        name = '/'.join(parts[1:])
        if not name or name in entries:
            raise ValueError(f'Unexpected or repeated ZIP member {name!r}')
        entries[name] = info
    return entries


def text(archive, info):
    if info.file_size > 5_000_000 or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG):
        raise ValueError(f'Expected a regular text file of at most 5 MB: {info.filename}')
    content = archive.read(info).decode('utf-8')
    if '\x00' in content:
        raise ValueError(f'Unexpected binary content: {info.filename}')
    return content


def license_text(source, entries, read):
    notices = []
    for pattern in source.notices:
        names = sorted(p for p in entries if fnmatchcase(p, pattern))
        if not names:
            raise ValueError(f'Missing notice {pattern}')
        for name in names:
            content = read(name)
            if name == source.notices[0]:
                expected = ('Permission is hereby granted', 'THE SOFTWARE IS PROVIDED') if source.license == 'MIT' else (
                    'Apache License', 'Version 2.0', 'END OF TERMS AND CONDITIONS')
            elif name.endswith('.LICENSE.txt'):
                expected = ('OPEN FONT LICENSE',)
            elif name == 'THIRD_PARTY_NOTICES.md':
                expected = ('Tabler Icons', 'Fluent Emoji', 'Natural Earth')
            else:
                expected = ('syntax color palettes', 'MIT License', 'Dracula', 'Solarized Light')
            if not all(marker in content for marker in expected):
                raise ValueError(f'Unrecognized license notice: {name}')
            notices.append(f'{name}\n{content}')
    return '\n\n'.join(notices)


def local_import(path, specifier, source_id, owners):
    if specifier.startswith('.'):
        base = posixpath.normpath(posixpath.join(posixpath.dirname(path), specifier))
    elif specifier.startswith('@/') and source_id in ('heroui', 'untitled-ui'):
        base = ('packages/react/src/' if source_id == 'heroui' else '') + specifier[2:]
    elif specifier.startswith('@heroui/styles/components/') and source_id == 'heroui':
        base = 'packages/styles/src/components/' + specifier.split('/', 3)[3]
    elif source_id == 'astryx' and specifier.startswith('@astryxdesign/core/'):
        base = 'packages/core/src/' + specifier.removeprefix('@astryxdesign/core/')
    elif source_id == 'sakaniui' and specifier == '@sakaniui/react':
        base = 'src/index.ts'
    elif source_id == 'astryx' and specifier == '@astryxdesign/core':
        base = 'packages/core/src/index.ts'
    else:
        return None
    if base in owners:
        return owners[base]
    if base.endswith(('.js', '.jsx')):
        base = base.rsplit('.', 1)[0]
    for suffix in EXTENSIONS:
        for candidate in (base + suffix, base + '/index' + suffix):
            if candidate in owners:
                return owners[candidate]
    return None


def prepare(archive, source_id):
    source = SOURCES[source_id]
    entries = members(archive, source)

    def read(path):
        return text(archive, entries[path])

    notice = license_text(source, entries, read)
    manifests = [json.loads(read(p)) for p in source.manifests]
    if any(m.get('license') != source.license for m in manifests):
        raise ValueError('Pinned manifest and expected package license differ')
    package_runtime = {p: {dep for key in ('dependencies', 'peerDependencies') for dep in manifest.get(key, {})}
                       for p, manifest in zip(source.manifests, manifests)}
    groups = defaultdict(list)
    owners, kinds, locations = {}, {}, {}
    for path in sorted(entries):
        match = classify(path, source)
        if match is None:
            continue
        name, kind, location = match
        if name in kinds and kinds[name] != kind or not re.fullmatch('[a-z0-9][a-z0-9-]*', name):
            raise ValueError(f'Invalid or conflicting group for {path}: {name}')
        owners[path], kinds[name] = name, kind
        if location and (name not in locations or location.startswith('packages/react/src/')):
            locations[name] = location
        groups[name].append(path)
    if missing := set(source.libraries) - groups.keys():
        raise ValueError(f'Empty library records: {sorted(missing)}')

    cli_blocks = {}
    if source_id == 'sakaniui':
        for block in json.loads(read('cli/templates/manifest.json')):
            for filename in block['files']:
                path = 'cli/templates/' + block['name'] + '/' + filename
                if path not in entries or (PurePosixPath(path).suffix in TEXT and path not in owners):
                    raise ValueError(f'Missing advertised CLI template file: {path}')
            cli_blocks['cli-' + block['name']] = block
        if set(cli_blocks) != {name for name in groups if name.startswith('cli-') and kinds[name] == 'block'}:
            raise ValueError('CLI block groups and manifest differ')

    items = []
    for name, paths in sorted(groups.items()):
        kind = kinds[name]
        refs = set() if kind == 'lib' else {'shared'}
        if name in cli_blocks:
            refs.add('cli-manifest')
        # Keep package-level dependency ranges in the original manifest and
        # expose package names on the registry item for existing consumers.
        applicable = [pm for pm in package_runtime if any(
            p.startswith(posixpath.dirname(pm) + '/') for p in paths)]
        runtime = set().union(*(package_runtime[p] for p in applicable or source.manifests[:1]))
        files = []
        for path in paths:
            content = read(path)
            file_kind = 'style' if path.endswith('.css') else kind
            files.append({'path': path, 'type': 'registry:' + file_kind, 'content': content})
            if PurePosixPath(path).suffix in ('.ts', '.tsx', '.css', '.js', '.jsx', '.mjs', '.cjs'):
                for specifier in IMPORT.findall(content):
                    if name in cli_blocks and specifier in ('lucide-react', '@sakaniui/react', 'react'):
                        runtime.add(specifier)
                    owner = local_import(path, specifier, source_id, owners)
                    if owner and owner != name:
                        refs.add(owner)
        location = locations.get(name, posixpath.commonpath(paths))
        link = 'blob' if location in entries else 'tree'
        url = f'https://github.com/{source.repo}/{link}/{source.pin}'
        title = name.replace('-', ' ').title()
        items.append({'name': name, 'title': title, 'type': 'registry:' + kind, 'sourceOnly': True,
                      'description': cli_blocks.get(name, {}).get('description') or f'{source.repo} · {title}',
                      'registryDependencies': sorted(refs), 'dependencies': sorted(runtime),
                      'sourceUrl': url + ('/' + quote(location) if location else ''), 'files': files})
    if not any(item['type'] == 'registry:component' for item in items):
        raise ValueError('No component implementations selected')
    return {'schemaVersion': 1, 'sourceId': source_id, 'repository': source.repo, 'revision': source.pin,
            'licenseText': notice, 'items': items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', choices=SOURCES)
    parser.add_argument('revision')
    parser.add_argument('archive', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    if not sys.flags.isolated:
        parser.error('run this script with python -I')
    if args.revision != SOURCES[args.source].pin:
        parser.error('revision differs from the verified pin')
    if args.out.resolve().is_relative_to(args.archive.resolve().parent):
        parser.error('choose an output outside the download directory')
    with ZipFile(args.archive) as archive:
        result = prepare(archive, args.source)
    # Publish a complete file atomically without replacing another writer's output.
    with tempfile.NamedTemporaryFile(dir=args.out.parent, delete=False) as stage:
        temporary = Path(stage.name)
    try:
        with temporary.open('w', encoding='utf-8', newline='\n') as stream:
            json.dump(result, stream, ensure_ascii=False, separators=(',', ':'))
        os.link(temporary, args.out)
    finally:
        temporary.unlink()
    print(f"{args.source}: {len(result['items'])} items / {sum(len(i['files']) for i in result['items'])} files")


if __name__ == '__main__':
    try:
        main()
    except (BadZipFile, KeyError, OSError, ValueError) as exc:
        sys.exit(str(exc))
