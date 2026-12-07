// Full-screen spinner shown while a lazily loaded page downloads (routes/AppRouter.jsx).
export default function PageLoading() {
    return (
        <div className="min-h-screen flex items-center justify-center" role="status" aria-label="Loading">
            <div className="h-8 w-8 rounded-full border-4 border-slate-200 border-t-blue-600 animate-spin" />
        </div>
    );
}
