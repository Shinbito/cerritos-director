import Foundation

@main struct RecordingTests {
    static func main() {
        let suite = "CerritosRecordingTests-" + UUID().uuidString
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let hd = RecordingProfile(width: 1920, height: 1080, fps: 60)
        precondition(RecordingProfile.requested(in: defaults).first == hd, "Instalacion nueva debe usar HD60")
        precondition(!RecordingProfile.requested(in: defaults).contains { $0.height >= 2160 }, "4K apagado por defecto")
        precondition(hd.bitrate == 18_000_000, "Bitrate HD60")
        precondition(hd.dimensions(horizontal: false).width == 1080, "Orientacion vertical")
        precondition(hd.dimensions(horizontal: true).height == 1080, "Orientacion horizontal")
        defaults.set(true, forKey: RecordingProfile.key4K)
        let uhd = RecordingProfile.requested(in: defaults)
        precondition(uhd.first?.height == 2160 && uhd.first?.fps == 60, "4K60 solo al activarlo")
        precondition(uhd.contains(hd), "4K no disponible debe poder volver a HD60")
        // Simular capacidades reales: elegir el primer perfil soportado, sin inventar 60 fps.
        let disponibles = [RecordingProfile(width: 1920, height: 1080, fps: 30)]
        precondition(uhd.first(where: { disponibles.contains($0) }) == disponibles[0], "Respaldo HD30")
        defaults.set(false, forKey: RecordingProfile.key4K)
        precondition(RecordingProfile.requested(in: defaults).first == hd, "Volver a HD")
        print("9 comprobaciones de grabacion correctas")
    }
}
