import SwiftUI

struct CalorieRingView: View {
    let consumed: Int
    let target: Int

    @State private var animatedProgress: Double = 0

    private var percentage: Double {
        guard target > 0 else { return 0 }
        return Double(consumed) / Double(target)
    }

    private var ringGradient: AngularGradient {
        let colors: [Color]
        if percentage > 1.1 {
            colors = [.red.opacity(0.7), .red]
        } else if percentage > 0.9 {
            colors = [.yellow.opacity(0.7), .orange]
        } else {
            colors = [.green.opacity(0.7), .green]
        }
        return AngularGradient(
            gradient: Gradient(colors: colors),
            center: .center,
            startAngle: .degrees(-90),
            endAngle: .degrees(-90 + 360 * animatedProgress)
        )
    }

    private var ringColor: Color {
        if percentage > 1.1 { return .red }
        if percentage > 0.9 { return .orange }
        return .green
    }

    var body: some View {
        ZStack {
            // Background track
            Circle()
                .stroke(Color(.systemGray5), lineWidth: 14)

            // Progress ring
            Circle()
                .trim(from: 0, to: min(animatedProgress, 1.0))
                .stroke(
                    ringColor.gradient,
                    style: StrokeStyle(lineWidth: 14, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .shadow(color: ringColor.opacity(0.3), radius: 4, x: 0, y: 2)

            // Center text
            VStack(spacing: 0) {
                Text(consumed.formatted())
                    .font(.system(size: 32, weight: .bold, design: .rounded))
                    .foregroundStyle(.primary)
                    .contentTransition(.numericText())
                Text("/ \(target.formatted()) cal")
                    .font(.caption)
                    .fontWeight(.semibold)
                    .foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Daily calories")
        .accessibilityValue("\(consumed) calories of \(target) calorie goal")
        .onAppear {
            withAnimation(.spring(response: 1.2, dampingFraction: 0.8)) {
                animatedProgress = percentage
            }
        }
        .onChange(of: consumed) {
            withAnimation(.spring(response: 0.6, dampingFraction: 0.7)) {
                animatedProgress = percentage
            }
        }
    }
}

#Preview {
    HStack(spacing: 24) {
        CalorieRingView(consumed: 1847, target: 2200)
            .frame(width: 120, height: 120)
        CalorieRingView(consumed: 2050, target: 2200)
            .frame(width: 120, height: 120)
        CalorieRingView(consumed: 2500, target: 2200)
            .frame(width: 120, height: 120)
    }
    .padding()
}
