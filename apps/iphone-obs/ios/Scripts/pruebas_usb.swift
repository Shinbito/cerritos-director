import Foundation

@main struct USBTests {
    static func main() {
        let name = "CerritosUSB-" + UUID().uuidString
        let d = UserDefaults(suiteName: name)!
        defer { d.removePersistentDomain(forName: name) }
        precondition(CameraWire.jpegQuality(in: d) == 0.90)
        d.set(0.1, forKey: "usbJPEGQuality")
        precondition(CameraWire.jpegQuality(in: d) == 0.85)
        d.set(1.0, forKey: "usbJPEGQuality")
        precondition(CameraWire.jpegQuality(in: d) == 0.92)
        precondition(CameraWire.bitrate(in: d) == 20_000_000)
        d.set(100, forKey: "usbBitrateMbps")
        precondition(CameraWire.bitrate(in: d) == 25_000_000)
        let jpeg = Data([255,216,255,217])
        let advertised = CameraWire.advertise(jpeg: jpeg, metrics: ["codecs": ["h264", "hevc"]])
        precondition(advertised.prefix(4) == Data([255,216,255,239]))
        precondition(advertised[6..<11] == Data("CCAM2".utf8))
        precondition(advertised.suffix(2) == jpeg.suffix(2))
        let payload = Data([0,0,0,1,0x65])
        let packet = CameraWire.videoPacket(payload: payload, sequence: 42, uptimeNS: 123,
            flags: 0, codec: 1, key: true, width: 1920, height: 1080, thermal: 0,
            quality: 0.90, bitrate: 20_000_000, captureFPS: 60, sentFPS: 59, ackMS: 4)!
        precondition(packet.count == 48 + payload.count)
        precondition(packet[4] == 2 && packet[7] == 48 && packet[24] == 1 && packet[25] == 1)
        precondition(CameraWire.acknowledgement(Data(packet[12..<16])) == 42)
        precondition(packet.suffix(payload.count) == payload)
        // Mismo vector BE que protocol/fixtures-v2.json y test_calidad_usb.py.
        let expected = "4343414d02000030000000050000002a000000000000007b0101005a0780043801312d001770170c00000fa000000000"
        precondition(packet.prefix(48).map { String(format: "%02x", $0) }.joined() == expected)
        precondition(CameraWire.videoPacket(payload: Data(), sequence: 1, uptimeNS: 0, flags: 0,
            codec: 1, key: true, width: 1920, height: 1080, thermal: 0, quality: 0.9,
            bitrate: 20_000_000, captureFPS: 0, sentFPS: 0, ackMS: 0) == nil)
        print("14 comprobaciones USB correctas")
    }
}
