#!/usr/bin/env python3
"""Servidor local com ponte Serial (SSE) e gravacao PlatformIO para a Bancada Visual.

Permite conectar em qualquer navegador (Zen, Firefox, Chromium, Chrome, Edge)
e gravar os firmwares tx (Controle) e rx (Receptor) direto pela interface.
"""

import http.server
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse

try:
    import serial
    import serial.tools.list_ports
    HAS_PYSERIAL = True
except ImportError:
    HAS_PYSERIAL = False

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(ROOT, "..", ".."))
ALLOWED_ENVS = {"tx", "rx"}

ACTIVE_SERIALS = {}
ACTIVE_SERIALS_LOCK = threading.Lock()
UPLOAD_LOCK = threading.Lock()


def find_pio_executable():
    found = shutil.which("pio")
    if found:
        return found
    candidate = os.path.expanduser("~/.platformio/penv/bin/pio")
    if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
        return candidate
    return None


PIO_BIN = find_pio_executable()


def list_serial_ports():
    if not HAS_PYSERIAL:
        return []
    ports = []
    for info in serial.tools.list_ports.comports():
        desc = (info.description or "").strip()
        hwid = (info.hwid or "").strip()
        # Ignora portas legadas /dev/ttyS* sem hardware associado no Linux.
        if info.device.startswith("/dev/ttyS") and desc.lower() == "n/a" and hwid.lower() == "n/a":
            continue
        ports.append({
            "device": info.device,
            "description": desc if desc and desc.lower() != "n/a" else "Porta Serial USB",
        })
    ports.sort(key=lambda item: item["device"])
    return ports


def close_active_serial(device):
    with ACTIVE_SERIALS_LOCK:
        ser = ACTIVE_SERIALS.pop(device, None)
    if ser is not None:
        try:
            ser.close()
        except OSError:
            pass
        time.sleep(0.25)


class TesterHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_json(self, status_code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def write_sse(self, event_name, text):
        safe_text = str(text).replace("\r", "").replace("\n", " ")
        payload = f"event: {event_name}\ndata: {safe_text}\n\n".encode("utf-8", errors="replace")
        self.wfile.write(payload)
        self.wfile.flush()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == "/api/ports":
            self.send_json(200, {
                "bridge": True,
                "pyserial": HAS_PYSERIAL,
                "pio": bool(PIO_BIN),
                "ports": list_serial_ports(),
            })
            return

        if parsed.path == "/api/stream":
            self.handle_serial_stream(parsed.query)
            return

        if parsed.path == "/api/upload":
            self.handle_firmware_upload(parsed.query)
            return

        super().do_GET()

    def handle_serial_stream(self, query_string):
        if not HAS_PYSERIAL:
            self.send_json(503, {"error": "pyserial nao instalado neste Python."})
            return

        params = urllib.parse.parse_qs(query_string)
        device = (params.get("port") or [""])[0].strip()
        try:
            baud = int((params.get("baud") or ["115200"])[0])
        except ValueError:
            baud = 115200

        if not device:
            self.send_json(400, {"error": "Informe o parametro port (ex.: /dev/ttyACM0)."})
            return

        available = {p["device"] for p in list_serial_ports()}
        if device not in available:
            self.send_json(404, {"error": f"Porta {device} nao encontrada."})
            return

        close_active_serial(device)

        try:
            ser = serial.Serial(device, baudrate=baud, timeout=0.25)
        except serial.SerialException as exc:
            self.send_json(409, {"error": str(exc)})
            return

        with ACTIVE_SERIALS_LOCK:
            ACTIVE_SERIALS[device] = ser

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        try:
            self.write_sse("status", json.dumps({"state": "open", "port": device, "baud": baud}))
            last_ping = time.monotonic()

            while True:
                if not ser.is_open:
                    break
                raw = ser.readline()
                if raw:
                    line = raw.decode("utf-8", errors="replace").strip()
                    if line:
                        self.write_sse("line", line)
                else:
                    now = time.monotonic()
                    if now - last_ping >= 5.0:
                        self.wfile.write(b": keepalive\n\n")
                        self.wfile.flush()
                        last_ping = now
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (serial.SerialException, OSError) as exc:
            try:
                self.write_sse("serial_error", json.dumps({"error": str(exc)}))
            except OSError:
                pass
        finally:
            with ACTIVE_SERIALS_LOCK:
                if ACTIVE_SERIALS.get(device) is ser:
                    ACTIVE_SERIALS.pop(device, None)
            try:
                ser.close()
            except OSError:
                pass

    def handle_firmware_upload(self, query_string):
        if not PIO_BIN:
            self.send_json(503, {"error": "PlatformIO (pio) nao encontrado no sistema."})
            return

        params = urllib.parse.parse_qs(query_string)
        env_name = (params.get("env") or [""])[0].strip().lower()
        device = (params.get("port") or [""])[0].strip()

        if env_name not in ALLOWED_ENVS:
            self.send_json(400, {"error": "Ambiente invalido. Use tx ou rx."})
            return

        if not device:
            self.send_json(400, {"error": "Selecione uma porta USB antes de gravar."})
            return

        available = {p["device"] for p in list_serial_ports()}
        if device not in available:
            self.send_json(404, {"error": f"Porta {device} nao encontrada."})
            return

        if not UPLOAD_LOCK.acquire(blocking=False):
            self.send_json(409, {"error": "Ja existe uma gravacao em andamento. Aguarde terminar."})
            return

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        proc = None
        try:
            close_active_serial(device)
            self.write_sse("start", json.dumps({"env": env_name, "port": device}))

            cmd = [PIO_BIN, "run", "-e", env_name, "-t", "upload", "--upload-port", device]
            proc = subprocess.Popen(
                cmd,
                cwd=PROJECT_ROOT,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )

            assert proc.stdout is not None
            for line in proc.stdout:
                text = line.rstrip("\r\n")
                if text:
                    self.write_sse("log", text)

            exit_code = proc.wait()
            self.write_sse("done", json.dumps({
                "ok": exit_code == 0,
                "code": exit_code,
                "env": env_name,
                "port": device,
            }))
        except (BrokenPipeError, ConnectionResetError):
            if proc is not None and proc.poll() is None:
                proc.terminate()
        except OSError as exc:
            try:
                self.write_sse("upload_error", json.dumps({"error": str(exc)}))
            except OSError:
                pass
        finally:
            UPLOAD_LOCK.release()


def main() -> None:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), TesterHandler)
    print(f"Bancada Visual disponivel em: http://127.0.0.1:{PORT}")
    if HAS_PYSERIAL:
        print("Ponte Serial local ativa (funciona em Zen, Firefox, Chrome e Edge).")
    else:
        print("Aviso: pyserial nao encontrado. Use Chrome/Edge para Web Serial API.")
    if PIO_BIN:
        print(f"Gravacao PlatformIO habilitada ({PIO_BIN}).")
    else:
        print("Aviso: PlatformIO (pio) nao encontrado; gravacao pela web indisponivel.")
    print("Pressione Ctrl+C para encerrar.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor encerrado.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
