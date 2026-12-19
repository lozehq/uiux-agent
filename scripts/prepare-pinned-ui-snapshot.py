#!/usr/bin/env python3
"""Fetch verified public source as data. Usage: python -I SCRIPT SOURCE NEW_OUTPUT.json"""

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import sys
import tempfile
from urllib.request import Request, urlopen
from zipfile import ZipFile


DAI = 'ncdai/chanhdai.com'
DAI_PIN = 'e812f32f1212e8f5d8d2e1e00a1f005894e8edab'
DAI_ZIP_SHA256 = '208bd22d31ffd1fca53189b4fe69ee3a1af205a5d94b47c076453e21398ac7c1'
# Identical bytes in the deployed /r/registry.json and the pinned public/r/registry.json.
REGISTRY_SHA256 = 'c176a7a96d2ee627808fe318ee8caa5dd525446264aa512955bb01fcad098e17'
FIRMWARE_ART = 'src/registry/components/ipod-classic/lib/assets.ts'
THREE = 'MengTo/threeui'
THREE_PIN = '68802d5428071ada5c20db8094b1649e6bb770ed'
GAUGE_DOC = 'src/shaders/neuform-isolated/sources/performance-gauges.html'
GAUGE_RENDERER = 'src/shaders/neuform-isolated/NeuformIsolatedEffects.tsx'
UPLINK_DOC = 'src/shaders/uplink-loader/uplink-loader.html'
UPLINK_RENDERER = 'src/shaders/uplink-loader/UplinkLoader.tsx'
NOTICES = ('LICENSE', 'ASSET-LICENSES.md', 'THIRD_PARTY_NOTICES.md', 'FONT-LICENSES.md')
THREE_SHA256 = {
    'LICENSE': 'b2a071ba22fefd803f4e9d1f5c777dd79c62d191695586a1a73fd4d0ebd051c6',
    'ASSET-LICENSES.md': '12a19a4d84bed2fb80cc978c632bc3c3b71dfae3688d687358a492f9fa4e3f99',
    'THIRD_PARTY_NOTICES.md': 'a7b2740c4d7d50160eb0fcb8a44ec1fb42a5bfa47ba0b51343fee94dd761c01a',
    'FONT-LICENSES.md': '05f4ec01ea30193a48878689209f39a2b6541e44291ad8ddc1909a1c1b8b6eeb',
    GAUGE_DOC: '2dc25058fc852c71880641050fbb6555d9934023f5b00c0ad21ef0899ef3cda4',
    GAUGE_RENDERER: 'dfdb68e7957ebe7fb4e59f07ad54cd7bba7047a424fc14ab026211b6c2a58402',
    UPLINK_DOC: 'f73bb2963501b88b1642bd94aca10d20d778f0881f70b71a30c7267a73f9b969',
    UPLINK_RENDERER: '763a8ed26e854ad8331bdc530d9fb1570c81d659ca9bc97e3f26f89b0d2ecb67',
}


def fetch_verified(url, checksum, directory, limit):
    path = Path(directory) / 'download'
    request = Request(url, headers={'User-Agent': 'pinned-source-reader/1.0'})
    with urlopen(request, timeout=30) as response:
        data = response.read(limit + 1)
    if len(data) > limit or hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError(f'Unexpected size or SHA-256 for {url}')
    path.write_bytes(data)
    return path


def snapshot(source_id, repo, pin, notice, items):
    return {'schemaVersion': 1, 'sourceId': source_id, 'repository': repo, 'revision': pin,
            'licenseText': notice, 'items': items}


def source_only_reason(item):
    if not item['files']:
        if item.get('css') or item.get('cssVars'):
            return 'Registry stylesheet configuration for installation in a host project.'
        return 'Registry dependency bundle with no standalone implementation.'
    if item['type'] in ('registry:hook', 'registry:lib'):
        return 'Hook or utility for use from a host component.'
    reasons = {
        'ipod-classic': f'Original firmware artwork omitted from the code snapshot: {FIRMWARE_ART}.',
        'github-contributions': 'Uses Next.js server caching for contribution data.',
        'carbon-ads': 'Requires Next.js navigation and an external Carbon Ads placement.',
        'consent-manager': 'Requires the c15t Next.js provider.',
        'line-nav': 'Uses Next.js Link in the host router.',
        'theme-switcher': 'Requires a next-themes provider.',
        'metrics-01': 'Imports host chart modules supplied via @bklit/line-chart.',
        'twemoji': 'Fetches external emoji artwork at runtime.',
    }
    if item['name'] in reasons:
        return reasons[item['name']]
    if any('assets.chanhdai.com/' in f['content'] for f in item['files']):
        return 'The upstream implementation references external media on assets.chanhdai.com.'
    return None


def chanhdai():
    url = f'https://codeload.github.com/{DAI}/zip/{DAI_PIN}'
    with tempfile.TemporaryDirectory() as directory, ZipFile(fetch_verified(url, DAI_ZIP_SHA256, directory, 3_000_000)) as archive:
        if archive.comment != DAI_PIN.encode('ascii'):
            raise ValueError('Unexpected registry archive revision')
        root = f'chanhdai.com-{DAI_PIN}/'

        def read(path):
            return archive.read(root + path)

        manifest = read('public/r/registry.json')
        if hashlib.sha256(manifest).hexdigest() != REGISTRY_SHA256:
            raise ValueError('Pinned registry differs from the verified deployed index')
        items = []
        for entry in json.loads(manifest)['items']:
            path = f"public/r/{entry['name']}.json"
            document = read(path).decode('utf-8')
            item = json.loads(document)
            declarations = [{k: v for k, v in f.items() if k != 'content'} for f in item['files']]
            if {**item, 'files': declarations} != {**entry, '$schema': item['$schema']}:
                raise ValueError(f'Registry index and published item disagree: {path}')
            for file in item['files']:
                if file['content'].encode('utf-8') != read(file['path']):
                    raise ValueError(f"Registry body differs from repository source: {file['path']}")
            reason = source_only_reason(item)
            if reason:
                item.update(sourceOnly=True, sourceOnlyReason=reason)
            if item['name'] == 'ipod-classic':
                item['files'] = [f for f in item['files'] if f['path'] != FIRMWARE_ART]
            if not item['files']:
                item['files'] = [{'path': path, 'type': 'registry:lib', 'content': document}]
            item['sourceUrl'] = f'https://github.com/{DAI}/blob/{DAI_PIN}/{path}'
            items.append(item)
        if len({i['name'] for i in items}) != 77 or len(items) != 77:
            raise ValueError('Expected 77 distinct registry items')
        # These two registry menus import the host site's UI modules rather than
        # publishing them. Use the same pinned archive, not another library's toast.
        companion_paths = (
            'src/components/ui/button.tsx',
            'src/components/ui/context-menu.tsx',
            'src/components/ui/dropdown-menu.tsx',
            'src/components/ui/toast.tsx',
        )
        items.append({
            'name': 'menu-runtime-support', 'title': 'Chánh Đại Menu Support',
            'type': 'registry:lib', 'sourceOnly': True,
            'description': 'Original host UI primitives used by Share Menu and Brand Assets Menu.',
            'sourceOnlyReason': 'Host support modules, not a standalone registry example.',
            'dependencies': ['@base-ui/react', 'class-variance-authority', 'lucide-react'],
            'sourceUrl': f'https://github.com/{DAI}/tree/{DAI_PIN}/src/components/ui',
            'files': [{'path': p, 'type': 'registry:lib', 'content': read(p).decode('utf-8')} for p in companion_paths],
        })
        return snapshot('chanhdai', DAI, DAI_PIN, read('LICENSE').decode('utf-8'), items)


def threeui():
    texts = {}
    for path, checksum in THREE_SHA256.items():
        with tempfile.TemporaryDirectory() as directory:
            url = f'https://raw.githubusercontent.com/{THREE}/{THREE_PIN}/{path}'
            texts[path] = fetch_verified(url, checksum, directory, 100_000).read_bytes().decode('utf-8')
    items = []
    for name, title, category, description, doc, renderer, reason in (
        ('performance-gauges', 'Performance Gauges', 'data-charts',
         'Four CSS instruments: Tachometer, Speedometer, Boost and Power.', GAUGE_DOC, GAUGE_RENDERER,
         'The shared React renderer imports other scene documents. The gauge HTML loads Tailwind and Iconify from CDNs.'),
        ('uplink-loader', 'Uplink Loader', 'overlays-feedback',
         'Animated CSS telemetry and progress loader.', UPLINK_DOC, UPLINK_RENDERER,
         'The React renderer imports the HTML via a Vite ?raw import and runs it inside an iframe.'),
    ):
        items.append({'name': name, 'title': title, 'author': 'Meng To', 'description': description,
                      'category': category, 'type': 'registry:component', 'sourceOnly': True,
                      'sourceOnlyReason': reason, 'dependencies': ['react'],
                      'sourceUrl': f'https://github.com/{THREE}/blob/{THREE_PIN}/{doc}',
                      'files': [{'path': p, 'type': 'registry:component', 'content': texts[p]} for p in (doc, renderer)]})
    notice = '\n\n'.join(path + '\n' + texts[path] for path in NOTICES)
    return snapshot('threeui', THREE, THREE_PIN, notice, items)


SHADCN = 'shadcn-ui/ui'
SHADCN_PIN = '055aa6b7837b1808456a24beb4c97a677864aa82'
SHADCN_SUPPORT = {
    'hooks/use-copy-to-clipboard.ts': 'd518ba358b8f1b5de78c403f92b57d4e0e7bb6058a4f06edb00c3b5df29e2851',
    'hooks/use-media-query.tsx': 'f8ce5e3c372eff6e0969641289142f711ed80ac1981343fdbad469d21480c936',
    'registry/new-york-v4/examples/form-next-demo-action.ts': '5b80f7e4d5f5075edfc368b76efb2abcbbeea9cec64573935f0ea164ca958fa8',
    'registry/new-york-v4/examples/form-next-demo-schema.ts': 'd969ec0c161ac8765e1581f45679367f7c02df73d632d6289cde6b0df3dd6ee2',
    'registry/new-york-v4/examples/form-next-complex-action.ts': '65c59e436ee8e5268d591649133f14c13e33e7e682b234737edd8e767593cc74',
    'registry/new-york-v4/examples/form-next-complex-schema.ts': '3d1da4ab3d9fff2afb8d682cedfdafe6d5a2e8a8edc9ce064f9c600b9bf0a6c5',
}


def shadcn():
    root = f'https://raw.githubusercontent.com/{SHADCN}/{SHADCN_PIN}'
    with tempfile.TemporaryDirectory() as directory:
        notice = fetch_verified(f'{root}/LICENSE.md', '1564074e13439397221ffd522e2e504d56561994a23d371aa5e3ad43e4f5423f', directory, 10_000).read_bytes().decode('utf-8')
        texts = {p: fetch_verified(f'{root}/apps/v4/{p}', digest, directory, 20_000).read_bytes().decode('utf-8')
                 for p, digest in SHADCN_SUPPORT.items()}
    item = support_record(texts.__getitem__, 'new-york-v4-host-support', 'New York v4 Host Support',
                          'Original clipboard and media-query hooks and the two form validation examples.', texts,
                          dependencies=['zod@3.25.76'], sourceUrl=f'https://github.com/{SHADCN}/tree/{SHADCN_PIN}/apps/v4')
    return {**snapshot('shadcn', SHADCN, SHADCN_PIN, notice, [item]), 'scope': 'support'}


PINNED_REGISTRIES = {
    'originui': ('origin-space/originui', '66b96c8463c8e50ca65e543babae5607cf21c92f',
                 'b85462580f45fd0b9336404d6fc711d2786e512ec46315f33ab6886e5d37dda9', 'apps/origin/', 'LICENSE.md'),
    'motion-primitives': ('ibelick/motion-primitives', '120f64f6ca60348e251f929e9c81f11ccbe45eda',
                          'a67b0968c29db21c6b5bc314006ab74b2474c65cee9079c985303c84474c9bc1', '', 'LICENCE.md'),
    'prestigeui': ('vora-aryan/Prestige-UI', '42953e9d0ebed159f20700b78827cdd29925d0dd',
                   'fc58a65511dc1f6acf4daf0017ee353199ce9e1fbb89bd55f4a39506b8b646a5', '', 'LICENSE'),
}


def source_file(read, path, file_type, target=None):
    result = {'path': path, 'type': file_type, 'content': read(path)}
    if target and target != path:
        result['target'] = target
    return result


def support_record(read, name, title, description, paths, **extra):
    return {'name': name, 'title': title, 'type': 'registry:lib', 'sourceOnly': True,
            'description': description, 'sourceOnlyReason': 'Shared source files for the original component implementations.',
            'files': [source_file(read, p, 'registry:lib') for p in paths], **extra}


def origin_registry(read, paths, repo, pin):
    items = json.loads(read('registry.json'))['items']
    declared = {f['path'] for item in items for f in item['files']}
    numbered = {p for p in paths if re.fullmatch(r'registry/default/components/comp-\d+\.tsx', p)}
    if len(items) != 646 or not numbered <= declared or len(numbered) != 599:
        raise ValueError('Unexpected Origin UI registry scope')
    for item in items:
        name = item['name']
        published = json.loads(read(f'public/r/{name}.json'))
        if published['name'] != name or {f['path'] for f in published['files']} != {f['path'] for f in item['files']}:
            raise ValueError(f'Origin UI published paths disagree with manifest: {name}')
        item['files'] = [{**f, 'content': read(f['path'])} for f in item['files']]
        item['sourceUrl'] = f'https://coss.com/origin/r/{name}.json'
        tags = item.get('meta', {}).get('tags', [])
        if re.fullmatch(r'comp-\d+', name) and tags:
            item['title'] = f"{' · '.join(tag.replace('-', ' ').title() for tag in tags)} #{name[5:]}"
        if item['type'] in ('registry:hook', 'registry:lib'):
            item.update(sourceOnly=True, sourceOnlyReason='Hook or utility used by the original Origin UI components.')

    css_path = 'app/globals.css'
    css = read(css_path)
    vars_by_mode = {}
    for selector, mode in ((':root', 'light'), ('.dark', 'dark')):
        block = re.search(rf'^{re.escape(selector)} \{{([^}}]+)\}}', css, re.M)
        if not block:
            raise ValueError(f'Origin UI stylesheet lacks {selector} tokens')
        vars_by_mode[mode] = dict(re.findall(r'--([\w-]+):\s*([^;]+);', block[1]))
    return [*items, support_record(read, 'origin-theme', 'Origin UI Theme', 'Original light and dark Tailwind tokens.',
                                  (css_path,), cssVars=vars_by_mode,
                                  sourceUrl=f'https://github.com/{repo}/blob/{pin}/apps/origin/{css_path}')]


def motion_registry(read, paths, repo, pin):
    manifest = json.loads(read('public/c/registry.json'))['items']
    examples = dict(re.findall(
        r"^    name: '([^']+)',\s+path: path\.join\(\s*__dirname,\s*'\.\./([^']+)'\s*\)",
        read('scripts/registry-examples.ts'), re.M))
    hooks = ('useClickOutside', 'usePreventScroll')
    published_examples = {PurePosixPath(p).stem for p in paths if re.fullmatch(r'public/e/[^/]+\.json', p)}
    if len(manifest) != 33 or len(examples) != 94 or set(examples) != published_examples:
        raise ValueError('Unexpected Motion Primitives registry scope')
    items = []
    for item in manifest:
        name = item['name']
        published = json.loads(read(f'public/c/{name}.json'))
        originals = item['files']
        if published['name'] != name or len(originals) != len(published['files']):
            raise ValueError(f'Motion Primitives component declaration changed: {name}')
        item['files'] = []
        for original, installed in zip(originals, published['files']):
            if PurePosixPath(original['path']).name != PurePosixPath(installed['path']).name:
                raise ValueError(f'Motion Primitives install path mismatch: {name}')
            item['files'].append(source_file(read, original['path'], original['type'], installed['path']))
        docs = f'app/docs/{name}/page.mdx'
        if docs in paths:
            item['files'].append(source_file(read, docs, 'registry:file'))
        item['sourceUrl'] = f'https://motion-primitives.com/c/{name}.json'
        items.append(item)

    component_names = {item['name'] for item in manifest}
    for name, source in examples.items():
        item = json.loads(read(f'public/e/{name}.json'))
        if item['name'] != name or PurePosixPath(source).stem != name:
            raise ValueError(f'Motion Primitives example path mismatch: {name}')
        files = item['files']
        item['files'] = [source_file(read, source, 'registry:component', files[0]['path'])]
        for f in files[1:]:
            p = f['path']
            if f['type'] == 'registry:hook':
                p = f'hooks/{PurePosixPath(p).name}'
            item['files'].append(source_file(read, p, f['type'], f['path']))
        family = PurePosixPath(source).parent.name
        item['type'] = 'registry:example'
        item['registryDependencies'] = [family] if family in component_names else []
        item['sourceUrl'] = f'https://motion-primitives.com/e/{name}.json'
        if re.search(r'''["']/[^"']+\.(?:png|jpe?g|svg)["']''', item['files'][0]['content']):
            item.update(sourceOnly=True, sourceOnlyReason='Uses site-relative artwork whose binary files are outside this source snapshot.')
        items.append(item)

    for name in hooks:
        item = json.loads(read(f'public/h/{name}.json'))
        item.update(sourceOnly=True, sourceOnlyReason='Hook used by components and examples.',
                    sourceUrl=f'https://motion-primitives.com/h/{name}.json')
        item['files'] = [source_file(read, f'hooks/{name}.tsx', 'registry:hook', item['files'][0]['path'])]
        items.append(item)
    support = ('lib/utils.ts', 'components/ui/button.tsx', 'components/ui/input.tsx', 'components/ui/label.tsx',
               'components/website/scroll-area.tsx', 'app/globals.css')
    items.append(support_record(read, 'preview-support', 'Motion Primitives Support', 'Original example helpers and styles.', support,
                                dependencies=['clsx', 'tailwind-merge', 'class-variance-authority', '@radix-ui/react-slot',
                                              '@radix-ui/react-label', '@radix-ui/react-scroll-area'],
                                sourceUrl=f'https://github.com/{repo}/tree/{pin}'))
    return items


IMPORT_SPECIFIER = re.compile(r'''(?:\bfrom\s+|\bimport\s+(?:\(\s*)?)["']([^"']+)["']''')


def prestige_registry(read, paths, repo, pin):
    listing = re.findall(r'^\| \[([^\]]+)\]\(https://prestigeui\.com/([^/]+)/\1\) \| (.+) \|$', read('README.md'), re.M)
    if len(listing) != 48 or len({name for name, _, _ in listing}) != 48:
        raise ValueError('Expected the 48 source-backed Prestige UI free components and blocks')
    items = []
    for name, area, description in listing:
        entry = f'components/prestigeui/{name}.tsx'
        originals = [entry]
        dependencies = set()
        registry_dependencies = set()
        for p in originals:
            for spec in IMPORT_SPECIFIER.findall(read(p)):
                if spec == '@/lib/utils':
                    registry_dependencies.add('utils')
                elif spec.startswith(('@/', './', '../')):
                    base = spec[2:] if spec.startswith('@/') else posixpath.normpath(posixpath.join(posixpath.dirname(p), spec))
                    dep = next((base + ext for ext in ('', '.tsx', '.ts', '/index.ts') if base + ext in paths), None)
                    if dep is None:
                        raise ValueError(f'Prestige UI local import is missing: {p}: {spec}')
                    if dep not in originals:
                        originals.append(dep)
                else:
                    parts = spec.split('/')
                    dependencies.add('/'.join(parts[:2]) if spec.startswith('@') else parts[0])
        if name in ('shine-button', 'infinite-marquee'):
            originals.append('styles/prestigeui.css')
        item_type = 'registry:component' if area in ('components', 'backgrounds') else 'registry:block'
        items.append({'name': name, 'type': item_type, 'description': description, 'dependencies': sorted(dependencies),
                      'registryDependencies': sorted(registry_dependencies),
                      'sourceUrl': f'https://github.com/{repo}/blob/{pin}/{entry}',
                      'files': [source_file(read, p, item_type) for p in originals]})
    items.append(support_record(read, 'utils', 'Prestige UI Utilities', 'Original class name merging helper.', ('lib/utils.ts',),
                                dependencies=['clsx', 'tailwind-merge'], sourceUrl=f'https://github.com/{repo}/blob/{pin}/lib/utils.ts'))
    return items


def pinned_registry(source_id, archive_path):
    repo, pin, checksum, subdir, license_path = PINNED_REGISTRIES[source_id]
    build_items = {'originui': origin_registry, 'motion-primitives': motion_registry, 'prestigeui': prestige_registry}[source_id]
    with tempfile.TemporaryDirectory() as directory:
        if archive_path is None:
            archive_path = fetch_verified(f'https://codeload.github.com/{repo}/zip/{pin}', checksum, directory, 6_000_000)
        elif archive_path.stat().st_size > 6_000_000 or hashlib.sha256(archive_path.read_bytes()).hexdigest() != checksum:
            raise ValueError('Archive does not match the pinned source SHA-256')
        with ZipFile(archive_path) as archive:
            if archive.comment != pin.encode('ascii'):
                raise ValueError('Unexpected registry archive revision')
            root = archive.namelist()[0] + subdir
            paths = {p[len(root):] for p in archive.namelist() if p.startswith(root) and not p.endswith('/')}

            def read(p):
                return archive.read(root + p).decode('utf-8')

            notice = read(license_path)
            if not notice.startswith('MIT License') or 'Permission is hereby granted' not in notice:
                raise ValueError('Expected an MIT license notice')
            items = build_items(read, paths, repo, pin)
            if len({item['name'] for item in items}) != len(items):
                raise ValueError('Duplicate registry item names')
            return snapshot(source_id, repo, pin, notice, items)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', choices=('chanhdai', 'threeui', 'shadcn', *PINNED_REGISTRIES))
    parser.add_argument('out', type=Path)
    parser.add_argument('--archive', type=Path, help='read a previously downloaded pinned registry archive')
    args = parser.parse_args()
    if not sys.flags.isolated:
        parser.error('run with python -I')
    if args.out.exists():
        parser.error('output file already exists')
    if args.archive and args.source not in PINNED_REGISTRIES:
        parser.error('--archive is available for the pinned registries')
    if args.source == 'shadcn':
        result = shadcn()
    elif args.source in PINNED_REGISTRIES:
        result = pinned_registry(args.source, args.archive)
    else:
        result = chanhdai() if args.source == 'chanhdai' else threeui()
    with tempfile.NamedTemporaryFile(dir=args.out.parent, delete=False) as stream:
        stage = Path(stream.name)
    try:
        stage.write_bytes(json.dumps(result, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
        os.link(stage, args.out)
    finally:
        stage.unlink()
    items = result['items']
    print(f"{args.out}: {len(items)} items / {sum(len(i['files']) for i in items)} file entries")


if __name__ == '__main__':
    try:
        main()
    except (KeyError, OSError, ValueError) as error:
        sys.exit(str(error))
