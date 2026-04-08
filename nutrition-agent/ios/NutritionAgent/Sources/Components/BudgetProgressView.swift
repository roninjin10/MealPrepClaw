import SwiftUI

struct BudgetProgressView: View {
    let used: Double
    let total: Double

    @State private var animatedPercentage: Double = 0

    private var percentage: Double {
        guard total > 0 else { return 0 }
        return used / total
    }

    private var barColor: Color {
        if percentage > 1.0 { return .red }
        if percentage >= 0.8 { return .yellow }
        return .green
    }

    var body: some View {
        VStack(spacing: 8) {
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    // Track
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall)
                        .fill(Color(.systemGray5))
                        .frame(height: 10)

                    // Fill
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall)
                        .fill(barColor.gradient)
                        .frame(
                            width: min(geometry.size.width * animatedPercentage, geometry.size.width),
                            height: 10
                        )
                }
            }
            .frame(height: 10)

            HStack {
                Text("$\(used, specifier: "%.2f") spent")
                    .font(.subheadline)
                    .fontWeight(.medium)
                    .foregroundStyle(.secondary)
                Spacer()
                Text("$\(total, specifier: "%.2f") budget")
                    .font(.caption)
                    .fontWeight(.bold)
                    .foregroundStyle(.tertiary)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Weekly budget progress")
        .accessibilityValue("\(Int(percentage * 100))% used. $\(used, specifier: "%.2f") of $\(total, specifier: "%.2f")")
        .onAppear {
            withAnimation(.spring(response: 0.8, dampingFraction: 0.7)) {
                animatedPercentage = percentage
            }
        }
        .onChange(of: percentage) { _, newValue in
            withAnimation(.spring(response: 0.8, dampingFraction: 0.7)) {
                animatedPercentage = newValue
            }
        }
    }
}

#Preview {
    VStack(spacing: 24) {
        BudgetProgressView(used: 80, total: 150)
        BudgetProgressView(used: 130, total: 150)
        BudgetProgressView(used: 160, total: 150)
    }
    .padding()
}
