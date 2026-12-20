#!/usr/bin/env python3
"""Тестовый сервер стенда.

Раздаёт статику из этой папки (test/) и внедряет навигацию по снимкам
(reference-catalog.js + reference-nav.js) во все HTML-страницы reference/,
не изменяя сами снимки. Корень (/) открывает хаб screens.html.

Запуск:  python3 serve.py [порт]     (по умолчанию 8765)
"""
import os
import sys
from http.server import HTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, unquote

ROOT = os.path.dirname(os.path.abspath(__file__))
INJECT = (b'<script src="/reference-catalog.js"></script>'
          b'<script src="/reference-nav.js"></script>')


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.html': 'text/html; charset=utf-8',
    }

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if path in ('/', ''):
            self.path = '/screens.html'
            return super().do_GET()

        fs = self.translate_path(self.path)
        is_ref_html = (path.endswith('.html') and '/reference/' in path
                       and '_files/' not in path)
        if is_ref_html and os.path.isfile(fs):
            with open(fs, 'rb') as f:
                data = f.read()
            i = data.rfind(b'</body>')
            data = data[:i] + INJECT + data[i:] if i >= 0 else data + INJECT
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    print(f'Тестовый стенд: http://localhost:{port}/  (хаб экранов)')
    HTTPServer(('', port), Handler).serve_forever()