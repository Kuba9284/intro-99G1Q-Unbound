"""Headless Chrome harness: load dist/index.html over file://, block all network, run JS steps, save screenshots."""
import sys, json, pathlib
from playwright.sync_api import sync_playwright
URL = pathlib.Path(__file__).resolve().parent.parent.joinpath('dist/index.html').as_uri()
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required']

class Session:
    def __init__(self, p, w=960, h=540):
        self.browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
        self.page = self.browser.new_page(viewport={'width': w, 'height': h})
        self.logs, self.network = [], []
        self.page.on('console', lambda m: self.logs.append(f'{m.type}: {m.text}'))
        self.page.on('pageerror', lambda e: self.logs.append(f'PAGEERROR: {e}'))
        def route(r):
            if r.request.url.startswith(('file:', 'data:', 'blob:')): r.continue_()
            else: self.network.append(r.request.url); r.abort()
        self.page.route('**/*', route)
        self.page.goto(URL)
    def problems(self):
        return [l for l in self.logs if l.startswith(('error', 'PAGEERROR', 'warning')) and 'GPU stall' not in l]
    def shot(self, path): self.page.screenshot(path=path, timeout=120000)
