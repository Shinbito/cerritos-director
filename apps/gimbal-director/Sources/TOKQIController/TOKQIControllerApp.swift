import SwiftUI

@main
struct TOKQIControllerApp: App {
    @StateObject private var ble = BLEController()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(ble)
                .frame(minWidth: 920, minHeight: 560)
                .preferredColorScheme(.dark)
        }
        .windowStyle(.hiddenTitleBar)
    }
}
