import AuthenticationServices
import Capacitor
import UIKit

/// Sign in with Apple for the page (apps/app/src/lib/native/apple.ts), on
/// Apple's own AuthenticationServices: no third-party SDK.
///
/// Our own small plugin rather than a package: the community plugin
/// (@capacitor-community/apple-sign-in 7.1) declares Capacitor 7 in its Swift
/// package, which Swift Package Manager can't resolve with Capacitor 8, and
/// the Capgo social-login plugin brings the Facebook and Google SDKs with it.
///
/// `authorize({ nonce })`: `nonce` is the SHA-256 (hex) of a random value the
/// page made for this one sign-in; Apple puts it in the identity token and
/// the server checks it against the value itself. Resolves with Apple's
/// `identityToken` and `authorizationCode`, and the person's name, which
/// Apple gives only the first time they sign in to the app. Rejects with
/// code "canceled" when the person closes Apple's sheet, "failed" otherwise.
@objc(SignInWithApplePlugin)
public final class SignInWithApplePlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "SignInWithApplePlugin"
    public let jsName = "SignInWithApple"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
    ]

    /// The sign-in in progress (one at a time) and its controller, kept alive until Apple answers.
    private var pending: CAPPluginCall?
    private var controller: ASAuthorizationController?

    @objc func authorize(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), nonce.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else {
            call.reject("A nonce (SHA-256, hex) is needed.", "failed")
            return
        }
        DispatchQueue.main.async {
            if let earlier = self.pending {
                earlier.reject("Another sign-in started.", "canceled")
            }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = nonce
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.pending = call
            self.controller = controller
            controller.performRequests()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        defer { finish() }
        guard let call = pending else { return }
        guard
            let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
            let tokenData = credential.identityToken,
            let identityToken = String(data: tokenData, encoding: .utf8)
        else {
            call.reject("Apple gave no identity token.", "failed")
            return
        }
        var result: [String: Any] = ["identityToken": identityToken]
        if let codeData = credential.authorizationCode, let code = String(data: codeData, encoding: .utf8) {
            result["authorizationCode"] = code
        }
        if let given = credential.fullName?.givenName { result["givenName"] = given }
        if let family = credential.fullName?.familyName { result["familyName"] = family }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        defer { finish() }
        guard let call = pending else { return }
        if let auth = error as? ASAuthorizationError, auth.code == .canceled {
            call.reject("Closed by the person.", "canceled")
        } else {
            call.reject("Sign in with Apple didn't finish.", "failed")
        }
    }

    private func finish() {
        pending = nil
        controller = nil
    }
}
