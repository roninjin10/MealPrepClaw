import Foundation
import Observation

// MARK: - API Error

enum APIError: LocalizedError, Sendable {
    case notAuthenticated
    case invalidURL
    case invalidRequest(String)
    case httpError(statusCode: Int, message: String)
    case decodingError(Error)
    case networkError(Error)
    case serverError(statusCode: Int, message: String)
    case timeout

    var errorDescription: String? {
        switch self {
        case .notAuthenticated:
            "Not authenticated. Please log in."
        case .invalidURL:
            "Invalid URL."
        case .invalidRequest(let msg):
            "Invalid request: \(msg)"
        case .httpError(let code, let msg):
            "HTTP \(code): \(msg)"
        case .decodingError(let err):
            "Failed to decode response: \(err.localizedDescription)"
        case .networkError(let err):
            "Network error: \(err.localizedDescription)"
        case .serverError(let code, let msg):
            "Server error \(code): \(msg)"
        case .timeout:
            "Request timed out."
        }
    }
}

// MARK: - API Client

@Observable
final class APIClient: @unchecked Sendable {

    // MARK: - Configuration

    var baseURL: URL {
        didSet { UserDefaults.standard.set(baseURL.absoluteString, forKey: Self.baseURLKey) }
    }

    var authToken: String? {
        didSet {
            if let token = authToken {
                KeychainHelper.save(key: Self.authTokenKey, value: token)
            } else {
                KeychainHelper.delete(key: Self.authTokenKey)
            }
        }
    }

    var isAuthenticated: Bool { authToken != nil }

    // MARK: - Constants

    private static let baseURLKey = "api_base_url"
    private static let authTokenKey = "auth_token"
    private static let userIdKey = "auth_user_id"
    private static let householdIdKey = "auth_household_id"
    #if targetEnvironment(simulator)
    private static let defaultBaseURL = URL(string: "http://localhost:3000")!
    #else
    // When running on a real device, use the local network IP or Railway URL
    // Change this to your Railway URL once deployed (e.g. "https://nutrition-agent.up.railway.app")
    private static let defaultBaseURL = URL(string: "http://10.0.0.22:3000")!
    #endif
    private static let requestTimeout: TimeInterval = 30
    private static let maxRetries = 3

    // MARK: - Stored User Info

    var userId: String? {
        didSet { UserDefaults.standard.set(userId, forKey: Self.userIdKey) }
    }

    var householdId: String? {
        didSet { UserDefaults.standard.set(householdId, forKey: Self.householdIdKey) }
    }

    // MARK: - Session

    private let session: URLSession

    // MARK: - Init

    init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = Self.requestTimeout
        config.timeoutIntervalForResource = 60
        self.session = URLSession(configuration: config)

        if let stored = UserDefaults.standard.string(forKey: Self.baseURLKey),
           let url = URL(string: stored) {
            self.baseURL = url
        } else {
            self.baseURL = Self.defaultBaseURL
        }

        self.authToken = KeychainHelper.load(key: Self.authTokenKey)
        self.userId = UserDefaults.standard.string(forKey: Self.userIdKey)
        self.householdId = UserDefaults.standard.string(forKey: Self.householdIdKey)
    }

    // MARK: - Auth

    func register(householdName: String, members: [String]) async throws -> AuthResponse {
        let memberPayloads = members.map { RegisterMember(name: $0) }
        let request = RegisterRequest(householdName: householdName, members: memberPayloads)
        let response: AuthResponse = try await post("/api/auth/register", body: request, authenticated: false)

        // Store first member's token
        if let first = response.members.first {
            authToken = first.token
            userId = first.userId
            householdId = response.householdId
        }

        return response
    }

    func login(email: String) async throws -> LoginResponse {
        let request = LoginRequest(email: email)
        let response: LoginResponse = try await post("/api/auth/login", body: request, authenticated: false)

        authToken = response.token
        userId = response.userId
        householdId = response.householdId

        return response
    }

    func logout() {
        authToken = nil
        userId = nil
        householdId = nil
        UserDefaults.standard.removeObject(forKey: Self.userIdKey)
        UserDefaults.standard.removeObject(forKey: Self.householdIdKey)
    }

    // MARK: - Profile

    func createProfile(_ profile: CreateProfileRequest) async throws {
        let _: StatusResponse = try await post("/api/profile", body: profile)
    }

    func getProfile() async throws -> ProfileResponse {
        try await get("/api/profile")
    }

    func updatePreferences(_ prefs: [String: AnyCodableValue]) async throws {
        let body = prefs
        let _: StatusResponse = try await put("/api/profile/preferences", bodyDict: body)
    }

    func updateGoals(_ goals: [String: AnyCodableValue]) async throws {
        let body: [String: [String: AnyCodableValue]] = ["goals": goals]
        let data = try JSONEncoder().encode(body)
        let _: StatusResponse = try await putRaw("/api/profile/goals", body: data)
    }

    func updateBudget(_ budget: Int) async throws {
        struct BudgetRequest: Codable { var budget_weekly: Int }
        let _: StatusResponse = try await put("/api/profile/budget", body: BudgetRequest(budget_weekly: budget))
    }

    func updateCookingStyle(_ style: String) async throws {
        struct StyleRequest: Codable { var cooking_style: String }
        let _: StatusResponse = try await put("/api/profile/cooking-style", body: StyleRequest(cooking_style: style))
    }

    // MARK: - Pantry

    func getPantry() async throws -> [PantryItemResponse] {
        let response: PantryResponse = try await get("/api/pantry")
        return response.items
    }

    func addPantryItems(_ items: [PantryAddItem]) async throws {
        let request = PantryAddRequest(items: items)
        let _: StatusResponse = try await post("/api/pantry/items", body: request)
    }

    func updatePantryItem(_ id: String, item: PantryAddItem) async throws {
        let _: StatusResponse = try await put("/api/pantry/items/\(id)", body: item)
    }

    func deletePantryItem(_ id: String) async throws {
        let _: StatusResponse = try await delete("/api/pantry/items/\(id)")
    }

    func scanPantry(_ description: String) async throws -> PantryScanResponse {
        let request = PantryScanRequest(description: description)
        return try await post("/api/pantry/scan", body: request)
    }

    // MARK: - Photos

    func uploadPhoto(_ imageData: Data, personId: String, context: String? = nil) async throws -> PhotoUploadResponse {
        guard let token = authToken else { throw APIError.notAuthenticated }

        let url = baseURL.appendingPathComponent("/api/photos")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        let boundary = UUID().uuidString
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

        var body = Data()
        // photo field
        body.appendMultipart(boundary: boundary, name: "photo", filename: "photo.jpg", mimeType: "image/jpeg", data: imageData)
        // person_id field
        body.appendMultipart(boundary: boundary, name: "person_id", value: personId)
        // context field
        if let context {
            body.appendMultipart(boundary: boundary, name: "context", value: context)
        }
        body.append("--\(boundary)--\r\n".data(using: .utf8)!)
        request.httpBody = body

        let (data, response) = try await session.data(for: request)

        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIError.networkError(URLError(.badServerResponse))
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            let message = String(data: data, encoding: .utf8) ?? "Unknown error"
            throw APIError.httpError(statusCode: httpResponse.statusCode, message: message)
        }

        return try decode(data)
    }

    func getPhotoLogs(limit: Int = 20) async throws -> [PhotoLog] {
        let response: PhotoLogsResponse = try await get("/api/photos?limit=\(limit)")
        return response.logs
    }

    // MARK: - Meals

    /// Log a meal by uploading a photo.
    func logMealPhoto(_ imageData: Data, personId: String, context: String? = nil) async throws -> MealLogResponse {
        guard let token = authToken else { throw APIError.notAuthenticated }

        let url = baseURL.appendingPathComponent("/api/meals/log")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        let boundary = UUID().uuidString
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

        var body = Data()
        body.appendMultipart(boundary: boundary, name: "photo", filename: "photo.jpg", mimeType: "image/jpeg", data: imageData)
        body.appendMultipart(boundary: boundary, name: "person_id", value: personId)
        if let context {
            body.appendMultipart(boundary: boundary, name: "context", value: context)
        }
        body.append("--\(boundary)--\r\n".data(using: .utf8)!)
        request.httpBody = body

        let (data, response) = try await session.data(for: request)

        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIError.networkError(URLError(.badServerResponse))
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            let message = String(data: data, encoding: .utf8) ?? "Unknown error"
            throw APIError.httpError(statusCode: httpResponse.statusCode, message: message)
        }

        return try decode(data)
    }

    /// Log a meal by text description.
    func logMealDescription(_ description: String, personId: String, context: String? = nil) async throws -> MealLogResponse {
        struct MealTextRequest: Codable {
            var description: String
            var person_id: String
            var context: String?
        }
        let request = MealTextRequest(description: description, person_id: personId, context: context)
        return try await post("/api/meals/log", body: request)
    }

    /// Answer a clarification question for a meal estimate.
    func clarifyMeal(id: String, answer: String) async throws -> MealLogResponse {
        struct ClarifyRequest: Codable { var answer: String }
        return try await post("/api/meals/log/\(id)/clarify", body: ClarifyRequest(answer: answer))
    }

    /// Get recent meal logs.
    func getMealLogs(limit: Int = 20) async throws -> [MealLogEntry] {
        let response: MealLogsListResponse = try await get("/api/meals/log?limit=\(limit)")
        return response.logs
    }

    // MARK: - Health

    func submitDailySummary(_ summary: DailySummary) async throws {
        let _: StatusResponse = try await post("/api/health/daily", body: summary)
    }

    // MARK: - Plans + Orders

    func getPendingApprovals() async throws -> [PendingApprovalWS] {
        struct Response: Decodable { let approvals: [PendingApprovalWS] }
        let response: Response = try await get("/api/workflows/approvals")
        return response.approvals
    }

    func getCurrentPlan() async throws -> CurrentPlanResponse {
        try await get("/api/plans/current")
    }

    func getOrders(limit: Int = 20) async throws -> [OrderSummary] {
        let response: OrdersResponse = try await get("/api/orders?limit=\(limit)")
        return response.orders
    }

    // MARK: - Subscription

    func verifySubscription(transactionId: String, productId: String, expiresAt: String? = nil) async throws {
        let request = SubscriptionVerifyRequest(
            originalTransactionId: transactionId,
            productId: productId,
            expiresAt: expiresAt
        )
        let _: SubscriptionVerifyResponse = try await post("/api/subscriptions/verify", body: request)
    }

    func getSubscriptionStatus() async throws -> ServerSubscriptionStatus {
        try await get("/api/subscriptions/status")
    }

    // MARK: - Generic Request Methods

    private func get<T: Decodable>(_ path: String) async throws -> T {
        let request = try buildRequest(method: "GET", path: path)
        return try await execute(request)
    }

    private func post<T: Decodable, B: Encodable>(_ path: String, body: B, authenticated: Bool = true) async throws -> T {
        var request = try buildRequest(method: "POST", path: path, authenticated: authenticated)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        return try await execute(request)
    }

    private func put<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        var request = try buildRequest(method: "PUT", path: path)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        return try await execute(request)
    }

    private func put<T: Decodable>(_ path: String, bodyDict: [String: AnyCodableValue]) async throws -> T {
        var request = try buildRequest(method: "PUT", path: path)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(bodyDict)
        return try await execute(request)
    }

    private func putRaw<T: Decodable>(_ path: String, body: Data) async throws -> T {
        var request = try buildRequest(method: "PUT", path: path)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        return try await execute(request)
    }

    private func delete<T: Decodable>(_ path: String) async throws -> T {
        let request = try buildRequest(method: "DELETE", path: path)
        return try await execute(request)
    }

    // MARK: - Request Building

    private func buildRequest(method: String, path: String, authenticated: Bool = true) throws -> URLRequest {
        guard let url = URL(string: path, relativeTo: baseURL) else {
            throw APIError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = Self.requestTimeout

        if authenticated {
            guard let token = authToken else { throw APIError.notAuthenticated }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        return request
    }

    // MARK: - Execute with Retry

    private func execute<T: Decodable>(_ request: URLRequest) async throws -> T {
        var lastError: Error?

        for attempt in 0..<Self.maxRetries {
            do {
                let (data, response) = try await session.data(for: request)

                guard let httpResponse = response as? HTTPURLResponse else {
                    throw APIError.networkError(URLError(.badServerResponse))
                }

                let statusCode = httpResponse.statusCode

                // Success
                if (200...299).contains(statusCode) {
                    return try decode(data)
                }

                // Client errors are not retryable
                if (400...499).contains(statusCode) {
                    let message = parseErrorMessage(from: data)
                    throw APIError.httpError(statusCode: statusCode, message: message)
                }

                // Server errors (5xx) are retryable
                if statusCode >= 500 {
                    let message = parseErrorMessage(from: data)
                    lastError = APIError.serverError(statusCode: statusCode, message: message)

                    if attempt < Self.maxRetries - 1 {
                        let delay = pow(2.0, Double(attempt)) // 1s, 2s, 4s
                        try await Task.sleep(for: .seconds(delay))
                        continue
                    }
                }

                let message = parseErrorMessage(from: data)
                throw APIError.httpError(statusCode: statusCode, message: message)

            } catch let error as APIError {
                // Don't retry client errors
                if case .httpError = error { throw error }
                if case .notAuthenticated = error { throw error }
                lastError = error

                if attempt < Self.maxRetries - 1 {
                    let delay = pow(2.0, Double(attempt))
                    try? await Task.sleep(for: .seconds(delay))
                    continue
                }
            } catch let error as URLError where error.code == .timedOut {
                lastError = APIError.timeout
                if attempt < Self.maxRetries - 1 {
                    let delay = pow(2.0, Double(attempt))
                    try? await Task.sleep(for: .seconds(delay))
                    continue
                }
            } catch {
                lastError = APIError.networkError(error)
                if attempt < Self.maxRetries - 1 {
                    let delay = pow(2.0, Double(attempt))
                    try? await Task.sleep(for: .seconds(delay))
                    continue
                }
            }
        }

        throw lastError ?? APIError.networkError(URLError(.unknown))
    }

    // MARK: - Helpers

    private func decode<T: Decodable>(_ data: Data) throws -> T {
        do {
            let decoder = JSONDecoder()
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError.decodingError(error)
        }
    }

    private func parseErrorMessage(from data: Data) -> String {
        if let errorResponse = try? JSONDecoder().decode(APIErrorResponse.self, from: data) {
            return errorResponse.error
        }
        return String(data: data, encoding: .utf8) ?? "Unknown error"
    }
}

// MARK: - Multipart Helpers

private extension Data {
    mutating func appendMultipart(boundary: String, name: String, filename: String, mimeType: String, data: Data) {
        append("--\(boundary)\r\n".data(using: .utf8)!)
        append("Content-Disposition: form-data; name=\"\(name)\"; filename=\"\(filename)\"\r\n".data(using: .utf8)!)
        append("Content-Type: \(mimeType)\r\n\r\n".data(using: .utf8)!)
        append(data)
        append("\r\n".data(using: .utf8)!)
    }

    mutating func appendMultipart(boundary: String, name: String, value: String) {
        append("--\(boundary)\r\n".data(using: .utf8)!)
        append("Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n".data(using: .utf8)!)
        append("\(value)\r\n".data(using: .utf8)!)
    }
}
