#!/usr/bin/env python3
"""Read official repository ZIP snapshots without extracting or running their contents."""

import argparse
import json
import re
import sys
from pathlib import PurePosixPath
from zipfile import ZipFile

SOURCES = {
    "uiverse-css": "uiverse-io/galaxy",
    "meraki-ui": "merakiuilabs/merakiui",
    "libraries-dev": "Jakubantalik/Libraries.dev",
    "amicro": "Subhan-code/Amicro--Micro-transitions-",
    "spectrumui": "arihantcodes/spectrum-ui",
    "uselayouts": "iurvish/uselayouts",
    "intentui": "irsyadadl/intentui",
    "ai-elements": "vercel/ai-elements",
}
SUPPORT_FILES = {
    "amicro": (
        "src/hooks/useCanvasSetup.ts", "src/hooks/useWebHaptics.ts", "src/utils/registryPreference.ts",
        "src/components/IconSwap.tsx", "src/components/morphing/AddToCartMorph.tsx",
        "src/components/morphing/DynamicIsland.tsx", "src/components/morphing/PlayPauseMorph.tsx",
        "src/components/morphing/SearchExpand.tsx", "src/components/morphing/ShapesHeartMorph.tsx",
        "src/components/morphing/keyframeMorphs.tsx",
    ),
    "spectrumui": ("components/ui/datetime-picker.tsx", "components/demo.tsx"),
    "intentui": ("src/lib/utils.ts", "src/components/icons/brand-discord-icon.tsx",
                 "src/components/icons/brand-laravel-icon.tsx", "src/components/icons/brand-x-icon.tsx",
                 "src/components/icons/brand-reactjs-icon.tsx", "src/components/icons/brand-typescript-icon.tsx",
                 "src/components/icons/brand-github-icon.tsx"),
    "uselayouts": tuple(f"registry/default/example/{name}.tsx" for name in (
        "curve-drawer-primitives", "curve-drawer-curve", "drawer-buttons-field", "drawer-buttons-drawer",
        "get-in-touch-button",
    )),
}
PACKAGES = ("border-beam", "liquid-gooey", "metal-fx", "thinking-orbs", "img-fx")
GALAXY_CATEGORIES = {
    "Buttons": "buttons-controls", "Cards": "cards-showcase", "Checkboxes": "buttons-controls",
    "Forms": "forms-inputs", "Inputs": "forms-inputs", "Notifications": "overlays-feedback",
    "Patterns": "backgrounds-fx", "Radio-buttons": "forms-inputs", "Toggle-switches": "buttons-controls",
    "Tooltips": "overlays-feedback", "loaders": "overlays-feedback",
}


def file_entry(path, text, kind):
    return {"path": path, "type": f"registry:{kind}", "content": text}


def human_title(value):
    return re.sub(r"[-_]+", " ", value).strip().title()


def prepare(archive, source, revision):
    repository = SOURCES[source]
    entries = {}
    with ZipFile(archive) as src:
        if src.comment and src.comment != revision.encode("ascii"):
            raise ValueError("ZIP comment does not match the pinned commit")
        root = None
        for member in src.infolist():
            if member.is_dir():
                continue
            full = PurePosixPath(member.filename)
            if full.is_absolute() or ".." in full.parts or "\\" in member.filename or len(full.parts) < 2:
                raise ValueError(f"Unexpected path in archive: {member.filename}")
            if root is None:
                root = full.parts[0]
            if full.parts[0] != root or root.rsplit("-", 1)[-1] not in (revision, revision[:7]):
                raise ValueError(f"Archive root does not match pinned revision: {full.parts[0]}")
            logical = PurePosixPath(*full.parts[1:]).as_posix()
            if logical in entries:
                raise ValueError(f"Duplicate path in archive: {logical}")
            entries[logical] = member

        def read(path):
            member = entries[path]
            if member.file_size > 5_000_000:
                raise ValueError(f"Selected source file exceeds size limit: {path}")
            return src.read(member).decode("utf-8")

        def mit(path):
            notice = read(path)
            if "Permission is hereby granted" not in notice or re.search(r"Commons Clause|not redistribute", notice, re.I):
                raise ValueError(f"Expected a permissive MIT notice in {path}")
            return notice

        items = []
        if source == "uiverse-css":
            license_text = mit("LICENSE")
            for name in sorted(entries):
                p = PurePosixPath(name)
                if p.suffix != ".html" or len(p.parts) != 2:
                    continue
                category = GALAXY_CATEGORIES.get(p.parent.name, "ui-primitives")
                slug = f"{p.parent.name.lower()}-{p.stem.lower()}"
                items.append({
                    "name": slug, "title": human_title(p.stem), "type": "registry:component", "category": category,
                    "description": f"Uiverse / Galaxy · {p.parent.name}",
                    "files": [file_entry(name, read(name), "component")],
                    "sourceUrl": f"https://github.com/{repository}/blob/{revision}/{name}",
                })
        elif source == "meraki-ui":
            license_text = mit("LICENSE")
            for name in sorted(entries):
                p = PurePosixPath(name)
                if p.suffix != ".html" or len(p.parts) != 3 or p.parts[0] != "components":
                    continue
                items.append({
                    "name": f"{p.parent.name}-{p.stem}", "title": f"{human_title(p.parent.name)} · {human_title(p.stem)}",
                    "type": "registry:component", "description": f"Meraki UI Tailwind HTML · {p.parent.name}",
                    "files": [file_entry(name, read(name), "component")],
                    "sourceUrl": f"https://github.com/{repository}/blob/{revision}/{name}",
                })
        elif source == "libraries-dev":
            notices = []
            for package in PACKAGES:
                root = f"packages/{package}"
                notice = mit(f"{root}/LICENSE")
                notices.append(f"{package}\n{'=' * len(package)}\n{notice}")
                manifest = json.loads(read(f"{root}/package.json"))
                files = [file_entry(f"{root}/package.json", read(f"{root}/package.json"), "lib")]
                files += [file_entry(name, read(name), "style" if name.endswith(".css") else "file")
                          for name in sorted(entries) if name.startswith(f"{root}/src/")
                          and not PurePosixPath(name).name.startswith(".")]
                if not any(file["path"].endswith(".tsx") for file in files):
                    raise ValueError(f"No React source files for {package}")
                items.append({
                    "name": package, "title": human_title(package), "type": "registry:component",
                    "description": manifest.get("description") or f"Libraries.dev · {package}",
                    "dependencies": sorted(set(manifest.get("dependencies", {})) | set(manifest.get("peerDependencies", {}))),
                    "files": files, "sourceUrl": f"https://github.com/{repository}/tree/{revision}/{root}",
                })
            license_text = "\n\n".join(notices)
        elif source == "ai-elements":
            license_text = read("LICENSE")
            if "Licensed under the Apache License, Version 2.0" not in license_text:
                raise ValueError("Expected AI Elements' Apache-2.0 notice")
            root = "packages/elements"
            manifest = json.loads(read(f"{root}/package.json"))
            support = [name for name in sorted(entries) if name.startswith("packages/shadcn-ui/")
                       and PurePosixPath(name).suffix in {".ts", ".tsx", ".json", ".css"}]
            items.append({
                "name": "workspace-support", "title": "AI Elements workspace source", "type": "registry:lib",
                "sourceOnly": True,
                "files": [file_entry(name, read(name), "lib") for name in [f"{root}/package.json", *support]],
                "sourceUrl": f"https://github.com/{repository}/tree/{revision}/packages/shadcn-ui",
            })
            for name in sorted(entries):
                if not re.fullmatch(r"packages/elements/src/[a-z0-9-]+\.tsx", name):
                    continue
                content = read(name)
                imports = set(re.findall(r'''\b(?:from|import)\s+["']([^"']+)["']''', content))
                dependencies = [dep for dep in manifest["dependencies"] if not dep.startswith("@repo/")
                                and any(spec == dep or spec.startswith(dep + "/") for spec in imports)]
                registry_deps = sorted(spec.removeprefix("@repo/elements/") for spec in imports
                                       if spec.startswith("@repo/elements/"))
                if any(spec.startswith("@repo/shadcn-ui/") for spec in imports):
                    registry_deps.append("workspace-support")
                slug = PurePosixPath(name).stem
                items.append({
                    "name": slug, "title": human_title(slug), "type": "registry:component",
                    "dependencies": dependencies, "registryDependencies": registry_deps,
                    "files": [file_entry(name, content, "component")],
                    "sourceUrl": f"https://github.com/{repository}/blob/{revision}/{name}",
                })
        else:
            if source == "spectrumui":
                license_text = read("LICENSE")
                if not all(term in license_text for term in ("Apache License", "Version 2.0")):
                    raise ValueError("Expected Spectrum UI's Apache-2.0 notice")
            else:
                license_text = mit("LICENSE")
            if "NOTICE" in entries:
                license_text += "\n\n" + read("NOTICE")
            items.append({
                "name": "upstream-support", "title": "Upstream support files", "type": "registry:lib",
                "sourceOnly": True,
                "description": "Original repository files imported by published registry components.",
                "files": [file_entry(name, read(name), "lib") for name in SUPPORT_FILES[source]],
                "sourceUrl": f"https://github.com/{repository}/tree/{revision}",
            })
    if not items:
        raise ValueError(f"No component source files selected: {source}")
    return {"schemaVersion": 1, "sourceId": source, "repository": repository, "revision": revision,
            "scope": "support" if source in SUPPORT_FILES else "components",
            "licenseText": license_text, "items": items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=SOURCES)
    parser.add_argument("revision", help="Exact GitHub commit SHA")
    parser.add_argument("archive", help="Path to a verified official GitHub ZIP archive")
    parser.add_argument("out", help="New JSON file; will not overwrite")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-f0-9]{40}", args.revision):
        parser.error("revision must be a full lowercase commit SHA")
    result = prepare(args.archive, args.source, args.revision)
    with open(args.out, "x", encoding="utf-8", newline="\n") as out:
        json.dump(result, out, ensure_ascii=False)
    print(f"{args.source}: {len(result['items'])} items / {sum(len(item['files']) for item in result['items'])} files")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, OSError, ValueError) as error:
        sys.exit(str(error))
