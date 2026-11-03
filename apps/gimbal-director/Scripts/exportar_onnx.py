"""Exporta RF-DETR Medium/Small/Nano a ONNX para el vivo, solo CPU.

Uso (en el PC, NO usa la GPU: exporta en CPU):
  venv/Scripts/python.exe apps/gimbal-director/Scripts/exportar_onnx.py v3 448 512
  venv/Scripts/python.exe apps/gimbal-director/Scripts/exportar_onnx.py v2 448
  venv/Scripts/python.exe apps/gimbal-director/Scripts/exportar_onnx.py v4 448        (cuando exista resultados_v4)
  ... v4_small 384 448 512   (RFDETRSmall; idem v4_nano)
  ... v3 352x640   (alto x ancho, ambos multiplos de 32: entrada 16:9 sin estirar)

Escribe en ../models/<version>/ (fuera de git), o en CERRITOS_MODELOS si se define:
  rfdetr-<variante>-<res>.onnx        fp32, forma fija 1x3xHxW, listo para CoreML (MLProgram) / DirectML / CPU
  rfdetr-<variante>-<res>-fp16.onnx   pesos y calculo en fp16, entrada/salida fp32 (DirectML lo aprovecha; en CoreML
                                  MLProgram ya calcula en fp16 en la GPU/ANE, asi que ahi suele no hacer falta)
  clases.json                     nombres de las clases en el orden de salida del modelo (v4 junta los equipos)

Que hace, ademas de la exportacion de rfdetr:
  1. Forma fija (batch 1, sin ejes dinamicos) y plegado de constantes de ONNX Runtime nivel BASICO (independiente
     del proveedor: no mete operadores com.microsoft). 1654 -> ~950 nodos; desaparecen Shape/Cast/Equal/Not/And/
     ConstantOfShape que CoreML no acepta.
  2. Cambia los Gather de indice fijo (decodificador) por Slice+Squeeze, que CoreML MLProgram si acepta. Quedan
     fuera de CoreML solo TopK/Expand/GatherElements (seleccion de 300 consultas): una isla chica en CPU y el resto
     en dos trozos de CoreML (antes, con el formato NeuralNetwork por defecto, LayerNormalization y Erf de cada
     bloque del ViT caian a CPU: decenas de idas y vueltas).
Requisitos: onnx y onnxruntime en etiquetado/_trabajo_dia/paquetes (pip --target, sin tocar el venv).
"""
import os
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
os.environ["HIP_VISIBLE_DEVICES"] = "-1"
import sys, json, shutil, uuid, collections

RAIZ = os.environ.get("CERRITOS_BOT", r"D:\futbol-bot")
sys.path.append(os.path.join(RAIZ, "etiquetado", "_trabajo_dia", "paquetes"))
SALIDA = os.environ.get("CERRITOS_MODELOS", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models")))
NO_COREML = {"TopK", "GatherElements", "Expand", "Gather", "NonZero", "ScatterND", "Range", "ConstantOfShape",
             "Equal", "Not", "And", "Less", "Greater"}


def nombres_clases(modelo):
    """Nombres de salida de RF-DETR; en v2/v3 jugador_a/b son 6/7, en v4 balon es 2."""
    n = modelo.class_names
    return [n[k] for k in sorted(n)] if isinstance(n, dict) else list(n)


def gather_a_slice(modelo):
    """Gather(x, indice escalar constante, axis) -> Slice(x, i, i+1, axis) + Squeeze(axis)."""
    import onnx
    from onnx import helper, numpy_helper
    g = modelo.graph
    const = {i.name: numpy_helper.to_array(i) for i in g.initializer}
    for n in g.node:
        if n.op_type == "Constant":
            for a in n.attribute:
                if a.name == "value":
                    const[n.output[0]] = numpy_helper.to_array(a.t)
    nuevos, cambiados = [], 0
    for n in g.node:
        idx = const.get(n.input[1]) if n.op_type == "Gather" and len(n.input) > 1 else None
        if idx is not None and idx.ndim == 0:
            eje = next((a.i for a in n.attribute if a.name == "axis"), 0)
            i = int(idx)
            base = n.name or n.output[0]
            ini = [numpy_helper.from_array(__import__("numpy").array([v], dtype="int64"), base + suf)
                   for v, suf in ((i, "_ini"), (i + 1, "_fin"), (eje, "_eje"))]
            g.initializer.extend(ini)
            tmp = n.output[0] + "_slice"
            nuevos.append(helper.make_node("Slice", [n.input[0], ini[0].name, ini[1].name, ini[2].name], [tmp], name=base + "_slice"))
            nuevos.append(helper.make_node("Squeeze", [tmp, ini[2].name], [n.output[0]], name=base + "_squeeze"))
            cambiados += 1
        else:
            nuevos.append(n)
    del g.node[:]
    g.node.extend(nuevos)
    # constantes que quedaron sin uso (los indices de los Gather)
    usados = {i for n in g.node for i in n.input}
    sobran = [i for i in g.initializer if i.name not in usados]
    for i in sobran:
        g.initializer.remove(i)
    return cambiados


def resumen(ruta):
    import onnx
    m = onnx.load(ruta)
    ops = collections.Counter(n.op_type for n in m.graph.node)
    fuera = {k: v for k, v in ops.items() if k in NO_COREML}
    dominios = sorted({n.domain for n in m.graph.node if n.domain})
    return len(m.graph.node), fuera, dominios


def optimizar(cruda, final, nombres, version, h, w):
    import onnx, onnxruntime as ort
    tmp = final + ".tmp.onnx"
    so = ort.SessionOptions()
    so.intra_op_num_threads = 2
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    so.optimized_model_filepath = tmp
    ort.InferenceSession(cruda, so, providers=["CPUExecutionProvider"])
    m = onnx.load(tmp)
    n = gather_a_slice(m)
    m.metadata_props.add(key="clases", value=json.dumps(nombres, ensure_ascii=False))
    m.metadata_props.add(key="origen", value=f"resultados_{version}/checkpoint_best_total.pth {h}x{w}")
    onnx.checker.check_model(m)
    onnx.save(m, final)
    os.remove(tmp)
    return n


def a_fp16(final, fp16):
    import onnx
    from onnxruntime.transformers.float16 import convert_float_to_float16
    m = onnx.load(final)
    # keep_io_types: el programa sigue mandando float32 y recibiendo float32
    m16 = convert_float_to_float16(m, keep_io_types=True, disable_shape_infer=False)
    # El conversor agrega Cast de entrada al final: ORT suele reordenarlos, CoreML requiere un grafo valido.
    disponibles = {v.name for v in m16.graph.input} | {v.name for v in m16.graph.initializer}
    pendientes, ordenados = list(m16.graph.node), []
    while pendientes:
        resto = []
        for nodo in pendientes:
            if all(not nombre or nombre in disponibles for nombre in nodo.input):
                ordenados.append(nodo)
                disponibles.update(nodo.output)
            else:
                resto.append(nodo)
        if len(resto) == len(pendientes):
            raise ValueError("no se pudo ordenar el grafo fp16")
        pendientes = resto
    del m16.graph.node[:]
    m16.graph.node.extend(ordenados)
    onnx.checker.check_model(m16)
    onnx.save(m16, fp16)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    version, tamanos = sys.argv[1], sys.argv[2:]
    variante = "small" if version.endswith("_small") else "nano" if version.endswith("_nano") else "medium"
    pesos = os.path.join(RAIZ, "resultados_" + version, "checkpoint_best_total.pth")
    if not os.path.isfile(pesos):
        raise FileNotFoundError(f"Todavia no existe {pesos}; exportacion preparada para {variante}.")
    print('cargando torch (solo CPU)...', flush=True)
    import torch
    torch.set_num_threads(2)
    # ROCm puede trabarse incluso al consultar cuda.is_available con la GPU oculta.
    # Las bibliotecas que eligen dispositivo automaticamente deben ver solo CPU.
    torch.cuda.is_available = lambda: False
    print('cargando RF-DETR...', flush=True)
    sys.path.insert(0, os.path.join(RAIZ, "pipeline"))
    from comun import clases_pesos, salir
    from rfdetr import RFDETRMedium, RFDETRSmall, RFDETRNano
    constructor = {"medium": RFDETRMedium, "small": RFDETRSmall, "nano": RFDETRNano}[variante]
    modelo = constructor(pretrain_weights=pesos, num_classes=clases_pesos(pesos), device="cpu")
    nombres = nombres_clases(modelo)
    dest = os.path.join(SALIDA, version)
    os.makedirs(dest, exist_ok=True)
    json.dump(nombres, open(os.path.join(dest, "clases.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(version, "clases:", nombres, flush=True)
    for t in tamanos:
        h, w = (int(v) for v in t.lower().split("x")) if "x" in t.lower() else (int(t), int(t))
        if min(h, w) <= 0 or h % 32 or w % 32:
            raise ValueError("alto y ancho deben ser multiplos positivos de 32")
        etiqueta = str(h) if h == w else f"{h}x{w}"
        final = os.path.join(dest, f"rfdetr-{variante}-{etiqueta}.onnx")
        # mkdir normal hereda los permisos del worktree en el entorno restringido de Windows.
        tmpdir = os.path.join(dest, "exp_onnx_" + uuid.uuid4().hex)
        os.makedirs(tmpdir)
        print(f"exportando {version} {h}x{w} ...", flush=True)
        cruda = modelo.export(output_dir=tmpdir, format="onnx", shape=(h, w), batch_size=1, dynamic_batch=False,
                              opset_version=17, verbose=False)
        cruda = str(cruda)
        if os.path.isdir(cruda):
            cruda = next(os.path.join(cruda, f) for f in os.listdir(cruda) if f.endswith(".onnx"))
        n = optimizar(cruda, final, nombres, version, h, w)
        shutil.rmtree(tmpdir, ignore_errors=True)
        nodos, fuera, dom = resumen(final)
        print(f"  {final}: {nodos} nodos, Gather->Slice {n}, fuera de CoreML {fuera}, dominios extra {dom}", flush=True)
        fp16 = final.replace(".onnx", "-fp16.onnx")
        try:
            a_fp16(final, fp16)
            print(f"  {fp16}", flush=True)
        except Exception as e:
            raise RuntimeError(f"Fallo fp16 de {final}; exportacion incompleta") from e
    salir(0)


if __name__ == "__main__":
    main()
