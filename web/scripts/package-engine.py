"""Build the browser payload from an explicit list of application source files."""
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile
import json
import os

WEB = Path(__file__).resolve().parents[1]
REPO = WEB.parent
MODULES = ('__init__', 'app_service', 'component_package', 'definitions', 'exact_optimizer',
           'flood_fill', 'flood_surface_observations', 'geometry', 'model', 'native_inputs',
           'native_merge', 'non_cube_data', 'optimizer', 'partition', 'physics_support',
           'paint', 'paint_affine', 'paint_mods', 'paint_surfaces',
           'portable_merge', 'rotations', 'runtime_f2', 'source_preserving_xml',
           'surface_flood_fill', 'surface_graph', 'surface_model', 'vehicle', 'viewer')
SOURCES = ['swphysics/' + name + '.py' for name in MODULES] + [
    'analysis/surface_table_build_24749959.json',
    'analysis/surface_resolution_build_24749959.json', 'LICENSE',
    'LICENSES/MIT.txt', 'LICENSES/APACHE-2.0.txt', 'LICENSES/RUST-COPYRIGHT.html']
cached = WEB / 'engine-source'
# Web and desktop may ship separately. Never mix an incomplete desktop tree
# with the known-good Web sources or their matching WebAssembly module.
shared = SOURCES + ['native_core/src/lib.rs', 'native_core/Cargo.toml', 'native_core/Cargo.lock']
use_shared = not os.environ.get('SPSO_USE_CACHED_ENGINE') and all(
    (REPO / name).is_file() for name in shared
)
if use_shared:
    for name in shared:
        destination = cached / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / name, destination)

runtime = WEB / 'public' / 'runtime'
runtime.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(runtime / 'spso-engine.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for name in SOURCES:
        archive.write(cached / name, name)
    for name in ('web_api.py', 'web_native.py'):
        archive.write(WEB / 'engine' / name, name)

artifact = REPO / 'native_core/target/wasm32-unknown-unknown/release/swphysics_native.wasm'
if use_shared and artifact.is_file():
    shutil.copy2(artifact, runtime / 'swphysics_native.wasm')
if not (runtime / 'swphysics_native.wasm').is_file():
    raise SystemExit('Build the Rust wasm32-unknown-unknown target before packaging.')

pyodide = WEB / 'node_modules' / 'pyodide'
for name in ('pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'):
    shutil.copy2(pyodide / name, runtime / name)
shutil.copy2(cached / 'LICENSE', WEB / 'public' / 'LICENSE.txt')
shutil.copy2(WEB / 'THIRD_PARTY_NOTICES.md', WEB / 'public' / 'THIRD_PARTY_NOTICES.txt')
print('Browser runtime:', sum(f.stat().st_size for f in runtime.iterdir()), 'bytes')

# License notices for the installed dependencies; no game data is copied.
licenses = WEB / 'public' / 'licenses'
licenses.mkdir(exist_ok=True)
for item in (cached / 'LICENSES').iterdir():
    shutil.copy2(item, licenses / item.name)
lock = json.loads((WEB / 'package-lock.json').read_text())
notices = []
for relative, metadata in lock['packages'].items():
    if not relative.startswith('node_modules/'):
        continue
    package = WEB / relative
    name = relative.removeprefix('node_modules/')
    notices.append(f"{name} {metadata.get('version', '')}: {metadata.get('license', 'See package source')}\n")
    if not package.is_dir():
        continue
    for item in package.iterdir():
        if item.is_file() and item.name.lower().startswith(('license', 'copying', 'copyright', 'notice')):
            shutil.copy2(item, licenses / (name.replace('/', '_') + '_' + item.name))
(licenses / 'DEPENDENCIES.txt').write_text(''.join(notices))

# GPL corresponding application source, including the shared Rust/Python core.
with zipfile.ZipFile(WEB / 'public' / 'source.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for folder in ('app', 'components', 'hooks', 'lib', 'engine', 'engine-source', 'scripts'):
        for item in sorted((WEB / folder).rglob('*')):
            if item.is_file() and '__pycache__' not in item.parts and 'target' not in item.parts:
                archive.write(item, 'spso-web/' + item.relative_to(WEB).as_posix())
    for item in WEB.iterdir():
        if item.is_file() and (item.suffix in ('.json', '.ts', '.md', '.toml') or item.name == '.gitignore'):
            archive.write(item, 'spso-web/' + item.name)
    for item in (WEB / 'public').iterdir():
        if item.is_file() and item.suffix in ('.mjs', '.svg', '.txt', '.png', '.ico'):
            archive.write(item, 'spso-web/public/' + item.name)
    for item in licenses.iterdir():
        if item.is_file():
            archive.write(item, 'spso-web/public/licenses/' + item.name)
    archive.write(runtime / 'swphysics_native.wasm', 'spso-web/public/runtime/swphysics_native.wasm')
