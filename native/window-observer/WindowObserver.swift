import AppKit
import CoreGraphics
import CryptoKit
import ScreenCaptureKit
import Vision

struct Window: Codable {
    let id: String
    let app: String
    let title: String
    let foreground: Bool
}

struct Result: Codable {
    let status: String
    var windows: [Window]? = nil
    var window: Window? = nil
    var lines: [String]? = nil
    var image: Data? = nil
}

private func unlocked() -> Bool {
    guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
          session[kCGSessionOnConsoleKey as String] as? Bool == true,
          session[kCGSessionLoginDoneKey as String] as? Bool == true,
          session[kCGSessionUserIDKey as String] as? Int == Int(getuid()) else { return false }
    return session["CGSSessionScreenIsLocked"] as? Bool != true
}

private let excluded = Set([
    "com.apple.loginwindow", "com.apple.ScreenSaver.Engine", "com.apple.keychainaccess",
    "com.apple.Passwords", "com.agilebits.onepassword", "com.1password.1password",
    "com.bitwarden.desktop", "org.keepassxc.keepassxc"
].map { $0.lowercased() })

private func processStart(_ process: NSRunningApplication) -> String? {
    var data = proc_bsdinfo()
    let size = Int32(MemoryLayout<proc_bsdinfo>.size)
    if proc_pidinfo(process.processIdentifier, PROC_PIDTBSDINFO, 0, &data, size) == size && data.pbi_start_tvsec > 0 {
        return "\(data.pbi_start_tvsec).\(data.pbi_start_tvusec)"
    }
    return process.launchDate.map { String($0.timeIntervalSince1970) }
}

private func onScreenWindows() -> [(CGWindowID, Window)] {
    let active = NSWorkspace.shared.frontmostApplication?.processIdentifier
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let foremost = list.first { ($0[kCGWindowOwnerPID as String] as? pid_t) == active && ($0[kCGWindowLayer as String] as? Int) == 0 && ($0[kCGWindowAlpha as String] as? Double ?? 0) > 0 }
    let activeID = foremost?[kCGWindowNumber as String] as? CGWindowID
    return list.compactMap { item in
        guard item[kCGWindowLayer as String] as? Int == 0,
              (item[kCGWindowAlpha as String] as? Double ?? 0) > 0,
              (item[kCGWindowSharingState as String] as? Int ?? 0) != 0,
              let id = item[kCGWindowNumber as String] as? CGWindowID,
              let pid = item[kCGWindowOwnerPID as String] as? pid_t,
              let process = NSRunningApplication(processIdentifier: pid),
              let bundle = process.bundleIdentifier, !excluded.contains(bundle.lowercased()),
              let launch = processStart(process),
              let title = item[kCGWindowName as String] as? String, !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let bounds = item[kCGWindowBounds as String] as? NSDictionary,
              let frame = CGRect(dictionaryRepresentation: bounds), frame.width >= 100, frame.height >= 80 else { return nil }
        let identity = [bundle, String(pid), launch, String(id), title].joined(separator: "\0")
        let key = SHA256.hash(data: Data(identity.utf8)).map { String(format: "%02x", $0) }.joined()
        return (id, Window(id: key, app: String((process.localizedName ?? bundle).prefix(80)), title: String(title.prefix(150)), foreground: id == activeID))
    }
}

@available(macOS 14.0, *)
private func capture(_ key: String, foreground: Bool, includeImage: Bool) async throws -> Result {
    guard let (number, _) = onScreenWindows().first(where: { $0.1.id == key && (!foreground || $0.1.foreground) }) else { return Result(status: "window_changed") }
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    guard let target = content.windows.first(where: { $0.windowID == number }), unlocked(),
          onScreenWindows().contains(where: { $0.0 == number && $0.1.id == key && (!foreground || $0.1.foreground) }) else { return Result(status: "window_changed") }
    let filter = SCContentFilter(desktopIndependentWindow: target)
    let config = SCStreamConfiguration()
    let scale = min(2.0, 1600 / max(target.frame.width, target.frame.height, 1))
    config.width = max(1, Int(target.frame.width * scale))
    config.height = max(1, Int(target.frame.height * scale))
    config.showsCursor = false
    config.capturesAudio = false
    let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    guard unlocked(), let (_, window) = onScreenWindows().first(where: { $0.0 == number && $0.1.id == key && (!foreground || $0.1.foreground) }) else { return Result(status: "window_changed") }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    let languages = (try? request.supportedRecognitionLanguages()) ?? []
    let desired = ["zh-Hans", "en-US"].filter { languages.contains($0) }
    if !desired.isEmpty { request.recognitionLanguages = desired }
    do { try VNImageRequestHandler(cgImage: image).perform([request]) } catch { /* a frame can still be read by the opted-in vision service */ }
    let lines = (request.results ?? []).prefix(40).compactMap { result -> String? in
        guard let text = result.topCandidates(1).first, text.confidence >= 0.45 else { return nil }
        return String(text.string.prefix(240))
    }
    let visual = includeImage && lines.joined().count < 32
        ? NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.7]) : nil
    return Result(status: "observed", window: window, lines: lines, image: visual)
}

@main
struct Observer {
    @MainActor static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        let command = args.first ?? ""
        let output: Result
        if #available(macOS 14.0, *) {
            if !unlocked() { output = Result(status: "locked_or_inactive") }
            else if command == "request" { output = Result(status: (CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()) ? "ready" : "permission_required") }
            else if !CGPreflightScreenCaptureAccess() { output = Result(status: "permission_required") }
            else if command == "status" { output = Result(status: "ready") }
            else if command == "list" { output = Result(status: "ready", windows: Array(onScreenWindows().prefix(60).map(\.1))) }
            else if command == "capture", args.count >= 2, args[1].count == 64 {
                do { output = try await capture(args[1], foreground: args.contains("--foreground"), includeImage: args.contains("--image")) }
                catch { output = Result(status: "capture_unavailable") }
            } else { output = Result(status: "invalid_request") }
        } else { output = Result(status: "unsupported") }
        if let bytes = try? JSONEncoder().encode(output) { FileHandle.standardOutput.write(bytes) }
    }
}
