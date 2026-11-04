// swift-tools-version: 5.7
import PackageDescription

let package = Package(
    name: "TOKQIController",
    platforms: [.macOS(.v12)],
    products: [.executable(name: "TOKQIController", targets: ["TOKQIController"])],
    targets: [.executableTarget(name: "TOKQIController", path: "Sources/TOKQIController")]
)
