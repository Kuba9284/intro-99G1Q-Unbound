import os
from fontTools.ttLib import TTFont
from fontTools.merge import Merger
from fontTools.ttLib.removeOverlaps import removeOverlaps
os.makedirs('assets/fonts', exist_ok=True)
for fam, w in [('cinzel',700), ('playfair-display',700), ('bebas-neue',400), ('montserrat',600), ('bodoni-moda',700)]:
    parts=[]
    for sub in ['latin','extra' if False else 'latin-ext']:
        src=f'node_modules/@fontsource/{fam}/files/{fam}-{sub}-{w}-normal.woff2'
        f=TTFont(src); f.flavor=None
        p=f'/tmp/{fam}-{sub}.ttf'; f.save(p); parts.append(p)
    out=f'assets/fonts/{fam}.ttf'
    try:
        m=Merger().merge(parts); m.save(out); note='latin+ext'
    except Exception as e:
        TTFont(parts[0]).save(out); note='latin only: '+str(e)[:80]
    if fam == 'playfair-display':   # reserved font name (OFL): a modified copy needs another name
        n = TTFont(out)
        for r in n['name'].names:
            if r.nameID in (1, 3, 4, 6, 16, 18): r.string = 'IntroSerif' if r.nameID == 6 else 'Intro Serif'
        n.save(out)
    # merge overlapping contours, otherwise extrusion reads a stroke (e.g. in Ł) as a hole
    t=TTFont(out); removeOverlaps(t); t.save(out); cmap=t.getBestCmap()
    print(fam, os.path.getsize(out), note, 'polish:', all(ord(c) in cmap for c in 'ĄĆĘŁŃÓŚŹŻąćęłńóśźż'))
