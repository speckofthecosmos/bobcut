"""Build the single-file mockup from its parts, in the order the code reads.

part1.html   page, styles and markup, up to the opening <script>
logic.js     sections 1-4: sources, model and pure operations, derivations, history
scenes.js    section 5: drawn stand-ins for video frames (simulated)
view_core.js sections 6-7: view and input
hiw.js       section 8: the optional How-it-works layer, start-up, test hooks
fonts/       Lato 400 and 700, Latin subset (SIL Open Font License, fonts/OFL-Lato.txt),
             embedded as data URIs at /*@LATO@*/ in part1.html so the file makes
             no outside requests. Used only by the Aura look.
"""
import base64, os, sys
here = os.path.dirname(os.path.abspath(__file__))
# Output: index.html at the repository root, or the path given as the first argument.
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', 'index.html')
PICTURES = ("\n/* =========================================================================\n"
            "   5. PICTURES (simulated): pure drawing functions of scene time. The real\n"
            "   app decodes frames from the files instead. No video anywhere.\n"
            "   ========================================================================= */\n")
read = lambda n: open(os.path.join(here, n)).read()
def lato():
    out = ['/* Lato (c) 2010-2011 tyPoland Lukasz Dziedzic, SIL Open Font License 1.1. Latin subset, 400 and 700. */']
    for w in (400, 700):
        b = base64.b64encode(open(os.path.join(here, 'fonts', f'lato-latin-{w}-normal.woff2'), 'rb').read()).decode()
        out.append(f"@font-face {{ font-family: 'Lato'; font-style: normal; font-weight: {w}; font-display: block; src: url(data:font/woff2;base64,{b}) format('woff2'); }}")
    return '\n'.join(out)
page = read('part1.html')
assert '/*@LATO@*/' in page
out = page.replace('/*@LATO@*/', lato()) + read('logic.js') + PICTURES + read('scenes.js') + read('view_core.js') + read('hiw.js')
open(OUT, 'w').write(out)
print(OUT, len(out))
