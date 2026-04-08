import SwiftUI

struct SourceBadge: View {
    let source: MealSource

    private var label: String {
        switch source {
        case .batchCook: "Batch Cook"
        case .reuseLeftover: "Leftover"
        case .noPrep: "No-Prep"
        case .readyToHeat: "Ready to Heat"
        }
    }

    private var color: Color {
        switch source {
        case .batchCook: .orange
        case .reuseLeftover: .green
        case .noPrep: .blue
        case .readyToHeat: .purple
        }
    }

    private var iconName: String {
        switch source {
        case .batchCook: "fork.knife"
        case .reuseLeftover: "arrow.2.circlepath"
        case .noPrep: "bag"
        case .readyToHeat: "flame"
        }
    }

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: iconName)
                .font(.system(size: 10, weight: .black))
            Text(label)
                .font(.system(size: 10, weight: .black, design: .rounded))
                .textCase(.uppercase)
                .tracking(0.5)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(color.opacity(0.12))
        .foregroundStyle(color)
        .clipShape(Capsule())
    }
}

#Preview {
    VStack(spacing: 12) {
        SourceBadge(source: .batchCook)
        SourceBadge(source: .reuseLeftover)
        SourceBadge(source: .noPrep)
        SourceBadge(source: .readyToHeat)
    }
    .padding()
}
