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
            ZStack {
                Circle()
                    .fill(.white.opacity(0.25))
                    .frame(width: 44, height: 44)
                
                Image(systemName: iconName)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.white)
            }

            VStack(alignment: .leading, spacing: 2) {
                Text("NEEDS APPROVAL")
                    .font(.system(size: 10, weight: .black, design: .rounded))
                    .foregroundStyle(.white.opacity(0.8))
                    .tracking(1.0)
                
                Text(message)
                    .font(.subheadline)
                    .fontWeight(.bold)
                    .foregroundStyle(.white)
                    .lineLimit(2)
            }

            Spacer()

            Button(action: {
                Haptics.impact(.medium)
                onTap()
            }) {
                Text(buttonLabel)
                    .font(.system(.subheadline, design: .rounded))
                    .fontWeight(.bold)
                    .foregroundStyle(Color.orange)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(
                        Capsule()
                            .fill(.white)
                            .shadow(color: .black.opacity(0.1), radius: 4, y: 2)
                    )
            }
        }
        .padding(14)
        .background(
            ZStack {
                RoundedRectangle(cornerRadius: 20)
                    .fill(Color.orange.gradient)
                
                // Subtle sparkle pattern
                GeometryReader { geo in
                    ForEach(0..<5) { _ in
                        Circle()
                            .fill(.white.opacity(0.1))
                            .frame(width: CGFloat.random(in: 10...30))
                            .position(
                                x: CGFloat.random(in: 0...geo.size.width),
                                y: CGFloat.random(in: 0...geo.size.height)
                            )
                    }
                }
            }
        )
        .clipShape(RoundedRectangle(cornerRadius: 20))
        .shadow(color: .orange.opacity(0.4), radius: 12, y: 6)
        .overlay(alignment: .topTrailing) {
            Button(action: onDismiss) {
                Image(systemName: "xmark.circle.fill")
                    .font(.title3)
                    .foregroundStyle(.white.opacity(0.6))
                    .padding(8)
            }
            .offset(x: 8, y: -8)
        }
        .onAppear {
            Haptics.success()
        }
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
