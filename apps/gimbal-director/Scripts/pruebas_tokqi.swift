import Foundation

/// Pruebas de las reglas propias de TOKQI Controller (ControlManual.swift) sobre el MandoGimbal de Cerritos Cámara,
/// sin gimbal, sin cámara y sin pantalla. Desde apps/gimbal-director (lo corre Scripts/build-app.sh):
///   xcrun swiftc -parse-as-library Sources/TOKQIController/CameraWire.swift Sources/TOKQIController/GimbalProtocol.swift \
///     Sources/TOKQIController/GimbalMando.swift Sources/TOKQIController/VivoPostproceso.swift \
///     Sources/TOKQIController/ControlManual.swift Scripts/pruebas_tokqi.swift -o work/pruebas_tokqi && work/pruebas_tokqi
@main struct PruebasTOKQI {
    static var n = 0
    static func ok(_ v: Bool, _ texto: String) { precondition(v, texto); n += 1 }
    static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
    static func bytes(_ m: MandoGimbal, _ pan: Int, _ tilt: Int) -> (x: Int, y: Int) {
        MandoGimbal.stick(pan: pan, tilt: tilt, escalaPan: m.escalaPanActual, escalaTilt: m.escalaTiltActual)
    }

    static func main() {
        curvaYEntradas()
        mando()
        autonomo()
        detector()
        print("\(n) comprobaciones de TOKQI Controller correctas")
    }

    static func curvaYEntradas() {
        ok(ControlManual.curvaMando(0.05) == 0 && ControlManual.curvaMando(-0.04) == 0, "zona muerta del mando")
        ok(ControlManual.curvaMando(1) == 1 && ControlManual.curvaMando(-1) == -1, "palanca a fondo = 1")
        ok(abs(ControlManual.curvaMando(0.525) - 0.25) < 1e-9, "a media palanca sube en cuadrado (0,25)")
        ok(ControlManual.curvaMando(3) == 1 && ControlManual.curvaMando(.nan) == 0, "fuera de rango o NaN")
        ok(ControlManual.milesimas(0.5) == 500 && ControlManual.milesimas(-2) == -1000, "milésimas")
        let j = ControlManual.joystickPantalla(dx: 60, dy: 0)
        ok(j.pan == 1000 && j.tilt == 0, "joystick a la derecha = PAN +1000")
        let j2 = ControlManual.joystickPantalla(dx: 0, dy: 30)
        ok(j2.pan == 0 && j2.tilt == -500, "joystick abajo = TILT negativo")
        let f = ControlManual.flechas(derecha: true, izquierda: false, abajo: false, arriba: false)
        ok(f.pan == -1000 && f.tilt == 0, "flecha → da PAN negativo (como siempre en TOKQI)")
        let f2 = ControlManual.flechas(derecha: true, izquierda: true, abajo: false, arriba: true)
        ok(f2.pan == 0 && f2.tilt == 1000, "→ y ← se anulan; ↑ da TILT positivo")
        let c = ControlManual.corregirEjes(pan: 300, tilt: -200, intercambiar: true, invertirPan: true, invertirTilt: false)
        ok(c.pan == 200 && c.tilt == 300, "intercambiar e invertir ejes del mando físico")
        var v = 0
        for _ in 0..<40 { v = ControlManual.acercar(v, 1000) }
        ok(v == 1000, "movimiento suave llega al objetivo")
        ok(ControlManual.acercar(0, 1000) == 31 && ControlManual.acercar(990, 1000) == 998, "pasos finos al acelerar")
        ok(ControlManual.acercar(1000, 0) == 937 && ControlManual.acercar(30, 0) == 0, "rampa de frenado al soltar")
        ok(ControlManual.limitarMaximo(nil) == 1 && ControlManual.limitarMaximo(0) == 0.1 && ControlManual.limitarMaximo(5) == 1,
           "velocidad máxima 0,1..1")
    }

    static func mando() {
        var m = MandoGimbal()
        // escala probada 24/18: a fondo PAN 152, TILT 146 (vectores de Cerritos Cámara)
        ok(hex(m.tramaActual(pan: 1000, tilt: 0)) == "0109064806019880b7", "trama a fondo con la escala probada")
        let flecha = ControlManual.flechas(derecha: true, izquierda: false, abajo: false, arriba: false)
        ok(bytes(m, flecha.pan, flecha.tilt) == (104, 128), "flecha → = byte 104 (antes 1: ahora con el máximo probado)")
        // botones de prueba: 138 con cualquier escala >= 10
        for e in [10.0, 18, 24, 25, 40, 48, 50, 100] {
            let p = ControlManual.milesimasPrueba(bytes: 10, escala: e)
            ok(MandoGimbal.stick(pan: p, tilt: 0, escalaPan: e, escalaTilt: e).x == 138, "Probar PAN = 138 con escala \(e)")
        }
        ok(MandoGimbal.stick(pan: ControlManual.milesimasPrueba(bytes: 10, escala: 5), tilt: 0, escalaPan: 5, escalaTilt: 5).x == 133,
           "escala 5: la prueba no pasa de la escala")
        // velocidad máxima = límite (como Ajustes del iPhone), no una escala
        m.maxPan = 0.5
        m.ordenLocal(pan: 1000, tilt: 0, ahora: 1)
        ok(m.salida(ahora: 1).pan == 500, "velocidad máxima de giro 50% limita a 500")
        m.ordenLocal(pan: 300, tilt: 0, ahora: 1.01)
        ok(m.salida(ahora: 1.01).pan == 300, "bajo el límite pasa igual")
        // seguro de 300 ms
        ok(m.salida(ahora: 1.30).pan == 300 && m.salida(ahora: 1.311) == (0, 0) && m.frenado, "seguro: sin orden 300 ms -> quieto")
        // DETENER manda sobre todo
        m.detener()
        m.ordenLocal(pan: 800, tilt: 800, ahora: 2)
        ok(m.salida(ahora: 2) == (0, 0) && m.detenido, "DETENER: el manual no mueve")
        m.reanudar()
        m.ordenLocal(pan: 200, tilt: -900, ahora: 2.1)
        ok(m.salida(ahora: 2.1) == (200, -900), "tras Reanudar se mueve")
        m.escalaPanActual = 48
        ok(bytes(m, 1000, 0).x == 176, "escala 48: a fondo 176")
    }

    static func autonomo() {
        ok(ControlManual.autonomoPuedeMandar(modoAutonomo: true, detenido: false, ahora: 10, ultimaManual: -.infinity),
           "autónomo manda sin manual")
        ok(!ControlManual.autonomoPuedeMandar(modoAutonomo: true, detenido: false, ahora: 10, ultimaManual: 8.5),
           "el manual gana: 1,5 s después de tocar todavía no vuelve")
        ok(ControlManual.autonomoPuedeMandar(modoAutonomo: true, detenido: false, ahora: 10, ultimaManual: 8),
           "a los 2 s vuelve el autónomo")
        ok(!ControlManual.autonomoPuedeMandar(modoAutonomo: true, detenido: true, ahora: 10, ultimaManual: -.infinity),
           "DETENER frena al autónomo")
        ok(!ControlManual.autonomoPuedeMandar(modoAutonomo: false, detenido: false, ahora: 10, ultimaManual: -.infinity),
           "en Manual no manda")
        ok(ControlManual.cuadroFresco(ahora: 5.3, ultimoCuadro: 5) && !ControlManual.cuadroFresco(ahora: 5.31, ultimoCuadro: 5)
           && !ControlManual.cuadroFresco(ahora: 5, ultimoCuadro: nil), "sin imagen analizada en 300 ms no hay orden")
        let o = ControlManual.ordenAutonoma(pan: 0.4, tilt: -0.2, invertirPan: true, invertirTilt: false)
        ok(o.pan == -400 && o.tilt == -200, "invertir PAN del autónomo")
        // Autónomo con el mismo MandoGimbal: límite y seguro iguales
        var m = MandoGimbal(maxPan: 0.3, maxTilt: 1)
        m.ordenLocal(pan: o.pan, tilt: o.tilt, ahora: 0)
        ok(m.salida(ahora: 0) == (-300, -200), "el autónomo respeta la velocidad máxima")
        ok(m.salida(ahora: 0.31) == (0, 0), "el seguro de 300 ms vale para el autónomo")
    }

    static func detector() {
        ok(VivoModelo.nano.clases(columnas: 3) == ["balon", "jugador"], "Nano 2.0: 2 clases por las columnas de salida")
        ok(VivoModelo.medium.clases(columnas: 9).count == 8 && VivoModelo.medium.archivo == "RFDETRMedium", "Medium: 8 clases")
        ok(VivoModelo.nano.archivo == "RFDETRNano", "nombre del modelo Nano")
        // 3 consultas: pelota segura, jugador seguro, pelota débil
        let cajas: [Float] = [0.5, 0.5, 0.02, 0.02, 0.3, 0.6, 0.05, 0.2, 0.8, 0.4, 0.02, 0.02]
        let logits: [Float] = [3, -5, -9, -5, 2, -9, -0.5, -6, -9]
        let r = PostprocesoRFDETR.procesar(cajas: cajas, logits: logits, consultas: 3, clasesSalida: 3,
                                           nombres: VivoModelo.nano.clases(columnas: 3), umbral: 0.25)
        ok(r.count == 3 && r[0].clase.tipo == .balon, "postproceso Nano 2.0")
        let s = ControlManual.paraSeguidor(r, umbral: 0.5)
        ok(s.pelotas.count == 2 && s.pies.count == 1, "al seguidor van todas las pelotas y los pies seguros")
        ok(abs(s.pies[0].x - 0.3) < 1e-6 && abs(s.pies[0].y - 0.7) < 1e-6, "pie = centro inferior de la caja")
    }
}
