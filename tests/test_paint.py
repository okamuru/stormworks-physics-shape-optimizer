"""Paint-only export regressions with synthetic inputs and no physics search."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from swphysics.paint import save_paint_copy


class PaintCopyTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        directory = Path(tmp.name)
        self.defs = directory / "defs"
        self.defs.mkdir()
        surfaces = "".join(
            f'<surface orientation="{n}" shape="1"><position/></surface>'
            for n in (4, 5, 2, 3, 1, 0)
        )
        (self.defs / "01_block.xml").write_text(
            '<definition type="0"><voxels><voxel flags="1"><position/></voxel></voxels>'
            f"<surfaces>{surfaces}</surfaces></definition>"
        )
        self.source = directory / "input.xml"
        self.out = directory / "out.xml"
        self.body = (
            b'<body><components><c><o r="1,0,0,0,1,0,0,0,1" bc="AAAAAA" sc="6,1,2,3,4,5,ABCDEF">'
            b'<vp/></o></c><c><o sc="6"><vp x="1"/></o></c>'
            b'<c d="unknown"><o sc="6,1,2,3,4,5,ABCDEF"><vp x="5"/></o></c></components></body>'
        )
        self.data = (
            b'<?xml version="1.0"?><vehicle data_version="3"><authors/>\r\n<bodies>'
            + self.body * 2
            + b"</bodies><logic_node_links/></vehicle>"
        )
        self.source.write_bytes(self.data)

    def save(self, **kwargs):
        return save_paint_copy(self.source, self.out, self.defs, **kwargs)

    def test_independent_copy(self):
        with patch("swphysics.app_service.analyze_vehicle", side_effect=AssertionError):
            result = self.save(excluded_bodies=[1])
        self.assertEqual(result.stats.saved_bytes, 5)
        self.assertEqual(self.source.read_bytes(), self.data)
        self.assertEqual(self.out.read_bytes(), self.data.replace(b"ABCDEF", b"x", 1))
        self.save(excluded_bodies=[0, 1], force=True)
        self.assertEqual(self.out.read_bytes(), self.data)

    def test_opaque_bin_copied(self):
        package = self.source.with_suffix("")
        package.mkdir()
        files = {"unknown.bin": b"opaque", "d.BIN": b"second", "x.BiN": b"third"}
        for name, content in files.items():
            (package / name).write_bytes(content)
        (package / "._metadata.BIN").write_bytes(b"ignore")
        result = self.save()
        self.assertEqual(
            {p.name: p.read_bytes() for p in result.package.output_root.iterdir()}, files
        )
        self.assertEqual(self.source.read_bytes(), self.data)

    def test_wrong_source_or_selection(self):
        with self.assertRaises(ValueError):
            self.save(source_sha256="stale")
        with self.assertRaises(ValueError):
            self.save(excluded_bodies=[2])
        with self.assertRaises(ValueError):
            save_paint_copy(self.source, self.source, self.defs, force=True)
        self.assertEqual(self.source.read_bytes(), self.data)
        self.assertFalse(self.out.exists())

    def test_unsupported_definition_preserves_data(self):
        (self.defs / "01_block.xml").write_bytes(b"<definition/>")
        self.save()
        self.assertEqual(self.out.read_bytes(), self.data)
