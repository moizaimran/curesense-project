import { FileText, ImageOff, Loader2, Share2 } from "lucide-react";

// Attachment inside a chat message: an image the patient sent, or a scan they
// shared (with its AI analysis). Links are short-lived signed S3 URLs.
export default function MessageAttachment({ message, mine }) {
    if (message.revoked_at) {
        return (
            <div className={`mt-2 flex items-center gap-2 text-xs italic ${mine ? "text-blue-100" : "text-slate-500"}`}>
                <ImageOff size={14} /> The patient stopped sharing this scan.
            </div>
        );
    }
    if (!message.image_upload_id && !message.attachment_url) return null;

    const analysis = message.ai_analysis;
    const isPdf = /\.pdf(\?|$)/i.test(message.attachment_url || "");

    return (
        <div className="mt-2 space-y-2">
            {message.kind === "shared_scan" && (
                <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${mine ? "text-blue-100" : "text-violet-700"}`}>
                    <Share2 size={12} /> Shared scan
                </div>
            )}

            {message.attachment_url ? (
                isPdf ? (
                    <a href={message.attachment_url} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-slate-100">
                        <FileText size={16} /> Open document (PDF)
                    </a>
                ) : (
                    <a href={message.attachment_url} target="_blank" rel="noopener noreferrer">
                        <img src={message.attachment_url} alt="Attachment" className="max-h-56 rounded-lg border border-slate-200 bg-slate-900 object-contain" />
                    </a>
                )
            ) : message.attachment_status === "analyzing" ? (
                // Just sent: the file is stored a moment after the message is created
                <div className={`flex items-center gap-2 text-xs ${mine ? "text-blue-100" : "text-slate-500"}`}>
                    <Loader2 size={14} className="animate-spin" /> Uploading…
                </div>
            ) : (
                <div className={`flex items-center gap-2 text-xs ${mine ? "text-blue-100" : "text-slate-500"}`}>
                    <ImageOff size={14} /> File not available
                </div>
            )}

            {message.attachment_status === "analyzing" && (
                <div className={`flex items-center gap-2 text-xs ${mine ? "text-blue-100" : "text-slate-500"}`}>
                    <Loader2 size={14} className="animate-spin" /> AI analysis in progress…
                </div>
            )}
            {message.attachment_status === "failed" && (
                <p className={`text-xs ${mine ? "text-blue-100" : "text-slate-500"}`}>AI analysis unavailable for this file.</p>
            )}
            {message.attachment_status === "analyzed" && analysis && (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700">
                    <p className="font-semibold text-slate-800 mb-1">
                        AI analysis{analysis.flagged_abnormal ? " · ⚠ abnormal finding flagged" : ""}
                    </p>
                    {analysis.impression && <p><span className="font-semibold">Impression:</span> {analysis.impression}</p>}
                    {!analysis.impression && analysis.summary && <p>{analysis.summary}</p>}
                </div>
            )}
        </div>
    );
}
