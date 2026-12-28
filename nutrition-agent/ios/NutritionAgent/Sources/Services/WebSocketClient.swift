import Foundation
import Observation

@Observable
final class WebSocketClient: @unchecked Sendable {

    // MARK: - Public State

    var isConnected = false
    private(set) var pendingApprovals: [PendingApprovalWS] = []
    var serverSubscriptionStatus: ServerSubscriptionStatus?

    // MARK: - Private State

    private var webSocketTask: URLSessionWebSocketTask?
    private var session: URLSession
    private var pingTask: Task<Void, Never>?
    private var receiveTask: Task<Void, Never>?
    private var reconnectTask: Task<Void, Never>?
    private var currentURL: URL?
    private var currentToken: String?
    private var reconnectAttempt = 0
    private var intentionalDisconnect = false

    // MARK: - Constants

    private static let pingInterval: TimeInterval = 15
    private static let maxReconnectAttempt = 10
    private static let baseReconnectDelay: TimeInterval = 1

    // MARK: - Init

    init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        self.session = URLSession(configuration: config)
    }

    // MARK: - Connect

    func connect(url: URL, token: String) {
        intentionalDisconnect = false
        currentURL = url
        currentToken = token
        reconnectAttempt = 0
        establishConnection()
    }

    // MARK: - Disconnect

    func disconnect() {
        pendingApprovals.removeAll()
        intentionalDisconnect = true
        teardown()
    }

    // MARK: - Send Approval Decision

    @MainActor
    func receiveApproval(_ approval: PendingApprovalWS) {
        if let index = pendingApprovals.firstIndex(where: { $0.id == approval.id }) {
            pendingApprovals[index] = approval
        } else {
            pendingApprovals.append(approval)
        }
    }

    @MainActor
    func removeApproval(_ id: PendingApprovalWS.ID) {
        pendingApprovals.removeAll { $0.id == id }
    }

    @MainActor
    func retryDetails(for request: PendingApprovalWS, from pending: [PendingApprovalWS]) {
        guard pendingApprovals.contains(request), !request.hasDetails else { return }
        if let updated = pending.first(where: { $0.id == request.id }) {
            receiveApproval(updated)
        } else {
            removeApproval(request.id)
        }
    }

    @MainActor
    func decideApproval(_ request: PendingApprovalWS, approved: Bool, selectedPlanId: String?) async throws {
        guard pendingApprovals.contains(request),
              let decision = request.decision(approved: approved, selectedPlanId: selectedPlanId) else {
            throw APIError.invalidRequest("This approval changed. Please review the latest details.")
        }

        let jsonData = try JSONEncoder().encode(decision)
        guard let jsonString = String(data: jsonData, encoding: .utf8) else {
            throw APIError.invalidRequest("Failed to encode approval decision")
        }

        guard let ws = webSocketTask else {
            throw APIError.networkError(URLError(.notConnectedToInternet))
        }

        try await ws.send(.string(jsonString))

        // Remove from pending list
        removeApproval(request.id)
    }

    // MARK: - Private: Connection Lifecycle

    private func establishConnection() {
        teardown()

        guard let url = currentURL, let token = currentToken else { return }

        // Append token as query parameter for WebSocket auth
        var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "token", value: token)]

        guard let wsURL = components?.url else { return }

        let task = session.webSocketTask(with: wsURL)
        self.webSocketTask = task
        task.resume()

        // Start receiving messages
        receiveTask = Task { [weak self] in
            await self?.receiveLoop()
        }

        // Start heartbeat pings
        pingTask = Task { [weak self] in
            await self?.pingLoop()
        }
    }

    private func teardown() {
        pingTask?.cancel()
        pingTask = nil
        receiveTask?.cancel()
        receiveTask = nil
        reconnectTask?.cancel()
        reconnectTask = nil
        webSocketTask?.cancel(with: .normalClosure, reason: nil)
        webSocketTask = nil
        isConnected = false
    }

    // MARK: - Receive Loop

    private func receiveLoop() async {
        guard let ws = webSocketTask else { return }

        while !Task.isCancelled {
            do {
                let message = try await ws.receive()
                switch message {
                case .string(let text):
                    handleMessage(text)
                case .data(let data):
                    if let text = String(data: data, encoding: .utf8) {
                        handleMessage(text)
                    }
                @unknown default:
                    break
                }
            } catch {
                // Connection lost
                if !intentionalDisconnect {
                    await MainActor.run {
                        self.isConnected = false
                    }
                    scheduleReconnect()
                }
                return
            }
        }
    }

    // MARK: - Message Handling

    private func handleMessage(_ text: String) {
        guard let data = text.data(using: .utf8) else { return }

        // Decode the event type first
        guard let frame = try? JSONDecoder().decode(EventFrame.self, from: data) else { return }

        switch frame.type {
        case "connected":
            handleConnected(data)

        case "pong":
            // Heartbeat acknowledged; nothing to do
            break

        case "approval.requested":
            handleApprovalRequested(data)

        case "approval.resolved":
            handleApprovalResolved(data)

        case "subscription.status_changed":
            handleSubscriptionChanged(data)

        case "workflow.started", "workflow.completed", "workflow.triggered":
            // Could be used for UI updates in the future
            break

        case "error":
            // Server-side error message
            break

        default:
            break
        }
    }

    private func handleConnected(_ data: Data) {
        struct ConnectedMessage: Codable {
            var type: String
            var userId: String?
            var householdId: String?
            var subscription: ServerSubscriptionStatus?

            enum CodingKeys: String, CodingKey {
                case type
                case userId = "user_id"
                case householdId = "household_id"
                case subscription
            }
        }

        if let msg = try? JSONDecoder().decode(ConnectedMessage.self, from: data) {
            Task { @MainActor in
                self.isConnected = true
                self.reconnectAttempt = 0
                if let sub = msg.subscription {
                    self.serverSubscriptionStatus = sub
                }
            }
        }
    }

    private func handleApprovalRequested(_ data: Data) {
        if let approval = try? JSONDecoder().decode(PendingApprovalWS.self, from: data) {
            Task { @MainActor in
                self.receiveApproval(approval)
            }
        }
    }

    private func handleApprovalResolved(_ data: Data) {
        if let id = try? JSONDecoder().decode(PendingApprovalWS.ID.self, from: data) {
            Task { @MainActor in
                self.removeApproval(id)
            }
        }
    }

    private func handleSubscriptionChanged(_ data: Data) {
        struct SubChangedMessage: Codable {
            var subscription: ServerSubscriptionStatus
        }

        if let msg = try? JSONDecoder().decode(SubChangedMessage.self, from: data) {
            Task { @MainActor in
                self.serverSubscriptionStatus = msg.subscription
            }
        }
    }

    // MARK: - Ping Loop

    private func pingLoop() async {
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(Self.pingInterval))
            guard !Task.isCancelled, let ws = webSocketTask else { return }

            let pingMessage = #"{"type":"ping"}"#
            try? await ws.send(.string(pingMessage))
        }
    }

    // MARK: - Reconnect

    private func scheduleReconnect() {
        guard !intentionalDisconnect,
              reconnectAttempt < Self.maxReconnectAttempt
        else { return }

        reconnectTask = Task { [weak self] in
            guard let self else { return }

            let delay = Self.baseReconnectDelay * pow(2.0, Double(self.reconnectAttempt))
            let cappedDelay = min(delay, 60) // Cap at 60 seconds

            try? await Task.sleep(for: .seconds(cappedDelay))

            guard !Task.isCancelled, !self.intentionalDisconnect else { return }

            self.reconnectAttempt += 1
            self.establishConnection()
        }
    }
}
