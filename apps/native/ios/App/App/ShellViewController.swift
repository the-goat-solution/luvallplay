import UIKit
import Capacitor
import CoreLocation
import UserNotifications

/// The store app's web view controller: Capacitor's own, plus Sign in with
/// Apple and the fold of a foldable iPhone (iPhone Duo) for the page.
///
/// WKWebView gives a page no fold (Safari's Viewport Segments is a feature
/// flag in Safari and can't be turned on in a web view), so the page is told:
/// the `Fold` plugin below sends the "division" reserved regions UIKit reports
/// (`UIView.reservedRegions(kind: .division)`, iOS 27.1) and the page turns
/// them into the same CSS it uses in a browser (apps/app/src/lib/native/fold.ts).
///
/// The `Status` plugin tells the page where the system's status area is (on
/// iPhone Duo's displays a column on the trailing edge that grows with a live
/// activity or a call), so the page's floating controls stand just under it
/// (apps/app/src/lib/native/status.ts). It uses only long-standing UIKit
/// (`UIWindowScene.statusBarManager`), so it is on every build.
///
/// The `Nav` plugin (Nav.swift) gives iPhone Duo the system's own tab bar and top bar (apps/app/src/lib/native/nav.ts);
/// anywhere else it reports "not available" and builds nothing. It is on every build, like `Status`.
///
/// On iPhone Duo's outer display the app stays upright (`supportedInterfaceOrientations`, below): the page has no
/// sideways layout for that display. The inner display, other iPhones and iPads turn as Info.plist allows. Every build.
///
/// The fold code needs the iOS 27.1 SDK. It compiles only when the build says
/// so (`SWIFT_ACTIVE_COMPILATION_CONDITIONS=FOLD_API`, set by the iOS workflows
/// when the Xcode in use has that SDK), so a build with an older Xcode is
/// unchanged. Without it the page gets no `Fold` plugin and ignores the fold.
class ShellViewController: CAPBridgeViewController {
    private let status = StatusPlugin()
    private let nav = NavPlugin()
    private var statusTimer: Timer?

    #if FOLD_API
    private let fold = FoldPlugin()
    #endif

    // The status area changes while the page is open (a live activity starts, a call, a connection in progress)
    // and UIKit has no callback for it that reaches here on every OS, so it is read on layout, when the safe area
    // moves, and twice a second while the shell is on screen; only a change is sent.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        publishStatus()
        nav.hostDidLayout()
        updateOrientationLock()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        publishStatus()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        publishStatus()
        updateOrientationLock()
        statusTimer?.invalidate()
        statusTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in self?.publishStatus() }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        statusTimer?.invalidate()
        statusTimer = nil
    }

    /// The status bar's frame in the page's own coordinates (points, which are CSS pixels), and where the page's window
    /// sits on the screen: iPhone Duo's inner display can be held sideways whole, or shared with another app in
    /// Split View, and the page puts its side bar on the edge of the half it has (apps/app/src/lib/window-class.ts seatOf).
    private func publishStatus() {
        guard let scene = view.window?.windowScene, let manager = scene.statusBarManager else { return }
        // The manager's frame is in the window's (screen's) space.
        let frame = view.convert(manager.statusBarFrame, from: nil)
        // The screen as it is turned now, and this view in it.
        let screen = scene.screen
        let window = view.convert(view.bounds, to: screen.coordinateSpace)
        status.publish([
            "frame": ["x": Double(frame.minX), "y": Double(frame.minY), "width": Double(frame.width), "height": Double(frame.height)],
            "width": Double(view.bounds.width),
            "height": Double(view.bounds.height),
            "screen": ["width": Double(screen.bounds.width), "height": Double(screen.bounds.height)],
            "window": ["x": Double(window.minX), "y": Double(window.minY), "width": Double(window.width), "height": Double(window.height)],
        ])
    }

    // MARK: iPhone Duo's outer display: upright only

    /// Whether the app's window is on iPhone Duo's outer (cover) display: its screen is that display by size, either way
    /// up, as Nav.swift decides "is this a Duo" (window-class.ts DUO_DISPLAYS). No fold API, so it is on every build.
    private var onDuoOuterDisplay: Bool {
        guard let screen = viewIfLoaded?.window?.windowScene?.screen else { return false }
        return NavPlugin.isDuoOuterScreen(size: screen.bounds.size)
    }

    /// The page can't be laid out sideways on the outer display, so there the app stays upright. Everywhere else (the
    /// Duo's inner display, other iPhones, iPads) it turns as Info.plist allows, as before. On a Duo the window's root is
    /// Nav's tab bar controller, which asks its delegate (NavPlugin) and gets this same answer.
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        onDuoOuterDisplay ? .portrait : super.supportedInterfaceOrientations
    }

    /// Whether the upright lock was last set for the outer display (false at first: nothing to undo elsewhere).
    private var lockedUpright = false

    /// The window moved between the Duo's displays (folded or opened): UIKit is told the allowed turns changed, and on
    /// the outer display a sideways app is turned upright. Run on layout, which follows every change of screen or size.
    private func updateOrientationLock() {
        let outer = onDuoOuterDisplay
        guard outer != lockedUpright else { return }
        lockedUpright = outer
        // iPhone Duo runs iOS 27, so the iOS 16 calls are always there on it.
        guard #available(iOS 16.0, *), let scene = view.window?.windowScene else { return }
        setNeedsUpdateOfSupportedInterfaceOrientations()
        if let root = view.window?.rootViewController, root !== self {
            root.setNeedsUpdateOfSupportedInterfaceOrientations()
        }
        if outer {
            scene.requestGeometryUpdate(UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: .portrait)) { _ in }
        }
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // Sign in with Apple (SignInWithApple.swift): on every build.
        bridge?.registerPluginInstance(SignInWithApplePlugin())
        // The system's status area (StatusPlugin below): on every build.
        bridge?.registerPluginInstance(status)
        // The system's tab bar and top bar on iPhone Duo (Nav.swift): on every build, and active only on a Duo.
        bridge?.registerPluginInstance(nav)
        // Opening another app (Maps, Google Maps, Calendar) by its link (LauncherPlugin below): on every build.
        bridge?.registerPluginInstance(LauncherPlugin())
        // Where the phone is, for sorting clubs by distance (WherePlugin below): on every build.
        bridge?.registerPluginInstance(WherePlugin())

        #if FOLD_API
        bridge?.registerPluginInstance(fold)

        // The fold API is iOS 27.1 (the app runs from iOS 15): on an older iOS
        // the plugin answers "no fold" and nothing reads the regions.
        guard #available(iOS 27.1, *) else { return }

        // A view over the whole page that reads the regions. UIKit runs its
        // updateConstraints() again when a region it read there changes (the
        // fold becoming active or not), and its frames are in the page's own
        // coordinates, which are CSS pixels.
        let probe = FoldProbeView()
        probe.plugin = fold
        probe.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(probe)
        NSLayoutConstraint.activate([
            probe.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            probe.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            probe.topAnchor.constraint(equalTo: view.topAnchor),
            probe.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        #endif
    }
}

#if FOLD_API
@objc(FoldPlugin)
public final class FoldPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FoldPlugin"
    public let jsName = "Fold"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
    ]

    /// `{ divisions: [{ x, y, width, height }], width, height }`, in points (CSS pixels).
    private var report: [String: Any] = ["divisions": [[String: Double]](), "width": 0.0, "height": 0.0]
    /// Told of each change too (the shell passes it on to the `Nav` plugin).
    var onChange: (([String: Any]) -> Void)?

    @objc func get(_ call: CAPPluginCall) {
        call.resolve(report)
    }

    func publish(_ next: [String: Any]) {
        guard !NSDictionary(dictionary: next).isEqual(to: report) else { return }
        report = next
        notifyListeners("foldChange", data: next)
        onChange?(next)
    }
}

@available(iOS 27.1, *)
final class FoldProbeView: UIView {
    weak var plugin: FoldPlugin?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        backgroundColor = .clear
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    // Reading the regions here is what makes UIKit call this again when they change.
    override func updateConstraints() {
        publish()
        super.updateConstraints()
    }

    // A resize (Split View, rotating) moves the regions' frames too.
    override func layoutSubviews() {
        super.layoutSubviews()
        publish()
    }

    private func publish() {
        // Only the active divisions: the fold while the phone is partly open or closed.
        let divisions = reservedRegions(kind: .division).map { region in
            ["x": Double(region.frame.minX), "y": Double(region.frame.minY), "width": Double(region.frame.width), "height": Double(region.frame.height)]
        }
        plugin?.publish(["divisions": divisions, "width": Double(bounds.width), "height": Double(bounds.height)])
    }
}
#endif

/// Tells the page the system's status area and where its window sits (`{ frame, width, height, screen, window }`, in points).
@objc(StatusPlugin)
public final class StatusPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StatusPlugin"
    public let jsName = "Status"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
    ]

    private var report: [String: Any] = ["frame": ["x": 0.0, "y": 0.0, "width": 0.0, "height": 0.0], "width": 0.0, "height": 0.0]

    @objc func get(_ call: CAPPluginCall) {
        call.resolve(report)
    }

    /// The app icon's red count (`{ count }`, 0 clears it): what the person has unread, set by the page while it is open
    /// (a push sets it while the app is closed). Needs the notification permission the app already asks for; without it
    /// iOS shows no badge, and this answers all the same.
    @objc func setBadge(_ call: CAPPluginCall) {
        let count = max(0, min(call.getInt("count") ?? 0, 9999))
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(count) { _ in call.resolve() }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = count
                call.resolve()
            }
        }
    }

    func publish(_ next: [String: Any]) {
        guard !NSDictionary(dictionary: next).isEqual(to: report) else { return }
        report = next
        notifyListeners("statusChange", data: next)
    }
}

/// Opens another app by its link, and says whether one is there: the next play day's place in Apple Maps or Google
/// Maps, the club's calendar in Calendar (apps/app/src/lib/native/launch.ts). `canOpen` answers only for schemes listed
/// in Info.plist's LSApplicationQueriesSchemes (comgooglemaps); https links open the app that claims them, else Safari.
@objc(LauncherPlugin)
public final class LauncherPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LauncherPlugin"
    public let jsName = "Launcher"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "canOpen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
    ]

    private static let allowed: Set<String> = ["https", "webcal", "comgooglemaps", "maps"]

    private func link(_ call: CAPPluginCall) -> URL? {
        guard let text = call.getString("url"), let url = URL(string: text), let scheme = url.scheme?.lowercased(),
              LauncherPlugin.allowed.contains(scheme) else { return nil }
        return url
    }

    @objc func canOpen(_ call: CAPPluginCall) {
        guard let url = link(call) else { return call.resolve(["value": false]) }
        DispatchQueue.main.async { call.resolve(["value": UIApplication.shared.canOpenURL(url)]) }
    }

    @objc func open(_ call: CAPPluginCall) {
        guard let url = link(call) else { return call.reject("unsupported_url") }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { done in call.resolve(["completed": done]) }
        }
    }
}

/// Where the phone is, for sorting clubs by distance (apps/app/src/lib/native/where.ts). Asked through iOS here so the
/// person is asked once, in the app's own name: the web view's geolocation asks a second time, naming "localhost".
/// Only while the app is in use; the position goes to the page and nowhere else.
@objc(WherePlugin)
public final class WherePlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "WherePlugin"
    public let jsName = "Where"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
    ]

    /// The asks waiting for an answer, and the manager that is finding it (made on the main thread).
    private var waiting: [CAPPluginCall] = []
    private var manager: CLLocationManager?

    /// `{ latitude, longitude }`; rejects with code "denied" when location is refused, "failed" otherwise.
    @objc func get(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.waiting.append(call)
            let manager = self.manager ?? CLLocationManager()
            self.manager = manager
            manager.delegate = self
            manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
            self.proceed(manager)
        }
    }

    private func proceed(_ manager: CLLocationManager) {
        guard !waiting.isEmpty else { return }
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways: manager.requestLocation()
        default: refuse("denied")
        }
    }

    // Also called as the manager is made; then there is nothing to do until the person has answered.
    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if manager.authorizationStatus != .notDetermined { proceed(manager) }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let place = locations.last?.coordinate else { return }
        let calls = waiting
        waiting = []
        calls.forEach { $0.resolve(["latitude": place.latitude, "longitude": place.longitude]) }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        refuse((error as? CLError)?.code == .denied ? "denied" : "failed")
    }

    private func refuse(_ code: String) {
        let calls = waiting
        waiting = []
        calls.forEach { $0.reject("No location.", code) }
    }
}
