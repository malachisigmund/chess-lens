"""Build Chess Lens into one self-contained index.html.

    python3 build.py

Reads src/ and writes index.html in the repo root (what GitHub Pages serves).
Edit the files in src/, never index.html directly: it is overwritten on every build.

The engine files in engine/ are committed and are left alone, unless the npm package
stockfish@19.0.1 is installed next to this file (npm install stockfish@19.0.1),
in which case they are regenerated from it.
"""
import os, shutil

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')


def read(name):
    with open(os.path.join(SRC, name), encoding='utf-8') as f:
        return f.read()


libs = '\n'.join(read(n) for n in ('chess.global.js', 'core.js', 'core2.js', 'core3.js', 'coaches.js', 'explain.js', 'reason.js', 'principles.js', 'minds.js'))
# coach.js shares app.js's block scope: insert it before app.js's final "init();" inside the block
_app = read('app.js'); _cut = _app.rstrip().rfind('init();')
assert _cut > 0, 'app.js no longer ends with init(); inside its block'
app = _app[:_cut] + read('coach.js') + '\n' + read('play.js') + '\n' + read('review.js') + '\n' + _app[_cut:]
for name, code in (('libs', libs), ('app', app)):
    assert '</script' not in code.lower(), name + ' contains a closing script tag'
html = (read('index.src.html')
        .replace('/*PIECES*/', read('pieces.css'))
        .replace('<script>/*LIBS*/</script>', '<script>\n' + libs + '\n</script>')
        .replace('<script>/*APP*/</script>', '<script>\n' + app + '\n</script>'))
for placeholder in ('/*PIECES*/', '/*LIBS*/', '/*APP*/'):
    assert placeholder not in html, 'placeholder left in page: ' + placeholder
with open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8') as f:
    f.write(html)
print('built index.html,', len(html.encode('utf-8')), 'bytes')

NM = os.path.join(ROOT, 'node_modules', 'stockfish')
if os.path.isdir(NM):
    ENG = os.path.join(ROOT, 'engine')
    os.makedirs(ENG, exist_ok=True)
    with open(os.path.join(NM, 'bin', 'stockfish-19-lite-single.js'), encoding='utf-8') as f:
        js = f.read()
    old = 'return WebAssembly.instantiateStreaming(t,e)}'
    assert js.count(old) == 1, 'stockfish build changed: patch point not found'
    js = js.replace(old, 'return t.arrayBuffer().then(function(b){return WebAssembly.instantiate(b,e)})}')
    with open(os.path.join(ENG, 'sf19-lite.js'), 'w', encoding='utf-8') as f:
        f.write('/* Stockfish 19 lite (single-threaded WebAssembly) from stockfish.js 19.0.1 by Nathan Rugg (https://github.com/nmrugg/stockfish.js), Stockfish by the Stockfish developers (https://github.com/official-stockfish/Stockfish). GPLv3, see COPYING.txt. Modified by Chess Lens: the .wasm is compiled from an ArrayBuffer instead of a stream, so a wrong MIME type on the host cannot break it. */\n' + js)
    shutil.copy(os.path.join(NM, 'bin', 'stockfish-19-lite-single.wasm'), os.path.join(ENG, 'sf19-lite.wasm'))
    shutil.copy(os.path.join(NM, 'bin', 'stockfish-19-asm.js'), os.path.join(ENG, 'sf19-asm.js'))
    shutil.copy(os.path.join(NM, 'Copying.txt'), os.path.join(ENG, 'COPYING.txt'))
    print('regenerated engine/ from node_modules/stockfish')
