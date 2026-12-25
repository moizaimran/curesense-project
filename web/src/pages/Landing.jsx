// Public CureSense landing page (/welcome).
// Front door for the product: explains what CureSense does, shows the real app,
// and sends patients to the patient app and doctors/admins to the portal sign-in.
// Presentation only — no API calls, no auth logic. All screenshots are real
// CureSense screens captured from demo/test accounts.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
    HeartPulse, ArrowRight, MessageSquareText, FileText, CalendarCheck, ScanLine,
    UserRound, Activity, ShieldCheck, Stethoscope, PlayCircle, Menu, X, Users,
    Lock, CheckCircle2, LayoutDashboard,
} from "lucide-react";

// Where patients sign in. In development the Expo web build runs on :8081;
// set VITE_PATIENT_APP_URL for any other environment.
const PATIENT_APP_URL = import.meta.env.VITE_PATIENT_APP_URL || "http://localhost:8081";
// New patients go straight to the patient app sign-up screen.
const PATIENT_SIGNUP_URL = `${PATIENT_APP_URL}/register`;
// Optional walkthrough video. Leave unset until the final video is ready.
const DEMO_VIDEO_URL = import.meta.env.VITE_DEMO_VIDEO_URL || "";

const IMG = (name) => `/images/landing/${name}`;
// Photography: free under the Unsplash License (credited in the footer).
const PHOTO = (name) => `/images/landing/photos/${name}`;

const NAV = [
    { href: "#how", label: "How it works" },
    { href: "#features", label: "Features" },
    { href: "#clinicians", label: "For clinicians" },
    { href: "#video", label: "Walkthrough" },
];

const VALUES = [
    { icon: UserRound, title: "Built around the patient", body: "Describe symptoms in your own words, by voice or text." },
    { icon: FileText, title: "Clear, readable reports", body: "A structured summary your doctor can read in a minute." },
    { icon: Stethoscope, title: "Connected to your doctor", body: "Book the right specialist and message them in the app." },
];

const STEPS = [
    { n: "01", icon: UserRound, title: "Create your patient account", body: "Sign in to the CureSense app with your email or Google account.", img: "app-signin.png", alt: "CureSense patient app sign-in screen" },
    { n: "02", icon: Activity, title: "Talk through your symptoms", body: "Answer a short, guided consultation that follows what you say.", img: "app-consult.png", alt: "CureSense consultation start screen" },
    { n: "03", icon: FileText, title: "Review and share your report", body: "Read your summary, then book a doctor who receives it before the visit.", img: "app-reports.png", alt: "CureSense reports list" },
];

const FEATURES = [
    {
        icon: MessageSquareText, eyebrow: "Guided consultation",
        title: "A conversation, not a form",
        body: "CureSense asks follow-up questions based on your answers, so the important details are captured before your appointment.",
        points: ["Speak or type your answers", "Usually 5–10 questions", "Takes about five minutes"],
        img: "app-consult.png", alt: "Guided consultation screen in the CureSense app",
    },
    {
        icon: ScanLine, eyebrow: "Body map",
        title: "Show exactly where it hurts",
        body: "Tap the areas that bother you on a front and back body map. Your selection is added to the consultation for your doctor.",
        points: ["Front and back views", "Select more than one area", "Labelled body regions"],
        img: "app-bodymap.png", alt: "Body map selection screen in the CureSense app",
    },
    {
        icon: FileText, eyebrow: "Reports",
        title: "Your health history, organised",
        body: "Every consultation becomes a report you can search, filter and open later — with the specialist it points to and any booking you made.",
        points: ["Search and filter past reports", "Recommended specialist", "Download as PDF"],
        img: "app-reports.png", alt: "Reports list in the CureSense app",
    },
];

// ── Small building blocks ────────────────────────────────────────────────────
function Logo({ light = false }) {
    return (
        <span className="inline-flex items-center gap-2.5">
            <span className={`grid place-items-center h-10 w-10 rounded-xl ${light ? "bg-white text-[#2563A6]" : "bg-[#123B63] text-white"}`}>
                <HeartPulse size={22} strokeWidth={2} aria-hidden="true" />
            </span>
            <span className={`text-xl font-bold tracking-tight ${light ? "text-white" : "text-[#123B63]"}`}>CureSense</span>
        </span>
    );
}

function Phone({ src, alt, className = "" }) {
    return (
        <div className={`lp-phone ${className}`}>
            <div className="lp-phone-notch" aria-hidden="true" />
            <img src={src} alt={alt} loading="lazy" className="lp-phone-screen" />
        </div>
    );
}

function PrimaryLink({ href, to, children, className = "" }) {
    const cls = `lp-btn lp-btn-primary ${className}`;
    return to ? <Link to={to} className={cls}>{children}</Link> : <a href={href} className={cls}>{children}</a>;
}
function SecondaryLink({ href, to, children, className = "" }) {
    const cls = `lp-btn lp-btn-secondary ${className}`;
    return to ? <Link to={to} className={cls}>{children}</Link> : <a href={href} className={cls}>{children}</a>;
}

function SectionHead({ eyebrow, title, body, center = true }) {
    return (
        <div className={`${center ? "text-center mx-auto" : ""} max-w-2xl`}>
            <p className="lp-eyebrow">{eyebrow}</p>
            <h2 className="lp-h2">{title}</h2>
            {body && <p className="lp-lead mt-4">{body}</p>}
        </div>
    );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function Landing() {
    const [menuOpen, setMenuOpen] = useState(false);
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
        document.title = "CureSense — Your health journey, made clearer";
        const onScroll = () => setScrolled(window.scrollY > 8);
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    return (
        <div className="lp">
            {/* Header */}
            <header className={`lp-header ${scrolled ? "is-scrolled" : ""}`}>
                <div className="lp-container flex items-center justify-between h-[72px]">
                    <a href="#top" aria-label="CureSense home"><Logo /></a>

                    <nav className="hidden lg:flex items-center gap-8" aria-label="Main">
                        {NAV.map((n) => <a key={n.href} href={n.href} className="lp-navlink">{n.label}</a>)}
                    </nav>

                    <div className="hidden lg:flex items-center gap-3">
                        <SecondaryLink to="/login">Doctor &amp; admin sign in</SecondaryLink>
                        <PrimaryLink href={PATIENT_APP_URL}>Patient login <ArrowRight size={16} aria-hidden="true" /></PrimaryLink>
                    </div>

                    <button
                        type="button"
                        className="lg:hidden lp-iconbtn"
                        aria-label={menuOpen ? "Close menu" : "Open menu"}
                        aria-expanded={menuOpen}
                        onClick={() => setMenuOpen((v) => !v)}
                    >
                        {menuOpen ? <X size={22} /> : <Menu size={22} />}
                    </button>
                </div>

                {menuOpen && (
                    <div className="lg:hidden border-t border-[#E2E8F0] bg-white">
                        <div className="lp-container py-4 flex flex-col gap-1">
                            {NAV.map((n) => (
                                <a key={n.href} href={n.href} className="lp-mobilelink" onClick={() => setMenuOpen(false)}>{n.label}</a>
                            ))}
                            <div className="grid gap-2 pt-3">
                                <PrimaryLink href={PATIENT_APP_URL} className="w-full">Patient login</PrimaryLink>
                                <SecondaryLink to="/login" className="w-full">Doctor &amp; admin sign in</SecondaryLink>
                            </div>
                        </div>
                    </div>
                )}
            </header>

            <main id="top">
                {/* Hero */}
                <section className="lp-hero">
                    <div className="lp-container grid lg:grid-cols-2 gap-14 items-center py-16 lg:py-24">
                        <div>
                            <p className="lp-eyebrow">A clearer way to navigate your health</p>
                            <h1 className="lp-h1">Your health journey, <span className="text-[#2563A6]">made clearer.</span></h1>
                            <p className="lp-lead mt-6 max-w-xl">
                                CureSense helps you describe your symptoms before a visit, turns them into a clear report,
                                and connects you with the right doctor — so your appointment starts with the full picture.
                            </p>
                            <div className="flex flex-wrap gap-3 mt-9">
                                <PrimaryLink href={PATIENT_SIGNUP_URL} className="lp-btn-lg">Get started <ArrowRight size={18} aria-hidden="true" /></PrimaryLink>
                                <SecondaryLink href="#how" className="lp-btn-lg">How it works</SecondaryLink>
                            </div>
                            <ul className="flex flex-wrap gap-x-6 gap-y-2 mt-8 text-sm text-[#64748B]">
                                <li className="inline-flex items-center gap-2"><Lock size={15} className="text-[#2563A6]" aria-hidden="true" /> Reports shared only with your doctor</li>
                                <li className="inline-flex items-center gap-2"><CheckCircle2 size={15} className="text-[#2563A6]" aria-hidden="true" /> Voice or text</li>
                            </ul>
                        </div>

                        <div className="lp-hero-visual" aria-hidden="false">
                            <div className="lp-hero-photo">
                                <img src={PHOTO("patient-phone.jpg")} alt="A patient smiling while using her phone at home" />
                            </div>
                            <Phone src={IMG("app-consult.png")} alt="The CureSense app asking how you feel" className="lp-phone-front" />
                            <div className="lp-float lp-float-a">
                                <span className="lp-float-icon"><FileText size={18} aria-hidden="true" /></span>
                                <span>
                                    <span className="block text-sm font-semibold text-[#172B45]">Report ready</span>
                                    <span className="block text-xs text-[#64748B]">Shared with your doctor</span>
                                </span>
                            </div>
                            <div className="lp-float lp-float-b">
                                <span className="lp-float-icon lp-float-icon-green"><CalendarCheck size={18} aria-hidden="true" /></span>
                                <span>
                                    <span className="block text-sm font-semibold text-[#172B45]">Appointment booked</span>
                                    <span className="block text-xs text-[#64748B]">With the right specialist</span>
                                </span>
                            </div>
                        </div>
                    </div>
                </section>

                {/* Value strip */}
                <section aria-label="Why CureSense" className="border-y border-[#E2E8F0] bg-white">
                    <div className="lp-container grid md:grid-cols-3 gap-6 py-10">
                        {VALUES.map(({ icon: Icon, title, body }) => (
                            <div key={title} className="lp-value flex items-start gap-4">
                                <span className="lp-icontile"><Icon size={22} aria-hidden="true" /></span>
                                <div>
                                    <p className="font-semibold text-[#172B45]">{title}</p>
                                    <p className="text-sm text-[#64748B] mt-1 leading-relaxed">{body}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Connected care */}
                <section className="lp-section" aria-labelledby="connected-title">
                    <div className="lp-container grid lg:grid-cols-2 gap-14 items-center">
                        <div className="lp-photo-frame">
                            <img src={PHOTO("video-consult.jpg")} alt="A doctor reviewing a patient's case on a laptop" loading="lazy" />
                            <div className="lp-photo-chip">
                                <span className="lp-float-icon"><FileText size={18} aria-hidden="true" /></span>
                                <span>
                                    <span className="block text-sm font-semibold text-[#172B45]">Report read before your visit</span>
                                    <span className="block text-xs text-[#64748B]">Symptoms, history and body areas in one summary</span>
                                </span>
                            </div>
                        </div>
                        <div>
                            <p className="lp-eyebrow">Connected care</p>
                            <h2 id="connected-title" className="lp-h2">Your doctor sees the full picture — before you arrive</h2>
                            <p className="lp-lead mt-4">
                                Instead of starting from scratch, your doctor opens the CureSense report you created and
                                can ask follow-up questions in the app. Less repeating yourself, more time for what matters.
                            </p>
                            <ul className="mt-6 space-y-3">
                                {[
                                    [FileText, "Your report is shared with the doctor you book"],
                                    [MessageSquareText, "Message your doctor and share test results"],
                                    [CalendarCheck, "Book the specialist your report points to"],
                                ].map(([Icon, label]) => (
                                    <li key={label} className="flex items-center gap-3 text-[15px] text-[#172B45]">
                                        <span className="lp-icontile lp-icontile-xs"><Icon size={16} aria-hidden="true" /></span> {label}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </section>

                {/* How it works */}
                <section id="how" className="lp-section lp-how">
                    <div className="lp-container">
                        <SectionHead
                            eyebrow="How it works"
                            title="From “I don’t feel well” to the right doctor"
                            body="Three simple steps in the CureSense patient app."
                        />
                        <ol className="lp-timeline grid md:grid-cols-3 gap-8 mt-16">
                            {STEPS.map(({ n, icon: Icon, title, body, img, alt }) => (
                                <li key={n} className="lp-tl-step">
                                    <div className="lp-tl-node" aria-hidden="true"><span>{n}</span></div>
                                    <div className="lp-card lp-tl-card">
                                        <div className="lp-tl-visual">
                                            <div className="lp-tl-phone">
                                                <img src={IMG(img)} alt={alt} loading="lazy" />
                                            </div>
                                        </div>
                                        <div className="lp-tl-body">
                                            <div className="flex items-center gap-3">
                                                <span className="lp-icontile lp-icontile-sm"><Icon size={20} aria-hidden="true" /></span>
                                                <span className="lp-tl-kicker">Step {Number(n)}</span>
                                            </div>
                                            <h3 className="lp-h3 mt-4">{title}</h3>
                                            <p className="text-[15px] text-[#64748B] mt-2 leading-relaxed">{body}</p>
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ol>
                        <div className="lp-how-foot">
                            <ul className="flex flex-wrap justify-center gap-3">
                                {[
                                    [Activity, "About 5 minutes"],
                                    [MessageSquareText, "Voice or text"],
                                    [Lock, "Shared only with your doctor"],
                                ].map(([Icon, label]) => (
                                    <li key={label} className="lp-pill"><Icon size={15} aria-hidden="true" /> {label}</li>
                                ))}
                            </ul>
                            <PrimaryLink href={PATIENT_SIGNUP_URL} className="mt-8">Start your first consultation <ArrowRight size={16} aria-hidden="true" /></PrimaryLink>
                        </div>
                    </div>
                </section>

                {/* Features */}
                <section id="features" className="lp-section bg-white border-y border-[#E2E8F0]">
                    <div className="lp-container">
                        <SectionHead eyebrow="Features" title="Everything you need before your appointment" />
                        <div className="mt-16 space-y-24">
                            {FEATURES.map((f, i) => {
                                const Icon = f.icon;
                                return (
                                    <div key={f.title} className="grid lg:grid-cols-2 gap-12 items-center">
                                        <div className={i % 2 ? "lg:order-2" : ""}>
                                            <span className="lp-icontile"><Icon size={22} aria-hidden="true" /></span>
                                            <p className="lp-eyebrow mt-5">{f.eyebrow}</p>
                                            <h3 className="lp-h2 !text-[28px]">{f.title}</h3>
                                            <p className="lp-lead mt-4">{f.body}</p>
                                            <ul className="mt-6 space-y-3">
                                                {f.points.map((p) => (
                                                    <li key={p} className="flex items-center gap-3 text-[15px] text-[#172B45]">
                                                        <CheckCircle2 size={18} className="text-[#16845B] shrink-0" aria-hidden="true" /> {p}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                        <div className={`lp-feature-visual ${i % 2 ? "lg:order-1" : ""}`}>
                                            <Phone src={IMG(f.img)} alt={f.alt} />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </section>

                {/* For clinicians */}
                <section id="clinicians" className="lp-section">
                    <div className="lp-container grid lg:grid-cols-[1fr_1.35fr] gap-12 items-center">
                        <div>
                            <span className="lp-icontile"><LayoutDashboard size={22} aria-hidden="true" /></span>
                            <p className="lp-eyebrow mt-5">For doctors &amp; administrators</p>
                            <h2 className="lp-h2">A portal built for the clinic side</h2>
                            <p className="lp-lead mt-4">
                                Doctors open each patient’s report before the visit, reply to questions and manage their availability.
                                Administrators verify doctors, review appointments and follow platform activity.
                            </p>
                            <ul className="mt-6 space-y-3">
                                {[
                                    [Users, "Patient cases and reports in one place"],
                                    [CalendarCheck, "Availability and appointment review"],
                                    [ShieldCheck, "Doctor verification before access"],
                                ].map(([Icon, label]) => (
                                    <li key={label} className="flex items-center gap-3 text-[15px] text-[#172B45]">
                                        <Icon size={18} className="text-[#2563A6] shrink-0" aria-hidden="true" /> {label}
                                    </li>
                                ))}
                            </ul>
                            <div className="flex flex-wrap gap-3 mt-8">
                                <PrimaryLink to="/login">Sign in to the portal <ArrowRight size={16} aria-hidden="true" /></PrimaryLink>
                                <SecondaryLink to="/doctor/signup">Join as a doctor</SecondaryLink>
                            </div>
                        </div>
                        <div className="lp-clin-visual">
                            <div className="lp-clin-photo">
                                <img src={PHOTO("doctor-tablet.jpg")} alt="A doctor checking a tablet" loading="lazy" />
                            </div>
                            <div className="lp-browser">
                                <div className="lp-browser-bar" aria-hidden="true"><span /><span /><span /></div>
                                <img src={IMG("web-analytics.png")} alt="CureSense admin portal showing consultation analytics" loading="lazy" />
                            </div>
                        </div>
                    </div>
                </section>

                {/* Video */}
                <section id="video" className="lp-section bg-white border-y border-[#E2E8F0]">
                    <div className="lp-container">
                        <SectionHead eyebrow="Walkthrough" title="See how CureSense works" body="A short tour of the patient app, from your first consultation to booking a doctor." />
                        <div className="lp-video mt-12">
                            {DEMO_VIDEO_URL ? (
                                <iframe
                                    src={DEMO_VIDEO_URL}
                                    className="w-full h-full"
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                    title="CureSense walkthrough video"
                                    loading="lazy"
                                />
                            ) : (
                                <div className="lp-video-poster">
                                    <div className="lp-video-shots" aria-hidden="true">
                                        <img src={IMG("app-signin.png")} alt="" />
                                        <img src={IMG("app-consult.png")} alt="" />
                                        <img src={IMG("app-bodymap.png")} alt="" />
                                        <img src={IMG("app-reports.png")} alt="" />
                                    </div>
                                    <div className="lp-video-overlay">
                                        <span className="lp-play" aria-hidden="true"><PlayCircle size={34} /></span>
                                        <p className="text-white font-semibold text-lg mt-4">Walkthrough video coming soon</p>
                                        <p className="text-white/75 text-sm mt-1">In the meantime, try the patient app yourself.</p>
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="text-center mt-8">
                            <PrimaryLink href={PATIENT_APP_URL}>Open the patient app <ArrowRight size={16} aria-hidden="true" /></PrimaryLink>
                        </div>
                    </div>
                </section>

                {/* Closing CTA */}
                <section className="lp-section">
                    <div className="lp-container">
                        <div className="lp-cta">
                            <div>
                                <h2 className="lp-h2">Take the next step in your care journey.</h2>
                                <p className="lp-lead mt-3 max-w-xl">Start a consultation in a few minutes and arrive at your appointment prepared.</p>
                            </div>
                            <div className="flex flex-wrap gap-3">
                                <PrimaryLink href={PATIENT_SIGNUP_URL} className="lp-btn-lg">Get started <ArrowRight size={18} aria-hidden="true" /></PrimaryLink>
                            </div>
                        </div>
                        <p className="flex items-start gap-2 justify-center text-sm text-[#64748B] mt-8 text-center">
                            <ShieldCheck size={16} className="text-[#2563A6] mt-0.5 shrink-0" aria-hidden="true" />
                            CureSense supports your care and does not replace advice from a qualified healthcare professional.
                            In an emergency, call 1122.
                        </p>
                    </div>
                </section>
            </main>

            {/* Footer */}
            <footer className="lp-footer">
                <div className="lp-container grid gap-10 md:grid-cols-[1.4fr_1fr_1fr] py-14">
                    <div>
                        <Logo light />
                        <p className="text-sm text-white/70 mt-4 max-w-sm leading-relaxed">
                            Helping patients describe their symptoms clearly and reach the right doctor, prepared.
                        </p>
                    </div>
                    <div>
                        <p className="lp-footer-title">Product</p>
                        <ul className="space-y-2.5">
                            <li><a href="#how" className="lp-footer-link">How it works</a></li>
                            <li><a href="#features" className="lp-footer-link">Features</a></li>
                            <li><a href="#video" className="lp-footer-link">Walkthrough</a></li>
                        </ul>
                    </div>
                    <div>
                        <p className="lp-footer-title">Sign in</p>
                        <ul className="space-y-2.5">
                            <li><a href={PATIENT_APP_URL} className="lp-footer-link">Patient sign in</a></li>
                            <li><a href={PATIENT_SIGNUP_URL} className="lp-footer-link">Create a patient account</a></li>
                            <li><Link to="/login" className="lp-footer-link">Doctor &amp; admin portal</Link></li>
                            <li><Link to="/doctor/signup" className="lp-footer-link">Join as a doctor</Link></li>
                        </ul>
                    </div>
                </div>
                <div className="border-t border-white/10">
                    <div className="lp-container py-5 flex flex-wrap justify-between gap-2 text-xs text-white/60">
                        <span>© {new Date().getFullYear()} CureSense</span>
                        <span>
                            Photography:{" "}
                            <a href="https://unsplash.com/photos/woman-smiling-while-looking-at-her-phone-K5mm0pC66gw" className="underline hover:text-white" target="_blank" rel="noreferrer">Florencia Gonzalez Bazzano</a>,{" "}
                            <a href="https://unsplash.com/photos/doctor-consulting-patient-via-video-call-on-laptop-EVX9pt2dD1o" className="underline hover:text-white" target="_blank" rel="noreferrer">Vitaly Gariev</a>,{" "}
                            <a href="https://unsplash.com/photos/a-doctor-showing-a-patient-something-on-the-tablet-J5UTvRgse7Q" className="underline hover:text-white" target="_blank" rel="noreferrer">Nappy</a> on Unsplash
                        </span>
                    </div>
                </div>
            </footer>
        </div>
    );
}
