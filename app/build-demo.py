#!/usr/bin/env python3
"""Generate the prospect demo pages from index.html:
  app/demo-attract.html  (集客ver, opens on 成果レポート)
  app/demo-recruit.html  (採用ver, opens on 成果レポート)
DEMO mode = fictional sample data only (3 months run + targets to month 6), no cloud sync,
no invoice / payroll / editor / account-link pages. Publish each as its own artifact WITHOUT
capabilities, so a prospect never sees real client data."""
import pathlib
here = pathlib.Path(__file__).parent
src = (here / 'index.html').read_text(encoding='utf-8')
assert src.count('const DEMO = false;') == 1 and src.count('const DEMO_START = null;') == 1
for ver, name in (('attract', '集客'), ('recruit', '採用')):
    s = src.replace('const DEMO = false;', 'const DEMO = true;')
    s = s.replace('const DEMO_START = null;', "const DEMO_START = { view: 'report', ver: '%s' };" % ver)
    s = s.replace('</title>', ' サンプル（%s）</title>' % name, 1)
    out = here / ('demo-%s.html' % ver)
    out.write_text(s, encoding='utf-8')
    print('wrote', out)
