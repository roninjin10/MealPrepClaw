import SwiftUI

struct OnboardingContainerView: View {
    @State private var state = OnboardingState()

    var body: some View {
        VStack(spacing: 0) {
            // Progress bar (hidden on welcome screen)
            if state.currentStep > 0 {
                OnboardingProgressBar(progress: state.progress, currentStep: state.currentStep, totalSteps: state.totalSteps)
                    .padding(.horizontal, 24)
                    .padding(.top, 8)
                    .transition(.opacity)
            }

            // Step content
            TabView(selection: $state.currentStep) {
                WelcomeView(state: state)
                    .tag(0)
                HouseholdView(state: state)
                    .tag(1)
                HealthConnectView(state: state)
                    .tag(2)
                GroceryConnectView(state: state)
                    .tag(3)
                PantryScanView(state: state)
                    .tag(4)
                CookingStyleView(state: state)
                    .tag(5)
                GoalsView(state: state)
                    .tag(6)
                BudgetView(state: state)
                    .tag(7)
                DietaryView(state: state)
                    .tag(8)
                PlanPreviewView(state: state)
                    .tag(9)
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .animation(.easeInOut(duration: 0.35), value: state.currentStep)
        }
        .background(Color.onboardingBackground)
    }
}

// MARK: - Progress Bar

struct OnboardingProgressBar: View {
    let progress: Double
    let currentStep: Int
    let totalSteps: Int
    
    @State private var pulseScale: CGFloat = 1.0
    @State private var showCelebration = false

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Text("Step \(currentStep) of \(totalSteps - 1)")
                    .font(.system(.caption, design: .rounded))
                    .fontWeight(.bold)
                    .foregroundStyle(.secondary)
                    .tracking(0.5)
                    .textCase(.uppercase)
                Spacer()
                
                if currentStep == totalSteps - 1 {
                    Text("Almost there! 🎉")
                        .font(.system(.caption, design: .rounded).weight(.bold))
                        .foregroundStyle(Color.onboardingAccent)
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                }
            }

            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 4)
                        .fill(Color.onboardingProgressTrack)
                        .frame(height: 6)

                    RoundedRectangle(cornerRadius: 4)
                        .fill(
                            LinearGradient(
                                colors: [Color.onboardingAccent, Color.onboardingAccent.opacity(0.7)],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .frame(width: geometry.size.width * progress, height: 6)
                        .scaleEffect(y: pulseScale)
                        .animation(.spring(response: 0.6, dampingFraction: 0.7), value: progress)
                        .overlay(alignment: .trailing) {
                            if progress > 0 {
                                Circle()
                                    .fill(.white)
                                    .frame(width: 4, height: 4)
                                    .padding(.trailing, 1)
                            }
                        }
                }
            }
            .frame(height: 6)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Onboarding progress")
        .accessibilityValue("Step \(currentStep) of \(totalSteps - 1)")
        .onChange(of: currentStep) { oldStep, newStep in
            if newStep > oldStep {
                withAnimation(.easeInOut(duration: 0.15).repeatCount(2, autoreverses: true)) {
                    pulseScale = 1.4
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    pulseScale = 1.0
                }
            }
            
            if newStep == totalSteps - 1 {
                withAnimation(.spring()) {
                    showCelebration = true
                }
            }
        }
        .overlay {
            if showCelebration {
                CelebrationParticles()
                    .allowsHitTesting(false)
            }
        }
    }
}

// MARK: - Celebration Components

struct CelebrationParticles: View {
    @State private var particles: [Particle] = []
    
    struct Particle: Identifiable {
        let id = UUID()
        var x: CGFloat
        var y: CGFloat
        var color: Color
        var size: CGFloat
        var opacity: Double
        var rotation: Double
    }
    
    var body: some View {
        TimelineView(.animation) { timeline in
            Canvas { context, size in
                for particle in particles {
                    var innerContext = context
                    innerContext.translateBy(x: particle.x, y: particle.y)
                    innerContext.rotate(by: .degrees(particle.rotation))
                    innerContext.opacity = particle.opacity
                    
                    let rect = CGRect(x: -particle.size/2, y: -particle.size/2, width: particle.size, height: particle.size)
                    innerContext.fill(Path(rect), with: .color(particle.color))
                }
            }
        }
        .onAppear {
            createParticles()
        }
    }
    
    private func createParticles() {
        let colors: [Color] = [.red, .blue, .green, .yellow, .orange, .pink, .purple]
        for _ in 0..<50 {
            let p = Particle(
                x: CGFloat.random(in: 0...300),
                y: CGFloat.random(in: -20...0),
                color: colors.randomElement()!,
                size: CGFloat.random(in: 4...8),
                opacity: 1.0,
                rotation: Double.random(in: 0...360)
            )
            particles.append(p)
        }
        
        for i in particles.indices {
            withAnimation(.easeOut(duration: 2.0)) {
                particles[i].y += CGFloat.random(in: 200...400)
                particles[i].x += CGFloat.random(in: -100...100)
                particles[i].opacity = 0
                particles[i].rotation += Double.random(in: 180...720)
            }
        }
    }
}


// MARK: - Shared Onboarding Components

struct OnboardingHeader: View {
    let title: String
    var subtitle: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(.system(size: 30, weight: .bold, design: .rounded))
                .foregroundStyle(Color.onboardingText)
                .lineSpacing(2)

            if let subtitle {
                Text(subtitle)
                    .font(.system(.body, design: .rounded))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .lineSpacing(4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 24)
    }
}

struct OnboardingBackButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: {
            Haptics.selection()
            action()
        }) {
            HStack(spacing: 6) {
                Image(systemName: "chevron.left")
                    .font(.system(size: 14, weight: .bold))
                Text("Back")
                    .font(.system(.subheadline, design: .rounded).weight(.bold))
            }
            .foregroundStyle(Color.onboardingAccent)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(Color.onboardingAccent.opacity(0.1))
            .clipShape(Capsule())
        }
        .padding(.horizontal, 24)
        .padding(.top, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityLabel("Go back")
    }
}

struct OnboardingPrimaryButton: View {
    let title: String
    var isEnabled: Bool = true
    let action: () -> Void

    var body: some View {
        Button(action: {
            Haptics.impact(.medium)
            action()
        }) {
            Text(title)
                .font(.system(.headline, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 60)
                .background(
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                        .fill(isEnabled ? Color.onboardingAccent.gradient : Color.gray.opacity(0.3).gradient)
                )
                .shadow(color: isEnabled ? Color.onboardingAccent.opacity(0.3) : .clear, radius: 10, y: 5)
        }
        .buttonStyle(OnboardingButtonStyle())
        .disabled(!isEnabled)
        .padding(.horizontal, 24)
    }
}

struct OnboardingSecondaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: {
            Haptics.selection()
            action()
        }) {
            Text(title)
                .font(.system(.subheadline, design: .rounded).weight(.bold))
                .foregroundStyle(Color.onboardingAccent)
        }
        .padding(.top, 8)
    }
}

struct OnboardingButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1.0)
            .animation(.spring(response: 0.3, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

// MARK: - Preview

#Preview {
    OnboardingContainerView()
}
