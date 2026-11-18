#!/usr/bin/env python3
"""Stream every platform pack to the Rust validator; writes no profile files."""
import json
from query import ROOT, catalog, export_pack

if __name__ == '__main__':
    for row in catalog():
        package = json.loads((ROOT / row['path']).read_text())
        for platform in package['configs']:
            print(json.dumps(export_pack(package, platform), ensure_ascii=False))
