"""Paso 5 del tracking: apariencia de cada recorte.

- embedding con SigLIP (sirve tambien para decir si el recorte es una persona o no:
  el detector confunde palmeras, autos y carteles con jugadores a confianza baja)
- embedding con DINOv2 (mejor para distinguir personas parecidas entre si)
- color mediano de camiseta y short (Lab)

Uso: python pipeline/tracking/apariencia.py NOMBRE [--cpu]
Escribe trabajo/NOMBRE/apariencia.npz
"""
import argparse, os, time
import cv2
import numpy as np
import pandas as pd
from comun_tracking import trabajo, salir

SIGLIP = "google/siglip-base-patch16-224"
DINO = "facebook/dinov2-small"
LOTE = 64
TEXTOS_SI = ["a photo of a person", "a photo of a soccer player", "a photo of a man playing football",
             "a photo of a referee", "a photo of a goalkeeper"]
TEXTOS_NO = ["a photo of a tree", "a photo of a palm tree", "a photo of a car", "a photo of a fence",
             "a photo of a banner", "a photo of a wall", "a photo of a pole", "a photo of a bush",
             "a photo of a bench", "a photo of a playground", "a photo of a building"]
# color de camiseta por texto (mas robusto que el color medio: sombras, cabeza en primer plano)
CAMISETAS = ["white", "black", "light blue", "purple", "dark blue", "red", "green", "yellow", "orange", "gray",
             "pink", "green and white striped", "red and black striped"]


def colores(rec):
    h, w = rec.shape[:2]
    lab = cv2.cvtColor(rec, cv2.COLOR_BGR2LAB)
    cam = lab[int(h * 0.15):int(h * 0.45), int(w * 0.3):int(w * 0.7)].reshape(-1, 3)
    sho = lab[int(h * 0.5):int(h * 0.65), int(w * 0.3):int(w * 0.7)].reshape(-1, 3)
    med = lambda x: np.median(x, axis=0) if len(x) else np.full(3, np.nan)
    return np.concatenate([med(cam), med(sho)])


def main(nombre, dispositivo):
    import torch
    from PIL import Image
    from transformers import AutoImageProcessor, AutoModel, AutoProcessor
    tr = trabajo(nombre)
    r = pd.read_parquet(os.path.join(tr, "recortes.parquet"))
    rutas = [os.path.join(tr, "recortes", a) for a in r.archivo]
    col = np.array([colores(cv2.imread(x)) for x in rutas])

    class Lote:  # carga las imagenes de a poco (la memoria es escasa)
        def __len__(self):
            return len(rutas)

        def __getitem__(self, s):
            return [Image.open(x).convert("RGB") for x in rutas[s]]
    pil = Lote()
    t0 = time.time()

    # SigLIP: embedding + "es persona?"
    proc = AutoProcessor.from_pretrained(SIGLIP)
    mod = AutoModel.from_pretrained(SIGLIP).to(dispositivo).eval()
    with torch.no_grad():
        tx = proc(text=TEXTOS_SI + TEXTOS_NO, return_tensors="pt", padding="max_length").to(dispositivo)
        ft = mod.get_text_features(**tx)
        ft = getattr(ft, "pooler_output", ft)
        ft = torch.nn.functional.normalize(ft, dim=-1)
        tc = proc(text=[f"a photo of a person wearing a {c} shirt" for c in CAMISETAS], return_tensors="pt",
                  padding="max_length").to(dispositivo)
        fc = mod.get_text_features(**tc)
        fc = torch.nn.functional.normalize(getattr(fc, "pooler_output", fc), dim=-1)
        emb_s, persona, camiseta = [], [], []
        for i in range(0, len(pil), LOTE):
            x = proc(images=pil[i:i + LOTE], return_tensors="pt").to(dispositivo)
            fi = mod.get_image_features(**x)
            fi = getattr(fi, "pooler_output", fi)
            fi = torch.nn.functional.normalize(fi, dim=-1)
            p = (fi @ ft.T * 100).softmax(-1)
            persona.append(p[:, :len(TEXTOS_SI)].sum(-1).cpu().numpy())
            emb_s.append(fi.cpu().numpy())
            camiseta.append((fi @ fc.T * 100).softmax(-1).cpu().numpy())
    emb_s, persona, camiseta = np.concatenate(emb_s), np.concatenate(persona), np.concatenate(camiseta)
    del mod
    print(f"  SigLIP listo ({time.time() - t0:.0f}s)", flush=True)

    # DINOv2: embedding de apariencia fina (promedio de parches + token CLS)
    proc = AutoImageProcessor.from_pretrained(DINO)
    mod = AutoModel.from_pretrained(DINO).to(dispositivo).eval()
    emb_d = []
    with torch.no_grad():
        for i in range(0, len(pil), LOTE):
            # se estira a 224x112 (proporcion de una persona) en vez de recortar el centro
            x = proc(images=[im.resize((112, 224)) for im in pil[i:i + LOTE]], return_tensors="pt",
                     do_center_crop=False, do_resize=False).to(dispositivo)
            o = mod(**x).last_hidden_state
            f = torch.cat([o[:, 0], o[:, 1:].mean(1)], dim=-1)
            emb_d.append(torch.nn.functional.normalize(f, dim=-1).cpu().numpy())
    emb_d = np.concatenate(emb_d)
    print(f"  DINOv2 listo ({time.time() - t0:.0f}s)", flush=True)
    np.savez(os.path.join(tr, "apariencia.npz"), siglip=emb_s.astype(np.float16), dino=emb_d.astype(np.float16),
             persona=persona, color=col, camiseta=camiseta, track_id=r.track_id.values, frame=r.frame.values)
    print(f"Listo: {len(r)} recortes. Persona media por recorte {persona.mean():.2f}", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("nombre")
    p.add_argument("--cpu", action="store_true")
    a = p.parse_args()
    main(a.nombre, "cpu" if a.cpu else "cuda")
    salir()
