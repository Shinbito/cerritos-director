"""Misma politica local que seguridad-local.mjs; sin dependencias de hardware."""
import hmac
import json
import os
from pathlib import Path
import re
import secrets

PEDIDO_HTTP = re.compile(rb"^[A-Z]{3,10} \S+ HTTP/\d")

def es_pedido_http(linea):
    return bool(PEDIDO_HTTP.match(linea.lstrip()))

def token_control():
    token = os.environ.get("CERRITOS_CONTROL_TOKEN")
    if not token:
        archivo = Path(os.environ.get("CERRITOS_CONTROL_TOKEN_FILE") or Path.home() / ".cerritos" / "control-token")
        archivo.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        if not archivo.exists():
            temporal = archivo.with_name(archivo.name + "." + secrets.token_hex(8))
            try:
                with temporal.open("x", encoding="utf-8") as f:
                    os.chmod(temporal, 0o600)
                    f.write(secrets.token_hex(32))
                try:
                    os.link(temporal, archivo)
                except FileExistsError:
                    pass
            finally:
                temporal.unlink(missing_ok=True)
        token = archivo.read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", token):
        raise ValueError("Token de control invalido (32 a 256 caracteres)")
    return token

def autenticar_linea(linea, token):
    if len(linea) > 4096 or es_pedido_http(linea):
        return False
    try:
        dato = json.loads(linea)
        return isinstance(dato, dict) and isinstance(dato.get("auth"), str) and hmac.compare_digest(dato["auth"], token)
    except (ValueError, TypeError):
        return False

def validar_http(metodo, headers, puerto, token, exigir_sesion=True):
    if any(len(headers.get_all(k, [])) > 1 for k in ("Host", "Origin", "Authorization")):
        return 403
    if headers.get("Host") not in (f"127.0.0.1:{puerto}", f"localhost:{puerto}"):
        return 403
    origenes = {f"http://{h}:{p}" for h in ("127.0.0.1", "localhost") for p in (puerto, 8099, 8095, 8096)}
    if headers.get("Origin") is not None and headers.get("Origin") not in origenes:
        return 403
    if headers.get("Sec-Fetch-Site") == "cross-site":
        return 403
    if metodo not in ("GET", "POST"):
        return 405
    if not exigir_sesion:
        return 200
    auth = headers.get("Authorization")
    if auth is not None:
        return 200 if hmac.compare_digest(auth.encode("utf-8"), ("Bearer " + token).encode("utf-8")) else 403
    cookie = headers.get("Cookie", "")
    return 200 if any(hmac.compare_digest(c.strip().encode("utf-8"), ("cerritos_control=" + token).encode("utf-8")) for c in cookie.split(";")) else 403
