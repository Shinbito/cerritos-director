// Copiado sin cambios de Shinbito/cerritos-camera-ios (iphone-completa, bca3947), Scripts/pruebas_gimbal.swift.
// En TOKQI Controller (desde apps/gimbal-director; lo corre Scripts/build-app.sh):
//   xcrun swiftc -parse-as-library Sources/TOKQIController/CameraWire.swift Sources/TOKQIController/GimbalProtocol.swift
//     Sources/TOKQIController/GimbalMando.swift Sources/TOKQIController/GimbalSuave.swift Scripts/pruebas_gimbal.swift -o work/pruebas_gimbal
import Foundation

/// Puente y modo autónomo del gimbal (CCAM-GIMBAL.md): vectores del protocolo y lógica, sin iPhone ni gimbal.
/// xcrun swiftc -parse-as-library CerritosCamera/CameraWire.swift CerritosCamera/GimbalProtocol.swift \
///   CerritosCamera/GimbalMando.swift CerritosCamera/GimbalSuave.swift Scripts/pruebas_gimbal.swift
@main struct GimbalTests {
    static var n = 0
    static func ok(_ v: Bool, _ texto: String) { precondition(v, texto); n += 1 }
    static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
    static func bytes(_ s: String) -> Data {
        let limpio = s.replacingOccurrences(of: " ", with: "")
        var d = Data(); var i = limpio.startIndex
        while i < limpio.endIndex {
            let j = limpio.index(i, offsetBy: 2); d.append(UInt8(limpio[i..<j], radix: 16)!); i = j
        }
        return d
    }
    static func orden(_ seq: UInt32, pan: Int16, tilt: Int16 = 0) -> MandoGimbal.Orden {
        MandoGimbal.Orden(seq: seq, tMs: 0, pan: pan, tilt: tilt, modo: 2)
    }

    static func main() {
        protocolo()
        mando()
        suave()
        print("\(n) comprobaciones del gimbal correctas")
    }

    static func protocolo() {
        let cmd = bytes("c0de0008 00000007 000004d2 01f4 ff06 02 00 0000")
        ok(CameraWire.acknowledgement(cmd.prefix(4)) == CameraWire.commandGimbal, "código gimbal_cmd")
        ok(CameraWire.commandLength(CameraWire.commandGimbal) == 16, "largo gimbal_cmd")
        ok(CameraWire.commandLength(CameraWire.commandGimbalStop) == 8, "largo gimbal_stop")
        ok(CameraWire.commandLength(CameraWire.commandGimbalConfig) == 4, "largo del largo de config")
        ok(CameraWire.commandLength(CameraWire.commandRecord) == nil, "grabar no lleva cuerpo")
        let o = MandoGimbal.decodificarOrden(cmd.dropFirst(4))!
        ok(o == MandoGimbal.Orden(seq: 7, tMs: 1234, pan: 500, tilt: -250, modo: 2), "decodifica el vector de CCAM-GIMBAL")
        let stop = MandoGimbal.decodificarStop(bytes("00000008 00000001"))!
        ok(stop.seq == 8 && stop.motivo == 1, "decodifica gimbal_stop")
        ok(MandoGimbal.decodificarOrden(Data(count: 15)) == nil, "cuerpo corto se rechaza")
        ok(hex(MandoGimbal.trama(pan: 0, tilt: 0)) == "010906480601808087", "trama quieto")
        ok(hex(MandoGimbal.trama(pan: 1000, tilt: 0)) == "0109064806019880b7", "trama pan 1000")
        ok(hex(MandoGimbal.trama(pan: 500, tilt: -250)) == "0109064806018c7c83", "trama pan 500 tilt -250")
        ok(MandoGimbal.trama(pan: 5000, tilt: 0) == MandoGimbal.trama(pan: 1000, tilt: 0), "pan 5000 se limita a 1000")
        ok(MandoGimbal.stick(pan: -1000, tilt: 1000) == (104, 146), "extremos del stick")
        // escala ajustable desde el PC (gimbal_config "escala")
        ok(hex(MandoGimbal.trama(pan: 1000, tilt: 0, escalaPan: 48, escalaTilt: 36)) == "010906480601b080e7", "trama pan 1000 escala 48")
        ok(MandoGimbal.stick(pan: -1000, tilt: 1000, escalaPan: 48, escalaTilt: 36) == (80, 164), "extremos escala 48/36")
        ok(MandoGimbal.limitarEscala(500, defecto: 24) == 100 && MandoGimbal.limitarEscala(0, defecto: 24) == 1
           && MandoGimbal.limitarEscala(nil, defecto: 24) == 24 && MandoGimbal.limitarEscala(Double.nan, defecto: 24) == 24, "escala limitada a 1..100")
        var m = MandoGimbal()
        ok(m.tramaActual(pan: 1000, tilt: 0) == MandoGimbal.trama(pan: 1000, tilt: 0), "mando nuevo usa la escala probada")
        m.escalaPanActual = 48
        ok(hex(m.tramaActual(pan: 1000, tilt: 0)) == "010906480601b080e7", "mando con escala 48")
        ok(MandoGimbal.posterior(1, 0xFFFF_FFFF) && !MandoGimbal.posterior(5, 5) && !MandoGimbal.posterior(4, 5), "seq con wrap")
        let json = Data("{\"conectado\":true}".utf8)
        let estado = CameraWire.gimbalStatus(json: json, lastSeq: 812, uptimeNS: 5)!
        ok(hex(estado.prefix(8)) == "4343474d01010018", "cabecera CCGM")
        ok(CameraWire.word(estado[8..<12]) == UInt32(json.count) && CameraWire.word(estado[12..<16]) == 812, "largo y seq del estado")
        ok(estado.count == 24 + json.count && estado.suffix(json.count) == json, "cuerpo del estado")
        ok(CameraWire.gimbalStatus(json: Data(count: 4097), lastSeq: 0, uptimeNS: 0) == nil, "estado > 4096 se rechaza")
    }

    static func mando() {
        var m = MandoGimbal()
        ok(m.salida(ahora: 0) == (0, 0) && m.frenado, "sin órdenes: quieto y frenado")
        ok(m.ordenDirector(orden(7, pan: 500, tilt: -250), ahora: 10), "acepta CMD")
        ok(m.salida(ahora: 10.05) == (500, -250) && !m.frenado, "CMD vigente se escribe")
        ok(m.salida(ahora: 10.301) == (0, 0) && m.frenado, "seguro: sin CMD 301 ms -> quieto")
        ok(!m.ordenDirector(orden(7, pan: 900), ahora: 10.4), "seq repetido se descarta")
        ok(!m.ordenDirector(orden(6, pan: 900), ahora: 10.4), "seq viejo se descarta")
        ok(m.ordenDirector(orden(8, pan: 5000), ahora: 10.5) && m.salida(ahora: 10.5).pan == 1000, "pan 5000 se limita a 1000")
        m.stop(seq: 9, motivo: 1, ahora: 10.6)
        ok(m.salida(ahora: 10.6) == (0, 0) && m.detenido, "STOP motivo 1 -> quieto y enganchado")
        ok(m.ordenDirector(orden(10, pan: 600), ahora: 10.7) && m.salida(ahora: 10.7) == (0, 0), "CMD posterior no mueve hasta reanudar")
        m.reanudar()
        ok(m.ordenDirector(orden(11, pan: 600), ahora: 10.8) && m.salida(ahora: 10.8).pan == 600, "tras reanudar se mueve")
        m.stop(seq: 12, motivo: 0, ahora: 10.9)
        ok(!m.ordenDirector(orden(11, pan: 700), ahora: 10.91), "CMD con seq viejo tras STOP se descarta")
        ok(m.salida(ahora: 10.91) == (0, 0) && !m.detenido, "STOP motivo 0 queda quieto sin enganchar")
        ok(m.ordenDirector(orden(13, pan: 300), ahora: 11) && m.salida(ahora: 11).pan == 300, "STOP 0: el siguiente CMD sigue")
        ok(abs(m.retenidoMS(ahora: 11.0032) - 3.2) < 0.01, "retenido_ms")
        m.maxPan = 0.5
        m.ordenDirector(orden(14, pan: -900, tilt: 900), ahora: 11.1)
        ok(m.salida(ahora: 11.1) == (-500, 900), "límite de Ajustes en pan")
        m.detener()
        m.ordenLocal(pan: 400, tilt: 0, ahora: 11.2)
        ok(m.salida(ahora: 11.2) == (0, 0), "botón Detener frena también al autónomo")
        m.reanudar(); m.ordenLocal(pan: 400, tilt: 100, ahora: 11.3)
        ok(m.salida(ahora: 11.3) == (400, 100), "orden local por el mismo camino")
        ok(m.salida(ahora: 11.7) == (0, 0), "el seguro vale también para el autónomo")
        m.nuevaConexion()
        ok(m.ordenDirector(orden(1, pan: 100), ahora: 12), "nueva conexión: seq desde 1")
        m.quieto()
        ok(m.salida(ahora: 12.01) == (0, 0), "USB cortado -> quieto al instante")
    }

    static func suave() {
        let c = ParametrosSuave()
        var h = (x: false, y: false)
        var r = controlSuave(&h, 0.2, 0.1, c)
        ok(r.ex == 0 && r.ey == 0 && !h.x, "dentro de la zona no corrige")
        r = controlSuave(&h, 0.3, 0, c)
        ok(h.x && abs(r.ex - (0.3 - 0.125)) < 1e-12, "fuera de la zona corrige hasta el retorno, no al centro")
        r = controlSuave(&h, 0.2, 0, c)
        ok(h.x && r.ex > 0, "histéresis: sigue corrigiendo hasta el retorno")
        r = controlSuave(&h, 0.1, 0, c)
        ok(!h.x && r.ex == 0, "al llegar al retorno deja de corregir")
        r = controlSuave(&h, -0.26, 0, c); let lento = r.kx
        var h2 = (x: false, y: false)
        r = controlSuave(&h2, -0.45, 0, c)
        ok(r.kx > lento && r.acel > c.maxAccelSuave && r.ex < 0, "cerca del borde reacciona fuerte")
        var h3 = (x: true, y: true), h4 = (x: true, y: true)
        ok(controlSuave(&h3, 0.3, 0.3, c).ky < controlSuave(&h4, 0.3, 0.3, c).kx, "tilt más tranquilo que pan")
        var h5 = (x: false, y: false)
        ok(controlSuave(&h5, 0, 0, c, 0.05, 0).fx == 0, "pelota casi quieta en la zona no mueve")

        // Simulación: cámara que gira con las órdenes (retraso c.latencia), pelota en coordenadas mundo.
        func simular(_ pelota: (Double) -> (x: Double, y: Double)?, duracion: Double, jugadores: Bool = false,
                     falsa: (x: Double, y: Double)? = nil) -> (pans: [Double], fuera: Double, maxSalto: Double) {
            let s = SeguidorSuave()
            var giro = (x: 0.0, y: 0.0), cola: [(t: Double, pan: Double, tilt: Double)] = []
            var pans: [Double] = [], fuera = 0.0, pasos = 0.0, anterior = 0.0, maxSalto = 0.0
            var t = 0.0, proximaFoto = 0.0
            while t < duracion {
                let vigente = cola.last { $0.t <= t - c.latencia } ?? (0, 0, 0)
                giro.x += vigente.pan * c.campoPan * 0.01; giro.y += vigente.tilt * c.campoTilt * 0.01
                if t >= proximaFoto {
                    proximaFoto += 1.0 / 12
                    var cand: [(x: Double, y: Double, conf: Double)] = []
                    if let p = pelota(t) {
                        let x = p.x - giro.x, y = p.y - giro.y
                        if (0...1).contains(x) && (0...1).contains(y) { cand.append((x, y, 0.9)) }
                    }
                    if let f = falsa { cand.append((f.x - giro.x, f.y - giro.y, 0.95)) }
                    let js = jugadores ? [(x: 0.45 - giro.x, y: 0.6 - giro.y), (x: 0.55 - giro.x, y: 0.6 - giro.y),
                                          (x: 0.5 - giro.x, y: 0.55 - giro.y)] : []
                    s.observar(candidatos: cand, jugadores: js, t: t + c.latenciaCamara)
                }
                if Int((t * 100).rounded()) % 5 == 0 {
                    let o = s.paso(t + c.latenciaCamara)
                    s.registrar(pan: o.pan, tilt: o.tilt, t: t + c.latenciaCamara)
                    cola.append((t, o.pan, o.tilt)); pans.append(o.pan)
                    maxSalto = max(maxSalto, abs(o.pan - anterior)); anterior = o.pan
                    if let p = pelota(t), t > 1 {
                        pasos += 1
                        let x = p.x - giro.x
                        if x < 0.02 || x > 0.98 { fuera += 1 }
                    }
                }
                t += 0.01
            }
            return (pans, pasos > 0 ? fuera / pasos : 0, maxSalto)
        }
        let quieta = simular({ _ in (0.65, 0.55) }, duracion: 3)
        ok(quieta.pans.map(abs).reduce(0, +) < 0.05, "pelota quieta en la zona: el gimbal no se mueve")
        let afuera = simular({ _ in (0.95, 0.5) }, duracion: 4)
        ok(afuera.pans.contains { $0 > 0.05 }, "pelota fuera de la zona: corrige hacia ella (pan > 0)")
        ok(afuera.maxSalto <= c.maxAccelUrgente * 0.05 + 1e-9, "aceleración limitada (sin tirones)")
        let rapida = simular({ t in (0.5 + 0.5 * t, 0.5) }, duracion: 6)
        ok(rapida.fuera < 0.05, "jugada rápida: no la pierde (\(rapida.fuera))")
        let perdida = simular({ t in t < 1.5 ? (0.9, 0.5) : nil }, duracion: 4)
        ok(perdida.pans.suffix(10).allSatisfy { $0 == 0 }, "pelota perdida > 1 s: vuelve a quieto")
        let falsa = simular({ _ in nil }, duracion: 6, jugadores: true, falsa: (0.95, 0.5))
        ok(falsa.pans.suffix(20).allSatisfy { $0 == 0 }, "objeto quieto lejos del juego: deja de seguirlo")
        var f = FiltroEstaticos()
        var q: [(x: Double, y: Double, conf: Double)] = []
        for i in 0...30 { q = f.filtrar([(0.55, 0.5, 0.9)], t: Double(i) * 0.1, juego: (0.5, 0.5)) }
        ok(q.count == 1, "pelota quieta entre los jugadores se mantiene")
    }
}
