// Copiado sin cambios de Shinbito/cerritos-camera-ios, rama iphone-completa (bca3947), CerritosCamera/GimbalProtocol.swift.
// No editar aquí: si cambia en el iPhone, volver a copiarlo (así TOKQI Controller y Cerritos Cámara no se separan).
import Foundation

/// Interoperability implementation based on the MIT-licensed OpenGimbal project.
/// M02 is advertised as M0X/MOX by TOKQI. Keep motion writes behind the handshake.
enum GimbalProtocol {
    static let service = "FFE0"
    static let write = "FFE1"
    static let notify = "FFE2"
    static let handshakeRaw = Data([0x48, 0x04, 0x00, 0x04])
    static let handshakeWrapped = Data([0x01, 0x09, 0x04, 0x48, 0x04, 0x00, 0x04])
    static let center = 128
    static let portraitOrientation = 17

    static func isTOKQIM02(_ name: String?) -> Bool {
        guard let name = name?.uppercased() else { return false }
        return name.hasPrefix("MOX-") || name.hasPrefix("M0X-") || name.hasPrefix("M02-") || name.contains("TOKQI M02")
    }

    /// Formato CONFIRMADO con una captura real de Gimbal Show (seguimiento facial, 49 tramas, todas coinciden):
    ///   01 09 06 | 48 06 01 X Y CS
    ///   X, Y = velocidad en cada eje, 128 (0x80) = quieto. Gimbal Show envió valores entre 112 y 145.
    ///   CS = (XOR de [06, 01, X, Y] + X) & 0xFF
    static func stickFrame(x: Int, y: Int) -> Data {
        let xb = UInt8(min(255, max(0, x))), yb = UInt8(min(255, max(0, y)))
        let inner: [UInt8] = [0x48, 0x06, 0x01, xb, yb]
        var xor: UInt8 = 0
        for b in inner.dropFirst() { xor ^= b }
        let checksum = xor &+ xb
        let frame = inner + [checksum]
        return Data([0x01, 0x09, UInt8(frame.count)] + frame)
    }

    /// The M0X status stream uses 84, length, type, payload, checksum.
    static func containsDeviceInfoPacket(_ data: Data) -> Bool {
        let bytes = [UInt8](data)
        guard bytes.count >= 4 else { return false }
        for start in bytes.indices where bytes[start] == 0x84 {
            guard start + 3 < bytes.count else { continue }
            let length = Int(bytes[start + 1])
            guard length >= 4, start + length <= bytes.count, (bytes[start + 2] == 0 || bytes[start + 2] == 1) else { continue }
            let frame = Array(bytes[start..<(start + length)])
            var checksum = 0
            for i in 1..<(frame.count - 1) { checksum ^= Int(frame[i]) }
            if frame.count >= 5 { checksum = (checksum + Int(frame[3])) & 0xFF }
            if checksum == Int(frame[frame.count - 1]) { return true }
        }
        return false
    }
}
