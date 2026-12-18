"""Exercise the actual Java exporter with float and double workbook columns."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
ESON = ROOT.parent / 'doc/eson'


class NegativeFractionExportTest(unittest.TestCase):
    def test_float_and_double_preserve_negative_and_positive_fractions(self):
        self.assertTrue(ESON.is_dir(), f'Missing eSon dependencies under {ESON}')
        values = [-0.1, -1.5, -2, 0.125]
        with tempfile.TemporaryDirectory() as directory:
            stage = Path(directory)
            book = stage / 'precision.xlsx'
            workbook = Workbook()
            sheet = workbook.active
            for row in [
                ['precision.json'], [1, 1, 1], ['编号', '单精度', '双精度'],
                ['编号', '小数', '小数'], ['id', 'single', 'precise'], ['int', 'float', 'double'],
            ]:
                sheet.append(row)
            for index, value in enumerate(values, 1):
                sheet.append([index, value, value])
            workbook.save(book)
            workbook.close()
            classes = stage / 'classes'
            classes.mkdir()
            classpath = os.pathsep.join(str(ESON / name / '*') for name in ('lib', 'lib64'))
            subprocess.run(['javac', '--release', '8', '-encoding', 'UTF-8', '-cp', classpath,
                            '-d', str(classes), str(ROOT / 'tools/config/EsonCli.java')], check=True)
            destination = stage / 'output'
            subprocess.run(['java', '-Dfile.encoding=UTF-8', '-cp', str(classes) + os.pathsep + classpath,
                            'EsonCli', str(book), str(destination)], check=True)
            for side in ['client', 'sever']:
                with self.subTest(side=side):
                    rows = json.loads((destination / side / 'precision.json').read_text(encoding='utf-8'))
                    self.assertEqual(len(rows), len(values))
                    for index, (row, value) in enumerate(zip(rows, values), 1):
                        self.assertEqual(set(row), {'id', 'single', 'precise'})
                        self.assertEqual(row['id'], index)
                        for field in ('single', 'precise'):
                            self.assertIn(type(row[field]), (int, float))
                            self.assertEqual(row[field], value, (side, index, field))


if __name__ == '__main__':
    unittest.main()
