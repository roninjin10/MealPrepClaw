import Foundation
import StoreKit

@Observable
final class SubscriptionManager {

    // MARK: - Public State

    var subscriptionStatus: SubscriptionStatus = .unknown
    var currentEntitlement: EntitlementInfo?
    var products: [Product] = []

    enum SubscriptionStatus: Equatable {
        case unknown, loading, trial, active, expired, none
    }

    struct EntitlementInfo: Equatable {
        let productId: String
        let isTrialPeriod: Bool
        let expiresAt: Date?
        let originalPurchaseDate: Date?
    }

    // MARK: - Product IDs

    static let monthlyProductId = "nutrition_agent_monthly"
    static let annualProductId  = "nutrition_agent_annual"
    private static let allProductIds: Set<String> = [monthlyProductId, annualProductId]

    // MARK: - Trial Constants

    private static let trialDurationDays = 14
    private static let trialStartKey = "trial_start_date"
    private static let trialBannerDismissedKey = "trial_banner_dismissed"

    // MARK: - Transaction Listener

    private var transactionListener: Task<Void, Never>?

    // MARK: - Init

    init() {
        transactionListener = listenForTransactions()
    }

    deinit {
        transactionListener?.cancel()
    }

    // MARK: - Computed Properties

    /// True when the user has a running local trial.
    var isTrialActive: Bool {
        guard let start = trialStartDate else { return false }
        let elapsed = Calendar.current.dateComponents([.day], from: start, to: Date()).day ?? 0
        return elapsed < Self.trialDurationDays
    }

    /// Days remaining in the local trial, nil when not in trial.
    var trialDaysRemaining: Int? {
        guard let start = trialStartDate else { return nil }
        let elapsed = Calendar.current.dateComponents([.day], from: start, to: Date()).day ?? 0
        let remaining = Self.trialDurationDays - elapsed
        return remaining > 0 ? remaining : nil
    }

    /// Overall entitlement: user can use the app.
    var isEntitled: Bool {
        isTrialActive || subscriptionStatus == .active
    }

    /// Whether the trial banner has been dismissed this session.
    var isTrialBannerDismissed: Bool {
        get { UserDefaults.standard.bool(forKey: Self.trialBannerDismissedKey) }
        set { UserDefaults.standard.set(newValue, forKey: Self.trialBannerDismissedKey) }
    }

    /// Fraction of trial elapsed (0...1).
    var trialProgress: Double {
        guard let start = trialStartDate else { return 0 }
        let elapsed = Calendar.current.dateComponents([.day], from: start, to: Date()).day ?? 0
        return min(Double(elapsed) / Double(Self.trialDurationDays), 1.0)
    }

    // MARK: - Products

    /// Fetch products from StoreKit.
    func loadProducts() async {
        do {
            let storeProducts = try await Product.products(for: Self.allProductIds)
            products = storeProducts.sorted { $0.price < $1.price }
        } catch {
            print("[SubscriptionManager] Failed to load products: \(error)")
        }
    }

    // MARK: - Entitlement Check

    /// Check current entitlements from StoreKit transaction history.
    func checkEntitlement() async {
        subscriptionStatus = .loading

        // Check StoreKit subscriptions first.
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result else { continue }

            if Self.allProductIds.contains(transaction.productID) {
                currentEntitlement = EntitlementInfo(
                    productId: transaction.productID,
                    isTrialPeriod: transaction.offerType == .introductory,
                    expiresAt: transaction.expirationDate,
                    originalPurchaseDate: transaction.originalPurchaseDate
                )

                if let expiry = transaction.expirationDate, expiry > Date() {
                    subscriptionStatus = .active
                    return
                }
            }
        }

        // No active StoreKit subscription — check local trial.
        if isTrialActive {
            subscriptionStatus = .trial
        } else if trialStartDate != nil {
            // Trial existed but is over.
            subscriptionStatus = .expired
        } else {
            subscriptionStatus = .none
        }
    }

    // MARK: - Purchase

    /// Purchase a StoreKit product.
    @discardableResult
    func purchase(_ product: Product) async throws -> Bool {
        let result = try await product.purchase()

        switch result {
        case .success(let verification):
            guard case .verified(let transaction) = verification else {
                return false
            }
            await transaction.finish()

            currentEntitlement = EntitlementInfo(
                productId: transaction.productID,
                isTrialPeriod: transaction.offerType == .introductory,
                expiresAt: transaction.expirationDate,
                originalPurchaseDate: transaction.originalPurchaseDate
            )
            subscriptionStatus = .active
            return true

        case .userCancelled:
            return false

        case .pending:
            return false

        @unknown default:
            return false
        }
    }

    // MARK: - Restore

    /// Restore previous purchases.
    func restorePurchases() async {
        try? await AppStore.sync()
        await checkEntitlement()
    }

    // MARK: - Trial

    /// Start the app-side 14-day trial.
    func startTrial() {
        guard trialStartDate == nil else { return }
        UserDefaults.standard.set(Date(), forKey: Self.trialStartKey)
        // Reset banner dismiss state for the new trial.
        isTrialBannerDismissed = false
        subscriptionStatus = .trial
    }

    /// Dismiss the trial banner (persists until next app launch via reset).
    func dismissTrialBanner() {
        isTrialBannerDismissed = true
    }

    /// Reset banner dismissed state — call on each app launch.
    func resetBannerDismissedState() {
        UserDefaults.standard.set(false, forKey: Self.trialBannerDismissedKey)
    }

    // MARK: - Transaction Listener

    /// Listens for StoreKit transaction updates in the background.
    func listenForTransactions() -> Task<Void, Never> {
        Task.detached { [weak self] in
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result else { continue }
                await transaction.finish()
                await self?.checkEntitlement()
            }
        }
    }

    // MARK: - Private Helpers

    private var trialStartDate: Date? {
        UserDefaults.standard.object(forKey: Self.trialStartKey) as? Date
    }

    // MARK: - Convenience

    var monthlyProduct: Product? {
        products.first { $0.id == Self.monthlyProductId }
    }

    var annualProduct: Product? {
        products.first { $0.id == Self.annualProductId }
    }
}
