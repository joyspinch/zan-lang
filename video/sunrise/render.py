"""Build and export the 9:16 music video. Run with Python 3.11+ from any directory."""
from base64 import b64encode
from pathlib import Path
import json
import subprocess
import sys

from playwright.sync_api import sync_playwright
from music import HERE, ROOT, BUILD, BPM, DURATION, arrange

OUT = HERE/'export'
FPS = 30


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def route_assets(route):
    name = route.request.url.split('localhost/',1)[1].split('?')[0]
    path = (ROOT/name).resolve()
    if path.is_file() and (path.is_relative_to(HERE) or path.is_relative_to(ROOT/'assets/brand')):
        route.fulfill(path=path)
    else:
        route.abort()


def pack(config):
    """Inline the player, illustrations and AAC file for offline playback."""
    html = (HERE/'index.html').read_text(encoding='utf-8')
    for name in ['cast.js','stage.js','film.js']:
        code = (HERE/name).read_text(encoding='utf-8')
        html = html.replace(f'<script src="{name}"></script>',f'<script>{code}</script>')
    def url(path, mime):
        data = b64encode((HERE/path).read_bytes()).decode('ascii')
        return f'data:{mime};base64,{data}'
    art = {k:url(v,'image/'+Path(v).suffix[1:]) for k,v in config['art'].items()}
    embedded = json.dumps(dict(config, art=art))
    html = html.replace('<script src="export/score.js"></script>',
                        f'<script>window.score={embedded}</script>')
    html = html.replace('export/FewLines.m4a',url('export/FewLines.m4a','audio/mp4'))
    (OUT/'FewLines.html').write_text(html, encoding='utf-8')


def build():
    BUILD.mkdir(parents=True,exist_ok=True)
    OUT.mkdir(exist_ok=True)
    if '--reuse-groove' not in sys.argv:
        run('pwsh','-File','scripts/build_gate.ps1','-Command',
            'build/zanc.exe video/sunrise/Groove.zan --auto-stdlib -o build/sunrise/groove.exe')
    art = {file.stem:'art/'+file.name for file in sorted((HERE/'art').glob('*.webp'))}
    art['logo'] = '../../assets/brand/logo/png/zan-logo-horizontal-985.png'
    config = dict(bpm=BPM, duration=DURATION, art=art, hits=arrange())
    (OUT/'score.js').write_text('window.score='+json.dumps(config,ensure_ascii=False),encoding='utf-8')
    run('ffmpeg','-v','error','-y','-i',BUILD/'mix.wav','-c:a','aac','-b:a','256k',
        '-metadata','title=就这几行！','-movflags','+faststart',OUT/'FewLines.m4a')
    pack(config)
    if '--preview' in sys.argv:
        return
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome',headless=True)
        page = browser.new_page(accept_downloads=True)
        page.route('http://localhost/**',route_assets)
        page.on('console',lambda msg:print(msg.text,flush=True))
        page.goto('http://localhost/video/sunrise/index.html?encode')
        with page.expect_download(timeout=600000) as download:
            frames = page.evaluate('([config,fps])=>render(config,fps)',[config,FPS])
        download.value.save_as(BUILD/'film.h264')
        browser.close()
    run('ffmpeg','-v','error','-y','-r',str(FPS),'-i',BUILD/'film.h264','-i',OUT/'FewLines.m4a',
        '-c','copy','-movflags','+faststart','-metadata','title=就这几行！ · Zan 编程语言',OUT/'FewLines-1080p.mp4')
    info = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams',
                                             '-of','json',OUT/'FewLines-1080p.mp4']))
    video,audio = info['streams']
    assert (video['width'],video['height'],int(video['nb_frames']))==(1080,1920,frames)
    assert all(abs(float(s['duration'])-DURATION)<.025 for s in (video,audio))
    run('ffmpeg','-v','error','-y','-ss','2.54','-i',OUT/'FewLines-1080p.mp4','-frames:v','1',OUT/'FewLines.png')
    run('ffmpeg','-v','error','-y','-i',OUT/'FewLines-1080p.mp4','-vf','scale=720:1280:flags=lanczos',
        '-c:v','libx264','-crf','19','-preset','fast','-threads','4','-pix_fmt','yuv420p',
        '-c:a','copy','-movflags','+faststart',OUT/'FewLines-720p.mp4')
    print(OUT/'FewLines-1080p.mp4')


if __name__=='__main__':
    build()
