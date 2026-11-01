import Foundation

enum CameraWire {
    static let port: UInt16 = 2345
    static let maximumJPEG = 8 * 1024 * 1024
    /// Órdenes del PC (mismo canal y tamaño que el ACK: 4 bytes BE). Valores fuera del rango de secuencias de una sesión.
    static let commandRecord: UInt32 = 0xC0DE_0001
    static let commandStop: UInt32 = 0xC0DE_0002
    /// flags de la cabecera: bit 0 = el iPhone está grabando su copia local.
    static let flagRecording: UInt8 = 1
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
        return data.reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
    }
}
