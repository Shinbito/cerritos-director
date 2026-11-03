import Foundation

/// Grabacion local. El envio USB tiene su propio limite de 30/60 c/s.
struct RecordingProfile: Equatable {
    static let key4K = "record4K"
    let width: Int
    let height: Int
    let fps: Int

    static func candidates(allow4K: Bool) -> [RecordingProfile] {
        let sizes: [(Int, Int)] = (allow4K ? [(3840, 2160)] : []) + [(1920, 1080), (1280, 720)]
        return sizes.flatMap { size in
            [60, 30].map { RecordingProfile(width: size.0, height: size.1, fps: $0) }
        }
    }
    static func requested(in defaults: UserDefaults = .standard) -> [RecordingProfile] {
        // Una clave ausente significa HD: nunca activar 4K por capacidad del telefono.
        candidates(allow4K: defaults.bool(forKey: key4K))
    }
    var bitrate: Int {
        if height >= 2160 { return fps >= 60 ? 60_000_000 : 40_000_000 }
        if height >= 1080 { return fps >= 60 ? 18_000_000 : 12_000_000 }
        return fps >= 60 ? 10_000_000 : 7_000_000
    }
    var label: String {
        let size = height >= 2160 ? "4K" : "\(height)p"
        return "\(size)\(fps) HEVC"
    }
    func dimensions(horizontal: Bool) -> (width: Int, height: Int) {
        horizontal ? (width, height) : (height, width)
    }
}
