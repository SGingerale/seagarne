import http.server
import socketserver
import threading
import webbrowser
import sys
import os
from pathlib import Path

PORT = 8000
HOST = "localhost"


def start_server():
    handler = http.server.SimpleHTTPRequestHandler

    class ReusableTCPServer(socketserver.TCPServer):
        allow_reuse_address = True

    with ReusableTCPServer((HOST, PORT), handler) as httpd:
        print(f"Serving at http://{HOST}:{PORT}/")
        httpd.serve_forever()


def main():
    # 引数がなければ post.html を開く
    target = sys.argv[1] if len(sys.argv) > 1 else "post.html"

    target_path = Path(target).resolve()

    if not target_path.exists():
        print(f"File not found: {target_path}")
        return

    root = target_path.parent
    file_name = target_path.name

    # サーバーのルートをファイルのある場所に合わせる
    os.chdir(root)

    # サーバー起動（別スレッド）
    threading.Thread(target=start_server, daemon=True).start()

    # ブラウザを開く
    url = f"http://{HOST}:{PORT}/{file_name}"
    print(f"Opening: {url}")
    webbrowser.open(url)

    input("Press Enter to stop server...")


if __name__ == "__main__":
    main()