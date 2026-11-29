// Round avatar: the person's photo, or their initial on a coloured circle.
// "Dr. Sara" → "S" (titles are skipped).
export function initialOf(name, fallback = "?") {
    const clean = String(name || "").replace(/^\s*(dr|mr|mrs|ms)\.?\s+/i, "").trim();
    return (clean.charAt(0) || fallback).toUpperCase();
}

const SIZES = {
    sm: "w-9 h-9 text-sm",
    md: "w-11 h-11 text-base",
    lg: "w-14 h-14 text-xl",
    xl: "w-20 h-20 text-3xl",
};

export default function Avatar({ url, name, size = "md", tone = "bg-blue-600", className = "" }) {
    const box = `${SIZES[size] || size} rounded-full shrink-0 ${className}`;
    if (url) {
        return <img src={url} alt={name ? `Photo of ${name}` : "Profile photo"} className={`${box} object-cover`} />;
    }
    return (
        <div aria-hidden="true" className={`${box} ${tone} text-white font-bold flex items-center justify-center select-none`}>
            {initialOf(name)}
        </div>
    );
}
