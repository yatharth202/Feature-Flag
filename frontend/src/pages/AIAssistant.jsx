
import { useContext, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";

import API, { getErrorMessage } from "../api/axios.js";
import Sidebar from "../components/Sidebar.jsx";
import { AuthContext } from "../context/AuthContext.jsx";

const suggestedPrompts = [
    "List my development feature flags",
    "Explain the targeting rules for my new_checkout flag in dev",
    "Show the latest audit activity in production",
    "Show the version history for new_checkout in dev",
    "Analyze anomalies for new_checkout in dev",
    "Investigate the latest release of new_checkout in dev",
    "How do I install and use the FlagPilot JavaScript SDK?",
];

function InlineMarkdown({ text }) {
    const pattern = /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|(?<!\*)\*[^*]+\*(?!\*))/g;

    return String(text || "").split(pattern).filter(Boolean).map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
            return <strong key={index}>{part.slice(2, -2)}</strong>;
        }

        if (part.startsWith("~~") && part.endsWith("~~")) {
            return <del key={index}>{part.slice(2, -2)}</del>;
        }

        if (part.startsWith("`") && part.endsWith("`")) {
            return (
                <code key={index} className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-red-200">
                    {part.slice(1, -1)}
                </code>
            );
        }

        if (part.startsWith("*") && part.endsWith("*")) {
            return <em key={index}>{part.slice(1, -1)}</em>;
        }

        return <span key={index}>{part}</span>;
    });
}

function CodeBlock({ code, language }) {
    const [copied, setCopied] = useState(false);

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            toast.success("Code copied");
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            toast.error("Clipboard access failed. Select and copy manually.");
        }
    };

    return (
        <div className="my-3 overflow-hidden rounded-xl border border-zinc-700 bg-[#09090b]">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {language || "Code"}
                </span>

                <button
                    type="button"
                    onClick={copyCode}
                    className="rounded-md border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white"
                >
                    {copied ? "Copied" : "Copy code"}
                </button>
            </div>

            <pre className="max-h-[420px] overflow-auto p-4 text-xs leading-6 text-emerald-100 sm:text-sm">
                <code>{code}</code>
            </pre>
        </div>
    );
}


function MarkdownMessage({ text }) {
    const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let paragraph = [];
    let list = [];
    let listType = "";

    const flushParagraph = () => {
        if (paragraph.length) {
            blocks.push({ type: "paragraph", text: paragraph.join(" ") });
            paragraph = [];
        }
    };

    const flushList = () => {
        if (list.length) {
            blocks.push({ type: listType, items: list });
            list = [];
            listType = "";
        }
    };

    const splitTableRow = (line) => {
        return line
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((cell) => cell.trim());
    };

    const isTableSeparator = (line) => {
        return /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line);
    };

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const fence = line.match(/^\s*```\s*([\w.+-]*)\s*$/);

        if (fence) {
            flushParagraph();
            flushList();

            const codeLines = [];
            i += 1;

            while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
                codeLines.push(lines[i]);
                i += 1;
            }

            blocks.push({
                type: "code",
                language: fence[1],
                code: codeLines.join("\n"),
            });

            continue;
        }

        // Markdown table: header row followed by separator row.
        if (
            line.includes("|") &&
            i + 1 < lines.length &&
            isTableSeparator(lines[i + 1])
        ) {
            flushParagraph();
            flushList();

            const headers = splitTableRow(line);
            const rows = [];

            i += 2;

            while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
                rows.push(splitTableRow(lines[i]));
                i += 1;
            }

            i -= 1;

            blocks.push({
                type: "table",
                headers,
                rows,
            });

            continue;
        }

        if (!line.trim()) {
            flushParagraph();
            flushList();
            continue;
        }

        const heading = line.match(/^(#{1,3})\s+(.+)$/);

        if (heading) {
            flushParagraph();
            flushList();

            blocks.push({
                type: "heading",
                level: heading[1].length,
                text: heading[2],
            });

            continue;
        }

        const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
        const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);

        if (bullet || numbered) {
            flushParagraph();

            const nextType = bullet ? "ul" : "ol";

            if (listType && listType !== nextType) {
                flushList();
            }

            listType = nextType;
            list.push((bullet || numbered)[1]);
            continue;
        }

        flushList();
        paragraph.push(line.trim());
    }

    flushParagraph();
    flushList();

    return (
        <div className="space-y-3 break-words text-sm leading-6 text-zinc-200">
            {blocks.map((block, index) => {
                if (block.type === "code") {
                    return (
                        <CodeBlock
                            key={index}
                            code={block.code}
                            language={block.language}
                        />
                    );
                }

                if (block.type === "table") {
                    return (
                        <div
                            key={index}
                            className="my-3 max-w-full overflow-x-auto rounded-xl border border-zinc-800"
                        >
                            <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                                <thead className="bg-zinc-900">
                                    <tr>
                                        {block.headers.map((header, headerIndex) => (
                                            <th
                                                key={headerIndex}
                                                className="whitespace-nowrap border-b border-zinc-800 px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400"
                                            >
                                                <InlineMarkdown text={header} />
                                            </th>
                                        ))}
                                    </tr>
                                </thead>

                                <tbody>
                                    {block.rows.map((row, rowIndex) => (
                                        <tr
                                            key={rowIndex}
                                            className="border-b border-zinc-800/80 last:border-b-0 hover:bg-white/[0.02]"
                                        >
                                            {block.headers.map((_, cellIndex) => (
                                                <td
                                                    key={cellIndex}
                                                    className="max-w-[280px] break-words px-4 py-3 align-top text-zinc-300"
                                                >
                                                    <InlineMarkdown
                                                        text={row[cellIndex] || "—"}
                                                    />
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                }

                if (block.type === "heading") {
                    const className =
                        block.level === 1
                            ? "text-lg font-semibold"
                            : block.level === 2
                                ? "text-base font-semibold"
                                : "text-sm font-semibold";

                    return (
                        <div key={index} className={`${className} pt-1 text-zinc-100`}>
                            <InlineMarkdown text={block.text} />
                        </div>
                    );
                }

                if (block.type === "ul" || block.type === "ol") {
                    const ListTag = block.type === "ul" ? "ul" : "ol";

                    return (
                        <ListTag
                            key={index}
                            className={`space-y-1 pl-5 ${
                                block.type === "ul" ? "list-disc" : "list-decimal"
                            }`}
                        >
                            {block.items.map((item, itemIndex) => (
                                <li key={itemIndex}>
                                    <InlineMarkdown text={item} />
                                </li>
                            ))}
                        </ListTag>
                    );
                }

                return (
                    <p key={index}>
                        <InlineMarkdown text={block.text} />
                    </p>
                );
            })}
        </div>
    );
}


function formatDate(date) {
    if (!date) return "N/A";
    const parsed = new Date(date);
    return Number.isNaN(parsed.getTime()) ? "N/A" : parsed.toLocaleString();
}

function formatRate(value) {
    return `${Number(value || 0).toFixed(2)}%`;
}

function MetricCard({ label, value }) {
    return (
        <div className="rounded-xl border border-zinc-800 bg-[#101012] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{value ?? 0}</p>
        </div>
    );
}

function PeriodMetrics({ title, period }) {
    if (!period) return null;

    const metrics = [
        ["Exposed users", period.exposedUsers],
        ["Active users", period.activeUsers],
        ["Converted users", period.convertedUsers],
        ["Usage events", period.usageEvents],
        ["Conversion events", period.conversionEvents],
        ["Usage rate", formatRate(period.usageRate)],
        ["Conversion rate", formatRate(period.conversionRate)],
    ];

    return (
        <div className="rounded-xl border border-zinc-800 bg-[#101012] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-zinc-200">{title}</h4>
                <span className="text-[10px] text-zinc-500">
                    {formatDate(period.startDate)} – {formatDate(period.endDate)}
                </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {metrics.map(([label, value]) => (
                    <MetricCard key={label} label={label} value={value} />
                ))}
            </div>
        </div>
    );
}

function AnomalyReport({ report }) {
    if (!report) return null;

    const status = report.status || "unknown";

    const statusStyles = {
        healthy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
        warning: "border-amber-500/30 bg-amber-500/10 text-amber-300",
        critical: "border-red-500/30 bg-red-500/10 text-red-400",
    };

    const severityStyles = {
        high: "bg-red-500/10 text-red-400 border-red-500/30",
        medium: "bg-amber-500/10 text-amber-300 border-amber-500/30",
        warning: "bg-amber-500/10 text-amber-300 border-amber-500/30",
    };

    return (
        <div className="mt-4 overflow-hidden rounded-2xl border border-zinc-800 bg-[#0c0c0e]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 p-4">
                <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Performance intelligence
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-white">Anomaly detection</h3>
                    <p className="mt-1 text-xs text-zinc-500">{report.flagKey} · {report.environment}</p>
                </div>

                <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${statusStyles[status] || "border-zinc-700 text-zinc-400"}`}>
                    {status}
                </span>
            </div>

            <div className="space-y-4 p-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <MetricCard label="Detected anomalies" value={report.anomalyCount} />
                    <MetricCard label="Current exposed users" value={report.currentPeriod?.exposedUsers} />
                    <MetricCard label="Previous exposed users" value={report.previousPeriod?.exposedUsers} />
                </div>

                <PeriodMetrics title="Current period · Last 7 days" period={report.currentPeriod} />
                <PeriodMetrics title="Previous period · 7 days before" period={report.previousPeriod} />

                <div>
                    <div className="mb-3 flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-zinc-200">Detected anomalies</h4>
                        <span className="text-xs text-zinc-500">{report.anomalies?.length || 0} results</span>
                    </div>

                    {report.anomalies?.length ? (
                        <div className="space-y-2">
                            {report.anomalies.map((anomaly, index) => (
                                <div key={`${anomaly.type}-${index}`} className="rounded-xl border border-zinc-800 bg-[#111113] p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-sm font-semibold text-zinc-200">
                                            {String(anomaly.type || "Anomaly").replaceAll("_", " ")}
                                        </p>
                                        <span className={`rounded-full border px-2 py-1 text-[10px] font-semibold uppercase ${severityStyles[anomaly.severity] || "border-zinc-700 text-zinc-400"}`}>
                                            {anomaly.severity || "unknown"}
                                        </span>
                                    </div>

                                    <p className="mt-2 text-xs leading-5 text-zinc-400">{anomaly.message}</p>

                                    {anomaly.type === "LOW_SAMPLE_SIZE" && (
                                        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                                            <div><p className="text-zinc-500">Current</p><p className="mt-1 font-semibold">{anomaly.currentExposedUsers}</p></div>
                                            <div><p className="text-zinc-500">Previous</p><p className="mt-1 font-semibold">{anomaly.previousExposedUsers}</p></div>
                                            <div><p className="text-zinc-500">Required</p><p className="mt-1 font-semibold">{anomaly.minimumRequired}</p></div>
                                        </div>
                                    )}

                                    {anomaly.dropPercentage !== undefined && (
                                        <p className="mt-2 text-xs text-red-300">Drop: {formatRate(anomaly.dropPercentage)}</p>
                                    )}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-4">
                            <p className="text-sm font-medium text-emerald-400">No anomalies detected</p>
                            <p className="mt-1 text-xs text-zinc-400">No anomalies were identified by the current detection rules.</p>
                        </div>
                    )}
                </div>

                <p className="text-[10px] leading-5 text-zinc-500">
                    Comparison: {report.comparison}. Detection uses heuristic thresholds. Low sample sizes can make performance comparisons unreliable.
                </p>
            </div>
        </div>
    );
}

function SettingChange({ setting }) {
    const formatValue = (value) => {
        if (value === null || value === undefined) return "Not available";
        if (typeof value === "object") return JSON.stringify(value, null, 2);
        return String(value);
    };

    return (
        <div className="rounded-lg border border-zinc-800 bg-[#101012] p-3">
            <p className="text-xs font-semibold text-zinc-300">{setting.setting}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                    <p className="text-[10px] uppercase text-zinc-500">Before</p>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-xs text-red-300">{formatValue(setting.before)}</pre>
                </div>
                <div>
                    <p className="text-[10px] uppercase text-zinc-500">After</p>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-xs text-emerald-300">{formatValue(setting.after)}</pre>
                </div>
            </div>
        </div>
    );
}

function ChangeTimeline({ title, changes }) {
    return (
        <div>
            <h4 className="mb-3 text-sm font-semibold text-zinc-200">{title}</h4>

            {!changes?.length ? (
                <p className="rounded-lg border border-zinc-800 p-3 text-xs text-zinc-500">
                    No recorded configuration changes in this period.
                </p>
            ) : (
                <div className="space-y-3">
                    {changes.map((change, index) => (
                        <div key={`${change.action}-${change.changedAt}-${index}`} className="rounded-xl border border-zinc-800 bg-[#111113] p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-zinc-200">
                                    {String(change.action || "CHANGE").replaceAll("_", " ")}
                                </span>
                                <span className="text-[10px] text-zinc-500">{formatDate(change.changedAt)}</span>
                            </div>

                            <p className="mt-1 text-[10px] text-zinc-500">Role: {change.actorRole || "Not available"}</p>

                            <div className="mt-3 space-y-2">
                                {change.changedSettings?.length ? (
                                    change.changedSettings.map((setting, settingIndex) => (
                                        <SettingChange key={`${setting.setting}-${settingIndex}`} setting={setting} />
                                    ))
                                ) : (
                                    <p className="text-xs text-zinc-500">No setting differences were recorded.</p>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

function ReleaseInvestigation({ report }) {
    if (!report) return null;

    return (
        <div className="mt-4 overflow-hidden rounded-2xl border border-zinc-800 bg-[#0c0c0e]">
            <div className="border-b border-zinc-800 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Release intelligence</p>
                <h3 className="mt-1 text-base font-semibold text-white">Release investigation</h3>
                <p className="mt-1 text-xs text-zinc-500">
                    {report.flag?.name || report.flag?.key} · {report.flag?.environment}
                </p>
            </div>

            <div className="space-y-4 p-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <MetricCard label="Total changes" value={report.auditSummary?.totalChanges} />
                    <MetricCard label="Current period" value={report.auditSummary?.currentPeriodChanges} />
                    <MetricCard label="Previous period" value={report.auditSummary?.previousPeriodChanges} />
                </div>

                <div className="rounded-xl border border-zinc-800 bg-[#111113] p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Investigation period</p>
                    <p className="mt-2 text-sm text-zinc-200">{report.investigationPeriod?.duration || "14 days"}</p>
                    <p className="mt-1 text-xs text-zinc-500">
                        {formatDate(report.investigationPeriod?.startDate)} – {formatDate(report.investigationPeriod?.endDate)}
                    </p>
                </div>

                <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-4">
                    <p className="text-xs font-semibold text-amber-300">Investigation summary</p>
                    <p className="mt-2 text-sm leading-6 text-zinc-300">
                        {report.investigationSummary || "No investigation summary available."}
                    </p>
                </div>

                {report.performance && <AnomalyReport report={report.performance} />}

                <div className="space-y-5">
                    <ChangeTimeline title="Current period changes" changes={report.currentPeriodChanges} />
                    <ChangeTimeline title="Previous period changes" changes={report.previousPeriodChanges} />
                </div>

                <p className="text-[10px] leading-5 text-zinc-500">
                    Configuration changes and anomalies are presented together for investigation. Their timing does not establish causation.
                </p>
            </div>
        </div>
    );
}

function FeatureFlagsTable({ flags }) {
    if (!Array.isArray(flags) || flags.length === 0) return null;

    return (
        <div className="mt-4 overflow-hidden rounded-xl border border-zinc-800 bg-[#0c0c0e]">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
                <div>
                    <h3 className="text-sm font-semibold text-white">
                        Feature flags
                    </h3>
                    <p className="mt-1 text-xs text-zinc-500">
                        Retrieved from your active project
                    </p>
                </div>

                <span className="rounded-md border border-zinc-700 bg-zinc-800/50 px-2.5 py-1 text-xs text-zinc-300">
                    {flags.length} flags
                </span>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="bg-[#151517] text-[10px] uppercase tracking-wider text-zinc-500">
                        <tr>
                            <th className="px-4 py-3">Flag</th>
                            <th className="px-4 py-3">Environment</th>
                            <th className="px-4 py-3">Type</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3">Rollout</th>
                            <th className="px-4 py-3">Value</th>
                        </tr>
                    </thead>

                    <tbody className="divide-y divide-zinc-800">
                        {flags.map((flag) => (
                            <tr
                                key={flag.id || `${flag.key}-${flag.environment}`}
                                className="transition hover:bg-white/[0.025]"
                            >
                                <td className="px-4 py-3">
                                    <p className="font-semibold text-zinc-200">
                                        {flag.name}
                                    </p>
                                    <p className="mt-1 font-mono text-[11px] text-red-300">
                                        {flag.key}
                                    </p>
                                </td>

                                <td className="px-4 py-3">
                                    <span className="rounded-md border border-zinc-700 px-2 py-1 text-zinc-300">
                                        {(flag.environment || "N/A").toUpperCase()}
                                    </span>
                                </td>

                                <td className="px-4 py-3 text-zinc-400">
                                    {flag.type || "N/A"}
                                </td>

                                <td className="px-4 py-3">
                                    <span className={`inline-flex items-center gap-1.5 ${
                                        flag.enabled
                                            ? "text-emerald-400"
                                            : "text-zinc-500"
                                    }`}>
                                        <span className={`h-1.5 w-1.5 rounded-full ${
                                            flag.enabled ? "bg-emerald-400" : "bg-zinc-500"
                                        }`} />
                                        {flag.enabled ? "Enabled" : "Disabled"}
                                    </span>
                                </td>

                                <td className="px-4 py-3">
                                    <div className="flex items-center gap-2">
                                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-zinc-800">
                                            <div
                                                className="h-full rounded-full bg-red-500"
                                                style={{
                                                    width: `${Math.min(100, Math.max(0, Number(flag.rolloutPercentage) || 0))}%`
                                                }}
                                            />
                                        </div>
                                        <span className="tabular-nums text-zinc-300">
                                            {flag.rolloutPercentage ?? 0}%
                                        </span>
                                    </div>
                                </td>

                                <td className="px-4 py-3 font-mono text-zinc-300">
                                    {typeof flag.value === "boolean"
                                        ? String(flag.value)
                                        : JSON.stringify(flag.value)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function AnalyticsReports({ reports }) {
    if (!Array.isArray(reports) || reports.length === 0) return null;

    return (
        <div className="mt-3 space-y-4">
            {reports.map((report, index) => {
                if (report.type === "anomaly") {
                    return <AnomalyReport key={`anomaly-${index}`} report={report.data} />;
                }

                if (report.type === "release_investigation") {
                    return <ReleaseInvestigation key={`release-${index}`} report={report.data} />;
                }

                return null;
            })}
        </div>
    );
}

function ProposalValue({ label, value }) {
    if (value === undefined || value === null) return null;

    return (
        <div className="rounded-xl border border-zinc-800 bg-[#101012] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</p>
            <p className="mt-2 break-words text-sm font-semibold text-zinc-100">
                {typeof value === "boolean" ? (value ? "True" : "False") : String(value)}
            </p>
        </div>
    );
}

function ProposalCard({ proposal, onConfirm, confirming, confirmationError }) {
    if (!proposal || proposal.type !== "task_proposal") return null;

    const isUpdate = proposal.action === "UPDATE_FLAG_SETTINGS";
    const details = proposal.payload || proposal.proposal || {};
    const current = details.currentSettings || {};
    const updates = details.updates || {};

    const name = details.name || current.name || details.key || details.flagId || "Feature flag";
    const key = details.key || current.key || name;
    const environment = details.environment || "dev";

    const fields = isUpdate
        ? [
            ["Status", updates.enabled],
            ["Rollout percentage", updates.rolloutPercentage],
            ["Value", updates.value],
            ["Default value", updates.defaultValue],
        ].filter(([, value]) => value !== undefined)
        : [
            ["Initial status", details.enabled],
            ["Rollout percentage", details.rolloutPercentage],
            ["Value", details.value],
            ["Default value", details.defaultValue],
        ];

    const isConfirmed = proposal.status === "confirmed";
    const isFailed = proposal.status === "failed";
    const isPending = proposal.status === "pending";

    return (
        <div className="mt-5 overflow-hidden rounded-2xl border border-amber-500/30 bg-[#0d0d0f] shadow-lg shadow-black/20">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-amber-500/[0.04] px-4 py-3">
                <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-300">
                        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.8">
                            <path d="M12 3v18M3 12h18" strokeLinecap="round" />
                        </svg>
                    </span>
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                            {isUpdate ? "Feature flag update" : "Feature flag creation"}
                        </p>
                        <p className="text-[10px] text-zinc-500">FlagPilot action proposal</p>
                    </div>
                </div>

                <span className={`rounded-full border px-3 py-1 text-[10px] font-semibold uppercase ${
                    isConfirmed
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : isFailed
                            ? "border-red-500/30 bg-red-500/10 text-red-400"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                }`}>
                    {proposal.status || "pending"}
                </span>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
                <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        {isUpdate ? "Updating feature flag" : "New feature flag"}
                    </p>
                    <h3 className="mt-1 break-all text-xl font-semibold text-white">{name}</h3>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-red-500/20 bg-red-500/10 px-2 py-1 font-mono text-xs text-red-300">
                            {key}
                        </span>
                        <span className="rounded-md border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-300">
                            {String(environment).toUpperCase()}
                        </span>
                        <span className="rounded-md border border-zinc-700 bg-zinc-800/50 px-2 py-1 text-xs text-zinc-300">
                            {details.type || "boolean"}
                        </span>
                    </div>
                </div>

                {isUpdate && (
                    <div className="rounded-xl border border-zinc-800 bg-[#111113] p-3">
                        <p className="mb-2 text-xs font-semibold text-zinc-300">Current configuration</p>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div><span className="text-zinc-500">Status: </span><span className="text-zinc-200">{current.enabled ? "Enabled" : "Disabled"}</span></div>
                            <div><span className="text-zinc-500">Rollout: </span><span className="text-zinc-200">{current.rolloutPercentage ?? "N/A"}%</span></div>
                        </div>
                    </div>
                )}

                <div>
                    <p className="mb-3 text-xs font-semibold text-zinc-300">
                        {isUpdate ? "Proposed changes" : "Proposed configuration"}
                    </p>

                    <div className="grid grid-cols-2 gap-2">
                        {fields.map(([label, value]) => (
                            <ProposalValue key={label} label={label} value={label === "Rollout percentage" && value !== undefined ? `${value}%` : value} />
                        ))}
                    </div>
                </div>

                {isUpdate && Object.keys(updates).length === 0 && (
                    <p className="text-xs text-zinc-500">No setting changes were included in this proposal.</p>
                )}

                {isPending && (
                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3">
                        <p className="text-xs leading-5 text-amber-200">
                            Review these settings carefully. The change will not be executed until you confirm it.
                        </p>
                    </div>
                )}

                {confirmationError && (
                    <div className="rounded-lg border border-red-500/20 bg-red-500/[0.05] p-3 text-xs text-red-300">
                        {confirmationError}
                    </div>
                )}

                {isPending && (
                    <button
                        type="button"
                        onClick={() => onConfirm(proposal.taskId)}
                        disabled={confirming}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-red-950/20 transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {confirming ? (
                            <>
                                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                                Processing...
                            </>
                        ) : (
                            isUpdate ? "Confirm & Update Flag" : "Confirm & Create Flag"
                        )}
                    </button>
                )}

                {isConfirmed && (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3 text-sm text-emerald-400">
                        <span>✓</span>
                        {isUpdate ? "Feature flag settings updated successfully." : "Feature flag created successfully."}
                    </div>
                )}

                {isFailed && (
                    <div className="rounded-xl border border-red-500/20 bg-red-500/[0.06] p-3 text-sm text-red-300">
                        This operation failed. Review the error and prepare a new proposal.
                    </div>
                )}

                <p className="text-[10px] text-zinc-600">
                    Task ID: {proposal.taskId || "Unavailable"} · Approval required
                </p>
            </div>
        </div>
    );
}



function MessageBubble({
    message,
    onRetry,
    onConfirm,
    confirmingTaskId,
}) {
    const isUser = message.role === "user";
    const [copied, setCopied] = useState(false);

    const proposal = message.taskProposal;
    const isConfirming = confirmingTaskId === proposal?.taskId;

    const displayText = proposal?.type === "task_proposal"
        ? proposal.status === "pending"
            ? "Review the proposed configuration below. No changes have been made yet."
            : proposal.status === "confirmed"
                ? "The requested feature flag operation has been completed."
                : proposal.status === "failed"
                    ? "The feature flag operation could not be completed."
                    : "Review the proposed operation below."
        : message.text;

    const copyMessage = async () => {
        try {
            await navigator.clipboard.writeText(displayText);
            setCopied(true);
            toast.success("Message copied");
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            toast.error("Could not copy this message");
        }
    };

    return (
        <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
            <div className={`group w-fit max-w-[min(96%,900px)] rounded-2xl px-4 py-3 sm:px-5 ${
                isUser
                    ? "rounded-br-md border border-red-500/20 bg-red-500/10 text-zinc-100"
                    : "rounded-bl-md border border-zinc-800 bg-[#141416] text-zinc-200"
            }`}>
                <div className="mb-2 flex items-center justify-between gap-5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                    <span className="flex items-center gap-2">
                        <span className={`h-1.5 w-1.5 rounded-full ${isUser ? "bg-red-400" : "bg-emerald-400"}`} />
                        {isUser ? "You" : "FlagPilot AI"}
                    </span>

                    {!isUser && !message.failed && (
                        <button
                            type="button"
                            onClick={copyMessage}
                            className="opacity-70 transition hover:text-white sm:opacity-0 sm:group-hover:opacity-100"
                        >
                            {copied ? "Copied" : "Copy"}
                        </button>
                    )}
                </div>

                {message.failed ? (
                    <div className="space-y-3">
                        <p className="text-sm leading-6 text-red-200">{message.text}</p>
                        <button
                            type="button"
                            onClick={() => onRetry(message.retryMessage)}
                            className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-200 hover:bg-red-500/10"
                        >
                            Retry request
                        </button>
                    </div>
                ) : isUser ? (
                    <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.text}</p>
                ) : (
                    <>
                        <MarkdownMessage text={displayText} />

                        <AnalyticsReports reports={message.analytics} />
                        <FeatureFlagsTable flags={message.featureFlags} />

                        {proposal?.type === "task_proposal" && (
                            <ProposalCard
                                proposal={proposal}
                                onConfirm={onConfirm}
                                confirming={isConfirming}
                                confirmationError={message.confirmationError}
                            />
                        )}
                    </>
                )}
            </div>
        </div>
    );
}



export default function AIAssistant() {
    const { project } = useContext(AuthContext);

    const projectStorageId = project?._id || project?.id || project?.name || "default";
    const storageKey = `flagpilot-ai-chat:${String(projectStorageId)}`;

    const [messages, setMessages] = useState([]);
    const [loadedStorageKey, setLoadedStorageKey] = useState("");
    const [input, setInput] = useState("");
    const [sending, setSending] = useState(false);
    const [confirmingTaskId, setConfirmingTaskId] = useState(null);
    const [requestError, setRequestError] = useState("");

    const bottomRef = useRef(null);
    const chatScrollRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        try {
            const saved = localStorage.getItem(storageKey);
            const parsed = saved ? JSON.parse(saved) : [];
            setMessages(Array.isArray(parsed) ? parsed : []);
        } catch (error) {
            console.error("Could not restore FlagPilot AI conversation:", error);
            setMessages([]);
        }

        setLoadedStorageKey(storageKey);
        setInput("");
        setRequestError("");
    }, [storageKey]);

    useEffect(() => {
        if (loadedStorageKey !== storageKey) return;

        try {
            localStorage.setItem(storageKey, JSON.stringify(messages));
        } catch (error) {
            console.error("Could not save FlagPilot AI conversation:", error);
            toast.error("Could not save this conversation in this browser.");
        }
    }, [messages, storageKey, loadedStorageKey]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, [messages, sending]);

    const sendMessage = async (value = input, historyOverride = messages) => {
        const message = value.trim();

        if (!message || sending) return;

        if (message.length > 4000) {
            toast.error("Message must be 4,000 characters or fewer.");
            return;
        }

        const history = historyOverride.filter((item) => !item.failed);

        setMessages([...history, { role: "user", text: message }]);
        setInput("");
        setSending(true);
        setRequestError("");

        try {
            const response = await API.post("/ai/chat", {
                message,
                history: history.map(({ role, text }) => ({ role, text })),
            });

            const reply = response.data?.data?.reply;

            if (typeof reply !== "string" || !reply.trim()) {
                throw new Error("The AI service returned an empty response.");
            }

            const taskProposal = response.data?.data?.taskProposal || null;
            const analytics = Array.isArray(response.data?.data?.analytics)
                ? response.data.data.analytics
                : [];

            const featureFlags = Array.isArray(response.data?.data?.featureFlags)
                ? response.data.data.featureFlags
                : [];

            setMessages((current) => [
                ...current,
                {
                role: "assistant",
                text: reply,
                taskProposal,
                analytics,
                featureFlags,
                },
            ]);
        } catch (error) {
            const errorMessage = getErrorMessage(error, "The AI assistant could not answer. Try again.");

            setRequestError(errorMessage);

            setMessages((current) => [
                ...current,
                {
                    role: "assistant",
                    failed: true,
                    retryMessage: message,
                    text: errorMessage,
                },
            ]);
        } finally {
            setSending(false);
            inputRef.current?.focus();
        }
    };

    const confirmTask = async (taskId) => {
        if (!taskId || confirmingTaskId) return;

        setConfirmingTaskId(taskId);

        try {
            const response = await API.post(`/ai/tasks/${taskId}/confirm`);

            setMessages((current) =>
                current.map((message) =>
                    message.taskProposal?.taskId === taskId
                        ? {
                            ...message,
                            confirmationError: "",
                            taskProposal: {
                                ...message.taskProposal,
                                status: "confirmed",
                            },
                        }
                        : message
                )
            );

            toast.success(response.data?.message || "AI task completed successfully.");
        } catch (error) {
            const errorMessage = getErrorMessage(error, "Could not complete the feature flag operation.");

            setMessages((current) =>
                current.map((message) =>
                    message.taskProposal?.taskId === taskId
                        ? { ...message, confirmationError: errorMessage }
                        : message
                )
            );

            toast.error(errorMessage);
        } finally {
            setConfirmingTaskId(null);
        }
    };

    const retryMessage = (message) => {
        const history = messages.slice(0, -2);
        void sendMessage(message, history);
    };

    const resetChat = () => {
        if (sending || confirmingTaskId) return;

        setMessages([]);

        try {
            localStorage.removeItem(storageKey);
        } catch (error) {
            console.error("Could not clear saved FlagPilot AI conversation:", error);
        }

        setInput("");
        setRequestError("");
        chatScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        inputRef.current?.focus();
    };

    const handleSubmit = (event) => {
        event.preventDefault();
        void sendMessage();
    };

    return (
        <div className="flex min-h-screen flex-col bg-[#09090b] text-white md:h-screen md:flex-row md:overflow-hidden">
            <Sidebar />

            <main className="flex min-h-0 min-w-0 flex-1 flex-col px-4 py-5 sm:px-6 lg:px-9 lg:py-7 md:overflow-hidden">
                <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col">
                    <header className="flex shrink-0 flex-col justify-between gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end">
                        <div>
                            <p className="eyebrow">FlagPilot / AI assistant</p>
                            <h1 className="page-title mt-2">AI Development Assistant</h1>
                            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
                                Ask questions about the active project: flags, targeting, rollout, audit activity, version history and SDK usage.
                            </p>
                            <p className="mt-1 text-[11px] text-amber-300">
                                AI proposals · Feature flag changes require your confirmation.
                            </p>
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="rounded-lg border border-zinc-800 bg-[#141416] px-3 py-2">
                                <p className="text-[10px] uppercase tracking-wider text-zinc-500">Active project</p>
                                <p className="mt-0.5 max-w-48 truncate text-xs font-medium text-zinc-200">
                                    {project?.name || "Current project"}
                                </p>
                            </div>

                            <button
                                type="button"
                                className="btn-secondary !px-3 !py-2 text-xs"
                                onClick={resetChat}
                                disabled={!messages.length || sending || Boolean(confirmingTaskId)}
                            >
                                New chat
                            </button>
                        </div>
                    </header>

                    <section className="flex min-h-0 flex-1 flex-col py-4" aria-label="AI conversation">
                        {messages.length === 0 ? (
                            <div className="flex flex-1 flex-col justify-center overflow-y-auto py-6">
                                <div className="mx-auto w-full max-w-2xl text-center">
                                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/25 bg-red-500/10 text-xl text-red-300">
                                        ✦
                                    </div>
                                    <h2 className="mt-5 text-xl font-semibold text-zinc-100">
                                        Your FlagPilot project, explained.
                                    </h2>
                                    <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-zinc-400">
                                        Ask a question in plain English. The assistant retrieves project data through tools and uses your active project.
                                    </p>
                                </div>

                                <div className="mx-auto mt-8 grid w-full max-w-3xl gap-2 sm:grid-cols-2">
                                    {suggestedPrompts.map((prompt) => (
                                        <button
                                            key={prompt}
                                            type="button"
                                            onClick={() => void sendMessage(prompt)}
                                            disabled={sending}
                                            className="rounded-xl border border-zinc-800 bg-[#111113] p-4 text-left text-sm leading-5 text-zinc-300 transition hover:border-red-500/40 hover:bg-red-500/[0.04] disabled:opacity-50"
                                        >
                                            <span className="mb-2 block text-red-400">↗</span>
                                            {prompt}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div
                                ref={chatScrollRef}
                                className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-1 pb-5"
                                aria-live="polite"
                            >
                                {messages.map((message, index) => (
                                    <MessageBubble
                                        key={`${message.role}-${index}`}
                                        message={message}
                                        onRetry={retryMessage}
                                        onConfirm={confirmTask}
                                        confirmingTaskId={confirmingTaskId}
                                    />
                                ))}

                                {sending && (
                                    <div className="flex justify-start">
                                        <div className="rounded-2xl rounded-bl-md border border-zinc-800 bg-[#141416] px-4 py-3 text-sm text-zinc-400">
                                            <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                                            Checking your FlagPilot project…
                                        </div>
                                    </div>
                                )}

                                <div ref={bottomRef} />
                            </div>
                        )}
                    </section>

                    <div className="shrink-0 border-t border-white/[0.07] bg-[#09090b] pb-2 pt-4">
                        <form onSubmit={handleSubmit} className="mx-auto max-w-4xl">
                            <div className="flex items-end gap-2 rounded-2xl border border-zinc-700 bg-[#141416] p-2 focus-within:border-red-500/60">
                                <label className="sr-only" htmlFor="ai-message">Message FlagPilot AI</label>

                                <textarea
                                    ref={inputRef}
                                    id="ai-message"
                                    rows={1}
                                    maxLength={4000}
                                    value={input}
                                    onChange={(event) => setInput(event.target.value)}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter" && !event.shiftKey) {
                                            event.preventDefault();
                                            void sendMessage();
                                        }
                                    }}
                                    placeholder="Ask about flags, targeting, rollout or audit history…"
                                    className="max-h-36 min-h-11 flex-1 resize-y bg-transparent px-3 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
                                    disabled={sending}
                                />

                                <button
                                    type="submit"
                                    className="btn-primary !h-11 !px-4"
                                    disabled={sending || !input.trim()}
                                >
                                    {sending ? "Sending…" : "Send"}
                                    <span aria-hidden="true">↑</span>
                                </button>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-zinc-500">
                                <span>
                                    {requestError
                                        ? `Last request failed: ${requestError}`
                                        : "AI assistant · Conversation saved in this browser for this project"}
                                </span>
                                <span>Enter to send · Shift + Enter for a new line</span>
                            </div>
                        </form>
                    </div>
                </div>
            </main>
        </div>
    );
}
