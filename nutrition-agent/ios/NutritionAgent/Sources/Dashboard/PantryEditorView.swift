import SwiftUI

struct PantryEditorView: View {
    @Environment(APIClient.self) private var apiClient
    @State private var items: [PantryItemResponse] = []
    @State private var isLoading = true
    @State private var loadError: String?

    // Add item
    @State private var showAddSheet = false
    @State private var newItemName = ""
    @State private var newItemQty = "1"
    @State private var newItemUnit = "count"
    @State private var newItemCategory = "Staple"

    // Scan
    @State private var showScanSheet = false
    @State private var scanText = ""
    @State private var isScanning = false
    @State private var scanResult: PantryScanResponse?

    private let categories = ["Staple", "Produce", "Dairy", "Protein", "Frozen", "Snack", "Beverage", "Condiment", "Other"]
    private let units = ["count", "lbs", "oz", "g", "kg", "ml", "L", "cups", "bottles", "bags", "cans", "boxes"]

    var body: some View {
        List {
            if isLoading {
                Section {
                    HStack {
                        Spacer()
                        ProgressView("Loading pantry...")
                        Spacer()
                    }
                    .padding(.vertical, 20)
                }
            } else if let error = loadError {
                Section {
                    VStack(spacing: 12) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.title2)
                            .foregroundStyle(.red)
                        Text(error)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                        Button("Retry") {
                            Task { await loadPantry() }
                        }
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(Color.onboardingAccent)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 20)
                }
            } else if items.isEmpty {
                Section {
                    EmptyStateView(
                        icon: "refrigerator",
                        title: "Pantry is empty",
                        message: "Add items manually or use the scan feature to bulk-add from a description.",
                        actionLabel: "Add Item",
                        action: { showAddSheet = true }
                    )
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            } else {
                // Group by category
                let grouped = Dictionary(grouping: items, by: \.category)
                let sortedCategories = grouped.keys.sorted()

                ForEach(sortedCategories, id: \.self) { category in
                    Section(header: Text(category)) {
                        ForEach(grouped[category] ?? []) { item in
                            pantryItemRow(item)
                        }
                        .onDelete { indexSet in
                            deletePantryItems(category: category, at: indexSet, grouped: grouped)
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Pantry")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Menu {
                    Button {
                        showAddSheet = true
                    } label: {
                        Label("Add Item", systemImage: "plus")
                    }

                    Button {
                        showScanSheet = true
                    } label: {
                        Label("Scan with AI", systemImage: "text.viewfinder")
                    }
                } label: {
                    Image(systemName: "plus.circle.fill")
                        .font(.title3)
                        .foregroundStyle(Color.onboardingAccent)
                }
            }
        }
        .refreshable {
            await loadPantry()
        }
        .sheet(isPresented: $showAddSheet) {
            addItemSheet
        }
        .sheet(isPresented: $showScanSheet) {
            scanSheet
        }
        .task {
            await loadPantry()
        }
    }

    // MARK: - Item Row

    private func pantryItemRow(_ item: PantryItemResponse) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.item)
                    .font(.subheadline)
                    .fontWeight(.medium)
                HStack(spacing: 6) {
                    Text("\(item.qty, specifier: "%.0f") \(item.unit)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if item.opened {
                        Text("Opened")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(.orange)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.orange.opacity(0.12))
                            .clipShape(Capsule())
                    }
                }
            }
            Spacer()
            if let expiry = item.expiry, !expiry.isEmpty {
                Text("Exp: \(expiry)")
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            }
        }
        .padding(.vertical, 2)
    }

    // MARK: - Delete

    private func deletePantryItems(category: String, at offsets: IndexSet, grouped: [String: [PantryItemResponse]]) {
        guard let categoryItems = grouped[category] else { return }
        for index in offsets {
            let item = categoryItems[index]
            Task {
                do {
                    try await apiClient.deletePantryItem(item.id)
                    await MainActor.run {
                        items.removeAll { $0.id == item.id }
                    }
                } catch {
                    // Silently fail for now; item remains in list
                }
            }
        }
    }

    // MARK: - Load

    private func loadPantry() async {
        isLoading = true
        loadError = nil
        do {
            let fetched = try await apiClient.getPantry()
            await MainActor.run {
                items = fetched
                isLoading = false
            }
        } catch {
            await MainActor.run {
                // Fall back to mock data if API fails
                let mockItems = MockDataService.shared.userProfile.pantryItems
                if !mockItems.isEmpty {
                    items = mockItems.enumerated().map { index, p in
                        PantryItemResponse(
                            id: "mock-\(index)",
                            item: p.name,
                            qty: 1,
                            unit: "count",
                            category: p.category,
                            expiry: nil,
                            opened: false,
                            createdAt: nil,
                            updatedAt: nil
                        )
                    }
                    isLoading = false
                } else {
                    loadError = error.localizedDescription
                    isLoading = false
                }
            }
        }
    }

    // MARK: - Add Item Sheet

    private var addItemSheet: some View {
        NavigationStack {
            Form {
                Section("Item Details") {
                    TextField("Name", text: $newItemName)
                    HStack {
                        TextField("Quantity", text: $newItemQty)
                            .keyboardType(.decimalPad)
                            .frame(width: 80)
                        Picker("Unit", selection: $newItemUnit) {
                            ForEach(units, id: \.self) { unit in
                                Text(unit).tag(unit)
                            }
                        }
                    }
                    Picker("Category", selection: $newItemCategory) {
                        ForEach(categories, id: \.self) { cat in
                            Text(cat).tag(cat)
                        }
                    }
                }
            }
            .navigationTitle("Add Pantry Item")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cancel") {
                        showAddSheet = false
                        resetAddForm()
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Add") {
                        Task { await addItem() }
                    }
                    .fontWeight(.bold)
                    .disabled(newItemName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    private func addItem() async {
        let trimmed = newItemName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        let qty = Double(newItemQty) ?? 1.0
        let item = PantryAddItem(
            item: trimmed,
            qty: qty,
            unit: newItemUnit,
            category: newItemCategory,
            expiry: nil,
            opened: false
        )

        do {
            try await apiClient.addPantryItems([item])
            // Reload list
            await loadPantry()
        } catch {
            // If API call fails, add locally for demo purposes
            let localItem = PantryItemResponse(
                id: UUID().uuidString,
                item: trimmed,
                qty: qty,
                unit: newItemUnit,
                category: newItemCategory,
                expiry: nil,
                opened: false,
                createdAt: nil,
                updatedAt: nil
            )
            await MainActor.run {
                items.append(localItem)
            }
        }

        await MainActor.run {
            showAddSheet = false
            resetAddForm()
        }
    }

    private func resetAddForm() {
        newItemName = ""
        newItemQty = "1"
        newItemUnit = "count"
        newItemCategory = "Staple"
    }

    // MARK: - Scan Sheet

    private var scanSheet: some View {
        NavigationStack {
            VStack(spacing: 20) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Describe your pantry")
                        .font(.system(.headline, design: .rounded))

                    Text("Type or paste a natural language description of what's in your pantry. Our AI will parse it into individual items.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)

                    TextEditor(text: $scanText)
                        .frame(minHeight: 150)
                        .padding(12)
                        .background(Color(.secondarySystemGroupedBackground))
                        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))
                        .overlay(
                            RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall)
                                .stroke(Color(.separator), lineWidth: 0.5)
                        )

                    Text("e.g., \"2 bottles olive oil, 5 lbs rice, a bag of frozen broccoli, canned tomatoes x4\"")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }
                .padding(.horizontal)

                if let result = scanResult {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(.green)
                            Text("Added \(result.addedCount) items")
                                .font(.subheadline.weight(.bold))
                        }
                        ForEach(result.items, id: \.id) { item in
                            Text("  \(item.item)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.horizontal)
                }

                Button {
                    Haptics.impact(.medium)
                    Task { await performScan() }
                } label: {
                    HStack(spacing: 8) {
                        if isScanning {
                            ProgressView().tint(.white)
                        }
                        Text("Scan with AI")
                            .font(.system(.subheadline, design: .rounded))
                            .fontWeight(.bold)
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .background(
                        Capsule()
                            .fill(scanText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                  ? Color.gray.gradient
                                  : Color.onboardingAccent.gradient)
                    )
                }
                .disabled(scanText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isScanning)
                .padding(.horizontal)

                Spacer()
            }
            .padding(.top, 16)
            .navigationTitle("Scan Pantry")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cancel") {
                        showScanSheet = false
                        scanText = ""
                        scanResult = nil
                    }
                }
                if scanResult != nil {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button("Done") {
                            showScanSheet = false
                            scanText = ""
                            scanResult = nil
                            Task { await loadPantry() }
                        }
                        .fontWeight(.bold)
                    }
                }
            }
        }
    }

    private func performScan() async {
        let trimmed = scanText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        isScanning = true
        defer { isScanning = false }

        do {
            let response = try await apiClient.scanPantry(trimmed)
            await MainActor.run {
                scanResult = response
            }
            Haptics.success()
            // Reload pantry to show new items
            await loadPantry()
        } catch {
            // Show the scan result as empty if failed
            await MainActor.run {
                scanResult = PantryScanResponse(
                    status: "error",
                    parsedCount: 0,
                    addedCount: 0,
                    items: [],
                    rawParse: nil
                )
            }
        }
    }
}

#Preview {
    NavigationStack {
        PantryEditorView()
            .environment(APIClient())
    }
}
