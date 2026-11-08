// Copiado sin cambios de Shinbito/cerritos-camera-ios, rama iphone-completa (bca3947), CerritosCamera/CameraWire.swift.
// No editar aquí: si cambia en el iPhone, volver a copiarlo (así TOKQI Controller y Cerritos Cámara no se separan).
import Foundation

enum CameraWire {
    static let port: UInt16 = 2345
    static let maximumJPEG = 8 * 1024 * 1024
    /// Caudal JPEG que el ajuste automatico no supera: ~80% de lo que rinde USB 2 por usbmux.
    static let usbBudgetMBps = 28.0
    /// Órdenes del PC (mismo canal y tamaño que el ACK: 4 bytes BE). Valores fuera del rango de secuencias de una sesión.
    static let commandRecord: UInt32 = 0xC0DE_0001
    static let commandStop: UInt32 = 0xC0DE_0002
    static let commandZoom: UInt32 = 0xC0DE_0003 // luego dos float32 BE: factor, velocidad
    static let commandFPS: UInt32 = 0xC0DE_0004 // luego uint32 BE: 30 o 60
    static let commandVideo: UInt32 = 0xC0DE_0005 // luego uint32 BE: 0 JPEG, 1 H264, 2 HEVC
    static let commandQuality: UInt32 = 0xC0DE_0006 // luego uint32 BE: 85..92
    static let commandBitrate: UInt32 = 0xC0DE_0007 // luego uint32 BE: 15..25 Mbit/s
    // Gimbal TOKQI por el cable (CCAM-GIMBAL.md). Solo llegan si la app anunció "gimbal": 1 en el APP15.
    static let commandGimbal: UInt32 = 0xC0DE_0008       // + 16 bytes: seq, t_ms, pan i16, tilt i16, modo u8, flags u8, res u16
    static let commandGimbalStop: UInt32 = 0xC0DE_0009   // + 8 bytes: seq, motivo (0 quieto, 1 DETENER enganchado)
    static let commandGimbalConfig: UInt32 = 0xC0DE_000A // + uint32 largo (1..1024) + JSON
    /// Ninguna secuencia de cuadro cae en 0xC0DE0001...reservedLast (órdenes actuales y futuras).
    static let reservedLast: UInt32 = 0xC0DE_000F
    static let maximumGimbalConfig = 1024
    static let maximumGimbalStatus = 4096
    /// Largo fijo del cuerpo de cada orden (Config: los 4 bytes de largo; el JSON se lee aparte).
    static func commandLength(_ command: UInt32) -> Int? {
        switch command {
        case commandZoom, commandGimbalStop: return 8
        case commandFPS, commandVideo, commandQuality, commandBitrate, commandGimbalConfig: return 4
        case commandGimbal: return 16
        default: return nil
        }
    }
    /// gimbal_estado: cabecera de 24 bytes "CCGM", version 1, tipo 1, 24, largo, ultimo_seq, uptime ns + JSON. No es cuadro.
    static func gimbalStatus(json: Data, lastSeq: UInt32, uptimeNS: UInt64) -> Data? {
        guard !json.isEmpty, json.count <= maximumGimbalStatus else { return nil }
        var data = Data([0x43, 0x43, 0x47, 0x4d, 1, 1, 0, 24])
        append(UInt64(json.count), bytes: 4, to: &data)
        append(UInt64(lastSeq), bytes: 4, to: &data)
        append(uptimeNS, bytes: 8, to: &data)
        data.append(json)
        return data
    }
    static func jpegQuality(in defaults: UserDefaults = .standard) -> Double {
        let value = defaults.object(forKey: "usbJPEGQuality") as? Double ?? 0.90
        return value.isFinite ? max(0.85, min(0.92, value)) : 0.90
    }
    static func bitrate(in defaults: UserDefaults = .standard) -> Int {
        let value = defaults.object(forKey: "usbBitrateMbps") as? Int ?? 20
        return max(15, min(25, value)) * 1_000_000
    }
    /// APP15 se ignora en receptores JPEG antiguos. Solo quien ve CCAM2 puede negociar v2.
    static func advertise(jpeg: Data, metrics: [String: Any]) -> Data {
        guard jpeg.starts(with: [0xff, 0xd8]),
              let json = try? JSONSerialization.data(withJSONObject: metrics), json.count <= 1024 else { return jpeg }
        var result = Data([0xff, 0xd8, 0xff, 0xef])
        append(UInt64(json.count + 7), bytes: 2, to: &result)
        result.append(Data("CCAM2".utf8)); result.append(json); result.append(jpeg.dropFirst(2))
        return result
    }
    static func videoPacket(payload: Data, sequence: UInt32, uptimeNS: UInt64, flags: UInt8,
                            codec: UInt8, key: Bool, width: Int, height: Int, thermal: UInt8,
                            quality: Double, bitrate: Int, captureFPS: Double, sentFPS: Double, ackMS: Double) -> Data? {
        guard !payload.isEmpty, payload.count <= maximumJPEG, (1...2).contains(codec),
              width >= 2, height >= 2, width % 2 == 0, height % 2 == 0, max(width, height) <= 1920,
              thermal <= 3, quality.isFinite, (0.85...0.92).contains(quality),
              (15_000_000...25_000_000).contains(bitrate), captureFPS.isFinite,
              sentFPS.isFinite, ackMS.isFinite else { return nil }
        var data = Data([0x43, 0x43, 0x41, 0x4d, 2, flags, 0, 48])
        append(UInt64(payload.count), bytes: 4, to: &data)
        append(UInt64(sequence), bytes: 4, to: &data); append(uptimeNS, bytes: 8, to: &data)
        data.append(contentsOf: [codec, key ? 1 : 0, thermal, UInt8((quality * 100).rounded())])
        append(UInt64(width), bytes: 2, to: &data); append(UInt64(height), bytes: 2, to: &data)
        append(UInt64(bitrate), bytes: 4, to: &data)
        append(UInt64(max(0, min(65535, captureFPS * 100))), bytes: 2, to: &data)
        append(UInt64(max(0, min(65535, sentFPS * 100))), bytes: 2, to: &data)
        append(UInt64(max(0, min(Double(UInt32.max), ackMS * 1000))), bytes: 4, to: &data)
        append(0, bytes: 4, to: &data); data.append(payload)
        return data
    }
    /// flags de la cabecera: bit 0 = el iPhone está grabando su copia local.
    static let flagRecording: UInt8 = 1
    static func flags(recording: Bool, dualWide: Bool, zoom: Double) -> UInt8 {
        let quantized = UInt8(max(0, min(63, Int(((zoom - 1) * 16).rounded()))))
        return (recording ? flagRecording : 0) | (dualWide ? 2 | (quantized << 2) : 0)
    }
    static func packet(jpeg: Data, sequence: UInt32, uptimeNS: UInt64, flags: UInt8 = 0) -> Data? {
        guard !jpeg.isEmpty, jpeg.count <= maximumJPEG else { return nil }
        var data = Data([0x43, 0x43, 0x41, 0x4D, 1, flags, 0, 24])
        append(UInt64(jpeg.count), bytes: 4, to: &data)
        append(UInt64(sequence), bytes: 4, to: &data)
        append(uptimeNS, bytes: 8, to: &data)
        data.append(jpeg)
        return data
    }
    private static func append(_ value: UInt64, bytes: Int, to data: inout Data) {
        for shift in stride(from: (bytes - 1) * 8, through: 0, by: -8) {
            data.append(UInt8(truncatingIfNeeded: value >> shift))
        }
    }
    static func acknowledgement(_ data: Data) -> UInt32? {
        guard data.count == 4 else { return nil }
        return word(data)
    }
    /// uint32 BE de 4 bytes (acepta un Data recortado, con índices que no empiezan en 0).
    static func word(_ data: Data) -> UInt32 {
        return data.reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
    }
}
