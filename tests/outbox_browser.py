"""Run the isolated IndexedDB test in real headless Chrome, no external network."""
import http.server, threading, tempfile, subprocess, shutil, pathlib, queue, sys
result=queue.Queue()
class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path!="/__result" or int(self.headers.get("Content-Length","0"))>8192:
            self.send_error(400);return
        result.put(self.rfile.read(int(self.headers["Content-Length"])).decode())
        self.send_response(204);self.end_headers()
page=sys.argv[1] if len(sys.argv)>1 else 'outbox-browser.html'
assert page in ('outbox-browser.html','analysis-browser.html','app-browser.html','sync-review-browser.html','live-sync-browser.html','signed-session-browser.html','auth-ui-browser.html','pilot-bundle-browser.html','ai-bridge-confirm-browser.html','ai-pilot-ui-browser.html','ai-release-browser.html')
root=pathlib.Path(__file__).resolve().parents[1]
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),lambda *a,**kw:Handler(*a,directory=str(root),**kw))
threading.Thread(target=server.serve_forever,daemon=True).start()
chrome=shutil.which("google-chrome") or shutil.which("chromium")
assert chrome,"Chrome unavailable"
with tempfile.TemporaryDirectory(prefix="tec-browser-") as profile:
    p=subprocess.Popen([chrome,"--headless","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--disable-popup-blocking","--no-first-run",f"--user-data-dir={profile}",f"http://127.0.0.1:{server.server_port}/tests/{page}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        message=result.get(timeout=45)
        assert message=="PASS",message
        print(page+" passed")
    finally:
        p.terminate()
        try:p.wait(timeout=10)
        except subprocess.TimeoutExpired:p.kill();p.wait()
        server.shutdown()
