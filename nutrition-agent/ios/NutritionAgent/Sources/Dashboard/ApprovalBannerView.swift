import SwiftUI

struct ApprovalBannerView: View {
    let approval: PendingApproval
    var onTap: () -> Void = {}
    var onDismiss: () -> Void = {}

    private var message: String {
        switch approval.type {
        case .mealPlanChoice(let count):
            "\(count) meal plans ready for review"
        case .groceryOrder(let total):
            "Grocery order ready ($\(String(format: "%.2f", total)))"
        }
    }

    private var buttonLabel: String {
        switch approval.type {
        case .mealPlanChoice: "Choose"
        case .groceryOrder: "Review"
        }
    }

    private var iconName: String {
        switch approval.type {
        case .mealPlanChoice: "list.clipboard"
        case .groceryOrder: "cart"
        }
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: iconName)
                .font(.title3)
                .foregroundStyle(.white)
                .frame(width: 36, height: 36)
                .background(.white.opacity(0.2))
                .clipShape(Circle())

            Text(message)
                .font(.subheadline)
                .fontWeight(.medium)
                .foregroundStyle(.white)
                .lineLimit(2)

            Spacer()

            Button(action: onTap) {
                Text(buttonLabel)
                    .font(.subheadline)
                    .fontWeight(.bold)
                    .foregroundStyle(.orange)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(.white)
                    .clipShape(Capsule())
            }

            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.caption)
                    .fontWeight(.bold)
                    .foregroundStyle(.white.opacity(0.7))
            }
        }
        .padding(16)
        .background(
            LinearGradient(
                colors: [Color.orange, Color.orange.opacity(0.85)],
                startPoint: .leading,
                endPoint: .trailing
            )
        )
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .shadow(color: .orange.opacity(0.3), radius: 8, y: 4)
    }
}

#Preview {
    VStack(spacing: 16) {
        ApprovalBannerView(
            approval: PendingApproval(
                type: .mealPlanChoice(count: 3),
                timestamp: Date()
            )
        )
        ApprovalBannerView(
            approval: PendingApproval(
                type: .groceryOrder(total: 134.20),
                timestamp: Date()
            )
        )
    }
    .padding()
}
