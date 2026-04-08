import SwiftUI

struct SkeletonView: View {
    @State private var opacity: Double = 0.3

    var body: some View {
        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
            .fill(Color(.systemGray4))
            .opacity(opacity)
            .onAppear {
                withAnimation(.easeInOut(duration: 1.0).repeatForever(autoreverses: true)) {
                    opacity = 0.7
                }
            }
    }
}

extension View {
    func skeleton(show: Bool) -> some View {
        self.overlay {
            if show {
                SkeletonView()
            }
        }
    }
}

struct DashboardSkeleton: View {
    var body: some View {
        VStack(spacing: 16) {
            // Card skeletons
            ForEach(0..<3) { _ in
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        SkeletonView().frame(width: 24, height: 24)
                        SkeletonView().frame(width: 100, height: 20)
                        Spacer()
                    }
                    SkeletonView().frame(height: 100)
                }
                .padding(16)
                .background(Color(.secondarySystemGroupedBackground))
                .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
            }
        }
        .padding(.horizontal)
    }
}
