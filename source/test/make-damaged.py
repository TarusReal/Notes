# Unusual PDFs for review.js: damaged ones that other readers still open, one with a password, one with a huge page.
import re, subprocess, sys
src = sys.argv[1]
subprocess.run(['qpdf', '--object-streams=disable', src, '/tmp/r-t.pdf'], check=True)
t = open('/tmp/r-t.pdf', 'rb').read()
open('/tmp/r-junk.pdf', 'wb').write(b'garbage line\n' + t)
open('/tmp/r-xref.pdf', 'wb').write(re.sub(rb'startxref\s+\d+', b'startxref\n77', t))
open('/tmp/r-noxref.pdf', 'wb').write(re.sub(rb'startxref\s+\d+\s+%%EOF\s*$', b'', t))
subprocess.run(['qpdf', '--encrypt', 'secret', 'owner', '256', '--', src, '/tmp/r-pw.pdf'], check=True)
s = b'0 0 1 rg 0 0 5000 7000 re f'
objs = [b'<</Type/Catalog/Pages 2 0 R>>', b'<</Type/Pages/Kids[3 0 R]/Count 1>>',
        b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 5000 7000]/Contents 4 0 R/Resources<<>>>>',
        b'<</Length %d>>stream\n' % len(s) + s + b'\nendstream']
o, off = b'%PDF-1.4\n', []
for i, x in enumerate(objs):
    off.append(len(o)); o += b'%d 0 obj\n' % (i + 1) + x + b'\nendobj\n'
p = len(o)
o += b'xref\n0 5\n0000000000 65535 f \n' + b''.join(b'%010d 00000 n \n' % a for a in off) + b'trailer<</Size 5/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n' % p
open('/tmp/r-huge.pdf', 'wb').write(o)
