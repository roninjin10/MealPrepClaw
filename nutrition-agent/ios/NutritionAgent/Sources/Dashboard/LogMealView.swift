import SwiftUI
import PhotosUI

// MARK: - LogMealView

struct LogMealView: View {
    @Environment(APIClient.self) private var apiClient
    @Environment(\.dismiss) private var dismiss

    @State private var selectedTab: InputMode = .photo
    @State private var descriptionText = ""
    @State private var isLoading = false
    @State private var result: MealLogResponse?
    @State private var errorMessage: String?

    // Photo capture
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var capturedImageData: Data?
    @State private var showCamera = false

    // Clarification
    @State private var clarificationAnswer = ""
    @State private var isClarifying = false

    enum InputMode: String, CaseIterable {
        case photo = "Take Photo"
        case text = "Describe It"
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                // Tab picker
                Picker("Input Mode", selection: $selectedTab) {
                    ForEach(InputMode.allCases, id: \.self) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.top, 12)

                ScrollView {
                    VStack(spacing: 20) {
                        if let result {
                            resultView(result)
                                .transition(.move(edge: .bottom).combined(with: .opacity))
                        } else if isLoading {
                            loadingView
                                .transition(.opacity)
                        } else {
                            switch selectedTab {
                            case .photo:
                                photoInputView
                                    .transition(.move(edge: .leading).combined(with: .opacity))
                            case .text:
                                textInputView
                                    .transition(.move(edge: .trailing).combined(with: .opacity))
                            }
                        }
                    }
                    .padding()
                    .animation(.spring(response: 0.4, dampingFraction: 0.85), value: selectedTab)
                    .animation(.spring(response: 0.4, dampingFraction: 0.85), value: result != nil)
                    .animation(.spring(response: 0.4, dampingFraction: 0.85), value: isLoading)
                }
            }
            .navigationTitle("Log a Meal")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cancel") { dismiss() }
                }
                if result != nil {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button("Done") { dismiss() }
                            .fontWeight(.bold)
                    }
                }
            }
            .alert("Error", isPresented: .constant(errorMessage != nil)) {
                Button("OK") { errorMessage = nil }
            } message: {
                Text(errorMessage ?? "")
            }
            .fullScreenCover(isPresented: $showCamera) {
                CameraCaptureView(imageData: $capturedImageData)
            }
            .onChange(of: capturedImageData) { _, newData in
                if let data = newData {
                    Task { await submitPhoto(data) }
                }
            }
            .onChange(of: selectedPhoto) { _, newItem in
                Task {
                    if let newItem,
                       let data = try? await newItem.loadTransferable(type: Data.self) {
                        capturedImageData = data
                    }
                }
            }
        }
    }

    // MARK: - Photo Input

    private var photoInputView: some View {
        VStack(spacing: 20) {
            // Camera button
            Button {
                Haptics.impact(.medium)
                showCamera = true
            } label: {
                VStack(spacing: 16) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 48))
                        .foregroundStyle(Color.onboardingAccent)

                    Text("Take a Photo")
                        .font(.system(.headline, design: .rounded))
                        .foregroundStyle(.primary)

                    Text("Snap a picture of your meal for instant calorie estimation")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 40)
                .background(Color(.secondarySystemGroupedBackground))
                .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
                .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
            }
            .buttonStyle(.plain)

            // Or pick from library
            PhotosPicker(selection: $selectedPhoto, matching: .images) {
                HStack(spacing: 8) {
                    Image(systemName: "photo.on.rectangle")
                        .font(.system(size: 16, weight: .semibold))
                    Text("Choose from Library")
                        .font(.system(.subheadline, design: .rounded))
                        .fontWeight(.semibold)
                }
                .foregroundStyle(Color.onboardingAccent)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 14)
                .background(Color.onboardingAccentLight)
                .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))
            }
        }
    }

    // MARK: - Text Input

    private var textInputView: some View {
        VStack(spacing: 20) {
            VStack(alignment: .leading, spacing: 10) {
                Text("What did you eat?")
                    .font(.system(.headline, design: .rounded))

                Text("Describe your meal with as much detail as possible")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)

                TextEditor(text: $descriptionText)
                    .frame(minHeight: 120)
                    .padding(12)
                    .background(Color(.secondarySystemGroupedBackground))
                    .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))
                    .overlay(
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall)
                            .stroke(Color(.separator), lineWidth: 0.5)
                    )

                Text("e.g., \"Chicken sandwich with fries and a Coke\" or \"2 eggs, toast with butter, and a glass of OJ\"")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            }

            Button {
                Haptics.impact(.medium)
                Task { await submitText() }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 16, weight: .bold))
                    Text("Estimate Calories")
                        .font(.system(.subheadline, design: .rounded))
                        .fontWeight(.bold)
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 16)
                .background(
                    Capsule()
                        .fill(descriptionText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                              ? Color.gray.gradient
                              : Color.onboardingAccent.gradient)
                )
            }
            .disabled(descriptionText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }

    // MARK: - Loading View

    private var loadingView: some View {
        VStack(spacing: 20) {
            ProgressView()
                .scaleEffect(1.5)
                .padding()

            Text("Analyzing your meal...")
                .font(.system(.headline, design: .rounded))

            Text("Identifying food items and estimating nutrition")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 60)
    }

    // MARK: - Result View

    @ViewBuilder
    private func resultView(_ response: MealLogResponse) -> some View {
        VStack(spacing: 16) {
            // Status header
            HStack {
                Image(systemName: response.estimate.isFood ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .foregroundStyle(response.estimate.isFood ? .green : .red)
                    .font(.title2)

                Text(response.estimate.isFood ? "Meal Logged" : "No Food Detected")
                    .font(.system(.title3, design: .rounded))
                    .fontWeight(.bold)

                Spacer()

                confidenceBadge(response.estimate.overallConfidence)
            }
            .padding()
            .background(Color(.secondarySystemGroupedBackground))
            .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))

            if response.estimate.isFood {
                // Totals card
                totalsCard(response.estimate)

                // Food items
                foodItemsCard(response.estimate.items)

                // Source badge
                if let source = LogMealSource(rawValue: response.estimate.source) {
                    sourceBadgeRow(source, restaurantName: response.estimate.restaurantName)
                }

                // Pantry deduction info
                if let deduction = response.pantryDeduction, deduction.deducted {
                    pantryDeductionCard(deduction)
                }

                // Clarification
                if response.estimate.clarificationNeeded, let question = response.estimate.clarificationQuestion {
                    clarificationCard(question, mealLogId: response.mealLogId)
                }
            }
        }
    }

    // MARK: - Totals Card

    private func totalsCard(_ estimate: CalorieEstimate) -> some View {
        VStack(spacing: 14) {
            HStack {
                Image(systemName: "flame.fill")
                    .font(.title3)
                    .foregroundStyle(.orange)
                    .frame(width: 32, height: 32)
                    .background(.orange.opacity(0.12))
                    .clipShape(Circle())

                Text("Nutrition Summary")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            HStack(spacing: 0) {
                macroColumn(value: "\(estimate.totalCalories)", label: "kcal", color: .orange)
                Divider().frame(height: 40)
                macroColumn(value: String(format: "%.1f", estimate.totalProteinG), label: "protein", color: .blue)
                Divider().frame(height: 40)
                macroColumn(value: String(format: "%.1f", estimate.totalCarbsG), label: "carbs", color: .green)
                Divider().frame(height: 40)
                macroColumn(value: String(format: "%.1f", estimate.totalFatG), label: "fat", color: .yellow)
            }
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
    }

    private func macroColumn(value: String, label: String, color: Color) -> some View {
        VStack(spacing: 4) {
            Text(value)
                .font(.system(.title3, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(color)
            Text(label)
                .font(.caption2)
                .fontWeight(.medium)
                .foregroundStyle(.secondary)
                .textCase(.uppercase)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: - Food Items Card

    private func foodItemsCard(_ items: [FoodItemEstimate]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "fork.knife")
                    .font(.title3)
                    .foregroundStyle(.green)
                    .frame(width: 32, height: 32)
                    .background(.green.opacity(0.12))
                    .clipShape(Circle())

                Text("Items Identified")
                    .font(.system(.headline, design: .rounded))
                Spacer()
                Text("\(items.count) items")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.tertiary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color(.systemGray6))
                    .clipShape(Capsule())
            }

            ForEach(items) { item in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.name)
                            .font(.subheadline)
                            .fontWeight(.medium)
                        Text(item.portionDescription)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 2) {
                        Text("\(item.calories) cal")
                            .font(.subheadline)
                            .fontWeight(.semibold)
                            .foregroundStyle(.orange)
                        confidenceDots(item.confidence)
                    }
                }
                .padding(.vertical, 4)

                if item.id != items.last?.id {
                    Divider()
                }
            }
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
    }

    // MARK: - Source Badge Row

    private func sourceBadgeRow(_ source: LogMealSource, restaurantName: String?) -> some View {
        HStack(spacing: 8) {
            Image(systemName: source.icon)
                .foregroundStyle(source.color)
            Text(source.displayName)
                .font(.subheadline)
                .fontWeight(.medium)
            if let name = restaurantName {
                Text("(\(name))")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))
    }

    // MARK: - Pantry Deduction Card

    private func pantryDeductionCard(_ deduction: PantryDeductionInfo) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Image(systemName: "basket.fill")
                    .font(.title3)
                    .foregroundStyle(.brown)
                    .frame(width: 32, height: 32)
                    .background(.brown.opacity(0.12))
                    .clipShape(Circle())

                Text("Deducted from Pantry")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            ForEach(deduction.itemsDeducted, id: \.name) { item in
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.caption)
                        .foregroundStyle(.green)
                    Text("\(item.name) (\(item.qty)\(item.unit))")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
    }

    // MARK: - Clarification Card

    private func clarificationCard(_ question: String, mealLogId: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "questionmark.circle.fill")
                    .font(.title3)
                    .foregroundStyle(.yellow)
                    .frame(width: 32, height: 32)
                    .background(.yellow.opacity(0.12))
                    .clipShape(Circle())

                Text("Quick Question")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            Text(question)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)

            TextField("Your answer...", text: $clarificationAnswer)
                .textFieldStyle(.roundedBorder)

            Button {
                Haptics.impact(.medium)
                Task { await submitClarification(mealLogId: mealLogId) }
            } label: {
                HStack(spacing: 6) {
                    if isClarifying {
                        ProgressView()
                            .tint(.white)
                    }
                    Text("Update Estimate")
                        .font(.subheadline)
                        .fontWeight(.bold)
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .background(
                    Capsule()
                        .fill(clarificationAnswer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                              ? Color.gray
                              : Color.onboardingAccent)
                )
            }
            .disabled(clarificationAnswer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isClarifying)
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
    }

    // MARK: - Small Components

    private func confidenceBadge(_ confidence: Double) -> some View {
        let percent = Int(confidence * 100)
        let color: Color = confidence >= 0.8 ? .green : confidence >= 0.6 ? .yellow : .red
        return Text("\(percent)%")
            .font(.caption.weight(.bold))
            .foregroundStyle(color)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(color.opacity(0.12))
            .clipShape(Capsule())
    }

    private func confidenceDots(_ confidence: Double) -> some View {
        HStack(spacing: 2) {
            ForEach(0..<5) { i in
                Circle()
                    .fill(Double(i) / 5.0 < confidence ? Color.green : Color(.systemGray4))
                    .frame(width: 4, height: 4)
            }
        }
    }

    // MARK: - Actions

    private func submitPhoto(_ data: Data) async {
        isLoading = true
        errorMessage = nil

        do {
            let response = try await apiClient.logMealPhoto(data, personId: apiClient.userId ?? "me")
            withAnimation(.spring(response: 0.5, dampingFraction: 0.85)) {
                self.result = response
                self.isLoading = false
            }
            Haptics.success()
        } catch {
            withAnimation {
                self.isLoading = false
            }
            errorMessage = error.localizedDescription
        }
    }

    private func submitText() async {
        let trimmed = descriptionText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        isLoading = true
        errorMessage = nil

        do {
            let response = try await apiClient.logMealDescription(trimmed, personId: apiClient.userId ?? "me")
            withAnimation(.spring(response: 0.5, dampingFraction: 0.85)) {
                self.result = response
                self.isLoading = false
            }
            Haptics.success()
        } catch {
            withAnimation {
                self.isLoading = false
            }
            errorMessage = error.localizedDescription
        }
    }

    private func submitClarification(mealLogId: String) async {
        let trimmed = clarificationAnswer.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        isClarifying = true

        do {
            let response = try await apiClient.clarifyMeal(id: mealLogId, answer: trimmed)
            withAnimation(.spring(response: 0.5, dampingFraction: 0.85)) {
                self.result = response
                self.isClarifying = false
                self.clarificationAnswer = ""
            }
            Haptics.success()
        } catch {
            isClarifying = false
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - Meal Source Helper

private enum LogMealSource: String {
    case homeInventory = "home_inventory"
    case restaurant
    case takeout
    case event
    case other

    var displayName: String {
        switch self {
        case .homeInventory: "Home Cooked"
        case .restaurant: "Restaurant"
        case .takeout: "Takeout"
        case .event: "Event"
        case .other: "Other"
        }
    }

    var icon: String {
        switch self {
        case .homeInventory: "house.fill"
        case .restaurant: "fork.knife.circle.fill"
        case .takeout: "bag.fill"
        case .event: "party.popper.fill"
        case .other: "questionmark.circle.fill"
        }
    }

    var color: Color {
        switch self {
        case .homeInventory: .green
        case .restaurant: .orange
        case .takeout: .blue
        case .event: .purple
        case .other: .gray
        }
    }
}

// MARK: - Camera Capture View

struct CameraCaptureView: UIViewControllerRepresentable {
    @Binding var imageData: Data?
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraCaptureView

        init(_ parent: CameraCaptureView) {
            self.parent = parent
        }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage {
                parent.imageData = image.jpegData(compressionQuality: 0.85)
            }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }
    }
}

// MARK: - Preview

#Preview {
    LogMealView()
        .environment(APIClient())
}
