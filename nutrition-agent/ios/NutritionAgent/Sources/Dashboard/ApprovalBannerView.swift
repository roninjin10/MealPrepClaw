import SwiftUI

struct ApprovalBannerView: View {
    let approval: PendingApprovalWS
    var onTap: () -> Void = {}
    var onDismiss: () -> Void = {}

    private var iconName: String {
        if approval.order != nil { return "cart" }
        return "list.clipboard"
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
                
                Text(approval.title)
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
                Text("Review")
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
    ApprovalBannerView(approval: PendingApprovalWS(
        runId: "demo", approvalId: "pick", title: "Choose a meal plan", summary: "Review the weekly options."
    ))
    .padding()
}
