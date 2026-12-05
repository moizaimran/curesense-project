// Top-bar greeting shared by the doctor and admin dashboards:
// "Welcome back, Dr. Sara Ahmed" with today's date underneath. On phones the
// name may wrap and the date is shortened so neither gets squeezed.
export default function NavGreeting({ name, date = new Date() }) {
    const today = date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const short = date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    return (
        <div className="min-w-0 cs-greeting">
            <p className="text-lg sm:text-xl font-semibold text-slate-800 sm:truncate leading-snug">
                Welcome back, <span className="text-blue-700">{name}</span>
            </p>
            <p className="text-sm text-slate-500 mt-0.5">
                <span className="hidden sm:inline">{today}</span>
                <span className="sm:hidden" aria-hidden="true">{short}</span>
            </p>
        </div>
    );
}
