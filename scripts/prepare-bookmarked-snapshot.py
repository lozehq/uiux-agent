#!/usr/bin/env python3
"""Prepare one offline snapshot from its pinned official GitHub codeload ZIP.

Fetch https://codeload.github.com/<repository>/zip/<revision> into a fresh empty
folder. From outside that folder run this script with python -I and the arguments
SOURCE REVISION ARCHIVE OUT. OUT must be a new file. No archive code is executed.
"""

import argparse
import hashlib
import json
import re
import sys
from collections import defaultdict
from pathlib import Path, PurePosixPath
from zipfile import BadZipFile, ZipFile

# Exact downloaded bytes, in addition to the commit in the ZIP root and comment.
PINS = {
    'pin-ui': ('shadcn-labs/pin-ui', '8392f4e7e9c5a22ac8c49696d971bd06d369a1fa',
               '049d4ddd9dfba6757950e3f4a35dc008346a21e4c4f1ce07f3637376de32db35'),
    'ai-canvas': ('aicanvas-me/aicanvas', '948e3b9847296ced486ef26c84dbcbee5782aaa7',
                  '593cabef48147a7b96d74652ffd5c6f0f6eebb269b30edaeb85fd1e4d3927441'),
    'halaska-ui': ('Halaska-Studio/ui', 'e5bc59420da30f11d5db35b075f5d91e82129902',
                   'a2cb2c17a4190a549510a53a45dcf25c0fba87586f4f9c6f823b12d49fee623d'),
    'lobe-mygo': ('lobehub/lobe-mygo', 'd88b4ad7f238950ed04a3be6a82501540330dbd6',
                  'e5d1352de9bbcecb3670e1c090d9636bda24b4e37d471dbc4b2dc3224ca68983'),
}


class Source:
    def __init__(self, archive, repository, revision):
        self.archive = archive
        self.blob = f'https://github.com/{repository}/blob/{revision}/'
        self.files = {}
        root = repository.split('/')[1] + '-' + revision
        if archive.comment != revision.encode('ascii'):
            raise ValueError('Unexpected ZIP commit comment')
        for info in archive.infolist():
            if info.is_dir():
                continue
            parts = info.filename.split('/')
            if (len(parts) < 2 or parts[0] != root or '\\' in info.filename or
                    any(part in ('', '.', '..') for part in parts)):
                raise ValueError(f'Unexpected ZIP path: {info.filename}')
            path = '/'.join(parts[1:])
            if path in self.files:
                raise ValueError(f'Duplicate ZIP path: {path}')
            self.files[path] = info

    def read(self, path):
        info = self.files[path]
        if info.file_size > 5_000_000:
            raise ValueError(f'Selected file exceeds size limit: {path}')
        return self.archive.read(info).decode('utf-8')

    def file(self, path, kind='file'):
        return {'path': path, 'type': 'registry:' + kind, 'content': self.read(path)}

    def item(self, name, title, kind, files, **metadata):
        return {'name': name, 'title': title, 'type': 'registry:' + kind, 'files': files,
                'sourceUrl': self.blob + files[0]['path'], **metadata}

    def mit(self):
        text = self.read('LICENSE')
        if not all(clause in text for clause in ('MIT License', 'Permission is hereby granted', 'THE SOFTWARE IS PROVIDED')):
            raise ValueError('Expected MIT LICENSE')
        return text


def check_count(values, expected, label):
    if len(values) != expected:
        raise ValueError(f'Expected {expected} {label}, found {len(values)}')


def pin_ui(src):
    library = 'components/library/'
    index = src.read(library + 'registry.ts')
    docs = src.read(library + 'registry-docs.ts').split('const DOCS:', 1)[1]
    # The two pinned TS literals have one top-level record per slug. Read them as data.
    titles = dict(re.findall(r'^    slug: "([\w-]+)",.*?^    name: "([^"]+)",', index, re.M | re.S))
    records = dict(re.findall(r'^  "([\w-]+)": \{\n(.*?)^  \},?$', docs, re.M | re.S))
    check_count(titles, 31, 'Pin UI slugs')
    if records.keys() != titles.keys():
        raise ValueError('Pin UI shelf and docs slugs differ')

    readme = src.read('README.md').split('## License\n', 1)[1].strip()
    terms = src.read('app/terms/page.tsx').split('<h2>The components are yours to use</h2>', 1)[1].split('</div>', 1)[0]
    paragraphs = [re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', p.replace('{" "}', ' '))).strip().replace(' .', '.')
                  for p in re.findall(r'<p>(.*?)</p>', terms, re.S)]
    license_text = f'{src.blob}README.md\n{readme}\n\n{src.blob}app/terms/page.tsx\n' + '\n\n'.join(paragraphs)
    if 'MIT licence' not in license_text or 'photograph or recording' not in license_text:
        raise ValueError('Missing scoped Pin UI component grant')

    items = []
    for slug, title in titles.items():
        record = records[slug]
        file_list = re.search(r'^    files: \[(.*?)^    \],', record, re.M | re.S)[1]
        names = re.findall(r'\{ name: "([\w-]+\.(?:tsx|ts|css))", lang: "(?:tsx|css)" \}', file_list)
        if len(names) != file_list.count('{') or not names[0].endswith('.tsx'):
            raise ValueError(f'Unexpected docs files for {slug}')
        files = [src.file(library + n, {'.tsx': 'component', '.css': 'style', '.ts': 'lib'}[PurePosixPath(n).suffix]) for n in names]
        dep = re.search(r'^    dependencies: (\[[^\]]*\]),', record, re.M)
        description = json.loads(re.search(r'^    tagline: ("(?:\\.|[^"\\])*"),', record, re.M)[1])
        item = src.item(slug, title, 'component', files, description=description,
                        dependencies=json.loads(dep[1]) if dep else ['motion'])
        # These four defaults use local public/ media that the registry doesn't ship.
        if slug in {'cart-card', 'chat-room', 'desk-computer', 'taxi'}:
            item['sourceOnly'] = True
        items.append(item)
    return license_text, items


IMPORTS = re.compile(r'''(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)["']([^"'\n]+)["']''')


def ai_canvas(src):
    license_text = src.mit()
    css = 'app/globals.css'
    items = [src.item('workspace-styles', 'AI Canvas workspace styles', 'lib', [src.file(css, 'style')],
                      dependencies=['tailwindcss'], sourceOnly=True)]
    for path in sorted(src.files):
        match = re.fullmatch(r'components-workspace/([a-z0-9-]+)/index\.tsx', path)
        if not match:
            continue
        slug = match[1]
        file = src.file(path, 'component')
        packages = set()
        missing = set()
        for spec in IMPORTS.findall(file['content']):
            if spec.startswith('@/app/_icons/'):
                # scripts/site-icons.mjs gets the real icons from a separate vault.
                # Even free Line icons have a separate license (scripts/lib/icon-notice.mjs).
                missing.add(spec)
            elif spec.startswith(('.', '@/')):
                raise ValueError(f'Unaccounted local import in {path}: {spec}')
            else:
                packages.add('/'.join(spec.split('/')[:2]) if spec.startswith('@') else spec.split('/')[0])
        item = src.item(slug, slug.replace('-', ' ').title(), 'component', [file],
                        dependencies=sorted(packages), registryDependencies=['workspace-styles'])
        if missing:
            item.update(sourceOnly=True, description='Requires separately distributed AI Canvas icon modules: ' + ', '.join(sorted(missing)))
        elif 'geist/font/pixel' in IMPORTS.findall(file['content']):
            item.update(sourceOnly=True, description='Uses the Next.js build-time Geist pixel font module.')
        items.append(item)
    check_count(items[1:], 78, 'AI Canvas free workspace components')
    return license_text, items


def halaska(src):
    kit = 'halaska-kit/halaska-kit-v1.0.jsx'
    manifest = 'halaska-kit/npm/package.json'
    site = 'halaska-kit/src/site/'
    indexes = sorted(p for p in src.files if p.startswith((site + 'data/components/', site + 'data/patterns/')))
    registry = site + 'generated/registry.json'
    relations = site + 'generated/relations.json'
    screens = site + 'data/screens.js'
    component_ids = {s for p in indexes if '/components/' in p for s in re.findall(r'\bslug:\s*"([\w-]+)"', src.read(p))}
    pattern_ids = {p['id'] for group in json.loads(src.read(registry))['groups'] for p in group['patterns']}
    screen_ids = set(re.findall(r'\bslug:\s*"([\w-]+)"', src.read(screens)))
    check_count(component_ids, 90, 'Halaska component records')
    check_count(pattern_ids, 40, 'Halaska pattern records')
    check_count(screen_ids, 2, 'Halaska screen records')
    links = json.loads(src.read(relations))
    if pattern_ids != links['patterns'].keys() or screen_ids != links['screens'].keys() or not component_ids.issuperset(links['components']):
        raise ValueError('Unexpected Halaska relation identifiers')
    package = json.loads(src.read(manifest))
    kit_item = src.item('halaska-kit', 'Halaska UI kit', 'component', [src.file(kit, 'component'), src.file(manifest)],
                        description=package['description'], dependencies=sorted(package['peerDependencies']))
    paths = [site + 'registry.js', site + 'kit.js', site + 'package.json', registry, relations, site + 'generated/api.json', screens, *indexes]
    metadata = src.item('kit-indexes', 'Halaska component, pattern and screen indexes', 'lib', [src.file(p, 'lib') for p in paths],
                        description='Official metadata for 90 components, 40 patterns and 2 screens.',
                        registryDependencies=['halaska-kit'], sourceOnly=True)
    return src.mit(), [kit_item, metadata]


def lobe_mygo(src):
    # Go compilation and build tags operate on whole packages. Keep same-package
    # declarations together, including platform files and //go:embed resources.
    packages = defaultdict(list)
    for path in sorted(src.files):
        if not path.startswith('pkg/') or path.startswith('pkg/internal/testkit/') or path.endswith('_test.go'):
            continue
        directory = str(PurePosixPath(path).parent)
        if directory == 'pkg/internal/l10n/messages':
            directory = 'pkg/internal/l10n'
        packages[directory].append(path)
    module = re.search(r'^module (\S+)$', src.read('go.mod'), re.M)[1]
    license_text = src.mit() + '\n\npkg/lucide/LICENSE\n' + src.read('pkg/lucide/LICENSE')
    items = [src.item('go-module', 'Go module manifests', 'lib', [src.file(p) for p in ('go.mod', 'go.sum')], sourceOnly=True)]
    for package, paths in sorted(packages.items()):
        name = PurePosixPath(package).name
        support = name in {'theme', 'motion', 'lucide', 'l10n'}
        kind = 'lib' if support else 'component'
        paths.sort(key=lambda p: not p.endswith('.go'))
        files = [src.file(p, kind if p.endswith('.go') else 'file') for p in paths]
        deps = {'go-module'}
        for file in files:
            for imported in re.findall(r'"' + re.escape(module) + r'/(pkg/[\w/]+)"', file['content']):
                if imported not in packages:
                    raise ValueError(f'Unresolved internal Go package: {imported}')
                deps.add(PurePosixPath(imported).name)
        items.append(src.item(name, 'Lobe MyGo · ' + package, kind, files,
                              registryDependencies=sorted(deps), sourceOnly=True))
    return license_text, items


PREPARE = {'pin-ui': pin_ui, 'ai-canvas': ai_canvas, 'halaska-ui': halaska, 'lobe-mygo': lobe_mygo}


def prepare(path, source, revision):
    repository, pin, checksum = PINS[source]
    if revision != pin:
        raise ValueError(f'{source} requires revision {pin}')
    with open(path, 'rb') as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
        if digest.hexdigest() != checksum:
            raise ValueError(f'{source}: ZIP SHA-256 differs from the verified codeload archive')
        with ZipFile(stream) as archive:
            license_text, items = PREPARE[source](Source(archive, repository, revision))
    names = {item['name'] for item in items}
    check_count(names, len(items), 'unique item names')
    paths = [file['path'] for item in items for file in item['files']]
    check_count(set(paths), len(paths), 'unique source paths')
    for item in items:
        if not names.issuperset(item.get('registryDependencies', [])):
            raise ValueError(f"Unresolved registry dependency in {item['name']}")
    return {'schemaVersion': 1, 'sourceId': source, 'repository': repository, 'revision': revision,
            'licenseText': license_text, 'items': items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', choices=PINS)
    parser.add_argument('revision')
    parser.add_argument('archive', type=Path)
    parser.add_argument('out', type=Path, help='New snapshot JSON file')
    args = parser.parse_args()
    result = prepare(args.archive, args.source, args.revision)
    data = json.dumps(result, ensure_ascii=False).encode('utf-8')
    with args.out.open('xb') as output:
        output.write(data)
    print(f"{args.source}: {len(result['items'])} items, {sum(len(i['files']) for i in result['items'])} files")


if __name__ == '__main__':
    try:
        main()
    except (BadZipFile, OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
