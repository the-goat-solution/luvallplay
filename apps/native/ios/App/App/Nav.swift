import UIKit
import Capacitor

/// The system's own navigation controls on iPhone Duo (a foldable iPhone), for the page
/// (apps/app/src/lib/native/nav.ts): a standard `UITabBar` for the app's tabs, and a standard
/// `UINavigationBar` holding the messages and profile buttons (`UIBarButtonItem`s). On every other
/// device the plugin answers `available: false` and builds nothing, so the page keeps its own bars.
///
/// "Is this a Duo" is decided the way the page decides it (apps/app/src/lib/window-class.ts DUO_DISPLAYS):
/// the screen the window is on is one of the phone's two displays by size (the outer one, about 466 x 678
/// points, or the inner one opened flat, about 669 x 951, either way up). No new OS API is needed for that,
/// so this file is on every build, like `Status`.
///
/// The bars are added to the app's window above the web view, which is the view controller's whole view.
/// Added to the window (not to the web view) their own safe area is the system's alone. The room they take
/// is given to the page as `additionalSafeAreaInsets` on the shell's view controller, so the page's
/// `env(safe-area-inset-*)` already includes it, and is also reported as `insets` (the part the bars add on
/// top of the system's own safe area, in points).
///
/// While the phone is open like a book (a vertical fold, reported by `Fold`) the bars keep to the segment
/// on the trailing side of the fold, never across the hinge. With the fold flat or horizontal (the phone
/// set down like a laptop) the tab bar is on the bottom edge and the top bar on the top edge, which are the
/// lower and the upper segment there.
///
/// Methods:
/// - `get()` resolves `{ available, insets: { top, bottom, leading, trailing } }`.
/// - `set({ tabs: [{ id, label, symbol, badge? }], selected, messages: { badge, label }, profile: { label, initials, avatarUrl? }, visible })`
///   updates the bars and resolves the same report.
/// Events: `tabSelected { id }`, `messagesTapped`, `profileTapped`, `navChange { available, insets }`.
@objc(NavPlugin)
public final class NavPlugin: CAPPlugin, CAPBridgedPlugin, UITabBarDelegate, UINavigationBarDelegate {
    public let identifier = "NavPlugin"
    public let jsName = "Nav"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    // MARK: What the page asked for

    private struct Tab: Equatable {
        let id: String
        let label: String
        let symbol: String
        let badge: Int
    }

    private struct Config {
        var tabs: [Tab] = []
        var selected: String?
        var messagesBadge = 0
        var messagesLabel = ""
        var profileLabel = ""
        var profileInitials = ""
        var avatarURL: URL?
        var visible = true
    }

    // All of the state below is used on the main thread only (plugin methods hop there first).
    private var config: Config?
    private var lastReport: [String: Any]?
    private var relayoutScheduled = false
    /// The fold's vertical division, as the leading edge the bars must keep to (points, in the window's space); 0 when there is none.
    private var leadingConfine: CGFloat = 0

    // MARK: The bars (made when first needed, on a Duo only)

    private let bottomBar = UITabBar()
    private let topBar = UINavigationBar()
    private let navItem = UINavigationItem()
    private let messagesButton = UIButton(type: .system)
    private let messagesBadgeLabel = UILabel()
    private let profileButton = UIButton(type: .custom)
    private var installed = false
    private var tabLeading: NSLayoutConstraint?
    private var navLeading: NSLayoutConstraint?
    private var tabIds: [String] = []
    private var shownTabs: [Tab] = []
    private var shownAvatar: URL?

    // MARK: Is this a Duo

    /// iPhone Duo's two displays in points, short side first (window-class.ts DUO_DISPLAYS), and the slack the page allows.
    private static let duoDisplays: [(CGFloat, CGFloat)] = [(466, 678), (669, 951)]
    private static let duoTolerance: CGFloat = 10

    static func isDuoScreen(size: CGSize) -> Bool {
        let short = min(size.width, size.height)
        let long = max(size.width, size.height)
        return duoDisplays.contains { abs(short - $0.0) <= duoTolerance && abs(long - $0.1) <= duoTolerance }
    }

    private var host: UIViewController? { bridge?.viewController }

    private var screen: UIScreen? {
        if let s = host?.view.window?.windowScene?.screen { return s }
        return UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?.screen
    }

    private var available: Bool {
        guard let screen = screen else { return false }
        return NavPlugin.isDuoScreen(size: screen.bounds.size)
    }

    // MARK: Plugin methods (called off the main thread)

    @objc func get(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            call.resolve(self?.report() ?? ["available": false, "insets": NavPlugin.insetsDictionary(.zero)])
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        var next = Config()
        for entry in call.getArray("tabs", JSObject.self) ?? [] {
            guard let id = entry["id"] as? String, !id.isEmpty else { continue }
            next.tabs.append(Tab(id: id, label: entry["label"] as? String ?? id, symbol: entry["symbol"] as? String ?? "circle", badge: NavPlugin.count(entry["badge"])))
        }
        next.selected = call.getString("selected")
        if let messages = call.getObject("messages") {
            next.messagesBadge = NavPlugin.count(messages["badge"])
            next.messagesLabel = messages["label"] as? String ?? ""
        }
        if let profile = call.getObject("profile") {
            next.profileLabel = profile["label"] as? String ?? ""
            next.profileInitials = profile["initials"] as? String ?? ""
            // Only an https picture is fetched.
            if let text = profile["avatarUrl"] as? String, let url = URL(string: text), url.scheme == "https" { next.avatarURL = url }
        }
        next.visible = call.getBool("visible", true)
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.config = next
            self.applyConfig()
            self.scheduleRelayout()
            call.resolve(self.report())
        }
    }

    /// A badge from the page: a number, or text holding one.
    private static func count(_ value: Any?) -> Int {
        if let n = value as? NSNumber { return max(0, n.intValue) }
        if let s = value as? String, let n = Int(s) { return max(0, n) }
        return 0
    }

    // MARK: Called by the shell's view controller (main thread)

    /// The shell laid out (rotation, Split View, the fold, a new window): the bars' room may have changed.
    func hostDidLayout() {
        if config != nil { applyConfig() }
        scheduleRelayout()
    }

    /// The fold's report (`Fold` plugin: `{ divisions: [{ x, y, width, height }], width, height }`), in the page's own coordinates.
    func foldChanged(_ report: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            var edge: CGFloat = 0
            let width = (report["width"] as? Double) ?? 0
            for case let d as [String: Double] in (report["divisions"] as? [Any]) ?? [] {
                let x = d["x"] ?? 0, w = d["width"] ?? 0, h = d["height"] ?? 0
                // A division running top to bottom (a book) that doesn't touch the screen's edges.
                if w > 0, h >= w, x > 0, x + w < width {
                    let point = CGPoint(x: x + w, y: 0)
                    if let view = self.host?.view, let window = view.window { edge = max(0, view.convert(point, to: window).x) } else { edge = x + w }
                    break
                }
            }
            if edge != self.leadingConfine {
                self.leadingConfine = edge
                self.tabLeading?.constant = edge
                self.navLeading?.constant = edge
                self.scheduleRelayout()
            }
        }
    }

    // MARK: Building and updating the bars

    private func install(in window: UIWindow) {
        guard !installed else { return }
        installed = true

        bottomBar.delegate = self
        bottomBar.translatesAutoresizingMaskIntoConstraints = false
        topBar.delegate = self
        topBar.translatesAutoresizingMaskIntoConstraints = false

        messagesButton.setImage(UIImage(systemName: "message"), for: .normal)
        messagesButton.addTarget(self, action: #selector(messagesPressed), for: .touchUpInside)
        messagesButton.translatesAutoresizingMaskIntoConstraints = false
        messagesBadgeLabel.font = UIFont.systemFont(ofSize: 11, weight: .bold)
        messagesBadgeLabel.textColor = .white
        messagesBadgeLabel.backgroundColor = .systemRed
        messagesBadgeLabel.textAlignment = .center
        messagesBadgeLabel.layer.cornerRadius = 8
        messagesBadgeLabel.clipsToBounds = true
        messagesBadgeLabel.isHidden = true
        messagesBadgeLabel.isUserInteractionEnabled = false
        messagesBadgeLabel.translatesAutoresizingMaskIntoConstraints = false
        messagesButton.addSubview(messagesBadgeLabel)
        NSLayoutConstraint.activate([
            messagesButton.widthAnchor.constraint(equalToConstant: 44),
            messagesButton.heightAnchor.constraint(equalToConstant: 44),
            messagesBadgeLabel.heightAnchor.constraint(equalToConstant: 16),
            messagesBadgeLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 16),
            messagesBadgeLabel.centerXAnchor.constraint(equalTo: messagesButton.centerXAnchor, constant: 10),
            messagesBadgeLabel.centerYAnchor.constraint(equalTo: messagesButton.centerYAnchor, constant: -10),
        ])

        profileButton.addTarget(self, action: #selector(profilePressed), for: .touchUpInside)
        profileButton.titleLabel?.font = UIFont.systemFont(ofSize: 13, weight: .semibold)
        profileButton.setTitleColor(.label, for: .normal)
        profileButton.backgroundColor = .secondarySystemFill
        profileButton.layer.cornerRadius = 16
        profileButton.clipsToBounds = true
        profileButton.imageView?.contentMode = .scaleAspectFill
        profileButton.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            profileButton.widthAnchor.constraint(equalToConstant: 32),
            profileButton.heightAnchor.constraint(equalToConstant: 32),
        ])

        // The first item is the rightmost: profile at the edge, messages beside it.
        navItem.rightBarButtonItems = [UIBarButtonItem(customView: profileButton), UIBarButtonItem(customView: messagesButton)]
        topBar.setItems([navItem], animated: false)

        window.addSubview(bottomBar)
        window.addSubview(topBar)
        let tabLead = bottomBar.leadingAnchor.constraint(equalTo: window.leadingAnchor, constant: leadingConfine)
        let navLead = topBar.leadingAnchor.constraint(equalTo: window.leadingAnchor, constant: leadingConfine)
        tabLeading = tabLead
        navLeading = navLead
        NSLayoutConstraint.activate([
            tabLead,
            bottomBar.trailingAnchor.constraint(equalTo: window.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: window.bottomAnchor),
            navLead,
            topBar.trailingAnchor.constraint(equalTo: window.trailingAnchor),
            topBar.topAnchor.constraint(equalTo: window.safeAreaLayoutGuide.topAnchor),
        ])
    }

    /// Shows what the page asked for, or nothing when this isn't a Duo or the page hid the bars.
    private func applyConfig() {
        guard let config = config, available, let window = host?.view.window else {
            if installed {
                bottomBar.isHidden = true
                topBar.isHidden = true
            }
            return
        }
        install(in: window)
        bottomBar.isHidden = !config.visible || config.tabs.isEmpty
        topBar.isHidden = !config.visible

        // Tabs: rebuilt only when their labels or symbols changed (a rebuild would flicker the bar).
        if config.tabs != shownTabs {
            shownTabs = config.tabs
            tabIds = config.tabs.map { $0.id }
            let items = config.tabs.enumerated().map { index, tab -> UITabBarItem in
                let item = UITabBarItem(title: tab.label, image: UIImage(systemName: tab.symbol), tag: index)
                item.accessibilityLabel = tab.label
                item.badgeValue = tab.badge > 0 ? (tab.badge > 99 ? "99+" : String(tab.badge)) : nil
                return item
            }
            bottomBar.setItems(items, animated: false)
        }
        if let items = bottomBar.items {
            for (index, tab) in config.tabs.enumerated() where index < items.count {
                items[index].badgeValue = tab.badge > 0 ? (tab.badge > 99 ? "99+" : String(tab.badge)) : nil
            }
            var item: UITabBarItem?
            if let id = config.selected, let index = tabIds.firstIndex(of: id), index < items.count { item = items[index] }
            if bottomBar.selectedItem !== item { bottomBar.selectedItem = item }
        }

        // Messages.
        messagesButton.accessibilityLabel = config.messagesLabel
        messagesButton.accessibilityValue = config.messagesBadge > 0 ? String(config.messagesBadge) : nil
        messagesBadgeLabel.isHidden = config.messagesBadge <= 0
        messagesBadgeLabel.text = config.messagesBadge > 99 ? " 99+ " : (config.messagesBadge > 9 ? " \(config.messagesBadge) " : "\(config.messagesBadge)")

        // Profile: the picture when it loads, else the initials.
        profileButton.accessibilityLabel = config.profileLabel
        if shownAvatar != config.avatarURL {
            shownAvatar = config.avatarURL
            profileButton.setImage(nil, for: .normal)
            profileButton.setTitle(config.profileInitials, for: .normal)
            if let url = config.avatarURL { loadAvatar(url) }
        } else if profileButton.image(for: .normal) == nil {
            profileButton.setTitle(config.profileInitials, for: .normal)
        }
    }

    private func loadAvatar(_ url: URL) {
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data = data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                guard let self = self, self.shownAvatar == url else { return }
                self.profileButton.setImage(image.withRenderingMode(.alwaysOriginal), for: .normal)
                self.profileButton.setTitle(nil, for: .normal)
            }
        }.resume()
    }

    // MARK: The room the bars take

    private var insets: UIEdgeInsets = .zero

    private func scheduleRelayout() {
        guard !relayoutScheduled else { return }
        relayoutScheduled = true
        // After the layout pass that asked for it: measuring needs the bars' frames to be current.
        DispatchQueue.main.async { [weak self] in
            self?.relayoutScheduled = false
            self?.relayout()
        }
    }

    private func relayout() {
        var next = UIEdgeInsets.zero
        if installed, available, let window = host?.view.window, config != nil {
            window.layoutIfNeeded()
            // What each bar adds on top of the system's own safe area: the tab bar's frame includes the home
            // indicator's strip, and the top bar sits below the status area.
            if !bottomBar.isHidden { next.bottom = max(0, bottomBar.frame.height - bottomBar.safeAreaInsets.bottom) }
            if !topBar.isHidden { next.top = max(0, topBar.frame.height) }
        }
        next = UIEdgeInsets(top: round(next.top * 100) / 100, left: next.left, bottom: round(next.bottom * 100) / 100, right: next.right)
        if next != insets {
            insets = next
        }
        // The page's env(safe-area-inset-*) follows, with nothing for the page to add.
        if let host = host, host.additionalSafeAreaInsets != insets { host.additionalSafeAreaInsets = insets }
        publishIfChanged()
    }

    // MARK: Reports and events

    private static func insetsDictionary(_ i: UIEdgeInsets) -> [String: Any] {
        ["top": Double(i.top), "bottom": Double(i.bottom), "leading": Double(i.left), "trailing": Double(i.right)]
    }

    private func report() -> [String: Any] {
        ["available": available, "insets": NavPlugin.insetsDictionary(insets)]
    }

    private func publishIfChanged() {
        let next = report()
        if let last = lastReport, NSDictionary(dictionary: next).isEqual(to: last) { return }
        lastReport = next
        notifyListeners("navChange", data: next)
    }

    // MARK: Taps

    public func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard item.tag >= 0, item.tag < tabIds.count else { return }
        notifyListeners("tabSelected", data: ["id": tabIds[item.tag]])
    }

    @objc private func messagesPressed() {
        notifyListeners("messagesTapped", data: nil)
    }

    @objc private func profilePressed() {
        notifyListeners("profileTapped", data: nil)
    }

    // The top bar extends its background under the status area, like a navigation controller's.
    public func position(for bar: UIBarPositioning) -> UIBarPosition {
        .topAttached
    }
}
