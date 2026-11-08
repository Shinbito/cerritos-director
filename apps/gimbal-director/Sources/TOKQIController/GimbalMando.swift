// Copiado sin cambios de Shinbito/cerritos-camera-ios, rama iphone-completa (bca3947), CerritosCamera/GimbalMando.swift.
// No editar aquí: si cambia en el iPhone, volver a copiarlo (así TOKQI Controller y Cerritos Cámara no se separan).
import Foundation

/// Lógica del puente del gimbal, sin red ni Bluetooth (CCAM-GIMBAL.md; copia de `PuenteIphone` de
/// iphone_gimbal_falso.py). Órdenes -> velocidad vigente -> trama BLE en cada tick. `ahora` en segundos (uptime).
/// No es segura entre hilos: la usa solo la cola de GimbalPuente.
struct MandoGimbal {
    static let seguro = 0.300         // sin orden en 300 ms -> quieto
    /// Escala por defecto (la velocidad máxima probada al principio). Desde el PC se puede subir hasta escalaMaxima con
    /// gimbal_config {"accion":"escala","pan":48,"tilt":36}; queda guardada en el iPhone.
    static let escalaPan = 24.0, escalaTilt = 18.0
    static let escalaMaxima = 100.0    // 128 ± 100 sigue dentro del byte del stick
    static func limitarEscala(_ v: Double?, defecto: Double) -> Double {
        guard let v = v, v.isFinite else { return defecto }
        return max(1, min(escalaMaxima, v))
    }

    struct Orden: Equatable {
        var seq: UInt32, tMs: UInt32, pan: Int16, tilt: Int16, modo: UInt8
    }
    /// 16 bytes BE del cuerpo de gimbal_cmd.
    static func decodificarOrden(_ cuerpo: Data) -> Orden? {
        guard cuerpo.count == 16 else { return nil }
        let b = [UInt8](cuerpo)
        func u32(_ i: Int) -> UInt32 { CameraWire.word(Data(b[i..<i + 4])) }
        func i16(_ i: Int) -> Int16 { Int16(bitPattern: UInt16(b[i]) << 8 | UInt16(b[i + 1])) }
        return Orden(seq: u32(0), tMs: u32(4), pan: i16(8), tilt: i16(10), modo: b[12])
    }
    /// 8 bytes BE del cuerpo de gimbal_stop: seq, motivo.
    static func decodificarStop(_ cuerpo: Data) -> (seq: UInt32, motivo: UInt32)? {
        guard cuerpo.count == 8 else { return nil }
        let b = [UInt8](cuerpo)
        return (CameraWire.word(Data(b[0..<4])), CameraWire.word(Data(b[4..<8])))
    }
    /// a es más nuevo que b, con wrap de 32 bits.
    static func posterior(_ a: UInt32, _ b: UInt32) -> Bool {
        let d = a &- b
        return d > 0 && d < 0x8000_0000
    }
    /// Milésimas -> bytes del stick (truncado hacia 0, como gimbal_ble.py / AutomationBridge.swift).
    static func stick(pan: Int, tilt: Int, escalaPan ep: Double = MandoGimbal.escalaPan,
                      escalaTilt et: Double = MandoGimbal.escalaTilt) -> (x: Int, y: Int) {
        let p = Double(max(-1000, min(1000, pan))), t = Double(max(-1000, min(1000, tilt)))
        return (GimbalProtocol.center + Int(p / 1000 * ep), GimbalProtocol.center + Int(t / 1000 * et))
    }
    static func trama(pan: Int, tilt: Int, escalaPan ep: Double = MandoGimbal.escalaPan,
                      escalaTilt et: Double = MandoGimbal.escalaTilt) -> Data {
        let s = stick(pan: pan, tilt: tilt, escalaPan: ep, escalaTilt: et)
        return GimbalProtocol.stickFrame(x: s.x, y: s.y)
    }
    /// Trama con la escala vigente de este mando.
    func tramaActual(pan: Int, tilt: Int) -> Data {
        MandoGimbal.trama(pan: pan, tilt: tilt, escalaPan: escalaPanActual, escalaTilt: escalaTiltActual)
    }

    /// Límite de Ajustes (0..1, nunca más de 1).
    var maxPan = 1.0, maxTilt = 1.0
    /// Escala vigente (gimbal_config "escala"; por defecto la probada).
    var escalaPanActual = MandoGimbal.escalaPan, escalaTiltActual = MandoGimbal.escalaTilt
    private(set) var pan = 0, tilt = 0           // milésimas vigentes
    private(set) var ultimoSeq: UInt32?          // último CMD/STOP del Director
    private(set) var horaSeq = -Double.infinity  // llegada de ultimoSeq
    private(set) var horaOrden = -Double.infinity  // última orden que mueve (Director o autónomo)
    private(set) var horaDirector = -Double.infinity  // último gimbal_cmd por USB
    private(set) var stopSeq: UInt32?
    private(set) var detenido = false            // DETENER enganchado
    private(set) var frenado = false             // el seguro de 300 ms está actuando

    init(maxPan: Double = 1, maxTilt: Double = 1) { self.maxPan = maxPan; self.maxTilt = maxTilt }

    private func limitar(_ v: Int, _ maximo: Double) -> Int {
        let l = Int((max(0, min(1, maximo.isFinite ? maximo : 1)) * 1000).rounded())
        return max(-l, min(l, v))
    }
    /// gimbal_cmd del Director. Devuelve false si se descartó (seq viejo o cruzado con un STOP).
    @discardableResult
    mutating func ordenDirector(_ o: Orden, ahora: Double) -> Bool {
        if let s = stopSeq, !Self.posterior(o.seq, s) { return false }
        if let u = ultimoSeq, !Self.posterior(o.seq, u) { return false }
        ultimoSeq = o.seq; horaSeq = ahora; horaOrden = ahora; horaDirector = ahora
        if !detenido { pan = limitar(Int(o.pan), maxPan); tilt = limitar(Int(o.tilt), maxTilt) }
        return true
    }
    /// Orden del modo autónomo (milésimas): mismo camino de límite, seguro y DETENER, sin tocar las secuencias.
    mutating func ordenLocal(pan p: Int, tilt t: Int, ahora: Double) {
        horaOrden = ahora
        if !detenido { pan = limitar(p, maxPan); tilt = limitar(t, maxTilt) }
    }
    /// gimbal_stop: quieto ya; motivo 1 engancha DETENER. Quien llama escribe la trama quieta en ese momento.
    mutating func stop(seq: UInt32, motivo: UInt32, ahora: Double) {
        stopSeq = seq; ultimoSeq = seq; horaSeq = ahora
        if motivo == 1 { detenido = true }
        pan = 0; tilt = 0
    }
    /// Botón Detener del iPhone: igual que STOP motivo 1, pero local.
    mutating func detener() { detenido = true; pan = 0; tilt = 0 }
    mutating func reanudar() { detenido = false }
    /// USB cortado, app al fondo, Bluetooth perdido: quieto hasta la próxima orden.
    mutating func quieto() { pan = 0; tilt = 0; horaOrden = -Double.infinity }
    /// Nueva conexión USB: secuencias del Director desde cero (el receptor nuevo empieza otra vez en 1).
    mutating func nuevaConexion() {
        ultimoSeq = nil; stopSeq = nil; horaSeq = -Double.infinity; horaDirector = -Double.infinity
        quieto()
    }
    /// Lo que sale por Bluetooth en este tick (aplica el seguro). Milésimas efectivas.
    mutating func salida(ahora: Double) -> (pan: Int, tilt: Int) {
        let vigente = ahora - horaOrden <= Self.seguro
        frenado = !vigente
        return vigente && !detenido ? (pan, tilt) : (0, 0)
    }
    func retenidoMS(ahora: Double) -> Double {
        ultimoSeq == nil ? 0 : max(0, ahora - horaSeq) * 1000
    }
}
