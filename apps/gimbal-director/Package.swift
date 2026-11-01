// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "TOKQIController",
    platforms: [.macOS(.v13)],
    products: [.executable(name: "TOKQIController", targets: ["TOKQIController"])],
    targets: [.executableTarget(name: "TOKQIController", path: "Sources/TOKQIController")]
)
