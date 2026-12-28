// From ios on macOS, with Xcode installed
// swiftc -parse-as-library NutritionAgent/Sources/Models/*.swift NutritionAgent/Sources/Services/{OnboardingState,WebSocketClient,APIClient,KeychainHelper}.swift Tests/ApprovalFlowTests.swift -o /tmp/approval-tests && /tmp/approval-tests
import Foundation

@main
struct ApprovalFlowTests {
    @MainActor
    static func main() async throws {
        let onboarding = OnboardingState()
        onboarding.generatedPlans = OnboardingState.mockPlans
        var completions = 0
        onboarding.selectedPlanId = "unavailable"
        onboarding.completeOnboarding { completions += 1 }
        precondition(completions == 0 && !onboarding.isComplete)
        onboarding.selectedPlanId = onboarding.generatedPlans.first?.id
        onboarding.completeOnboarding { completions += 1 }
        onboarding.completeOnboarding { completions += 1 }
        precondition(completions == 1 && onboarding.isComplete)

        let client = WebSocketClient()
        precondition(client.pendingApprovals.isEmpty)
        let missing = PendingApprovalWS(runId: "one", approvalId: "gate", title: "Review", summary: "Cart")
        client.receiveApproval(missing)
        precondition(!missing.hasDetails && missing.decision(approved: true, selectedPlanId: nil) == nil)

        let incomplete = try decode("""
        {"run_id":"one","approval_id":"gate","title":"Review","summary":"Cart","order":{"items":[]}}
        """)
        precondition(incomplete == missing)

        let order = try decode("""
        {"run_id":"one","approval_id":"gate","title":"Review","summary":"Cart",
         "order":{"order_id":"cart-7","items":[{"name":"Soba","qty":2,"unit":"packs","estimated_price":7.58}],
                  "estimated_total":7.58}}
        """)
        let plans = try decode("""
        {"run_id":"two","approval_id":"gate","title":"Review","summary":"Dinner",
         "plans":[{"plan_id":"plan-42","label":"Late shifts","strategy":"low_effort","estimated_cost":49,
                   "estimated_prep_hours":1,"calorie_adherence_p1":0.97,"meals":[]}]}
        """)
        client.retryDetails(for: missing, from: [plans, order])
        precondition(client.pendingApprovals == [order])
        precondition(order.order?.items.map(\.name) == ["Soba"] && order.order?.estimated_total == 7.58)
        let decision = order.decision(approved: true, selectedPlanId: nil)
        precondition(decision?.runId == "one" && decision?.approvalId == "gate")
        guard case .string("cart-7") = decision?.data?["orderId"] else { fatalError("Wrong cart") }

        client.removeApproval(order.id)
        client.retryDetails(for: missing, from: [order])
        precondition(client.pendingApprovals.isEmpty)
        client.receiveApproval(plans)
        do {
            try await client.decideApproval(order, approved: true, selectedPlanId: nil)
            fatalError("Stale decision accepted")
        } catch APIError.invalidRequest { }
        precondition(client.pendingApprovals == [plans])
        precondition(plans.decision(approved: true, selectedPlanId: "balanced") == nil)
        let selection = plans.decision(approved: true, selectedPlanId: "plan-42")
        precondition(selection?.runId == "two" && selection?.approvalId == "gate")
        guard case .string("plan-42") = selection?.data?["selectedPlanId"] else { fatalError("Wrong plan") }
        client.receiveApproval(order)
        client.removeApproval(order.id)
        precondition(client.pendingApprovals == [plans])
        print("Onboarding, live cart, plan selection, retry and stale queue checks passed")
    }

    private static func decode(_ json: String) throws -> PendingApprovalWS {
        try JSONDecoder().decode(PendingApprovalWS.self, from: Data(json.utf8))
    }
}
