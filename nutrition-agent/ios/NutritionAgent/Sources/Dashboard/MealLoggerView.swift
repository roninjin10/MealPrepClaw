import SwiftUI

struct MealLoggerView: View {
    @Binding var isPresented: Bool
    @State private var image: UIImage? = nil
    @State private var isScanning = false
    @State private var scanProgress: CGFloat = 0
    @State private var showResults = false
    @State private var estimatedCalories: Int = 0
    @State private var detectedFood: String = ""

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let image = image {
                VStack(spacing: 20) {
                    ZStack(alignment: .top) {
                        Image(uiImage: image)
                            .resizable()
                            .aspectRatio(contentMode: .fill)
                            .frame(width: 300, height: 400)
                            .clipShape(RoundedRectangle(cornerRadius: 24))
                            .overlay(
                                RoundedRectangle(cornerRadius: 24)
                                    .stroke(.white.opacity(0.2), lineWidth: 1)
                            )
                        
                        if isScanning {
                            // Scanning line
                            Rectangle()
                                .fill(
                                    LinearGradient(
                                        colors: [.clear, Color.onboardingAccent, .clear],
                                        startPoint: .top,
                                        endPoint: .bottom
                                    )
                                )
                                .frame(height: 40)
                                .offset(y: scanProgress * 400 - 20)
                                .opacity(0.8)
                        }
                    }
                    .frame(width: 300, height: 400)
                    .rotation3DEffect(
                        .degrees(showResults ? 360 : 0),
                        axis: (x: 0, y: 1, z: 0)
                    )
                    .animation(.spring(response: 0.8, dampingFraction: 0.7), value: showResults)

                    if showResults {
                        resultsCard
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    } else if isScanning {
                        Text("AI is analyzing your meal...")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .transition(.opacity)
                    }
                }
            } else {
                // Placeholder for camera
                VStack(spacing: 30) {
                    Text("Align your meal within the frame")
                        .font(.headline)
                        .foregroundStyle(.white)

                    RoundedRectangle(cornerRadius: 24)
                        .strokeBorder(style: StrokeStyle(lineWidth: 2, dash: [10]))
                        .foregroundStyle(.white.opacity(0.3))
                        .frame(width: 300, height: 400)
                        .overlay {
                            Image(systemName: "camera.viewfinder")
                                .font(.system(size: 60))
                                .foregroundStyle(.white.opacity(0.2))
                        }

                    Button {
                        takePhoto()
                    } label: {
                        Circle()
                            .stroke(.white, lineWidth: 4)
                            .frame(width: 80, height: 80)
                            .overlay {
                                Circle()
                                    .fill(.white)
                                    .frame(width: 66, height: 66)
                            }
                    }
                }
            }
        }
        .overlay(alignment: .topTrailing) {
            Button {
                isPresented = false
            } label: {
                Image(systemName: "xmark.circle.fill")
                    .font(.largeTitle)
                    .foregroundStyle(.white.opacity(0.5))
                    .padding()
            }
        }
    }

    private var resultsCard: some View {
        VStack(spacing: 16) {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(detectedFood)
                        .font(.title3.weight(.bold))
                    Text("Estimated Nutrition")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                ZStack {
                    Circle()
                        .fill(Color.onboardingAccent.gradient)
                        .frame(width: 60, height: 60)
                    Text("\(estimatedCalories)")
                        .font(.headline)
                        .foregroundStyle(.white)
                }
            }

            Divider()

            HStack(spacing: 20) {
                nutrientBadge(label: "Protein", value: "24g", color: .orange)
                nutrientBadge(label: "Carbs", value: "42g", color: .blue)
                nutrientBadge(label: "Fat", value: "12g", color: .yellow)
            }

            Button {
                Haptics.success()
                isPresented = false
            } label: {
                Text("Log this meal")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding()
                    .background(Color.onboardingAccent.gradient)
                    .clipShape(RoundedRectangle(cornerRadius: 16))
            }
        }
        .padding(24)
        .background(Color(.systemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 28))
        .padding(.horizontal, 24)
        .shadow(color: .black.opacity(0.3), radius: 20, y: 10)
    }

    private func nutrientBadge(label: String, value: String, color: Color) -> some View {
        VStack(spacing: 4) {
            Text(value)
                .font(.subheadline.weight(.bold))
            Text(label)
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(.secondary)
                .textCase(.uppercase)
        }
        .frame(maxWidth: .infinity)
    }

    private func takePhoto() {
        Haptics.impact(.heavy)
        // Mock photo
        image = UIImage(systemName: "fork.knife") // In a real app, this would be from camera
        
        withAnimation {
            isScanning = true
        }

        withAnimation(.linear(duration: 2.0).repeatCount(2, autoreverses: false)) {
            scanProgress = 1.0
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 4.0) {
            isScanning = false
            detectedFood = "Quinoa Harvest Bowl"
            estimatedCalories = 450
            withAnimation(.spring()) {
                showResults = true
            }
            Haptics.success()
        }
    }
}

#Preview {
    MealLoggerView(isPresented: .constant(true))
}
