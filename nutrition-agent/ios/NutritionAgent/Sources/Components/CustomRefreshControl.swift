import SwiftUI

struct CustomRefreshControl: View {
    let progress: Double
    let isRefreshing: Bool

    var body: some View {
        ZStack {
            if isRefreshing {
                HStack(spacing: 8) {
                    Text("🥗")
                        .font(.title2)
                        .rotationEffect(.degrees(isRefreshing ? 360 : 0))
                        .animation(.linear(duration: 1.0).repeatForever(autoreverses: false), value: isRefreshing)
                    
                    Text("Refreshing...")
                        .font(.system(.caption, design: .rounded).weight(.bold))
                        .foregroundStyle(.secondary)
                }
            } else {
                VStack(spacing: 4) {
                    Text("🍏")
                        .font(.title2)
                        .scaleEffect(0.5 + progress * 0.5)
                        .opacity(progress)
                        .rotationEffect(.degrees(progress * 180))
                    
                    if progress > 0.8 {
                        Text("Release to refresh")
                            .font(.system(.caption2, design: .rounded).weight(.bold))
                            .foregroundStyle(.secondary)
                            .transition(.opacity)
                    }
                }
            }
        }
        .frame(height: 60)
        .frame(maxWidth: .infinity)
    }
}

// A helper to use it in ScrollView
struct RefreshableScrollView<Content: View>: View {
    let onRefresh: () async -> Void
    let content: Content

    @State private var offset: CGFloat = 0
    @State private var isRefreshing = false
    @State private var progress: Double = 0

    init(onRefresh: @escaping () async -> Void, @ViewBuilder content: () -> Content) {
        self.onRefresh = onRefresh
        self.content = content()
    }

    var body: some View {
        ScrollView {
            ZStack(alignment: .top) {
                // Tracking offset
                GeometryReader { geo in
                    Color.clear.preference(key: ScrollOffsetKey.self, value: geo.frame(in: .named("scroll")).minY)
                }

                VStack(spacing: 0) {
                    CustomRefreshControl(progress: progress, isRefreshing: isRefreshing)
                        .opacity(progress > 0 || isRefreshing ? 1 : 0)
                    
                    content
                }
            }
        }
        .coordinateSpace(name: "scroll")
        .onPreferenceChange(ScrollOffsetKey.self) { value in
            offset = value
            if !isRefreshing {
                progress = max(0, min(1, value / 80.0))
                if value > 80 {
                    triggerRefresh()
                }
            }
        }
    }

    private func triggerRefresh() {
        guard !isRefreshing else { return }
        isRefreshing = true
        Haptics.impact(.medium)
        
        Task {
            await onRefresh()
            withAnimation {
                isRefreshing = false
                progress = 0
            }
        }
    }
}

struct ScrollOffsetKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}
