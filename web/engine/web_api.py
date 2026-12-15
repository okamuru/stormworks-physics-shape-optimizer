"""File-only application boundary; all paths live in the browser's MEMFS."""
import gc
import json
import shutil
import time
import zipfile
from io import BytesIO
from pathlib import Path
import xml.etree.ElementTree as ET

from web_native import install
install()

from swphysics.app_service import analyze_vehicle, apply_manual_body_exclusions, save_analyzed_vehicle_copy
from swphysics.viewer import stormworks_preview_mesh
from swphysics.paint import save_paint_copy
from swphysics.definitions import component_bin_files

ROOT = Path('/spso-data')
DEFINITIONS = ROOT / 'definitions'
WORK = ROOT / 'work'
for directory in (DEFINITIONS, WORK):
    directory.mkdir(parents=True, exist_ok=True)
_analysis = None


def safe_name(name):
    if not name or '/' in name or '\\' in name or name in ('.', '..') or '\x00' in name:
        raise ValueError('Invalid file name')
    return name


def reset_work():
    global _analysis
    _analysis = None
    shutil.rmtree(WORK)
    WORK.mkdir()
    gc.collect()


def clear_definitions():
    shutil.rmtree(DEFINITIONS)
    DEFINITIONS.mkdir()


def import_definitions_zip(path):
    """Import selected local files without extracting arbitrary archive paths."""
    count = 0
    with zipfile.ZipFile(path) as archive:
        members = [m for m in archive.infolist() if not m.is_dir()
                   and m.filename.lower().endswith('.xml')
                   and '__MACOSX' not in m.filename.split('/')
                   and not Path(m.filename).name.startswith('._')]
        if sum(m.file_size for m in members) > 256 * 1024 * 1024:
            raise ValueError('Definitions ZIP exceeds 256 MiB when expanded')
        seen = set()
        for member in members:
            name = safe_name(Path(member.filename).name)
            if name in seen:
                raise ValueError('Duplicate definition filename: ' + name)
            seen.add(name)
            (DEFINITIONS / name).write_bytes(archive.read(member))
            count += 1
    return count


def make_demo():
    """Small original sample, not a redistributed game definition or vehicle."""
    reset_work()
    target = WORK / 'demo-definitions'
    target.mkdir()
    definition = ET.Element('definition', {'name': 'Demo cube', 'type': '0'})
    paint = ET.SubElement(definition, 'surfaces')
    for orientation in (4, 5, 2, 3, 1, 0):
        face = ET.SubElement(paint, 'surface', {'orientation': str(orientation), 'shape': '1'})
        ET.SubElement(face, 'position')
    voxel = ET.SubElement(ET.SubElement(definition, 'voxels'), 'voxel', {'flags': '1'})
    ET.SubElement(voxel, 'position')
    surfaces = ET.SubElement(definition, 'buoyancy_surfaces')
    for orientation in range(6):
        face = ET.SubElement(surfaces, 'surface', {'orientation': str(orientation), 'shape': '1'})
        ET.SubElement(face, 'position')
    ET.ElementTree(definition).write(target / '01_block.xml', encoding='utf-8')
    ET.ElementTree(definition).write('/engine/demo-cube.xml', encoding='utf-8')
    vehicle = ET.Element('vehicle', {'data_version': '3'})
    body = ET.SubElement(ET.SubElement(vehicle, 'bodies'), 'body', {'unique_id': '1'})
    components = ET.SubElement(body, 'components')
    # A three-cell stem with two overhanging layers, deliberately ordered by layer.
    for x, y, z in ((0,0,0), (1,0,0), (2,0,0), (0,1,0), (0,2,0), (0,2,1), (0,3,0)):
        obj = ET.SubElement(ET.SubElement(components, 'c', {'d': '01_block'}), 'o', {'r': '1,0,0,0,1,0,0,0,1'})
        obj.set('sc', '6,DBD3,DBD3,DBD3,DBD3,182444,182444')
        ET.SubElement(obj, 'vp', {'x': str(x), 'y': str(y), 'z': str(z)})
    ET.ElementTree(vehicle).write(WORK / 'demo.xml', encoding='utf-8', xml_declaration=True)
    return str(target)


def _mesh_data(meshes):
    return [{'vertices': mesh.vertices, 'faces': mesh.faces}
            for mesh in map(stormworks_preview_mesh, meshes)]


def run_analysis(name, mode, progress, demo=False, max_evaluations=None):
    global _analysis
    started = time.perf_counter()
    definition_path = WORK / 'demo-definitions' if demo else DEFINITIONS
    kwargs = {'search_mode': mode} if max_evaluations is None else {'max_evaluations': max_evaluations}
    _analysis = analyze_vehicle(WORK / safe_name(name), definition_path,
                               worker_count=1, progress_callback=progress, **kwargs)
    bodies = []
    for body in _analysis.bodies:
        bodies.append({
            'index': body.body_index, 'id': body.body_id,
            'components': body.component_count, 'voxels': body.physics_voxel_count,
            'current': body.current_shape_count, 'optimized': body.optimized_shape_count,
            'canOptimize': body.can_optimize, 'reason': body.reason,
            'protectedBody': body.protected_body,
            'fill': body.generated_fill_voxel_count,
            'excludedComponents': body.xml_edited_component_count,
            'flooderExcluded': body.flooder_prediction_excluded,
            'evaluations': body.evaluated_order_count,
            'beforeMeshes': _mesh_data(body.current_meshes),
            'afterMeshes': _mesh_data(body.optimized_meshes or body.current_meshes),
        })
    return json.dumps({'name': name, 'current': _analysis.current_shape_count,
                      'optimized': _analysis.optimized_shape_count,
                      'components': _analysis.component_count, 'bodies': bodies,
                      'canOptimize': _analysis.can_optimize, 'warnings': _analysis.warnings,
                      'seconds': time.perf_counter() - started}, separators=(',', ':'))


def export_copy(excluded_json):
    if _analysis is None:
        raise ValueError('Analyze a vehicle first')
    excluded = json.loads(excluded_json)
    effective = apply_manual_body_exclusions(_analysis, excluded)
    destination = WORK / (_analysis.vehicle_path.stem + '_optimized.xml')
    output = save_analyzed_vehicle_copy(effective, destination, force=True)
    return _package(destination, output.report.component_package_path)


def export_paint(name, excluded_json):
    source = WORK / safe_name(name)
    if _analysis is not None and source != _analysis.vehicle_path:
        raise ValueError('Vehicle selection changed')
    definitions = _analysis.definitions_path if _analysis else DEFINITIONS
    destination = WORK / (source.stem + '_paint.xml')
    output = save_paint_copy(
        source, destination, definitions, force=True,
        excluded_bodies=json.loads(excluded_json),
        source_sha256=_analysis.source_sha256 if _analysis else '',
    )
    package = output.package.output_root
    return json.dumps({
        'path': _package(destination, package if package.is_dir() else None),
        'saved': output.stats.saved_bytes, 'input': output.stats.input_bytes,
    })


def _package(destination, package):
    if package is not None:
        archive_path = destination.with_suffix('.zip')
        with zipfile.ZipFile(archive_path, 'w', zipfile.ZIP_DEFLATED) as archive:
            archive.write(destination, destination.name)
            for item in component_bin_files(package):
                archive.write(item, package.name + '/' + item.name)
        destination = archive_path
    return str(destination)
