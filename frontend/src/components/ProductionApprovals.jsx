import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import API, { getErrorMessage } from "../api/axios.js";

const APPROVAL_STATUS_STYLES = {
  pending: "bg-amber-300/10 text-amber-200",
  processing: "bg-sky-300/10 text-sky-200",
  approved: "bg-emerald-300/10 text-emerald-200",
  rejected: "bg-slate-300/10 text-slate-300",
  failed: "bg-red-300/10 text-red-200",
};

function ProductionApprovals({ project }) {
  const canManageProject = project?.role === "owner" || project?.role === "admin";
  const canViewApprovals = canManageProject || project?.role === "developer";

  const [approvals, setApprovals] = useState([]);
  const [approvalStatus, setApprovalStatus] = useState(
    project?.role === "developer" ? "all" : "pending"
  );
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [reviewingApproval, setReviewingApproval] = useState("");
  const approvalFetchId = useRef(0);

  useEffect(() => {
    setApprovals([]);
    setApprovalStatus(project?.role === "developer" ? "all" : "pending");
    approvalFetchId.current += 1;
  }, [project?.id, project?.role]);

  const fetchApprovals = useCallback(async () => {
    if (!canViewApprovals) {
      approvalFetchId.current += 1;
      setApprovals([]);
      setApprovalsLoading(false);
      return;
    }

    const fetchId = approvalFetchId.current + 1;
    approvalFetchId.current = fetchId;
    setApprovalsLoading(true);

    try {
      const response = await API.get("/approvals", {
        params: { status: approvalStatus, limit: 50 },
      });
      if (fetchId !== approvalFetchId.current) return;

      const result = response.data?.data;
      setApprovals(Array.isArray(result) ? result : []);
    } catch (error) {
      if (fetchId === approvalFetchId.current) {
        toast.error(getErrorMessage(error, "Couldn't load Production approvals"));
      }
    } finally {
      if (fetchId === approvalFetchId.current) setApprovalsLoading(false);
    }
  }, [canViewApprovals, approvalStatus]);

  useEffect(() => {
    fetchApprovals();
  }, [fetchApprovals]);

  const reviewApproval = async (approval, decision) => {
    setReviewingApproval(String(approval._id));

    try {
      await API.post(`/approvals/${approval._id}/${decision}`, {});
      toast.success(
        decision === "approve"
          ? "Production change approved"
          : "Production change rejected"
      );
      await fetchApprovals();
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not process approval"));
    } finally {
      setReviewingApproval("");
    }
  };

  if (!canViewApprovals) return null;

  return (
    <section className="surface mt-7 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            {canManageProject ? "Production approval queue" : "My Production change requests"}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {canManageProject
              ? "Review submitted Production changes and see previous decisions."
              : "Track the approval status of your own Production change requests."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="approval-status" className="sr-only">
            Approval status
          </label>
          <select
            id="approval-status"
            value={approvalStatus}
            onChange={(event) => setApprovalStatus(event.target.value)}
            className="input-control !w-auto min-w-32"
          >
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="failed">Failed</option>
            <option value="processing">Processing</option>
            <option value="all">All requests</option>
          </select>
          <button
            type="button"
            className="btn-secondary !py-2 text-xs"
            onClick={fetchApprovals}
            disabled={approvalsLoading}
          >
            {approvalsLoading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {approvalsLoading ? (
          <p className="text-sm text-slate-500">Loading requests…</p>
        ) : approvals.length ? (
          approvals.map((approval) => {
            const details = approval.sourceSnapshot || approval.payload || {};
            const canReview = canManageProject && (
              approval.status === "pending"
              || (approval.status === "processing" && approvalStatus === "pending")
            );

            return (
              <div
                key={approval._id}
                className="rounded-xl border border-white/[0.08] bg-[#0e0e10] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-200">
                      {approval.action?.replaceAll("_", " ")}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {approval.flagId?.name || details.name || approval.flagId?.key || details.key || "Flag unavailable"}
                      {canManageProject && (
                        <>
                          {" · submitted by "}
                          {approval.requestedBy?.name || approval.requestedBy?.email || "Developer"}
                        </>
                      )}
                    </p>
                    <p className="mt-2 text-xs text-slate-400">
                      Submitted: {approval.createdAt
                        ? new Date(approval.createdAt).toLocaleString()
                        : "Time unavailable"}
                    </p>
                    {approval.reviewedBy && (
                      <p className="mt-1 text-xs text-slate-500">
                        Reviewed by {approval.reviewedBy.name || approval.reviewedBy.email || "Project reviewer"}
                        {approval.reviewedAt && ` · ${new Date(approval.reviewedAt).toLocaleString()}`}
                      </p>
                    )}
                  </div>
                  <span className={`rounded-md px-2 py-1 text-[11px] font-semibold uppercase ${APPROVAL_STATUS_STYLES[approval.status] || "bg-white/10 text-slate-300"}`}>
                    {approval.status || "Unknown"}
                  </span>
                </div>

                <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-black/30 p-3 text-[11px] text-slate-400">
                  {JSON.stringify(details, null, 2)}
                </pre>

                {approval.reviewComment && (
                  <p className="mt-3 text-xs text-slate-400">
                    Reviewer comment: {approval.reviewComment}
                  </p>
                )}
                {approval.failureReason && (
                  <p className="mt-3 text-xs text-red-300">
                    Could not apply: {approval.failureReason}
                  </p>
                )}

                {canReview && (
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={reviewingApproval === String(approval._id)}
                      onClick={() => reviewApproval(approval, "reject")}
                      className="btn-secondary !py-2 text-xs"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={reviewingApproval === String(approval._id)}
                      onClick={() => reviewApproval(approval, "approve")}
                      className="btn-primary !py-2 text-xs"
                    >
                      {reviewingApproval === String(approval._id)
                        ? "Processing…"
                        : approval.status === "processing"
                          ? "Retry approval"
                          : "Approve and apply"}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <p className="rounded-lg border border-dashed border-white/10 p-4 text-sm text-slate-500">
            {approvalStatus === "pending"
              ? "No pending Production requests."
              : "No requests found for this status."}
          </p>
        )}
      </div>
    </section>
  );
}

export default ProductionApprovals;
