import { useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import toast from "react-hot-toast";
import { Camera, Trash2, Loader2 } from "lucide-react";
import { api } from "../../utils/api";
import { selectUser, userUpdated } from "../../features/auth/authSlice";
import { initialOf } from "../../utils/initials";

const MAX_BYTES = 3 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

function readAsBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.onerror = () => reject(new Error("Could not read the file"));
        r.readAsDataURL(file);
    });
}

// Profile photo with change / remove controls (doctors and admins). Falls back to initials.
export default function ProfilePhoto({ url, name, token, onChange, size = "w-36 h-36" }) {
    const inputRef = useRef(null);
    const dispatch = useDispatch();
    const me = useSelector(selectUser);
    const [busy, setBusy] = useState(false);
    const initial = initialOf(name);

    function applied(newUrl) {
        onChange?.(newUrl);
        // navbar avatar
        dispatch(userUpdated({ photo_url: newUrl, ...(me?.role === "doctor" ? { doctor_profile: { photo_url: newUrl } } : {}) }));
    }

    async function pick(e) {
        const file = e.target.files?.[0];
        e.target.value = "";               // allow re-picking the same file
        if (!file) return;
        if (!TYPES.includes(file.type)) return toast.error("Please choose a JPG, PNG or WebP image");
        if (file.size > MAX_BYTES) return toast.error("Photo must be under 3 MB");

        setBusy(true);
        try {
            const image_base64 = await readAsBase64(file);
            const res = await api.put("/api/auth/me/photo", { image_base64 }, token);
            applied(res.photo_url);
            toast.success("Profile photo updated");
        } catch (err) {
            toast.error(err.message || "Could not upload photo");
        } finally {
            setBusy(false);
        }
    }

    async function remove() {
        setBusy(true);
        try {
            await api.del("/api/auth/me/photo", token);
            applied("");
            toast.success("Profile photo removed");
        } catch (err) {
            toast.error(err.message || "Could not remove photo");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="flex flex-col items-center gap-2 shrink-0">
            <div className={`relative ${size}`}>
                {url ? (
                    <img src={url} alt={name ? `Photo of ${name}` : "Profile photo"} className={`${size} rounded-full object-cover border-4 border-blue-100`} />
                ) : (
                    <div className={`${size} rounded-full border-4 border-blue-100 bg-blue-600 text-white flex items-center justify-center text-5xl font-bold`}>
                        {initial}
                    </div>
                )}
                {busy && (
                    <div className="absolute inset-0 rounded-full bg-slate-900/50 flex items-center justify-center">
                        <Loader2 className="animate-spin text-white" size={28} />
                    </div>
                )}
                <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    disabled={busy}
                    aria-label={url ? "Change profile photo" : "Add profile photo"}
                    className="absolute bottom-1 right-1 w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center justify-center shadow-md border-2 border-white"
                >
                    <Camera size={18} />
                </button>
                <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pick} data-testid="photo-input" />
            </div>
            {url ? (
                <button type="button" onClick={remove} disabled={busy}
                    className="flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50">
                    <Trash2 size={13} /> Remove photo
                </button>
            ) : (
                <p className="text-xs text-gray-400">JPG, PNG or WebP · max 3 MB</p>
            )}
        </div>
    );
}
