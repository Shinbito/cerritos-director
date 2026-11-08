import Foundation

/// Reglas puras del control de TOKQI Controller (sin Bluetooth ni pantalla): las prueba Scripts/pruebas_tokqi.swift.
/// Unidades: milésimas (-1000..1000), las mismas de `MandoGimbal` de Cerritos Cámara (GimbalMando.swift). La trama sale
/// siempre por `MandoGimbal`: límite de Ajustes, seguro de 300 ms, DETENER y byte = 128 + milésimas/1000 × escala
/// (24 PAN / 18 TILT por defecto = el máximo probado del gimbal; ajustable 1..100).
enum ControlManual {
    /// Zona muerta del mando físico (ruido del centro de la palanca).
    static let zonaMuerta = 0.05
    /// El autónomo vuelve a mandar este tiempo después de la última entrada manual: el manual siempre gana.
    static let manualGana = 2.0
    /// Sin cuadro analizado en este tiempo el autónomo deja de dar órdenes y el seguro de 300 ms lo frena.
    static let cuadroVence = MandoGimbal.seguro
    /// Mínimo de los deslizadores de velocidad máxima (como Ajustes de Cerritos Cámara).
    static let maximoMinimo = 0.1
    /// Ruido de 1 byte del mando analógico con el movimiento suave (antes 2 de 127).
    static let ruidoSuave = 16

    /// Curva del mando físico (la de siempre de TOKQI Controller): quita la zona muerta y sube en cuadrado,
    /// así poca inclinación es lenta y la palanca a fondo llega a la velocidad máxima.
    static func curvaMando(_ valor: Double) -> Double {
        guard valor.isFinite else { return 0 }
        let m = min(1, abs(valor))
        guard m > zonaMuerta else { return 0 }
        let lineal = (m - zonaMuerta) / (1 - zonaMuerta)
        let c = lineal * lineal
        return valor < 0 ? -c : c
    }

    /// -1..1 → milésimas.
    static func milesimas(_ v: Double) -> Int {
        guard v.isFinite else { return 0 }
        return Int((max(-1, min(1, v)) * 1000).rounded())
    }

    /// Mando físico y entrada externa: intercambiar e invertir ejes (Ajustes del mando).
    static func corregirEjes(pan: Int, tilt: Int, intercambiar: Bool, invertirPan: Bool, invertirTilt: Bool) -> (pan: Int, tilt: Int) {
        var p = pan, t = tilt
        if intercambiar { swap(&p, &t) }
        if invertirPan { p = -p }
        if invertirTilt { t = -t }
        return (p, t)
    }

    /// Joystick de la pantalla: desplazamiento en puntos (radio 60) → milésimas. Derecha = PAN +, arriba = TILT +.
    static func joystickPantalla(dx: Double, dy: Double, radio: Double = 60) -> (pan: Int, tilt: Int) {
        (milesimas(dx / radio), milesimas(-dy / radio))
    }

    /// Flechas del teclado, con el sentido de siempre de TOKQI Controller (→ da PAN negativo, ↓ da TILT negativo).
    static func flechas(derecha: Bool, izquierda: Bool, abajo: Bool, arriba: Bool) -> (pan: Int, tilt: Int) {
        let h = (derecha ? 1 : 0) - (izquierda ? 1 : 0), v = (abajo ? 1 : 0) - (arriba ? 1 : 0)
        return (-h * 1000, -v * 1000)
    }

    /// Movimiento suave en milésimas: pasos finos mientras se mueve y la rampa de frenado de siempre al soltar
    /// (antes 8 de 127 cada 30 ms; ahora 63 de 1000).
    static func acercar(_ actual: Int, _ objetivo: Int) -> Int {
        let error = abs(objetivo - actual)
        let paso = objetivo == 0 ? 63 : min(31, max(8, Int((Double(error) * 0.35).rounded(.up))))
        if actual < objetivo { return min(objetivo, actual + paso) }
        if actual > objetivo { return max(objetivo, actual - paso) }
        return actual
    }

    /// Botones Probar PAN / TILT: `bytes` sobre el centro con la escala vigente (138 = 128 + 10 con la escala probada).
    static func milesimasPrueba(bytes: Int, escala: Double) -> Int {
        guard escala.isFinite, escala > 0 else { return 0 }
        return min(1000, Int((Double(bytes) / escala * 1000).rounded(.up)))
    }

    /// Deslizador "Velocidad máxima" (0,1..1) leído de UserDefaults.
    static func limitarMaximo(_ v: Double?) -> Double {
        guard let v, v.isFinite else { return 1 }
        return max(maximoMinimo, min(1, v))
    }

    /// ¿Puede mandar el autónomo? Solo en modo autónomo, sin DETENER y si nadie tocó el control manual en `manualGana` s.
    static func autonomoPuedeMandar(modoAutonomo: Bool, detenido: Bool, ahora: Double, ultimaManual: Double) -> Bool {
        modoAutonomo && !detenido && ahora - ultimaManual >= manualGana
    }

    /// ¿Hay un cuadro analizado reciente? (sin imagen nueva en 300 ms el autónomo se frena).
    static func cuadroFresco(ahora: Double, ultimoCuadro: Double?) -> Bool {
        guard let u = ultimoCuadro else { return false }
        return ahora - u <= cuadroVence
    }

    /// Orden del seguidor (-1..1; pan > 0 derecha, tilt > 0 abajo) → milésimas hacia el gimbal.
    /// invertir: gimbal montado al revés (solo cambia lo que sale, no lo que cree el seguidor).
    static func ordenAutonoma(pan: Double, tilt: Double, invertirPan: Bool, invertirTilt: Bool) -> (pan: Int, tilt: Int) {
        (milesimas(pan) * (invertirPan ? -1 : 1), milesimas(tilt) * (invertirTilt ? -1 : 1))
    }

    /// Detecciones → lo que usa el seguidor (igual que VivoServicio del iPhone): todas las pelotas con su confianza
    /// (el seguidor filtra) y los pies de los jugadores con confianza ≥ umbral.
    static func paraSeguidor(_ cajas: [CajaDetectada], umbral: Double)
        -> (pelotas: [(x: Double, y: Double, conf: Double)], pies: [(x: Double, y: Double)]) {
        let pelotas = cajas.filter { $0.clase.tipo == .balon }.map { (x: $0.cx, y: $0.cy, conf: $0.confianza) }
        let pies = cajas.filter { ($0.clase.tipo == .jugador || $0.clase.tipo == .arquero) && $0.confianza >= umbral }
            .map { (x: $0.pieX, y: $0.pieY) }
        return (pelotas, pies)
    }
}
