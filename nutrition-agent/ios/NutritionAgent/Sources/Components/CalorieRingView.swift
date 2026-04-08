import SwiftUI

struct CalorieRingView: View {
    let consumed: Int
    let target: Int

    @State private var animatedProgress: Double = 0
    @State private var pulseScale: CGFloat = 1.0
    @State private var showCelebration = false

    private var percentage: Double {
        guard target > 0 else { return 0 }
        return Double(consumed) / Double(target)
    }

    private var ringGradient: LinearGradient {
        let colors: [Color]
        if percentage > 1.1 {
            colors = [.red, .orange]
        } else if percentage > 0.9 {
            colors = [.orange, .yellow, .green]
        } else {
            colors = [.green, .mint]
        }
        return LinearGradient(
            colors: colors,
            startPoint: .topLeading,
            endPoint: .bottomTrailing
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
                    ringGradient,
                    style: StrokeStyle(lineWidth: 14, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .shadow(color: ringColor.opacity(0.3), radius: 4, x: 0, y: 2)
                .scaleEffect(pulseScale)

            // Center text
            VStack(spacing: 0) {
                Text(consumed.formatted())
                    .font(.system(size: 32, weight: .bold, design: .rounded))
                    .foregroundStyle(.primary)
                    .contentTransition(.numericText())
                    .scaleEffect(pulseScale)
                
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
            checkCelebration()
        }
        .onChange(of: consumed) { old, new in
            withAnimation(.spring(response: 0.6, dampingFraction: 0.7)) {
                animatedProgress = percentage
            }
            
            // Tick animation
            withAnimation(.easeInOut(duration: 0.1).repeatCount(1, autoreverses: true)) {
                pulseScale = 1.05
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                pulseScale = 1.0
            }
            
            checkCelebration()
        }
    }
    
    private func checkCelebration() {
        if percentage >= 1.0 && !showCelebration {
            showCelebration = true
            Haptics.success()
            withAnimation(.spring(response: 0.6, dampingFraction: 0.5).repeatCount(3, autoreverses: true)) {
                pulseScale = 1.2
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
                pulseScale = 1.0
            }
        } else if percentage < 1.0 {
            showCelebration = false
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
