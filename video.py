import glob
import supervision as sv
from rfdetr import RFDETRMedium

videos = glob.glob("IMG_1679.*")
if not videos:
    raise SystemExit("No encontré IMG_1679 en D:\\futbol-bot. Copia el video a esta carpeta.")
entrada = videos[0]
print("Procesando:", entrada)

modelo = RFDETRMedium(pretrain_weights="resultados/checkpoint_best_total.pth", num_classes=9)
nombres = modelo.class_names

info = sv.VideoInfo.from_video_path(entrada)
print(f"Resolución: {info.width}x{info.height}, {info.fps} fps, {info.total_frames} cuadros")

cajas = sv.BoxAnnotator()
textos = sv.LabelAnnotator(text_scale=0.5)

with sv.VideoSink("partido_detectado.mp4", info) as salida:
    for i, frame in enumerate(sv.get_video_frames_generator(entrada)):
        det = modelo.predict(frame[:, :, ::-1].copy(), threshold=0.5)
        det = det[det.class_id < len(nombres)]  # a veces sale class_id 9, que no es ninguna clase
        etiquetas = [f"{nombres[c]} {p:.2f}" for c, p in zip(det.class_id, det.confidence)]
        frame = cajas.annotate(frame.copy(), det)
        frame = textos.annotate(frame, det, etiquetas)
        salida.write_frame(frame)
        if i % 30 == 0:
            print(f"Cuadro {i} de {info.total_frames}")

print("Listo: partido_detectado.mp4")
import os
os._exit(0)