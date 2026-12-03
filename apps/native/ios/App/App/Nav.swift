import UIKit
import Capacitor

/// The system's own navigation on iPhone Duo (a foldable iPhone), for the page (apps/app/src/lib/native/nav.ts).
///
/// Apple's guidance for iPhone Duo is to use the system containers, `UITabBarController` and
/// `UINavigationController`, because they place and adapt their bars themselves: the tab bar goes where the system
/// wants it for the display and posture (bottom, or vertical), the navigation bar stands below the status area, and
/// both give the views inside them the right safe area. A hand-made bar added over the page can do none of that, so
/// this plugin does not draw bars: on a Duo it makes the window's root a real tab bar controller whose pages are
/// navigation controllers, and hosts the page's web view inside the selected one.
///
/// - Tabs: each of the page's tabs is a tab of the controller (title and icon, with its count). An icon is the page's
///   own, bundled in Assets.xcassets (scripts/nav-icons.mjs), with an SF Symbol to fall back on. A tab can ask for the
///   person's picture instead (`avatar`: Me), drawn round once `profile.avatarUrl` has loaded.
/// - Top bar (the selected tab's navigation bar): the screen's title; on the leading side a Back button when the
///   page has a screen to go back to; on the trailing side the person's picture (or initials), the messages
///   button with its unread count, and a search button when the page asks for one.
/// - Room: the web view fills each page's view, under the bars, so the bars' room reaches the page as the web
///   view's own safe area (`env(safe-area-inset-*)`), whichever way the system lays them out. The page keeps no
///   bars of its own while this is on (Shell.tsx).
///
/// "Is this a Duo" is decided the way the page decides it (apps/app/src/lib/window-class.ts DUO_DISPLAYS): the
/// screen is one of the phone's two displays by size (the outer one about 466 x 678 points, the inner one opened
/// flat about 669 x 951, either way up). On every other device the plugin answers `available: false` and builds
/// nothing, and the page keeps its own bars. It needs no fold API, so it is on every build, like `Status`.
///
/// Methods:
/// - `get()` resolves `{ available, insets: { top, bottom, leading, trailing } }` (the web view's safe area).
/// - `set({ tabs: [{ id, label, symbol, icon?, avatar?, badge? }], selected, title, back: { label } | null, search?: { label, symbol, icon? },
///          messages: { badge, label, symbol?, icon? }, profile: { label, initials, avatarUrl?, symbol?, icon? }, visible })`
///   updates the bars and resolves the same report.
/// Events: `tabSelected { id }`, `backTapped`, `searchTapped`, `messagesTapped`, `profileTapped`, `navChange { available, insets }`.
@objc(NavPlugin)
public final class NavPlugin: CAPPlugin, CAPBridgedPlugin, UITabBarControllerDelegate {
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
        let icon: String?
        /// The person's picture takes the icon's place (once it has loaded).
        let avatar: Bool
    }

    private struct Config {
        var tabs: [Tab] = []
        var badges: [Int] = []
        var selected: String?
        var title = ""
        var active: String?
        var focus = false
        var tint: UIColor?
        var background: UIColor?
        var backLabel: String?
        var searchLabel: String?
        var searchSymbol: String?
        var searchIcon: String?
        var messagesIcon: String?
        var profileIcon: String?
        var messagesBadge = 0
        var messagesLabel = ""
        var messagesSymbol: String?
        var profileSymbol: String?
        var profileLabel = ""
        var profileInitials = ""
        var avatarURL: URL?
        var visible = true
    }

    // All of the state below is used on the main thread only (plugin methods hop there first).
    private var config: Config?
    private var lastReport: [String: Any]?
    private var tabController: UITabBarController?
    private var navigators: [UINavigationController] = []
    private var shownTabs: [Tab] = []
    private var tabIds: [String] = []
    private var shownAvatar: URL?
    private var avatarImage: UIImage?

    // MARK: Is this a Duo

    /// iPhone Duo's two displays in points, short side first (window-class.ts DUO_DISPLAYS), and the slack the page allows.
    private static let duoDisplays: [(CGFloat, CGFloat)] = [(466, 678), (669, 951)]
    private static let duoTolerance: CGFloat = 10

    static func isDuoScreen(size: CGSize) -> Bool {
        let short = min(size.width, size.height)
        let long = max(size.width, size.height)
        return duoDisplays.contains { abs(short - $0.0) <= duoTolerance && abs(long - $0.1) <= duoTolerance }
    }

    /// The Duo's outer (cover) display, the first of the two (window-class.ts seatOf: `display: "outer"`), either way up.
    static func isDuoOuterScreen(size: CGSize) -> Bool {
        let short = min(size.width, size.height)
        let long = max(size.width, size.height)
        let outer = duoDisplays[0]
        return abs(short - outer.0) <= duoTolerance && abs(long - outer.1) <= duoTolerance
    }

    /// The shell's view controller, which holds the web view. It is kept by the plugin, since the window's root changes.
    private var webHost: UIViewController?
    private var host: UIViewController? {
        if let h = webHost { return h }
        webHost = bridge?.viewController
        return webHost
    }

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
            call.resolve(self?.report() ?? ["available": false, "insets": NavPlugin.insetsDictionary(.zero), "barTop": 0.0])
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        var next = Config()
        for entry in call.getArray("tabs", JSObject.self) ?? [] {
            guard let id = entry["id"] as? String, !id.isEmpty else { continue }
            next.tabs.append(Tab(id: id, label: entry["label"] as? String ?? id, symbol: entry["symbol"] as? String ?? "circle", icon: entry["icon"] as? String, avatar: entry["avatar"] as? Bool ?? false))
            next.badges.append(NavPlugin.count(entry["badge"]))
        }
        next.selected = call.getString("selected")
        next.title = call.getString("title") ?? ""
        next.active = call.getString("active")
        next.focus = call.getBool("focus", false)
        next.tint = NavPlugin.color(call.getString("tint"))
        next.background = NavPlugin.color(call.getString("background"))
        if let back = call.getObject("back") { next.backLabel = back["label"] as? String ?? "" }
        if let search = call.getObject("search") {
            next.searchLabel = search["label"] as? String ?? ""
            next.searchSymbol = search["symbol"] as? String
            next.searchIcon = search["icon"] as? String
        }
        if let messages = call.getObject("messages") {
            next.messagesIcon = messages["icon"] as? String
            next.messagesBadge = NavPlugin.count(messages["badge"])
            next.messagesLabel = messages["label"] as? String ?? ""
            next.messagesSymbol = messages["symbol"] as? String
        }
        if let profile = call.getObject("profile") {
            next.profileLabel = profile["label"] as? String ?? ""
            next.profileInitials = profile["initials"] as? String ?? ""
            next.profileSymbol = profile["symbol"] as? String
            next.profileIcon = profile["icon"] as? String
            // Only an https picture is fetched.
            if let text = profile["avatarUrl"] as? String, let url = URL(string: text), url.scheme == "https" { next.avatarURL = url }
        }
        next.visible = call.getBool("visible", true)
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.config = next
            self.applyConfig()
            call.resolve(self.report())
        }
    }

    /// A badge from the page: a number, or text holding one.
    private static func count(_ value: Any?) -> Int {
        if let n = value as? NSNumber { return max(0, n.intValue) }
        if let s = value as? String, let n = Int(s) { return max(0, n) }
        return 0
    }

    /// "#rrggbb" from the page, or nil.
    private static func color(_ text: String?) -> UIColor? {
        guard var hex = text?.trimmingCharacters(in: .whitespaces), hex.hasPrefix("#") else { return nil }
        hex.removeFirst()
        guard hex.count == 6, let value = UInt32(hex, radix: 16) else { return nil }
        return UIColor(red: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255, blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }

    /// The page's own icon where the app bundles it (a template image, tinted by the bar), else the system symbol
    /// (filled for the screen being shown, where there is such a symbol).
    private static func image(icon: String?, symbol: String?, filled: Bool = false) -> UIImage? {
        if let name = icon, let bundled = UIImage(named: name) { return bundled }
        guard let name = symbol else { return nil }
        return (filled ? UIImage(systemName: "\(name).fill") : nil) ?? UIImage(systemName: name)
    }

    // MARK: Called by the shell's view controller (main thread)

    /// The shell laid out (rotation, Split View, the fold, a new window): the safe area the page sees may have changed.
    func hostDidLayout() {
        publishIfChanged()
    }

    // MARK: The containers (made when first needed, on a Duo only)

    /// A tab's page: an empty view the web view is placed in while the tab is selected.
    private final class Page: UIViewController {
        override func loadView() {
            let v = UIView()
            v.backgroundColor = .clear
            view = v
        }

        override func viewDidLoad() {
            super.viewDidLoad()
            // The page runs under the bars (they are glass), so its ground reaches the edges and the bars' room is its safe area.
            edgesForExtendedLayout = .all
            extendedLayoutIncludesOpaqueBars = true
        }
    }

    private func installContainer(in window: UIWindow) -> UITabBarController? {
        if let existing = tabController { return existing }
        guard host != nil else { return nil }
        let tabs = UITabBarController()
        tabs.delegate = self
        tabController = tabs
        // The window's root becomes the tab bar controller; the shell's view controller (kept above) moves inside it.
        window.rootViewController = tabs
        return tabs
    }

    /// Puts the web view in `page`, under the bars (its edges are the page's, so the bars' room is its safe area).
    private func attach(to page: UIViewController) {
        guard let web = host, web.parent !== page else { return }
        detach()
        page.addChild(web)
        web.view.translatesAutoresizingMaskIntoConstraints = false
        page.view.addSubview(web.view)
        NSLayoutConstraint.activate([
            web.view.leadingAnchor.constraint(equalTo: page.view.leadingAnchor),
            web.view.trailingAnchor.constraint(equalTo: page.view.trailingAnchor),
            web.view.topAnchor.constraint(equalTo: page.view.topAnchor),
            web.view.bottomAnchor.constraint(equalTo: page.view.bottomAnchor),
        ])
        web.didMove(toParent: page)
    }

    private func detach() {
        guard let web = host, web.parent != nil else { return }
        web.willMove(toParent: nil)
        web.view.removeFromSuperview()
        web.removeFromParent()
    }

    private func selectedPage(of tabs: UITabBarController) -> UIViewController? {
        (tabs.selectedViewController as? UINavigationController)?.viewControllers.first
    }

    // MARK: Showing what the page asked for

    private func applyConfig() {
        guard let config = config, available, let window = host?.view.window ?? UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.windows.first }).first else { return }
        guard let tabs = installContainer(in: window) else { return }

        // Tabs: rebuilt only when their labels or icons changed (a rebuild would flicker the bar).
        if config.tabs != shownTabs {
            // The web view is taken out first: the old pages go away.
            detach()
            shownTabs = config.tabs
            tabIds = config.tabs.map { $0.id }
            navigators = config.tabs.enumerated().map { index, tab in
                let nav = UINavigationController(rootViewController: Page())
                nav.tabBarItem = UITabBarItem(title: tab.label, image: NavPlugin.image(icon: tab.icon, symbol: tab.symbol), tag: index)
                nav.tabBarItem.accessibilityLabel = tab.label
                return nav
            }
            // A tab bar controller needs at least one page: before the page has tabs, there is one holding the web view.
            tabs.setViewControllers(navigators.isEmpty ? [UINavigationController(rootViewController: Page())] : navigators, animated: false)
        }
        if (tabs.viewControllers ?? []).isEmpty {
            tabs.setViewControllers([UINavigationController(rootViewController: Page())], animated: false)
        }
        for (index, nav) in navigators.enumerated() where index < config.badges.count {
            let n = config.badges[index]
            nav.tabBarItem.badgeValue = n > 0 ? (n > 99 ? "99+" : String(n)) : nil
        }
        if let id = config.selected, let index = tabIds.firstIndex(of: id), index < (tabs.viewControllers?.count ?? 0), tabs.selectedIndex != index {
            tabs.selectedIndex = index
        }

        // The page's own colours, so nothing under or beside the bars shows another ground, and the bars take its main colour.
        if let ground = config.background {
            window.backgroundColor = ground
            tabs.view.backgroundColor = ground
            for nav in navigators { nav.view.backgroundColor = ground; nav.viewControllers.first?.view.backgroundColor = ground }
            host?.view.backgroundColor = ground
        }
        if let tint = config.tint {
            // The view's too: where the tabs stand in a column of their own (the Duo), the bar's tint isn't taken up.
            tabs.view.tintColor = tint
            tabs.tabBar.tintColor = tint
            for nav in navigators { nav.navigationBar.tintColor = tint }
        }

        // The bars, shown or hidden (a full-screen page hides them, and a page the top buttons open hides the tabs).
        // Since iOS 18 the tab bar controller owns its bar's visibility (on the Duo's displays it may float, or sit at
        // the top): setting `tabBar.isHidden` is overridden at the next layout, and the page's safe area keeps the bar's
        // room. `setTabBarHidden` is the call that hides it and gives the room back.
        let hideTabs = !config.visible || config.focus || config.tabs.isEmpty
        if #available(iOS 18.0, *) {
            if tabs.isTabBarHidden != hideTabs {
                // At once, not animated: the bar's room is the page's safe area, and an animated bar would narrow (or
                // widen) the page over a third of a second, re-wrapping its text as it went. The page fades in once the
                // room is settled (Shell.tsx), so the change is seen once, at its final size.
                tabs.setTabBarHidden(hideTabs, animated: false)
                // Report the new room as soon as the layout has run (and once more, in case it ran late).
                DispatchQueue.main.async { [weak self] in self?.publishIfChanged() }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in self?.publishIfChanged() }
            }
        } else {
            tabs.tabBar.isHidden = hideTabs
        }
        for nav in tabs.viewControllers?.compactMap({ $0 as? UINavigationController }) ?? [] {
            nav.setNavigationBarHidden(!config.visible, animated: false)
            nav.navigationBar.prefersLargeTitles = false
            // No bar behind the buttons: they float over the page (glass on newer iOS), and the page's own heading sits in this row.
            let clear = UINavigationBarAppearance()
            clear.configureWithTransparentBackground()
            nav.navigationBar.standardAppearance = clear
            nav.navigationBar.scrollEdgeAppearance = clear
            nav.navigationBar.compactAppearance = clear
            nav.navigationBar.isTranslucent = true
            if let page = nav.viewControllers.first { fill(page.navigationItem, config) }
        }
        if let page = selectedPage(of: tabs) { attach(to: page) }
        if shownAvatar != config.avatarURL {
            shownAvatar = config.avatarURL
            avatarImage = nil
            if let url = config.avatarURL { loadAvatar(url) }
        }
        showTabPictures(config)
        publishIfChanged()
    }

    /// A tab that asked for the person's picture has it, with a ring in the page's main colour when it is the one
    /// shown; its icon until the picture has loaded.
    private func showTabPictures(_ config: Config) {
        for (index, nav) in navigators.enumerated() where index < shownTabs.count && shownTabs[index].avatar {
            if let photo = avatarImage {
                nav.tabBarItem.image = NavPlugin.tabPicture(photo, ring: nil)
                nav.tabBarItem.selectedImage = NavPlugin.tabPicture(photo, ring: config.tint ?? .tintColor)
            } else {
                nav.tabBarItem.image = NavPlugin.image(icon: shownTabs[index].icon, symbol: shownTabs[index].symbol)
                nav.tabBarItem.selectedImage = nil
            }
        }
    }

    /// The picture as a tab's icon: round, filling its circle, in its own colours (never tinted).
    private static func tabPicture(_ photo: UIImage, ring: UIColor?) -> UIImage {
        let size = CGSize(width: 26, height: 26)
        let image = UIGraphicsImageRenderer(size: size).image { _ in
            let rect = CGRect(origin: .zero, size: size)
            UIBezierPath(ovalIn: rect).addClip()
            let scale = max(size.width / max(photo.size.width, 1), size.height / max(photo.size.height, 1))
            let drawn = CGSize(width: photo.size.width * scale, height: photo.size.height * scale)
            photo.draw(in: CGRect(x: (size.width - drawn.width) / 2, y: (size.height - drawn.height) / 2, width: drawn.width, height: drawn.height))
            if let ring = ring {
                ring.setStroke()
                let path = UIBezierPath(ovalIn: rect.insetBy(dx: 1.25, dy: 1.25))
                path.lineWidth = 2.5
                path.stroke()
            }
        }
        return image.withRenderingMode(.alwaysOriginal)
    }

    /// The trailing buttons (the picture or Settings, the messages, then search, outermost first), the title, and Back on the leading side.
    private func fill(_ item: UINavigationItem, _ config: Config) {
        // A tab's own screen has no title in the bar: the page's own heading is the title. A page the top buttons open
        // (Messages, My profile and the pages under it) has Back and its name in the bar, and its heading steps aside.
        item.title = config.focus ? config.title : nil
        item.accessibilityLabel = config.title
        let onMessages = config.active == "messages"
        let onProfile = config.active == "profile"

        let messages = UIBarButtonItem(image: NavPlugin.image(icon: config.messagesIcon, symbol: config.messagesSymbol, filled: onMessages) ?? UIImage(systemName: onMessages ? "message.fill" : "message"), style: .plain, target: self, action: #selector(messagesPressed))
        messages.accessibilityLabel = config.messagesLabel
        messages.accessibilityValue = config.messagesBadge > 0 ? String(config.messagesBadge) : nil
        if #available(iOS 26.0, *) {
            messages.badge = config.messagesBadge > 0 ? .count(config.messagesBadge) : nil
        }

        messages.isSelected = onMessages
        let profile = UIBarButtonItem(image: NavPlugin.image(icon: config.profileIcon, symbol: config.profileSymbol, filled: onProfile) ?? profileImage(config, ring: onProfile), style: .plain, target: self, action: #selector(profilePressed))
        profile.isSelected = onProfile
        profile.accessibilityLabel = config.profileLabel
        profile.accessibilityTraits = onProfile ? .selected : []
        messages.accessibilityTraits = onMessages ? .selected : []
        var buttons = [profile, messages]
        if let label = config.searchLabel {
            let search = UIBarButtonItem(image: NavPlugin.image(icon: config.searchIcon, symbol: config.searchSymbol), style: .plain, target: self, action: #selector(searchPressed))
            search.accessibilityLabel = label
            search.isSelected = config.active == "search"
            search.accessibilityTraits = config.active == "search" ? .selected : []
            buttons.append(search)
        }
        // A page the buttons open has only Back: the buttons that led here step aside.
        item.rightBarButtonItems = config.focus ? [] : buttons

        if let label = config.backLabel {
            let back: UIBarButtonItem
            if #available(iOS 16.0, *) {
                // The arrow and the name of the screen it leads to, as the system's own Back.
                back = UIBarButtonItem(title: label, image: UIImage(systemName: "chevron.backward"), target: self, action: #selector(backPressed), menu: nil)
            } else {
                back = UIBarButtonItem(image: UIImage(systemName: "chevron.backward"), style: .plain, target: self, action: #selector(backPressed))
            }
            back.accessibilityLabel = label
            item.leftBarButtonItem = back
        } else {
            item.leftBarButtonItem = nil
        }
    }

    /// A round picture for the profile button: the person's photo when it has loaded, else their initials.
    private func profileImage(_ config: Config, ring: Bool) -> UIImage {
        let size = CGSize(width: 30, height: 30)
        let image = UIGraphicsImageRenderer(size: size).image { context in
            let rect = CGRect(origin: .zero, size: size)
            UIBezierPath(ovalIn: rect).addClip()
            if let photo = avatarImage {
                photo.draw(in: rect)
            } else {
                UIColor.secondarySystemFill.setFill()
                context.fill(rect)
                let text = config.profileInitials as NSString
                let attributes: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 13, weight: .semibold), .foregroundColor: UIColor.label]
                let box = text.size(withAttributes: attributes)
                text.draw(at: CGPoint(x: (size.width - box.width) / 2, y: (size.height - box.height) / 2), withAttributes: attributes)
            }
            // The screen being shown is this one: a ring in the page's main colour, so it reads as selected.
            if ring {
                (config.tint ?? UIColor.tintColor).setStroke()
                let path = UIBezierPath(ovalIn: rect.insetBy(dx: 1.5, dy: 1.5))
                path.lineWidth = 3
                path.stroke()
            }
        }
        return image.withRenderingMode(.alwaysOriginal)
    }

    private func loadAvatar(_ url: URL) {
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data = data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                guard let self = self, self.shownAvatar == url else { return }
                self.avatarImage = image
                self.applyConfig()
            }
        }.resume()
    }

    // MARK: Reports and events

    private static func insetsDictionary(_ i: UIEdgeInsets) -> [String: Any] {
        ["top": Double(i.top), "bottom": Double(i.bottom), "leading": Double(i.left), "trailing": Double(i.right)]
    }

    /// The web view's safe area, which holds the room the system's bars take.
    private func report() -> [String: Any] {
        let insets = (host?.view.superview != nil ? host?.view.safeAreaInsets : nil) ?? .zero
        // The system's top bar below the status area: the room at the top that is the bar's, which the page's heading shares.
        let barTop: CGFloat = (tabController?.selectedViewController as? UINavigationController).map { $0.navigationBar.isHidden ? 0 : $0.navigationBar.frame.height } ?? 0
        return ["available": available, "insets": NavPlugin.insetsDictionary(insets), "barTop": Double(barTop)]
    }

    private func publishIfChanged() {
        let next = report()
        if let last = lastReport, NSDictionary(dictionary: next).isEqual(to: last) { return }
        lastReport = next
        notifyListeners("navChange", data: next)
    }

    // MARK: Taps

    /// A tab was tapped: the web view moves into its page (so the bar above it is that page's), and the page is told.
    public func tabBarController(_ tabBarController: UITabBarController, didSelect viewController: UIViewController) {
        if let page = (viewController as? UINavigationController)?.viewControllers.first { attach(to: page) }
        guard let index = tabBarController.viewControllers?.firstIndex(of: viewController), index < tabIds.count else { return }
        notifyListeners("tabSelected", data: ["id": tabIds[index]])
    }

    /// Once the tab bar controller is the window's root, UIKit asks it (not the shell inside it) which ways the app may
    /// turn, and it asks this delegate: the shell's answer stands (upright only on the Duo's outer display).
    public func tabBarControllerSupportedInterfaceOrientations(_ tabBarController: UITabBarController) -> UIInterfaceOrientationMask {
        host?.supportedInterfaceOrientations ?? .allButUpsideDown
    }

    @objc private func searchPressed() {
        notifyListeners("searchTapped", data: nil)
    }

    @objc private func messagesPressed() {
        notifyListeners("messagesTapped", data: nil)
    }

    @objc private func profilePressed() {
        notifyListeners("profileTapped", data: nil)
    }

    @objc private func backPressed() {
        notifyListeners("backTapped", data: nil)
    }
}
