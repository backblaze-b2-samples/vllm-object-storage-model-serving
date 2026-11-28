"""Local HTTP capture endpoint for the user-agent observation in `make trial`.

Logs one JSON line per request (method, path, User-Agent and any
x-amz-user-agent header) to stdout, then answers 403 AccessDenied in S3's XML
shape. It never logs the Authorization header. Point AWS_ENDPOINT_URL at it
with dummy credentials; requests are expected to fail, only headers matter.

    python ua_probe.py --port 9000
"""

import argparse
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

_BODY = (
    b'<?xml version="1.0" encoding="UTF-8"?>'
    b"<Error><Code>AccessDenied</Code><Message>ua probe</Message></Error>"
)


class Handler(BaseHTTPRequestHandler):
    def _capture(self) -> None:
        record = {
            "method": self.command,
            "path": self.path.split("?", 1)[0],
            "user_agent": self.headers.get("User-Agent"),
            "x_amz_user_agent": self.headers.get("x-amz-user-agent"),
        }
        sys.stdout.write(json.dumps(record) + "\n")
        sys.stdout.flush()
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(min(length, 1 << 20))
        self.send_response(403)
        self.send_header("Content-Type", "application/xml")
        self.send_header("Content-Length", str(len(_BODY)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(_BODY)

    do_GET = do_HEAD = do_PUT = do_POST = do_DELETE = _capture

    def log_message(self, *_args) -> None:  # silence the default access log
        return


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=9000)
    args = parser.parse_args()
    ThreadingHTTPServer(("0.0.0.0", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
