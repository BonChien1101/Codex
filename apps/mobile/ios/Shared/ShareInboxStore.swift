import Foundation

enum ShareInboxStore {
  private enum InboxError: Error {
    case appGroupUnavailable
  }

  static func save(_ text: String) throws {
    let directory = try inboxDirectory()
    let milliseconds = Int64(Date().timeIntervalSince1970 * 1_000)
    let file = directory.appendingPathComponent("\(milliseconds)-\(UUID().uuidString).txt")
    try Data(text.utf8).write(to: file, options: .atomic)
  }

  static func takeSharedTexts() throws -> [String] {
    let manager = FileManager.default
    let files = try manager.contentsOfDirectory(
      at: inboxDirectory(),
      includingPropertiesForKeys: nil,
      options: .skipsHiddenFiles
    )
    return files
      .filter { $0.pathExtension == "txt" }
      .sorted { $0.lastPathComponent < $1.lastPathComponent }
      .compactMap { file in
        guard let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
        do {
          try manager.removeItem(at: file)
          return text
        } catch {
          return nil
        }
      }
  }

  private static func inboxDirectory() throws -> URL {
    let manager = FileManager.default
    guard
      let group = Bundle.main.object(forInfoDictionaryKey: "NotiShareAppGroup") as? String,
      let container = manager.containerURL(forSecurityApplicationGroupIdentifier: group)
    else {
      throw InboxError.appGroupUnavailable
    }
    let directory = container.appendingPathComponent("ShareInbox", isDirectory: true)
    try manager.createDirectory(at: directory, withIntermediateDirectories: true)
    return directory
  }
}
