#!/usr/bin/env python3
"""Релей CloudPBX между браузерами (v2.60.2).

Основной браузер (Chrome) при неудаче своего запроса кладёт проверку сюда (POST /check),
второй браузер (Яндекс и т.п.) с расширением в режиме «Исполнитель релея» забирает её
(GET /pending), выполняет под своим логином менеджера и возвращает результат (POST /result).
Основной браузер ждёт результат (GET /result?number=…) и показывает вердикт в панели.

Запуск:  python3 cloudpbx-relay.py [порт]     (по умолчанию 8767, только 127.0.0.1)
Адрес меняется в настройках расширения (⚙ → «Функции и автоматизация» → «Адрес релея»).
Зависимостей нет — только стандартная библиотека Python 3.
"""
import json
import sys
import time
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8767
TTL = 600  # записи живут 10 минут
state = {}  # number -> {number, at, status: pending|done, result}
lock = threading.Lock()


def cleanup():
    now = time.time()
    for k in list(state):
        if now - state[k]['at'] > TTL:
            del state[k]


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')

    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self._cors()
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        with lock:
            cleanup()
            if u.path == '/pending':
                self._send({'checks': [v for v in state.values() if v['status'] == 'pending']})
            elif u.path == '/result':
                n = (parse_qs(u.query).get('number') or [''])[0]
                v = state.get(n)
                self._send({'status': v['status'] if v else 'unknown',
                            'result': v.get('result') if v else None})
            elif u.path == '/':
                rows = ''.join(
                    '<tr><td>%s</td><td>%s</td><td>%s</td></tr>' % (
                        v['number'], v['status'],
                        json.dumps(v.get('result'), ensure_ascii=False) if v.get('result') else '—')
                    for v in state.values())
                body = ('<!doctype html><meta charset="utf-8"><title>CloudPBX relay</title>'
                        '<body style="font:13px/1.5 sans-serif;margin:24px">'
                        '<h1 style="font-size:16px">☁️ CloudPBX relay</h1>'
                        '<p>POST /check · GET /pending · POST /result · GET /result?number=…</p>'
                        '<table border="1" cellpadding="6" style="border-collapse:collapse">'
                        '<tr><th>Номер</th><th>Статус</th><th>Результат</th></tr>%s</table>' % rows
                        ).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self._cors()
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self._send({'error': 'not found'}, 404)

    def do_POST(self):
        u = urlparse(self.path)
        try:
            data = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
        except Exception:
            data = {}
        with lock:
            cleanup()
            if u.path == '/check':
                n = str(data.get('number') or '')
                if not n:
                    return self._send({'ok': False, 'error': 'number required'}, 400)
                state[n] = {'number': n, 'at': time.time(), 'status': 'pending', 'result': None}
                self._send({'ok': True})
            elif u.path == '/result':
                n = str(data.get('number') or '')
                if not n:
                    return self._send({'ok': False, 'error': 'number required'}, 400)
                v = state.setdefault(n, {'number': n, 'at': time.time(), 'status': 'pending', 'result': None})
                v['status'] = 'done'
                v['at'] = time.time()
                v['result'] = {k: data.get(k) for k in ('found', 'domain', 'manager', 'error')}
                self._send({'ok': True})
            else:
                self._send({'error': 'not found'}, 404)

    def log_message(self, fmt, *args):
        sys.stderr.write('[cloudpbx-relay] %s\n' % (fmt % args))


if __name__ == '__main__':
    print('☁️ CloudPBX relay: http://127.0.0.1:%d  (Ctrl+C — остановить)' % PORT)
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()