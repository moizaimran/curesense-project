// One heading style for every dashboard page: title, short description,
// optional actions on the right.
export default function PageHeader({ title, subtitle, actions, children }) {
    return (
        <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
                <h1 className="text-2xl font-bold text-slate-800 tracking-tight">{title}</h1>
                {subtitle && <p className="text-slate-500 mt-1">{subtitle}</p>}
                {children}
            </div>
            {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
        </header>
    );
}
