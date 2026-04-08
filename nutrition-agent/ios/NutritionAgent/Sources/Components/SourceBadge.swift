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
        HStack(spacing: 4) {
            Image(systemName: iconName)
                .font(.system(size: 10, weight: .semibold))
            Text(label)
                .font(.caption2)
                .fontWeight(.semibold)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(color.opacity(0.15))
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
