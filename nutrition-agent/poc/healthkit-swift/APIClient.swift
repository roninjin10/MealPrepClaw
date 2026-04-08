import Foundation

// MARK: - API Client for healthkit-server

/// Posts DailySummary payloads to the healthkit-server HTTP endpoint.
///
/// The server (mcp/healthkit-server/index.ts) exposes:
///   POST /api/daily-summary        — single day
///   POST /api/daily-summary/batch  — array of days
///   GET  /health                   — health check
///
/// Auth: We send a Bearer token in the Authorization header. In production this
/// would be a per-person token issued during onboarding. For the PoC we read it
/// from the Keychain or fall back to UserDefaults.
///
/// Idempotency: Each POST includes an Idempotency-Key header derived from
/// (person_id, date) so duplicate pushes (e.g. background delivery firing twice)
/// are safe. The server uses UPSERT semantics on (person_id, date) anyway, but
/// the header lets any intermediate proxy/CDN deduplicate too.
actor APIClient {

    // MARK: - Configuration

    struct Config: Sendable {
        /// Base URL of the healthkit-server, e.g. "https://health.example.com"
        let baseURL: URL
        /// Bearer token for this person
        let authToken: String
        /// Person ID (matches person_id in the schema)
        let personId: String

        /// Reads config from UserDefaults. In a real app you'd pull the token
        /// from the Keychain and the URL from a remote config.
        static func fromDefaults() -> Config? {
            let defaults = UserDefaults.standard
            guard
                let urlString = defaults.string(forKey: "healthkit_server_url"),
                let url = URL(string: urlString),
                let token = defaults.string(forKey: "healthkit_auth_token"),
                let personId = defaults.string(forKey: "healthkit_person_id")
            else {
                return nil
            }
            return Config(baseURL: url, authToken: token, personId: personId)
        }
    }

    private let session: URLSession
    private let config: Config

    init(config: Config, session: URLSession = .shared) {
        self.config = config
        self.session = session
    }

    // MARK: - Public API

    /// Posts a single daily summary. Throws on network or server error.
    func postDailySummary(_ summary: DailySummary) async throws -> StoredResponse {
        let url = config.baseURL.appendingPathComponent("api/daily-summary")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(config.authToken)", forHTTPHeaderField: "Authorization")

        // Idempotency key: deterministic for the same (person_id, date) pair.
        // This means retries and duplicate background deliveries are harmless.
        let idempotencyKey = "\(summary.personId):\(summary.date)"
        request.setValue(idempotencyKey, forHTTPHeaderField: "Idempotency-Key")

        // Timeout: 30s is generous but background tasks can have slow networks
        request.timeoutInterval = 30

        let encoder = JSONEncoder()
        request.httpBody = try encoder.encode(summary)

        let (data, response) = try await session.data(for: request)

        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }

        switch httpResponse.statusCode {
        case 200:
            return try JSONDecoder().decode(StoredResponse.self, from: data)
        case 400:
            let errorBody = try? JSONDecoder().decode(ErrorResponse.self, from: data)
            throw APIError.validationError(errorBody?.message ?? "Bad request")
        case 401:
            throw APIError.unauthorized
        case 500...599:
            throw APIError.serverError(httpResponse.statusCode)
        default:
            throw APIError.unexpectedStatus(httpResponse.statusCode)
        }
    }

    /// Posts multiple daily summaries as a batch. Useful for backfilling
    /// after initial authorization or when catching up after offline period.
    func postBatch(_ summaries: [DailySummary]) async throws {
        let url = config.baseURL.appendingPathComponent("api/daily-summary/batch")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(config.authToken)", forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 60 // batches can be larger

        let encoder = JSONEncoder()
        request.httpBody = try encoder.encode(summaries)

        let (data, response) = try await session.data(for: request)

        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }

        guard httpResponse.statusCode == 200 else {
            let errorBody = try? JSONDecoder().decode(ErrorResponse.self, from: data)
            throw APIError.serverError(httpResponse.statusCode, errorBody?.message)
        }
    }

    /// Quick connectivity check against the /health endpoint.
    func healthCheck() async throws -> Bool {
        let url = config.baseURL.appendingPathComponent("health")
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 10

        let (_, response) = try await session.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            return false
        }
        return httpResponse.statusCode == 200
    }

    // MARK: - Errors

    enum APIError: Error, LocalizedError {
        case invalidResponse
        case unauthorized
        case validationError(String)
        case serverError(Int, String? = nil)
        case unexpectedStatus(Int)

        var errorDescription: String? {
            switch self {
            case .invalidResponse:
                return "Server returned a non-HTTP response"
            case .unauthorized:
                return "Auth token is invalid or expired — re-authenticate"
            case .validationError(let msg):
                return "Server rejected the payload: \(msg)"
            case .serverError(let code, let msg):
                return "Server error \(code)\(msg.map { ": \($0)" } ?? "")"
            case .unexpectedStatus(let code):
                return "Unexpected HTTP status \(code)"
            }
        }
    }
}
