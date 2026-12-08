import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
  private let statusLabel = UILabel()
  private let doneButton = UIButton(type: .system)
  private var finished = false

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

    let title = UILabel()
    title.text = "Chia sẻ với Noti"
    title.font = .preferredFont(forTextStyle: .headline)
    title.adjustsFontForContentSizeCategory = true
    statusLabel.text = "Đang nhận nội dung…"
    statusLabel.font = .preferredFont(forTextStyle: .body)
    statusLabel.adjustsFontForContentSizeCategory = true
    statusLabel.numberOfLines = 0
    doneButton.setTitle("Hủy", for: .normal)
    doneButton.addTarget(self, action: #selector(close), for: .touchUpInside)

    let stack = UIStackView(arrangedSubviews: [title, statusLabel, doneButton])
    stack.axis = .vertical
    stack.spacing = 16
    stack.alignment = .leading
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    let margins = view.layoutMarginsGuide
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: margins.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: margins.trailingAnchor),
      stack.centerYAnchor.constraint(equalTo: margins.centerYAnchor)
    ])

    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    let candidates = [UTType.url.identifier, UTType.plainText.identifier].flatMap { type in
      providers.filter { $0.hasItemConformingToTypeIdentifier(type) }.map { ($0, type) }
    }
    receive(candidates[...])
  }

  private func receive(_ candidates: ArraySlice<(NSItemProvider, String)>) {
    guard let (provider, identifier) = candidates.first else {
      save("")
      return
    }
    provider.loadItem(forTypeIdentifier: identifier, options: nil) { [weak self] item, _ in
      let text = (item as? URL)?.absoluteString
        ?? (item as? String)
        ?? (item as? Data).flatMap { String(data: $0, encoding: .utf8) }
      DispatchQueue.main.async { [weak self] in
        guard let self = self, !self.finished else { return }
        if let text = text, !text.isEmpty {
          self.save(text)
        } else {
          self.receive(candidates.dropFirst())
        }
      }
    }
  }

  private func save(_ text: String) {
    do {
      try ShareInboxStore.save(text)
      statusLabel.text = "Đã nhận nội dung. Mở Noti để xem trước."
    } catch {
      statusLabel.text = "Không thể lưu nội dung chia sẻ. Hãy thử lại."
    }
    doneButton.setTitle("Xong", for: .normal)
  }

  @objc private func close() {
    finished = true
    extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
  }
}
