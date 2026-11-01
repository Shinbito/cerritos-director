import Foundation

enum CameraWire {
    static let port: UInt16 = 2345
    static let maximumJPEG = 8 * 1024 * 1024
    static func packet(jpeg: Data, sequence: UInt32, uptimeNS: UInt64) -> Data? {
        guard !jpeg.isEmpty, jpeg.count <= maximumJPEG else { return nil }
        var data = Data([0x43, 0x43, 0x41, 0x4D, 1, 0, 0, 24])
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
