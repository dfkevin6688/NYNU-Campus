"""Small WSGI bridge for the existing NYNU request handler.

The service predates Gunicorn and uses BaseHTTPRequestHandler.  This adapter
feeds a WSGI request into that handler, captures the HTTP response, and hands
it back to Gunicorn.  It avoids a risky rewrite of every API route while still
moving production to a multi-process/threaded server.
"""
import io
import json
import os
import sys
import traceback
from email.message import Message
from urllib.parse import unquote

from campus_service import Handler


class _Capture:
    def __init__(self):
        self.buffer = bytearray()

    def write(self, data):
        if data:
            self.buffer.extend(data)
        return len(data)

    def flush(self):
        pass

    def getvalue(self):
        return bytes(self.buffer)


def _headers(environ):
    headers = Message()
    for key, value in environ.items():
        if key.startswith("HTTP_"):
            name = key[5:].replace("_", "-").title()
            headers[name] = str(value)
        elif key in ("CONTENT_TYPE", "CONTENT_LENGTH"):
            headers[key.replace("_", "-").title()] = str(value)
    remote = environ.get("HTTP_X_REAL_IP") or environ.get("REMOTE_ADDR") or "127.0.0.1"
    headers["X-Real-IP"] = str(remote)[:64]
    return headers


def _dispatch(environ):
    method = (environ.get("REQUEST_METHOD") or "GET").upper()
    path = unquote(environ.get("PATH_INFO") or "/")
    query = environ.get("QUERY_STRING") or ""
    target = path + (("?" + query) if query else "")
    length = int(environ.get("CONTENT_LENGTH") or 0)
    body = environ.get("wsgi.input").read(length) if length > 0 else b""

    capture = _Capture()
    handler = Handler.__new__(Handler)
    handler.request_version = "HTTP/1.1"
    handler.protocol_version = "HTTP/1.1"
    handler.command = method
    handler.path = target
    handler.requestline = "%s %s HTTP/1.1" % (method, target)
    handler.headers = _headers(environ)
    handler.rfile = io.BytesIO(body)
    handler.wfile = capture
    handler.client_address = (str(environ.get("REMOTE_ADDR") or "127.0.0.1"), 0)
    handler.close_connection = True
    handler._headers_buffer = []

    if method == "GET":
        handler.do_GET()
    elif method == "POST":
        handler.do_POST()
    else:
        handler.reply(405, {"error": "method not allowed"})
    return capture.getvalue()


def _parse_response(raw, start_response):
    if not raw:
        start_response("500 Internal Server Error", [("Content-Type", "application/json; charset=utf-8")])
        return [b'{"error":"empty response"}']
    head, _, body = raw.partition(b"\r\n\r\n")
    lines = head.split(b"\r\n")
    status_parts = lines[0].split(b" ", 2)
    try:
        status = int(status_parts[1])
    except (IndexError, ValueError):
        status = 500
    reason = status_parts[2].decode("latin-1") if len(status_parts) > 2 else "OK"
    headers = []
    for line in lines[1:]:
        if b":" not in line:
            continue
        name, value = line.split(b":", 1)
        headers.append((name.decode("latin-1"), value.strip().decode("latin-1")))
    if not any(name.lower() == "content-length" for name, _ in headers):
        headers.append(("Content-Length", str(len(body))))
    start_response("%d %s" % (status, reason), headers)
    return [body]


def app(environ, start_response):
    try:
        return _parse_response(_dispatch(environ), start_response)
    except Exception:
        traceback.print_exc(file=sys.stderr)
        start_response("500 Internal Server Error", [("Content-Type", "application/json; charset=utf-8")])
        return [json.dumps({"error": "internal error"}).encode("utf-8")]
