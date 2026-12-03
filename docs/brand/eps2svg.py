"""Convert the Illustrator EPS logo files to SVG (fills only, which is all the logos use).

    python docs/brand/eps2svg.py "<folder with .eps files>" docs/brand/logo

Illustrator writes each shape as mo/li/cv/cp path operators followed by a cmyk (or spot sep)
color and f (fill). The page is already flipped (1 -1 scale), so coordinates are SVG y-down.
"""
import os
import re
import sys

SPOT = {'PANTONE 7685 C': '#1D4F91'}
NUM = re.compile(r'-?(?:\d+\.?\d*|\.\d+)')


def cmyk_hex(c, m, y, k):
    return '#%02X%02X%02X' % tuple(round(255 * (1 - v) * (1 - k)) for v in (c, m, y))


def convert(src):
    d = open(src, 'rb').read().decode('latin1')
    w, h = map(float, re.search(r'%%HiResBoundingBox: [\d.]+ [\d.]+ ([\d.]+) ([\d.]+)', d).groups())
    body = d[d.index('%%EndPageSetup'):]
    body = body[:body.index('%%PageTrailer')] if '%%PageTrailer' in body else body
    spot = re.search(r'/Name \(([^)]+)\)', body)
    stack, path, color, shapes, in_clip_setup = [], [], '#000000', [], True
    for tok in re.findall(r'-?(?:\d+\.?\d*|\.\d+)|[A-Za-z_@]+', body):
        if NUM.fullmatch(tok):
            stack.append(float(tok))
            continue
        f = lambda v: ('%.3f' % v).rstrip('0').rstrip('.')
        need = {'mo': 2, 'li': 2, 'cv': 6, 'cmyk': 4}.get(tok, 0)
        if len(stack) < need:  # an operator name used elsewhere (e.g. inside a procset): ignore
            stack = []
            continue
        if tok == 'mo':
            path.append('M%s %s' % (f(stack[-2]), f(stack[-1])))
        elif tok == 'li':
            path.append('L%s %s' % (f(stack[-2]), f(stack[-1])))
        elif tok == 'cv':
            path.append('C' + ' '.join(f(v) for v in stack[-6:]))
        elif tok == 'cp':
            path.append('Z')
        elif tok == 'clp':  # the artboard clip: drop it
            path = []
        elif tok == 'cmyk':
            color = cmyk_hex(*stack[-4:])
        elif tok == 'sep':
            name = spot.group(1) if spot else ''
            color = SPOT.get(name, '#1D4F91')
        elif tok in ('f', 'ef'):
            rule = ' fill-rule="evenodd"' if tok == 'ef' else ''
            shapes.append('<path fill="%s"%s d="%s"/>' % (color, rule, ''.join(path)))
            path = []
        elif tok == 'np':
            path = []
        if tok not in ('true', 'false'):
            stack = [] if not NUM.fullmatch(tok) else stack
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %s %s" width="%s" height="%s">\n%s\n</svg>\n'
            % (w, h, w, h, '\n'.join(shapes)), len(shapes))


if __name__ == '__main__':
    src_dir, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    for name in sorted(os.listdir(src_dir)):
        if name.lower().endswith('.eps'):
            svg, n = convert(os.path.join(src_dir, name))
            out = re.sub(r'[^a-z0-9]+', '-', name[:-4].lower()).strip('-') + '.svg'
            open(os.path.join(out_dir, out), 'w').write(svg)
            print(out, n, 'shapes')
