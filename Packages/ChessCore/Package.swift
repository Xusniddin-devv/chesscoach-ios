// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ChessCore",
    defaultLocalization: "en",
    platforms: [.macOS(.v14), .iOS("26.0")],
    products: [
        .library(name: "ChessCore", targets: ["ChessCore"]),
    ],
    dependencies: [
        .package(url: "https://github.com/chesskit-studio/chesskit-swift", exact: "0.17.0"),
    ],
    targets: [
        .target(
            name: "ChessCore",
            dependencies: [.product(name: "ChessKit", package: "chesskit-swift")],
            resources: [
                .copy("Resources/openings.json"),
                .copy("Resources/puzzles.json"),
                .copy("Resources/lessons.json"),
                // Coach sentences, lesson text, plan and goal names; English keys.
                .process("Resources/Localizable.xcstrings"),
            ]
        ),
        // Dev-time tool: scripts/gen-openings.sh regenerates Resources/openings.json.
        .executableTarget(name: "GenOpenings", dependencies: ["ChessCore"]),
        .testTarget(name: "ChessCoreTests", dependencies: ["ChessCore"], resources: [.copy("Fixtures")]),
    ],
    swiftLanguageModes: [.v6]
)
