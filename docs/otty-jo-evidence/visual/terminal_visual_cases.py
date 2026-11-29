"""Show a published Otty demo as an identical byte stream to either GUI test terminal."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parent
supported={'true-color','256color','styles','text-style','font-blending','emoji','ligature','cjk','rtl','unicode','box-drawing','nerd-font','kitty-image','iterm-image','sixel-image'}
if not sys.stdout.isatty() or len(sys.argv)!=2 or sys.argv[1] not in supported:
    raise SystemExit('usage: python3 terminal_visual_cases.py CASE\n'+', '.join(sorted(supported)))
which=sys.argv[1]
bank=root/'official-visual-fixtures'
bank.mkdir(exist_ok=True)
payload=bank/(which+'.bin')
if not payload.exists():
    scratch=Path(tempfile.mkdtemp(prefix='prepare-',dir=bank))
    cmd=['/usr/bin/sandbox-exec','-D','ONLY='+str(scratch),'-p',
         '(version 1) (allow default) (deny network*) (deny file-write*) (allow file-write* (subpath (param "ONLY"))) (deny process-fork)',
         '/Applications/Otty.app/Contents/MacOS/otty-cli','--socket',str(scratch/'no.sock'),'--config-file',str(scratch/'config.toml'),'features','try',which]
    run=subprocess.run(cmd,env={'HOME':str(scratch),'TMPDIR':str(scratch),'XDG_CONFIG_HOME':str(scratch),'LANG':'en_US.UTF-8','TERM':'xterm-256color','PATH':'/usr/bin:/bin'},
                       cwd=scratch,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15)
    if run.returncode or not run.stdout or len(run.stdout)>1000000:
        raise SystemExit('SKIP demo generation failed or unsuitable for the capture fixture: rc='+str(run.returncode))
    if b'\x1b]52;' in run.stdout:
        raise SystemExit('SKIP clipboard demo behavior excluded')
    try:
        with payload.open('xb') as f:f.write(run.stdout)
    except FileExistsError:pass
data=payload.read_bytes()
print('QA_VISUAL',which,'length',len(data),'sha256',hashlib.sha256(data).hexdigest()[:16],flush=True)
sys.stdout.buffer.write(data+b'\x1b[0m\n');sys.stdout.buffer.flush()
print('QA_VISUAL_END',which,flush=True)
