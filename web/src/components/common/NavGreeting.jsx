// Top-bar greeting shared by the doctor and admin dashboards:
// "Welcome back, Dr. Sara Ahmed 👋" with today's date underneath.
export default function NavGreeting({ name, date = new Date() }) {
    const today = date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return (
        <div className="min-w-0">
            <p className="text-xl font-semibold text-slate-800 truncate">
                Welcome back, <span className="text-blue-700">{name}</span> 👋
            </p>
            <p className="text-sm text-slate-500 mt-0.5">{today}</p>
        </div>
    );
}
