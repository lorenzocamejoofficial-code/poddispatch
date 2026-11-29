#!/usr/bin/env python3
"""Generate the parallel GA editor/export schema from vendored 3.5.0 XSDs only.
Reuses the existing schema generator without writing any certified files.
"""
from pathlib import Path
root = Path(__file__).resolve().parents[2]
source = (root / 'scripts/nemsis/gen-ems-schema.py').read_text()
source = source.replace('"tests/nemsis/xsd"', '"tests/nemsis/xsd-3.5.0"')
source = source.replace('docs = {', 'present |= set(re.findall(r\'name="([A-Za-z][\\w.]*)"\', "".join(open(f).read() for f in glob.glob(os.path.join(XSD, "*.xsd")))))\n\ndocs = {')
start = source.index('CUSTOM = [')
end = source.index('\nout = [', start)
source = source[:start] + source[end:]
source = source.replace('s["min"] = 1', 's["min"] = s.get("min", 0)')
source = source.replace('src/lib/nemsis/ems-schema.generated.ts', 'src/lib/nemsis/ga/schema.generated.ts')
source = source.replace('3.5.1', '3.5.0').replace('scripts/nemsis/gen-ems-schema.py', 'scripts/nemsis/gen-ga-schema.py')
source = source.replace('./dem-schema', '../dem-schema')
exec(compile(source, str(root / 'scripts/nemsis/gen-ems-schema.py'), 'exec'), {'__file__': str(root / 'scripts/nemsis/gen-ems-schema.py')})
